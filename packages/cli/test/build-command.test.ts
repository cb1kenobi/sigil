import { displayPath } from '../src/build/index.ts';
import { run } from '../src/index.js';
import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { tempDir } from './temp.ts';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/**
 * Runs the CLI with both streams captured.
 *
 * `console.warn` is captured into `err` beside `process.stderr.write`, and it is
 * not decoration: rolldown logs through `console.warn`, and vitest replaces
 * `globalThis.console` with a reporter of its own -- so a spy on
 * `process.stderr.write` never sees a bundler warning and any assertion about
 * one passes whatever the build did. Found by sabotage: removing the code that
 * suppresses a warning left the assertion green and printed the warning to the
 * terminal.
 */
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

/** Every `.mjs` the build wrote, joined -- the bundle's code and not its maps. */
function bundledCode(dir: string): string {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mjs'))
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf-8'))
    .join('');
}

/**
 * `sigil build` as a command, which is the half `bundle.test.ts` does not
 * cover: what it refuses, and what it says about what it made.
 */
describe('sigil build', () => {
  let exitCode: typeof process.exitCode;
  let out: string;

  beforeEach(() => {
    exitCode = process.exitCode;
    out = mkdtempSync(join(tmpdir(), 'sigil-build-cmd-'));
  });

  afterEach(() => {
    process.exitCode = exitCode;
    rmSync(out, { force: true, recursive: true });
    vi.restoreAllMocks();
  });

  it('should build an app and say what it made', async () => {
    const { err, out: stdout } = await sigil('build', join(fixtures, 'buildable'), '--out', out);

    expect(existsSync(join(out, 'buildable.mjs'))).toBe(true);
    expect(stdout).toContain('entry');
    // a chunk the entry imports statically loads with it, and says so; the rest
    // are reached through an `import()`, the runtime's own among them, which
    // may be on every run -- so `dynamic`, and never the `lazy` that claimed
    // a command had to ask for the parser
    expect(stdout).toMatch(/^chunks\/\S+\s+[\d.]+ kB\s+startup$/m);
    expect(stdout).toMatch(/^chunks\/\S+\s+[\d.]+ kB\s+dynamic$/m);
    expect(stdout).not.toMatch(/\blazy$/m);
    expect(err).toContain('4 commands');
    expect(process.exitCode).toBeFalsy();
  }, 60_000);

  it('should build a single-command app, whose schema is the command', async () => {
    // the `--layout single` layout. It was refused outright with `no "commands" found`,
    // so it ran from source and could not be built -- the works-unbundled,
    // fails-built divergence the shared route rules exist to prevent, arriving
    // through the schema rather than through a route.
    //
    // What is asserted is that the executable **answers**, not only that the
    // build exited zero: the bundle is where the generated entry's baked
    // `commands` meets a schema that has a root `run` instead, and a build that
    // wrote an app which then does nothing is the defect this is a fix for
    const { err } = await sigil('build', join(fixtures, 'discover', 'single-app'), '--out', out);

    expect(err).not.toContain('no "commands" found');
    // not `0 commands`, which is what a tree the build failed to read says
    expect(err).toContain('the root command');
    expect(process.exitCode).toBeFalsy();

    const named = spawnSync(process.execPath, [join(out, 'single-app.mjs'), 'Ada'], {
      encoding: 'utf-8',
    });

    expect(named.status, named.stderr).toBe(0);
    expect(named.stdout).toBe('hello Ada\n');

    const bare = spawnSync(process.execPath, [join(out, 'single-app.mjs')], {
      encoding: 'utf-8',
    });

    expect(bare.status, bare.stderr).toBe(0);
    expect(bare.stdout).toBe('hello world\n');
  }, 60_000);

  it('should register a scoped package as the name after its scope, built as from source', async () => {
    // SIG-389. `@acme/deploy` was `acme/deploy`, a command nobody could type, and
    // the build and the runtime read it through one function so a built app
    // answers to what the source run answers to. Asserted by running the bundle,
    // since a tree the build read right and baked wrong looks identical in a log
    const { err } = await sigil('build', join(fixtures, 'discover', 'route-names'), '--out', out);

    expect(err).toContain('2 commands');
    expect(process.exitCode).toBeFalsy();

    const run = (...argv: string[]) =>
      spawnSync(process.execPath, [join(out, 'route-names.mjs'), ...argv], { encoding: 'utf-8' });

    const deploy = run('deploy');
    expect(deploy.status, deploy.stderr).toBe(0);
    expect(deploy.stdout).toBe('deployed\n');

    // the alias a commands.json gave it, keyed by the name it registers as
    expect(run('d').stdout).toBe('deployed\n');
    expect(run('acme/deploy').status).not.toBe(0);

    // and the hidden route is still routed, and still not listed
    expect(run('secret').stdout).toBe('secret\n');
    const help = run('--help');
    expect(help.stdout).toContain('deploy');
    expect(help.stdout).not.toContain('acme/deploy');
    expect(help.stdout).not.toContain('secret');
  }, 60_000);

  it("should keep the walked commands beside an index module's own, built as from source", async () => {
    // SIG-1460. A built app has no directory to tell it that the placeholder's commands
    // were walked, so the module's `commands`, whatever their shape, replaced them
    await sigil('build', join(fixtures, 'discover', 'index-commands'), '--out', out);
    expect(process.exitCode).toBeFalsy();

    const run = (...argv: string[]) =>
      spawnSync(process.execPath, [join(out, 'index-commands.mjs'), ...argv], {
        encoding: 'utf-8',
      });

    for (const [argv, said] of [
      [['db', 'migrate'], 'migrated db\n'],
      [['db', 'status'], 'status\n'],
      [['log', 'migrate'], 'migrated log\n'],
      // an `index` listing its own sibling: the walked command has no file to compare
      // once built, and took the whole of `tail` down
      [['tail', 'migrate'], 'migrated tail\n'],
      // a directory holding only an `index` with `passthrough` (SIG-1489)
      [['pass', '--x', 'y'], '--x y\n'],
      // a replacement whose feature is off, by key and by list entry (SIG-1490)
      [['gated-map', 'migrate'], 'migrated gated-map\n'],
      [['gated-list', 'migrate'], 'migrated gated-list\n'],
    ] as const) {
      const result = run(...argv);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toBe(said);
    }

    const help = run('tail', '--help');
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain('migrate');
  }, 60_000);

  it('should walk a directory a schema key names, so the built app has its subcommands', async () => {
    // SIG-1487. The build resolved such a path to the directory's `index` and
    // dropped every other route without a word, or failed where there was none
    const app = join(fixtures, 'discover', 'keyed-directory');
    await sigil('build', app, '--out', out);
    expect(process.exitCode).toBeFalsy();

    const node = (args: string[]) =>
      spawnSync(process.execPath, args, { cwd: app, encoding: 'utf-8' });
    const source = `const { main } = await import('@ttylabs/sigil');
const { default: schema } = await import(${JSON.stringify(pathToFileURL(join(app, 'src', 'index.js')).href)});
await main({ schema, argv: process.argv.slice(1) });`;

    for (const [argv, said] of [
      // with an `index`, and the walked route beside it
      [['db'], 'ran db\n'],
      [['db', 'up'], 'ran up\n'],
      // no `index`, the key's alias, and what `commands.json` says
      [['l', 'follow'], 'ran tail\n'],
      // a nested command's map, and a directory beside a module of its name
      [['tool', 'data', 'load'], 'ran load\n'],
      // a package is still the one command its `exports` names
      [['packaged'], 'ran packaged\n'],
    ] as const) {
      for (const result of [
        node(['--input-type=module', '-e', source, '--', ...argv]),
        node([join(out, 'keyed-directory.mjs'), ...argv]),
      ]) {
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).toBe(said);
      }
    }

    const help = node([join(out, 'keyed-directory.mjs'), 'log', '--help']);
    expect(help.stdout).toContain('Follow the log');
    expect(node([join(out, 'keyed-directory.mjs'), 'packaged', 'internal']).status).not.toBe(0);
  }, 60_000);

  it('should refuse a directory a schema key names that the runtime refuses', async () => {
    // SIG-1487. Nothing in it could be a command, and two routes claim one name
    const app = linkedFixture(
      join(fixtures, 'discover', 'keyed-directory'),
      'sigil-build-keyed-refused-'
    );
    const commands = join(app, 'src', 'commands');
    rmSync(join(commands, 'db'), { recursive: true });
    mkdirSync(join(commands, 'db'));
    writeFileSync(join(commands, 'log', 'tail.mjs'), 'export default { run() {} };\n');

    const { err } = await sigil('build', app, '--out', out);

    expect(err).toContain('holds nothing that could be a command');
    expect(err).toContain('tail');
    expect(err).toContain('2 errors');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should refuse --bin beside a nested directory a schema key names', async () => {
    // SIG-1487. It is walked, so a bundle of the app's own executable has no
    // directory to walk, however deep the key is
    const app = linkedFixture(
      join(fixtures, 'discover', 'keyed-directory'),
      'sigil-build-keyed-bin-'
    );
    writeFileSync(
      join(app, 'src', 'index.js'),
      `export default { name: 'keyed-directory', baseDir: import.meta.dirname, commands: { tool: { commands: { data: './commands/data' } } } };\n`
    );

    const { err } = await sigil('build', app, '--out', out, '--bin', 'src/index.js');

    expect(err).toContain('Cannot combine --bin');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should refuse a path an index module gives in commands, which a built app cannot follow', async () => {
    // SIG-1488. The build and `sigil check` said nothing, and the built app failed
    // on every subcommand of the directory, the walked ones included
    const app = linkedFixture(
      join(fixtures, 'discover', 'index-commands'),
      'sigil-build-index-paths-'
    );
    const index = (name: string) => join(app, 'src', 'commands', name, 'index.js');
    mkdirSync(join(app, 'src', 'more'));
    writeFileSync(join(app, 'src', 'more', 'extra.js'), 'export default { run() {} };\n');
    // a string, a list, and a map with a path, a `path` property and a nested one
    writeFileSync(index('db'), "export default { commands: '../../more' };\n");
    writeFileSync(index('log'), "export default {\n  commands: ['../../more'],\n};\n");
    writeFileSync(
      index('tail'),
      `const map = {
  a: '../../more',
  b: { path: '../../more/extra.js' },
  c: { commands: ['./migrate.js'] },
  // the walked command replaced by a path for it, which a built app cannot import
  migrate: './migrate.js',
};
export default { commands: { ...map } };\n`
    );

    for (const command of [
      ['build', app, '--out', out],
      ['check', app],
    ]) {
      process.exitCode = 0;
      const { err } = await sigil(...command);
      const db = join('src', 'commands', 'db', 'index.js');

      expect(err).toContain(`${displayPath(db)}:1:`);
      expect(err).toContain('gives "commands" the path "../../more"');
      expect(err).toContain(`${displayPath(join('src', 'commands', 'log', 'index.js'))}:2:`);
      expect(err).toContain('gives "path" the path "../../more/extra.js"');
      expect(err).toContain('6 errors');
      expect(process.exitCode).toBe(1);
    }
    expect(existsSync(join(out, 'index-commands.mjs'))).toBe(false);
  }, 60_000);

  it('should build what an index path is replaced by, and run it', async () => {
    // SIG-1488. A `load` is what the refusal says to write, an absolute path is
    // not judged, and nor is a key a later one replaces
    const app = linkedFixture(
      join(fixtures, 'discover', 'index-commands'),
      'sigil-build-index-load-'
    );
    const commands = join(app, 'src', 'commands');
    writeFileSync(
      join(app, 'src', 'extra.js'),
      "export default { run() { console.log('extra'); } };\n"
    );
    writeFileSync(
      join(commands, 'db', 'index.js'),
      "export default { commands: { extra: { load: () => import('../../extra.js') } } };\n"
    );
    writeFileSync(
      join(commands, 'log', 'index.js'),
      `const base = { extra: './nowhere.js' };
export default { commands: { ...base, extra: ${JSON.stringify(join(app, 'src', 'extra.js'))} } };\n`
    );

    await sigil('build', app, '--out', out);
    expect(process.exitCode).toBeFalsy();

    for (const argv of [
      ['db', 'extra'],
      ['log', 'extra'],
    ]) {
      const result = spawnSync(process.execPath, [join(out, 'index-commands.mjs'), ...argv], {
        encoding: 'utf-8',
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toBe('extra\n');
    }
  }, 60_000);

  /**
   * An app whose schema paths are bundled, with one command module per file given.
   */
  function moduleApp(prefix: string, files: Record<string, string>): string {
    const app = linkedFixture(join(fixtures, 'discover', 'index-commands'), prefix);
    rmSync(join(app, 'src', 'commands'), { recursive: true });
    for (const [file, source] of Object.entries(files)) {
      const path = join(app, 'src', ...file.split('/'));
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, source);
    }
    return app;
  }

  /**
   * Builds an app and runs it from source and built, expecting the same of both.
   *
   * @returns What each printed for the last invocation.
   */
  async function bothRun(
    app: string,
    cases: readonly (readonly [readonly string[], string | undefined])[]
  ): Promise<string[]> {
    writeFileSync(
      join(app, 'dev.js'),
      `import { main } from '@ttylabs/sigil';
import schema from './src/index.ts';
await main({ schema, argv: process.argv.slice(2) });\n`
    );

    const { err } = await sigil('build', app, '--out', out);
    expect(process.exitCode, err).toBeFalsy();

    let printed: string[] = [];
    for (const [argv, stdout] of cases) {
      printed = ['dev.js', join(out, 'index-commands.mjs')].map((script) => {
        const result = spawnSync(process.execPath, [script, ...argv], {
          cwd: app,
          encoding: 'utf-8',
        });
        expect(result.status, `${script} ${argv.join(' ')}: ${result.stderr}`).toBe(0);
        if (stdout !== undefined) {
          expect(result.stdout).toBe(stdout);
        }
        return result.stdout;
      });
    }
    return printed;
  }

  /** A command module that prints a word. */
  const says = (word: string) =>
    `export default { run() { console.log(${JSON.stringify(word)}); } };\n`;

  it("should resolve the schema's command paths against its baseDir, over a file beside it", async () => {
    // SIG-1531: the build resolved against the schema's own directory, so it failed
    // on these, or baked the file beside the schema that the app does not run
    const app = moduleApp('sigil-build-base-dir-', {
      'index.ts': `import { join } from 'node:path';
export default {
  name: 'index-commands',
  baseDir: join(import.meta.dirname, 'lib'),
  commands: {
    one: './one.js',
    two: { path: 'two.js' },
    tree: './tree',
    lazy: { load: () => import('./lazy.js') },
  },
};\n`,
      'lib/one.js': says('lib one'),
      'one.js': says('beside one'),
      'lib/two.js': says('lib two'),
      'two.js': says('beside two'),
      'lib/tree/leaf.js': says('lib leaf'),
      'tree/leaf.js': says('beside leaf'),
      'lazy.js': says('lazy'),
    });

    await bothRun(app, [
      [['one'], 'lib one\n'],
      [['two'], 'lib two\n'],
      [['tree', 'leaf'], 'lib leaf\n'],
      [['lazy'], 'lazy\n'],
    ]);
  }, 60_000);

  it('should read a baseDir written with resolve() through the path namespace', async () => {
    const app = moduleApp('sigil-build-base-dir-resolve-', {
      'index.ts': `import * as path from 'node:path';
export default {
  name: 'index-commands',
  baseDir: path.resolve(import.meta.dirname, 'lib'),
  commands: './only',
};\n`,
      'lib/only/one.js': says('lib one'),
      'only/one.js': says('beside one'),
    });

    await bothRun(app, [[['one'], 'lib one\n']]);
  }, 60_000);

  it('should say a baseDir it cannot read is one, for check and build', async () => {
    const app = moduleApp('sigil-build-base-dir-unread-', {
      'index.ts': `const here = () => import.meta.dirname;
export default {
  name: 'index-commands',
  baseDir: here(),
  commands: { one: './one.js' },
};\n`,
      'one.js': says('one'),
    });

    for (const command of ['check', 'build']) {
      const { err } = await sigil(command, app, ...(command === 'build' ? ['--out', out] : []));
      expect(err).toContain('cannot read the schema\'s "baseDir"');
      expect(process.exitCode, err).toBeFalsy();
    }
  }, 60_000);

  it('should build a list of command paths and objects as the runtime registers it', async () => {
    // SIG-1532: refused as `"commands" is computed`
    const app = moduleApp('sigil-build-command-list-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: [
    './zed.js',
    './dir',
    { name: 'inline', desc: 'Written out', path: './elsewhere.js' },
    './again/zed.js',
    './pk',
  ],
};\n`,
      'zed.js': says('first zed'),
      'elsewhere.js': says('inline'),
      'again/zed.js': says('last zed'),
      'dir/bee.js': says('bee'),
      'dir/ay.js': says('ay'),
      'dir/index.js': says('never a command'),
      'pk/package.json': '{ "name": "packed", "type": "module", "exports": "./main.js" }',
      'pk/main.js': says('packed'),
    });

    const [source, built] = await bothRun(app, [
      [['ay'], 'ay\n'],
      [['bee'], 'bee\n'],
      [['inline'], 'inline\n'],
      [['zed'], 'last zed\n'],
      [['packed'], 'packed\n'],
      [['--help'], undefined],
    ]);
    expect(built).toBe(source);
  }, 60_000);

  it('should refuse a list that writes a name twice with the later behind a feature', async () => {
    // SIG-1532: the built app lacked the command while the feature was off
    const app = moduleApp('sigil-build-command-list-gated-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  features: { beta: {} },
  commands: ['./x.js', { name: 'x', feature: 'beta', path: './beta.js' }],
};\n`,
      'x.js': says('stable'),
      'beta.js': says('beta'),
    });

    const { err } = await sigil('build', app, '--out', out);
    expect(err).toContain('"commands" lists "x" twice, the later one behind a feature');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should not fail a list whose ungated entry wins over an earlier gated duplicate', async () => {
    const app = moduleApp('sigil-build-command-list-gated-middle-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  features: { beta: {} },
  commands: ['./x.js', { name: 'x', feature: 'beta', path: './beta.js' }, './again/x.js'],
};\n`,
      'x.js': says('stable'),
      'beta.js': says('beta'),
      'again/x.js': says('last'),
    });

    const { err } = await sigil('check', app);
    expect(err).toContain(
      '"commands" lists "x" 3 times, and a built app keeps only the last one, without the earlier ones\' aliases'
    );
    expect(err).not.toContain('behind a feature');
    expect(process.exitCode, err).toBeFalsy();

    for (const features of ['beta', '-beta']) {
      vi.stubEnv('INDEX_COMMANDS_FEATURES', features);
      try {
        await bothRun(app, [[['x'], 'last\n']]);
      } finally {
        vi.unstubAllEnvs();
      }
    }
  }, 60_000);

  it('should refuse a list that writes a name three times with the last behind a feature', async () => {
    const app = moduleApp('sigil-build-command-list-gated-last-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  features: { beta: {} },
  commands: ['./x.js', './again/x.js', { name: 'x', feature: 'beta', path: './beta.js' }],
};\n`,
      'x.js': says('stable'),
      'beta.js': says('beta'),
      'again/x.js': says('again'),
    });

    const { err } = await sigil('build', app, '--out', out);
    expect(err).toContain('"commands" lists "x" 3 times, the last one behind a feature');
    expect(err.match(/"commands" lists/g)).toHaveLength(1);
    expect(process.exitCode).toBe(1);
  }, 60_000);

  /**
   * How one entry of a `commands` list is gated: not at all, or behind a feature
   * by its object (`obj:a`), a spread in it (`spread:a`), a `commands.json`, the
   * package it names, the module it names, or a value or spread the build cannot
   * read.
   */
  type Entry =
    | 'computed:a'
    | 'json:a'
    | 'module:a'
    | 'obj'
    | 'obj:a'
    | 'obj:b'
    | 'picked:a'
    | 'pkg:a'
    | 'spread:a';

  /**
   * An app whose list writes `c<row>` once for each entry of each row, or only
   * the last of them, which is what a built tree holds of a name. Each command
   * prints its place in its row.
   */
  function listedApp(rows: ReadonlyMap<string, readonly Entry[]>, lastOnly = false): string {
    const files: Record<string, string> = {};
    const list: string[] = [];
    for (const [name, entries] of rows) {
      for (const [index, entry] of entries.entries()) {
        if (lastOnly && index < entries.length - 1) {
          continue;
        }
        const [kind, feature] = entry.split(':');
        const at = `${name}-${index}`;
        const gate = feature === undefined ? '' : `feature: '${feature}', `;
        const module = (gated = '') =>
          `export default { ${gated}run() { console.log('${index}'); } };\n`;
        const object = (first: string, then = '') =>
          list.push(`{ ${first}name: '${name}', ${then}path: './o/${at}.js' }`);

        if (kind === 'json') {
          files[`d/${at}/${name}.js`] = module();
          files[`d/${at}/commands.json`] = JSON.stringify({ [name]: { feature } });
          list.push(`'./d/${at}'`);
        } else if (kind === 'pkg') {
          files[`p/${at}/package.json`] =
            `{ "name": "${name}", "type": "module", "exports": "./main.js" }`;
          files[`p/${at}/main.js`] = module(gate);
          list.push(`'./p/${at}'`);
        } else if (kind === 'module') {
          files[`m/${at}/${name}.js`] = module(gate);
          list.push(`'./m/${at}/${name}.js'`);
        } else {
          files[`o/${at}.js`] = module();
          if (kind === 'computed') {
            object('', 'feature: F, ');
          } else if (kind === 'picked') {
            object('...pick(), ');
          } else if (kind === 'spread') {
            object('', `...{ ${gate}}, `);
          } else {
            object('', gate);
          }
        }
      }
    }

    // only where a row asks, since a build that settles a feature off refuses a gate it
    // cannot delete
    const picked = [...rows.values()].flat().includes('picked:a');
    files['index.ts'] = `const F: string = 'a';
${picked ? "const pick = (): { feature?: string } => ({ feature: 'a' });" : ''}
export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  features: { a: {}, b: {} },
  commands: [
    ${list.join(',\n    ')},
  ],
};\n`;
    return moduleApp('sigil-build-command-listed-', files);
  }

  /**
   * What every name prints in every state of the two features, from source or
   * from the built app, one process for the whole table.
   */
  function printed(
    app: string,
    built: string | undefined,
    names: readonly string[],
    states: readonly string[]
  ): Record<string, string> {
    writeFileSync(
      join(app, 'table.js'),
      `import { pathToFileURL } from 'node:url';
import { main } from '@ttylabs/sigil';
const [built, names, states] = JSON.parse(process.argv[2]);
const schema = built ? undefined : (await import('./src/index.ts')).default;
const log = console.log;
const all = {};
let load = 0;
for (const state of states) {
  for (const name of names) {
    const said = [];
    console.log = (word) => said.push(word);
    process.env.INDEX_COMMANDS_FEATURES = state;
    process.argv = [process.argv[0], built ?? 'dev.js', name];
    if (built) {
      await import(pathToFileURL(built).href + '?' + load++);
    } else {
      await main({ schema, argv: [name] });
    }
    all[name + ' ' + state] = said.join();
  }
}
process.exitCode = 0;
log(JSON.stringify(all));\n`
    );
    const result = spawnSync(
      process.execPath,
      ['table.js', JSON.stringify([built, names, states])],
      { cwd: app, encoding: 'utf-8' }
    );
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout) as Record<string, string>;
  }

  const plain: readonly Entry[] = ['obj', 'obj:a', 'obj:b'];
  const gates: readonly Entry[] = [...plain, 'json:a', 'pkg:a', 'module:a'];
  const two = gates.flatMap((first) => gates.map((last): Entry[] => [first, last]));
  const three = plain.flatMap((first) =>
    plain.flatMap((second) => plain.map((last): Entry[] => [first, second, last]))
  );

  it.each([
    {
      flags: [],
      // the build cannot read the first one's gate, so it cannot know the two agree
      // and a module's own gate does not keep it from being registered, so from source the
      // earlier one is still listed with the feature off, and refused only when run
      cautious: [
        ['computed:a', 'obj:a'],
        ['module:a', 'obj:a'],
        ['module:a', 'json:a'],
        ['module:a', 'pkg:a'],
      ] as Entry[][],
      states: ['a,b', 'a,-b', '-a,b', '-a,-b'],
      rows: [
        ...two,
        ...three,
        ...(['computed:a', 'picked:a', 'spread:a'] as const).flatMap((last): Entry[][] => [
          ['obj', last],
          ['obj:a', last],
        ]),
        ['computed:a', 'obj'],
        ['computed:a', 'obj:a'],
      ] as Entry[][],
    },
    { flags: ['--features', 'a'], cautious: [], states: ['a,b', 'a,-b'], rows: [...two, ...three] },
    // a build that settles a feature off refuses a module that declares it, so there is no
    // such app
    {
      flags: ['--features', '-a'],
      cautious: [],
      states: ['-a,b', '-a,-b'],
      rows: [...two.filter((row) => !row.includes('module:a')), ...three],
    },
  ])(
    'should fail a listed name exactly where the built app would differ, $flags',
    async ({ cautious, flags, rows, states }) => {
      // SIG-1532: a built tree holds the last entry of a name alone, so what a
      // build of that entry prints is what the built app would print
      const table = new Map(rows.map((entries, row) => [`c${row}`, entries]));
      const names = [...table.keys()];
      const written = listedApp(table);
      const source = printed(written, undefined, names, states);

      const lasts = listedApp(table, true);
      // `picked` and `computed` are gates the build warns of and cannot bake
      const alone = await sigil('build', lasts, '--out', out, ...flags);
      expect(process.exitCode, alone.err).toBeFalsy();
      const built = printed(lasts, join(out, 'index-commands.mjs'), names, states);

      const differs = names.filter((name) =>
        states.some((state) => source[`${name} ${state}`] !== built[`${name} ${state}`])
      );
      const { err } = await sigil('build', written, '--out', out, ...flags);
      const failed = new Set(
        [...err.matchAll(/lists "(c\d+)" (?:twice|3 times), the (?:later|last) one behind/g)].map(
          (found) => found[1]
        )
      );
      const label = (name: string) => `${name} ${table.get(name)!.join(' ')}`;
      const extra = new Set(cautious.map((row) => row.join(' ')));
      expect(names.filter((name) => failed.has(name)).map(label)).toEqual(
        names
          .filter((name) => differs.includes(name) || extra.has(table.get(name)!.join(' ')))
          .map(label)
      );
      expect(process.exitCode).toBe(differs.length ? 1 : 0);

      // and the rows that pass, built as written
      process.exitCode = 0;
      const passing = listedApp(new Map([...table].filter(([name]) => !failed.has(name))));
      const whole = await sigil('build', passing, '--out', out, ...flags);
      expect(process.exitCode, whole.err).toBeFalsy();
      const kept = names.filter((name) => !failed.has(name));
      expect(printed(passing, join(out, 'index-commands.mjs'), kept, states)).toEqual(
        printed(passing, undefined, kept, states)
      );
    },
    120_000
  );

  it.each([
    ['written beside another', 'const more = { x: { commands: ["./two.js"] } };'],
    [
      'of a command named "commands"',
      'const more = { x: { commands: { commands: { commands: ["./two.js"] } } } };',
    ],
  ])(
    'should build a shared map %s, whose command has commands of its own',
    async (_where, shared) => {
      // SIG-1537: the command was taken for a second schema, and the app was built
      // with no commands and exit 0
      const app = moduleApp('sigil-build-command-shared-map-', {
        'index.ts': `${shared}
export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: { one: './one.js', ...more },
};\n`,
        'one.js': says('one'),
        'two.js': says('two'),
      });

      await bothRun(app, [
        [['one'], 'one\n'],
        [
          shared.includes('commands: { commands') ? ['x', 'commands', 'two'] : ['x', 'two'],
          'two\n',
        ],
      ]);
      const { err } = await sigil('check', app);
      expect(err).not.toContain('schemas in this module');
      expect(process.exitCode).toBeFalsy();
    },
    60_000
  );

  it.each(['build', 'check'])(
    'should fail a %s of two schemas it cannot choose between',
    async (command) => {
      const app = moduleApp('sigil-build-command-two-schemas-', {
        'index.ts': `export const schema = { commands: { one: './one.js' } };
export default { name: 'index-commands', baseDir: import.meta.dirname, commands: { one: './one.js' } };\n`,
        'one.js': says('one'),
      });

      const { err } = await sigil(command, app, ...(command === 'build' ? ['--out', out] : []));

      expect(err).toContain('error: found 2 schemas in this module');
      expect(process.exitCode).toBe(1);
      expect(existsSync(join(out, 'index-commands.mjs'))).toBe(false);
    },
    60_000
  );

  const app1537 = `name: 'index-commands', baseDir: import.meta.dirname`;

  /** What the app does from source when it is run with `argv`. */
  function fromSource(app: string, argv: string): string {
    writeFileSync(
      join(app, 'dev.js'),
      `import { main } from '@ttylabs/sigil';
import schema from './src/index.ts';
await main({ schema, argv: process.argv.slice(2) });\n`
    );
    return spawnSync(process.execPath, ['dev.js', argv], { cwd: app, encoding: 'utf-8' }).stdout;
  }

  it.each([
    [
      'a let given another object',
      `let s = { ${app1537}, commands: { one: './one.js' } };
s = { ${app1537}, commands: { two: './two.js' } };
export default s;`,
    ],
    [
      'a let assigned under a condition',
      `let s = { ${app1537}, commands: { one: './one.js' } };
if (!process.env.SIGIL_TEST_NEVER) { s = { ${app1537}, commands: { two: './two.js' } }; }
export default s;`,
    ],
    [
      'a var assigned under a condition',
      `var s = { ${app1537}, commands: { one: './one.js' } };
if (!process.env.SIGIL_TEST_NEVER) s = { ${app1537}, commands: { two: './two.js' } };
export default s;`,
    ],
    [
      'a let spread into itself',
      `let s = { ${app1537}, commands: { one: './one.js' } };
s = { ...s, commands: { two: './two.js' } };
export default s;`,
    ],
    [
      'an exported let under the default name',
      `export let app = { ${app1537}, commands: { one: './one.js' } };
app = { ${app1537}, commands: { two: './two.js' } };
export { app as default };`,
    ],
    [
      'a const that Object.assign writes to',
      `const s = { ${app1537}, commands: { one: './one.js' } };
Object.assign(s, { commands: { two: './two.js' } });
export default s;`,
    ],
  ])(
    'should not choose the first object of %s (SIG-1537)',
    async (_what, source) => {
      const app = moduleApp('sigil-build-command-replaced-', {
        'index.ts': `${source}\n`,
        'one.js': says('one'),
        'two.js': says('two'),
      });

      expect(fromSource(app, 'two')).toBe('two\n');
      const { err } = await sigil('build', app, '--out', out);

      expect(err).toContain('error: found 2 schemas in this module');
      expect(existsSync(join(out, 'index-commands.mjs'))).toBe(false);
    },
    60_000
  );

  // a second literal with the key, so that the export has to choose between two
  const menu = "const menu = { title: 'File', commands: [{ label: 'a' }] };";

  it.each([
    [
      'exported as schema too',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
export const schema = s;`,
    ],
    [
      'destructured',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
const { name } = s;`,
    ],
    [
      'logged',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
if (process.env.SIGIL_TEST_NEVER) console.log(s, JSON.stringify(s), Object.keys(s.commands));`,
    ],
    [
      'exported under its own name too',
      `export const s = { ${app1537}, commands: { one: './one.js' } };
export default s;`,
    ],
    [
      'handed to main()',
      `import { main } from '@ttylabs/sigil';
const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
if (process.env.SIGIL_TEST_NEVER) await main(s);`,
    ],
    [
      'handed to main() as a property',
      `import { main } from '@ttylabs/sigil';
const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
if (process.env.SIGIL_TEST_NEVER) await main({ schema: s });`,
    ],
    [
      'named by another and handed to a call',
      `const s = { ${app1537}, commands: { one: './one.js' } };
const t = s;
const define = (a) => a;
export default define(t);`,
    ],
  ])(
    'should still choose a const that is %s (SIG-1537)',
    async (_what, source) => {
      const app = moduleApp('sigil-build-command-read-const-', {
        'index.ts': `${menu}\n${source}\n`,
        'one.js': says('one'),
      });

      await bothRun(app, [[['one'], 'one\n']]);
    },
    60_000
  );

  it.each([
    [
      'given another name by assignment',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
let t;
t = s;
Object.assign(t, patch);`,
    ],
    [
      'picked by a conditional',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
Object.assign(process.env.SIGIL_TEST_NEVER ? {} : s, patch);`,
    ],
    [
      'put in a container',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
const box = { s };
Object.assign(box.s, patch);`,
    ],
    [
      'looped over',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
for (const each of [s]) Object.assign(each, patch);`,
    ],
    [
      'handed to a constructor',
      `class Patch { constructor(a) { Object.assign(a, patch); } }
const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
new Patch(s);`,
    ],
    [
      'the this of a method it calls',
      `const s = { ${app1537}, commands: { one: './one.js' }, use(o) { Object.assign(this, o); } };
export default s;
s.use(patch);`,
    ],
    [
      'read for its map, which is then written',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
const map = s.commands;
delete map.one;
map.two = './two.js';`,
    ],
    [
      'the this of a method called through a parenthesized optional chain',
      `const s = { ${app1537}, commands: { one: './one.js' }, use() { Object.assign(this, patch); } };
export default s;
(s?.use)();`,
    ],
    [
      'written through what Object.values hands out',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
for (const v of Object.values(s)) if (v?.one) Object.assign(v, patch.commands);`,
    ],
    [
      'written through what Object.entries hands out',
      `const s = { ${app1537}, commands: { one: './one.js' } };
export default s;
for (const [, v] of Object.entries(s)) if (v?.one) Object.assign(v, patch.commands);`,
    ],
  ])(
    'should not choose a const that is %s (SIG-1537)',
    async (_what, source) => {
      const app = moduleApp('sigil-build-command-written-const-', {
        'index.ts': `${menu}\nconst patch = { commands: { two: './two.js' } };\n${source}\n`,
        'one.js': says('one'),
        'two.js': says('two'),
      });

      expect(fromSource(app, 'two')).toBe('two\n');
      const { err } = await sigil('build', app, '--out', out);

      expect(err).toContain('schemas in this module; the exported schema is not taken');
      expect(existsSync(join(out, 'index-commands.mjs'))).toBe(false);
    },
    60_000
  );

  it.each([
    ['a getter', `get commands() { return { one: './one.js' }; }`],
    ['a method', `commands() { return { one: './one.js' }; }`],
  ])(
    'should fail %s of commands on the named export the entry makes its default (SIG-1537)',
    async (_what, member) => {
      const app = moduleApp('sigil-build-command-named-getter-', {
        'index.ts': `export { app as default } from './app.ts';\n`,
        'app.ts': `export const h1 = { commands: { two: './two.js' } };
export const h2 = { commands: { two: './two.js' } };
export const app = { ${app1537}, ${member}, run() {} };\n`,
        'one.js': says('one'),
        'two.js': says('two'),
      });

      const { err } = await sigil('build', app, '--out', out);

      expect(err).toContain('"commands" is an accessor or a method');
      expect(existsSync(join(out, 'index-commands.mjs'))).toBe(false);
    },
    60_000
  );

  it('should only warn of a list that writes a name twice with the earlier behind a feature', async () => {
    // SIG-1532: the later one wins whether the feature is on or off
    const app = moduleApp('sigil-build-command-list-gated-first-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  features: { beta: {} },
  commands: [{ name: 'x', feature: 'beta', path: './beta.js' }, './x.js'],
};\n`,
      'x.js': says('stable'),
      'beta.js': says('beta'),
    });

    const { err } = await sigil('check', app);
    expect(err).toContain('"commands" lists "x" twice, and a built app keeps only the later one');
    expect(process.exitCode, err).toBeFalsy();
    await bothRun(app, [[['x'], 'stable\n']]);
  }, 60_000);

  it('should refuse a spread in a list of commands, which a built app would lack', async () => {
    // SIG-1532: a warning, so the build succeeded without the spread's commands
    const app = moduleApp('sigil-build-command-list-spread-', {
      'index.ts': `const more = ['./two.js'];
export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: ['./one.js', ...more],
};\n`,
      'one.js': says('one'),
      'two.js': says('two'),
    });

    for (const command of [
      ['check', app],
      ['build', app, '--out', out],
    ]) {
      process.exitCode = 0;
      const { err } = await sigil(...command);
      expect(err).toContain(
        'error: entry 2 of "commands" spreads another list the build cannot read'
      );
      expect(process.exitCode).toBe(1);
    }
  }, 60_000);

  /** Expects check and build to fail on an app, saying each of the messages. */
  async function bothRefuse(app: string, messages: readonly string[]) {
    for (const command of [
      ['check', app],
      ['build', app, '--out', out],
    ]) {
      process.exitCode = 0;
      const { err } = await sigil(...command);
      for (const message of messages) {
        expect(err).toContain(message);
      }
      expect(err).not.toContain('SIG-320');
      expect(process.exitCode).toBe(1);
    }
    process.exitCode = 0;
  }

  const spreadRefused =
    'error: "commands" spreads another object the build cannot read, so a built app would not have it';

  it.each([
    ['an imported map', "import { more } from './more.js';\n", '{ ...more }'],
    ['a call', "const more = () => ({ two: './two.js' });\n", '{ ...more() }'],
    ['a condition', '', "{ ...(process.argv && { two: './two.js' }) }"],
    [
      'a nested command',
      "import { more } from './more.js';\n",
      '{ db: { commands: { ...more } } }',
    ],
    [
      'a command two deep',
      "import { more } from './more.js';\n",
      '{ db: { commands: { more: { commands: { ...more } } } } }',
    ],
  ])(
    'should refuse a spread of commands it cannot read: %s',
    async (_what, before, commands) => {
      // SIG-1535: a warning, so the build succeeded without the spread's commands
      const app = moduleApp('sigil-build-command-map-spread-', {
        'index.ts': `${before}export default { name: 'index-commands', baseDir: import.meta.dirname, commands: ${commands} };\n`,
        'more.js': "export const more = { two: './two.js' };\n",
        'two.js': says('two'),
      });

      await bothRefuse(app, [spreadRefused]);
    },
    60_000
  );

  it('should read the spreads of a commands map that it can, the last of a name winning', async () => {
    // SIG-1535: every spread was dropped, a readable one too
    const app = moduleApp('sigil-build-command-map-readable-', {
      'index.ts': `const off = false;
const more = { two: './two.js', one: './other.js' };
export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    one: './one.js',
    ...more,
    ...{ three: './three.js' },
    ...{},
    ...(off && {}),
    ...(off ? {} : undefined),
    ...(null ?? {}),
    db: { commands: { ...more } },
  },
};\n`,
      'one.js': says('one'),
      'other.js': says('other'),
      'two.js': says('two'),
      'three.js': says('three'),
    });

    await bothRun(app, [
      [['one'], 'other\n'],
      [['two'], 'two\n'],
      [['three'], 'three\n'],
      [['db', 'two'], 'two\n'],
      [['db', 'one'], 'other\n'],
    ]);
  }, 60_000);

  it("should build a computed `['__proto__']` key, which source has as a command", async () => {
    const app = moduleApp('sigil-build-command-proto-key-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: { one: './one.js', ['__proto__']: './two.js' },
};\n`,
      'one.js': says('one'),
      'two.js': says('two'),
    });

    await bothRun(app, [
      [['one'], 'one\n'],
      [['__proto__'], 'two\n'],
    ]);
  }, 60_000);

  it('should build the lists of commands on commands of the schema, at any depth', async () => {
    // SIG-1536: dropped with a warning, so the built app had none of them
    const app = moduleApp('sigil-build-command-nested-list-', {
      'index.ts': `import { join } from 'node:path';
export default {
  name: 'index-commands',
  baseDir: join(import.meta.dirname, 'mods'),
  commands: {
    db: {
      desc: 'db',
      commands: [
        './two.js',
        { name: 'three', path: './three.js' },
        { name: 'deep', commands: ['./four.js'] },
      ],
    },
    grp: { path: './grp', commands: ['./five.js'] },
  },
};\n`,
      'mods/two.js': says('two'),
      'mods/three.js': says('three'),
      'mods/four.js': says('four'),
      'mods/five.js': says('five'),
      'mods/grp/six.js': says('six'),
    });

    await bothRun(app, [
      [['db', 'two'], 'two\n'],
      [['db', 'three'], 'three\n'],
      [['db', 'deep', 'four'], 'four\n'],
      [['grp', 'five'], 'five\n'],
      [['grp', 'six'], 'six\n'],
    ]);
  }, 60_000);

  const heldRefused =
    'error: the "db" command takes "commands" from a spread the build cannot read';

  it.each([
    ['a list', "const shared = { commands: ['./two.js'] };", "{ desc: 'db', ...shared }"],
    ['a map', "const shared = { commands: { two: './two.js' } };", "{ desc: 'db', ...shared }"],
    [
      'one written before the spread',
      "const shared = { commands: ['./two.js'] };",
      "{ commands: ['./one.js'], ...shared }",
    ],
    [
      'one assigned to the const',
      "const shared = { hidden: false };\nshared.commands = ['./two.js'];",
      "{ desc: 'db', ...shared }",
    ],
  ])(
    'should refuse commands a spread const visibly holds and the build cannot read: %s',
    async (_what, before, command) => {
      // SIG-1536: a warning, so the build succeeded and `db two` was not built
      const app = moduleApp('sigil-build-command-const-held-', {
        'index.ts': `${before}\nexport default { name: 'index-commands', baseDir: import.meta.dirname, commands: { db: ${command} } };\n`,
        'one.js': says('one'),
        'two.js': says('two'),
      });

      await bothRefuse(app, [heldRefused]);
    },
    60_000
  );

  it('should build where commands written after the spread win over the const', async () => {
    const app = moduleApp('sigil-build-command-const-overridden-', {
      'index.ts': `const shared = { commands: ['./two.js'] };
export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: { db: { ...shared, commands: ['./one.js'] } },
};\n`,
      'one.js': says('one'),
      'two.js': says('two'),
    });

    await bothRun(app, [[['db', 'one'], 'one\n']]);
  }, 60_000);

  it('should refuse a spread const holding a name and commands for each', async () => {
    // SIG-728: it can be written in a schema module now that it is not read as a
    // second schema
    const app = join(fixtures, 'discover', 'placeholder-single');
    const { err } = await sigil('build', app, '--entry', 'src/commands-held.js', '--out', out);

    expect(err).toContain('spreads another object, which may carry its "name"');
    expect(err).toContain('the "x" command takes "commands" from a spread the build cannot read');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should say of a nested list what it says of the list of the schema', async () => {
    const app = moduleApp('sigil-build-command-nested-list-said-', {
      'index.ts': `const more = ['./two.js'];
export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: { db: { commands: ['./one.js', './one.js', ...more] } },
};\n`,
      'one.js': says('one'),
      'two.js': says('two'),
    });

    await bothRefuse(app, [
      '"commands" lists "one" twice',
      'error: entry 3 of "commands" spreads another list the build cannot read',
    ]);
  }, 60_000);

  it.each([
    ['a path', '', "'./sub'"],
    ['a name', "const sub = ['./two.js'];\n", 'sub'],
    ['a call', "const sub = () => ['./two.js'];\n", 'sub()'],
  ])(
    'should refuse a nested commands it cannot read at all: %s',
    async (_what, before, commands) => {
      // SIG-1536: the SIG-320 warning, so the build succeeded without them
      const app = moduleApp('sigil-build-command-nested-unread-', {
        'index.ts': `${before}export default { name: 'index-commands', baseDir: import.meta.dirname, commands: { db: { commands: ${commands} } } };\n`,
        'two.js': says('two'),
        'sub/two.js': says('two'),
      });

      await bothRefuse(app, [
        'error: the "db" command\'s "commands" is not a list or an object literal',
      ]);
    },
    60_000
  );

  const app1539 = "name: 'index-commands', baseDir: import.meta.dirname";

  it('should build a command held by a const that nothing changes as one written there (SIG-1538)', async () => {
    // the command was taken for a computed one, and built with nothing under it
    const app = moduleApp('sigil-build-command-in-const-', {
      'index.ts': `const x = { desc: 'x', commands: ['./two.js'] };
const other = x;
const named = { name: 'n', commands: ['./two.js'] };
const path = './one.js';
export default { ${app1539}, commands: { x, y: other, one: path, db: { commands: [named, path] } } };\n`,
      'one.js': says('one'),
      'two.js': says('two'),
    });

    await bothRun(app, [
      [['x', 'two'], 'two\n'],
      [['y', 'two'], 'two\n'],
      [['one'], 'one\n'],
      [['db', 'n', 'two'], 'two\n'],
      [['db', 'one'], 'one\n'],
    ]);
  }, 60_000);

  it.each([
    ['a let', `let x = { commands: ['./two.js'] };`, 'x'],
    ['written to', `const x = { desc: 'x' };\nx.commands = ['./two.js'];`, 'x'],
    ['handed to a function', `const x = { desc: 'x' };\nconst add = (c) => c;\nadd(x);`, 'x'],
    [
      'given more in a list',
      `const x = { commands: ['./two.js'] };\nx.commands.push('./one.js');`,
      'x',
    ],
    ['made by a call', `const make = () => ({ commands: ['./two.js'] });\nconst x = make();`, 'x'],
    ['imported', `import x from './x.js';`, 'x'],
    ['a member', `const all = { x: { commands: ['./two.js'] } };`, 'all.x'],
    ['one of two', `const x = process.env.DEV ? { commands: ['./two.js'] } : {};`, 'x'],
  ])(
    'should fail a command held in a variable that is %s (SIG-1538)',
    async (_what, before, value) => {
      const app = moduleApp('sigil-build-command-unfollowed-', {
        'index.ts': `${before}\nexport default { ${app1539}, commands: { x: ${value} } };\n`,
        'one.js': says('one'),
        'two.js': says('two'),
        'x.js': "export default { desc: 'x' };\n",
      });

      await bothRefuse(app, ['error: the "x" command is computed']);
    },
    60_000
  );

  it('should only warn of a computed command that can have no subcommands (SIG-1538)', async () => {
    const app = moduleApp('sigil-build-command-computed-leaf-', {
      'index.ts': `const b = { desc: 'b' };
export default {
  ${app1539},
  commands: { x: process.env.DEV ? { desc: 'a' } : b, y: process.env.DEV && { desc: 'c' } },
};\n`,
    });

    const { err } = await sigil('check', app);
    expect(err).toContain('warning: the "x" command is computed');
    expect(err).toContain('warning: the "y" command is computed');
    expect(err).not.toContain('error:');
  }, 60_000);

  const helper = "const helper = { commands: { two: './two.js' } };";
  const root = 'run() { console.log(`root ${Object.keys(helper).length}`); }';

  it.each([
    ['is a literal', `export default { ${app1539}, args: ['[who]'], ${root} };`],
    ['names a const', `const app = { ${app1539}, args: ['[who]'], ${root} };\nexport default app;`],
    [
      'is wrapped by command()',
      `import { command } from '@ttylabs/sigil';
export default command({ ${app1539}, args: ['[who]'], ${root} });`,
    ],
  ])(
    'should not take a helper for the schema where the schema declares no commands and %s (SIG-1539)',
    async (_what, source) => {
      // the helper was the only object with commands, so it was built as the app's
      const app = moduleApp('sigil-build-command-helper-', {
        'index.ts': `${helper}\n${source}\n`,
        'two.js': says('two'),
      });

      await bothRun(app, [[['two'], 'root 1\n']]);
      const { err } = await sigil('check', app);
      expect(err).not.toContain('warning');
      expect(err).not.toContain('error:');
    },
    60_000
  );

  it('should not take a helper for a schema that is the named export alone (SIG-1539)', async () => {
    const app = moduleApp('sigil-build-command-helper-named-', {
      'index.ts': `${helper}\nexport const schema = { ${app1539}, args: ['[who]'], ${root} };\n`,
      'two.js': says('two'),
    });

    const { err } = await sigil('build', app, '--out', out);

    expect(process.exitCode, err).toBeFalsy();
    const built = spawnSync(process.execPath, [join(out, 'index-commands.mjs'), 'two'], {
      encoding: 'utf-8',
    });
    expect(built.stdout).toBe('root 1\n');
  }, 60_000);

  it.each([
    [
      'a factory returns',
      `function make() { return { ${app1539}, commands: { one: './one.js' } }; }
export default make();`,
    ],
    [
      'a factory is handed',
      `const parts = { ${app1539}, commands: { one: './one.js' } };
const make = (a, b) => ({ ...a, ...b });
export default make(parts, {});`,
    ],
    [
      'the module assigns',
      `let app;
app = { ${app1539}, commands: { one: './one.js' } };
export default app;`,
    ],
  ])(
    'should still read a schema %s (SIG-1539)',
    async (_what, source) => {
      const app = moduleApp('sigil-build-command-reached-', {
        'index.ts': `${source}\n`,
        'one.js': says('one'),
      });

      await bothRun(app, [[['one'], 'one\n']]);
    },
    60_000
  );

  it.each([
    ['a call that leads nowhere near it', `const make = () => ({});\nexport default make();`],
    [
      'a wrapper that may add commands',
      `const make = (s) => s;\nexport default make({ ${app1539} });`,
    ],
    [
      'written after it is declared',
      `const app = { ${app1539} };
app.version = '2';
export default app;`,
    ],
    [
      'spreading what cannot be read',
      `import more from './more.js';
export default { ${app1539}, ...more };`,
    ],
  ])(
    'should fail where the schema is %s and another object has commands (SIG-1539)',
    async (_what, source) => {
      const app = moduleApp('sigil-build-command-undecided-', {
        'index.ts': `export const other = { commands: { two: './two.js' }, features: {}, locales: {} };
${source}\n`,
        'more.js': 'export default {};\n',
        'two.js': says('two'),
      });

      await bothRefuse(app, ["error: cannot tell whether this object is the app's schema"]);
    },
    60_000
  );

  it('should name the list entry it cannot read, rather than call the list computed', async () => {
    const app = moduleApp('sigil-build-command-list-computed-', {
      'index.ts': `let other = './one.js';
export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: ['./one.js', other],
};\n`,
      'one.js': says('one'),
    });

    for (const command of ['check', 'build']) {
      const { err } = await sigil(command, app, ...(command === 'build' ? ['--out', out] : []));
      expect(err).toContain('entry 2 of "commands" is computed');
      expect(err).not.toContain('rather than a path, a list or an object literal');
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
    }
  }, 60_000);

  it('should refuse a relative path in any command module the build reads', async () => {
    // SIG-1512. Only an `index` module was judged, so the rest built cleanly and
    // the built app crashed on the command each names
    const run = 'export default { run() {} };\n';
    const app = moduleApp('sigil-build-module-paths-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    tree: './commands',
    keyed: './keyed.js',
    object: { path: './object.js' },
    pkg: './keyed-pkg',
  },
};\n`,
      'more/up.js': run,
      'commands/walked.js': "export default { commands: { up: '../more/up.js' } };\n",
      'commands/listed.js':
        "export const up = '../more/up.js';\nexport default { commands: [up] };\n",
      'commands/typed.ts':
        "const up = '../more/up.js';\nexport default { commands: { up: up as string } };\n",
      'commands/nested.js':
        "const up = '../more/up.js';\nexport default { commands: { a: { commands: up }, b: { path: up } } };\n",
      'commands/db/index.js':
        'const up = `../../more/up.js`;\nexport default { commands: { up } };\n',
      'commands/db/down.js': run,
      'commands/walked-pkg/package.json':
        '{ "name": "walked-pkg", "type": "module", "exports": "./main.js" }\n',
      'commands/walked-pkg/main.js': "export default { commands: { up: './up.js' } };\n",
      'commands/walked-pkg/up.js': run,
      'keyed.js': "export default { commands: { up: './more/up.js' } };\n",
      'object.js': "export default { commands: './more' };\n",
      'keyed-pkg/package.json':
        '{ "name": "keyed-pkg", "type": "module", "exports": "./main.js" }\n',
      'keyed-pkg/main.js': "export default { commands: ['./up.js'] };\n",
      'keyed-pkg/up.js': run,
    });

    for (const command of [
      ['build', app, '--out', out],
      ['check', app],
    ]) {
      process.exitCode = 0;
      const { err } = await sigil(...command);
      for (const [file, line, key, path] of [
        ['commands/walked.js', 1, 'commands', '../more/up.js'],
        ['commands/listed.js', 2, 'commands', '../more/up.js'],
        ['commands/typed.ts', 2, 'commands', '../more/up.js'],
        ['commands/nested.js', 2, 'commands', '../more/up.js'],
        ['commands/nested.js', 2, 'path', '../more/up.js'],
        ['commands/db/index.js', 2, 'commands', '../../more/up.js'],
        ['commands/walked-pkg/main.js', 1, 'commands', './up.js'],
        ['keyed.js', 1, 'commands', './more/up.js'],
        ['object.js', 1, 'commands', './more'],
        ['keyed-pkg/main.js', 1, 'commands', './up.js'],
      ] as const) {
        const at = displayPath(join('src', ...file.split('/')));
        expect(err).toContain(`${at}:${line}:`);
        expect(err).toContain(`gives "${key}" the path "${path}"`);
      }
      expect(err).toContain('the "walked" command\'s module gives');
      // a package is never walked, so only a `load` is offered for its two
      expect(err.match(/imports its module, and remove the path/g)).toHaveLength(2);
      expect(err).toContain('10 errors');
      expect(process.exitCode).toBe(1);
    }
  }, 60_000);

  it('should not refuse a path in a command module that is absolute, computed or loaded', async () => {
    // SIG-1512. An absolute path, one that is computed, and one in a module a
    // `load` imports, which is read from the working directory from source too
    const app = moduleApp('sigil-build-module-paths-ok-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    tree: './commands',
    loaded: { load: () => import('./loaded.js') },
  },
};\n`,
      'more/up.js': "export default { run() { console.log('up'); } };\n",
      'commands/computed.js': `import { join } from 'node:path';
const up = join(import.meta.dirname, '..', '..', 'src', 'more', 'up.js');
export default { commands: { up } };\n`,
      'loaded.js': "export default { commands: { up: './nowhere.js' } };\n",
    });
    writeFileSync(
      join(app, 'src', 'commands', 'absolute.js'),
      `const up = ${JSON.stringify(join(app, 'src', 'more', 'up.js'))};
export default { commands: { up } };\n`
    );

    const { err } = await sigil('build', app, '--out', out);
    expect(err).not.toContain('error:');
    expect(process.exitCode).toBeFalsy();

    const result = spawnSync(
      process.execPath,
      [join(out, 'index-commands.mjs'), 'tree', 'absolute', 'up'],
      { encoding: 'utf-8' }
    );
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('up\n');
  }, 60_000);

  it('should read a map or a list of commands held in a const as the inline one (SIG-1529)', async () => {
    // the built app crashed and the build said nothing
    const app = moduleApp('sigil-build-const-commands-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: { tree: './commands' },
};\n`,
      'more/up.js': 'export default { run() {} };\n',
      'commands/map.js': 'const m = { up: "../more/up.js" };\nexport default { commands: m };\n',
      'commands/list.js': 'const l = ["../more/up.js"];\nexport default { commands: [...l] };\n',
      'commands/entry.js':
        'const up = { path: "../more/up.js" };\nexport default { commands: { up } };\n',
      'commands/changed.js':
        'const commands = {};\ncommands.up = "../more/up.js";\nexport default { commands };\n',
      'commands/imported.js':
        "import made from '../made.js';\nexport default { commands: made };\n",
      'made.js': 'export default { a: { run() {} } };\n',
      'commands/spread.js': "import l from '../made.js';\nexport default { commands: [...l] };\n",
      'commands/mapped.js': "import m from '../made.js';\nexport default { commands: { ...m } };\n",
      // read, and not written to: nothing to say
      'commands/read.js': `const commands = { a: { run() {} } };
export default { commands, run() { console.log(Object.keys(commands), commands, commands.a); } };\n`,
    });

    for (const command of [
      ['check', app],
      ['build', app, '--out', out],
    ]) {
      const { err } = await sigil(...command);
      for (const file of ['map.js', 'list.js', 'entry.js']) {
        expect(err).toMatch(
          new RegExp(`${file.replace('.', '\\.')}:1:\\d+: error: .*the path "../more/up.js"`)
        );
      }
      for (const file of ['changed.js', 'imported.js', 'spread.js', 'mapped.js']) {
        expect(err).toMatch(
          new RegExp(`${file.replace('.', '\\.')}:\\d+:\\d+: warning: .*computes a path`)
        );
      }
      expect(err.match(/computes a path/g)).toHaveLength(4);
      expect(err).not.toContain(displayPath(join('commands', 'read.js')));
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
    }
  }, 60_000);

  it('should follow a const commands through writes, branches and cycles (SIG-1529)', async () => {
    const app = moduleApp('sigil-build-const-writes-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: { tree: './commands' },
};\n`,
      'made.js': 'export default () => {};\n',
      // may be written to, so may hold a path
      'commands/passed.js':
        "import register from '../made.js';\nconst commands = {};\nregister(commands);\nexport default { commands };\n",
      'commands/aliased.js':
        "const commands = {};\nconst other = commands;\nother.up = '../x.js';\nexport default { commands };\n",
      'commands/entered.js':
        "const up = { run() {} };\nup.path = '../x.js';\nexport default { commands: { up } };\n",
      'commands/into.js':
        "const commands = {};\n[commands.up] = ['../x.js'];\nexport default { commands };\n",
      'commands/assigned.js':
        "const commands = { a: {} };\nObject.assign(commands.a, { path: '../x.js' });\nexport default { commands };\n",
      // holds no path, and says nothing
      'commands/branched.js': `const dev = process.env.DEV;
export default {
  commands: { a: { run() {} }, ...(dev ? { b: { run() {} } } : {}), ...(dev && { c: { run() {} } }) },
};\n`,
      // a cycle ends, and a const used twice is said once
      'commands/cycled.js':
        'const a = [...b];\nconst b = [...a];\nconst m = { ...m };\nexport default { commands: { x: { commands: a }, y: { commands: m } } };\n',
      'commands/twice.js':
        "const up = { path: '../x.js' };\nexport default { commands: { a: up, b: up } };\n",
    });

    const { err } = await sigil('check', app);
    for (const file of ['passed', 'aliased', 'entered', 'into', 'assigned']) {
      expect(err).toMatch(new RegExp(`${file}\\.js:\\d+:\\d+: warning: .*computes a path`));
    }
    expect(err).not.toContain(displayPath(join('commands', 'branched.js')));
    expect(err).not.toContain('Maximum call stack');
    expect(err.match(/twice\.js:\d+:\d+: error:/g)).toHaveLength(1);
  }, 60_000);

  const tree = `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: { tree: './commands' },
};\n`;

  it('should say nothing of a condition or an alias that holds no path (SIG-1529)', async () => {
    // a whole `commands` written as a condition, and a `const` given another
    // name, were each warned of as a computed path
    const app = moduleApp('sigil-build-command-conditions-', {
      'index.ts': tree,
      'commands/whole.js': `const dev = process.env.SIGIL_TEST_NEVER;
export default { commands: dev ? { a: { run() {} } } : { b: { run() { console.log('b'); } } } };\n`,
      'commands/nested.js': `const dev = process.env.SIGIL_TEST_NEVER;
export default {
  commands: dev ? (dev ? {} : []) : undefined ?? (false || { b: { run() { console.log('b'); } } }),
};\n`,
      'commands/held.js': `const dev = process.env.SIGIL_TEST_NEVER;
const commands = dev ? {} : { b: { run() { console.log('b'); } } };
export default { commands };\n`,
      'commands/entered.js': `const dev = process.env.SIGIL_TEST_NEVER;
const b = { run() { console.log('b'); } };
export default { commands: { b: dev ? { run() {} } : b } };\n`,
      'commands/aliased.js': `const base = { b: { run() { console.log('b'); } } };
const other = base;
const commands = other;
export const all = commands;
export default { commands };\n`,
    });

    await bothRun(
      app,
      ['whole', 'nested', 'held', 'entered', 'aliased'].map((name) => [['tree', name, 'b'], 'b\n'])
    );
    const { err } = await sigil('check', app);
    expect(err).not.toContain('warning');
    expect(process.exitCode).toBeFalsy();
  }, 60_000);

  it('should not let a key a condition brings hide the one it may not replace (SIG-1529)', async () => {
    // only the last value of a key was checked, so a branch that only sometimes
    // applies hid a path the app still reads
    const up = '{ up: { run() {} } }';
    const app = moduleApp('sigil-build-command-conditional-keys-', {
      'index.ts': tree,
      'commands/ternary.js': `export default { commands: { ...(process.env.DEV ? { up: '../x.js' } : ${up}) } };\n`,
      'commands/after.js': `export default { commands: { up: '../x.js', ...(process.env.DEV ? ${up} : {}) } };\n`,
      'commands/anded.js': `export default { commands: { up: '../x.js', ...(process.env.DEV && ${up}) } };\n`,
      'commands/fallback.js': `export default { commands: { up: '../x.js', ...(process.env.DEV ?? ${up}) } };\n`,
      'commands/held.js': `const extra = process.env.DEV ? ${up} : {};
export default { commands: { up: '../x.js', ...extra } };\n`,
      'commands/nested.js': `export default {
  commands: { up: '../x.js', ...(process.env.A ? { ...(process.env.B ? ${up} : {}) } : {}) },
};\n`,
      'commands/inside.js': `const more = { ...(process.env.DEV ? ${up} : {}) };
export default { commands: { up: '../x.js', ...more } };\n`,
      'commands/whole.js': `export default {
  commands: process.env.A ? { up: '../x.js', ...(process.env.B ? ${up} : {}) } : {},
};\n`,
    });

    const { err } = await sigil('check', app);
    for (const file of [
      'ternary',
      'after',
      'anded',
      'fallback',
      'held',
      'nested',
      'inside',
      'whole',
    ]) {
      expect(err).toMatch(new RegExp(`${file}\\.js:\\d+:\\d+: error: .*which is relative`));
    }
  }, 60_000);

  it('should check a key that not every branch brings, or that a branch gives a path (SIG-1529)', async () => {
    const apps = {
      anded: "up: '../x.js', ...(process.env.A && (process.env.B ? { up: {} } : { up: {} }))",
      one: "up: '../x.js', ...(process.env.A ? { up: {} } : { two: {} })",
      nothing: "up: '../x.js', ...(process.env.A ? { up: {} } : undefined)",
      maybe:
        "up: '../x.js', ...(process.env.A ? { up: {} } : { ...(process.env.B && { up: {} }) })",
      first: "...(process.env.A ? { up: '../x.js' } : { up: {} })",
      second: "...(process.env.A ? { up: {} } : { up: '../x.js' })",
    };
    const app = moduleApp('sigil-build-command-some-branches-', {
      'index.ts': tree,
      ...Object.fromEntries(
        Object.entries(apps).map(([name, commands]) => [
          `commands/${name}.js`,
          `export default { commands: { ${commands} } };\n`,
        ])
      ),
    });

    const { err } = await sigil('check', app);
    for (const name of Object.keys(apps)) {
      expect(err).toMatch(new RegExp(`commands/${name}\\.js:\\d+:\\d+: error:`));
    }
  }, 60_000);

  it('should let a key that is always there replace the one before it (SIG-1529)', async () => {
    const up = '{ up: { run() {} } }';
    const app = moduleApp('sigil-build-command-replaced-keys-', {
      'index.ts': tree,
      'commands/spread.js': `export default { commands: { up: '../x.js', up2: { run() {} }, ...${up} } };\n`,
      'commands/later.js': `export default {
  commands: { ...(process.env.DEV ? { up: '../x.js' } : {}), up: { run() {} } },
};\n`,
      'commands/const.js': `const more = ${up};
export default { commands: { up: '../x.js', ...more } };\n`,
      'commands/branch.js': `export default {
  commands: process.env.DEV ? { up: '../x.js', ...${up} } : {},
};\n`,
      'commands/spreadlater.js': `export default {
  commands: { ...(process.env.DEV ? { up: '../x.js' } : {}), ...${up} },
};\n`,
      'commands/both.js': `export default {
  commands: { up: '../x.js', ...(process.env.DEV ? ${up} : { up: {}, two: {} }) },
};\n`,
      'commands/bothheld.js': `const one = ${up};
const either = process.env.A ? one : process.env.B ? { up: {} } : { ...one };
export default { commands: { up: '../x.js', ...either } };\n`,
    });

    const { err } = await sigil('check', app);
    expect(err).not.toContain('error:');
    expect(err).not.toContain('warning');
  }, 60_000);

  it('should read each condition once, and no branch that is never taken (SIG-1529)', async () => {
    // two names in both branches doubled the reading at every level
    const chain = Array.from(
      { length: 40 },
      (_, i) => `const a${i} = process.env.DEV ? a${i + 1} : a${i + 1};\n`
    ).join('');
    const app = moduleApp('sigil-build-command-condition-chain-', {
      'index.ts': tree,
      'commands/chained.js': `${chain}const a40 = { up: { run() {} } };
export default { commands: a0 };\n`,
      'commands/never.js':
        "export default { commands: { up: { run() {} } || '../x.js', on: [] ?? '../x.js' } };\n",
    });

    const { err } = await sigil('check', app);
    expect(err).not.toContain('warning');
    expect(err).not.toContain('error:');
  }, 20_000);

  it('should check a relative path in every branch of a condition (SIG-1529)', async () => {
    const x = "{ path: '../x.js' }";
    const app = moduleApp('sigil-build-command-condition-paths-', {
      'index.ts': tree,
      'x.js': says('x'),
      'commands/map.js': `export default { commands: process.env.DEV ? {} : { a: ${x} } };\n`,
      'commands/list.js': "export default { commands: null ?? ['../x.js'] };\n",
      'commands/deep.js': `export default { commands: process.env.A ? (false || { a: ${x} }) : {} };\n`,
      'commands/held.js': `const commands = process.env.DEV ? { a: ${x} } : {};
export default { commands };\n`,
      'commands/inmap.js': `export default { commands: { a: process.env.DEV ? { run() {} } : ${x} } };\n`,
      'commands/inlist.js':
        "export default { commands: [process.env.DEV ? './a.js' : '../x.js'] };\n",
      'commands/strings.js': `const at = process.env.DEV ? './dev' : './prod';
export default { commands: at };\n`,
    });

    const { err } = await sigil('check', app);
    for (const file of ['map', 'list', 'deep', 'held', 'inmap', 'inlist', 'strings']) {
      expect(err).toMatch(new RegExp(`${file}\\.js:\\d+:\\d+: error: .*which is relative`));
    }
    expect(err).not.toContain('computes a path');
  }, 60_000);

  it('should still warn where another name of a const may write to it (SIG-1529)', async () => {
    const app = moduleApp('sigil-build-command-alias-writes-', {
      'index.ts': tree,
      'commands/member.js':
        "const base = {};\nconst commands = base;\ncommands.up = '../x.js';\nexport default { commands };\n",
      'commands/chain.js':
        "const base = {};\nconst a = base;\nconst b = a;\nb.up = '../x.js';\nexport default { commands: base };\n",
      'commands/let.js':
        'const base = {};\nlet commands = base;\nexport default { commands: base };\n',
      'commands/passed.js':
        'const base = {};\nconst other = base;\nObject.assign(other, {});\nexport default { commands: base };\n',
      'commands/shadowed.js':
        'const base = {};\nconst other = base;\nexport const f = (other) => other;\nexport default { commands: base };\n',
      // names that lead back to themselves throw from source, and are only read once
      'commands/cycle.js':
        'const a = b;\nconst b = a;\nconst c = process.env.DEV ? c : {};\nexport default { commands: { x: { commands: a }, y: { commands: c } } };\n',
    });

    const { err } = await sigil('check', app);
    for (const file of ['member', 'chain', 'let', 'passed', 'shadowed']) {
      expect(err).toMatch(new RegExp(`${file}\\.js:\\d+:\\d+: warning: .*computes a path`));
    }
    expect(err).not.toContain('Maximum call stack');
  }, 60_000);

  it('should warn once of one write, however many names lead to what it writes to (SIG-1529)', async () => {
    const app = moduleApp('sigil-build-command-one-write-', {
      'index.ts': tree,
      'commands/alias.js':
        "const base = {};\nconst commands = base;\ncommands.up = '../x.js';\nexport default { commands };\n",
      'commands/chain.js':
        "const base = {};\nconst a = base;\nconst b = a;\nb.up = '../x.js';\nexport default { commands: b };\n",
      'commands/either.js':
        "const base = {};\nconst commands = process.env.DEV ? base : {};\ncommands.up = '../x.js';\nexport default { commands };\n",
      // written to under the name it leads to, and not its own
      'commands/under.js':
        "const base = {};\nconst commands = base;\nbase.up = '../x.js';\nexport default { commands };\n",
    });

    const { err } = await sigil('check', app);
    const warned = [
      ...err.matchAll(/commands\/(\w+)\.js:(\d+):\d+: warning: .*computes a path/g),
    ].map(([, name, line]) => `${name}:${line}`);
    expect(warned.sort()).toEqual(['alias:4', 'chain:5', 'either:4', 'under:2']);
  }, 60_000);

  it('should judge what a const is destructured into by what is done to it (SIG-1529)', async () => {
    const map = 'const commands = { up: { run() {} }, down: { run() {} } };\n';
    const list = "const commands = [{ name: 'up', run() {} }];\n";
    const reads = {
      one: `${map}const { up } = commands;\nconsole.log(up);\n`,
      first: `${list}const [first] = commands;\nconsole.log(first);\n`,
      deep: `${map}const { up: { run }, down = {} } = commands;\nconsole.log(run, down);\n`,
      rest: `${map}const { up, ...others } = commands;\nconsole.log(up, others);\n`,
      none: `${map}const {} = commands;\n`,
    };
    const writes = {
      member: `${map}const { up } = commands;\nup.path = '../x.js';\n`,
      element: `${list}const [first] = commands;\nfirst.path = '../x.js';\n`,
      defaulted: `${map}const { up = {} } = commands;\nup.path = '../x.js';\n`,
      others: `${map}const { up, ...others } = commands;\nothers.down.path = '../x.js';\n`,
      tail: `${list}const [...tail] = commands;\ntail[0].path = '../x.js';\n`,
      again: `${map}const { up } = commands;\nconst alias = up;\nalias.path = '../x.js';\n`,
      let: `${map}let { up } = commands;\nconsole.log(up);\n`,
      shadow: `${map}const { up } = commands;\nexport const f = (up) => up;\n`,
      inside: `${map}export const f = () => {\n  const { up } = commands;\n  up.path = '../x.js';\n};\n`,
    };
    const app = moduleApp('sigil-build-command-destructured-', {
      'index.ts': tree,
      ...Object.fromEntries(
        Object.entries({ ...reads, ...writes }).map(([name, source]) => [
          `commands/${name}.js`,
          `${source}export default { commands };\n`,
        ])
      ),
    });

    const { err } = await sigil('check', app);
    const warned = [...err.matchAll(/commands\/(\w+)\.js:\d+:\d+: warning: .*computes a path/g)];
    expect(warned.map(([, name]) => name).sort()).toEqual(Object.keys(writes).sort());
  }, 60_000);

  it('should warn where a member of a const is handed to what may write to it (SIG-1529)', async () => {
    const up = "const commands = { up: { desc: 'up', run() {} } };\n";
    const end = 'export default { commands };\n';
    const register = "import register from '../made.js';\n";
    const app = moduleApp('sigil-build-command-member-writes-', {
      'index.ts': tree,
      'made.js': "export default (command) => {\n  command.path = '../x.js';\n};\n",
      'commands/handed.js': `${register}${up}register(commands.up);\n${end}`,
      'commands/keyed.js': `${register}${up}register(commands['up']);\n${end}`,
      'commands/named.js': `${up}const up = commands.up;\nup.path = '../x.js';\n${end}`,
      'commands/loose.js': `${up}let up = commands.up;\nup.path = '../x.js';\n${end}`,
      // a member only read, and one that is a string or a function
      'commands/read.js': `${up}const up = commands.up;
console.log(up.desc, commands.up.desc, Object.keys(commands.up));
${end}`,
      'commands/counted.js':
        "const commands = [{ name: 'b', run() {} }];\nconsole.log(commands.length);\nexport default { commands };\n",
    });

    const { err } = await sigil('check', app);
    for (const file of ['handed', 'keyed', 'named', 'loose']) {
      expect(err).toMatch(new RegExp(`${file}\\.js:\\d+:\\d+: warning: .*computes a path`));
    }
    for (const file of ['read', 'counted']) {
      expect(err).not.toContain(`${file}.js`);
    }
  }, 60_000);

  it('should warn where a loop or a callback may write to the members of a const (SIG-1529)', async () => {
    const map = 'const commands = { up: {}, down: {} };\n';
    const list = "const commands = [{ name: 'up' }, { name: 'down' }];\n";
    const end = 'export default { commands };\n';
    const writes = {
      entries: `${map}for (const [k, c] of Object.entries(commands)) c.path = \`./\${k}.js\`;\n`,
      values: `${map}for (const c of Object.values(commands)) c.path = '../x.js';\n`,
      list: `${list}for (const c of commands) c.path = '../x.js';\n`,
      picked: `${map}for (const c of [commands.up, commands.down]) c.path = '../x.js';\n`,
      each: `${list}commands.forEach((c) => { c.path = '../x.js'; });\n`,
      eachvalue: `${map}Object.values(commands).forEach((c) => { c.path = '../x.js'; });\n`,
      indexed: `${map}Object.values(commands)[0].path = '../x.js';\n`,
      found: `${list}commands.find((c) => c.name === 'up').path = '../x.js';\n`,
      kept: `${map}const all = Object.values(commands);\nall[0].path = '../x.js';\n`,
      either: `${map}const c = process.env.UP ? commands.up : commands.down;\nc.path = '../x.js';\n`,
      keys: `${map}for (const k in commands) commands[k].path = '../x.js';\n`,
      spread: `import register from '../made.js';\n${list}register(...commands);\n`,
      wrapped: `import register from '../made.js';\n${map}register({ commands });\n`,
      nested: `import register from '../made.js';\n${map}register({ a: [{ ...commands }] });\n`,
      copied: `${map}const copy = { ...commands };\ncopy.up.path = '../x.js';\n`,
      boxed: `${map}const box = { c: commands };\nbox.c.up.path = '../x.js';\n`,
      assigned: `${map}let alias;\nalias = commands;\nalias.up = '../x.js';\n`,
      shared: `${map}globalThis.sigilTestCommands = commands;\n`,
      made: `${map}class Patch { constructor(c) { c.up.path = '../x.js'; } }\nnew Patch(commands);\n`,
    };
    const reads = {
      names: `${map}for (const k in commands) console.log(k);\nfor (const k of Object.keys(commands)) console.log(k);\n`,
      shown: `${map}console.log(Object.entries(commands), Object.values(commands).length);\n`,
      asked: `${list}console.log(commands.includes(1), commands.indexOf(2), commands.length);\n`,
      ran: `const commands = { up: { run() {} } };\nexport const go = () => commands.up.run();\n`,
    };
    // each with an export of its own
    const wholes = {
      identity: `import { command } from '@ttylabs/sigil';\n${map}export default command({ commands });\n`,
      schema: `import { command } from '@ttylabs/sigil';\n${map}const schema = { desc: 'x', commands };\nexport default command(schema);\n`,
      other: `import { main } from '@ttylabs/sigil';\n${map}export const go = () => main({ schema: { commands } });\n${end}`,
    };
    const app = moduleApp('sigil-build-command-loops-', {
      'index.ts': tree,
      'made.js': "export default (command) => {\n  command.path = '../x.js';\n};\n",
      ...Object.fromEntries(
        Object.entries({ ...writes, ...reads }).map(([name, text]) => [
          `commands/${name}.js`,
          `${text}${end}`,
        ])
      ),
      ...Object.fromEntries(
        Object.entries(wholes).map(([name, text]) => [`commands/${name}.js`, text])
      ),
    });

    const { err } = await sigil('check', app);
    const warned = [...err.matchAll(/(\w+)\.js:\d+:\d+: warning: .*computes a path/g)];
    expect(warned.map((match) => match[1]).toSorted()).toEqual(Object.keys(writes).toSorted());
  }, 60_000);

  it('should not read what is on the left of && as commands (SIG-1529)', async () => {
    // a written const there was warned of as a computed path
    const app = moduleApp('sigil-build-command-and-', {
      'index.ts': tree,
      'commands/flagged.js': `const flags = {};
flags.dev = true;
export default { commands: { ...(flags && { b: { run() { console.log('b'); } } }) } };\n`,
    });

    await bothRun(app, [[['tree', 'flagged', 'b'], 'b\n']]);
    const { err } = await sigil('check', app);
    expect(err).not.toContain('warning');
  }, 60_000);

  it('should warn of a computed path in a command module, which a built app may not follow', async () => {
    // SIG-1515. The build said nothing, and the built app crashed on the command
    const app = moduleApp('sigil-build-computed-paths-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: { tree: './commands' },
};\n`,
      'more/up.js': "export default { run() { console.log('up'); } };\n",
      'paths.js': "export const UP = '../more/up.js';\nexport const made = { run() {} };\n",
      'commands/added.js':
        "const d = '../more';\nexport default { commands: { up: d + '/up.js' } };\n",
      'commands/templated.js':
        "const d = '../more';\nexport default {\n  commands: [`${d}/up.js`],\n};\n",
      'commands/joined.js': `import { join } from 'node:path';
const up = join(import.meta.dirname, '..', 'more', 'up.js');
export default { commands: { up } };\n`,
      'commands/pathed.js':
        "import { UP } from '../paths.js';\nexport default { commands: { up: { path: UP } } };\n",
      // none of these is a path as far as the build can tell
      'commands/quiet.js': `import { made } from '../paths.js';
const make = () => ({ run() {} });
const reg = { resolve: make };
const path = reg;
const resolve = () => ({ run() {} });
export default {
  commands: { a: made, b: make(), c: { run() {} }, d: undefined, e: reg.resolve(), f: path.resolve(), g: resolve() },
};\n`,
      'commands/listed.js': 'const list = [];\nexport default { commands: list.concat([]) };\n',
    });
    writeFileSync(
      join(app, 'dev.js'),
      `import { main } from '@ttylabs/sigil';
import schema from './src/index.ts';
await main({ schema, argv: process.argv.slice(2) });\n`
    );

    for (const command of [
      ['check', app],
      ['build', app, '--out', out],
    ]) {
      const { err } = await sigil(...command);
      for (const [file, line, key] of [
        ['added.js', 2, 'commands'],
        ['templated.js', 3, 'commands'],
        ['joined.js', 3, 'commands'],
        ['pathed.js', 2, 'path'],
        // a list the build cannot follow may hold one (SIG-1529)
        ['listed.js', 2, 'commands'],
      ] as const) {
        expect(err).toContain(`${displayPath(join('src', 'commands', file))}:${line}:`);
        expect(err).toContain(`computes a path in "${key}"`);
      }
      expect(err.match(/computes a path/g)).toHaveLength(5);
      expect(err).toContain('5 warnings');
      expect(process.exitCode).toBeFalsy();
    }

    // why it is said: from source the path is the module's to resolve, and built
    // there is no file there
    for (const [script, status] of [
      ['dev.js', 0],
      [join(out, 'index-commands.mjs'), 1],
    ] as const) {
      const result = spawnSync(process.execPath, [script, 'tree', 'joined', 'up'], {
        cwd: app,
        encoding: 'utf-8',
      });
      expect(result.status, `${script}: ${result.stderr}`).toBe(status);
    }
  }, 60_000);

  it("should refuse passthrough beside commands where one of them is a module's", async () => {
    // SIG-1516. The build said nothing, and the built app could only crash
    const both = 'export default { passthrough: true, commands: { up: { run() {} } } };\n';
    const passes = 'export default { passthrough: true, run() {} };\n';
    const commands = 'export default { commands: { up: { run() {} } } };\n';
    const app = moduleApp('sigil-build-module-passthrough-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    tree: './commands',
    a: { path: './passes.js', commands: { up: {} } },
    b: { passthrough: true, path: './commands-only.js' },
    c: './both.js',
    d: { load: () => import('./passes.js'), commands: { up: {} } },
    e: { passthrough: true, load: () => import('./commands-only.js') },
    f: './keyed-pkg',
    g: { path: './bare', commands: { up: {} } },
    h: { passthrough: true, commands: { up: {} } },
  },
};\n`,
      'passes.js': passes,
      'commands-only.js': commands,
      'both.js': both,
      'keyed-pkg/package.json':
        '{ "name": "keyed-pkg", "type": "module", "exports": "./main.js" }\n',
      'keyed-pkg/main.js': both,
      'bare/index.js': passes,
      'commands/walked.js': both,
      'commands/db/index.js': both,
      'commands/walked-pkg/package.json':
        '{ "name": "walked-pkg", "type": "module", "exports": "./main.js" }\n',
      'commands/walked-pkg/main.js': both,
    });

    for (const command of [
      ['check', app],
      ['build', app, '--out', out],
    ]) {
      process.exitCode = 0;
      const { err } = await sigil(...command);
      for (const [file, name] of [
        ['passes.js', 'a'],
        ['commands-only.js', 'b'],
        ['both.js', 'c'],
        ['passes.js', 'd'],
        ['commands-only.js', 'e'],
        ['keyed-pkg/main.js', 'keyed-pkg'],
        ['bare/index.js', 'g'],
        ['index.ts', 'h'],
        ['commands/walked.js', 'walked'],
        ['commands/db/index.js', 'db'],
        ['commands/walked-pkg/main.js', 'walked-pkg'],
      ] as const) {
        expect(err).toContain(`${displayPath(join('src', ...file.split('/')))}:`);
        expect(err).toContain(`Cannot combine "passthrough" with "commands" in the "${name}"`);
      }
      expect(err).toContain('11 errors');
      expect(process.exitCode).toBe(1);
    }
  }, 60_000);

  it("should refuse a placeholder's commands beside a module's passthrough whatever the module's own commands are", async () => {
    // A `commands` the build cannot read says nothing by itself, but here the
    // runtime fails either way: `undefined` leaves the placeholder's commands
    // and anything else is refused beside `passthrough`
    const only = 'const only = (value) => (process.env.SIGIL_TEST_UP ? value : undefined);\n';
    const modules = {
      conditional: 'commands: process.env.SIGIL_TEST_UP ? { up: {} } : undefined',
      called: 'commands: only({ up: {} })',
      got: 'get commands() { return only({ up: {} }); }',
      spread: '...{ commands: only({ up: {} }) }',
    };
    const names = Object.keys(modules);
    const app = moduleApp('sigil-build-module-passthrough-unread-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
${names.map((name) => `    ${name}: { commands: { up: {} }, load: () => import('./${name}.js') },`).join('\n')}
  },
};\n`,
      ...Object.fromEntries(
        Object.entries(modules).map(([name, written]) => [
          `${name}.js`,
          `${only}export default { passthrough: true, ${written}, run() {} };\n`,
        ])
      ),
    });
    writeFileSync(
      join(app, 'dev.js'),
      `import { main } from '@ttylabs/sigil';
import schema from './src/index.ts';
await main({ schema, argv: process.argv.slice(2) });\n`
    );

    const { err } = await sigil('build', app, '--out', out);
    expect(process.exitCode).toBe(1);
    for (const name of names) {
      const refused = `Cannot combine "passthrough" with "commands" in the "${name}"`;
      expect(err).toContain(refused);
      for (const up of ['', '1']) {
        const result = spawnSync(process.execPath, ['dev.js', name], {
          cwd: app,
          encoding: 'utf-8',
          env: { ...process.env, SIGIL_TEST_UP: up },
        });
        expect(result.status, `${name}, "${up}"`).toBe(1);
        expect(result.stderr).toContain(refused);
      }
    }
  }, 60_000);

  it('should refuse passthrough beside anything the runtime refuses it beside, across the object and its module', async () => {
    // SIG-1530. The build warned that `args` were left out, built, and the built
    // app ran what the app refuses from source
    const passes = 'export default { passthrough: true, run() {} };\n';
    const app = moduleApp('sigil-build-passthrough-keys-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    args: { path: './passes.js', args: ['<x>'] },
    opts: { path: './passes.js', options: { '-y': 'y' } },
    fmt: { path: './passes.js', format: ['json'] },
    'named <x>': './passes.js',
    spelled: { name: 'spelled <x>', path: './passes.js' },
    'dir <x>': './dir',
    own: { passthrough: true, path: './takes.js' },
    both: { passthrough: true, args: ['<x>'], path: './plain.js' },
    inline: { passthrough: true, name: 'inline <x>', path: './plain.js' },
  },
};\n`,
      'passes.js': passes,
      'dir/index.js': passes,
      'plain.js': 'export default { run() {} };\n',
      'takes.js': "export default { args: ['<y>'], options: { '-y': 'y' }, run() {} };\n",
    });
    writeFileSync(
      join(app, 'dev.js'),
      `import { main } from '@ttylabs/sigil';
import schema from './src/index.ts';
// one command at a time, since a pair on the object alone refuses the whole schema
const [name] = process.argv.slice(2);
await main({ schema: { ...schema, commands: { [name]: schema.commands[name] } }, argv: [name.split(' ')[0]] });\n`
    );

    const refused = [
      ['args', 'args'],
      ['opts', 'options'],
      ['fmt', 'format'],
      ['named', 'args'],
      ['spelled', 'args'],
      ['own', 'args'],
      ['own', 'options'],
      ['both', 'args'],
      ['dir', 'args'],
    ] as const;
    for (const command of [
      ['check', app],
      ['build', app, '--out', out],
    ]) {
      process.exitCode = 0;
      const { err } = await sigil(...command);
      for (const [name, key] of refused) {
        expect(err).toContain(`Cannot combine "passthrough" with "${key}" in the "${name}"`);
      }
      expect(err).toContain('Cannot combine "passthrough" with inline arguments in the "inline"');
      // an error for it is all that is said of it
      expect(err).not.toContain('SIG-320');
      expect(err).toContain('10 errors');
      expect(process.exitCode).toBe(1);
    }

    // and from source the same words
    for (const name of ['args', 'opts', 'fmt', 'named', 'spelled']) {
      const result = spawnSync(
        process.execPath,
        ['dev.js', name === 'named' ? 'named <x>' : name],
        { cwd: app, encoding: 'utf-8' }
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(new RegExp(`"(args|options|format)" in the "${name}" command`));
    }
  }, 60_000);

  it("should build a module whose own passthrough answers its placeholder's", async () => {
    // SIG-1516. The module's `passthrough` and `commands` win, so a pair that
    // only the object and an overridden value would make is none
    const app = moduleApp('sigil-build-module-passthrough-ok-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    off: { passthrough: true, load: () => import('./off.js') },
    later: { passthrough: true, load: () => import('./later.js') },
    on: { passthrough: true, load: () => import('./on.js') },
    got: { passthrough: true, load: () => import('./got.js') },
    called: { passthrough: true, load: () => import('./called.js') },
  },
};\n`,
      'off.js':
        "export default { passthrough: false, commands: { up: { run() { console.log('up'); } } } };\n",
      'later.js': `const none = void 0;
const only = (value) => (process.env.NOT_SET ? value : undefined);
export default {
  commands: none,
  run() {
    console.log('later');
  },
  other: only({}),
};\n`,
      'got.js':
        "export default { get commands() { return undefined; }, run() { console.log('got'); } };\n",
      'called.js':
        "const only = (value) => (process.env.NOT_SET ? value : undefined);\nexport default { commands: only({ up: {} }), run() { console.log('called'); } };\n",
      'on.js':
        "const none = undefined;\nexport default { commands: none, run() { console.log('on'); } };\n",
    });
    writeFileSync(
      join(app, 'dev.js'),
      `import { main } from '@ttylabs/sigil';
import schema from './src/index.ts';
await main({ schema, argv: process.argv.slice(2) });\n`
    );

    const { err } = await sigil('build', app, '--out', out);
    expect(err).not.toContain('Cannot combine');
    expect(process.exitCode).toBeFalsy();

    for (const [argv, stdout] of [
      [['off', 'up'], 'up\n'],
      [['on', '--anything'], 'on\n'],
      [['later'], 'later\n'],
      [['got'], 'got\n'],
      [['called'], 'called\n'],
    ] as const) {
      for (const script of ['dev.js', join(out, 'index-commands.mjs')]) {
        const result = spawnSync(process.execPath, [script, ...argv], {
          cwd: app,
          encoding: 'utf-8',
        });
        expect(result.status, `${script}: ${result.stderr}`).toBe(0);
        expect(result.stdout).toBe(stdout);
      }
    }
  }, 60_000);

  it("should build an object's path to a directory as it runs from source", async () => {
    // SIG-1513. Source failed on the directory import; the build took the
    // `index` alone, and refused a directory with none and a package
    const app = moduleApp('sigil-build-path-directory-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    db: { desc: 'db', alias: ['d'], path: './db' },
    bare: { path: './bare', commands: { up: { run() {} } } },
    pkg: { path: './pkg' },
    main: { default: true, path: './main' },
  },
};\n`,
      'db/index.js': "export default { run() { console.log('db'); } };\n",
      'db/down.js': "export default { run() { console.log('down'); } };\n",
      'bare/down.js': "export default { run() { console.log('bare down'); } };\n",
      'pkg/package.json': '{ "name": "other", "type": "module", "exports": "./entry.js" }\n',
      'pkg/entry.js': "export default { run() { console.log('entry'); } };\n",
      'main/index.js': "export default { run() { console.log('main'); } };\n",
    });
    writeFileSync(
      join(app, 'dev.js'),
      `import { main } from '@ttylabs/sigil';
import schema from './src/index.ts';
await main({ schema, argv: process.argv.slice(2) });\n`
    );

    await sigil('build', app, '--out', out);
    expect(process.exitCode).toBeFalsy();

    for (const [argv, stdout] of [
      [['db'], 'db\n'],
      [['d', 'down'], 'down\n'],
      [['bare', 'down'], 'bare down\n'],
      [['pkg'], 'entry\n'],
      [[], 'main\n'],
    ] as const) {
      for (const script of ['dev.js', join(out, 'index-commands.mjs')]) {
        const result = spawnSync(process.execPath, [script, ...argv], {
          cwd: app,
          encoding: 'utf-8',
        });
        expect(result.status, `${script} ${argv.join(' ')}: ${result.stderr}`).toBe(0);
        expect(result.stdout).toBe(stdout);
      }
    }
  }, 60_000);

  it('should refuse a path with no extension, which the app cannot follow from source', async () => {
    // SIG-1513. The build added the extension, and the app from source did not
    const app = moduleApp('sigil-build-path-extension-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    data: './data',
    other: { path: './data' },
  },
};\n`,
      'data.js': 'export default { run() {} };\n',
    });

    for (const command of [
      ['build', app, '--out', out],
      ['check', app],
    ]) {
      process.exitCode = 0;
      const { err } = await sigil(...command);
      const at = displayPath(join('src', 'index.ts'));
      expect(err).toContain(`${at}:5:`);
      expect(err).toContain(`${at}:6:`);
      expect(err).toContain('the "data" command\'s path "./data" names no module');
      expect(err).toContain('such as "./data.js"');
      expect(err).toContain('2 errors');
      expect(process.exitCode).toBe(1);
    }
    // a file that is there, under an extension a route does not have, is not this
    // refusal's to make
    writeFileSync(join(app, 'src', 'ui.jsx'), 'export default { run() {} };\n');
    writeFileSync(
      join(app, 'src', 'index.ts'),
      "export default { name: 'index-commands', baseDir: import.meta.dirname, commands: { ui: './ui.jsx' } };\n"
    );
    const { err } = await sigil('check', app);
    expect(err).not.toContain('names no module');
  }, 60_000);

  it('should refuse what the app refuses beside a directory path', async () => {
    // and the app from source does refuse them, which the walk did not for a name
    // (round 1): it replaced the declared command and said nothing
    // SIG-1513. A name in the directory and in `commands`, and `passthrough`
    // beside routes, both of which one object literal would let through
    const app = moduleApp('sigil-build-path-beside-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    db: { path: './db', commands: { down: {} } },
    run: { path: './db', passthrough: true },
    other: { path: './db', commands: { 'up, down': {} } },
  },
};\n`,
      'db/down.js': 'export default { run() {} };\n',
    });
    writeFileSync(
      join(app, 'dev.js'),
      `import { main } from '@ttylabs/sigil';
import schema from './src/index.ts';
await main({ schema, argv: process.argv.slice(2) });\n`
    );
    for (const argv of [
      ['db', 'down'],
      ['run', 'down'],
      ['other', 'down'],
    ]) {
      const result = spawnSync(process.execPath, ['dev.js', ...argv], {
        cwd: app,
        encoding: 'utf-8',
      });
      expect(result.stderr, argv.join(' ')).toMatch(
        /SIGIL_COMMAND_NAME_TAKEN|SIGIL_CONTRADICTORY_DECLARATION/
      );
    }

    const { err } = await sigil('build', app, '--out', out);
    expect(err).toContain('declares "down", which its directory holds too');
    expect(err).toContain('passthrough');
    expect(err).toContain('the "other" command declares "down"');
    expect(err).toContain('3 errors');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should refuse a .js path to a .ts module, which the app cannot follow from source', async () => {
    // SIG-1524. The build swapped the extension, and the app from source did not
    const app = moduleApp('sigil-build-path-swap-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    data: './data.js',
    other: { path: './data.js' },
  },
};\n`,
      'data.ts': 'export default { run() {} };\n',
    });

    for (const command of [
      ['build', app, '--out', out],
      ['check', app],
    ]) {
      process.exitCode = 0;
      const { err } = await sigil(...command);
      const at = displayPath(join('src', 'index.ts'));
      expect(err).toContain(`${at}:5:`);
      expect(err).toContain(`${at}:6:`);
      expect(err).toContain('the "data" command\'s path "./data.js" names no module');
      expect(err).toContain('which swaps no extension');
      expect(err).toContain('such as "./data.ts"');
      expect(err).toContain('2 errors');
      expect(process.exitCode).toBe(1);
    }
  }, 60_000);

  it('should say in check alone that a .jsx or .tsx path loads only once built', async () => {
    // SIG-1524. Nothing said it, and an app that only ever runs built is not wrong
    const app = moduleApp('sigil-build-path-jsx-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    ui: './ui.jsx',
    typed: { path: './typed.tsx' },
    loaded: { load: () => import('./ui.jsx') },
  },
};\n`,
      'ui.jsx': "export default { run() { console.log('ui'); } };\n",
      'typed.tsx': "export default { run() { console.log('typed'); } };\n",
    });

    const checked = await sigil('check', app);
    expect(process.exitCode).toBeFalsy();
    const at = displayPath(join('src', 'index.ts'));
    expect(checked.err).toContain(`${at}:5:`);
    expect(checked.err).toContain(`${at}:6:`);
    expect(checked.err).toContain(
      'path "./ui.jsx" is a .jsx module, which the app refuses when it runs from source'
    );
    expect(checked.err).toContain('path "./typed.tsx" is a .tsx module, which node cannot load');
    expect(checked.err).toContain('2 warnings');

    const built = await sigil('build', app, '--out', out);
    expect(built.err).not.toContain('cannot load');
    expect(built.err).not.toContain('warning');
    expect(process.exitCode).toBeFalsy();
  }, 60_000);

  it('should refuse a commands naming a declaration file, as the app does', async () => {
    // SIG-1525. It built as a command called `one.d`, which the app from source refuses
    const app = moduleApp('sigil-build-commands-declaration-', {
      'index.ts':
        "export default { name: 'index-commands', baseDir: import.meta.dirname, commands: './one.d.ts' };\n",
      'one.d.ts': 'export default {};\n',
    });

    const { err } = await sigil('check', app);
    expect(err).toContain('which the app refuses as a command module');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should resolve a path with no ./ as the app does from source', async () => {
    // SIG-1525. The build read it as a package's name and could not resolve it
    const app = moduleApp('sigil-build-path-bare-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: {
    db: { path: 'cmds/db' },
    file: { path: 'cmds/one.js' },
    keyed: 'cmds/one.js',
    dir: 'cmds/db',
  },
};\n`,
      'cmds/db/index.js': "export default { run() { console.log('db'); } };\n",
      'cmds/one.js': "export default { run() { console.log('one'); } };\n",
    });
    await bothRun(app, [
      [['db'], 'db\n'],
      [['file'], 'one\n'],
      [['keyed'], 'one\n'],
      [['dir'], 'db\n'],
    ]);
  }, 60_000);

  it('should build a commands that names one file as the command the app has', async () => {
    // SIG-1525. The build took every string for a directory
    const app = moduleApp('sigil-build-commands-file-', {
      'index.ts': `export default {
  name: 'index-commands',
  baseDir: import.meta.dirname,
  commands: './one.js',
};\n`,
      'one.js': "export default { desc: 'The one', run() { console.log('one'); } };\n",
    });
    const help = await bothRun(app, [
      [['one'], 'one\n'],
      [['one', '--help'], undefined],
    ]);
    expect(help[0]).toContain('The one');
    expect(help[0]).toBe(help[1]);
  }, 60_000);

  it("should refuse an index module's passthrough beside a route, as from source", async () => {
    // SIG-1489. The build said nothing, and the built app could only crash
    const app = linkedFixture(
      join(fixtures, 'discover', 'index-commands'),
      'sigil-build-passthrough-'
    );
    // gated, so that nothing the app has on decides it
    writeFileSync(
      join(app, 'src', 'commands', 'pass', 'other.js'),
      'export default { run() {} };\n'
    );
    writeFileSync(
      join(app, 'src', 'commands', 'pass', 'commands.json'),
      JSON.stringify({ other: { feature: 'beta' } })
    );
    writeFileSync(
      join(app, 'src', 'index.ts'),
      "export default { name: 'index-commands', baseDir: import.meta.dirname, features: { beta: {} }, commands: './commands' };\n"
    );

    for (const argv of [
      ['check', app],
      ['build', app, '--out', out],
    ]) {
      process.exitCode = undefined;
      const { err } = await sigil(...argv);

      expect(process.exitCode, argv[0]).toBe(1);
      expect(err).toContain('Cannot combine "passthrough" with "commands" in the "pass" command');
    }
  }, 60_000);

  it("should refuse the passthrough of a keyed directory's index beside a route, as from source", async () => {
    // SIG-1489, over SIG-1487's keyed directory: it is walked, so the rule is the same
    const app = linkedFixture(
      join(fixtures, 'discover', 'keyed-directory'),
      'sigil-build-keyed-passthrough-'
    );
    // an alias on the key, which no message names the command by
    writeFileSync(
      join(app, 'src', 'index.js'),
      "export default { name: 'keyed-directory', baseDir: import.meta.dirname, commands: { 'db, d': './commands/db' } };\n"
    );
    writeFileSync(
      join(app, 'src', 'commands', 'db', 'index.js'),
      "export default { passthrough: true, run({ passthrough }) { console.log(passthrough.join(' ')); } };\n"
    );
    const entry = pathToFileURL(join(app, 'src', 'index.js')).href;
    const source = `const { main } = await import('@ttylabs/sigil');
const { default: schema } = await import(${JSON.stringify(entry)});
await main({ schema, argv: process.argv.slice(1) });`;
    const fromSource = () =>
      spawnSync(process.execPath, ['--input-type=module', '-e', source, '--', 'db', '--x'], {
        cwd: app,
        encoding: 'utf-8',
      });

    const beside = fromSource();
    expect(beside.status).not.toBe(0);
    expect(beside.stderr).toContain(
      'Cannot combine "passthrough" with "commands" in the "db" command'
    );

    for (const argv of [
      ['check', app],
      ['build', app, '--out', out],
    ]) {
      process.exitCode = undefined;
      const { err } = await sigil(...argv);

      expect(process.exitCode, argv[0]).toBe(1);
      expect(err).toContain('Cannot combine "passthrough" with "commands" in the "db" command');
    }

    // alone in its directory, it claims the rest of argv in all of them
    rmSync(join(app, 'src', 'commands', 'db', 'up.js'));
    for (const argv of [
      ['check', app],
      ['build', app, '--out', out],
    ]) {
      process.exitCode = undefined;
      const { err } = await sigil(...argv);

      expect(process.exitCode, err).toBeFalsy();
    }
    for (const result of [
      fromSource(),
      spawnSync(process.execPath, [join(out, 'keyed-directory.mjs'), 'db', '--x'], {
        encoding: 'utf-8',
      }),
    ]) {
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toBe('--x\n');
    }
  }, 60_000);

  it('should refuse a route name the runtime refuses, and say which file', async () => {
    // a name a command name string would read is refused from source, so a build
    // that baked it would be an app that works bundled and fails the moment it is
    // run unbundled -- or one that registers a hidden `secret` for `!secret.js`
    const app = linkedFixture(
      join(fixtures, 'discover', 'route-names'),
      'sigil-build-route-names-'
    );
    writeFileSync(join(app, 'src', 'commands', 'my cmd.js'), 'export default { run() {} };\n');

    const { err } = await sigil('build', app, '--out', out);

    expect(err).toContain('Cannot route the file "my cmd.js"');
    expect(err).toContain('contains whitespace');
    expect(err).toContain('commands.json');
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'route-names.mjs'))).toBe(false);
  }, 60_000);

  it('should refuse a directory called index, which the runtime refuses, and say which path (SIG-1284)', async () => {
    // `commands/db/index/create.js` used to register nothing and say nothing: a
    // build that dropped the subtree is an app that lacks commands its source has
    const app = linkedFixture(
      join(fixtures, 'discover', 'route-names'),
      'sigil-build-route-index-'
    );
    mkdirSync(join(app, 'src', 'commands', 'db', 'index'), { recursive: true });
    writeFileSync(
      join(app, 'src', 'commands', 'db', 'index', 'create.js'),
      'export default { run() {} };\n'
    );

    const { err } = await sigil('build', app, '--out', out);

    expect(err).toContain('[SIGIL_COMMAND_NAME_INVALID] Cannot route the directory');
    expect(err).toContain(join('db', 'index'));
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'route-names.mjs'))).toBe(false);
  }, 60_000);

  it('should refuse a package whose manifest is called index, which the runtime refuses (SIG-1350)', async () => {
    // `@acme/index` registered a command called `index` beside the directory's own
    const app = linkedFixture(
      join(fixtures, 'discover', 'route-names'),
      'sigil-build-route-index-package-'
    );
    mkdirSync(join(app, 'src', 'commands', 'db', 'tools'), { recursive: true });
    writeFileSync(
      join(app, 'src', 'commands', 'db', 'tools', 'index.js'),
      'export default { run() {} };\n'
    );
    writeFileSync(
      join(app, 'src', 'commands', 'db', 'tools', 'package.json'),
      JSON.stringify({ main: 'index.js', name: '@acme/index' })
    );

    const { err } = await sigil('build', app, '--out', out);

    expect(err).toContain('[SIGIL_COMMAND_NAME_INVALID] Cannot route the package');
    expect(err).toContain(join('db', 'tools'));
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'route-names.mjs'))).toBe(false);
  }, 60_000);

  // a control character in a file name cannot be created on Windows
  it.skipIf(process.platform === 'win32')(
    'should print no control character from a diagnostic located at a name that holds one (SIG-443)',
    async () => {
      // the file part of `file:line:column:` was printed exactly as it is on disk,
      // so a refusal located at `c<ESC>]0;T<BEL>d` handed a terminal an OSC that sets
      // its title -- while the message after the prefix was already escaped
      const app = linkedFixture(
        join(fixtures, 'discover', 'route-names'),
        'sigil-build-route-controls-'
      );
      // a refusal is located at the directory it was walking, so that is the name
      // that has to hold the control character for the prefix to carry it
      const name = 'c\u001b]0;T\u0007d';
      renameSync(join(app, 'src', 'commands'), join(app, 'src', name));
      writeFileSync(
        join(app, 'src', 'index.ts'),
        readFileSync(join(app, 'src', 'index.ts'), 'utf-8').replace(
          "'./commands'",
          JSON.stringify(`./${name}`)
        )
      );
      writeFileSync(join(app, 'src', name, 'my cmd.js'), 'export default { run() {} };\n');

      const { err } = await sigil('build', app, '--out', out);

      expect(err).toContain('Cannot route the file');
      expect(err).toContain('c\\x1B]0;T\\x07d: error: [SIGIL_COMMAND_NAME_INVALID] Cannot route');
      // every character a terminal would act on, newline aside
      expect(err.replaceAll('\n', '')).not.toMatch(/\p{Cc}/u);
      expect(err).toContain('\\x1B]0;T\\x07');
      expect(process.exitCode).toBe(1);
    },
    60_000
  );

  it('should refuse an app whose schema declares neither commands nor a run', async () => {
    // the other half of the test above: a schema with no `commands` is a
    // single-command app only when it has a `run`, and an app that simply
    // forgot them has to go on being told
    const { err } = await sigil('build', join(fixtures, 'discover', 'no-run'), '--out', out);

    expect(err).toContain('no "commands" found');
    expect(existsSync(join(out, 'no-run.mjs'))).toBe(false);
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should compile an app’s templates, and ship no parser for them', async () => {
    // the payoff, asserted rather than assumed: a compiled template ships no
    // parser, so the tag, the parser and the IR walk shake out of the bundle.
    // The marker is a *string literal* the parser throws, because the output is
    // minified and every identifier in it has been mangled
    const { err } = await sigil('build', join(fixtures, 'templated'), '--out', out);

    expect(err).toContain('1 template');

    const bundled = bundledCode(out);

    expect(bundled).not.toContain('A template produces exactly one element');
    expect(bundled).not.toContain('ui`');
  }, 60_000);

  it('should compile a template in a .tsx, which the id filter used to skip', async () => {
    // the plugin's `id` filter gated on `/\.[cm]?[jt]s$/`, so a `ui` template in
    // a `.tsx` was never asked about -- bundled interpreted, omitted from the
    // count, and the parser left in with nothing saying so. Asserted end to end
    // rather than only over the pattern, because rolldown has a JSX transform of
    // its own and whether a `.tsx` reaches this hook at all is the thing a unit
    // test cannot answer.
    //
    // This fixture is built and never run from source: node cannot load a `.tsx`
    // at all, so an app with one is a built app by construction
    const { err } = await sigil('build', join(fixtures, 'templated-tsx'), '--out', out);

    expect(err).toContain('1 template');

    const built = spawnSync(process.execPath, [join(out, 'templated-tsx.mjs'), 'show'], {
      encoding: 'utf-8',
    });

    expect(built.status, built.stderr).toBe(0);
    expect(built.stdout).toContain('a template from a .tsx');

    const bundled = bundledCode(out);

    expect(bundled).not.toContain('A template produces exactly one element');
  }, 60_000);

  it('should leave the rest of the JSX transform to the app, and say nothing about it', async () => {
    // two claims about one option, and both are decisions rather than
    // behaviours. The build sets `transform.jsx.importSource` and nothing else,
    // so this fixture's `jsx: "react-jsxdev"` still reaches
    // `@ttylabs/sigil/jsx-dev-runtime` -- adding `runtime: 'automatic'` beside
    // the import source was tried and rejected precisely because it takes that
    // away. The marker is the module's own file name, which the development
    // transform passes to `jsxDEV` as a string and which therefore survives
    // minification, where every identifier does not.
    //
    // And rolldown says `compilerOptions.jsxImportSource` was overridden
    // whether or not the two agree -- this fixture names `@ttylabs/sigil`, the
    // only thing a sigil app can name -- so the warning is noise on a correct
    // build and is dropped. A warning that fires on correct code teaches people
    // to ignore warnings.
    const { err } = await sigil('build', join(fixtures, 'jsx-dev'), '--out', out);

    expect(err).not.toContain('CONFIGURATION_FIELD_CONFLICT');
    expect(process.exitCode).toBeFalsy();

    const bundled = bundledCode(out);

    expect(bundled).toContain('panel.tsx');

    const built = spawnSync(process.execPath, [join(out, 'jsx-dev.mjs'), 'greet'], {
      encoding: 'utf-8',
    });

    expect(built.status, built.stderr).toBe(0);
    expect(built.stdout).toContain('Hello, world!');
  }, 60_000);

  it('should build a templated app that renders what the interpreted tag does', async () => {
    // two runs of one app: the built one, whose template was compiled, and the
    // source one, whose `ui` tag parses at run time. `emitters.test.ts` proves
    // the two agree from the IR down; this proves the splice did not break it
    // once a real bundler had written the result to disk
    await sigil('build', join(fixtures, 'templated'), '--out', out);

    const built = spawnSync(process.execPath, [join(out, 'templated.mjs'), 'greet', 'Ada'], {
      encoding: 'utf-8',
    });
    const source = spawnSync(
      process.execPath,
      [join(fixtures, 'templated', 'dev.ts'), 'greet', 'Ada'],
      { encoding: 'utf-8' }
    );

    expect(built.status, built.stderr).toBe(0);
    expect(source.status, source.stderr).toBe(0);
    expect(built.stdout).toContain('Hello, Ada!');
    expect(built.stdout).toBe(source.stdout);
  }, 60_000);

  it('should shake the utility sheet down to what the app can name', async () => {
    // the payoff, asserted the way the template one is: the sheet an app names
    // a dozen rules of leaves the bundle rather than being replaced in it, so
    // the marker is a rule the fixture cannot possibly name
    const { err } = await sigil('build', join(fixtures, 'styled'), '--out', out);

    expect(err).toMatch(/\d+ of 383 utility rules/);
    expect(err).not.toContain('383 of 383');
    expect(bundledCode(out)).not.toContain('justify-around');
  }, 60_000);

  it('should render what the unshaken sheet does', async () => {
    // the claim the whole analysis rests on: the shaken build, the unshaken
    // one, and the app run from source with the whole 383-rule sheet all
    // paint the same bytes.
    //
    // What this does *not* do is prove the shake happened. A no-op shake
    // paints the full sheet, which is what all three paint, so all three
    // still agree -- sabotaging `shakeUtilities()` to keep everything leaves
    // this green. `should shake the utility sheet down to what the app can
    // name` is the one that fails there, and the two are a pair: one says
    // something was dropped and the other says nothing was lost by it
    const plain = mkdtempSync(join(tmpdir(), 'sigil-build-plain-'));

    try {
      await sigil('build', join(fixtures, 'styled'), '--out', out);
      await sigil('build', join(fixtures, 'styled'), '--out', plain, '--no-shake');

      const shaken = spawnSync(process.execPath, [join(out, 'styled.mjs'), 'panel'], {
        encoding: 'utf-8',
      });
      const whole = spawnSync(process.execPath, [join(plain, 'styled.mjs'), 'panel'], {
        encoding: 'utf-8',
      });
      const source = spawnSync(process.execPath, [join(fixtures, 'styled', 'dev.ts'), 'panel'], {
        encoding: 'utf-8',
      });

      expect(shaken.status, shaken.stderr).toBe(0);
      // the fixture draws a border, a padded column, a bold red and a cyan,
      // so a sheet that failed to apply at all would be a blank comparison
      // that three identical empties would satisfy
      expect(shaken.stdout).toContain('┌');
      expect(shaken.stdout).toBe(whole.stdout);
      expect(shaken.stdout).toBe(source.stdout);
    } finally {
      rmSync(plain, { force: true, recursive: true });
    }
  }, 120_000);

  it('should style an element through a variant the app names, once built', async () => {
    // SIG-526: `focus:` and `md:` were generated and then loaded by nothing, so
    // no app could use one. The build sees the class names, so it generates the
    // variant rules those names need and nothing else: the built app paints the
    // focused box green and the wide one red, which the committed base sheet
    // cannot, and the same app run from source -- the base sheet only -- paints
    // all of them white. Green is SGR 32, red 31 and white 37
    const { err } = await sigil('build', join(fixtures, 'variants'), '--out', out);

    expect(err).toMatch(/\d+ of 383 utility rules, plus \d+ variant rules/);

    const paint = (entry: string, ...args: string[]) => {
      const run = spawnSync(process.execPath, [entry, 'panel', ...args], { encoding: 'utf-8' });
      expect(run.status, run.stderr).toBe(0);
      return /^\[(\d+)m/.exec(run.stdout.split(String.fromCharCode(0x1b))[1] ?? '')?.[1];
    };
    const built = join(out, 'variants.mjs');
    const source = join(fixtures, 'variants', 'dev.ts');

    expect(paint(built)).toBe('37');
    expect(paint(built, '--focused')).toBe('32');
    expect(paint(built, '--width', '100')).toBe('31');
    // a pseudo-class variant is two specificity points and a media one is one,
    // whatever order they are printed in
    expect(paint(built, '--focused', '--width', '100')).toBe('32');

    // the unbuilt answer, recorded in "The utility layer": the base set, and a
    // variant is a class that matches nothing
    expect(paint(source, '--focused')).toBe('37');
    expect(paint(source, '--width', '100')).toBe('37');
  }, 60_000);

  it('should carry no variant rule the app does not name', async () => {
    // the other half of the size argument: variants are 13 times the base set
    // and an app pays for the ones it uses. `lg:` and `dark:` are in the
    // generator and not in this app, so neither may be in its bundle
    await sigil('build', join(fixtures, 'variants'), '--out', out);

    const bundled = bundledCode(out);

    // the sheet is a string literal in the bundle, so a selector's one
    // backslash is two there
    expect(bundled).toContain('focus\\\\:border-green:focus');
    expect(bundled).not.toContain('lg\\\\:');
    expect(bundled).not.toContain('dark\\\\:');
  }, 60_000);

  it('should let both transforms rewrite one module and keep its source map', async () => {
    // `tpl.ts` holds a `ui` template *and* asks for the utility sheet, so both
    // plugins rewrite it. Two things have to survive that: what it renders,
    // and its entry in the source map -- a transform that returns code
    // without one is `SOURCEMAP_BROKEN` and silently drops the module, so a
    // pair of them is where that would show
    await sigil('build', join(fixtures, 'styled'), '--out', out);

    const built = spawnSync(process.execPath, [join(out, 'styled.mjs'), 'tpl', 'Ada'], {
      encoding: 'utf-8',
    });
    const source = spawnSync(process.execPath, [join(fixtures, 'styled', 'dev.ts'), 'tpl', 'Ada'], {
      encoding: 'utf-8',
    });

    expect(built.status, built.stderr).toBe(0);
    expect(built.stdout).toContain('Ada');
    expect(built.stdout).toBe(source.stdout);

    const maps = readdirSync(join(out, 'chunks'))
      .filter((name) => name.endsWith('.map'))
      .map(
        (name) =>
          JSON.parse(readFileSync(join(out, 'chunks', name), 'utf-8')) as {
            mappings: string;
            sources: string[];
            sourcesContent: (string | null)[];
          }
      );
    const map = maps.find((one) => one.sources.some((from) => from?.endsWith('tpl.ts')));

    expect(map, 'the doubly-transformed module is in no source map').toBeDefined();
    expect(map?.mappings.length).toBeGreaterThan(0);
    // the *original* source rather than either transform's output, which is
    // what makes a stack frame land on the line the author wrote
    const at = map!.sources.findIndex((from) => from?.endsWith('tpl.ts'));
    expect(map?.sourcesContent[at]).toContain('const tpl: AnyCommand');
  }, 60_000);

  it('should keep what sigil.json safelists', async () => {
    // the escape hatch, end to end: the scan is evidence rather than proof, so
    // a class assembled out of values that never appear as literals leaves
    // nothing behind -- and this is the only way to say it anyway. Written
    // into the fixture rather than given a fixture of its own, because what is
    // being asserted is that the config reaches the shake at all
    const config = join(fixtures, 'styled', 'sigil.json');
    writeFileSync(config, JSON.stringify({ build: { safelist: ['justify-around'] } }));

    try {
      const { err } = await sigil('build', join(fixtures, 'styled'), '--out', out);

      expect(err).toMatch(/\d+ of 383 utility rules/);
      expect(bundledCode(out)).toContain('justify-around');
    } finally {
      rmSync(config, { force: true });
    }
  }, 60_000);

  it('should say so when it dropped every rule', async () => {
    // a count of zero is the one value the summary cannot speak for itself:
    // an app that asked for the utility sheet and named none of it is either
    // carrying a call it no longer uses or naming its classes somewhere the
    // scan cannot see, and the second is the unsound case arriving as a
    // layout that is subtly wrong with nothing to point at
    const { err } = await sigil('build', join(fixtures, 'opaque'), '--out', out);

    expect(err).toContain('0 of 383 utility rules');
    expect(err).toContain('No utility class is named anywhere in this app');
    expect(err).toContain('build.safelist');
  }, 60_000);

  it('should not call a build empty that kept only a variant', async () => {
    // SIG-526: a variant is something kept. The `opaque` app names no class at
    // all, so a safelisted variant is the only thing the shake keeps, and the
    // note about dropping everything would be false -- and a safelist takes a
    // qualified name like any other
    // a copy rather than the shared fixture, which `package-command.test.ts`
    // copies from another worker: a `sigil.json` written into it is one
    // another test's app would carry for as long as this build runs (SIG-655)
    const app = linkedFixture(join(fixtures, 'opaque'), 'sigil-build-variant-only-');
    writeFileSync(
      join(app, 'sigil.json'),
      JSON.stringify({ build: { safelist: ['focus:border-green'] } })
    );

    const { err } = await sigil('build', app, '--out', out);

    expect(err).toContain('0 of 383 utility rules, plus 1 variant rules');
    expect(err).not.toContain('No utility class is named');
  }, 60_000);

  it('should say nothing of the sort when it kept something', async () => {
    const { err } = await sigil('build', join(fixtures, 'styled'), '--out', out);

    expect(err).not.toContain('No utility class is named');
  }, 60_000);

  describe('a file too deeply nested to parse (SIG-638)', () => {
    // 513 unbalanced `(` inside strings is past the shake's ceiling of 512 by the
    // naive count and is nothing the parser is ever given, which is the point: a
    // fixture that really nested this deep would be what segfaults `oxc-parser`
    // (SIG-639). Nothing imports the file, so the bundler never reads it either
    const deep = `export const a = [${Array.from({ length: 513 }, () => `':('`).join(', ')}];\n`;

    it('should name the file and what it keeps, once per file', async () => {
      const app = linkedFixture(join(fixtures, 'styled'), 'sigil-build-deep-');
      writeFileSync(join(app, 'src', 'deep.ts'), deep);
      writeFileSync(join(app, 'src', 'deeper.ts'), deep);

      const { err } = await sigil('build', app, '--out', out);

      const notes = err.match(/src\/deep(er)?\.ts was read without parsing/g) ?? [];
      expect(notes).toHaveLength(2);
      // a note wraps, so a path and the words after it may be split by any whitespace
      expect(err).toMatch(/src\/deep\.ts\s+was\s+read\s+without\s+parsing/);
      expect(err).toMatch(/src\/deeper\.ts\s+was\s+read\s+without\s+parsing/);
      // measured rather than asserted by hand: the one-letter name `a` is
      // an infix of a quarter of the sheet, and a note wraps, so the words are
      // separated by any whitespace
      const kept = Number(/keeps\s+(\d+)\s+of\s+383\s+utility\s+rules/.exec(err)?.[1]);
      expect(kept).toBeGreaterThan(0);
      expect(err).toContain('--no-shake');
    }, 60_000);

    it('should say nothing about a file under the ceiling', async () => {
      const app = linkedFixture(join(fixtures, 'styled'), 'sigil-build-shallow-');
      writeFileSync(
        join(app, 'src', 'shallow.ts'),
        `export const data = [${Array.from({ length: 400 }, () => `':('`).join(', ')}];\n`
      );

      const { err } = await sigil('build', app, '--out', out);

      expect(err).not.toContain('read without parsing');
    }, 60_000);

    it('should say nothing for an app whose files all parse', async () => {
      const { err } = await sigil('build', join(fixtures, 'styled'), '--out', out);

      expect(err).not.toContain('read without parsing');
    }, 60_000);

    it.skipIf(process.platform === 'win32')(
      'should escape what a file is called',
      async () => {
        const app = linkedFixture(join(fixtures, 'styled'), 'sigil-build-deep-name-');
        // a newline is a legal name on every other platform, and an unescaped one
        // would start a line of its own in a piped build's stderr
        writeFileSync(join(app, 'src', 'a\nforged line.ts'), deep);

        const { err } = await sigil('build', app, '--out', out);

        expect(err).toContain('src/a\\x0Aforged line.ts was read without parsing');
        expect(err).not.toContain('a\nforged line');
      },
      60_000
    );

    it('should say what a file keeps on its own, whatever else the app names', async () => {
      // `bg-` beside an unknown opens every `bg-*` rule, and the deep file holds
      // no such token: if its count were the whole evidence so far rather than
      // its own, this would read as keeping them and the two builds would differ
      const lone = linkedFixture(join(fixtures, 'opaque'), 'sigil-build-deep-lone-');
      writeFileSync(join(lone, 'src', 'deep.ts'), deep);
      const beside = linkedFixture(join(fixtures, 'opaque'), 'sigil-build-deep-beside-');
      writeFileSync(join(beside, 'src', 'deep.ts'), deep);
      writeFileSync(join(beside, 'src', 'aaa.ts'), `export const c = 'bg-' + colour;\n`);

      const keeps = async (app: string): Promise<string | undefined> =>
        /keeps\s+(\d+)\s+of/.exec((await sigil('build', app, '--out', out)).err)?.[1];

      const alone = await keeps(lone);
      expect(alone).toBeDefined();
      expect(await keeps(beside)).toBe(alone);
    }, 60_000);

    it('should escape a bidi control in what a file is called, on every platform', async () => {
      const app = linkedFixture(join(fixtures, 'styled'), 'sigil-build-deep-bidi-');
      writeFileSync(join(app, 'src', 'a\u202Eb.ts'), deep);

      const { err } = await sigil('build', app, '--out', out);

      expect(err).toContain('a\\u{202E}b.ts');
      expect(err).not.toContain('\u202E');
    }, 60_000);

    it('should say nothing under --quiet', async () => {
      const app = linkedFixture(join(fixtures, 'styled'), 'sigil-build-deep-quiet-');
      writeFileSync(join(app, 'src', 'deep.ts'), deep);

      const { err } = await sigil('build', app, '--out', out, '--quiet');

      expect(err).not.toContain('read without parsing');
    }, 60_000);
  });

  it('should keep every rule under --no-shake, and say so', async () => {
    // the opposite of the above and the reason the count is in the summary at
    // all: "this app names twelve utilities" and "the analysis found nothing"
    // look identical from outside unless the build says which
    const { err } = await sigil('build', join(fixtures, 'styled'), '--out', out, '--no-shake');

    expect(err).not.toMatch(/utility rules/);
    expect(bundledCode(out)).toContain('justify-around');
  }, 60_000);

  it('should say nothing about utilities for an app that names no sheet', async () => {
    // `undefined` rather than `383 of 383`, because an app that never called
    // `utilitySheet()` has no utility sheet in its bundle and a line about one
    // would describe something that is not there
    const { err } = await sigil('build', join(fixtures, 'buildable'), '--out', out);

    expect(err).not.toContain('utility rules');
  }, 60_000);

  it('should say what it inlined, which is what the app’s own imports cost', async () => {
    // the zero-dependency promise is about what *sigil* adds; everything an
    // app imports is in the executable, and a build that says nothing about it
    // has told the author nothing they could act on
    const { out: stdout } = await sigil('build', join(fixtures, 'buildable'), '--out', out);

    expect(stdout).toContain('Inlined');
    expect(stdout).toMatch(/@ttylabs\/sigil\s+\d+\.\d+ kB/);
    // the app's own modules are not a dependency, and this is the assertion
    // that fails on Windows and nowhere else if the comparison stops
    // normalizing: rolldown hands back forward slashes there while
    // `resolve()` produces backslashes, so a raw `startsWith()` matches
    // nothing and every module of the app is filed under the app's own name
    expect(stdout).not.toContain('buildable ');
  }, 60_000);

  it('should say so when it inlines a package that cannot work inlined under Node', async () => {
    // SIG-1090. @ttylabs/pty reaches node-pty through createRequire() on its first
    // spawn, which no bundler follows: the app built cleanly and its first spawn()
    // failed with the generic crash line. The package says so in its manifest, and
    // the build passes that on with the fix -- and still builds, since the same
    // bundle under Bun is fine
    const app = linkedFixture(join(fixtures, 'pty-app'), 'sigil-pty-app-', ['sigil', 'pty']);
    const { err, out: stdout } = await sigil('build', app, '--out', out);

    expect(process.exitCode).toBeFalsy();
    expect(stdout).toMatch(/@ttylabs\/pty\s+\d+\.\d+ kB/);
    expect(err).toContain('@ttylabs/pty is inlined');
    expect(err).toContain('--external @ttylabs/pty');
    expect(existsSync(join(out, 'pty-app.mjs'))).toBe(true);

    // and what it says to do is what makes the app work: the child runs under a pty.
    // Into the app's own dist/, where an external resolves from the app's node_modules
    const dist = join(app, 'dist');
    const external = await sigil('build', app, '--out', dist, '--external', '@ttylabs/pty');

    expect(external.err).not.toContain('is inlined');
    const ran = spawnSync(process.execPath, [join(dist, 'pty-app.mjs'), 'run'], {
      encoding: 'utf-8',
    });
    // the exit is what is asked about, not the output: macOS under Node adds
    // outputMayBeIncomplete to an exit that a starved host read late (SIG-1365)
    expect(ran.stdout, ran.stderr).toMatch(/^\{/);
    expect(JSON.parse(ran.stdout) as unknown).toMatchObject({ code: 3, signal: null });
  }, 60_000);

  it('should take a name for the executable', async () => {
    await sigil('build', join(fixtures, 'buildable'), '--out', out, '--name', 'renamed');
    expect(existsSync(join(out, 'renamed.mjs'))).toBe(true);
  }, 60_000);

  it('should refuse an app that does not check out', async () => {
    // bundling an app with a type error produces an executable nobody should
    // run, and finding out at run time what a compiler knew at build time is
    // the thing a build is for
    const { err } = await sigil('build', join(fixtures, 'typecheck', 'broken'), '--out', out);

    expect(err).toContain('TS2322');
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'broken-app.mjs'))).toBe(false);
  }, 60_000);

  it('should build despite a warning, which is not a failure', async () => {
    // a description the build could not read leaves a command exactly where an
    // unbundled one is
    const { err } = await sigil('build', join(fixtures, 'app'), '--out', out);

    expect(err).toContain('warning');
    expect(process.exitCode).toBeFalsy();
    expect(existsSync(join(out, 'fixture-app.mjs'))).toBe(true);
  }, 60_000);

  it("should warn about a routed module's alias and leave it out of the built app's help", async () => {
    // SIG-316. The module is read after argv matched `list`, so `ls` never
    // routed, and a built app is no different: the warning is the build saying
    // so, and the built help must not print what the warning says is ignored
    const { err } = await sigil(
      'build',
      join(fixtures, 'discover', 'module-routing'),
      '--out',
      out
    );

    expect(err).toContain('src/commands/list.ts:1:18: warning: "name" declares "ls"');
    expect(process.exitCode).toBeFalsy();

    const exe = join(out, 'module-routing.mjs');
    const help = spawnSync(process.execPath, [exe, 'help', 'list'], { encoding: 'utf-8' });
    expect(help.stdout).toContain('List things');
    expect(help.stdout).not.toContain('Alias');

    const routed = spawnSync(process.execPath, [exe, 'ls'], { encoding: 'utf-8' });
    expect(routed.status).toBe(2);
    expect(routed.stderr).toContain('Unexpected argument "ls"');
  }, 60_000);

  it("should route a commands.json's alias and default after a build, as from source", async () => {
    // SIG-324. The build reads the file through the runtime's own reader and
    // bakes what it says, so a built app answers to the same spellings
    const { err } = await sigil(
      'build',
      join(fixtures, 'discover', 'routes-manifest'),
      '--out',
      out
    );

    expect(err).toContain('"gone" names no command');
    expect(process.exitCode).toBeFalsy();

    const exe = join(out, 'routes-manifest.mjs');
    const run = (...argv: string[]) =>
      spawnSync(process.execPath, [exe, ...argv], { encoding: 'utf-8' });

    expect(run('ls').stdout).toBe('listed\n');
    expect(run().stdout).toBe('opened\n');
    expect(run('database', 'm').stdout).toBe('migrated\n');

    const help = run('--help').stdout;
    expect(help).toMatch(/list\s+List the things/);
    expect(help).toMatch(/db\s+Database things/);
    expect(help).not.toContain('open');

    const stale = run('g');
    expect(stale.status).toBe(2);
    expect(stale.stderr).toContain('Unexpected argument "g"');
  }, 60_000);

  it('a package the schema points at answered to its own name from source and to the schema key once built', async () => {
    // SIG-332. `commands: { foo: './pkg' }` over a package whose module says
    // `name: 'lazy, lz', alias: 'pk'`: the runtime imports it when the schema is
    // built and registers it under its own names, so from source `lazy`, `lz`
    // and `pk` ran and `foo` was `Unexpected argument`, while the build baked
    // the key and the built app answered the other way round. `bar` is a
    // package whose module names nothing, which the manifest's name names.
    const app = join(fixtures, 'keyed-package');
    const { err } = await sigil('build', app, '--out', out);

    // nothing about a package's own names, which are what route it
    expect(err).not.toContain('"name"');
    expect(process.exitCode).toBeFalsy();

    const exe = join(out, 'keyed-package.mjs');
    const built = (...argv: string[]) =>
      spawnSync(process.execPath, [exe, ...argv], { cwd: tmpdir(), encoding: 'utf-8' });
    const source = (...argv: string[]) =>
      spawnSync(process.execPath, [join(app, 'dev.ts'), ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });

    // what each spelling does, from source, is what it does built
    for (const spelling of ['lazy', 'lz', 'pk', 'foo', 'bare-pkg', 'bar']) {
      const [from, after] = [source(spelling), built(spelling)];
      expect({ spelling, status: after.status, stdout: after.stdout }).toStrictEqual({
        spelling,
        status: from.status,
        stdout: from.stdout,
      });
      expect(after.stderr, spelling).toBe(from.stderr);
    }

    // and that answer is the package's names, not the keys
    expect(built('lz').stdout).toBe('lazy\n');
    expect(built('pk').stdout).toBe('lazy\n');
    expect(built('bare-pkg').stdout).toBe('bare\n');
    expect(built('foo').stderr).toContain('Unexpected argument "foo"');
    expect(built('bar').status).toBe(2);

    // help lists the package's name string, described before anything loads
    const help = built('--help').stdout;
    expect(help).toMatch(/^\s+lazy, lz\s+A package that names itself$/m);
    expect(help).toMatch(/^\s+bare-pkg\s+A package named by its manifest$/m);
  }, 60_000);

  it('a translated desc was baked as English for a { load } or { path } command, beside a translated string path', async () => {
    // SIG-352. One module whose `desc` is a `__` tag, reached as `{ load }`,
    // `{ path }` and a string path. The two object forms baked the English and
    // the string path the thunk, so the built `--help` listed `loaded  Build
    // the app` beside `pathed  Die App bauen`
    const app = join(fixtures, 'discover', 'translated-placeholders');
    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(err).not.toContain('error');
    expect(process.exitCode).toBeFalsy();

    const env = { ...process.env, LANG: undefined, LC_ALL: undefined, SIGIL_LOCALE: 'de' };
    const built = (...argv: string[]) =>
      spawnSync(process.execPath, [join(out, 'translated-placeholders.mjs'), ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
        env,
      });
    const source = (...argv: string[]) =>
      spawnSync(process.execPath, [join(app, 'dev.ts'), ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
        env,
      });

    const help = built('--help').stdout;
    for (const name of ['loaded', 'object', 'pathed']) {
      // what the built app lists before loading anything is what the app run
      // from source says once the module has loaded
      const loaded = source('help', name);
      expect(loaded.stdout, name).toContain('Die App bauen');
      expect(help).toMatch(new RegExp(`^\\s+${name}\\s+Die App bauen$`, 'm'));
    }
    expect(help).not.toContain('Build the app');

    // a placeholder's own literal is what both list before the module loads,
    // untranslated, because it is prose rather than a key
    expect(source('--help').stdout).toMatch(/^\s+literal\s+Its own words$/m);
    expect(help).toMatch(/^\s+literal\s+Its own words$/m);
  }, 60_000);

  it("a placeholder's own desc or hidden lost to the module's when it was not a plain literal", async () => {
    // SIG-352. What a placeholder declares is what an unloaded command shows
    // from source, readable or not; the build baked the module's `desc` over a
    // tagged, thunked or computed one, and the module's `hidden` over a
    // computed one
    const app = join(fixtures, 'discover', 'placeholder-decides');
    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(err).toContain('the "computed" command\'s "desc" is computed');
    expect(err).toContain('the "shown" command\'s "hidden" is computed');
    expect(process.exitCode).toBeFalsy();

    const env = { ...process.env, LANG: undefined, LC_ALL: undefined, SIGIL_LOCALE: 'de' };
    const run = (file: string) =>
      spawnSync(process.execPath, [file, '--help'], { cwd: tmpdir(), encoding: 'utf-8', env })
        .stdout;
    const built = run(join(out, 'placeholder-decides.mjs'));
    const source = run(join(app, 'dev.ts'));

    // the same rows, from the same declarations, before anything loads
    for (const row of [
      /^\s+tagged\s+Placeholder words$/m,
      /^\s+thunk\s+Platzhalterworte$/m,
      /^\s+shown$/m,
    ]) {
      expect(source).toMatch(row);
      expect(built).toMatch(row);
    }
    expect(built).not.toContain('Die App bauen');

    // the one the build cannot read is listed by name alone, as it warned
    expect(source).toMatch(/^\s+computed\s+computed words$/m);
    expect(built).toMatch(/^\s+computed$/m);
  }, 60_000);

  it('a desc or hidden written before a spread was baked, though the spread replaces it at run time', async () => {
    // SIG-352. `{ desc: 'early', hidden: false, ...base }` runs as `base` says,
    // and the build lifted `early` with no warning -- so the built `--help`
    // listed `early  early` for a command whose description is `from base`
    const app = join(fixtures, 'discover', 'spread-order');
    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(err).toContain('"desc" is written before a spread or a computed key');
    expect(err).toContain('"hidden" is written before a spread or a computed key');
    expect(process.exitCode).toBeFalsy();

    const built = (...argv: string[]) =>
      spawnSync(process.execPath, [join(out, 'spread-order.mjs'), ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });
    const source = (...argv: string[]) =>
      spawnSync(process.execPath, [join(app, 'dev.ts'), ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });

    // nothing is baked for `early`, so it is listed exactly as it is from
    // source before its module loads: by name alone
    const help = built('--help').stdout;
    expect(help).toMatch(/^\s+early$/m);
    expect(help).not.toMatch(/^\s+early\s+early$/m);
    expect(source('--help').stdout).toMatch(/^\s+early$/m);
    // ...while a key after the spread is still read
    expect(help).toMatch(/^\s+late\s+late$/m);

    // and once it loads, both say what the module runs with
    for (const name of ['early', 'late']) {
      expect(built('help', name).stdout, name).toBe(source('help', name).stdout);
    }
    expect(built('help', 'early').stdout).toContain('from base');
  }, 60_000);

  it("a placeholder's alias and default were read from their first spelling, so the build refused an app that starts and baked what a spread replaces", async () => {
    // SIG-430. `{ default: 'yes', default: true }` and `{ alias: 42, alias:
    // 'rm' }` start from source and failed the build; `{ alias: 'del', ...base }`
    // and `{ default: true, ...off }` baked `del` and `true`, so the built app
    // answered to a spelling and ran a default the app does not
    const app = join(fixtures, 'discover', 'placeholder-spellings');
    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    // `base` and `off` are `const`s that are only ever spread, so the build reads
    // what they hold and has nothing to warn about (SIG-440); the warning for a
    // spread it cannot read is asserted over `discover.test.ts`'s sources
    expect(err).not.toContain('error:');
    expect(err).not.toContain('"purge" command');
    expect(err).not.toContain('"stage" command');
    expect(process.exitCode).toBeFalsy();

    const spawn = (file: string, argv: string[]) => {
      const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });
      return { status, stderr, stdout };
    };
    const built = (...argv: string[]) => spawn(join(out, 'placeholder-spellings.mjs'), argv);
    const source = (...argv: string[]) => spawn(join(app, 'dev.ts'), argv);

    // the last spelling routes, and `del` is replaced by the spread both ways
    for (const argv of [[], ['rm'], ['del'], ['stage']]) {
      expect(built(...argv), argv.join(' ')).toStrictEqual(source(...argv));
    }
    expect(source().stdout).toBe('ship ran\n');
    expect(source('rm').stdout).toBe('remove ran\n');
    expect(source('del').stderr).toContain('Unexpected argument "del"');

    // what the spread carries is read, so the built app answers to it as well
    expect(source('erase').stdout).toBe('purge ran\n');
    expect(built('erase')).toStrictEqual(source('erase'));
  }, 60_000);

  it('a command behind a feature is baked with its gate, so a built app hides it as the source app does (SIG-1366)', async () => {
    // the runtime reads a gate where a command is registered, before its module is
    // loaded -- so a built app whose tree dropped the placeholder's or the
    // `commands.json` entry's `feature` listed the command, and ran it, with the
    // feature off. The list variable is the schema's name, upper-cased
    const spawn = (file: string, argv: string[], variable: string, features: string) => {
      const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
        env: { ...process.env, [variable]: features },
      });
      return { status, stderr, stdout };
    };

    for (const { argvs, name, variable } of [
      {
        argvs: [
          ['--help'],
          ['ship'],
          ['plain'],
          ['late'],
          ['mixed'],
          ['db'],
          ['db', '--help'],
          ['help', 'db'],
        ],
        name: 'placeholder-feature',
        variable: 'FEATAPP_FEATURES',
      },
      {
        argvs: [['--help'], ['secret'], ['open'], ['mixed']],
        name: 'routes-feature',
        variable: 'FEATROUTES_FEATURES',
      },
    ]) {
      const app = join(fixtures, 'discover', name);
      const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

      expect(err, name).not.toContain('error:');
      expect(process.exitCode).toBeFalsy();
      // a gate written only inside a module applies once it loads, and the build says so
      expect(err.includes('"feature" gates this command only once its module is loaded')).toBe(
        name === 'placeholder-feature'
      );
      // and so does a module naming a different feature from the one its route names,
      // which help lists by the route's alone: the placeholder's for one fixture, the
      // commands.json entry's for the other, so both are read for the name and not
      // only for whether there is one
      expect(err).toContain(
        `"feature" "gamma" differs from the "beta" that "mixed" is routed with: help and completion list the command whenever "beta" is on, and once this module loads it is refused unless this one is on too; gate the command by one feature, ${
          name === 'placeholder-feature'
            ? 'on the schema key that routes it'
            : 'in its commands.json entry'
        }, and drop this one`
      );

      for (const features of ['', 'beta', '-beta', 'beta,gamma']) {
        for (const argv of argvs) {
          expect(
            spawn(join(out, `${name}.mjs`), argv, variable, features),
            `${name} ${argv.join(' ')} with "${features}"`
          ).toStrictEqual(spawn(join(app, 'dev.ts'), argv, variable, features));
        }
      }
    }

    // and the source app is what says what that is
    const source =
      (name: string, variable: string) =>
      (argv: string[], features = '') =>
        spawn(join(fixtures, 'discover', name, 'dev.ts'), argv, variable, features);
    const placeholder = source('placeholder-feature', 'FEATAPP_FEATURES');
    expect(placeholder(['ship']).stderr).toContain('Unexpected argument "ship"');
    expect(placeholder(['ship'], 'beta').stdout).toBe('ship ran\n');
    expect(placeholder(['late']).stderr).toContain('Unexpected argument "late"');
    expect(placeholder(['late'], 'beta').stdout).toBe('late ran\n');
    expect(placeholder(['--help']).stdout).not.toMatch(/ship|beta/);
    expect(placeholder(['plain']).stdout).toBe('plain ran\n');
    // a `default` its module gates is given up, and the parent runs
    expect(placeholder(['db']).stdout).toBe('db ran\n');
    expect(placeholder(['db'], 'beta').stdout).toBe('late ran\n');
    // listed by the placeholder's feature, refused by the module's
    expect(placeholder(['--help'], 'beta').stdout).toContain('mixed');
    expect(placeholder(['mixed'], 'beta').stderr).toContain('Unexpected argument "mixed"');
    expect(placeholder(['mixed'], 'beta,gamma').stdout).toBe('mixed ran\n');
    const routed = source('routes-feature', 'FEATROUTES_FEATURES');
    expect(routed(['secret']).stderr).toContain('Unexpected argument "secret"');
    expect(routed(['secret'], 'beta').stdout).toBe('secret ran\n');
    expect(routed(['--help']).stdout).not.toMatch(/secret|beta/);
    expect(routed(['--help']).stdout).toContain('open');
  }, 60_000);

  it("a placeholder's passthrough was dropped, so the built app parsed the rest of argv as its own (SIG-1003)", async () => {
    // the parser asks the loaded command, and a module that says nothing gets the
    // placeholder's -- which a built app has no other source for. From source
    // `tool --verbose` hands `--verbose` to the command; built, it was the host's
    // own option and the command was handed nothing
    const app = join(fixtures, 'discover', 'placeholder-passthrough');
    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(err).not.toContain('does not carry');
    expect(process.exitCode).toBeFalsy();

    const spawn = (file: string, argv: string[]) => {
      const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });
      return { status, stderr, stdout };
    };
    const built = (...argv: string[]) => spawn(join(out, 'placeholder-passthrough.mjs'), argv);
    const source = (...argv: string[]) => spawn(join(app, 'dev.ts'), argv);

    for (const argv of [
      ['tool', '--verbose', '--help', 'x'],
      ['--verbose', 'tool', '-h'],
      ['own', '--verbose', 'x'],
      ['plain', '--verbose'],
    ]) {
      expect(built(...argv), argv.join(' ')).toStrictEqual(source(...argv));
    }

    expect(source('tool', '--verbose', '--help', 'x').stdout).toBe(
      'tool got ["--verbose","--help","x"]\n'
    );
    expect(source('own', '--verbose').stdout).toBe('own got ["--verbose"]\n');
    expect(source('plain', '--verbose').stdout).toBe('plain got true\n');
  }, 60_000);

  describe('a key written twice was read by the wrong spelling, so the built app differed from the source (SIG-1473)', () => {
    const app = join(fixtures, 'discover', 'written-twice');

    /** Builds the app with \`newDeploy\` settled on, and runs it beside the source app. */
    async function both() {
      const built = await sigil(
        'build',
        app,
        '--out',
        out,
        '--no-sourcemap',
        '--features',
        'newDeploy'
      );

      expect(built.err).not.toContain('error:');
      expect(process.exitCode).toBeFalsy();

      const spawn = (file: string, argv: string[], features: string) => {
        const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
          cwd: tmpdir(),
          encoding: 'utf-8',
          env: { ...process.env, TWICE_FEATURES: features },
        });
        return { status, stderr, stdout };
      };

      return {
        built: (...argv: string[]) => spawn(join(out, 'written-twice.mjs'), argv, ''),
        source: (...argv: string[]) => spawn(join(app, 'dev.ts'), argv, 'newDeploy'),
      };
    }

    it("a command package's name", async () => {
      const { built, source } = await both();

      for (const argv of [['alpha'], ['beta'], ['--help']]) {
        expect(built(...argv), argv.join(' ')).toStrictEqual(source(...argv));
      }

      expect(source('beta').stdout).toBe('the package ran\n');
      expect(source('alpha').stderr).toContain('Unexpected argument "alpha"');
    }, 60_000);

    it('a command key in the schema', async () => {
      const { built, source } = await both();

      for (const argv of [['build'], ['compile'], ['other'], ['--help']]) {
        expect(built(...argv), argv.join(' ')).toStrictEqual(source(...argv));
      }

      expect(source('compile').stdout).toBe('compile ran\n');
      expect(source('build').stderr).toContain('Unexpected argument "build"');
    }, 60_000);

    it('a feature settled on, which uncovered the earlier one', async () => {
      const { built, source } = await both();

      for (const argv of [['ship', '--turbo', '--spread'], ['ship']]) {
        expect(built(...argv), argv.join(' ')).toStrictEqual(source(...argv));
      }

      expect(source('ship', '--turbo', '--spread').stdout).toBe('{"turbo":true,"spread":true}\n');
    }, 60_000);
  });

  describe('a computed key or a spread repeated the name of a command, so the built app ran another one (SIG-1491)', () => {
    const app = join(fixtures, 'discover', 'computed-key');

    it.each([
      ['left to the runtime', []],
      ['settled off', ['--features', '-beta']],
    ])(
      'the built app runs what the source runs, with the feature %s',
      async (_, flags) => {
        const built = await sigil('build', app, '--out', out, '--no-sourcemap', ...flags);

        expect(built.err).not.toContain('error:');
        expect(built.err).not.toContain('computed key');
        expect(process.exitCode).toBeFalsy();

        const spawn = (file: string, argv: string[]) => {
          const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
            cwd: tmpdir(),
            encoding: 'utf-8',
            env: { ...process.env, COMPUTED_FEATURES: '' },
          });
          return { status, stderr, stdout };
        };
        const run = (...argv: string[]) => spawn(join(out, 'computed-key.mjs'), argv);
        const source = (...argv: string[]) => spawn(join(app, 'dev.ts'), argv);

        for (const argv of [['build'], ['ship'], ['gated'], ['deploy'], ['literal'], ['--help']]) {
          expect(run(...argv), argv.join(' ')).toStrictEqual(source(...argv));
        }

        expect(source('build').stdout).toBe('two ran\n');
        expect(source('deploy').stdout).toBe('spread ran\n');
        expect(source('gated').stderr).toContain('Unexpected argument "gated"');
      },
      60_000
    );
  });

  it("a key written as a number and as its string were two keys to the build, so '1' then 1 built the first command (SIG-1510)", async () => {
    const app = join(fixtures, 'discover', 'numeric-key');
    const built = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(built.err).not.toContain('error:');
    expect(built.err).not.toContain('computed key');
    expect(process.exitCode).toBeFalsy();

    const spawn = (file: string, argv: string[]) => {
      const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });
      return { status, stderr, stdout };
    };
    const run = (...argv: string[]) => spawn(join(out, 'numeric-key.mjs'), argv);
    const source = (...argv: string[]) => spawn(join(app, 'dev.ts'), argv);

    for (const argv of [
      ['1'],
      ['16'],
      ['1000'],
      ['2'],
      ['3'],
      ['4'],
      ['7'],
      ['nest', '5'],
      ['nest', '6'],
    ]) {
      const expected = source(...argv);
      expect(expected.stdout, argv.join(' ')).toBe('two ran\n');
      expect(run(...argv), argv.join(' ')).toStrictEqual(expected);
    }

    // the order help lists them in, numbers and names alike
    const listed = (text: string) => text.match(/^ {2}[^ -]\S*/gm);
    expect(listed(run('--help').stdout)).toStrictEqual(listed(source('--help').stdout));
  }, 60_000);

  it.each([
    [
      'alias-order',
      [
        [['go'], 'apple'],
        [['up'], 'eight'],
        [['pair', 'over'], 'eight'],
        [['nest', 'go'], 'apple'],
        [['nest', 'up'], 'eight'],
      ],
      [[], ['nest']],
    ],
    // `tool` has an `index`, and loading it lists its routes again as an object's keys, so
    // `7` is registered first there from source as well
    [
      'alias-order-routed',
      [
        [['go'], '7'],
        [['nest', 'go'], '7'],
        [['tool', 'go'], '+a'],
      ],
      [[], ['nest'], ['tool']],
    ],
  ] as const)(
    'the built app of %s registered commands in another order than source, so a shared alias ran the other one (SIG-1517)',
    async (fixture, aliases, levels) => {
      const app = join(fixtures, 'discover', fixture);
      const built = await sigil('build', app, '--out', out, '--no-sourcemap');

      expect(built.err).not.toContain('error:');
      expect(process.exitCode).toBeFalsy();

      const spawn = (file: string, argv: string[]) => {
        const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
          cwd: tmpdir(),
          encoding: 'utf-8',
        });
        return { status, stderr, stdout };
      };
      const run = (...argv: string[]) => spawn(join(out, `${fixture}.mjs`), argv);
      const source = (...argv: string[]) => spawn(join(app, 'dev.ts'), argv);
      const listed = (text: string) => text.match(/^ {2}[^ -]\S*/gm);

      for (const [argv, winner] of aliases) {
        const expected = source(...argv);
        expect(expected.stdout, argv.join(' ')).toBe(`${winner} ran\n`);
        expect(run(...argv), argv.join(' ')).toStrictEqual(expected);
      }
      for (const level of levels) {
        const help = [...level, '--help'];
        expect(listed(run(...help).stdout)).toStrictEqual(listed(source(...help).stdout));
      }
    },
    60_000
  );

  it("a placeholder's name, path and load were read from their first spelling, so the built app routed by a name and ran a module the app does not", async () => {
    // SIG-433, SIG-434. The runtime registers the last spelling of a key, and
    // the build read the first: `{ name: 'first', name: 'second' }` answered to
    // `first` built and to `second` from source, and a doubled `path` or `load`
    // bundled the module the app never runs
    const app = join(fixtures, 'discover', 'placeholder-names');
    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(err).not.toContain('error:');
    expect(process.exitCode).toBeFalsy();

    const spawn = (file: string, argv: string[]) => {
      const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });
      return { status, stderr, stdout };
    };
    const built = (...argv: string[]) => spawn(join(out, 'placeholder-names.mjs'), argv);
    const source = (...argv: string[]) => spawn(join(app, 'dev.ts'), argv);

    const argvs = [
      ['first'],
      ['second'],
      ['final'],
      ['later'],
      ['pathed'],
      ['loaded'],
      // what a literal holds is read, and not evaluated (SIG-433, SIG-434)
      ['quote'],
      ['quoted'],
      ['quotedpath'],
      ['inlined'],
      ['deep'],
      ['logical'],
      ['conditional'],
      ['symbol'],
      ['asynced'],
    ];
    for (const argv of argvs) {
      expect(built(...argv), argv.join(' ')).toStrictEqual(source(...argv));
    }

    // the last spelling routes and the first does not, from source and built
    expect(source('second').stdout).toBe('first ran\n');
    expect(source('first').stderr).toContain('Unexpected argument "first"');
    expect(source('final').stdout).toBe('second ran\n');
    // and the module that runs is the last one named
    expect(source('pathed').stdout).toBe('b ran\n');
    expect(source('loaded').stdout).toBe('b ran\n');
    // ...and each of those runs, from source and built
    for (const argv of ['quote', 'quotedpath', 'inlined', 'deep', 'logical', 'conditional']) {
      expect(source(argv).stdout, argv).toMatch(/^[ab] ran\n$/);
    }
    expect(source('symbol').stdout).toBe('a ran\n');
    expect(source('asynced').stdout).toBe('b ran\n');
  }, 60_000);

  it('a placeholder that spreads a const only ever spread was refused, though the build could read what the const holds', async () => {
    // SIG-440. `{ ...named, path: ... }` is the natural way to share keys between
    // placeholders, and the build refused it for `name`, `path` and `load` and
    // warned about the other four, because `named` is a name. A const nothing
    // else touches is read like the literal it is, and the built app has to agree
    // with the app: the same names route, the same modules run, the same default
    // is dispatched and the same words are listed
    const app = join(fixtures, 'discover', 'placeholder-sealed');
    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(err).not.toContain('error:');
    expect(err).not.toContain('cannot tell');
    expect(process.exitCode).toBeFalsy();

    const spawn = (file: string, argv: string[]) => {
      const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });
      return { status, stderr, stdout };
    };
    const built = (...argv: string[]) => spawn(join(out, 'placeholder-sealed.mjs'), argv);
    const source = (...argv: string[]) => spawn(join(app, 'dev.ts'), argv);

    for (const argv of [
      ['renamed'],
      ['viapath'],
      ['viaload'],
      ['aliased'],
      ['sh'],
      // a const carrying `options` and `args`, which the build never reads (SIG-725)
      ['withopts'],
      // a const the build cannot seal that holds no name, path or load (SIG-731)
      ['mixed'],
      [],
      ['--help'],
    ]) {
      expect(built(...argv), argv.join(' ')).toStrictEqual(source(...argv));
    }

    // and what they are is what the app answers to, not an empty match
    expect(source('renamed').stdout).toBe('a ran\n');
    expect(source('viaload').stdout).toBe('b ran\n');
    expect(source('sh').stdout).toBe('a ran\n');
    expect(source('withopts').stdout).toBe('a ran\n');
    expect(source('mixed').stdout).toBe('b ran\n');
    expect(source().stdout).toBe('a ran\n');
    expect(source('--help').stdout).toMatch(/^\s+aliased\b.*Shared words$/m);
    expect(source('--help').stdout).not.toMatch(/^\s+named$/m);
  }, 60_000);

  it('should refuse a placeholder whose name, path or load a spread or a computed key may carry or replace', async () => {
    // SIG-433, SIG-434. Each of these runs from source. A built app that guessed
    // answered to `early` where the app answers to `later`, or matched a command
    // whose module it never bundled and printed help with exit 0 -- under a
    // build that reported success. One error for each placeholder, however many
    // of its keys the spread blocks
    const app = join(fixtures, 'discover', 'placeholder-refused');
    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    const errors = err.split('\n').filter((line) => line.includes(': error: '));
    expect(errors).toHaveLength(7);
    const only = (command: string) => {
      const found = errors.filter((line) => line.includes(`error: the "${command}" command `));
      expect(found, command).toHaveLength(1);
      return found[0]!;
    };

    expect(only('spreadname')).toContain(
      'writes "name" before a spread or a computed key, which may replace it when the app runs'
    );
    expect(only('carriedname')).toContain('spreads another object, which may carry its "name";');
    for (const command of ['carried', 'loadcarried']) {
      expect(only(command)).toContain(
        'spreads another object, which may carry its "name", "path" or "load"'
      );
    }
    expect(only('replaced')).toContain('writes "path" before a spread or a computed key');
    expect(only('replaced')).toContain('which may carry its "name" or "load"');
    expect(only('loadreplaced')).toContain('writes "load" before a spread or a computed key');
    expect(only('computed')).toContain(
      'has a computed key, which may be its "name", "path" or "load"'
    );
    // what to write instead, which is the same for each
    for (const line of errors) {
      expect(line).toContain('literally, after the last spread or computed key');
    }
    // ...and never asks for a `path` and a `load` together, which is itself
    // refused (`Cannot combine`): one of them, and the name as well where it is
    // blocked
    expect(only('carried')).toContain(
      'spell "name" and one of "path" or "load" literally, after the last spread or computed key'
    );
    expect(only('carriedname')).toContain(
      'spell "name" literally, after the last spread or computed key'
    );
    for (const line of errors) {
      expect(line).not.toContain('"path" and "load"');
    }
    // the file and line, which is where to write it
    expect(errors[0]).toMatch(/src[\\/]index\.js:\d+:\d+: error: /);
    // and the advice that cannot be followed is not given: the name is already
    // left out
    expect(err).not.toContain('leave it out');
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'placeholder-refused.mjs'))).toBe(false);

    // each one runs from source, which is what the refusal is for
    const source = (...argv: string[]) =>
      spawnSync(process.execPath, [join(app, 'dev.ts'), ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });
    expect(source('later').stdout).toBe('two ran\n');
    expect(source('carried').stdout).toBe('three ran\n');
    expect(source('loadcarried').stdout).toBe('four ran\n');
    expect(source('computed').stdout).toBe('seven ran\n');
  }, 60_000);

  it.each([
    // [app, what it runs from source, what the build says]
    // SIG-433: a name from a spread, a computed key, an accessor or an expression
    ['name-spread', 'later', 'spreads another object, which may carry its "name"'],
    ['name-before', 'later', 'writes "name" before a spread or a computed key'],
    ['name-computed-key', 'later', 'has a computed key, which may be its "name"'],
    ['name-getter', 'later', '"name" is an accessor rather than a string literal'],
    ['name-template', 'pre-x', '"name" is computed rather than a string literal'],
    ['name-call', 'later', '"name" is computed rather than a string literal'],
    // SIG-434: a module from a spread, or one the build cannot read
    ['path-spread', 'x', 'spreads another object, which may carry its "path" or "load"'],
    ['path-before', 'x', 'writes "path" before a spread or a computed key'],
    ['load-spread', 'x', 'spreads another object, which may carry its "path" or "load"'],
    ['path-join', 'x', '"path" is not a string literal'],
    ['path-shorthand', 'x', '"path" is not a string literal'],
    ['path-getter', 'x', '"path" is an accessor or a method rather than a value'],
    ['load-block', 'x', '"load" is not an arrow function returning a literal import()'],
    ['load-method', 'x', '"load" is an accessor or a method rather than a value'],
    // SIG-440: a const the build would read, written to where it cannot see
    ['name-mutated', 'later', 'spreads another object, which may carry its "name"'],
    ['path-passed', 'x', 'spreads another object, which may carry its "path" or "load"'],
    // (a const written to is refused for the key it may carry and not for one it
    // visibly lacks: `load` here, and `path` below, where `name` is the key's own)
    ['load-captured', 'x', 'spreads another object, which may carry its "load";'],
    // SIG-725: the array the const holds is written through a copy, by a name that
    // is not the const's, and the app answers to `x` for it
    ['alias-pushed', 'x', 'spreads another object, which may carry its "path";'],
    ['both', undefined, 'Cannot combine "load" with "path" in the "x" command'],
  ])(
    'should refuse %s, which has that one thing wrong with it, and no other',
    async (name, runs, message) => {
      // SIG-433, SIG-434. Each is an app with exactly one placeholder and exactly
      // one problem, so that the exit code alone says which refusal it was: a
      // refusal that was only a warning would leave the build at exit 0, and none
      // of these has a second error to fail it. The source answers where the app
      // starts, which is why a build that said nothing was wrong
      const app = join(fixtures, 'discover', 'placeholder-single');
      const { err } = await sigil('build', app, '--entry', `src/${name}.js`, '--out', out);

      const errors = err.split('\n').filter((line) => line.includes(': error: '));
      expect(errors, err).toHaveLength(1);
      expect(errors[0]).toMatch(new RegExp(`src[\\\\/]${name}\\.js:\\d+:\\d+: error: `));
      expect(errors[0]).toContain(message);
      expect(process.exitCode).toBe(1);
      expect(existsSync(join(out, 'placeholder-single.mjs'))).toBe(false);

      const source = spawnSync(process.execPath, [join(app, 'dev.ts'), runs ?? 'x'], {
        cwd: tmpdir(),
        encoding: 'utf-8',
        env: { ...process.env, SCHEMA: join(app, 'src', `${name}.js`) },
      });
      if (runs === undefined) {
        // the runtime refuses it too, in the same words
        expect(source.stderr).toContain(message);
      } else {
        expect(source.stderr, `${name} from source`).toBe('');
        expect(source.stdout).toMatch(/^[ab] ran\n$/);
      }
    },
    60_000
  );

  it('should say what a spread may carry into a routed module and into a nested commands, and build', async () => {
    // SIG-726. A module is read after argv has matched the name it is routed by, so
    // a name, an alias or a default it takes from a spread routes nothing from
    // source and nothing from a build; and a placeholder's subcommands are what the
    // built tree holds. Neither is a build that is wrong, so both are said and
    // neither fails it: the app and the built app agree
    const app = join(fixtures, 'discover', 'placeholder-routed');
    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(process.exitCode).toBeFalsy();
    expect(err).not.toContain(': error: ');
    // at the spread of the const, in the module, and not at its declaration above
    expect(err).toMatch(
      /a\.js:6:3: warning: "alias" declares "ay", which does not route: this module is loaded only after argv has matched "a"/
    );
    expect(err).toContain(
      'the "b" command spreads another object, which may carry a "commands" this cannot see; the built app will not have its subcommands'
    );

    const spawn = (file: string, argv: string[]) => {
      const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
        cwd: tmpdir(),
        encoding: 'utf-8',
      });
      return { status, stderr, stdout };
    };
    for (const argv of [['a'], ['b'], ['ay']]) {
      const built = spawn(join(out, 'placeholder-routed.mjs'), argv);
      const source = spawn(join(app, 'dev.ts'), argv);
      expect(built.status, argv.join(' ')).toBe(source.status);
      expect(built.stdout, argv.join(' ')).toBe(source.stdout);
    }

    // and the alias the warning is about really routes nothing
    expect(spawn(join(app, 'dev.ts'), ['ay']).status).not.toBe(0);
    expect(spawn(join(app, 'dev.ts'), ['a']).stdout).toBe('a ran\n');
  }, 60_000);

  it.each([
    // a base the build cannot read, spread before the schema's own `commands`
    'override',
    // a base the build reads, which carries the `baseDir` of a schema's relative `commands`
    'path',
  ])(
    'should read the schema that spreads a shared base, not the base as a second one: %s',
    async (name) => {
      // SIG-728. A `const` holding `commands` that is spread into the schema was
      // counted as a schema of its own, so the build warned `found 2 schemas` and read
      // no commands at all -- a built app with none of the commands the app has
      const app = join(fixtures, 'discover', 'shared-base');
      const { err } = await sigil(
        'build',
        app,
        '--entry',
        `src/${name}.js`,
        '--out',
        out,
        '--no-sourcemap'
      );

      expect(err).not.toContain('schemas in this module');
      expect(err).not.toContain('baseDir');
      expect(err).not.toContain(': error: ');
      expect(process.exitCode).toBeFalsy();

      const run = (file: string, argv: string[]) => {
        const { status, stderr, stdout } = spawnSync(process.execPath, [file, ...argv], {
          cwd: tmpdir(),
          encoding: 'utf-8',
          env: { ...process.env, SCHEMA: join(app, 'src', `${name}.js`) },
        });
        return { status, stderr, stdout };
      };
      const built = (...argv: string[]) => run(join(out, 'shared-base.mjs'), argv);
      const source = (...argv: string[]) => run(join(app, 'dev.ts'), argv);

      for (const argv of [['a'], ['b'], ['--help']]) {
        expect(built(...argv), argv.join(' ')).toStrictEqual(source(...argv));
      }

      // and the commands are the app's, not an empty tree that happens to match
      expect(source('a').stdout).toBe('a ran\n');
      expect(source('b').stdout).toBe('b ran\n');
      expect(source('--help').stdout).toMatch(/^\s+b\b/m);
    },
    60_000
  );

  describe('what may set or replace a key of the schema (SIG-729, SIG-730)', () => {
    const app = join(fixtures, 'discover', 'shared-base');
    const build = async (name: string) => {
      const { err } = await sigil(
        'build',
        app,
        '--entry',
        `src/${name}.js`,
        '--out',
        out,
        '--no-sourcemap'
      );
      const run = (file: string, argv: string[]) => {
        const { status, stdout } = spawnSync(process.execPath, [file, ...argv], {
          cwd: tmpdir(),
          encoding: 'utf-8',
          env: { ...process.env, SCHEMA: join(app, 'src', `${name}.js`) },
        });
        return { status, stdout };
      };
      return {
        built: (...argv: string[]) => run(join(out, 'shared-base.mjs'), argv),
        err,
        source: (...argv: string[]) => run(join(app, 'dev.ts'), argv),
      };
    };

    it('should say a spread it cannot read may carry the baseDir, and not that the schema sets none', async () => {
      // the runtime reads `baseDir` through the spread, so the relative `commands`
      // are found from source and the app answers the same built
      const { built, err, source } = await build('unsealed-basedir');

      expect(err).toContain('a spread in the schema may carry a "baseDir" this cannot see');
      expect(err).not.toContain('sets no "baseDir"');
      expect(process.exitCode).toBeFalsy();
      expect(source('a').stdout).toBe('a ran\n');
      expect(built('a')).toStrictEqual(source('a'));
    }, 60_000);

    it('should warn that a baseDir of null sets none, as the runtime reads it', async () => {
      // SIG-733. From source the relative `commands` resolve against the working
      // directory, which is not the app's, so the app fails to find them; the build
      // resolves them against the schema and the built app works. That is the
      // divergence the warning is for, and `null` is as much none as `undefined`
      const { built, err, source } = await build('null-basedir');

      expect(err).toContain('"commands" is a relative path and the schema sets no "baseDir"');
      expect(process.exitCode).toBeFalsy();
      expect(source('a').status).not.toBe(0);
      expect(source('a').stdout).not.toBe('a ran\n');
      expect(built('a').stdout).toBe('a ran\n');
    }, 60_000);

    it('should warn that a getter after a plain commands replaces it, which the built app does not run', async () => {
      // the app runs the getter's `a` and `b`; the build can only read `old`, and the
      // warning is what says the two differ
      const { built, err, source } = await build('getter');

      expect(err).toContain(
        '"commands" is written before an accessor or a method of the same name, which replaces it when the app runs'
      );
      expect(process.exitCode).toBeFalsy();
      expect(source('a').stdout).toBe('a ran\n');
      expect(built('a').stdout).not.toBe('a ran\n');
    }, 60_000);

    it('should fail on a placeholder whose only commands is a getter', async () => {
      // SIG-732, SIG-1536. From source `x sub` is a command, because the runtime
      // calls the getter; the build cannot run one, so the built app would have no
      // `sub`
      const { err, source } = await build('placeholder-getter');

      expect(err).toContain(
        'the "x" command\'s "commands" is not a list or an object literal, so the build cannot read it and a built app would not have its subcommands; write it as one, or make the command a directory'
      );
      expect(process.exitCode).toBe(1);
      expect(source('x', 'sub').stdout).toBe('b ran\n');
    }, 60_000);

    it('should say a schema whose only commands is a getter cannot be built, and not that it has none (SIG-734)', async () => {
      // `a` is a command from source and the built app would have none: an error that
      // says so, where `no "commands" found` said the module had none
      const { err, source } = await build('getter-commands');

      expect(err).toContain(
        '"commands" is an accessor or a method rather than an object literal, so it cannot be read at build time and a built app will not have these commands'
      );
      expect(err).not.toContain('no "commands" found');
      expect(process.exitCode).toBe(1);
      expect(source('a').stdout).toBe('a ran\n');
    }, 60_000);

    it('should say the catalogs of a schema whose only locales is a getter are not checked (SIG-735)', async () => {
      const { err } = await build('getter-locales');

      expect(err).toContain(
        '"locales" is an accessor or a method rather than an object literal, so the catalogs cannot be read at build time and are not checked'
      );
      expect(process.exitCode).toBeFalsy();
    }, 60_000);

    it('should say a placeholder carries an option written to its spread const (SIG-736)', async () => {
      const { err } = await build('written-options');

      expect(err).toContain(
        'the "x" command declares "options" in the schema, which `sigil build` does not carry into a built app (SIG-320)'
      );
      expect(process.exitCode).toBeFalsy();
    }, 60_000);

    it('should not warn that a spread may replace commands when its const spells none, and the apps agree', async () => {
      const { built, err, source } = await build('lacks');

      expect(err).not.toContain('which may replace it');
      expect(process.exitCode).toBeFalsy();
      for (const argv of [['a'], ['b'], ['--help']]) {
        expect(built(...argv), argv.join(' ')).toStrictEqual(source(...argv));
      }
      expect(source('b').stdout).toBe('b ran\n');
    }, 60_000);

    it('should still warn when something writes a commands to that const, which the app runs', async () => {
      // the assignment is the divergence: `c` is a command from source and the build
      // read `a` and `b`, so a warning is owed for the spread
      const { built, err, source } = await build('mutated');

      expect(err).toContain('"commands" is written before a spread or a computed key');
      expect(source('c').stdout).toBe('b ran\n');
      expect(built('c').stdout).not.toBe('b ran\n');
    }, 60_000);
  });

  it('should check the locales the schema ends with when a shared base carries others', async () => {
    // SIG-728. The check read the base's `locales`, which the schema replaces, so it
    // reported on a catalog nothing loads and said nothing about the one that does
    const app = join(fixtures, 'discover', 'shared-base');
    const { err } = await sigil(
      'build',
      app,
      '--entry',
      'src/locales.js',
      '--out',
      out,
      '--no-sourcemap'
    );

    expect(err).toContain('"fr" translates');
    expect(err).not.toContain('"de" translates');
    expect(process.exitCode).toBeFalsy();

    const run = (file: string) => {
      const { status, stdout } = spawnSync(process.execPath, [file, '--help'], {
        cwd: tmpdir(),
        encoding: 'utf-8',
        env: { ...process.env, SCHEMA: join(app, 'src', 'locales.js'), SIGIL_LOCALE: 'fr' },
      });
      return { status, stdout };
    };
    expect(run(join(out, 'shared-base.mjs'))).toStrictEqual(run(join(app, 'dev.ts')));
    expect(run(join(app, 'dev.ts')).stdout).toContain('Utilisation:');
  }, 60_000);

  it('should refuse a package the schema points at whose names it cannot read', async () => {
    // SIG-332. From source such a package answers to whatever its module
    // computes, so a build that baked the key, or guessed, would route the built
    // app differently -- the refusal a walked `commands/` package already gets
    const { err } = await sigil('build', join(fixtures, 'discover', 'package-names'), '--out', out);

    expect(err).toContain('the "computed" command\'s "name" is computed');
    expect(err).toContain('the "listed" command\'s "alias" is computed');
    expect(err).toContain('the "spread" command is a package whose default export spreads');
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'package-names.mjs'))).toBe(false);
  }, 60_000);

  it('should refuse an alias of the wrong type, as the app does from source', async () => {
    // `alias: 42` throws on every run from source. A build that warned and
    // carried on would write an app that starts, which is a worse answer than
    // the error the author already gets
    const { err } = await sigil('build', join(fixtures, 'discover', 'wrong-types'), '--out', out);

    expect(err).toContain('Expected alias in "number" command to be a string or list of strings');
    expect(err).toContain('Expected default in "text" command to be a boolean');
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'wrong-types.mjs'))).toBe(false);
  }, 60_000);

  it('should refuse an alias a route name could not be, as the app does from source (SIG-688)', async () => {
    const { err } = await sigil('build', join(fixtures, 'discover', 'bad-aliases'), '--out', out);

    expect(err).toContain('Invalid alias "a b" in the "spaced" command: it contains whitespace');
    expect(err).toContain('to hide the command, set "hidden" to true');
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'bad-aliases.mjs'))).toBe(false);
  }, 60_000);

  it('should refuse a commands.json alias of index, as the app does from source (SIG-1361)', async () => {
    const app = linkedFixture(
      join(fixtures, 'discover', 'route-names'),
      'sigil-build-alias-index-'
    );
    writeFileSync(
      join(app, 'src', 'commands', 'commands.json'),
      JSON.stringify({ pkg: { alias: 'index' } })
    );

    const { err } = await sigil('build', app, '--out', out);

    expect(err).toMatch(
      /\[SIGIL_COMMAND_NAME_INVALID\] Invalid alias "index" for "pkg" in .*commands\.json: it is "index"/
    );
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'route-names.mjs'))).toBe(false);
  }, 60_000);

  it('should refuse an alias property of index, as the app does from source (SIG-1361)', async () => {
    const { err } = await sigil('build', join(fixtures, 'discover', 'bad-aliases'), '--out', out);

    expect(err).toContain(
      'Invalid alias "index" in the "indexed" command: it is "index", which is the name of a directory\'s own command'
    );
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should refuse an alias a command module declares that a route name could not be, as the app does from source (SIG-703)', async () => {
    const { err } = await sigil('build', join(fixtures, 'discover', 'module-alias'), '--out', out);

    expect(err).toContain('Invalid alias "a b" in the "spaced" command: it contains whitespace');
    expect(err).toContain('Invalid alias "!ls" in the "hidden" command');
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'module-alias.mjs'))).toBe(false);
  }, 60_000);

  it('should build despite a placeholder property it cannot carry, and say which', async () => {
    // an inline `run`, `options`, `args` and the rest apply from source and not
    // after a build (SIG-320); until they are baked the build says so rather than
    // writing an app that quietly behaves differently
    const { err } = await sigil('build', join(fixtures, 'discover', 'unbaked'), '--out', out);

    expect(err).toContain('the "hi" command declares "run"');
    expect(err).toContain('the "remove" command declares "options"');
    expect(err).toContain('SIG-320');
    expect(process.exitCode).toBeFalsy();
    expect(existsSync(join(out, 'unbaked.mjs'))).toBe(true);
  }, 60_000);

  it('should refuse --bin beside a filesystem command directory', async () => {
    // a built executable has no directories to walk, so an app bundled as it
    // stands would read paths that are not beside it
    const { err } = await sigil(
      'build',
      join(fixtures, 'buildable'),
      '--out',
      out,
      '--bin',
      'src/index.ts'
    );

    expect(err).toContain('Cannot combine --bin');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should refuse an entry that exports no schema, which a built app would die on at start', async () => {
    // SIG-567. The schema is written in the entry's own `main()` call, so every
    // reader finds it and the build used to succeed; the generated entry takes
    // `default ?? schema` from the module, finds neither, and stops at start
    const { err } = await sigil('build', join(fixtures, 'discover', 'inline-main'), '--out', out);

    expect(err).toContain('this entry exports none');
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'inline-main.mjs'))).toBe(false);
  }, 60_000);

  it('should refuse it under --commands as well, which says where the commands are', async () => {
    const { err } = await sigil(
      'build',
      join(fixtures, 'discover', 'inline-main'),
      '--commands',
      'src/commands',
      '--out',
      out
    );

    expect(err).toContain('this entry exports none');
    expect(process.exitCode).toBe(1);
    expect(existsSync(join(out, 'inline-main.mjs'))).toBe(false);
  }, 60_000);

  it('should refuse a directory that is not a sigil app', async () => {
    const { err } = await sigil('build', join(fixtures, 'discover', 'not-an-app'), '--out', out);

    expect(err).toContain('does not depend on @ttylabs/sigil');
    expect(process.exitCode).toBe(1);
  });

  it('should refuse an app whose tsconfig preserves its JSX', async () => {
    // the build reported success and the executable died with
    // `Unexpected token '<'`, which is the shape the unresolved gate and
    // `--external` are both written for. From the command because that is where
    // the author reads the message, and the message has to name the tsconfig
    // setting: it is the fix, and one about a syntax error in generated code
    // sends them looking at the generated code
    const { err } = await sigil('build', join(fixtures, 'jsx-preserve'), '--out', out);

    expect(err).toContain('still holds JSX');
    expect(err).toContain('"jsx"');
    expect(err).toContain('tsconfig.json');
    expect(process.exitCode).toBe(1);
    // and nothing shipped, because the refusal is about not handing over a
    // bundle that would die on first use
    expect(existsSync(join(out, 'jsx-preserve.mjs'))).toBe(false);
    expect(readdirSync(out)).toStrictEqual([]);
  }, 60_000);

  it('should report an --out it cannot write as being about that', async () => {
    // a `bundle.write()` that rejects, which is what `bundle-close.test.ts`
    // needs and is worth pinning from the command as well: what the user is
    // told has to name the directory rather than whatever went wrong on the
    // way out of it.
    //
    // `--no-clean` is what makes an existing *file* reach the write, and it is
    // the whole reason this spelling is the one used. `clean()` is a single
    // `rmSync`, so without the flag the file is simply deleted and `write()`
    // makes a directory where it was -- measured, exit 0. A read-only parent
    // directory is the other way to provoke the same rejection and would have
    // to be skipped on Windows, where a mode of `0o500` stops nothing being
    // created inside it; this one runs everywhere.
    const file = join(out, 'afile');
    writeFileSync(file, 'x');

    const { err } = await sigil('build', join(fixtures, 'buildable'), '--out', file, '--no-clean');

    expect(err).toContain('EEXIST');
    expect(err).toContain(file);
    expect(process.exitCode).toBe(1);
    // still a file, so nothing was written over it
    expect(statSync(file).isFile()).toBe(true);
  }, 60_000);

  it('should refuse a custom update check url that the worker could not fetch (SIG-546)', async () => {
    const app = linkedFixture(join(fixtures, 'buildable'), 'sigil-build-custom-url-');
    writeFileSync(
      join(app, 'sigil.json'),
      JSON.stringify({ updateCheck: { path: ['v'], type: 'custom', url: 'ftp://h/latest.json' } })
    );

    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(err).toContain('Update check "updateCheck.url" must be an absolute https:// URL');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should bake a custom update check url that carries a query (SIG-546)', async () => {
    const app = linkedFixture(join(fixtures, 'buildable'), 'sigil-build-custom-query-');
    writeFileSync(
      join(app, 'sigil.json'),
      JSON.stringify({
        updateCheck: { path: ['v'], type: 'custom', url: 'https://h/api/latest?channel=stable' },
      })
    );

    const { err } = await sigil('build', app, '--out', out, '--no-sourcemap');

    expect(err).not.toContain('updateCheck.url');
    expect(process.exitCode).not.toBe(1);
  }, 60_000);

  it('should bake the locale `sigil.json` named into the app it builds', async () => {
    // the wiring the command owns: `bundle.test.ts` calls `bundleApp()` with
    // the locale already read, so without this the one line that gets it out of
    // the config and into the build is pinned by nothing
    const { err } = await sigil('build', join(fixtures, 'i18n'), '--out', out, '--no-sourcemap');

    expect(err).not.toContain('Error');

    const built = spawnSync(process.execPath, [join(out, 'fixture-i18n.mjs'), '--help'], {
      cwd: tmpdir(),
      encoding: 'utf-8',
      // the locale is the *bottom* of the chain, so the environment has to say
      // nothing for the config's answer to be the one that is read
      env: {
        ...process.env,
        LANG: undefined,
        LC_ALL: undefined,
        LC_MESSAGES: undefined,
        SIGIL_LOCALE: undefined,
      },
    });

    expect(built.status).toBe(0);
    expect(built.stdout).toContain('Verwendung:');
    expect(built.stdout).toContain('Die App bauen');
  }, 60_000);
});

/** What `sigil build` said the utility sheet came to, or nothing. */
function ruleCount(err: string): string | undefined {
  return /(\d+) of 383 utility rules/.exec(err)?.[1];
}

/**
 * SIG-354, the shake's half: what a build keeps of the utility sheet depended on
 * whether an earlier build's `dist/` was lying beside the app.
 */
describe('a previous dist/ read as class evidence', () => {
  let exitCode: typeof process.exitCode;

  beforeEach(() => {
    exitCode = process.exitCode;
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  it('should count the same utility rules with no dist/, a shaken one and an unshaken one', async () => {
    // `--out dist2` is the path `sigil package` takes too: the bundle goes
    // somewhere other than the app's configured output, and only the directory
    // being written was excluded from the walk -- so the `dist/` an earlier
    // `sigil build` left was parsed as source, and its copy of the utility
    // sheet is evidence for every rule it kept. Measured before the fix as 25,
    // 58 and 383 of 383 for an app whose source names 25
    const app = linkedFixture(join(fixtures, 'styled'), 'sigil-build-stale-dist-');
    const count = async (): Promise<string | undefined> =>
      ruleCount((await sigil('build', app, '--out', join(app, 'dist2'))).err);

    const none = await count();

    await sigil('build', app);
    // the precondition, so that a dist/ the shake never had a chance to read
    // cannot pass this
    expect(existsSync(join(app, 'dist', 'styled.mjs'))).toBe(true);
    const shaken = await count();

    await sigil('build', app, '--no-shake');
    expect(bundledCode(join(app, 'dist'))).toContain('justify-around');
    const unshaken = await count();

    expect(none).toBeDefined();
    expect(Number(none)).toBeLessThan(383);
    expect([shaken, unshaken]).toStrictEqual([none, none]);
  }, 120_000);

  it('should leave out the directory sigil.json builds into, not only the default', async () => {
    // `build.out` is what an app that renamed its output has lying around, and
    // the rule is every configured output directory rather than one called dist
    const app = linkedFixture(join(fixtures, 'styled'), 'sigil-build-stale-out-');
    writeFileSync(join(app, 'sigil.json'), JSON.stringify({ build: { out: 'built' } }));

    const before = ruleCount((await sigil('build', app, '--out', join(app, 'dist2'))).err);
    await sigil('build', app, '--no-shake');
    expect(existsSync(join(app, 'built', 'styled.mjs'))).toBe(true);
    const after = ruleCount((await sigil('build', app, '--out', join(app, 'dist2'))).err);

    expect(Number(before)).toBeLessThan(383);
    expect(after).toBe(before);
  }, 120_000);

  it('should still read source in release/, which a build never writes', async () => {
    // the first version of the fix left out `package.out` as well, and that
    // directory holds binaries no module pattern matches -- so excluding it
    // protected nothing, and an app that keeps code under `release/` and never
    // packages lost that code's evidence: these two rules were dropped
    const app = linkedFixture(join(fixtures, 'styled'), 'sigil-build-release-src-');
    mkdirSync(join(app, 'release'));
    writeFileSync(
      join(app, 'release', 'extra.ts'),
      "export const extra = 'justify-around underline';\n"
    );

    const { err } = await sigil('build', app, '--out', join(app, 'dist2'));

    expect(err).not.toContain('Error');
    expect(bundledCode(join(app, 'dist2'))).toContain('justify-around');
  }, 60_000);
});

/**
 * SIG-354, the template half: a template that cannot be compiled reached the
 * user inside rolldown's aggregated message, with seven of the toolchain's own
 * stack frames under it.
 */
describe('a template that cannot be compiled', () => {
  let exitCode: typeof process.exitCode;

  beforeEach(() => {
    exitCode = process.exitCode;
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  /** What every stack frame node prints starts with. */
  const FRAME = /^\s+at /m;

  /** What the template parser says about the interpolations below. */
  const QUOTED = 'An interpolation inside a quoted value is not supported';

  /**
   * A copy of the `templated` fixture whose command imports broken templates
   * from modules `check` does not read -- so the bundle is what finds them --
   * in two modules, and twice in one of them.
   *
   * @returns The app's root.
   */
  function brokenHelpers(): string {
    const app = linkedFixture(join(fixtures, 'templated'), 'sigil-build-bad-tpl-');
    writeFileSync(
      join(app, 'src', 'helper.ts'),
      [
        "import { ui } from '@ttylabs/sigil/template';",
        '',
        'export const one = () => ui`<text class="a ${\'b\'} c">x</text>`;',
        '',
        'export const two = () => ui`<text><box /></text>`;',
        '',
      ].join('\n')
    );
    writeFileSync(
      join(app, 'src', 'other.ts'),
      [
        "import { ui } from '@ttylabs/sigil/template';",
        '',
        'export const three = () => ui`<text class="p ${\'q\'}">y</text>`;',
        '',
      ].join('\n')
    );
    writeFileSync(
      join(app, 'src', 'commands', 'greet.ts'),
      [
        "import { command, type AnyCommand } from '@ttylabs/sigil';",
        "import { renderToString } from '@ttylabs/sigil/element';",
        "import { one, two } from '../helper.ts';",
        "import { three } from '../other.ts';",
        '',
        'const greet: AnyCommand = command({',
        "  desc: 'Greet with templates that do not compile',",
        '  run() {',
        '    process.stdout.write(renderToString(one()) + renderToString(two()) + renderToString(three()));',
        '  },',
        '});',
        '',
        'export default greet;',
        '',
      ].join('\n')
    );
    return app;
  }

  it('should print each failure as one located line, with no stack', async () => {
    const app = brokenHelpers();

    const { err, out } = await sigil('build', app);

    // one line per template, relative to the app and forward-slashed, which is
    // what every other diagnostic the build prints looks like -- and every
    // template, in both modules, rather than the first one rolldown reached
    const helper = displayPath(join('src', 'helper.ts'));
    expect(err).toContain(`${helper}:3:26: error: [SIGIL_TEMPLATE_SYNTAX] ${QUOTED}`);
    expect(err).toContain(
      `${helper}:5:26: error: [SIGIL_NO_CHILDREN] An element cannot go inside <text>`
    );
    expect(err).toContain(
      `${displayPath(join('src', 'other.ts'))}:3:28: error: [SIGIL_TEMPLATE_SYNTAX] ${QUOTED}`
    );
    expect(err).toContain('3 errors in templated');

    // and nothing of the toolchain's own: not a frame, not rolldown's wrapper,
    // not the error's class name
    expect(err).not.toMatch(FRAME);
    expect(out).not.toMatch(FRAME);
    expect(err).not.toContain('Build failed with');
    expect(err).not.toContain('TemplateCompileError');

    expect(process.exitCode).toBe(1);
    // what the refused build wrote is unwound, as it is for the other gates
    expect(existsSync(join(app, 'dist', 'templated.mjs'))).toBe(false);
  }, 60_000);

  it('should say the same line from check, build and package', async () => {
    // a command module is one `check` reads, so all three find it before any
    // bundling, and say it identically
    const app = linkedFixture(join(fixtures, 'templated'), 'sigil-build-bad-cmd-');
    writeFileSync(
      join(app, 'src', 'commands', 'greet.ts'),
      [
        "import { command, type AnyCommand } from '@ttylabs/sigil';",
        "import { renderToString } from '@ttylabs/sigil/element';",
        "import { ui } from '@ttylabs/sigil/template';",
        '',
        'const greet: AnyCommand = command({',
        "  desc: 'Greet with a template that does not compile',",
        '  run() {',
        '    process.stdout.write(renderToString(ui`<text class="a ${\'b\'} c">x</text>`));',
        '  },',
        '});',
        '',
        'export default greet;',
        '',
      ].join('\n')
    );
    const line = `${displayPath(join('src', 'commands', 'greet.ts'))}:8:41: error: [SIGIL_TEMPLATE_SYNTAX] ${QUOTED}`;

    for (const argv of [
      ['check', app],
      ['build', app],
      // the read refuses before any pre-flight, so this needs no compiler and
      // fetches nothing
      ['package', app, '--runtime', 'bun', '--out', join(app, 'release')],
    ]) {
      process.exitCode = undefined;
      const { err, out } = await sigil(...argv);

      expect(err, argv[0]).toContain(line);
      expect(err, argv[0]).not.toMatch(FRAME);
      expect(out, argv[0]).not.toMatch(FRAME);
      expect(process.exitCode, argv[0]).toBe(1);
    }
  }, 60_000);

  it('should refuse an unknown prop on a box and a text before the app runs (SIG-614)', async () => {
    // the cascade refused these on the first frame, as a style error, which is
    // after the build had reported success. `check` and `build` read the same
    // template and say the same line
    const app = linkedFixture(join(fixtures, 'templated'), 'sigil-build-bad-prop-');
    writeFileSync(
      join(app, 'src', 'commands', 'greet.ts'),
      [
        "import { command, type AnyCommand } from '@ttylabs/sigil';",
        "import { renderToString } from '@ttylabs/sigil/element';",
        "import { ui } from '@ttylabs/sigil/template';",
        '',
        'const greet: AnyCommand = command({',
        "  desc: 'Greet with props nothing reads',",
        '  run() {',
        '    process.stdout.write(renderToString(ui`<box padddding="1">x</box>`));',
        '    process.stdout.write(renderToString(ui`<text colour="red">y</text>`));',
        '    process.stdout.write(renderToString(ui`<text href="https://a.example">z</text>`));',
        '    process.stdout.write(renderToString(ui`<box href="https://a.example">w</box>`));',
        '  },',
        '});',
        '',
        'export default greet;',
        '',
      ].join('\n')
    );
    const file = displayPath(join('src', 'commands', 'greet.ts'));

    for (const argv of [
      ['check', app],
      ['build', app],
    ]) {
      process.exitCode = undefined;
      const { err, out } = await sigil(...argv);

      expect(err, argv[0]).toContain(
        `${file}:8:41: error: [SIGIL_PROP_UNKNOWN] <box> has no prop \`padddding\``
      );
      expect(err, argv[0]).toContain(
        `${file}:9:41: error: [SIGIL_PROP_UNKNOWN] <text> has no prop \`colour\``
      );
      // a link goes on a text (SIG-633): the one on the text is taken, and the one on
      // a box is refused with the same position as any other prop nothing reads
      expect(err, argv[0]).toContain(
        `${file}:11:41: error: [SIGIL_PROP_UNKNOWN] <box> has no prop \`href\``
      );
      expect(err, argv[0]).not.toContain(`${file}:10:`);
      expect(err, argv[0]).not.toMatch(FRAME);
      expect(out, argv[0]).not.toMatch(FRAME);
      expect(process.exitCode, argv[0]).toBe(1);
    }
  }, 60_000);
});

/**
 * SIG-350: `sigil build --out src` removed the app's source and then failed,
 * because the clean guard refused only an `--out` at or above the app root. The
 * app is a copy in a temp directory, so a regression removes the copy's source
 * rather than a fixture's.
 */
describe('sigil build into its own source', () => {
  let exitCode: typeof process.exitCode;

  beforeEach(() => {
    exitCode = process.exitCode;
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  /** A copy of the `buildable` fixture, and the files the build reads from it. */
  function copyApp(): { app: string; sources: string[] } {
    const app = join(tempDir('sigil-build-into-src-'), 'buildable');
    copyFixture(join(fixtures, 'buildable'), app);
    return {
      app,
      sources: [
        join(app, 'src', 'index.ts'),
        join(app, 'src', 'commands', 'greet.ts'),
        join(app, 'src', 'commands', 'db', 'migrate.js'),
      ],
    };
  }

  /**
   * Links `@ttylabs/sigil` into an app outside the workspace, so the bundle
   * resolves it from a temp directory. A junction, so Windows needs no
   * privilege to make one; elsewhere the type is ignored.
   */
  function linkSigil(app: string): void {
    mkdirSync(join(app, 'node_modules', '@ttylabs'), { recursive: true });
    symlinkSync(
      resolve(fixtures, '..', '..', '..', 'sigil'),
      join(app, 'node_modules', '@ttylabs', 'sigil'),
      'junction'
    );
  }

  /** A small app of the test's own, with `@ttylabs/sigil` linked in. */
  function smallApp(name: string, files: Record<string, string>): string {
    const app = join(tempDir('sigil-build-into-src-'), name);
    linkSigil(app);
    writeFileSync(
      join(app, 'package.json'),
      JSON.stringify({ dependencies: { '@ttylabs/sigil': '*' }, name, type: 'module' })
    );
    for (const [file, body] of Object.entries(files)) {
      mkdirSync(dirname(join(app, file)), { recursive: true });
      writeFileSync(join(app, file), body);
    }
    return app;
  }

  const RUN = "export default { name: 'x', run() { console.log('ran'); } };\n";

  it('--out . --no-clean shakes to what a separate --out keeps', async () => {
    // `--out .` makes the output directory the app root, and the shaker leaves
    // the output directory out of its class evidence. Applied to the root
    // itself, that exclusion skipped the whole app: no source was read, every
    // rule off the safelist was shaken out, and the build reported success
    const app = join(tempDir('sigil-build-into-src-'), 'styled');
    copyFixture(join(fixtures, 'styled'), app);
    linkSigil(app);
    const kept = (err: string) => /(\d+) of 383 utility rules/.exec(err)?.[1];

    const elsewhere = await sigil('build', app, '--out', tempDir('sigil-build-into-src-'));
    const here = await sigil('build', app, '--out', '.', '--no-clean');

    expect(process.exitCode).toBeFalsy();
    expect(kept(elsewhere.err)).toBeDefined();
    expect(kept(here.err)).toBe(kept(elsewhere.err));
  }, 60_000);

  const loaderOf = (locale: string, path = `./lang/${locale}.json`) =>
    `{ locales: { ${locale}: () => import('${path}', { with: { type: 'json' } }) } }`;

  it.each([
    ['one helper has a loader', `const a = ${loaderOf('fr')};`, ['fr']],
    [
      'two helpers each have one',
      `const a = ${loaderOf('fr')};\nconst b = ${loaderOf('de')};`,
      ['de', 'fr'],
    ],
    [
      'one of two helpers computes its own',
      `const a = ${loaderOf('fr')};
const b = { locales: { de: () => import(\`./lang/\${process.env.L}.json\`) } };`,
      ['fr'],
    ],
    [
      'a helper names a catalog that does not parse',
      `const a = ${loaderOf('fr')};
const b = ${loaderOf('broken')};`,
      ['broken', 'fr'],
    ],
  ])(
    'should not clean the catalogs of a literal that is not the schema, where %s (SIG-1537)',
    async (_what, helpers, locales) => {
      // the helpers were dropped with their loader files, which the bundle still imports
      const app = smallApp('helpers', {
        'index.ts': `${helpers}\nexport default { name: 'x', commands: {} };\n`,
        ...Object.fromEntries(
          locales.map((locale) => [`lang/${locale}.json`, locale === 'broken' ? '{' : '{}'])
        ),
      });

      const { err } = await sigil('build', app, '--entry', 'index.ts', '--out', 'lang');

      expect(process.exitCode).toBe(1);
      expect(err).toContain('Refusing to empty');
      for (const locale of locales) {
        expect(existsSync(join(app, 'lang', `${locale}.json`))).toBe(true);
      }
    },
    60_000
  );

  it.each([
    ['cli', 'is refused, because it would write cli.mjs over the entry'],
    ['other', 'still builds beside the manifest, which is the escape hatch'],
  ])(
    'a package called %s with a root entry cli.mjs, built --out . --no-clean, %s',
    async (name) => {
      const app = smallApp(name, { 'cli.mjs': RUN });

      const { err } = await sigil('build', app, '--entry', 'cli.mjs', '--out', '.', '--no-clean');

      if (name === 'cli') {
        expect(err).toContain(
          `Refusing to write over ${displayPath(join(app, 'cli.mjs'))}, which is cli.mjs`
        );
        expect(process.exitCode).toBeTruthy();
      } else {
        expect(err).not.toContain('Refusing');
        expect(process.exitCode).toBeFalsy();
        expect(existsSync(join(app, 'other.mjs'))).toBe(true);
      }
      expect(readFileSync(join(app, 'cli.mjs'), 'utf-8')).toBe(RUN);
    },
    60_000
  );

  it('--out . --no-clean wrote the bundle over a helper only the bundle reads, and reported success', async () => {
    // `tool.mjs` is imported by the entry and named nowhere the guard can see
    // before the bundle, and the package is called `tool` -- so the entry
    // the build writes is `tool.mjs`. Refused before anything is written
    const helper = "export const t = 'helper';\n";
    const app = smallApp('tool', {
      'src/index.mjs': `import { t } from '../tool.mjs';\nexport default { name: 'x', run() { console.log(t); } };\n`,
      'tool.mjs': helper,
    });

    const { err } = await sigil('build', app, '--out', '.', '--no-clean');

    expect(err).toContain(
      `Refusing to write ${displayPath(join(app, 'tool.mjs'))}, which is tool.mjs, a module the app is built from`
    );
    // the sentence and nothing else: rolldown wraps an error raised in a hook
    // as `[plugin sigil:own-source] RolldownError` with six frames of its own
    expect(err).not.toContain('RolldownError');
    expect(err).not.toMatch(/\n\s+at /);
    expect(process.exitCode).toBeTruthy();
    expect(readFileSync(join(app, 'tool.mjs'), 'utf-8')).toBe(helper);
    expect(existsSync(join(app, 'chunks'))).toBe(false);
  }, 60_000);

  describe('a previous bundle, which the shaker must not read as evidence', () => {
    // since the clean waits for the module graph, a previous bundle is still on
    // disk when the shaker walks the app, and its exclusion compared spellings:
    // a second build with `--out` spelled through `/tmp` kept 52 of 383 rules
    // and then 58, where it keeps 25. A junction stands in for `/tmp` here,
    // because it spells the same directory another way on every platform
    function styledApp(): { app: string; base: string } {
      const base = tempDir('sigil-build-into-src-');
      const app = join(base, 'styled');
      copyFixture(join(fixtures, 'styled'), app);
      mkdirSync(join(app, 'node_modules', '@ttylabs'), { recursive: true });
      symlinkSync(
        resolve(fixtures, '..', '..', '..', 'sigil'),
        join(app, 'node_modules', '@ttylabs', 'sigil'),
        'junction'
      );
      return { app, base };
    }

    const KEPT = /(\d+) of 383 utility rules/;

    it.each([
      [
        '--out spelled through a link to the app',
        (app: string, base: string) => {
          symlinkSync(app, join(base, 'alias'), 'junction');
          return join(base, 'alias', 'dist');
        },
      ],
      [
        '--out a link to the previous output',
        (app: string) => {
          symlinkSync(join(app, 'dist'), join(app, 'outlink'), 'junction');
          return join(app, 'outlink');
        },
      ],
    ])(
      'should keep what the first build kept, with %s',
      async (_, spell) => {
        const { app, base } = styledApp();

        const first = await sigil('build', app);
        const kept = KEPT.exec(first.err)?.[1];
        expect(kept, first.err).toBeDefined();

        const second = await sigil('build', app, '--out', spell(app, base));

        expect(KEPT.exec(second.err)?.[1], second.err).toBe(kept);
        expect(process.exitCode).toBeFalsy();
      },
      60_000
    );
  });

  it('should unlink an --out that is a link to a module directory, and leave the module alone', async () => {
    // `outlink` points at `lib/`, which holds `lib/tool.mjs`, a module the
    // entry imports. Removing `outlink` unlinks it and takes nothing behind it,
    // so the module check, which is about what a removal would take, is not
    // asked of a link -- asking it would refuse a build that loses nothing
    const tool = "export const t = 'tool';\n";
    const app = smallApp('lapp', {
      'lib/tool.mjs': tool,
      'src/index.mjs': `import { t } from '../lib/tool.mjs';\nexport default { name: 'x', run() { console.log(t); } };\n`,
    });
    symlinkSync(join(app, 'lib'), join(app, 'outlink'), 'junction');

    const { err } = await sigil('build', app, '--out', 'outlink');

    expect(err).not.toContain('Refusing');
    expect(process.exitCode).toBeFalsy();
    expect(lstatSync(join(app, 'outlink')).isSymbolicLink()).toBe(false);
    expect(existsSync(join(app, 'outlink', 'lapp.mjs'))).toBe(true);
    expect(readFileSync(join(app, 'lib', 'tool.mjs'), 'utf-8')).toBe(tool);
  }, 60_000);

  it('--out vendor emptied a vendored module only the bundle reads, then failed on it', async () => {
    // nothing before the bundle names `vendor/lib.mjs` -- the entry imports it
    // -- so the clean waits for the graph, and refuses with the module named
    const lib = "export const t = 'vendored';\n";
    const app = smallApp('vapp', {
      'src/index.mjs': `import { t } from '../vendor/lib.mjs';\nexport default { name: 'x', run() { console.log(t); } };\n`,
      'vendor/lib.mjs': lib,
    });

    const { err } = await sigil('build', app, '--out', 'vendor');

    expect(err).toContain(
      `Refusing to empty ${displayPath(join(app, 'vendor'))}, which holds ${displayPath(join('vendor', 'lib.mjs'))}, a module the app is built from`
    );
    expect(err).not.toContain('Module not found');
    expect(err).not.toMatch(/\n\s+at /);
    expect(process.exitCode).toBeTruthy();
    expect(readFileSync(join(app, 'vendor', 'lib.mjs'), 'utf-8')).toBe(lib);
  }, 60_000);

  it('should still empty an output directory that holds no module, once the graph says so', async () => {
    // the clean moved to after the graph is read, and it still has to happen:
    // a build that leaves the last one behind publishes the union of both
    const app = smallApp('sapp', {
      'dist/stale.txt': 'stale\n',
      'src/index.mjs': RUN,
    });

    const { err } = await sigil('build', app);

    expect(err).not.toContain('Refusing');
    expect(process.exitCode).toBeFalsy();
    expect(existsSync(join(app, 'dist', 'stale.txt'))).toBe(false);
    expect(existsSync(join(app, 'dist', 'sapp.mjs'))).toBe(true);
  }, 60_000);

  it('--out outlink --no-clean, outlink a link to src, wrote the bundle over the source', async () => {
    const app = smallApp('buildable', { 'src/buildable.mjs': RUN });
    symlinkSync(join(app, 'src'), join(app, 'outlink'), 'junction');

    const { err } = await sigil(
      'build',
      app,
      '--entry',
      join('src', 'buildable.mjs'),
      '--out',
      'outlink',
      '--no-clean'
    );

    expect(err).toContain(
      `Refusing to build into ${displayPath(join(app, 'outlink'))}, which holds ${displayPath(join('src', 'buildable.mjs'))}`
    );
    expect(process.exitCode).toBeTruthy();
    expect(readFileSync(join(app, 'src', 'buildable.mjs'), 'utf-8')).toBe(RUN);
  }, 60_000);

  it('sigil build --out src deleted the app source and then failed on the missing entry', async () => {
    const { app, sources } = copyApp();

    const { err } = await sigil('build', app, '--out', 'src');

    expect(err).toContain(
      `Refusing to empty ${displayPath(join(app, 'src'))}, which holds ${displayPath(join('src', 'index.ts'))}`
    );
    expect(err).not.toContain('Module not found');
    expect(process.exitCode).toBeTruthy();
    for (const file of sources) {
      expect(existsSync(file), file).toBe(true);
    }
  }, 60_000);

  it('a build.out of src in sigil.json deleted the app source the same way', async () => {
    const { app, sources } = copyApp();
    writeFileSync(join(app, 'sigil.json'), `${JSON.stringify({ build: { out: 'src' } })}\n`);

    const { err } = await sigil('build', app);

    expect(err).toContain(
      `Refusing to empty ${displayPath(join(app, 'src'))}, which holds ${displayPath(join('src', 'index.ts'))}`
    );
    expect(process.exitCode).toBeTruthy();
    for (const file of sources) {
      expect(existsSync(file), file).toBe(true);
    }
    expect(existsSync(join(app, 'sigil.json'))).toBe(true);
  }, 60_000);

  it('sigil build --out src --no-clean wrote the bundle over the source and reported success', async () => {
    // nothing removed, but `<out>/<bin>.mjs` is the entry when the entry is
    // `src/<bin>.mjs` -- so it is refused whether or not it is emptied
    const { app, sources } = copyApp();

    const { err } = await sigil('build', app, '--out', 'src', '--no-clean');

    expect(err).toContain(
      `Refusing to build into ${displayPath(join(app, 'src'))}, which holds ${displayPath(join('src', 'index.ts'))}`
    );
    expect(process.exitCode).toBeTruthy();
    expect(existsSync(join(app, 'src', 'buildable.mjs'))).toBe(false);
    for (const file of sources) {
      expect(existsSync(file), file).toBe(true);
    }
  }, 60_000);

  it('sigil build --out locales deleted the catalogs the entry declares', async () => {
    const app = join(tempDir('sigil-build-into-src-'), 'i18n');
    copyFixture(join(fixtures, 'i18n'), app);

    const { err } = await sigil('build', app, '--out', 'locales');

    expect(err).toContain(
      `Refusing to empty ${displayPath(join(app, 'locales'))}, which holds ${displayPath(join('locales', 'de.json'))}`
    );
    expect(process.exitCode).toBeTruthy();
    expect(existsSync(join(app, 'locales', 'de.json'))).toBe(true);
  }, 60_000);

  it('should refuse the command directory, naming a module the build reads from it', async () => {
    const { app, sources } = copyApp();

    const { err } = await sigil('build', app, '--out', join('src', 'commands'));

    expect(err).toContain(
      `Refusing to empty ${displayPath(join(app, 'src', 'commands'))}, which holds`
    );
    expect(err).toContain('and the build reads it');
    expect(process.exitCode).toBeTruthy();
    for (const file of sources) {
      expect(existsSync(file), file).toBe(true);
    }
  }, 60_000);
});

/**
 * `sigil build --json` and `--format`, over what `run()` returns (SIG-1286).
 *
 * `check` settled the shape in SIG-1267 and `build` follows it: the report is what `run()`
 * returns, a selected format owns stdout, and what the text form draws on stderr is carried by
 * the report instead.
 */
describe('sigil build --json', () => {
  let exitCode: typeof process.exitCode;
  let out: string;

  beforeEach(() => {
    exitCode = process.exitCode;
    out = mkdtempSync(join(tmpdir(), 'sigil-build-json-'));
  });

  afterEach(() => {
    process.exitCode = exitCode;
    rmSync(out, { force: true, recursive: true });
    vi.restoreAllMocks();
  });

  /** The body `build --json` wrote, parsed. */
  interface Body {
    bin: string | null;
    diagnostics: { code: string | null; file: string; message: string; severity: string }[];
    extension: string | null;
    files: { file: string; loads: string; size: number }[];
    inlined: { bytes: number; name: string }[];
    notes: string[];
    ok: boolean;
    out: string | null;
    shared: string | null;
    styles: { kept: number; total: number; variants: number } | null;
    types: { checked: boolean; skipped: string | null };
  }

  /** How the report names a file under `out`, which is how a diagnostic names one. */
  const shown = (app: string, file: string): string => displayPath(relative(app, file));

  it('should write what it built as one document and nothing on stderr', async () => {
    const app = join(fixtures, 'buildable');
    const { err, out: stdout } = await sigil('build', app, '--out', out, '--json');
    const body: Body = JSON.parse(stdout);

    expect(body.ok).toBe(true);
    expect(body.out).toBe(shown(app, out));
    expect(body.bin).toBe(shown(app, join(out, 'buildable.mjs')));
    expect(body.extension).toBeNull();
    expect(body.shared).toBeNull();
    // the chunk table, as data: sizes are bytes, and the entry says it is the entry
    expect(body.files).toContainEqual({
      file: shown(app, join(out, 'buildable.mjs')),
      loads: 'entry',
      size: statSync(join(out, 'buildable.mjs')).size,
    });
    expect(body.files.some((file) => file.loads === 'startup')).toBe(true);
    expect(body.files.some((file) => file.file.endsWith('.map'))).toBe(false);
    expect(body.inlined.length).toBeGreaterThan(0);
    // the built file is really there, which is what the paths are for
    expect(existsSync(join(out, 'buildable.mjs'))).toBe(true);
    // the body is the report, once: the tables and the summary are not also drawn
    expect(err).toBe('');
    expect(process.exitCode).toBeFalsy();
  }, 60_000);

  it('should write every field on every report, null or empty where there is nothing', async () => {
    const { out: stdout } = await sigil(
      'build',
      join(fixtures, 'buildable'),
      '--out',
      out,
      '--json'
    );

    expect(Object.keys(JSON.parse(stdout)).sort()).toStrictEqual([
      'bin',
      'diagnostics',
      'extension',
      'files',
      'inlined',
      'notes',
      'ok',
      'out',
      'shared',
      'styles',
      'types',
    ]);
  }, 60_000);

  it('should write the same document for --format json as for --json', async () => {
    const app = join(fixtures, 'buildable');
    const json: Body = JSON.parse((await sigil('build', app, '--out', out, '--json')).out);
    const format: Body = JSON.parse(
      (await sigil('build', app, '--out', out, '--format', 'json')).out
    );

    // chunk names carry a hash of their content, which a rebuild reproduces
    expect(format).toStrictEqual(json);
  }, 60_000);

  it('should still draw the tables and the summary when no format is asked for', async () => {
    const { err, out: stdout } = await sigil('build', join(fixtures, 'buildable'), '--out', out);

    // the tables on stdout and the summary on stderr, which is what a document is not
    expect(() => JSON.parse(stdout)).toThrow();
    expect(stdout).toContain('entry');
    expect(err).toContain('4 commands');
  }, 60_000);

  it('should carry what a build says besides a diagnostic, rather than draw it', async () => {
    // the `opaque` app asks for the utility sheet and names none of it, which is a note
    const { err, out: stdout } = await sigil(
      'build',
      join(fixtures, 'opaque'),
      '--out',
      out,
      '--json'
    );
    const body: Body = JSON.parse(stdout);

    expect(body.ok).toBe(true);
    expect(body.notes).toHaveLength(1);
    expect(body.notes[0]).toContain('No utility class is named anywhere in this app');
    expect(body.notes[0]).toContain('build.safelist');
    expect(body.styles).toMatchObject({ kept: 0 });
    expect(err).toBe('');
  }, 60_000);

  it('should carry a diagnostic found after the read, in the order the text form writes it', async () => {
    // `build.addons` naming a package no addon is reached from is learned from the bundle, and
    // this app has a warning of its own from the read: the read's comes first, as it is written
    const app = linkedFixture(join(fixtures, 'app'), 'sigil-build-json-addons-');
    writeFileSync(join(app, 'sigil.json'), JSON.stringify({ build: { addons: ['typo'] } }));

    const { err, out: stdout } = await sigil('build', app, '--out', out, '--json');
    const body: Body = JSON.parse(stdout);

    expect(body.ok).toBe(true);
    expect(body.diagnostics.map((d) => d.file)).toStrictEqual([
      displayPath(join('commands', 'computed.js')),
      'sigil.json',
    ]);
    expect(body.diagnostics.map((d) => d.severity)).toStrictEqual(['warning', 'warning']);
    expect(body.diagnostics[1]!.message).toContain('"build.addons" lists "typo"');
    expect(err).toBe('');
    // a warning does not fail a build, in either form
    expect(process.exitCode).toBeFalsy();
  }, 60_000);

  it('should write errors as diagnostics with ok false, build nothing, and exit 1', async () => {
    const app = join(fixtures, 'typecheck', 'broken');
    const { err, out: stdout } = await sigil('build', app, '--out', out, '--json');
    const body: Body = JSON.parse(stdout);

    expect(body.ok).toBe(false);
    expect(body.diagnostics[0]).toMatchObject({ code: 'TS2322', severity: 'error' });
    // nothing built, so nothing to name: present and empty, not absent
    expect(body).toMatchObject({ bin: null, files: [], out: null });
    expect(readdirSync(out)).toStrictEqual([]);
    // the body takes the place of the failure line, so stderr is empty
    expect(err).toBe('');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should write a template the bundle refused as a diagnostic, and exit 1', async () => {
    const app = linkedFixture(join(fixtures, 'templated'), 'sigil-build-json-bad-tpl-');
    writeFileSync(
      join(app, 'src', 'helper.ts'),
      [
        "import { ui } from '@ttylabs/sigil/template';",
        '',
        'export const one = () => ui`<text class="a ${\'b\'} c">x</text>`;',
        '',
      ].join('\n')
    );
    writeFileSync(
      join(app, 'src', 'commands', 'greet.ts'),
      [
        "import { command, type AnyCommand } from '@ttylabs/sigil';",
        "import { one } from '../helper.ts';",
        '',
        'const greet: AnyCommand = command({',
        "  desc: 'Greet with a template that does not compile',",
        '  run() {',
        '    one();',
        '  },',
        '});',
        '',
        'export default greet;',
        '',
      ].join('\n')
    );

    const { err, out: stdout } = await sigil('build', app, '--json');
    const body: Body = JSON.parse(stdout);

    expect(body.ok).toBe(false);
    expect(body.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'SIGIL_TEMPLATE_SYNTAX',
        file: displayPath(join('src', 'helper.ts')),
        severity: 'error',
      })
    );
    expect(body.bin).toBeNull();
    expect(err).toBe('');
    expect(process.exitCode).toBe(1);
    // what the refused build wrote is unwound, as it is in the text form
    expect(existsSync(join(app, 'dist', 'templated.mjs'))).toBe(false);
  }, 60_000);

  it('should keep what was found before the bundle in a report of a refused bundle', async () => {
    // the `sigil` key's warning is learned before the bundle, which then refuses a template:
    // the report holds both, the warning first
    const app = linkedFixture(join(fixtures, 'templated'), 'sigil-build-json-kept-');
    const manifest = JSON.parse(readFileSync(join(app, 'package.json'), 'utf-8'));
    writeFileSync(
      join(app, 'package.json'),
      JSON.stringify({ ...manifest, sigil: { extension: './nope.mjs' } })
    );
    writeFileSync(
      join(app, 'src', 'helper.ts'),
      [
        "import { ui } from '@ttylabs/sigil/template';",
        '',
        'export const one = () => ui`<text class="a ${\'b\'} c">x</text>`;',
        '',
      ].join('\n')
    );
    writeFileSync(
      join(app, 'src', 'commands', 'greet.ts'),
      [
        "import { command, type AnyCommand } from '@ttylabs/sigil';",
        "import { one } from '../helper.ts';",
        '',
        'const greet: AnyCommand = command({',
        "  desc: 'Greet with a template that does not compile',",
        '  run() {',
        '    one();',
        '  },',
        '});',
        '',
        'export default greet;',
        '',
      ].join('\n')
    );

    const body: Body = JSON.parse((await sigil('build', app, '--json')).out);

    expect(body.ok).toBe(false);
    // the key's own warnings, then the one error the bundle refused with
    const refused = body.diagnostics.at(-1)!;
    const before = body.diagnostics.slice(0, -1);

    expect(before.length).toBeGreaterThan(0);
    expect(before.every((d) => d.severity === 'warning' && d.file === 'package.json')).toBe(true);
    expect(refused).toMatchObject({ code: 'SIGIL_TEMPLATE_SYNTAX', severity: 'error' });
  }, 60_000);

  it('should still refuse what is not an app as an error, in the serialized form on stderr', async () => {
    const { err, out: stdout } = await sigil(
      'build',
      join(fixtures, 'discover', 'not-an-app'),
      '--json'
    );

    expect(stdout).toBe('');
    expect(JSON.parse(err).error.message).toContain('does not depend on @ttylabs/sigil');
    expect(process.exitCode).toBe(1);
  });

  it('should refuse a --out it cannot empty as an error, with no document', async () => {
    const app = linkedFixture(join(fixtures, 'buildable'), 'sigil-build-json-refuse-');
    const { err, out: stdout } = await sigil('build', app, '--out', '.', '--json');

    expect(stdout).toBe('');
    expect(JSON.parse(err).error.message).toContain('Refusing');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should name its own options, --json and --format among them', async () => {
    const { out: stdout } = await sigil('build', '--help');

    expect(stdout).toContain('--json');
    expect(stdout).toContain('--format');
  });
});
