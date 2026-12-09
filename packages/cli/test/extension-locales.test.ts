import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../src/sigil.ts');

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
