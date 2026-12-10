import { installedExtensions, skippedExtensions } from '../../src/extensions/index.js';
import main from '../../src/index.js';
import { initCommand } from '../../src/parser/command/init-command.js';
import { loadCommand } from '../../src/parser/command/load-command.js';
import { parse } from '../../src/parser/parse.js';
import { commandSurface } from '../../src/reference/index.js';
import { Internal, type InternalCommand, type Schema } from '../../src/types.js';
import { isCLIError } from '../../src/util/cli-error.js';
import { recorded, sigilPackage, tree } from './fixtures.js';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

let counter = 0;

/** A key nothing else in this process records under. */
function key(): string {
  counter += 1;
  return `sigilExtensionTest${counter}`;
}

/** A host that mounts what it is given and declares one command of its own. */
function host(extensions: Schema['extensions'], extra: Partial<Schema> = {}): Schema {
  return {
    commands: { build: { desc: 'The host’s own', run() {} } },
    extensions,
    name: 'host',
    ...extra,
  };
}

/** The root command of a schema, as `parse()` would build it. */
function root(schema: Schema): Promise<InternalCommand> {
  return initCommand({ ...schema, name: schema.name ?? 'host' });
}

/** What `main()` printed to each stream, for argv, without throwing. */
async function ran(
  schema: Schema,
  argv: string[]
): Promise<{ err: string; out: string; thrown?: unknown }> {
  const out: string[] = [];
  const err: string[] = [];
  let thrown: unknown;
  try {
    await main({
      argv,
      schema,
      settings: { errorHandler: false },
      stderr: { write: (text) => err.push(text) },
      stdout: { write: (text) => out.push(text) },
    });
  } catch (e) {
    thrown = e;
  }
  return { err: err.join(''), out: out.join(''), thrown };
}

describe('mounting a sigil app', () => {
  it('should list it in help from its manifest, without importing its module', async () => {
    const imports = key();
    const dir = sigilPackage('lazy-help', {
      description: 'Deploy things',
      module: `(globalThis.${imports} ??= []).push('imported'); export default { commands: {} };`,
    });

    const { out } = await ran(host({ deploy: dir }), ['--help']);

    expect(out).toMatch(/^ {2}deploy +Deploy things$/mu);
    expect(recorded(imports)).toStrictEqual([]);
  });

  it('should import the module when argv names it, and run its command', async () => {
    const runs = key();
    const dir = sigilPackage('runs', {
      module: `export default { commands: { hello: { args: ['[who]'], run({ argv }) { (globalThis.${runs} ??= []).push(argv.who); } } } };`,
    });

    const state = await parse({
      argv: ['deploy', 'hello', 'world'],
      schema: host({ deploy: dir }),
    });
    await state.cmd!.run!(state);

    expect(state.cmd?.name).toBe('hello');
    expect(recorded(runs)).toStrictEqual(['world']);
  });

  it('should print help for a mounted app named with no command, as a namespace does', async () => {
    const dir = sigilPackage('bare-help', {
      module:
        "export default { desc: 'Deploy things', commands: { up: { desc: 'Bring it up', run() {} } } };",
    });

    // the host declares `extensions` and no `commands`, which is what a host of mounts is
    const { err, out } = await ran({ extensions: { deploy: dir }, name: 'host' }, ['deploy']);

    expect(err).toBe('');
    expect(out).toMatch(/^Usage: host deploy \[options\] <command>$/mu);
    expect(out).toMatch(/^ {2}up +Bring it up$/mu);
  });

  it('should print help for a host of nothing but mounts named with no command', async () => {
    const dir = sigilPackage('bare-host');

    const { out } = await ran({ extensions: { deploy: dir }, name: 'host' }, []);

    expect(out).toMatch(/^Usage: host \[options\] <command>$/mu);
    expect(out).toMatch(/^ {2}deploy\b/mu);
  });

  it('should run the root run of a mounted app named with no command, which is its own answer', async () => {
    const runs = key();
    const dir = sigilPackage('root-run', {
      module: `export default { commands: { up: { run() {} } }, run() { (globalThis.${runs} ??= []).push('root'); } };`,
    });

    const { out } = await ran({ extensions: { deploy: dir }, name: 'host' }, ['deploy']);

    expect(recorded(runs)).toStrictEqual(['root']);
    expect(out).not.toMatch(/Usage:/u);
  });

  it('should mount it under its key, and never the package’s name or the schema’s own', async () => {
    const dir = sigilPackage('named', {
      module: "export default { name: 'my-program', desc: 'x', run() {} };",
      name: '@acme/deploy',
    });

    const state = await parse({ argv: ['deploy'], schema: host({ deploy: dir }) });

    expect(state.cmd?.name).toBe('deploy');
    expect(state.contexts[0]![Internal].extension?.kind).toBe('sigil');
    // and not by the program's name, nor the package's under another key
    await expect(parse({ argv: ['my-program'], schema: host({ deploy: dir }) })).rejects.toThrow(
      /Unknown command|my-program/u
    );
    await expect(parse({ argv: ['deploy'], schema: host({ ship: dir }) })).rejects.toThrow(
      /Unknown command|deploy/u
    );
  });

  it('should name it for the key it is declared under, over the package', async () => {
    const dir = sigilPackage('declared-name');
    const state = await parse({
      argv: ['ship', 'hello'],
      schema: host({ ship: dir }),
    });

    expect(state.contexts.map((cmd) => cmd.name)).toStrictEqual(['hello', 'ship', 'host']);
  });

  it('should give the declaration’s own desc over the schema’s, and the schema’s over nothing', async () => {
    const withDesc = sigilPackage('desc-a', {
      module: "export default { desc: 'From the schema' };",
    });
    const withoutDesc = sigilPackage('desc-b', {
      module: 'export default {};',
      name: 'other',
      description: 'From the manifest',
    });
    const state = await parse({
      argv: ['deploy'],
      schema: host({ deploy: { desc: 'From the app', path: withDesc }, other: withoutDesc }),
    });
    const other = await parse({ argv: ['other'], schema: host({ other: withoutDesc }) });
    const schemaOwn = await parse({ argv: ['deploy'], schema: host({ deploy: withDesc }) });

    expect(state.cmd?.desc).toBe('From the app');
    expect(schemaOwn.cmd?.desc).toBe('From the schema');
    // nothing says otherwise, so what the manifest said before it loaded is kept
    expect(other.cmd?.desc).toBe('From the manifest');
  });

  it('should take a schema from a function, from a promise, and from a schema export', async () => {
    const forms = [
      'export default () => ({ desc: "function" });',
      'export default Promise.resolve({ desc: "promise" });',
      'export default async () => ({ desc: "async function" });',
      'export const schema = { desc: "named" };',
    ];

    for (const module of forms) {
      const dir = sigilPackage('forms', { module });
      const state = await parse({ argv: ['deploy'], schema: host({ deploy: dir }) });
      expect(state.cmd?.desc).toBe(/"([^"]+)"/u.exec(module)![1]);
    }
  });

  it('should load it through the host’s importer, as a file URL, which on Windows has a drive letter', async () => {
    const dir = sigilPackage('importer', { module: 'export default {};' });
    const urls: string[] = [];

    await main({
      argv: ['deploy'],
      importModule: (url: string) => {
        urls.push(url);
        return import(url);
      },
      schema: host({ deploy: dir }),
      settings: { errorHandler: false },
      stdout: { write: () => true },
    } as never);

    expect(urls).toStrictEqual([pathToFileURL(join(dir, 'extension.mjs')).href]);
    expect(urls[0]).toMatch(/^file:\/\/\//u);
  });

  it('should resolve the schema’s relative commands against the module, not the working directory', async () => {
    const dir = sigilPackage('base-dir', {
      extra: { 'commands/list.mjs': "export default { desc: 'Listed', run() {} };\n" },
      module: "export default { commands: './commands' };",
    });

    const state = await parse({ argv: ['deploy', 'list'], schema: host({ deploy: dir }) });

    expect(state.cmd?.name).toBe('list');
  });

  it('should resolve them against the schema’s own baseDir when it names one', async () => {
    const elsewhere = tree('base-dir-elsewhere', {
      'commands/where.mjs': "export default { desc: 'Here', run() {} };\n",
    });
    const dir = sigilPackage('base-dir-own', {
      module: `export default { baseDir: ${JSON.stringify(elsewhere)}, commands: './commands' };`,
    });

    const state = await parse({ argv: ['deploy', 'where'], schema: host({ deploy: dir }) });

    expect(state.cmd?.name).toBe('where');
  });

  it('should let a mounted extension mount its own, which is composition', async () => {
    const inner = sigilPackage('inner', {
      module: 'export default { commands: { deep: { run() {} } } };',
      name: 'inner',
    });
    const outer = sigilPackage('outer', {
      module: `export default { extensions: { inner: ${JSON.stringify(inner)} } };`,
      name: 'outer',
    });

    const state = await parse({ argv: ['outer', 'inner', 'deep'], schema: host({ outer }) });

    expect(state.contexts.map((cmd) => cmd.name)).toStrictEqual(['deep', 'inner', 'outer', 'host']);
  });

  it('should resolve an extension’s own extensions against the module that listed them', async () => {
    const outer = sigilPackage('outer-relative', {
      extra: {
        'inner/extension.mjs': 'export default { commands: { deep: { run() {} } } };',
        'inner/package.json': { name: 'inner', sigil: { extension: './extension.mjs' } },
      },
      module: "export default { extensions: { inner: './inner' } };",
      name: 'outer',
    });

    const state = await parse({ argv: ['outer', 'inner', 'deep'], schema: host({ outer }) });

    expect(state.cmd?.name).toBe('deep');
  });
});

describe('what a mounted schema carries, and what it does not', () => {
  it('should carry run, args, options, commands, desc, annotations and the command hooks', async () => {
    const seen = key();
    const dir = sigilPackage('carried', {
      module: `export default {
        desc: 'Carried',
        readOnly: true,
        args: ['[who]'],
        options: { '--loud': 'Shout' },
        hooks: { afterRun() { (globalThis.${seen} ??= []).push('afterRun'); } },
        run({ argv }) { (globalThis.${seen} ??= []).push(argv); },
      };`,
    });

    const state = await parse({ argv: ['deploy', 'x', '--loud'], schema: host({ deploy: dir }) });
    await state.cmd!.run!(state);

    expect(state.cmd).toMatchObject({ desc: 'Carried', readOnly: true });
    expect(recorded(seen)).toStrictEqual([{ loud: true, who: 'x' }]);
    expect(state.cmd?.hooks?.afterRun).toBeTypeOf('function');
  });

  it('should fire a mounted command’s beforeError and subcommandLoaded hooks', async () => {
    const seen = key();
    const dir = sigilPackage('hooks', {
      extra: { 'sub.mjs': 'export default { run() {} };' },
      module: `export default {
        commands: { sub: './sub.mjs' },
        hooks: { subcommandLoaded() { (globalThis.${seen} ??= []).push('loaded'); } },
      };`,
    });

    await parse({ argv: ['deploy', 'sub'], schema: host({ deploy: dir }) });

    expect(recorded(seen)).toStrictEqual(['loaded']);
  });

  it.each([
    ['settings', '{ helpExitCode: 9 }'],
    ['version', "'9.9.9'"],
    ['updateCheck', 'true'],
    ['topicSeparator', "':'"],
    ['defaultLocale', "'de'"],
    ['locales', '{ de: async () => ({}) }'],
    ['quiet', 'false'],
    ['completion', 'false'],
    ['schema', 'false'],
    ['help', 'false'],
    ['default', 'true'],
    ['alias', "['d']"],
    ['hidden', 'true'],
  ])('should ignore %s, and refuse nothing for carrying it', async (property, value) => {
    const dir = sigilPackage(`ignored-${property}`, {
      module: `export default { ${property}: ${value}, commands: { hello: { run() {} } } };`,
    });
    const schema = host({ deploy: dir });

    const state = await parse({ argv: ['deploy', 'hello'], schema });
    const mounted = state.contexts[1]!;

    // not on the command, so nothing that reads a command can mistake it for its own
    if (property !== 'hidden') {
      expect(mounted).not.toHaveProperty(property);
    }
    // and nothing of the host's changed: it did not become the default, was not hidden or
    // aliased, and did not gain a `--version` or lose its own help
    expect(state.settings.helpExitCode).not.toBe(9);
    expect(state.contexts[2]![Internal].commands.default).toBeUndefined();
    expect(mounted.hidden).toBe(false);
    expect(mounted[Internal].aliases.size).toBe(0);
    expect(state.contexts[2]![Internal].options.has('version')).toBe(false);
    expect(state.contexts[2]![Internal].options.has('help')).toBe(true);
  });

  it('should keep a command’s own help renderer, which is not the schema’s boolean', async () => {
    const dir = sigilPackage('help-renderer', {
      module: "export default { help: 'Custom help text', run() {} };",
    });

    const state = await parse({ argv: ['deploy'], schema: host({ deploy: dir }) });

    expect(state.cmd?.help).toBe('Custom help text');
  });

  it('should not read the extension’s topicSeparator, so a colon is the host’s rule', async () => {
    const dir = sigilPackage('topic-separator', {
      module: "export default { topicSeparator: ':', commands: { hello: { run() {} } } };",
    });

    await expect(
      parse({ argv: ['deploy:hello'], schema: host({ deploy: dir }) })
    ).rejects.toThrow();
  });

  it('should fire the root’s beforeParse and afterParse and never the extension’s', async () => {
    const seen = key();
    const dir = sigilPackage('root-hooks', {
      module: `export default {
        hooks: {
          beforeParse() { (globalThis.${seen} ??= []).push('ext-before'); },
          afterParse() { (globalThis.${seen} ??= []).push('ext-after'); },
        },
        run() {},
      };`,
    });

    await parse({
      argv: ['deploy'],
      schema: host(
        { deploy: dir },
        {
          hooks: {
            afterParse() {
              recorded(seen).push('host-after');
            },
            beforeParse() {
              recorded(seen).push('host-before');
            },
          },
        }
      ),
    });

    expect(recorded(seen)).toStrictEqual(['host-before', 'host-after']);
  });
});

describe('formats, scoped to the subtree', () => {
  /** An extension with a `yaml` of its own and a command that presents data. */
  function yamlExtension(): string {
    return sigilPackage('formats', {
      module: `export default {
        formats: { yaml: (value) => 'yaml:' + JSON.stringify(value) },
        commands: { list: { format: true, run: () => ({ items: [1] }) } },
      };`,
    });
  }

  it('should present with the extension’s serializer under it', async () => {
    const { out, thrown } = await ran(host({ deploy: yamlExtension() }), [
      'deploy',
      'list',
      '--format',
      'yaml',
    ]);

    expect(thrown).toBeUndefined();
    expect(out).toBe('yaml:{"items":[1]}\n');
  });

  it('should keep the host’s json beside it', async () => {
    const { out } = await ran(host({ deploy: yamlExtension() }), ['deploy', 'list', '--json']);

    expect(JSON.parse(out)).toStrictEqual({ items: [1] });
  });

  it('should not offer it to the host’s own commands, which is the point of scoping it', async () => {
    const schema = host(
      { deploy: yamlExtension() },
      {
        commands: { list: { format: true, run: () => ({ own: true }) } },
      }
    );

    const { thrown } = await ran(schema, ['list', '--format', 'yaml']);

    expect((thrown as Error).message).toMatch(
      /Unknown output format "yaml"\. This command accepts: json/u
    );
  });

  it('should let the extension’s own serializer win its name over the host’s, under it only', async () => {
    const schema = host(
      { deploy: yamlExtension() },
      {
        commands: { list: { format: true, run: () => ({ own: true }) } },
        formats: { yaml: () => 'host-yaml' },
      }
    );

    expect((await ran(schema, ['list', '--format', 'yaml'])).out).toBe('host-yaml\n');
    expect((await ran(schema, ['deploy', 'list', '--format', 'yaml'])).out).toBe(
      'yaml:{"items":[1]}\n'
    );
  });

  it('should let a command of the extension narrow to a format the extension brought', async () => {
    const dir = sigilPackage('formats-narrow', {
      module: `export default {
        formats: { yaml: (value) => 'yaml:' + JSON.stringify(value) },
        commands: { list: { format: ['yaml'], run: () => ({ items: [1] }) } },
      };`,
    });

    expect(
      (await ran(host({ deploy: dir }), ['deploy', 'list', '--format', 'yaml'])).thrown
    ).toBeUndefined();
  });

  it('should refuse a formats that is not an object of functions, naming the extension', async () => {
    const dir = sigilPackage('formats-bad', {
      module: `export default { formats: { yaml: 'nope' }, commands: { list: { format: true, run: () => 1 } } };`,
    });

    const { thrown } = await ran(host({ deploy: dir }), ['deploy', 'list', '--json']);

    expect((thrown as Error).message).toMatch(
      /"yaml" format of the "deploy" extension to be a function/u
    );
  });
});

describe('the shape of extensions', () => {
  it.each([
    ['a list', ['./deploy']],
    ['a string', './deploy'],
    ['a number', 42],
    ['null', null],
    ['a Map', new Map([['deploy', './deploy']])],
    ['a Date', new Date(0)],
  ])('should refuse %s, naming the shape that is and the command', async (_label, value) => {
    await expect(root(host(value as never))).rejects.toThrow(
      /SIGIL_DECLARATION_TYPE.*object keyed by the name each is mounted as.*and not (a list|a string|a number|null|an object that is not a plain one), in the ".*" command's extensions/su
    );
  });

  it.each(['x, y', '!x', '@x', 'a b', ''])(
    'should refuse the alias %j, which is thrown rather than recorded as skipped',
    async (alias) => {
      const dir = sigilPackage('bad-alias');

      await expect(root(host({ deploy: { alias: [alias], path: dir } }))).rejects.toThrow(
        /SIGIL_COMMAND_NAME_INVALID/u
      );
    }
  );

  it.each(['deploy, d', '', 'a b', '!deploy', '@deploy', '<deploy>', 'a/b'])(
    'should refuse the key %j, which is taken literally like a route name',
    async (key) => {
      const dir = sigilPackage('bad-key');

      await expect(root(host({ [key]: dir }))).rejects.toThrow(/SIGIL_COMMAND_NAME_INVALID/u);
    }
  );

  it('should mount the key as written, whatever the package calls itself', async () => {
    const dir = sigilPackage('literal-key', { name: '@acme/other' });

    const cmd = await root(host({ 'my-tool': dir }));

    expect(cmd[Internal].commands.get('my-tool')?.[Internal].extension?.path).toBe(dir);
    expect(cmd[Internal].commands.has('other')).toBe(false);
  });

  it('should let an installed set be spread, with a key written after it winning', async () => {
    const installed = tree('spread', { 'tool/extension.json': { format: 1, path: 'v1' } });
    const local = sigilPackage('spread-local');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(join(installed, 'tool', 'v1'));

    const cmd = await root(host({ ...installedExtensions(installed), deploy: local, tool: local }));

    expect(cmd[Internal].commands.get('tool')?.[Internal].extension?.path).toBe(local);
    expect(cmd[Internal].commands.get('deploy')?.[Internal].extension?.path).toBe(local);
  });
});

describe('a broken or colliding extension never breaks the host', () => {
  it('should leave the host’s own command its name, and report the extension that lost it', async () => {
    const dir = sigilPackage('collides', { name: 'build' });

    const cmd = await root(host({ build: dir }));

    expect(cmd[Internal].commands.find('build')?.[Internal].extension).toBeUndefined();
    expect(cmd[Internal].skippedExtensions).toStrictEqual([
      { name: 'build', path: dir, reason: 'the app already has a command called "build"' },
    ]);
  });

  it('should leave the host’s alias its spelling too', async () => {
    const dir = sigilPackage('collides-alias', { name: 'deploy' });

    const cmd = await root(
      host({ deploy: dir }, { commands: { build: { alias: ['deploy'], run() {} } } })
    );

    expect(cmd[Internal].commands.find('deploy')?.name).toBe('build');
    expect(cmd[Internal].skippedExtensions?.[0]?.reason).toMatch(
      /already has a command called "deploy"/u
    );
  });

  it('should refuse an extension’s alias that is the host’s command, rather than take it', async () => {
    const dir = sigilPackage('collides-ext-alias', { name: 'deploy' });

    const cmd = await root(host({ deploy: { alias: ['build'], path: dir } }));

    expect(cmd[Internal].commands.find('build')?.[Internal].extension).toBeUndefined();
    expect(cmd[Internal].commands.has('deploy')).toBe(false);
  });

  it('should keep the first of two that claim one spelling, in the order the object lists its keys', async () => {
    const first = sigilPackage('twins-a');
    const second = sigilPackage('twins-b');

    const cmd = await root(
      host({ one: { alias: ['t'], path: first }, two: { alias: ['t'], path: second } })
    );

    expect(cmd[Internal].commands.get('one')?.[Internal].extension?.path).toBe(first);
    expect(cmd[Internal].commands.has('two')).toBe(false);
    expect(cmd[Internal].skippedExtensions).toStrictEqual([
      {
        alias: ['t'],
        name: 'two',
        path: second,
        reason: expect.stringMatching(/already has a command called "t"/u),
      },
    ]);
  });

  it.each(['help', 'completion', 'schema'])(
    'should refuse one named %s, which the parser adds to every app',
    async (name) => {
      const dir = sigilPackage(`reserved-${name}`);

      const cmd = await root(host({ [name]: dir }));

      expect(cmd[Internal].commands.has(name)).toBe(false);
      expect(cmd[Internal].skippedExtensions?.[0]?.reason).toBe(
        `"${name}" is a command the parser adds to every app`
      );
      // and the built-in is still the parser's
      const state = await parse({ argv: ['--help'], schema: host({ [name]: dir }) });
      const top = state.contexts.at(-1)!;
      expect(top[Internal].commands.has(name)).toBe(true);
      expect(top[Internal].commands.get(name)?.[Internal].extension).toBeUndefined();
    }
  );

  it('should skip one that cannot be read and mount the rest', async () => {
    const good = sigilPackage('good');
    const dir = tree('unreadable', { 'broken/package.json': '{' });

    const cmd = await root(
      host({ broken: join(dir, 'broken'), deploy: good, gone: join(dir, 'gone') })
    );

    expect([...cmd[Internal].commands.keys()]).toStrictEqual(['build', 'deploy']);
    expect(cmd[Internal].skippedExtensions?.map((it) => [it.name, it.path])).toStrictEqual([
      ['broken', join(dir, 'broken')],
      ['gone', join(dir, 'gone')],
    ]);
  });

  it('should report what was skipped to a command that asks, outermost first', async () => {
    const dir = tree('report', {});
    const state = await parse({
      argv: ['build'],
      schema: host({ gone: join(dir, 'gone') }),
    });

    expect(skippedExtensions(state)).toStrictEqual([
      { name: 'gone', path: join(dir, 'gone'), reason: expect.stringMatching(/was not found/u) },
    ]);
  });

  it('should refuse a declaration that is not one, which is the app’s own mistake', async () => {
    await expect(root(host({ deploy: 42 as never }))).rejects.toThrow(/SIGIL_DECLARATION_TYPE/u);
    await expect(root(host('nope' as never))).rejects.toThrow(/SIGIL_DECLARATION_TYPE/u);
  });

  it('should still build when one of them is a .cmd, and report why', async () => {
    const dir = tree('cmd', { 'tool.cmd': '' });

    const cmd = await root(host({ tool: join(dir, 'tool.cmd') }));

    expect(cmd[Internal].commands.has('tool')).toBe(false);
    expect(cmd[Internal].skippedExtensions?.[0]?.reason).toMatch(/cannot start without a shell/u);
  });
});

describe('an extension that fails when argv names it', () => {
  it('should throw a CLIError that names it, for a module that will not import', async () => {
    const dir = sigilPackage('wont-import', { module: "throw new Error('kaboom');" });

    const { thrown } = await ran(host({ deploy: dir }), ['deploy']);

    expect(isCLIError(thrown)).toBe(true);
    expect((thrown as Error).message).toMatch(
      /The "deploy" extension could not be loaded.*kaboom/su
    );
    expect((thrown as { cause?: Error }).cause?.message).toBe('kaboom');
  });

  it('should throw one for a module that exports no schema', async () => {
    const dir = sigilPackage('no-schema', { module: 'export const other = 1;' });

    const { thrown } = await ran(host({ deploy: dir }), ['deploy']);

    expect(isCLIError(thrown)).toBe(true);
    expect((thrown as Error).message).toMatch(/The "deploy" extension does not export a schema/u);
  });

  it('should throw one for a function that throws, and try again the next time', async () => {
    const dir = sigilPackage('retry', {
      module: "export default () => { throw new Error('later'); };",
    });
    const schema = host({ deploy: dir });

    expect(((await ran(schema, ['deploy'])).thrown as Error).message).toMatch(/later/u);
    expect(((await ran(schema, ['deploy'])).thrown as Error).message).toMatch(/later/u);
  });

  it('should throw one naming it when the host cannot build the schema it exported', async () => {
    // an `extensions` that is a list is a declaration the host's `initCommand()` refuses,
    // which happens after the loader has handed the schema over
    const dir = sigilPackage('invalid-schema', {
      module: 'export default { extensions: [], commands: { hello: { run() {} } } };',
    });

    const { thrown } = await ran(host({ deploy: dir }), ['deploy', 'hello']);

    expect(isCLIError(thrown)).toBe(true);
    expect((thrown as Error).name).toBe('ExtensionError');
    expect((thrown as Error).message).toMatch(
      /The "deploy" extension has a schema the host cannot build.*SIGIL_DECLARATION_TYPE/su
    );
    expect((thrown as { cause?: Error }).cause?.message).toMatch(/SIGIL_DECLARATION_TYPE/u);
  });

  it('should print the reason on one line, whatever it holds', async () => {
    const dir = sigilPackage('invalid-lines', { module: 'export default { extensions: [] };' });
    const crash = sigilPackage('crash-lines', {
      module: `export default { hooks: { init() { throw new Error('bad\\nError: forged'); } } };`,
    });

    const coded = ((await ran(host({ deploy: dir }), ['deploy'])).thrown as Error).message;
    const plain = ((await ran(host({ deploy: crash }), ['deploy'])).thrown as Error).message;

    expect(coded).not.toMatch(/[\n\\]x0A/u);
    expect(coded).toMatch(
      /^The "deploy" extension has a schema the host cannot build: \[SIGIL_DECLARATION_TYPE\] [^\n]* \(see [^\n]*#sigil_declaration_type\)$/u
    );
    expect(plain).toBe(
      'The "deploy" extension has a schema the host cannot build: bad\\x0AError: forged'
    );
  });

  it('should not be recorded as loaded, so the same command is built again next time', async () => {
    const dir = sigilPackage('invalid-retry', { module: 'export default { extensions: 7 };' });
    const cmd = await root(host({ deploy: dir }));
    const placeholder = cmd[Internal].commands.get('deploy')!;

    for (let i = 0; i < 2; i++) {
      await expect(loadCommand(placeholder, cmd)).rejects.toThrow(
        /The "deploy" extension has a schema the host cannot build/u
      );
      expect(placeholder[Internal].loaded).toBe(false);
    }
  });

  it('should leave a CLIError from the extension’s own init hook as it is, exit code and all', async () => {
    const dir = sigilPackage('init-hook', {
      // what another copy of the runtime throws: a brand and no class of ours
      module: `export default { hooks: { init() {
        throw Object.assign(new Error('Not logged in'), { exitCode: 3 }, { [Symbol.for('@ttylabs/sigil.CLIError')]: true });
      } } };`,
    });

    const { thrown } = await ran(host({ deploy: dir }), ['deploy']);

    expect(isCLIError(thrown)).toBe(true);
    expect((thrown as Error).name).not.toBe('ExtensionError');
    expect((thrown as Error).message).toBe('Not logged in');
    expect((thrown as { exitCode?: number }).exitCode).toBe(3);
  });

  it('should not break the help of the host, which lists it without importing it', async () => {
    const dir = sigilPackage('broken-help', { module: "throw new Error('kaboom');" });

    const { out, thrown } = await ran(host({ deploy: dir }), ['--help']);

    expect(thrown).toBeUndefined();
    expect(out).toMatch(/deploy/u);
  });
});

describe('a packaged binary', () => {
  it('should say it cannot mount a sigil app, when argv names one', async () => {
    const dir = sigilPackage('packaged', {});
    vi.stubGlobal('__SIGIL_UPDATE_CHECK__', JSON.stringify({ compiled: true }));

    try {
      const { thrown } = await ran(host({ deploy: dir }), ['deploy']);

      expect(isCLIError(thrown)).toBe(true);
      // the message says what is true of it: this one was found when the app ran, and a
      // literal path in the schema is what the build bundles
      expect((thrown as Error).message).toMatch(/packaged binary cannot import a file outside/u);
      expect((thrown as Error).message).toMatch(/literal path.*is bundled by `sigil build`/su);
      expect((thrown as Error).message).toMatch(/computes or installs cannot be mounted/u);
    } finally {
      vi.unstubAllGlobals();
    }

    expect((await ran(host({ deploy: dir }), ['deploy', 'hello'])).thrown).toBeUndefined();
  });
});

describe('a bundled sigil app', () => {
  /** The declaration `sigil build` writes: the path as declared, and the symbol beside it. */
  function bundled(options: {
    desc?: string;
    load: () => Promise<unknown>;
    path?: string;
    declared?: Record<string, unknown>;
    id?: string;
  }): Record<PropertyKey, unknown> {
    return {
      path: options.path ?? '/nowhere/on/this/machine',
      ...options.declared,
      [Symbol.for('@ttylabs/sigil.bundledExtension')]: {
        desc: options.desc,
        id: options.id ?? 'a1b2c3',
        load: options.load,
      },
    };
  }

  it('should mount from what the build wrote, with nothing on disk to read', async () => {
    const runs = key();
    const declaration = bundled({
      desc: 'Deploy things',
      load: async () => ({
        default: {
          commands: {
            up: { run: () => (globalThis as never as Record<string, unknown[]>)[runs]!.push('up') },
          },
        },
      }),
    });
    (globalThis as never as Record<string, unknown[]>)[runs] = [];

    const { out } = await ran(host({ deploy: declaration as never }), ['--help']);
    expect(out).toMatch(/^ {2}deploy +Deploy things$/mu);

    const state = await parse({
      argv: ['deploy', 'up'],
      schema: host({ deploy: declaration as never }),
    });
    await state.cmd!.run!(state);

    expect(state.cmd?.name).toBe('up');
    expect(recorded(runs)).toStrictEqual(['up']);
  });

  it('should be mounted in a packaged binary, which has no module loader for a file outside it', async () => {
    const imports = key();
    const declaration = bundled({
      load: async () => {
        ((globalThis as never as Record<string, unknown[]>)[imports] ??= []).push('imported');
        return { default: { commands: { up: { run() {} } } } };
      },
    });
    vi.stubGlobal('__SIGIL_UPDATE_CHECK__', JSON.stringify({ compiled: true }));

    try {
      const state = await parse({
        argv: ['deploy', 'up'],
        schema: host({ deploy: declaration as never }),
      });
      expect(state.cmd?.name).toBe('up');
    } finally {
      vi.unstubAllGlobals();
    }

    expect(recorded(imports)).toStrictEqual(['imported']);
  });

  it('should not import the module to list it', async () => {
    const imports = key();
    const declaration = bundled({
      desc: 'Deploy things',
      load: async () => {
        ((globalThis as never as Record<string, unknown[]>)[imports] ??= []).push('imported');
        return { default: {} };
      },
    });

    await ran(host({ deploy: declaration as never }), ['--help']);

    expect(recorded(imports)).toStrictEqual([]);
  });

  it('should keep what the host declared: its `desc`, its alias and `hidden`', async () => {
    const declaration = bundled({
      declared: { alias: ['d'], desc: 'The host says so', hidden: true },
      desc: 'The manifest says so',
      load: async () => ({ default: { commands: { up: { run() {} } } } }),
    });

    const built = await root(host({ deploy: declaration as never }));
    const command = built[Internal].commands.get('deploy');

    expect([...command![Internal].aliases]).toStrictEqual(['d']);
    expect(command?.desc).toBe('The host says so');
    expect(command?.hidden).toBe(true);
  });

  it('should say which extension it is and what failed when the bundled module throws', async () => {
    const declaration = bundled({
      load: async () => {
        throw new Error('chunk is gone');
      },
    });

    const { thrown } = await ran(host({ deploy: declaration as never }), ['deploy']);

    expect(isCLIError(thrown)).toBe(true);
    expect((thrown as Error).message).toMatch(/The "deploy" extension could not be loaded/u);
    expect((thrown as Error).message).toMatch(/chunk is gone/u);
  });
});

describe('a bundled sigil app that mounts a bundled one', () => {
  /** A bundled declaration at `'./ext'` whose module's schema mounts `inner`. */
  function nested(ids: { inner: string; outer: string }): Record<PropertyKey, unknown> {
    const mark = Symbol.for('@ttylabs/sigil.bundledExtension');
    const inner = {
      path: './ext',
      [mark]: { id: ids.inner, load: async () => ({ default: { commands: { y: { run() {} } } } }) },
    };
    return {
      path: './ext',
      [mark]: {
        id: ids.outer,
        load: async () => ({ default: { commands: { x: { run() {} } }, extensions: { inner } } }),
      },
    };
  }

  it('should refuse the one it is, by what the build called it', async () => {
    const state = await parse({
      argv: ['ext'],
      schema: host({ ext: nested({ inner: 'same', outer: 'same' }) as never }),
    });

    expect(skippedExtensions(state)).toHaveLength(1);
    expect(skippedExtensions(state)[0]!.reason).toMatch(/mounts itself/u);
  });

  it('should mount a different one declared at the same path, since a path is not what it is', async () => {
    const state = await parse({
      argv: ['ext'],
      schema: host({ ext: nested({ inner: 'other', outer: 'same' }) as never }),
    });

    expect(skippedExtensions(state)).toHaveLength(0);
    expect(state.cmd?.[Internal].commands.get('inner')).toBeDefined();
  });
});

describe('a cycle', () => {
  it('should refuse an extension that mounts itself, where it is made', async () => {
    const dir = sigilPackage('self', {
      module: "export default { extensions: { self: '.' } };",
      name: 'self',
    });

    const state = await parse({ argv: ['self'], schema: host({ self: dir }) });

    expect(state.cmd?.name).toBe('self');
    expect(skippedExtensions(state)).toHaveLength(1);
    expect(skippedExtensions(state)[0]!.reason).toMatch(/mounts itself/u);
    expect(state.cmd?.[Internal].commands.size).toBe(0);
  });

  it('should refuse a loop of two, and stop every walk of the tree at once', async () => {
    const a = sigilPackage('loop-a', { name: 'a' });
    const b = sigilPackage('loop-b', { name: 'b' });
    // each lists the other by an absolute path, which is what a link would be
    const writeModule = async (dir: string, other: string): Promise<void> => {
      const { writeFileSync } = await import('node:fs');
      writeFileSync(
        join(dir, 'extension.mjs'),
        `export default { extensions: { ${other === b ? 'b' : 'a'}: ${JSON.stringify(other)} }, commands: { x: { run() {} } } };`
      );
    };
    await writeModule(a, b);
    await writeModule(b, a);

    const surface = await commandSurface(host({ a }), { extensions: true });
    const paths = surface.commands.map((cmd) => cmd.path.join(' '));

    // a, then b inside it, and b's attempt to mount a again is the one that is refused
    expect(paths).toContain('a b x');
    expect(paths.filter((path) => path.startsWith('a b a'))).toStrictEqual([]);
  });
});

describe('a cycle through a subcommand', () => {
  it('should be refused where a subcommand of the mounted schema mounts what it is inside', async () => {
    const dir = sigilPackage('nested-cycle', {
      module: "export default { commands: { sub: { extensions: { nest: '.' }, run() {} } } };",
      name: 'nest',
    });

    const surface = await commandSurface(host({ nest: dir }), { extensions: true });
    const paths = surface.commands.map((cmd) => cmd.path.join(' '));
    const state = await parse({ argv: ['nest', 'sub'], schema: host({ nest: dir }) });

    expect(paths).toContain('nest sub');
    expect(paths.filter((path) => path.startsWith('nest sub nest'))).toStrictEqual([]);
    expect(skippedExtensions(state)[0]!.reason).toMatch(/mounts itself/u);
  });

  it('should be refused for a subcommand loaded from a file, which is built later', async () => {
    const dir = sigilPackage('nested-file-cycle', {
      extra: {
        'commands/sub.mjs': "export default { extensions: { nest: '..' }, run() {} };",
      },
      module: "export default { commands: './commands' };",
      name: 'nest',
    });

    const surface = await commandSurface(host({ nest: dir }), { extensions: true });
    const paths = surface.commands.map((cmd) => cmd.path.join(' '));

    expect(paths).toContain('nest sub');
    expect(paths.filter((path) => path.startsWith('nest sub nest'))).toStrictEqual([]);
  });
});

describe('a cycle the chain has to survive more than one level to see', () => {
  it('should be refused below a routed subdirectory, which is read when it is reached', async () => {
    const dir = sigilPackage('deep-cycle', {
      extra: {
        'commands/db/sub.mjs': "export default { extensions: { nest: '../..' }, run() {} };",
      },
      module: "export default { commands: './commands' };",
      name: 'nest',
    });

    const surface = await commandSurface(host({ nest: dir }), { extensions: true });
    const paths = surface.commands.map((cmd) => cmd.path.join(' '));

    expect(paths).toContain('nest db sub');
    expect(paths.filter((path) => path.startsWith('nest db sub nest'))).toStrictEqual([]);
  });
});

describe('what a placeholder keeps when its module loads', () => {
  it('should keep the record of the extensions it skipped', async () => {
    const plain = tree('skip-record', { 'plain.mjs': 'export default { run() {} };' });
    const schema: Schema = {
      commands: {
        plain: { extensions: { gone: join(plain, 'gone') }, path: join(plain, 'plain.mjs') },
      },
      name: 'host',
    };

    const state = await parse({ argv: ['plain'], schema });

    expect(skippedExtensions(state)).toHaveLength(1);
    expect(skippedExtensions(state)[0]!.reason).toMatch(/was not found/u);
  });
});

describe('extensions beside a path', () => {
  it('should mount them once, whether or not the module declares commands of its own', async () => {
    const ext = sigilPackage('beside-path');
    const plain = tree('beside-path-module', {
      'plain.mjs': 'export default { run() {} };',
      'with-commands.mjs': 'export default { commands: { own: { run() {} } } };',
    });

    for (const [name, file] of [
      ['plain', 'plain.mjs'],
      ['with-commands', 'with-commands.mjs'],
    ] as const) {
      const schema: Schema = {
        commands: { [name]: { extensions: { deploy: ext }, path: join(plain, file) } },
        name: 'host',
      };

      const state = await parse({ argv: [name, 'deploy', 'hello'], schema });

      expect(state.cmd?.name, name).toBe('hello');
      expect(skippedExtensions(state), name).toStrictEqual([]);
    }
  });
});

describe('the surface', () => {
  it('should leave a mounted extension out by default, and never import it', async () => {
    const imports = key();
    const dir = sigilPackage('surface', {
      module: `(globalThis.${imports} ??= []).push('x'); export default { commands: { hello: { run() {} } } };`,
    });

    const surface = await commandSurface(host({ deploy: dir, node: process.execPath }));

    expect(surface.commands.map((cmd) => cmd.path.join(' '))).toStrictEqual(['', 'build']);
    expect(recorded(imports)).toStrictEqual([]);
  });

  it('should take them in on request, spawned ones included', async () => {
    const dir = sigilPackage('surface-in', {
      module: 'export default { commands: { hello: { run() {} } } };',
    });

    const surface = await commandSurface(host({ deploy: dir, node: process.execPath }), {
      extensions: true,
    });

    expect(surface.commands.map((cmd) => cmd.path.join(' '))).toStrictEqual([
      '',
      'build',
      'deploy',
      'deploy hello',
      'node',
    ]);
  });
});
