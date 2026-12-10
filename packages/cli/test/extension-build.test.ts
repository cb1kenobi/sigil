import { bundleApp } from '../src/build/bundle.ts';
import { discoverApp } from '../src/build/discover.ts';
import { EXTENSION_FILE } from '../src/build/extension.ts';
import { generateBin, generateExtension } from '../src/build/generate.ts';
import { resolveCommandTree } from '../src/build/tree.ts';
import { appDesc, nameProblem, scaffold, type ScaffoldOptions } from '../src/scaffold/index.ts';
import { linkedFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = resolve(here, 'fixtures', 'extension-app');
const cli = resolve(here, '../src/sigil.ts');

/**
 * A script that imports a built extension the way a host does, and says what it
 * found. It prints one line of its own, so anything else on stdout is the app
 * having run.
 */
const HOST = `
import { pathToFileURL } from 'node:url';
const mod = await import(pathToFileURL(process.argv[2]).href);
console.log(JSON.stringify({ exports: Object.keys(mod), kind: typeof mod.default }));
try {
  const schema = await mod.default();
  console.log(JSON.stringify({
    commands: Object.keys(schema.commands),
    desc: schema.desc,
    exitCode: process.exitCode ?? null,
    name: schema.name,
    version: schema.version,
  }));
} catch (e) {
  console.log(JSON.stringify({ rejected: e.message }));
}
`;

/**
 * The same, by `require()`, which is the only way a Node single executable
 * (25.9+) can load a module from disk: `createRequire(process.execPath)(file)`.
 * It fails with `ERR_REQUIRE_ASYNC_MODULE` on a module with a top-level `await`,
 * so the extension and every chunk it reaches statically must have none.
 */
const REQUIRE_HOST = `
const mod = require(process.argv[2]);
mod.default().then((schema) => console.log(JSON.stringify({ name: schema.name, kind: typeof mod.default })));
`;

/** Writes the host script somewhere a built app's directory is not. */
function hostScript(): string {
  const file = join(tempDir('sigil-extension-host-'), 'host.mjs');
  writeFileSync(file, HOST);
  return file;
}

/** Edits the manifest of a copied app. */
function editManifest(app: string, edit: (json: Record<string, unknown>) => void): void {
  const path = join(app, 'package.json');
  const json = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
  edit(json);
  writeFileSync(path, `${JSON.stringify(json, undefined, 2)}\n`);
}

/**
 * `sigil build` writing a module a host can mount (SIG-994).
 *
 * The generated entry called `main()` at module scope, so importing a built app
 * ran it, and nothing it wrote exported the schema. The claim here is the one a
 * host relies on: the module the manifest's `sigil.extension` names exists,
 * importing it runs nothing, and what it exports is a function returning the
 * schema the app's own executable runs.
 */
describe('a built extension', () => {
  const app = linkedFixture(fixture, 'sigil-extension-build-');
  const dist = join(app, 'dist');
  const host = hostScript();
  let built: Awaited<ReturnType<typeof run>>;

  beforeAll(async () => {
    built = await run(cli, app, ['build', '--quiet']);
  }, 60_000);

  it('should write the module the manifest names, and warn about nothing', () => {
    expect(built.code, built.stderr).toBe(0);
    expect(built.stderr).toBe('');
    expect(existsSync(join(dist, 'extension.mjs'))).toBe(true);
  });

  it('should run nothing when it is imported, and export a function returning the schema', async () => {
    const ran = await run(host, app, [join(dist, 'extension.mjs')]);

    // two lines and both ours: the app's help, a command, or an exit code set by
    // `main()` would each be another
    expect(ran.stderr).toBe('');
    expect(ran.code).toBe(0);
    expect(
      ran.stdout
        .trimEnd()
        .split('\n')
        .map((line) => JSON.parse(line))
    ).toEqual([
      { exports: ['default'], kind: 'function' },
      {
        commands: ['hello'],
        desc: 'An app another one mounts',
        exitCode: null,
        name: 'extapp',
        // baked from the manifest, as the executable's own is
        version: '1.2.3',
      },
    ]);
  });

  it('should load by require(), so a packaged binary could load it: no top-level await anywhere it reaches', async () => {
    const file = join(tempDir('sigil-extension-require-'), 'host.cjs');
    writeFileSync(file, REQUIRE_HOST);

    const ran = await run(file, app, [join(dist, 'extension.mjs')]);

    expect(ran.stderr).toBe('');
    expect(ran.code).toBe(0);
    expect(JSON.parse(ran.stdout)).toEqual({ kind: 'function', name: 'extapp' });
  });

  it('should leave the executable running the same app', async () => {
    const hello = await run(join(dist, 'extension-app.mjs'), app, ['hello', '--loud']);
    expect(hello.stdout).toBe('HELLO\n');
    expect(hello.stderr).toBe('');

    const version = await run(join(dist, 'extension-app.mjs'), app, ['--version']);
    expect(version.stdout).toBe('1.2.3\n');
  });

  it('should share the commands with the executable rather than carry a copy of each', () => {
    // two inputs over one graph: a command module is one chunk, not one per entry
    const chunks = readdirSync(join(dist, 'chunks')).filter((name) => name.endsWith('.mjs'));
    expect(chunks.filter((name) => name.startsWith('hello-'))).toHaveLength(1);
  });

  it('should render a schema that rejects through errorHandler in the executable, and leave it to the host in the module', async () => {
    const env = { EXTENSION_APP: 'reject' };

    // the executable keeps the routing it always had for what goes wrong before
    // `main()` exists
    const exe = await run(join(dist, 'extension-app.mjs'), app, ['--help'], env);
    expect(exe.stderr).toBe('Error: schema rejected\n');
    expect(exe.code).toBe(4);

    // and the module hands the rejection to whoever called it
    const mounted = await run(host, app, [join(dist, 'extension.mjs')], env);
    expect(mounted.code).toBe(0);
    expect(mounted.stdout.trimEnd().split('\n').at(-1)).toBe('{"rejected":"schema rejected"}');
  });
});

describe('an app that does not ask to be mounted', () => {
  it('should build exactly the one file it always did', async () => {
    const app = linkedFixture(fixture, 'sigil-extension-none-');
    editManifest(app, (json) => delete json.sigil);

    const ran = await run(cli, app, ['build', '--quiet']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toBe('');
    expect(existsSync(join(app, 'dist', 'extension.mjs'))).toBe(false);
    expect(existsSync(join(app, 'dist', 'extension-app.mjs'))).toBe(true);
  }, 60_000);
});

describe('the sigil key naming a file the build does not produce', () => {
  /** A copy whose key says `key`. */
  function appWith(key: unknown): string {
    const app = linkedFixture(fixture, 'sigil-extension-key-');
    editManifest(app, (json) => {
      json.sigil = { extension: key };
    });
    return app;
  }

  it('should be a warning from check, naming the file the build writes', async () => {
    const ran = await run(cli, appWith('./dist/ext.mjs'), ['check']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('package.json: warning:');
    expect(ran.stderr).toContain('names ./dist/ext.mjs');
    expect(ran.stderr).toContain('writes the extension to ./dist/extension.mjs');
    expect(ran.stderr).toContain('1 warning');
  });

  it('should be a warning from build, which still writes the module', async () => {
    const app = appWith('./dist/ext.mjs');
    const ran = await run(cli, app, ['build', '--quiet']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('names ./dist/ext.mjs');
    expect(existsSync(join(app, 'dist', 'extension.mjs'))).toBe(true);
  }, 60_000);

  it('should spell a hidden output directory as a path below the app', async () => {
    const app = appWith('./dist/extension.mjs');
    const ran = await run(cli, app, ['build', '--quiet', '--out', '.built']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('writes the extension to ./.built/extension.mjs');
  }, 60_000);

  it('should be asked of the directory the build was told to write into', async () => {
    const app = appWith('./dist/extension.mjs');
    const ran = await run(cli, app, ['build', '--quiet', '--out', 'elsewhere']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('writes the extension to ./elsewhere/extension.mjs');
    expect(existsSync(join(app, 'elsewhere', 'extension.mjs'))).toBe(true);
  }, 60_000);

  it.each([[true], [''], [42]])('should be a warning when it is not a path: %j', async (key) => {
    const ran = await run(cli, appWith(key), ['check']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('must be the path of the module a host mounts');
  });

  it('should leave the manifest exactly as the author wrote it', async () => {
    const app = appWith('./dist/ext.mjs');
    const before = readFileSync(join(app, 'package.json'), 'utf-8');

    await run(cli, app, ['build', '--quiet']);

    expect(readFileSync(join(app, 'package.json'), 'utf-8')).toBe(before);
  }, 60_000);

  it('should say nothing when the key is right', async () => {
    const ran = await run(cli, appWith('dist/extension.mjs'), ['check']);

    expect(ran.stderr).not.toContain('warning');
    expect(ran.code).toBe(0);
  });
});

describe('a mountable app with no description', () => {
  /** A copy whose manifest says `description` is `value`, or has none for `undefined`. */
  function appWith(value: unknown, key = true): string {
    const app = linkedFixture(fixture, 'sigil-extension-description-');
    editManifest(app, (json) => {
      if (value === undefined) {
        delete json.description;
      } else {
        json.description = value;
      }
      if (!key) {
        delete json.sigil;
      }
    });
    return app;
  }

  it.each([[undefined], [''], ['   '], [42]])(
    'should be a warning from check, saying why a host needs it: %j',
    async (value) => {
      const ran = await run(cli, appWith(value), ['check']);

      expect(ran.code, ran.stderr).toBe(0);
      expect(ran.stderr).toContain('package.json: warning:');
      expect(ran.stderr).toContain(
        '"description" in package.json is missing, empty or not a string'
      );
      expect(ran.stderr).toContain('without importing the module');
      expect(ran.stderr).toContain('1 warning');
    }
  );

  it('should be a warning from build, which still writes the module and the manifest as it was', async () => {
    const app = appWith('');
    const before = readFileSync(join(app, 'package.json'), 'utf-8');
    const ran = await run(cli, app, ['build', '--quiet']);

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).toContain('"description" in package.json is missing, empty or not a string');
    expect(existsSync(join(app, 'dist', 'extension.mjs'))).toBe(true);
    expect(readFileSync(join(app, 'package.json'), 'utf-8')).toBe(before);
  }, 60_000);

  it('should be said beside a key that is wrong, not instead of it', async () => {
    const app = appWith(undefined);
    editManifest(app, (json) => {
      json.sigil = { extension: './dist/ext.mjs' };
    });
    const ran = await run(cli, app, ['check']);

    expect(ran.stderr).toContain('names ./dist/ext.mjs');
    expect(ran.stderr).toContain('"description" in package.json is missing');
    expect(ran.stderr).toContain('2 warnings');
  });

  it('should stay silent for an app that does not ask to be mounted', async () => {
    const ran = await run(cli, appWith(undefined, false), ['check']);

    expect(ran.stderr).not.toContain('warning');
    expect(ran.code).toBe(0);
  });

  it('should stay silent when it has one', async () => {
    const ran = await run(cli, appWith('Does a thing'), ['check']);

    expect(ran.stderr).not.toContain('warning');
    expect(ran.code).toBe(0);
  });
});

describe('what a mountable build refuses', () => {
  it('should refuse an executable of the app’s own, which calls main() itself', async () => {
    const app = linkedFixture(fixture, 'sigil-extension-bin-');
    writeFileSync(
      join(app, 'own.mjs'),
      "import { main } from '@ttylabs/sigil';\nawait main({ schema: { name: 'own' } });\n"
    );

    const ran = await run(cli, app, ['build', '--quiet', '--bin', 'own.mjs']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('Cannot combine --bin with the "sigil.extension" key');
    expect(existsSync(join(app, 'dist'))).toBe(false);
  }, 60_000);

  it('should refuse a name that would write the executable over the extension', async () => {
    const app = linkedFixture(fixture, 'sigil-extension-name-');

    const ran = await run(cli, app, ['build', '--quiet', '--name', 'extension']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('the executable would be written over the extension');
  }, 60_000);

  it('should refuse that name in any case, which a case-insensitive disk would write over', async () => {
    const app = linkedFixture(fixture, 'sigil-extension-case-');

    const ran = await run(cli, app, ['build', '--quiet', '--name', 'Extension']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('the executable would be written over the extension');
    expect(existsSync(join(app, 'dist'))).toBe(false);
  }, 60_000);

  it('should refuse to be CommonJS, which is the form a packaged binary takes', async () => {
    const found = discoverApp(fixture);

    await expect(
      bundleApp({
        app: found,
        binName: 'extension-app',
        extension: true,
        form: 'cjs',
        out: tempDir('sigil-extension-cjs-'),
        sourcemap: false,
        tree: resolveCommandTree(join(fixture, 'commands')),
      })
    ).rejects.toThrow(/as CommonJS/);
  });
});

describe('the generated modules', () => {
  const options = {
    from: join(fixture, 'node_modules', '.sigil', 'x'),
    schemaModule: join(fixture, 'index.js'),
    tree: resolveCommandTree(join(fixture, 'commands')),
  };

  it('should hold everything up to compose() in the extension and no call to main()', () => {
    const source = generateExtension(options);

    expect(source).not.toContain('main(');
    expect(source).not.toMatch(/^#!/);
    expect(source).toContain('function compose(schema)');
    // called with what the host knows, so that this copy of the runtime can load a catalog
    expect(source).toContain('export default async (context) => {');
    expect(source).toContain('await loadMountedCatalog(context, schema.locales);');
    // and what it was called with reaches the app's own schema function (SIG-1060), where
    // the executable, which nothing mounted, calls it with nothing
    expect(source).toContain("typeof declared === 'function' ? declared(context) : declared");
    expect(generateBin(options)).toContain(
      "typeof declared === 'function' ? declared() : declared"
    );
  });

  it('should leave the executable no way to load a catalog but its own main()', () => {
    const source = generateBin({ ...options, extension: './extension.mjs' });

    expect(source).not.toContain('loadMountedCatalog');
  });

  it('should have the executable import the extension and keep the pre-main routing', () => {
    const source = generateBin({ ...options, extension: './extension.mjs' });

    expect(source).toMatch(/^#!\/usr\/bin\/env node/);
    expect(source).toContain('import schema from "./extension.mjs"');
    expect(source).toContain('main({ schema })');
    expect(source).toContain('errorHandler(err');
    expect(source).not.toContain('function compose');
  });

  it('should leave an executable with no extension exactly as it was', () => {
    const source = generateBin(options);

    expect(source).toContain('function compose(schema)');
    expect(source).toContain('main({ schema })');
    expect(source).not.toContain('extension.mjs');
  });

  it('should read what the app exported the same way in both', () => {
    const exported =
      /const exported = \{ \.\.\.app \};\nconst declared = exported\.default \?\? exported\.schema;/;

    expect(generateExtension(options)).toMatch(exported);
    expect(generateBin(options)).toMatch(exported);
  });

  it('should refuse a CommonJS extension', () => {
    expect(() => generateBin({ ...options, extension: './extension.mjs', wrap: true })).toThrow(
      /ES module/
    );
  });
});

describe('sigil new', () => {
  const OPTIONS: ScaffoldOptions = {
    language: 'ts',
    layout: 'multi',
    linter: 'none',
    manager: 'pnpm',
    name: 'ext',
    version: '0.0.1',
    versions: { '@types/node': '26.6.2', typescript: '7.0.2', vitest: '5.0.3' },
  };

  /** The scaffold's manifest. */
  function manifest(overrides: Partial<ScaffoldOptions> = {}): Record<string, unknown> {
    const file = scaffold({ ...OPTIONS, ...overrides }).find((f) => f.path === 'package.json');
    return JSON.parse(file!.contents) as Record<string, unknown>;
  }

  const variants = (['single', 'multi'] as const).flatMap((layout) =>
    (['js', 'ts'] as const).map((language) => ({ language, layout }))
  );

  it.each(variants)(
    'should scaffold a mountable app by default: $layout, $language',
    ({ language, layout }) => {
      const json = manifest({ language, layout });

      expect(json.sigil).toEqual({
        extension: './dist/extension.mjs',
        shared: './dist/extension.shared.mjs',
      });
      // and it is still a program of its own: the key is beside the bin
      expect(json.bin).toEqual({ ext: './dist/ext.mjs' });
    }
  );

  it('should scaffold a mountable app with a full-screen app in it, whatever the syntax', () => {
    for (const syntax of ['jsx', 'ui'] as const) {
      const json = manifest({ syntax, tui: { at: 'root' } });

      expect(json.sigil).toEqual({
        extension: './dist/extension.mjs',
        shared: './dist/extension.shared.mjs',
      });
    }
  });

  it('should declare the runtime range a host checks, from the version it scaffolds with', () => {
    // the one key a host reads for the shared form (SIG-1013), and a range rather than the
    // exact version `dependencies` pins
    expect(manifest().peerDependencies).toEqual({ '@ttylabs/sigil': '^0.0.1' });
    expect(manifest({ version: '1.4.2' }).peerDependencies).toEqual({
      '@ttylabs/sigil': '^1.4.2',
    });
  });

  it('should name the file the build writes, so that check is quiet on a fresh scaffold', () => {
    const key = (manifest().sigil as { extension: string }).extension;

    // the whole path, not the file name: `sigil build` writes into `dist` unless told otherwise
    expect(key).toBe(`./dist/${EXTENSION_FILE}`);
  });

  it.each(variants)(
    'should describe the app in the manifest as the schema does, so a host has a line to list: $layout, $language',
    ({ language, layout }) => {
      const files = scaffold({ ...OPTIONS, language, layout });
      const entry = files.find((f) => f.path === `src/index.${language}`)!.contents;
      const schemaDesc = /^ {2}desc: '(.*)',$/m.exec(entry)?.[1];

      expect(schemaDesc).toBe(appDesc('ext'));
      expect(manifest({ language, layout }).description).toBe(schemaDesc);
    }
  );

  it('should describe a full-screen app in the manifest as its schema does', () => {
    for (const syntax of ['jsx', 'ui'] as const) {
      const files = scaffold({ ...OPTIONS, syntax, tui: { at: 'root' } });
      const entry = files.find((f) => f.path === 'src/index.ts')!.contents;

      expect(/^ {2}desc: '(.*)',$/m.exec(entry)?.[1]).toBe(manifest().description);
    }
  });

  it('should say what the key does, and how to opt out, in the readme', () => {
    const readme = scaffold(OPTIONS).find((f) => f.path === 'README.md')!.contents;

    expect(readme).toContain('"sigil": { "extension": "./dist/extension.mjs" }');
    expect(readme).toContain('Delete the key to opt out');
  });

  it('should tell an agent the same, in the AGENTS.md it writes', () => {
    const agents = scaffold(OPTIONS).find((f) => f.path === 'AGENTS.md')!.contents;

    expect(agents).toContain('"sigil": { "extension": "./dist/extension.mjs" }');
    expect(agents).toContain('Delete the key to opt out');
  });

  it('should refuse the one name its own build could not write, for every scaffold', async () => {
    const ran = await run(cli, tempDir('sigil-extension-called-'), [
      'new',
      'extension',
      '--yes',
      '--no-install',
      '--no-git',
    ]);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('reserved for the module a host mounts');
    // and it is the name rule that says so, which the prompt asks as well
    expect(nameProblem('extension')).toContain('reserved for the module a host mounts');
  });

  it('should refuse the name of the shared form as well, which its build could not write either', async () => {
    const ran = await run(cli, tempDir('sigil-extension-shared-called-'), [
      'new',
      'extension.shared',
      '--yes',
      '--no-install',
      '--no-git',
    ]);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('reserved for the module a host mounts');
    expect(nameProblem('extension.shared')).toContain('reserved for the module a host mounts');
    // only the exact names: a longer one is a name like any other
    expect(nameProblem('extension.shared.x')).toBeUndefined();
    expect(nameProblem('my.extension')).toBeUndefined();
  });

  it('should have no flag for it any more, so that a script that passes one fails', async () => {
    const ran = await run(cli, tempDir('sigil-extension-flag-'), [
      'new',
      'mounted',
      '--extension',
      '--yes',
      '--no-install',
      '--no-git',
    ]);

    expect(ran.code).not.toBe(0);
    expect(ran.stderr).toContain('Unknown option "--extension"');
  });

  describe('an app with no flag passed', () => {
    const parent = tempDir('sigil-extension-new-');
    const host = hostScript();
    let app: string;
    let built: Awaited<ReturnType<typeof run>>;

    beforeAll(async () => {
      const made = await run(cli, parent, [
        'new',
        'mounted',
        '--lang',
        'js',
        '--layout',
        'single',
        '--yes',
        '--no-install',
        '--no-git',
        '--pm',
        'npm',
      ]);
      expect(made.code, made.stderr).toBe(0);

      // linked rather than installed, as the fixture above is
      app = linkedFixture(join(parent, 'mounted'), 'sigil-extension-scaffold-');
      built = await run(cli, app, ['build', '--quiet']);
    }, 60_000);

    it('should carry the key the command wrote', () => {
      const written = JSON.parse(readFileSync(join(app, 'package.json'), 'utf-8')) as {
        bin?: unknown;
        sigil?: unknown;
      };

      expect(written.sigil).toEqual({
        extension: './dist/extension.mjs',
        shared: './dist/extension.shared.mjs',
      });
      expect(written.bin).toEqual({ mounted: './dist/mounted.mjs' });
    });

    it('should build the module the key names, with nothing said about it', () => {
      expect(built.code, built.stderr).toBe(0);
      expect(built.stderr).toBe('');
      expect(existsSync(join(app, 'dist', 'extension.mjs'))).toBe(true);
      // and the shared form beside it, which the same key names (SIG-1013)
      expect(existsSync(join(app, 'dist', 'extension.shared.mjs'))).toBe(true);
      expect(existsSync(join(app, 'dist', 'mounted.mjs'))).toBe(true);
    });

    it('should be importable, and hand back its schema without running', async () => {
      const ran = await run(host, app, [join(app, 'dist', 'extension.mjs')]);

      expect(ran.stderr).toBe('');
      expect(ran.code).toBe(0);
      const lines = ran.stdout
        .trimEnd()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(lines).toHaveLength(2);
      expect(lines[1]).toMatchObject({ exitCode: null, name: 'mounted' });
    });
  });
});
