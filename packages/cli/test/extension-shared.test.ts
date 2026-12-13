import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../src/sigil.ts');
const shared = resolve(here, 'fixtures', 'extension-shared');

/** The version of `@ttylabs/sigil` in this workspace, which every linked fixture resolves to. */
const VERSION = (
  JSON.parse(readFileSync(resolve(here, '..', '..', 'sigil', 'package.json'), 'utf-8')) as {
    version: string;
  }
).version;

/**
 * A string only the runtime's own code holds: the name of the color environment variable, in
 * the module that reads it. A copy of the runtime is a copy of this, and the fixture's
 * command and the host's own help both reach it, so a bundle with two runtimes holds two.
 */
const MARKER = 'FORCE_COLOR';

/** Edits a copied app's manifest. */
function editManifest(app: string, edit: (json: Record<string, any>) => void): void {
  const path = join(app, 'package.json');
  const json = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
  edit(json);
  writeFileSync(path, `${JSON.stringify(json, undefined, 2)}\n`);
}

/** Every `.mjs` under a directory, by absolute path. */
function modules(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((it) => it.isFile() && it.name.endsWith('.mjs'))
    .map((it) => join(it.parentPath, it.name));
}

/** How many copies of the runtime a build holds, which is how many times the marker is written. */
function copies(out: string): number {
  return modules(out).reduce(
    (count, file) => count + (readFileSync(file, 'utf-8').split(MARKER).length - 1),
    0
  );
}

/**
 * What a module reaches, by relative import, and what bare specifiers it asks for along the way.
 *
 * Read off the minified text, which writes a specifier in a backtick as readily as a quote.
 */
function reach(entry: string): { bare: Set<string>; files: string[] } {
  const files: string[] = [];
  const bare = new Set<string>();
  const queue = [entry];

  while (queue.length) {
    const file = queue.pop()!;
    if (files.includes(file)) {
      continue;
    }
    files.push(file);

    const code = readFileSync(file, 'utf-8');
    for (const [, specifier] of code.matchAll(/(?:from\s*|import\(\s*)["'`]([^"'`]+)["'`]/gu)) {
      if (specifier!.startsWith('.')) {
        queue.push(resolve(dirname(file), specifier!));
      } else {
        bare.add(specifier!);
      }
    }
  }

  return { bare, files };
}

/**
 * The shared form of an extension (SIG-1013).
 *
 * `extension.mjs` carries its own copy of the runtime, so a host that bundles it holds two.
 * What is claimed is the point of the second form: **one** runtime in the host's output,
 * measured by counting a string the runtime holds, and the same behaviour either way -- a
 * host that cannot share is never an error, it is a second copy.
 */
describe('the shared form of an extension', () => {
  /** The extension, built with both forms. */
  let extension: string;
  let built: Awaited<ReturnType<typeof run>>;

  beforeAll(async () => {
    extension = linkedFixture(shared, 'sigil-shared-ext-');
    editManifest(extension, (json) => {
      json.peerDependencies = { '@ttylabs/sigil': `^${VERSION}` };
    });
    built = await run(cli, extension, ['build']);
    expect(built.code, built.stderr).toBe(0);
  }, 120_000);

  describe('as `sigil build` writes it', () => {
    it('should be written beside extension.mjs, and said in the summary', () => {
      expect(existsSync(join(extension, 'dist', 'extension.mjs'))).toBe(true);
      expect(existsSync(join(extension, 'dist', 'extension.shared.mjs'))).toBe(true);
      expect(built.stderr).toContain(
        'into dist/extension-shared.mjs, dist/extension.mjs and dist/extension.shared.mjs'
      );
      expect(built.stderr).not.toContain('warning');
    });

    it('should list a chunk both passes wrote once in the size table', () => {
      // no runtime in it, so the same bytes under the same name from either pass
      const rows = built.stdout.split('\n').filter((line) => /chunks\/plain-\S+\.mjs/u.test(line));

      expect(rows).toHaveLength(1);
    });

    it('should leave @ttylabs/sigil as an import and carry none of it', () => {
      const { bare, files } = reach(join(extension, 'dist', 'extension.shared.mjs'));

      // asks for the runtime and its subpaths, and nothing else it has not got
      expect([...bare].sort()).toEqual([
        '@ttylabs/sigil',
        '@ttylabs/sigil/ansi',
        '@ttylabs/sigil/components',
        // the call that loads the extension's catalog (SIG-1009), a no-op in the host's own copy
        '@ttylabs/sigil/i18n',
      ]);
      expect(files.length).toBeGreaterThan(1);
      for (const file of files) {
        expect(readFileSync(file, 'utf-8'), file).not.toContain(MARKER);
      }
    });

    it('should not change the self-contained form, which still holds its own runtime', () => {
      const { bare, files } = reach(join(extension, 'dist', 'extension.mjs'));

      expect([...bare].filter((it) => it.startsWith('@ttylabs/'))).toEqual([]);
      // which is also what says the marker is the runtime's: it is found where it was bundled
      expect(files.some((file) => readFileSync(file, 'utf-8').includes(MARKER))).toBe(true);
    });
  });

  describe('bundled into a host', () => {
    /**
     * A host that mounts each of `mounts` by key, in its schema or (with `at`) in a command
     * module, with a copy of the built extension under each as a directory of the host, and
     * the host built.
     */
    async function host(
      mounts: Record<string, { peer?: string | null; shared?: boolean }>,
      options: { at?: 'command' | 'inline'; link?: boolean } = {}
    ): Promise<{ app: string; built: Awaited<ReturnType<typeof run>>; dirs: string[] }> {
      const app = linkedFixture(resolve(here, 'fixtures', 'extension-host'), 'sigil-shared-host-');
      // outside the app, as an installed extension is: beside it, `@ttylabs/sigil` would be
      // found by walking up to the host's own `node_modules`, and the shared form would
      // build without anything having redirected it
      const place = tempDir('sigil-shared-place-');
      const dirs: string[] = [];
      const entries: string[] = [];

      for (const [key, how] of Object.entries(mounts)) {
        const dir = join(place, key);
        const real = options.link ? join(tempDir('sigil-shared-linked-'), 'real') : dir;
        mkdirSync(real);
        copyFixture(extension, real);
        editManifest(real, (json) => {
          if (how.peer === null) {
            delete json.peerDependencies;
          } else if (how.peer !== undefined) {
            json.peerDependencies = { '@ttylabs/sigil': how.peer };
          }
          if (how.shared === false) {
            delete json.sigil.shared;
          }
        });
        if (options.link) {
          // the extension is where the author linked it: the bundler names a module by its
          // real path, which is not the one the schema wrote
          symlinkSync(real, dir, 'junction');
        }
        dirs.push(dir);
        entries.push(`${JSON.stringify(key)}: ${JSON.stringify(dir)}`);
      }

      // the schema's own `extensions`, or a command module's (SIG-1033), or one inline in it
      const at = options.at;
      writeFileSync(
        join(app, 'index.js'),
        `export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'An app that mounts others',
  ${at === undefined ? `extensions: { ${entries.join(', ')} },` : ''}
  name: 'exthost',
};
`
      );
      if (at !== undefined) {
        const own = `desc: 'a command that mounts', extensions: { ${entries.join(', ')} }`;
        writeFileSync(
          join(app, 'commands', 'mounts.js'),
          at === 'command'
            ? `export default { ${own} };\n`
            : `export default { desc: 'a command', commands: { inner: { ${own} } } };\n`
        );
      }

      return { app, built: await run(cli, app, ['build', '--quiet']), dirs };
    }

    /** What running the mounted extension's command printed, with its directory gone. */
    async function ran(app: string, dirs: readonly string[], key: string, prefix: string[] = []) {
      for (const dir of dirs) {
        rmSync(dir, { force: true, recursive: true });
      }
      return run(join(app, 'dist', 'extension-host.mjs'), app, [...prefix, key, 'hello']);
    }

    it('should hold one runtime where the self-contained form held two', async () => {
      const alone = await host({ ext: { shared: false } });
      expect(alone.built.code, alone.built.stderr).toBe(0);
      const sharing = await host({ ext: {} });
      expect(sharing.built.code, sharing.built.stderr).toBe(0);

      // the host's own and the extension's, against the host's alone
      expect(copies(join(alone.app, 'dist'))).toBe(2);
      expect(copies(join(sharing.app, 'dist'))).toBe(1);

      // and it works with the extension's directory gone, as every bundled extension does
      const out = await ran(sharing.app, sharing.dirs, 'ext');
      expect(out.stderr).toBe('');
      expect(out.stdout).toContain('hello');
      expect(out.stdout).toMatch(/a\s+b/u);

      // the same thing the self-contained form printed
      const before = await ran(alone.app, alone.dirs, 'ext');
      expect(out.stdout).toBe(before.stdout);
    }, 180_000);

    it('should say nothing and fall back to its own runtime when the range is not satisfied', async () => {
      const apart = await host({ ext: { peer: '>=99.0.0' } });

      expect(apart.built.code, apart.built.stderr).toBe(0);
      expect(apart.built.stderr).toBe('');
      expect(copies(join(apart.app, 'dist'))).toBe(2);

      const out = await ran(apart.app, apart.dirs, 'ext');
      expect(out.stderr).toBe('');
      expect(out.stdout).toContain('hello');
    }, 120_000);

    it.each([
      ['no peer range', null],
      ['a peer range this does not read', 'latest'],
    ])(
      'should fall back with %s',
      async (_, peer) => {
        const apart = await host({ ext: { peer } });

        expect(apart.built.code, apart.built.stderr).toBe(0);
        expect(apart.built.stderr).toBe('');
        expect(copies(join(apart.app, 'dist'))).toBe(2);
      },
      120_000
    );

    it('should share with the extensions that can and leave the ones that cannot', async () => {
      const both = await host({ near: {}, far: { peer: '>=99.0.0' } });

      expect(both.built.code, both.built.stderr).toBe(0);
      // the host's, and the one that could not share; the other is the host's
      expect(copies(join(both.app, 'dist'))).toBe(2);

      for (const key of ['near', 'far']) {
        const out = await run(join(both.app, 'dist', 'extension-host.mjs'), both.app, [
          key,
          'hello',
        ]);
        expect(out.stdout, key).toContain('hello');
      }
    }, 180_000);

    // SIG-1076: a command declares `extensions` too, and the shared form met that in
    // `planExtensions()` and `bundle()`, where the command's sites join the scopes the plugin
    // answers for. The schema's case above says nothing about them
    describe("declared on a command's own extensions", () => {
      it.each([
        ['a command module', 'command', ['mounts']],
        ['an inline command in one', 'inline', ['mounts', 'inner']],
      ] as const)(
        'should hold one runtime where the self-contained form held two, in %s',
        async (_, at, prefix) => {
          const alone = await host({ ext: { shared: false } }, { at });
          expect(alone.built.code, alone.built.stderr).toBe(0);
          const sharing = await host({ ext: {} }, { at });
          expect(sharing.built.code, sharing.built.stderr).toBe(0);
          expect(sharing.built.stderr).toBe('');

          expect(copies(join(alone.app, 'dist'))).toBe(2);
          expect(copies(join(sharing.app, 'dist'))).toBe(1);

          // it works with the extension's directory gone, and prints what the other form did
          const out = await ran(sharing.app, sharing.dirs, 'ext', [...prefix]);
          expect(out.stderr).toBe('');
          expect(out.stdout).toContain('hello');
          expect(out.stdout).toMatch(/a\s+b/u);
          const before = await ran(alone.app, alone.dirs, 'ext', [...prefix]);
          expect(out.stdout).toBe(before.stdout);
        },
        180_000
      );

      it('should say nothing and fall back to its own runtime when the range is not satisfied', async () => {
        const apart = await host({ ext: { peer: '>=99.0.0' } }, { at: 'command' });

        expect(apart.built.code, apart.built.stderr).toBe(0);
        expect(apart.built.stderr).toBe('');
        expect(copies(join(apart.app, 'dist'))).toBe(2);

        const out = await ran(apart.app, apart.dirs, 'ext', ['mounts']);
        expect(out.stderr).toBe('');
        expect(out.stdout).toContain('hello');
      }, 120_000);

      it('should share with the extensions that can and leave the ones that cannot', async () => {
        const both = await host({ near: {}, far: { peer: '>=99.0.0' } }, { at: 'command' });

        expect(both.built.code, both.built.stderr).toBe(0);
        expect(copies(join(both.app, 'dist'))).toBe(2);

        for (const key of ['near', 'far']) {
          const out = await ran(both.app, both.dirs, key, ['mounts']);
          expect(out.stdout, key).toContain('hello');
        }
      }, 180_000);

      it('should share an extension that is a symbolic link to where it was built', async () => {
        const linked = await host({ ext: {} }, { at: 'command', link: true });

        expect(linked.built.code, linked.built.stderr).toBe(0);
        expect(copies(join(linked.app, 'dist'))).toBe(1);

        // one copy is also what a host holds when the extension was not bundled at all, so it
        // is run with its directory gone
        const out = await ran(linked.app, linked.dirs, 'ext', ['mounts']);
        expect(out.stderr).toBe('');
        expect(out.stdout).toContain('hello');
      }, 120_000);
    });

    it('should share an extension that is a symbolic link to where it was built', async () => {
      const linked = await host({ ext: {} }, { link: true });

      expect(linked.built.code, linked.built.stderr).toBe(0);
      expect(copies(join(linked.app, 'dist'))).toBe(1);

      // one copy is also what a host holds when the extension was not bundled at all, so it
      // is run with its directory gone
      const out = await ran(linked.app, linked.dirs, 'ext');
      expect(out.stderr).toBe('');
      expect(out.stdout).toContain('hello');
      expect(out.stdout).toMatch(/a\s+b/u);
    }, 120_000);
  });
});

/**
 * What `sigil check` and `sigil build` say about the `shared` key (SIG-1013).
 *
 * A warning for each way the key stops doing what it says, and none for a manifest that is
 * right: the build is right about what it writes, and the manifest is the author's.
 */
describe('the shared key naming something the build cannot honour', () => {
  /** A copy of the fixture whose manifest is edited by `edit`. */
  function appWith(edit: (json: Record<string, any>) => void): string {
    const app = linkedFixture(shared, 'sigil-shared-key-');
    editManifest(app, edit);
    return app;
  }

  it('should say nothing about a manifest that is right', async () => {
    const ran = await run(
      cli,
      appWith(() => undefined),
      ['check']
    );

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).not.toContain('warning');
  });

  it('should name the file the build writes for a key that names another', async () => {
    const app = appWith((json) => {
      json.sigil.shared = './dist/other.mjs';
    });
    const ran = await run(cli, app, ['check']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('package.json: warning:');
    expect(ran.stderr).toContain('"sigil.shared" key names ./dist/other.mjs');
    expect(ran.stderr).toContain('writes the shared form to ./dist/extension.shared.mjs');
    expect(ran.stderr).toContain('1 warning');

    // and the build writes it where it says, whatever the key was
    const built = await run(cli, app, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);
    expect(existsSync(join(app, 'dist', 'extension.shared.mjs'))).toBe(true);
  }, 60_000);

  it.each([
    ['no peer range', (json: Record<string, any>) => delete json.peerDependencies],
    [
      'a peer range for another package',
      (json: Record<string, any>) => {
        json.peerDependencies = { other: '^1' };
      },
    ],
    [
      'a peer range that is not a range',
      (json: Record<string, any>) => {
        json.peerDependencies = { '@ttylabs/sigil': 'latest' };
      },
    ],
  ])('should warn that no host would use it with %s', async (_, edit) => {
    const ran = await run(cli, appWith(edit), ['check']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain(
      'declared without a range this can read for the runtime in "peerDependencies"'
    );
    expect(ran.stderr).toContain('1 warning');
  });

  describe('when npm took the peer range', () => {
    // SIG-1113. `npm install @ttylabs/sigil@<x>` prints `Removing peerDependencies.@ttylabs/sigil
    // in favor of dependencies.@ttylabs/sigil` and deletes the range from the app `sigil new`
    // wrote, which names the runtime in both. The warning that follows never said why

    it('should name the upgrade as the likely cause and give the line to put back', async () => {
      const ran = await run(
        cli,
        appWith((json) => {
          delete json.peerDependencies;
        }),
        ['check']
      );

      expect(ran.code, ran.stderr).toBe(0);
      expect(ran.stderr).toContain('is in "dependencies" and not in "peerDependencies"');
      expect(ran.stderr).toContain(
        'Removing peerDependencies.@ttylabs/sigil in favor of dependencies'
      );
      // the version the app has installed, which is the one a range written now would hold
      expect(ran.stderr).toContain(`\`"peerDependencies": { "@ttylabs/sigil": "^${VERSION}" }\``);
      expect(ran.stderr).toContain('1 warning');
    });

    it('should say nothing of npm when the runtime is not a dependency either', async () => {
      const ran = await run(
        cli,
        appWith((json) => {
          delete json.peerDependencies;
          json.devDependencies = json.dependencies;
          json.dependencies = {};
        }),
        ['check']
      );

      expect(ran.code, ran.stderr).toBe(0);
      expect(ran.stderr).toContain('declared without a range this can read');
      expect(ran.stderr).not.toContain('npm install');
    });

    it('should say nothing of npm when a range is there and is not one', async () => {
      const ran = await run(
        cli,
        appWith((json) => {
          json.peerDependencies = { '@ttylabs/sigil': 'latest' };
        }),
        ['check']
      );

      expect(ran.code, ran.stderr).toBe(0);
      expect(ran.stderr).toContain('declared without a range this can read');
      expect(ran.stderr).not.toContain('npm install');
    });
  });

  it.each([[true], [''], [42]])('should warn when it is not a path: %j', async (value) => {
    const ran = await run(
      cli,
      appWith((json) => {
        json.sigil.shared = value;
      }),
      ['check']
    );

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('"sigil.shared" key must be the path of the module');
  });

  it('should warn that it does nothing without the extension key', async () => {
    const app = appWith((json) => {
      delete json.sigil.extension;
    });
    const ran = await run(cli, app, ['check']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('"sigil.shared" key does nothing without "sigil.extension"');

    // and the build writes neither form, as it writes none for an app that asks for none
    const built = await run(cli, app, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);
    expect(existsSync(join(app, 'dist', 'extension.shared.mjs'))).toBe(false);
  }, 60_000);

  it('should refuse an executable named for the shared form, which it would be written over', async () => {
    const app = appWith(() => undefined);

    const ran = await run(cli, app, ['build', '--quiet', '--name', 'extension.shared']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('the executable would be written over the extension');
    expect(existsSync(join(app, 'dist'))).toBe(false);
  }, 60_000);

  it('should leave the manifest exactly as the author wrote it', async () => {
    const app = appWith((json) => {
      delete json.peerDependencies;
    });
    const before = readFileSync(join(app, 'package.json'), 'utf-8');

    await run(cli, app, ['build', '--quiet']);

    expect(readFileSync(join(app, 'package.json'), 'utf-8')).toBe(before);
  }, 60_000);
});
