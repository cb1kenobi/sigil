import { main } from '../../src/index.js';
import {
  importModule,
  useModuleImporter,
  withModuleImports,
} from '../../src/parser/command/import-module.js';
import { runCommand } from '../../src/testing/command.js';
import type { Schema } from '../../src/types.js';
import { CLIError, isCLIError } from '../../src/util/cli-error.js';
import { escapeControls } from '../../src/util/escape-controls.js';
import { tempDir } from '../temp.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `importModule`, which is how a test lets its runner import what node cannot
 * (SIG-431).
 *
 * `runCommand()` reached a command module through `main()`, and `main()` imported
 * it with node's own `import()` -- so a scaffolded app whose command imports a
 * `.tsx` component failed its own test once `@ttylabs/sigil` was installed, with
 * `Unknown file extension ".tsx"`. The option replaces that `import()` for one
 * call. The end-to-end proof is `new-tui.test.ts` in `@ttylabs/cli`, which runs
 * the scaffold's own test against an installed copy; this file pins what reaches
 * the option, from every place a module the app declared is imported.
 *
 * Every module written here says `file` and every module an importer hands back
 * says `importer`, so which of the two ran is read off what was printed rather
 * than off whether something failed.
 */

/** The exit code the worker had, so that a failing run never leaves one behind. */
afterEach(() => {
  expect(process.exitCode, 'a run left an exit code on the worker').toBeUndefined();
});

/** Writes a file, making its directory. */
function write(path: string, contents: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

/** A command module that says where it came from. */
function commandModule(said: string): string {
  return `export default { desc: 'from ${said}', run() { process.stdout.write('${said}\\n'); } };\n`;
}

/**
 * An importer that records each URL it is handed and answers with a command of
 * its own.
 */
function importer(): { importModule: (url: string) => Promise<unknown>; seen: string[] } {
  const seen: string[] = [];
  return {
    importModule(url: string): Promise<unknown> {
      seen.push(url);
      return Promise.resolve({
        default: {
          desc: 'from importer',
          run() {
            process.stdout.write('importer\n');
          },
        },
      });
    },
    seen,
  };
}

describe('importModule', () => {
  it("should import a routed command module through the caller's importModule, which node's import cannot load", async () => {
    const dir = tempDir('sigil-import-module-');
    const ops = join(dir, 'commands', 'ops.js');
    write(ops, commandModule('file'));
    const schema: Schema = { commands: join(dir, 'commands'), name: 'demo' };
    const { importModule, seen } = importer();

    const ran = await runCommand({ argv: ['ops'], importModule, schema });

    expect(ran.code, ran.err).toBe(0);
    expect(ran.out).toBe('importer\n');
    // the `file:` URL, which is what node's own `import()` is handed
    expect(seen).toEqual([pathToFileURL(ops).href]);

    // and without one, the module on disk, through node's
    const plain = await runCommand({ argv: ['ops'], schema });
    expect(plain.out).toBe('file\n');
  });

  it('should import a command declared by path, and a directory command with its index', async () => {
    const dir = tempDir('sigil-import-module-');
    const build = join(dir, 'build.js');
    const index = join(dir, 'db', 'index.js');
    const migrate = join(dir, 'db', 'migrate.js');
    write(build, commandModule('file'));
    write(index, commandModule('file'));
    write(migrate, commandModule('file'));
    const schema: Schema = { commands: { build, db: join(dir, 'db') }, name: 'demo' };

    const first = importer();
    const built = await runCommand({ argv: ['build'], importModule: first.importModule, schema });
    expect(built.out).toBe('importer\n');
    expect(first.seen).toEqual([pathToFileURL(build).href]);

    const second = importer();
    const migrated = await runCommand({
      argv: ['db', 'migrate'],
      importModule: second.importModule,
      schema,
    });
    expect(migrated.out).toBe('importer\n');
    expect(second.seen).toEqual([pathToFileURL(index).href, pathToFileURL(migrate).href]);
  });

  it("should import a package's entry through it, which happens while the schema is built", async () => {
    // a package a declaration points at is imported by `initCommand()` before any
    // argv is read, so it is the import site furthest from `loadCommand()`
    const dir = tempDir('sigil-import-module-');
    const entry = join(dir, 'pkg', 'lib', 'main.js');
    write(
      join(dir, 'pkg', 'package.json'),
      JSON.stringify({ exports: { '.': { import: './lib/main.js' } }, name: 'pkg', type: 'module' })
    );
    write(entry, commandModule('file'));
    const seen: string[] = [];

    // the module a package exports names the command, so a name only the
    // importer's module carries is reachable only if the import that named it --
    // the one made while the schema was built -- went through the importer
    const ran = await runCommand({
      argv: ['renamed'],
      importModule(url) {
        seen.push(url);
        return Promise.resolve({ default: { name: 'renamed', run: () => 'importer' } });
      },
      schema: { commands: [join(dir, 'pkg')], name: 'demo' },
    });

    expect(ran.code, ran.err).toBe(0);
    expect(ran.result).toEqual({ ok: true, value: 'importer' });
    // asked again when argv matched it, which a module cache answers with one
    // evaluation -- node's, or vitest's
    expect(new Set(seen)).toEqual(new Set([pathToFileURL(entry).href]));
  });

  it('should import through it for help, which loads a command to describe it', async () => {
    const dir = tempDir('sigil-import-module-');
    const ops = join(dir, 'commands', 'ops.js');
    write(ops, commandModule('file'));
    const { importModule, seen } = importer();

    const ran = await runCommand({
      argv: ['help', 'ops'],
      importModule,
      schema: { commands: join(dir, 'commands'), name: 'demo' },
    });

    expect(ran.code, ran.err).toBe(0);
    expect(ran.out).toContain('from importer');
    expect(seen).toEqual([pathToFileURL(ops).href]);
  });

  it('should keep two calls at once to their own importers', async () => {
    // `main()` itself runs concurrently, unlike `runCommand()`, and each call's
    // imports read that call's option. Each importer waits, so the two loads
    // overlap rather than running one after the other
    const dir = tempDir('sigil-import-module-');
    write(join(dir, 'commands', 'ops.js'), commandModule('file'));
    const schema: Schema = { commands: join(dir, 'commands'), name: 'demo' };
    const answered: string[] = [];
    const slow = (said: string) => async (): Promise<unknown> => {
      await new Promise((settle) => setTimeout(settle, 20));
      answered.push(said);
      return { default: { run: () => said } };
    };

    const [a, b] = await Promise.all([
      main({ argv: ['ops'], importModule: slow('a'), schema }),
      main({ argv: ['ops'], importModule: slow('b'), schema }),
    ]);

    expect([a, b]).toEqual([
      { ok: true, value: 'a' },
      { ok: true, value: 'b' },
    ]);
    expect(answered.sort()).toEqual(['a', 'b']);
  });

  it('should not reach a nested main() that was not given one', async () => {
    // a command that composes another app runs it under that call's own options,
    // which is the rule `settings` follows: a nested call uses node's import
    // unless it is handed an importer of its own
    const dir = tempDir('sigil-import-module-');
    write(join(dir, 'inner', 'ops.js'), commandModule('file'));
    const inner: Schema = { commands: join(dir, 'inner'), name: 'inner' };
    const seen: string[] = [];

    const ran = await runCommand({
      argv: ['outer'],
      importModule(url) {
        seen.push(url);
        return Promise.resolve({ default: {} });
      },
      schema: {
        commands: {
          outer: {
            async run() {
              await main({ argv: ['ops'], schema: inner });
            },
          },
        },
        name: 'demo',
      },
    });

    expect(ran.code, ran.err).toBe(0);
    expect(ran.out).toBe('file\n');
    expect(seen).toEqual([]);
  });

  it('should refuse an importModule that is not a function, through the error path', async () => {
    const ran = await runCommand({
      argv: [],
      importModule: 'nope' as unknown as () => Promise<unknown>,
      schema: { name: 'demo' },
    });

    expect(ran.code).toBe(1);
    expect(ran.err).toMatch(/^TypeError: Expected importModule to be a function\n {4}at /);
  });
});

/**
 * What the default does in a Node single executable (SIG-998).
 *
 * `process.getBuiltinModule()` is what answers "is this a SEA", so it is what is
 * stood in for -- `isSea()` is the one thing a test process cannot be, and the
 * real thing is proved in a built binary by `packages/cli/test/extension-bundled.test.ts`.
 * Everything below the question is real: node's own `createRequire()` loads the
 * files, so what is compared is what a caller of `import()` would have read.
 */
describe('importModule in a single executable', () => {
  /** Makes `isSea()` answer as given for the length of one test. */
  function asSea(isSea: boolean, stand: Record<string, unknown> = {}): void {
    const real = process.getBuiltinModule.bind(process);
    vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) => {
      if (id === 'node:sea') {
        return { isSea: () => isSea };
      }
      return id in stand ? stand[id] : real(id as 'node:fs');
    }) as typeof process.getBuiltinModule);
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should load through require(), rooted at the executable, and not through import()', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'mod.mjs');
    write(file, "export default { from: 'import' };\n");

    const seen: unknown[] = [];
    asSea(true, {
      'node:module': {
        createRequire(from: string) {
          seen.push(from);
          return (path: string) => {
            seen.push(path);
            return { from: 'require' };
          };
        },
      },
    });

    const loaded = (await importModule(pathToFileURL(file).href)) as { default: unknown };

    expect(loaded.default).toEqual({ from: 'require' });
    // the executable, which is what makes an absolute path loadable, and the path
    // rather than the URL, which is what `require()` takes
    expect(seen).toEqual([process.execPath, file]);
  });

  it('should load an ES module, with its default, as import() does', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'mod.mjs');
    write(file, "import { two } from './dep.mjs';\nexport default { two };\n");
    write(join(dir, 'dep.mjs'), 'export const two = 2;\n');
    asSea(true);

    const loaded = (await importModule(pathToFileURL(file).href)) as { default: unknown };

    expect(loaded.default).toEqual({ two: 2 });
  });

  it('should hand back a CommonJS module as its default, as import() does', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'mod.cjs');
    write(file, "module.exports = { name: 'cjs', run() {} };\n");
    asSea(true);

    const loaded = (await importModule(pathToFileURL(file).href)) as {
      default: { name: string };
      name: string;
    };

    expect(loaded.default.name).toBe('cjs');
    // named exports of a CommonJS module are on the namespace too
    expect(loaded.name).toBe('cjs');
  });

  it('should keep the properties of a CommonJS function export, as import() does', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'fn.cjs');
    write(
      file,
      "function create() { return { from: 'fn' }; }\nmodule.exports = create;\nmodule.exports.desc = 'seen';\n"
    );
    asSea(true);

    const loaded = (await importModule(pathToFileURL(file).href)) as {
      default: () => unknown;
      desc: string;
    };

    expect(loaded.default()).toEqual({ from: 'fn' });
    expect(loaded.desc).toBe('seen');
  });

  it('should refuse a module with a top-level await, naming the file and the reason', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'awaits.mjs');
    write(file, "await Promise.resolve();\nexport default { name: 'awaits' };\n");
    asSea(true);

    const thrown = await importModule(pathToFileURL(file).href).catch((e: unknown) => e);

    expect(isCLIError(thrown)).toBe(true);
    expect((thrown as Error).message).toContain(file);
    expect((thrown as Error).message).toMatch(/top-level `await`/u);
    expect((thrown as Error).message).toMatch(/packaged binary cannot load/u);
    expect(((thrown as Error).cause as { code?: string }).code).toBe('ERR_REQUIRE_ASYNC_MODULE');
  });

  it('should tell a routed module with a top-level await as a report, not as a crash (SIG-1037)', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'commands', 'awaits.mjs');
    write(
      file,
      "await Promise.resolve();\nexport default { run() { process.stdout.write('ran\\n'); } };\n"
    );
    asSea(true);

    const ran = await runCommand({
      argv: ['awaits'],
      schema: { commands: join(dir, 'commands'), name: 'demo' },
    });

    expect(ran.code).toBe(1);
    // the path as the report spells it, which is the URL's round trip
    expect(ran.err).toContain(escapeControls(fileURLToPath(pathToFileURL(file))));
    expect(ran.err).toMatch(/top-level `await`/u);
    expect(ran.err).not.toContain('Failed to load command module');
    // a report is one line and not a stack
    expect(ran.err).not.toMatch(/^\s+at /mu);
  });

  it('should still wrap a CLIError a routed module threw while it evaluated, whatever it says', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'commands', 'throws.mjs');
    // the module exists, and what evaluating it throws is a `CLIError` that says the same
    // words as the real one with Node's own code on it: a module's own report is a
    // crash in that module, which is what the wrap says
    write(file, 'export default {};\n');
    asSea(true, {
      'node:module': {
        createRequire: () => () => {
          throw new CLIError('a packaged binary cannot load a module that has a top-level await', {
            code: 'ERR_REQUIRE_ASYNC_MODULE',
          });
        },
      },
    });

    const ran = await runCommand({
      argv: ['throws'],
      schema: { commands: join(dir, 'commands'), name: 'demo' },
    });

    expect(ran.code).toBe(1);
    expect(ran.err).toContain('Failed to load command module');
  });

  it('should let any other failure through as it was', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'throws.mjs');
    write(file, "throw new RangeError('from the module');\n");
    asSea(true);

    const thrown = await importModule(pathToFileURL(file).href).catch((e: unknown) => e);

    expect(thrown).toBeInstanceOf(RangeError);
    expect(isCLIError(thrown)).toBe(false);
  });

  it('should keep import() when it is not a single executable, a top-level await included', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'awaits.mjs');
    write(file, "await Promise.resolve();\nexport default { name: 'awaits' };\n");
    asSea(false);

    const loaded = (await importModule(pathToFileURL(file).href)) as { default: unknown };

    expect(loaded.default).toEqual({ name: 'awaits' });
  });

  it('should keep import() where there is no node:sea to ask, which is a Bun binary', async () => {
    const dir = tempDir('sigil-import-module-sea-');
    const file = join(dir, 'awaits.mjs');
    write(file, "await Promise.resolve();\nexport default { name: 'awaits' };\n");
    vi.spyOn(process, 'getBuiltinModule').mockImplementation(
      (() => undefined) as typeof process.getBuiltinModule
    );

    const loaded = (await importModule(pathToFileURL(file).href)) as { default: unknown };

    expect(loaded.default).toEqual({ name: 'awaits' });
  });

  it("should still prefer the caller's importModule over either", async () => {
    asSea(true);
    const { importModule: mine, seen } = importer();
    let url = '';

    await withModuleImports(async () => {
      useModuleImporter(mine);
      url = pathToFileURL(join(tempDir('sigil-import-module-sea-'), 'x.mjs')).href;
      await importModule(url);
    });

    expect(seen).toEqual([url]);
  });
});
