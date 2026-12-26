import { binaryKind, describeAddon, type Addon } from '../src/build/addons.ts';
import { run } from '../src/index.js';
import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { exampleAddon } from './native-addon.ts';
import { tempDir } from './temp.ts';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Native addons in `sigil build` (SIG-1249).
 *
 * Every case is a real `sigil build` over an app copied from the `buildable` fixture, with a
 * package in its `node_modules` that holds a `.node` file. The files here are bytes written for
 * the test and are never loaded, which is all a build asks of one; the claim that matters -- an
 * addon carried beside the output loads, from a directory with no `node_modules` -- is proved with
 * the real `@node-rs/xxhash` that `examples/xxhash` installs, run in a child process.
 */

const here = dirname(fileURLToPath(import.meta.url));
const example = resolve(here, '..', '..', '..', 'examples', 'xxhash');
const fixtures = resolve(here, 'fixtures');

/** Runs the CLI with both streams captured, as `build-command.test.ts` does. */
async function sigil(...argv: string[]) {
  const chunks: Record<'err' | 'out', string[]> = { err: [], out: [] };
  const spies: { mockRestore: () => void }[] = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks[stream === 'stdout' ? 'out' : 'err'].push(chunk.toString());
      return true;
    }) as typeof process.stdout.write)
  );

  for (const level of ['error', 'warn'] as const) {
    spies.push(
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        chunks.err.push(args.map(String).join(' '));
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

  return { err: chunks.err.join(''), out: chunks.out.join('') };
}

/** What a message says with its line breaks and runs of spaces folded, which a terminal width moves. */
function flat(text: string): string {
  return text.replace(/\s+/g, ' ');
}

/** Bytes that are an addon as far as a build can tell, and are not one a process could load. */
const NATIVE = Buffer.from('not really an addon, and never loaded\n'.repeat(4));

/** A package for a fixture's `node_modules`. */
interface Pack {
  readonly files: Record<string, string | Buffer>;
  readonly manifest?: Record<string, unknown>;
}

/**
 * An app that imports `entry`, with `packages` in its `node_modules`.
 *
 * @param packages - Each package's files, by name.
 * @param options - Which package the app's entry imports, how the app depends on it, and what
 *   `sigil.json` says.
 */
function app(
  packages: Record<string, Pack>,
  options: {
    readonly config?: unknown;
    readonly dependencies?: Record<string, string>;
    readonly devDependencies?: Record<string, string>;
    /** The package the app's entry imports; the app writes its own entry when there is none. */
    readonly entry?: string;
  }
): string {
  const root = linkedFixture(join(fixtures, 'buildable'), 'sigil-build-addons-');

  for (const [name, pack] of Object.entries(packages)) {
    const dir = join(root, 'node_modules', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ main: 'index.js', name, version: '1.0.0', ...pack.manifest })
    );

    for (const [file, content] of Object.entries(pack.files)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), content);
    }
  }

  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      dependencies: { '@ttylabs/sigil': '*', ...options.dependencies },
      devDependencies: options.devDependencies,
      name: 'buildable',
      type: 'module',
    })
  );
  if (options.entry !== undefined) {
    writeFileSync(
      join(root, 'src', 'index.ts'),
      `import loaded from '${options.entry}';
export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'uses ' + typeof loaded,
  name: 'buildable',
};
`
    );
  }

  if (options.config !== undefined) {
    writeFileSync(join(root, 'sigil.json'), JSON.stringify(options.config));
  }

  return root;
}

/** A package that loads one addon by one literal path, as a node-gyp package does. */
const LOADER: Pack = {
  files: { 'index.js': "module.exports = require('./native.node');", 'native.node': NATIVE },
};

/** A chain of three packages, the last of which is only a `.node` file. */
const PICKING: Record<string, Pack> = {
  inner: { files: { 'index.js': "module.exports = require('platform');" } },
  outer: { files: { 'index.js': "module.exports = require('inner');" } },
  platform: { files: { 'native.node': NATIVE }, manifest: { main: 'native.node' } },
};

/** Every file under a directory, relative to it, with `/` for a separator. */
function tree(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? tree(join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`]
  );
}

/** What `sigil build` wrote into `out`, concatenated, for what it says about an import. */
function written(out: string): string {
  return tree(out)
    .filter((file) => file.endsWith('.mjs'))
    .map((file) => readFileSync(join(out, file), 'utf-8'))
    .join('\n');
}

let exitCode: typeof process.exitCode;

beforeAll(() => {
  exitCode = process.exitCode;
});

afterEach(() => {
  process.exitCode = exitCode;
});

describe('a package that loads a native addon and is not listed', () => {
  it('should be left as an import, with a note that names it and says how to carry it', async () => {
    const root = app({ loader: LOADER }, { dependencies: { loader: '1.0.0' }, entry: 'loader' });
    const out = join(root, 'dist');

    const { err } = await sigil('build', root);
    const said = flat(err);

    expect(process.exitCode).toBeFalsy();
    expect(said).toContain('loader is left as an import:');
    expect(said).toContain('the native addon native.node');
    expect(said).toContain('list "loader" in "build.addons" in sigil.json');
    expect(said).toContain("the copy is this machine's own");
    expect(said).not.toContain('UNLOADABLE_DEPENDENCY');
    expect(said).not.toContain('Cannot build');

    // an import, and nothing beside the output: the package manager installs the addon
    expect(written(out)).toMatch(/from\s*["']loader["']/);
    expect(existsSync(join(out, 'addons'))).toBe(false);
    expect(tree(out).filter((file) => file.endsWith('.node'))).toEqual([]);
  }, 60_000);

  it('should warn when the app does not install it, and not when it does', async () => {
    const missing = app(
      { loader: LOADER },
      { devDependencies: { loader: '1.0.0' }, entry: 'loader' }
    );

    const { err } = await sigil('build', missing);

    expect(flat(err)).toContain(
      '"loader" is left as an import because it reaches a native addon, and it is not in "dependencies", so it is not installed with the app'
    );
    expect(flat(err)).toMatch(/1 warning\b/);
    expect(process.exitCode).toBeFalsy();

    const installed = app(
      { loader: LOADER },
      { dependencies: { loader: '1.0.0' }, entry: 'loader' }
    );

    expect(flat((await sigil('build', installed)).err)).not.toContain('is not in "dependencies"');
  }, 120_000);

  it('should leave the package the app imports as the import, whatever package loads the file', async () => {
    // the app depends on `outer`, which depends on `inner`, which picks `platform` for this
    // machine the napi-rs way, and `platform` is a package that is nothing but a `.node` file
    const root = app(PICKING, { dependencies: { outer: '1.0.0' }, entry: 'outer' });
    const out = join(root, 'dist');

    const { err } = await sigil('build', root);

    expect(process.exitCode).toBeFalsy();
    // `outer` is what the app's manifest installs and what an import resolves from the app;
    // `inner` is the package whose code loads the file, which is the name to list
    expect(flat(err)).toContain('outer is left as an import:');
    expect(flat(err)).toContain('list "inner" in "build.addons"');
    expect(written(out)).toMatch(/from\s*["']outer["']/);
    expect(written(out)).not.toMatch(/from\s*["'](?:inner|platform)["']/);
  }, 60_000);

  it('should leave an aliased package out by the name the app imports it by', async () => {
    // `"hash": "npm:real-hash"` installs real-hash as `hash`, and `external` matches the specifier
    const root = app(
      { hash: { ...LOADER, manifest: { name: 'real-hash' } } },
      { dependencies: { hash: 'npm:real-hash@1.0.0' }, entry: 'hash' }
    );
    const out = join(root, 'dist');

    const { err } = await sigil('build', root);

    expect(process.exitCode, err).toBeFalsy();
    expect(flat(err)).toContain('hash is left as an import:');
    expect(flat(err)).toContain('list "real-hash" in "build.addons"');
    expect(flat(err)).not.toContain('is not in "dependencies"');
    expect(written(out)).toMatch(/from\s*["']hash["']/);
  }, 60_000);

  it('should not take a manifest with no name under the app for a package of its own', async () => {
    const root = app({ loader: LOADER }, { dependencies: { loader: '1.0.0' }, entry: 'loader' });
    writeFileSync(join(root, 'src', 'package.json'), '{"type":"module"}');

    const { err } = await sigil('build', root);

    expect(process.exitCode, err).toBeFalsy();
    expect(flat(err)).toContain('loader is left as an import:');
    expect(flat(err)).not.toContain('buildable is left as an import');
  }, 60_000);

  it('should refuse a package the app imports by a path, which has no name to leave out', async () => {
    const root = app({}, { entry: undefined });
    mkdirSync(join(root, 'vendor', 'thing'), { recursive: true });
    writeFileSync(join(root, 'vendor', 'thing', 'package.json'), '{"name":"thing"}');
    writeFileSync(join(root, 'vendor', 'thing', 'native.node'), NATIVE);
    writeFileSync(
      join(root, 'vendor', 'thing', 'index.cjs'),
      "module.exports = require('./native.node');"
    );
    writeFileSync(
      join(root, 'src', 'index.ts'),
      `import thing from '../vendor/thing/index.cjs';
export default { baseDir: import.meta.dirname, commands: './commands', desc: typeof thing, name: 'buildable' };
`
    );

    const { err } = await sigil('build', root);

    expect(flat(err)).toContain(
      "is loaded by the app's own code, by a package the app imports by a path"
    );
    // and says the way out that works, which is to carry it
    expect(flat(err)).toContain('List "thing" in "build.addons" in sigil.json to carry the addon');
    expect(flat(err)).not.toContain('Leaving');
    expect(process.exitCode).toBeTruthy();

    // which does
    process.exitCode = exitCode;
    writeFileSync(join(root, 'sigil.json'), JSON.stringify({ build: { addons: ['thing'] } }));

    const carried = await sigil('build', root);

    expect(process.exitCode, carried.err).toBeFalsy();
    expect(tree(join(root, 'dist')).filter((name) => name.endsWith('.node'))).toHaveLength(1);
  }, 60_000);

  it('should refuse an addon that the app loads itself, which has no package to leave out', async () => {
    const root = app({ loader: LOADER }, { dependencies: { loader: '1.0.0' }, entry: 'loader' });
    writeFileSync(join(root, 'src', 'own.node'), NATIVE);
    writeFileSync(
      join(root, 'src', 'index.ts'),
      `import native from './own.node';
export default { baseDir: import.meta.dirname, commands: './commands', desc: String(native), name: 'buildable' };
`
    );

    const { err } = await sigil('build', root);

    expect(flat(err)).toContain('the native addon');
    expect(flat(err)).toContain('own.node');
    expect(flat(err)).toContain("is loaded by the app's own code");
    expect(flat(err)).toContain('Run "sigil package"');
    expect(process.exitCode).toBeTruthy();
    expect(existsSync(join(root, 'dist'))).toBe(false);
  }, 60_000);
});

describe('a package listed in "build.addons"', () => {
  /** An app whose `sigil.json` lists `names`. */
  const listing = (
    names: string[],
    packages: Record<string, Pack> = { loader: LOADER },
    entry = 'loader'
  ) =>
    app(packages, {
      config: { build: { addons: names } },
      dependencies: Object.fromEntries(Object.keys(packages).map((name) => [name, '1.0.0'])),
      entry,
    });

  it('should have its addon copied beside the output, under a name made from its bytes', async () => {
    const root = listing(['loader']);
    const out = join(root, 'dist');

    const { err } = await sigil('build', root);

    expect(process.exitCode).toBeFalsy();
    expect(flat(err)).not.toContain('is left as an import');

    const [file, ...rest] = tree(out).filter((name) => name.endsWith('.node'));
    expect(rest).toEqual([]);
    expect(file).toMatch(/^addons\/native-[0-9a-f]{16}\.node$/);
    expect(readFileSync(join(out, file as string)).equals(NATIVE)).toBe(true);

    // inlined, and read from beside the chunk that holds it
    expect(written(out)).not.toMatch(/from\s*["']loader["']/);
    expect(written(out)).toContain('addons/native-');
  }, 60_000);

  it("should say the copy is this machine's own, and what that means for where it runs", async () => {
    const root = listing(['loader']);

    const { err } = await sigil('build', root);

    expect(flat(err)).toContain(
      'Carried a native addon (native.node) in addons/ beside the entry.'
    );
    // the fixture's bytes are in no format a header says a platform for, which is "this platform"
    // and not `unknown-`
    expect(flat(err)).toContain(
      "It is this machine's own, so the build runs on this platform only."
    );
  }, 60_000);

  it('should carry an addon of a package that package loads, because the name is the one the app depends on', async () => {
    const root = listing(['outer'], PICKING, 'outer');
    const out = join(root, 'dist');

    const { err } = await sigil('build', root);

    expect(process.exitCode).toBeFalsy();
    expect(flat(err)).not.toContain('is left as an import');
    expect(tree(out).filter((name) => name.endsWith('.node'))).toHaveLength(1);
    expect(written(out)).not.toMatch(/from\s*["'](?:outer|inner|platform)["']/);
  }, 60_000);

  it('should leave an addon of a package that is not listed as an import, beside one that is', async () => {
    const root = app(
      {
        other: {
          files: { 'index.js': "module.exports = require('./other.node');", 'other.node': NATIVE },
        },
        loader: LOADER,
      },
      {
        config: { build: { addons: ['loader'] } },
        dependencies: { loader: '1.0.0', other: '1.0.0' },
        entry: 'loader',
      }
    );
    writeFileSync(
      join(root, 'src', 'index.ts'),
      `import loader from 'loader';
import other from 'other';
export default { baseDir: import.meta.dirname, commands: './commands', desc: typeof loader + typeof other, name: 'buildable' };
`
    );
    const out = join(root, 'dist');

    const { err } = await sigil('build', root);

    expect(process.exitCode).toBeFalsy();
    expect(flat(err)).toContain('other is left as an import:');
    expect(flat(err)).not.toContain('loader is left as an import');
    expect(tree(out).filter((name) => name.endsWith('.node'))).toHaveLength(1);
    expect(written(out)).toMatch(/from\s*["']other["']/);
  }, 60_000);

  it('should match a listed name against the package the app imports it by, as well as its own', async () => {
    const aliased = { hash: { ...LOADER, manifest: { name: 'real-hash' } } };

    for (const name of ['hash', 'real-hash']) {
      const root = app(aliased, {
        config: { build: { addons: [name] } },
        dependencies: { hash: 'npm:real-hash@1.0.0' },
        entry: 'hash',
      });

      const { err } = await sigil('build', root);

      expect(process.exitCode, err).toBeFalsy();
      expect(flat(err), name).toContain('Carried a native addon');
      expect(flat(err), name).not.toContain('is left as an import');
    }
  }, 120_000);

  it('should warn about a listed package that holds no .node file at all', async () => {
    const root = app(
      { empty: { files: { 'index.js': 'module.exports = 1;' } } },
      {
        config: { build: { addons: ['empty'] } },
        dependencies: { empty: '1.0.0' },
        entry: 'empty',
      }
    );

    const { err } = await sigil('build', root);

    expect(flat(err)).toContain(
      '"build.addons" lists "empty", but no native addon is reached from it'
    );
  }, 60_000);

  it('should warn about a name that carries nothing', async () => {
    const root = listing(['loader', 'typo']);

    const { err } = await sigil('build', root);

    expect(flat(err)).toContain(
      '"build.addons" lists "typo", but no native addon is reached from it'
    );
    expect(flat(err)).not.toContain('"build.addons" lists "loader"');
    expect(flat(err)).toMatch(/1 warning\b/);
    expect(process.exitCode).toBeFalsy();
  }, 60_000);

  it('should be refused beside the same name in "build.external", by the build and by check', async () => {
    const root = app(
      { loader: LOADER },
      {
        config: { build: { addons: ['loader'], external: ['loader'] } },
        dependencies: { loader: '1.0.0' },
        entry: 'loader',
      }
    );

    const built = await sigil('build', root);

    expect(flat(built.err)).toContain(
      '"loader" is in both "build.addons" and "build.external"; it is carried or it is left as an import, not both'
    );
    expect(process.exitCode).toBeTruthy();

    process.exitCode = exitCode;
    const checked = await sigil('check', root);

    expect(flat(checked.err)).toContain('"loader" is in both "build.addons" and "build.external"');
    expect(process.exitCode).toBeTruthy();
  }, 60_000);
});

describe('an addon in a symlinked folder, which the walk skipped (SIG-1483)', () => {
  /** Loads its addon by a path it works out when it runs, as a prebuilt package does. */
  const PREBUILT = `const path = require('node:path');
module.exports = require(path.join(__dirname, 'prebuilds', process.platform + '-' + process.arch, 'addon.node'));
`;
  const real = exampleAddon();

  it('should say one addon was carried for a file the graph reaches and a link names again', async () => {
    const root = app(
      {
        native: {
          files: {
            'build/Release/addon.node': NATIVE,
            'index.js': "module.exports = require('./build/Release/addon.node');",
          },
        },
      },
      {
        config: { build: { addons: ['native'] } },
        dependencies: { native: '1.0.0' },
        entry: 'native',
      }
    );
    const dir = join(root, 'node_modules', 'native');
    symlinkSync(join(dir, 'build', 'Release'), join(dir, 'prebuilds'), 'junction');
    const out = join(root, 'dist');

    const { err } = await sigil('build', root);

    expect(process.exitCode, err).toBeFalsy();
    expect(flat(err)).toContain('Carried a native addon');
    expect(tree(out).filter((name) => name.endsWith('.node'))).toHaveLength(1);
  }, 60_000);

  it.skipIf(real === undefined)(
    'should carry it, and the built app should load it where nothing is installed',
    async () => {
      const root = app(
        { native: { files: { 'index.js': PREBUILT } } },
        {
          config: { build: { addons: ['native'] } },
          dependencies: { native: '1.0.0' },
        }
      );
      // outside the package, which the package's own loader follows all the same
      const store = tempDir('sigil-build-addons-store-');
      copyFileSync(real as string, join(store, 'addon.node'));
      const prebuilds = join(root, 'node_modules', 'native', 'prebuilds');
      mkdirSync(prebuilds);
      // a junction on Windows, which needs no permission to make
      symlinkSync(store, join(prebuilds, `${process.platform}-${process.arch}`), 'junction');
      writeFileSync(
        join(root, 'src', 'index.ts'),
        `import native from 'native';
export default {
  desc: 'uses an addon',
  name: 'buildable',
  run() {
    process.stdout.write(typeof native.xxh64 + '\\n');
  },
};
`
      );
      rmSync(join(root, 'src', 'commands'), { force: true, recursive: true });
      const out = join(root, 'dist');

      const { err } = await sigil('build', root, '--no-sourcemap');

      expect(process.exitCode, err).toBeFalsy();
      expect(flat(err)).not.toContain('no native addon is reached');
      expect(tree(out).filter((name) => name.endsWith('.node'))).toHaveLength(1);

      const away = tempDir('sigil-build-addons-away-');
      copyFixture(out, join(away, 'dist'));
      const ran = spawnSync(process.execPath, [join(away, 'dist', 'buildable.mjs')], {
        cwd: away,
        encoding: 'utf-8',
      });

      expect(ran.stderr).toBe('');
      expect(ran.stdout).toBe('function\n');
    },
    120_000
  );
});

describe('the real @node-rs/xxhash', () => {
  /** The package `examples/xxhash` installs, as a real path, so its platform package is beside it. */
  const xxhash = dirname(createRequire(join(example, 'package.json')).resolve('@node-rs/xxhash'));

  /** An app that prints the xxh64 of `hello` and is built as `config` says. */
  function xxhashApp(config?: unknown): string {
    const root = app({}, { config, dependencies: { '@node-rs/xxhash': '1.7.8' } });
    mkdirSync(join(root, 'node_modules', '@node-rs'), { recursive: true });
    symlinkSync(xxhash, join(root, 'node_modules', '@node-rs', 'xxhash'), 'junction');
    writeFileSync(
      join(root, 'src', 'index.ts'),
      `import { xxh64 } from '@node-rs/xxhash';
export default {
  desc: 'hash hello',
  name: 'buildable',
  run() {
    process.stdout.write(\`\${xxh64(Buffer.from('hello')).toString(16)}\\n\`);
  },
};
`
    );
    // there are no commands in this one, and the schema's own `run` is what a single-command app is
    rmSync(join(root, 'src', 'commands'), { force: true, recursive: true });
    return root;
  }

  /** Runs a built entry with `cwd` as the working directory. */
  function runBuilt(entry: string, cwd: string) {
    return spawnSync(process.execPath, [entry], {
      cwd,
      encoding: 'utf-8',
      env: { ...process.env, NO_COLOR: '1' },
    });
  }

  it('should run from a directory with no node_modules, from the addon beside the entry', async () => {
    const root = xxhashApp({ build: { addons: ['@node-rs/xxhash'] } });
    const out = join(root, 'dist');

    const { err } = await sigil('build', root, '--no-sourcemap');
    expect(process.exitCode, err).toBeFalsy();

    // what was carried is what the platform package holds, byte for byte
    const [carried] = tree(out).filter((name) => name.endsWith('.node'));
    expect(carried).toMatch(/^addons\/xxhash\..+-[0-9a-f]{16}\.node$/);
    const kind = binaryKind(readFileSync(join(out, carried as string)));
    expect(flat(err)).toContain(
      describeAddon({ arches: kind.arches, libc: kind.libc, platform: kind.platform } as Addon)
    );

    // copied out of the app, to a place nothing above holds a `node_modules`
    const away = tempDir('sigil-build-addons-away-');
    const elsewhere = tempDir('sigil-build-addons-cwd-');
    copyFixture(out, join(away, 'dist'));
    expect(existsSync(join(away, 'node_modules'))).toBe(false);

    const ran = runBuilt(join(away, 'dist', 'buildable.mjs'), elsewhere);

    expect(ran.stderr).toBe('');
    expect(ran.stdout).toBe('26c7827d889f6da3\n');
    expect(ran.status).toBe(0);
  }, 120_000);

  it('should leave it to be installed when it is not listed, and fail where it is not', async () => {
    const root = xxhashApp();
    const out = join(root, 'dist');

    const { err } = await sigil('build', root, '--no-sourcemap');
    expect(process.exitCode, err).toBeFalsy();
    expect(flat(err)).toContain('@node-rs/xxhash is left as an import:');
    expect(flat(err)).toContain('xxhash.');
    expect(flat(err)).toContain('list "@node-rs/xxhash" in "build.addons" in sigil.json');
    expect(tree(out).filter((name) => name.endsWith('.node'))).toEqual([]);

    // where it is installed it works, which is what an import is for
    const installed = runBuilt(join(out, 'buildable.mjs'), root);
    expect(installed.stderr).toBe('');
    expect(installed.stdout).toBe('26c7827d889f6da3\n');

    // and where it is not it does not, by saying which package is missing
    const away = tempDir('sigil-build-addons-away-');
    copyFixture(out, join(away, 'dist'));
    const bare = runBuilt(join(away, 'dist', 'buildable.mjs'), away);

    expect(bare.status).not.toBe(0);
    expect(bare.stderr).toContain('@node-rs/xxhash');
  }, 120_000);
});
