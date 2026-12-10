import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../src/sigil.ts');

/** The version of `@ttylabs/sigil` the host runs, which an extension's peer range is asked about. */
const VERSION = (
  JSON.parse(readFileSync(resolve(here, '..', '..', 'sigil', 'package.json'), 'utf-8')) as {
    version: string;
  }
).version;

/**
 * What `ext greet` prints in German, and in English.
 *
 * Three lines, each of which says whose catalog answered. The first is the
 * **extension's** sentence, which its catalog and the host's both key and say
 * differently (`Hallo` against the host's `Servus`). The second is a sentence only the
 * host's catalog holds, which an extension that has no entry for it leaves in English:
 * the host's catalog must not reach it. The third is a plural of the extension's.
 */
const GREET_DE = 'Hallo, you!\nHello from the host\n2 Dateien geändert\n';
const GREET_EN = 'Hello, you!\nHello from the host\n2 files changed\n';

/** What the host's own command prints, which is the host's catalog and nothing else. */
const OWN_DE = 'Servus, you!\nHallo vom Host\n';
const OWN_EN = 'Hello, you!\nHello from the host\n';

/** A locale and nothing else of the environment that could choose one. */
function locale(tag: string | undefined): Record<string, string | undefined> {
  return {
    LANG: undefined,
    LC_ALL: undefined,
    LC_MESSAGES: undefined,
    LANGUAGE: undefined,
    SIGIL_LOCALE: tag,
  };
}

/**
 * A mounted extension's own strings (SIG-1009).
 *
 * An extension is built against a copy of the runtime of its own, so its `__` reads a
 * catalog the host cannot reach by importing its own copy -- and the strings stayed
 * English whatever `SIGIL_LOCALE` said. What is claimed here is what a person at the
 * terminal sees, from a spawned process and a **built** extension, in each of the ways
 * one is mounted: the extension's strings come out in the host's language by the
 * extension's own catalog, and the host's own are untouched.
 */
describe('a mounted extension with a catalog of its own', () => {
  /** The extension's directory, built. */
  let extension: string;

  /** The host whose schema is `index.js` as written by `write()`. */
  function host(write: (app: string) => void = () => {}): string {
    const app = linkedFixture(
      resolve(here, 'fixtures', 'extension-lang-host'),
      'sigil-extension-locales-'
    );
    write(app);
    return app;
  }

  /** Writes a host schema, with or without catalogs of its own. */
  function schema(extensions: string, locales = true): string {
    return `export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'An app that mounts another',
  extensions: ${extensions},${
    locales
      ? `
  locales: { de: () => import('./locales/de.json', { with: { type: 'json' } }) },`
      : ''
  }
  name: 'langhost',
};
`;
  }

  beforeAll(async () => {
    extension = linkedFixture(resolve(here, 'fixtures', 'extension-lang'), 'sigil-ext-lang-');
    const built = await run(cli, extension, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);
  }, 120_000);

  /** The cases every way of mounting has to answer the same. */
  function claims(
    bin: () => { file: string; cwd: string; env?: Record<string, string> },
    hostCatalog: boolean
  ): void {
    const go = (args: string[], tag: string | undefined) => {
      const { cwd, env = {}, file } = bin();
      return run(file, cwd, args, { ...locale(tag), ...env });
    };

    it('should translate the extension by its own catalog, and the host by its own', async () => {
      const ext = await go(['ext', 'greet'], 'de');
      expect(ext.stderr).toBe('');
      expect(ext.stdout).toBe(GREET_DE);

      const own = await go(['own'], 'de');
      expect(own.stderr).toBe('');
      expect(own.stdout).toBe(hostCatalog ? OWN_DE : OWN_EN);
    });

    it.each([
      ['no locale at all', undefined],
      ['a locale neither ships', 'fr'],
    ])('should say what it was written in for %s', async (_, tag) => {
      const ext = await go(['ext', 'greet'], tag);
      expect(ext.stderr).toBe('');
      expect(ext.stdout).toBe(GREET_EN);

      expect((await go(['own'], tag)).stdout).toBe(OWN_EN);
    });

    it('should reach the extension through the host locale chain: de_AT is served by de', async () => {
      const ext = await go(['ext', 'greet'], 'de_AT');
      expect(ext.stdout).toBe(GREET_DE);
    });

    it('should translate a message the extension throws, and its help', async () => {
      const failed = await go(['ext', 'greet', 'nobody'], 'de');
      expect(failed.code).toBe(1);
      // the extension's catalog says `Niemand zu begrüßen` and the host's says something
      // else of the same sentence
      expect(failed.stderr).toBe('Error: Niemand zu begrüßen\n');

      const help = await go(['ext', '--help'], 'de');
      expect(help.stderr).toBe('');
      expect(help.stdout).toMatch(/^ {2}-l, --loud {2}Lauter sagen$/mu);
    });
  }

  describe('by a host run from source, from a directory', () => {
    let app: string;

    beforeAll(() => {
      app = host();
    });

    claims(() => ({ cwd: app, env: { EXT_DIR: extension }, file: join(app, 'run.mjs') }), true);
  });

  describe('by a host run from source that ships no catalog of its own', () => {
    let app: string;

    beforeAll(() => {
      app = host((dir) => {
        writeFileSync(join(dir, 'index.js'), schema('{ ext: process.env.EXT_DIR }', false));
      });
    });

    // nothing to resolve a locale *for* in the host, and the extension is still told it
    claims(() => ({ cwd: app, env: { EXT_DIR: extension }, file: join(app, 'run.mjs') }), false);
  });

  describe('by a built host, from a directory', () => {
    let app: string;

    beforeAll(async () => {
      app = host();
      const built = await run(cli, app, ['build', '--quiet']);
      expect(built.code, built.stderr).toBe(0);
    }, 120_000);

    claims(
      () => ({
        cwd: app,
        env: { EXT_DIR: extension },
        file: join(app, 'dist', 'extension-lang-host.mjs'),
      }),
      true
    );
  });

  describe('by a host that bundled it, with the directory gone', () => {
    let app: string;

    beforeAll(async () => {
      app = host((dir) => {
        writeFileSync(join(dir, 'index.js'), schema("{ ext: './ext' }"));
        mkdirSync(join(dir, 'ext'));
        copyFixture(extension, join(dir, 'ext'));
      });

      const built = await run(cli, app, ['build', '--quiet']);
      expect(built.code, built.stderr).toBe(0);

      rmSync(join(app, 'ext'), { force: true, recursive: true });
      expect(existsSync(join(app, 'ext'))).toBe(false);
    }, 120_000);

    claims(() => ({ cwd: app, file: join(app, 'dist', 'extension-lang-host.mjs') }), true);
  });

  it('should load the catalog when the module is loaded by require(), as a packaged binary does', async () => {
    // a Node single executable can only require() a module, and the catalog is a chunk the
    // function imports when it runs: neither the load nor the chunk may need anything else
    const file = join(tempDir('sigil-extension-lang-require-'), 'host.cjs');
    writeFileSync(
      file,
      `const mod = require(process.argv[2]);
mod.default({ copy: Symbol('host'), locale: 'de' })
  .then((schema) => schema.commands.greet.load())
  .then((loaded) => loaded.default.run({ argv: {} }));`
    );

    const ran = await run(
      file,
      extension,
      [join(extension, 'dist', 'extension.mjs')],
      locale('de')
    );

    expect(ran.stderr).toBe('');
    expect(ran.stdout).toBe(GREET_DE);
  });
});

/**
 * What `ext greet` prints in German when the extension **shares** its host's runtime.
 *
 * One runtime is one module state, so there is one catalog and it is the host's: the host
 * says `Servus` and `Hallo vom Host` where the extension's own catalog says `Hallo`, and a
 * sentence only the extension's catalog holds -- the plural -- stays English, because the
 * extension's catalog is never loaded (SIG-1009's "a runtime the two share loads nothing").
 */
const SHARED_DE = 'Servus, you!\nHallo vom Host\n2 files changed\n';

/**
 * The shared form of a translated extension (SIG-1048, over SIG-1013 and SIG-1049).
 *
 * `loadMountedCatalog()` does nothing where the host's copy of the runtime is the
 * extension's own, and until a host could really hand its runtime over at run time only a
 * unit test said so. What is claimed here is what a person at the terminal sees from a
 * spawned host run from source, over an extension whose directory holds **no**
 * `node_modules`, so that the only thing that can have answered its `@ttylabs/sigil` is the
 * host: the extension is in the host's language by the host's catalog, and the same files
 * are in their own catalog's when the range is not satisfied.
 */
describe('a mounted extension that shares its host’s runtime', () => {
  /** The extension's directory, built, copied without any `node_modules`. */
  let extension: string;

  /** The host, run from source over `EXT_DIR`, which reports whether the runtimes are one. */
  let app: string;

  beforeAll(async () => {
    extension = linkedFixture(
      resolve(here, 'fixtures', 'extension-lang'),
      'sigil-ext-shared-lang-'
    );

    const manifest = join(extension, 'package.json');
    const parsed = JSON.parse(readFileSync(manifest, 'utf-8')) as {
      peerDependencies?: Record<string, string>;
      sigil: Record<string, string>;
    };
    parsed.peerDependencies = { '@ttylabs/sigil': `^${VERSION}` };
    parsed.sigil.shared = './dist/extension.shared.mjs';
    writeFileSync(manifest, JSON.stringify(parsed));

    // what the extension's two forms leave on `globalThis`: its runtime, as the namespace
    // it imported, which the host compares with its own
    const entry = join(extension, 'index.js');
    writeFileSync(
      entry,
      `import * as runtime from '@ttylabs/sigil';\nglobalThis.__runtime = runtime;\n${readFileSync(entry, 'utf-8')}`
    );

    const built = await run(cli, extension, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);
    expect(existsSync(join(extension, 'dist', 'extension.shared.mjs'))).toBe(true);

    // the build needed a runtime to build against; the extension that is mounted must not
    // have one beside it, or a shared `@ttylabs/sigil` could be the extension's own. A copy
    // leaves every `node_modules` behind, which is why it is a copy and not a removal: the
    // one in the built directory is a junction to the workspace's own package
    const bare = tempDir('sigil-ext-shared-lang-built-');
    copyFixture(extension, bare);
    extension = bare;

    app = linkedFixture(resolve(here, 'fixtures', 'extension-lang-host'), 'sigil-ext-shared-host-');
    writeFileSync(
      join(app, 'probe.mjs'),
      `import schema from './index.js';
import { main } from '@ttylabs/sigil';
import * as runtime from '@ttylabs/sigil';

await main({ schema });
console.log(\`runtime:\${globalThis.__runtime === undefined ? 'none' : globalThis.__runtime === runtime}\`);
`
    );
  }, 120_000);

  /** Runs the host over `dir`, and splits what it said from what it measured. */
  async function mount(
    args: string[],
    tag: string | undefined,
    dir = extension
  ): Promise<{ code: number | null; runtime: string; stderr: string; stdout: string }> {
    const ran = await run(join(app, 'probe.mjs'), app, args, {
      ...locale(tag),
      EXT_DIR: dir,
    });
    const lines = ran.stdout.split('\n');
    const probe = lines.findLast((line) => line.startsWith('runtime:'));
    return {
      code: ran.code,
      runtime: probe?.slice('runtime:'.length) ?? '',
      stderr: ran.stderr,
      stdout: lines.filter((line) => line !== probe).join('\n'),
    };
  }

  it('should be translated by the host’s catalog, which is the one runtime’s only one', async () => {
    const ran = await mount(['ext', 'greet'], 'de');

    expect(ran.stderr).toBe('');
    expect(ran.stdout).toBe(SHARED_DE);
    // measured rather than inferred from the German: the extension's `@ttylabs/sigil` is
    // the very module object the host imported
    expect(ran.runtime).toBe('true');
  });

  it('should say what it was written in where the host speaks nothing', async () => {
    const ran = await mount(['ext', 'greet'], undefined);

    expect(ran.stderr).toBe('');
    expect(ran.stdout).toBe(GREET_EN);
    expect(ran.runtime).toBe('true');
  });

  it('should translate a message it throws by the host’s catalog', async () => {
    const ran = await mount(['ext', 'greet', 'nobody'], 'de');

    expect(ran.code).toBe(1);
    // the host's catalog says `Niemand beim Host` where the extension's own says
    // `Niemand zu begrüßen`
    expect(ran.stderr).toBe('Error: Niemand beim Host\n');
  });

  it('should be translated by its own catalog when the host does not satisfy its range', async () => {
    // the same files, with a range no host runs: its self-contained form is mounted, with
    // the runtime it carries, and its own catalog answers
    const other = tempDir('sigil-ext-shared-lang-range-');
    copyFixture(extension, other);
    const manifest = join(other, 'package.json');
    const parsed = JSON.parse(readFileSync(manifest, 'utf-8')) as {
      peerDependencies: Record<string, string>;
    };
    parsed.peerDependencies['@ttylabs/sigil'] = '^999.0.0';
    writeFileSync(manifest, JSON.stringify(parsed));

    const ran = await mount(['ext', 'greet'], 'de', other);

    expect(ran.stderr).toBe('');
    expect(ran.stdout).toBe(GREET_DE);
    expect(ran.runtime).toBe('false');
  });
});
