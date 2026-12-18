import { carriedAddons, runtimeNeeds } from '../src/build/native-packages.ts';
import { run } from '../src/index.js';
import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { exampleAddon } from './native-addon.ts';
import { tempDir } from './temp.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * The loader hook a built app installs (SIG-1261).
 *
 * An app that inlines a package which finds its native addon when it runs -- napi-rs's loader
 * does, `createRequire(import.meta.url).resolve('<name>-<platform>-<arch>')` of a name built from
 * `process` -- builds without a warning and then cannot find it: the package runs from `dist/`, and
 * the platform package is beside the **real** directory of the package that names it, which under
 * pnpm is nowhere the output is. Every case here is a real `sigil build` over an app with a pnpm
 * layout, and the addon is the one real `.node` file `examples/xxhash` installs, since a stand-in
 * cannot tell a hook that answered from one that did not.
 */

const addon = exampleAddon();
const bun = whichSync('bun');
const here = dirname(fileURLToPath(import.meta.url));

/** The platform package a package that picks one by `process` asks for, on this machine. */
const PLATFORM = `resolver-${process.platform}-${process.arch}`;

/** What the package does: the lookup this ticket is about, with a name that no graph holds. */
const RESOLVER = `import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export default require(require.resolve(\`resolver-\${process.platform}-\${process.arch}\`));
`;

let exitCode: typeof process.exitCode;

beforeAll(() => {
  exitCode = process.exitCode;
});

afterEach(() => {
  process.exitCode = exitCode;
});

/** Runs the CLI with both streams captured, as `build-addons.test.ts` does. */
async function sigil(...argv: string[]) {
  const chunks: string[] = [];
  const spies: { mockRestore: () => void }[] = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks.push(chunk.toString());
      return true;
    }) as typeof process.stdout.write)
  );

  for (const level of ['error', 'warn'] as const) {
    spies.push(
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        chunks.push(args.map(String).join(' '));
      })
    );
  }

  try {
    await run(argv);
  } finally {
    for (const spy of spies) {
      spy.mockRestore();
    }
  }

  return chunks.join('').replace(/\s+/g, ' ');
}

/** One package of a pnpm store: where it is, and which siblings it can see. */
interface Installed {
  readonly files?: Record<string, string | Buffer>;
  readonly manifest?: Record<string, unknown>;
  /** The packages whose directories are beside this one in the store. */
  readonly siblings?: readonly string[];
  /** Whether the app has it in its own `node_modules`, which is what `dependencies` does. */
  readonly direct?: boolean;
}

/** A link a directory can be reached through, which Windows makes without privileges. */
function link(target: string, path: string): void {
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path, 'junction');
}

/**
 * An app with `packages` installed the way pnpm does: each in the store, a link from the app for
 * what it depends on, and a link beside each package for what **it** does -- so that the dependency
 * of a package is found from the package's real directory and from nowhere else.
 */
function pnpmApp(
  packages: Record<string, Installed>,
  options: { readonly config?: unknown; readonly entry: string }
): string {
  const root = linkedFixture(join(here, 'fixtures', 'buildable'), 'sigil-build-hook-');
  // the `node_modules` a package is installed in, which holds its own dependencies beside it
  const slot = (name: string) =>
    join(root, 'node_modules', '.pnpm', `${name.replace('/', '+')}@1.0.0`, 'node_modules');
  const store = (name: string) => join(slot(name), name);

  for (const [name, one] of Object.entries(packages)) {
    const dir = store(name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ main: 'index.js', name, version: '1.0.0', ...one.manifest })
    );

    for (const [file, content] of Object.entries(one.files ?? {})) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), content);
    }
  }

  for (const [name, one] of Object.entries(packages)) {
    for (const sibling of one.siblings ?? []) {
      link(store(sibling), join(slot(name), sibling));
    }

    if (one.direct) {
      link(store(name), join(root, 'node_modules', name));
    }
  }

  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      dependencies: {
        '@ttylabs/sigil': '*',
        ...Object.fromEntries(
          Object.entries(packages)
            .filter(([, one]) => one.direct)
            .map(([name]) => [name, '1.0.0'])
        ),
      },
      name: 'buildable',
      type: 'module',
    })
  );

  // one command and no others: the schema's own `run` is what a single-command app is
  rmSync(join(root, 'src', 'commands'), { force: true, recursive: true });
  writeFileSync(
    join(root, 'src', 'index.ts'),
    `import { createRequire } from 'node:module';
import binding from '${options.entry}';
export default {
  desc: 'asks what the platform package holds',
  name: 'buildable',
  run() {
    // and what a name that nothing installs comes to, which is the error it always was: the hook
    // that retries it must not loop, and must not answer
    let missing = 'resolved';
    try {
      createRequire(import.meta.url).resolve('resolver-for-nobody-x64');
    } catch (error) {
      missing = (error as { code?: string }).code ?? 'no code';
    }
    process.stdout.write(\`\${typeof (binding as { xxh64?: unknown }).xxh64} \${missing}\\n\`);
  },
};
`
  );

  if (options.config !== undefined) {
    writeFileSync(join(root, 'sigil.json'), JSON.stringify(options.config));
  }

  return root;
}

/** The package that picks a platform package, and the platform package it picks. */
function resolverPackages(
  resolver: Pick<Installed, 'direct'> = { direct: true },
  extra: Record<string, Installed> = {}
): Record<string, Installed> {
  return {
    [PLATFORM]: {
      files: { 'index.node': readFileSync(addon!) },
      manifest: { cpu: [process.arch], main: 'index.node', os: [process.platform] },
    },
    resolver: {
      files: { 'index.js': RESOLVER },
      manifest: {
        // the package a platform picks, and one that is for another platform and not installed
        optionalDependencies: { [PLATFORM]: '1.0.0', 'resolver-for-nobody-x64': '1.0.0' },
        type: 'module',
      },
      siblings: [PLATFORM],
      ...resolver,
    },
    ...extra,
  };
}

/** Every file under a directory, relative to it. */
function files(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`]
  );
}

/** What a build wrote as JavaScript, for what it says about an import. */
function written(out: string): string {
  return files(out)
    .filter((file) => file.endsWith('.mjs'))
    .map((file) => readFileSync(join(out, file), 'utf-8'))
    .join('\n');
}

/**
 * Runs a built entry under a runtime, with every cache pointed at a directory of the test's own.
 *
 * Bun is run with `--no-install`: with no `node_modules` on the way up, which is what the copied
 * output is, it fetches what it cannot find from the registry and **answers the very lookup under
 * test**, so a hook that was never installed would still be a pass.
 */
function runBuilt(runtime: 'bun' | 'node', entry: string, cwd: string) {
  const cache = tempDir('sigil-build-hook-cache-');
  expect(cache.startsWith(tmpdir())).toBe(true);

  return spawnSync(
    runtime === 'bun' ? bun! : process.execPath,
    [...(runtime === 'bun' ? ['--no-install'] : []), entry],
    {
      cwd,
      encoding: 'utf-8',
      env: {
        BUN_INSTALL_CACHE_DIR: cache,
        HOME: cache,
        NO_COLOR: '1',
        PATH: process.env.PATH ?? '',
        TMPDIR: cache,
        USERPROFILE: cache,
        XDG_CACHE_HOME: cache,
      },
    }
  );
}

/** An inlined package that declares one more, so that nothing is left for the bundle to answer. */
const PLAIN: Record<string, Installed> = {
  inner: { files: { 'index.js': 'export default { xxh64: 1 };\n' }, manifest: { type: 'module' } },
  outer: {
    direct: true,
    files: { 'index.js': "export { default } from 'inner';\n" },
    manifest: { dependencies: { inner: '1.0.0' }, type: 'module' },
    siblings: ['inner'],
  },
};

describe.skipIf(addon === undefined)(
  'a built app that inlines a package that finds its addon at run time',
  () => {
    /** The apps, built once: each case runs the same output under each runtime. */
    const apps = {} as Record<
      'imported' | 'listed' | 'transitive' | 'unlisted',
      { out: string; root: string }
    >;
    let said: Record<keyof typeof apps, string>;

    beforeAll(async () => {
      const unlisted = pnpmApp(resolverPackages(), { entry: 'resolver' });
      // the app depends on `outer`, which depends on `resolver`: nothing in the app's own
      // `node_modules` is the package that picks, and the store beside `outer` is where it is
      const transitive = pnpmApp(
        resolverPackages(
          { direct: false },
          {
            outer: {
              direct: true,
              files: { 'index.js': "export { default } from 'resolver';\n" },
              manifest: { dependencies: { resolver: '1.0.0' }, type: 'module' },
              siblings: ['resolver'],
            },
          }
        ),
        { entry: 'outer' }
      );
      const listed = pnpmApp(resolverPackages(), {
        config: { build: { addons: ['resolver'] } },
        entry: 'resolver',
      });

      // a package that asks with `import()`, which Node's hook is asked about and Bun's is not
      const imported = pnpmApp(
        {
          picker: {
            direct: true,
            files: {
              'index.js': 'export default (await import(`plat-${process.platform}`)).default;\n',
            },
            manifest: {
              optionalDependencies: { [`plat-${process.platform}`]: '1.0.0' },
              type: 'module',
            },
            siblings: [`plat-${process.platform}`],
          },
          [`plat-${process.platform}`]: {
            files: { 'index.js': 'export default { xxh64: 1 };\n' },
            manifest: { type: 'module' },
          },
        },
        { entry: 'picker' }
      );

      said = {
        imported: await sigil('build', imported),
        listed: await sigil('build', listed),
        transitive: await sigil('build', transitive),
        unlisted: await sigil('build', unlisted),
      };
      expect(process.exitCode, JSON.stringify(said)).toBeFalsy();

      for (const [name, root] of Object.entries({ imported, listed, transitive, unlisted })) {
        apps[name as keyof typeof apps] = { out: join(root, 'dist'), root };
      }
    }, 240_000);

    for (const [runtime, skip] of [
      ['node', false],
      ['bun', bun === undefined],
    ] as const) {
      describe.skipIf(skip)(`under ${runtime}`, () => {
        it('should find the platform package an inlined package names at run time, from where that package is installed', () => {
          const { out, root } = apps.unlisted;
          const ran = runBuilt(runtime, join(out, 'buildable.mjs'), root);

          expect(ran.stderr).toBe('');
          expect(ran.stdout).toMatch(/^function MODULE_NOT_FOUND\n$/);
          expect(ran.status).toBe(0);
        });

        it('should find it through the package that depends on the package that picks, when the app depends on neither directly', () => {
          const { out, root } = apps.transitive;
          const ran = runBuilt(runtime, join(out, 'buildable.mjs'), root);

          expect(ran.stderr).toBe('');
          expect(ran.stdout).toMatch(/^function MODULE_NOT_FOUND\n$/);
          expect(ran.status).toBe(0);
        });

        it('should run a listed package copied away from every node_modules, from the addon beside the entry', () => {
          const { out } = apps.listed;
          const away = tempDir('sigil-build-hook-away-');
          copyFixture(out, join(away, 'dist'));

          const ran = runBuilt(runtime, join(away, 'dist', 'buildable.mjs'), away);

          expect(ran.stderr).toBe('');
          expect(ran.stdout).toMatch(/^function MODULE_NOT_FOUND\n$/);
          expect(ran.status).toBe(0);
        });
      });
    }

    it('should find a package an inlined package imports at run time under node, which answers an import() as well as a require()', () => {
      const { out, root } = apps.imported;
      const ran = runBuilt('node', join(out, 'buildable.mjs'), root);

      expect(ran.stderr).toBe('');
      expect(ran.stdout).toMatch(/^number MODULE_NOT_FOUND\n$/);
      expect(ran.status).toBe(0);
    });

    it('should fail where the inlined package is not installed, which is the one thing an unlisted package needs', () => {
      const away = tempDir('sigil-build-hook-bare-');
      copyFixture(apps.unlisted.out, join(away, 'dist'));

      const ran = runBuilt('node', join(away, 'dist', 'buildable.mjs'), away);

      expect(ran.status).not.toBe(0);
    });

    it('should copy the addon of a listed package beside the output, and say that it did', () => {
      const addons = files(apps.listed.out).filter((file) => file.endsWith('.node'));

      expect(addons).toHaveLength(1);
      expect(addons[0]).toMatch(/^addons\/index-[0-9a-f]{16}\.node$/);
      expect(readFileSync(join(apps.listed.out, addons[0]!)).equals(readFileSync(addon!))).toBe(
        true
      );
      expect(said.listed).toContain(
        'Carried a native addon (index.node) in addons/ beside the entry.'
      );
      // the name matched a package, even though the graph reached no addon from it
      expect(said.listed).not.toContain('no native addon was reached');
    });

    it('should copy nothing for a package that is not listed', () => {
      expect(files(apps.unlisted.out).filter((file) => file.endsWith('.node'))).toEqual([]);
    });
  }
);

describe('an app whose inlined packages need nothing at run time', () => {
  it('should install no hook and import none of it', async () => {
    const root = pnpmApp(PLAIN, { entry: 'outer' });

    const output = await sigil('build', root);

    expect(process.exitCode, output).toBeFalsy();
    // `outer` declares `inner`, which the bundle inlined, so there is no name left to find; and
    // what the hook module writes is its own object, which nothing else in a bundle spells
    expect(written(join(root, 'dist'))).not.toMatch(/needs\s*:\s*\{/);
    expect(files(join(root, 'dist')).filter((file) => file.endsWith('.node'))).toEqual([]);
  }, 60_000);

  it('should install none for a name the app leaves as an import', async () => {
    const root = pnpmApp(
      {
        outer: {
          ...PLAIN.outer,
          manifest: {
            dependencies: { inner: '1.0.0' },
            optionalDependencies: { 'left-alone': '1.0.0' },
            type: 'module',
          },
        },
        inner: PLAIN.inner!,
      },
      { config: { build: { external: ['left-alone'] } }, entry: 'outer' }
    );

    const output = await sigil('build', root);

    expect(process.exitCode, output).toBeFalsy();
    expect(written(join(root, 'dist'))).not.toMatch(/needs\s*:\s*\{/);
  }, 60_000);

  it('should install one for a name the bundle did not inline, so that the test above means something', async () => {
    const root = pnpmApp(
      {
        outer: {
          ...PLAIN.outer,
          manifest: {
            dependencies: { inner: '1.0.0' },
            optionalDependencies: { 'left-alone': '1.0.0' },
            type: 'module',
          },
        },
        inner: PLAIN.inner!,
      },
      { entry: 'outer' }
    );

    const output = await sigil('build', root);

    expect(process.exitCode, output).toBeFalsy();
    expect(written(join(root, 'dist'))).toMatch(/needs\s*:\s*\{[^}]*left-alone/);
  }, 60_000);
});

describe('what the hook is told', () => {
  /** Packages by directory, each with the manifest given. */
  function manifests(packages: Record<string, Record<string, unknown>>): Record<string, string> {
    const root = tempDir('sigil-build-hook-needs-');

    return Object.fromEntries(
      Object.entries(packages).map(([name, manifest]) => {
        const dir = join(root, name);
        mkdirSync(dir, { recursive: true });
        writeFileSync(
          join(dir, 'package.json'),
          JSON.stringify({ name, version: '1.0.0', ...manifest })
        );

        return [name, dir];
      })
    );
  }

  it('should name what an inlined package declares and the bundle did not inline, and who declares it', () => {
    const dirs = manifests({
      a: { dependencies: { b: '1', c: '1' }, optionalDependencies: { d: '1' } },
      b: { optionalDependencies: { e: '1' } },
    });

    expect(runtimeNeeds([dirs.a!, dirs.b!])).toEqual({
      needs: { c: ['a'], d: ['a'], e: ['b'] },
      // `a` is nobody's dependency, so it is found from the app, and `b` is `a`'s
      via: { b: ['a'] },
    });
  });

  it('should leave out what the build leaves as an import, by name and by path', () => {
    const dirs = manifests({ a: { dependencies: { c: '1', d: '1', 'e-f': '1' } } });

    expect(runtimeNeeds([dirs.a!], ['c', 'd']).needs).toEqual({ 'e-f': ['a'] });
    expect(runtimeNeeds([dirs.a!], ['e']).needs).toEqual({ c: ['a'], d: ['a'], 'e-f': ['a'] });
  });

  it('should carry the addons of a listed package and of what it depends on, and say which names matched', () => {
    const root = pnpmApp(resolverPackages(), { entry: 'resolver' });

    const carried = carriedAddons(root, ['resolver', 'nobody']);

    expect(carried.matched).toEqual(['resolver']);
    expect(carried.addons.map((one) => [one.package, one.path, one.main])).toEqual([
      [PLATFORM, 'index.node', true],
    ]);
    expect(carriedAddons(root, ['nobody']).addons).toEqual([]);
  });

  it('should not count a listed package that carries nothing as matched because another one carries a file', async () => {
    const root = pnpmApp({ ...resolverPackages(), ...PLAIN }, { entry: 'resolver' });

    expect(carriedAddons(root, ['resolver', 'outer']).matched).toEqual(['resolver']);

    writeFileSync(
      join(root, 'sigil.json'),
      JSON.stringify({ build: { addons: ['resolver', 'outer'] } })
    );

    const output = await sigil('build', root);

    expect(process.exitCode, output).toBeFalsy();
    expect(output).toContain(
      '"build.addons" lists "outer", but no native addon is reached from it'
    );
    expect(output).not.toContain('lists "resolver"');
  }, 60_000);
});
