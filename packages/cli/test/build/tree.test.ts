import {
  generateBin,
  generateCommands,
  SCHEMA_EXPORT,
  specifier,
} from '../../src/build/generate.js';
import { resolveCommandTree, walkTree, type ResolvedCommand } from '../../src/build/tree.js';
import { tempDir } from '../temp.js';
import { Internal, main, type AnyCommand } from '@ttylabs/sigil';
import { splitDiagnostic } from '@ttylabs/sigil/internal/toolchain';
import { runCommand } from '@ttylabs/sigil/testing';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it, expect } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = resolvePath(__dirname, '../fixtures/app');
const commandsDir = join(app, 'commands');

/** The command at a path through the tree, for reading one entry at a time. */
function at(commands: readonly ResolvedCommand[], ...path: string[]): ResolvedCommand {
  let here = commands;
  let found: ResolvedCommand | undefined;

  for (const name of path) {
    found = here.find((command) => command.name === name);
    if (!found) {
      throw new Error(`no "${name}" in [${here.map((c) => c.name).join(', ')}]`);
    }
    here = found.commands;
  }

  return found!;
}

/**
 * Resolving a `commands/` tree ahead of time, which is what a built app
 * carries instead of a directory to walk.
 *
 * The two claims this rests on are that the shape matches what the runtime
 * would have walked -- asserted here against a real parse of the same
 * directory -- and that a description the runtime could only learn by importing
 * a module is baked in. Everything else is printing.
 */
describe('resolving a command tree', () => {
  it('should resolve the whole tree in one pass', () => {
    const { commands } = resolveCommandTree(commandsDir);

    expect(commands.map((command) => command.name)).to.deep.equal([
      'build',
      'computed',
      'config',
      'db',
      'deploy',
      'lint',
      'routes-pkg',
      'secret',
    ]);
  });

  it('should agree with what the runtime walks', async () => {
    // the whole reason the route rules live in `@ttylabs/sigil/internal/routes`: an app
    // that routed differently bundled and unbundled is the one divergence a
    // user cannot debug, so the two walks are asserted against each other
    // rather than each against its own expectation
    const { commands } = resolveCommandTree(commandsDir, { facts: false });
    const state = (
      await runCommand({
        argv: [],
        schema: { commands: commandsDir, completion: false, schema: false, help: false },
      })
    ).state!;
    const runtime = [...state.contexts[0]![Internal].commands.keys()];

    // the root level, which is where every route rule bites: the `.` and `_`
    // prefixes, the `index` that is not a command of its own, the package that
    // renames itself, and two routes claiming one name. Deeper levels go
    // through the identical `readRoutes()` call, and that they route is what
    // the end-to-end tests below assert by dispatching through them
    //
    // `completion: false` and `help: false` because the two walks answer
    // different questions about those: the build resolves an app's *routes*,
    // and `completion` and `help` are commands the parser adds to whatever it
    // was handed -- so a built app grows them at run time exactly as an
    // unbundled one does, and comparing the walks means comparing the routes
    expect(commands.map((command) => command.name).sort()).to.deep.equal(runtime.sort());
  });

  it('should bake a description the runtime could only get by importing', () => {
    const { commands } = resolveCommandTree(commandsDir);

    expect(at(commands, 'build').desc).to.equal('build the app');
    expect(at(commands, 'lint').desc).to.equal('lint everything');
    expect(at(commands, 'db', 'migrate', 'up').desc).to.equal('migrate up');
  });

  it('should bake a hidden flag, which has the same problem', () => {
    const { commands } = resolveCommandTree(commandsDir);
    expect(at(commands, 'secret').hidden).to.equal(true);
    expect(at(commands, 'build').hidden).to.equal(undefined);
  });

  it("should read a subdirectory's index module as that subdirectory's command", () => {
    const { commands } = resolveCommandTree(commandsDir);
    const config = at(commands, 'config');

    expect(config.desc).to.equal('configure the app');
    expect(config.module).to.equal(join(commandsDir, 'config', 'index.js'));
    expect(config.commands.map((c) => c.name)).to.deep.equal(['set']);
  });

  it('should leave a namespace with no module rather than inventing one', () => {
    // `db/` has no index, so it matches, lists what is under it, and has
    // nothing to run -- which is the runtime's rule, kept
    const { commands } = resolveCommandTree(commandsDir);
    const db = at(commands, 'db');

    expect(db.module).to.equal(undefined);
    expect(db.desc).to.equal(undefined);
    expect(db.commands.map((c) => c.name)).to.deep.equal(['migrate']);
  });

  it('should recurse as deep as the tree goes', () => {
    const { commands } = resolveCommandTree(commandsDir);
    expect(at(commands, 'db', 'migrate').commands.map((c) => c.name)).to.deep.equal(['down', 'up']);
  });

  it('should describe a package from its manifest rather than its module', () => {
    // a package describes itself in its `package.json`, which is the
    // description the runtime uses -- reading its entry module would mean
    // reading somebody's compiled output to answer a question already answered
    const { commands } = resolveCommandTree(commandsDir);
    const pkg = at(commands, 'routes-pkg');

    expect(pkg.kind).to.equal('package');
    expect(pkg.desc).to.equal('a package that names itself');
  });

  it('should keep an underscore-prefixed entry out of the tree', () => {
    const { commands } = resolveCommandTree(commandsDir);
    const names = commands.map((command) => command.name);

    expect(names).to.not.contain('_helpers');
    expect(names).to.not.contain('_shared');
  });

  it('should report a description it cannot read, with the file it is in', () => {
    const { diagnostics } = resolveCommandTree(commandsDir);

    expect(diagnostics).to.have.lengthOf(1);
    expect(diagnostics[0]!.file).to.equal(join(commandsDir, 'computed.js'));
    expect(diagnostics[0]!.severity).to.equal('warning');
    expect(diagnostics[0]!.message).to.contain('"desc" is computed');
  });

  it('should read no modules at all when facts are off', () => {
    const { commands, diagnostics } = resolveCommandTree(commandsDir, { facts: false });

    expect(diagnostics).to.deep.equal([]);
    expect(at(commands, 'build').desc).to.equal(undefined);
    // the shape is still the shape
    expect(at(commands, 'db', 'migrate', 'up').name).to.equal('up');
  });

  it('should refuse a directory that is itself a package', async () => {
    // the runtime asks `readPackage()` first for an unnamed path, so such a
    // directory is *one* command rather than a directory of them -- and a
    // `commands/` carrying a `"type": "module"` manifest, which is how a
    // package forces ESM on a directory, is one. Walking its routes instead
    // emitted a whole tree where the runtime emits a single command, which is
    // the divergence everything here exists to prevent
    const root = join(__dirname, '../fixtures/pkg-root/commands');

    expect(() => resolveCommandTree(root)).to.throw(/makes it a package/);

    // ...and this is what it would have diverged from: one command, named by
    // the package, with the modules beside it not being commands at all
    const state = (
      await runCommand({
        argv: [],
        schema: { commands: root, completion: false, schema: false, help: false },
      })
    ).state!;
    expect([...state.contexts[0]![Internal].commands.keys()]).to.deep.equal(['everything']);
    expect(
      await main({
        argv: ['everything'],
        schema: { commands: root, completion: false, schema: false, help: false },
      })
    ).to.deep.equal({ ok: true, value: 'one' });
  });

  it('should throw on a directory that is not there', () => {
    expect(() => resolveCommandTree(join(app, 'nope'))).to.throw(/Command directory not found/);
  });

  it('should walk parents before children', () => {
    const { commands } = resolveCommandTree(commandsDir, { facts: false });
    const paths = [...walkTree(commands)].map(({ path }) => path.join(' '));

    expect(paths).to.contain('db');
    expect(paths.indexOf('db')).to.be.lessThan(paths.indexOf('db migrate'));
    expect(paths.indexOf('db migrate')).to.be.lessThan(paths.indexOf('db migrate up'));
  });
});

/**
 * A routed directory's `commands.json`, which the build reads through the
 * runtime's own reader and bakes (SIG-324) -- so an alias or a default it
 * declares routes the same from source and after a build.
 */
describe('a commands.json', () => {
  const manifestApp = resolvePath(__dirname, '../fixtures/discover/routes-manifest/src/commands');

  it("should bake an entry's desc, alias and default, and hidden", () => {
    const { commands } = resolveCommandTree(manifestApp);

    expect(at(commands, 'list')).to.include({ desc: 'List the things' });
    expect(at(commands, 'list').alias).to.deep.equal(['ls']);
    expect(at(commands, 'open')).to.include({ default: true, hidden: true });
    expect(at(commands, 'db').alias).to.deep.equal(['database']);
  });

  it("should keep the lifted desc where an entry has none, and read each level's own file", () => {
    const { commands } = resolveCommandTree(manifestApp);

    // `close` has an entry with nothing it recognizes, so the lift stands
    expect(at(commands, 'close').desc).to.equal('Close things');
    // `db` is described in its parent's file and `migrate` in `db`'s
    expect(at(commands, 'db').desc).to.equal('Database things');
    expect(at(commands, 'db', 'migrate')).to.include({ desc: 'Run migrations' });
    expect(at(commands, 'db', 'migrate').alias).to.deep.equal(['m']);
  });

  it('should not create a command for an entry, and warn about it and what it ignores', () => {
    const { commands, diagnostics } = resolveCommandTree(manifestApp);

    expect(commands.map((command) => command.name)).to.not.contain('gone');
    expect(diagnostics.map((diagnostic) => diagnostic.message)).to.deep.equal([
      '"gone" names no command in this directory, so its entry is ignored and "g" does not route; key it by a file or subdirectory name here, without the extension, or remove it',
      '"aliases" on "close" is not something an entry takes, so it is ignored; an entry takes "desc", "hidden", "alias", "default" and "feature"',
      // each level's own file is checked, not only the root's
      '"seed" names no command in this directory, so its entry is ignored; key it by a file or subdirectory name here, without the extension, or remove it',
    ]);
    expect(diagnostics.every((diagnostic) => diagnostic.severity === 'warning')).to.equal(true);
    expect(diagnostics[0]?.file).to.equal(join(manifestApp, 'commands.json'));
    expect(diagnostics[2]?.file).to.equal(join(manifestApp, 'db', 'commands.json'));
  });

  it("should silence what a module's unreadable desc would have said, when an entry says it", () => {
    // `list.ts` computes its `desc`, which is a warning anywhere else: the
    // entry is what help shows before the module loads, which answers it
    const { diagnostics } = resolveCommandTree(manifestApp);
    expect(diagnostics.filter((diagnostic) => diagnostic.file.endsWith('list.ts'))).to.deep.equal(
      []
    );
  });

  it("should take an entry's desc over a translated one, as prose", () => {
    const dir = tempDir('sigil-tree-manifest-');
    const translatedModule =
      "import { __ } from '@ttylabs/sigil/i18n';\nexport default { desc: __`Build it` };\n";
    writeFileSync(join(dir, 'build.js'), translatedModule);
    writeFileSync(join(dir, 'other.js'), translatedModule);
    writeFileSync(join(dir, 'commands.json'), '{ "build": { "desc": "Built" } }');

    const { commands } = resolveCommandTree(dir);
    // the pair, so a lift that never reads `__` cannot pass it
    expect(at(commands, 'other')).to.include({ desc: 'Build it', descTranslated: true });
    expect(at(commands, 'build').desc).to.equal('Built');
    expect(at(commands, 'build').descTranslated).to.equal(undefined);
  });

  it.each([
    ['not JSON', { 'commands.json': '{ "build": ' }],
    ['the wrong type', { 'commands.json': '{ "build": { "alias": 42 } }' }],
    ['spelled both ways', { 'commands.json': '{}', 'commands.jsonc': '{}' }],
    [
      'two defaults',
      { 'commands.json': '{ "a": { "default": true }, "build": { "default": true } }' },
    ],
  ])("should fail with the runtime's own message for a file that is %s", async (_, files) => {
    const dir = tempDir('sigil-tree-manifest-');
    writeFileSync(join(dir, 'build.js'), 'export default { run() {} };\n');
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(dir, name), text);
    }

    // one reader, so one message: the build has no wording of its own to drift
    let runtime: unknown;
    try {
      await main({ argv: [], schema: { commands: dir }, settings: { errorHandler: false } });
    } catch (e: unknown) {
      runtime = e;
    }
    expect(runtime).toBeInstanceOf(Error);
    expect(() => resolveCommandTree(dir)).to.throw((runtime as Error).message);
  });
});

describe('generating a command tree', () => {
  it('should print a lazy import per command', () => {
    const tree = resolveCommandTree(commandsDir);
    const source = generateCommands(tree, { from: app });

    expect(source).to.contain('export const commands = {');
    expect(source).to.contain('build: {');
    expect(source).to.contain('desc: "build the app"');
    expect(source).to.contain('load: () => import("./commands/build.ts")');
  });

  it('should nest subcommands rather than flattening them', () => {
    const tree = resolveCommandTree(commandsDir);
    const source = generateCommands(tree, { from: app });

    expect(source).to.contain('load: () => import("./commands/db/migrate/up.js")');
    expect(source).to.match(/db: \{[\s\S]*migrate: \{[\s\S]*up: \{/);
  });

  it('should emit no load for a namespace, so nothing is ever imported for it', () => {
    const tree = resolveCommandTree(commandsDir, { facts: false });
    const db = at(tree.commands, 'db');
    const source = generateCommands({ commands: [db], diagnostics: [] }, { from: app });

    expect(source).to.not.contain('import("./commands/db")');
    expect(source).to.contain('migrate');
  });

  it('should emit a hidden flag it read and nothing for one it did not', () => {
    const tree = resolveCommandTree(commandsDir);
    const source = generateCommands(tree, { from: app });

    expect(source).to.match(/secret: \{[^}]*hidden: true/);
    // `computed.js` has a desc it could not read, so it gets neither
    expect(source).to.match(/computed: \{\n    load:/);
  });

  it('should emit the alias and default a placeholder declared, and nothing for one that did not', () => {
    const source = generateCommands(
      {
        commands: [
          {
            alias: ['del', 'rm "quoted"'],
            commands: [],
            default: true,
            desc: 'remove it',
            kind: 'inline',
            module: join(app, 'commands', 'remove.js'),
            name: 'remove',
          },
          {
            commands: [],
            kind: 'inline',
            module: join(app, 'commands', 'plain.js'),
            name: 'plain',
          },
          { alias: [], commands: [], kind: 'inline', name: 'empty' },
        ],
        diagnostics: [],
      },
      { from: app }
    );

    // JSON's quoting, for the reason a description gets it
    expect(source).to.contain('alias: ["del", "rm \\"quoted\\""],');
    expect(source).to.contain('default: true,');
    expect(source).to.match(/plain: \{\n    load:/);
    // an empty list says what absence says, and the runtime reads both as none
    expect(source).to.match(/empty: \{\},/);
  });

  it('should emit the passthrough a placeholder declared, true or false, and nothing for one that did not', () => {
    const source = generateCommands(
      {
        commands: [
          {
            commands: [],
            kind: 'inline',
            module: join(app, 'commands', 'tool.js'),
            name: 'tool',
            passthrough: true,
          },
          { commands: [], kind: 'inline', name: 'off', passthrough: false },
          {
            commands: [],
            kind: 'inline',
            module: join(app, 'commands', 'plain.js'),
            name: 'plain',
          },
        ],
        diagnostics: [],
      },
      { from: app }
    );

    expect(source).to.match(/tool: \{\n    passthrough: true,\n    load:/);
    expect(source).to.contain('off: {\n    passthrough: false,\n  },');
    expect(source).to.match(/plain: \{\n    load:/);
  });

  it('should emit no name, because the key is the name', () => {
    const tree = resolveCommandTree(commandsDir, { facts: false });
    expect(generateCommands(tree, { from: app })).to.not.contain('name:');
  });

  it('should quote a key that is not an identifier', () => {
    // a command name is whatever a file was called, and `my-command` is the
    // ordinary case rather than the exotic one
    const source = generateCommands(
      {
        commands: [
          { commands: [], kind: 'module', module: '/app/commands/my-cmd.js', name: 'my-cmd' },
        ],
        diagnostics: [],
      },
      { from: '/app' }
    );
    expect(source).to.contain('"my-cmd": {');
  });

  it('should keep a package named __proto__ as a key, which no literal spelling otherwise does', () => {
    // `{ __proto__: x }` and `{ "__proto__": x }` both set the prototype and add
    // nothing, so the command was registered nowhere (SIG-634). A walked
    // `__proto__.js` cannot reach this -- a name starting `_` is private -- but a
    // package whose manifest says `__proto__` is a route the runtime registers
    const dir = tempDir('sigil-tree-proto-');
    mkdirSync(join(dir, 'pkg'), { recursive: true });
    writeFileSync(join(dir, 'pkg', 'index.mjs'), "export default { desc: 'a', run() {} };\n");
    writeFileSync(
      join(dir, 'pkg', 'package.json'),
      JSON.stringify({ main: 'index.mjs', name: '__proto__', type: 'module' })
    );

    const commands = evaluate(generateCommands(resolveCommandTree(dir), { from: dir }));

    expect(Object.hasOwn(commands, '__proto__')).to.equal(true);
    expect(typeof commands['__proto__'].load).to.equal('function');
    expect(Object.getPrototypeOf(commands)).to.equal(Object.prototype);
  });

  it('should escape a description rather than trusting it', () => {
    // a description is somebody's prose: a quote, a backslash and a newline
    // are all things it may hold and all things that would break the literal
    const source = generateCommands(
      {
        commands: [
          {
            commands: [],
            desc: 'say "hi"\\ok\nand more',
            kind: 'module',
            module: '/app/commands/a.js',
            name: 'a',
          },
        ],
        diagnostics: [],
      },
      { from: '/app' }
    );

    expect(source).to.contain(String.raw`desc: "say \"hi\"\\ok\nand more"`);
  });

  it('should produce a literal that parses back to the same descriptions', () => {
    // the end-to-end claim, and the only one that matters: what is generated is
    // a schema the runtime reads, and help sees every description without a
    // single module being imported
    const tree = resolveCommandTree(commandsDir);
    const source = generateCommands(tree, { from: app });
    const commands = evaluate(source);

    expect(commands.build.desc).to.equal('build the app');
    expect(commands.db.commands.migrate.commands.up.desc).to.equal('migrate up');
    expect(commands.secret.hidden).to.equal(true);
    expect(typeof commands.build.load).to.equal('function');
  });
});

/** A backtick, named rather than written, since this file is full of templates. */
const BACKTICK = String.fromCharCode(96);

describe('a translated description', () => {
  /** A one-command tree whose description is whatever is handed in. */
  const treeWith = (desc: string, descTranslated?: boolean) => ({
    commands: [
      {
        commands: [],
        desc,
        descTranslated,
        kind: 'module' as const,
        module: '/app/commands/a.js',
        name: 'a',
      },
    ],
    diagnostics: [],
  });

  it('should print a thunk over the tag rather than the string', () => {
    // the catalog is loaded after this module is evaluated, so a string here
    // would bake the English in -- which is the whole of why `Command.desc`
    // takes a function
    const source = generateCommands(treeWith('build the app', true), { from: '/app' });

    expect(source).to.contain('desc: () => __`build the app`');
    expect(source).to.contain('import { __ } from "@ttylabs/sigil/i18n";');
  });

  it('should import the tag from wherever the runtime is', () => {
    const source = generateCommands(treeWith('build the app', true), {
      from: '/app',
      runtime: '@scope/runtime',
    });

    expect(source).to.contain('import { __ } from "@scope/runtime/i18n";');
  });

  it('should import nothing when no description in the tree is a key', () => {
    // a tree that names no tag should not name a module it never reads
    const source = generateCommands(treeWith('build the app'), { from: '/app' });

    expect(source).to.contain('desc: "build the app"');
    expect(source).to.not.contain('i18n');
  });

  it('should import the tag for a key nested any distance down', () => {
    const source = generateCommands(
      {
        commands: [
          {
            commands: [
              {
                commands: [],
                desc: 'migrate up',
                descTranslated: true,
                kind: 'module',
                module: '/app/commands/db/up.js',
                name: 'up',
              },
            ],
            kind: 'directory',
            name: 'db',
          },
        ],
        diagnostics: [],
      },
      { from: '/app' }
    );

    expect(source).to.contain('import { __ } from "@ttylabs/sigil/i18n";');
  });

  it('should emit a key that cooks back to the key it was lifted from', () => {
    // the property rather than a spelling, because what matters is exactness:
    // the tag looks the *cooked* string up, so a key that did not round trip
    // through the emitter would be a key no catalog has. A backtick would end
    // the template, a `${` would open an interpolation, and a backslash would
    // consume whatever came after it
    const keys = [
      'plain',
      'a ' + BACKTICK + ' tick',
      'a ${slot}',
      'a \\ slash',
      'two\nlines',
      'a {0} brace',
      'a \r carriage return',
      'a \u2028 line separator',
    ];

    for (const key of keys) {
      const source = generateCommands(treeWith(key, true), { from: '/app' });

      // the import is dropped rather than resolved, because `new Function`
      // cannot have one -- and the tag is handed in, so what is measured is
      // what the emitted template cooks to
      const body = source.replace(/^import .*\n/, '').replace('export const', 'const');
      // eslint-disable-next-line no-new-func
      const cooked = new Function('__', `${body}\nreturn commands.a.desc();`)(
        (parts: readonly string[]) => parts.join('')
      ) as string;

      expect(cooked, JSON.stringify(key)).to.equal(key);
    }
  });

  it('should quote a description with the one quote(), which escapes what JSON leaves raw', () => {
    // SIG-353: this file and the template emitter each had a `quote()`, escaping
    // two different sets. JSON leaves DEL, the C1 controls and the two line
    // separators raw; V8 counts a separator as a line break, so a raw one moves
    // every line number after it. Built from code points so that no editor and
    // no tool between here and the file can turn the escape into the character
    const raw = [0x7f, 0x85, 0x9f, 0x2028, 0x2029].map((point) => String.fromCharCode(point));
    const prose = `a "quoted" \\ ${raw.join(' ')} \t\n end`;
    const source = generateCommands(treeWith(prose, false), { from: '/app' });

    for (const char of raw) {
      expect(source.includes(char), JSON.stringify(char)).toBe(false);
    }
    // eslint-disable-next-line no-new-func
    const desc = new Function(
      `${source.replace('export const', 'const')}\nreturn commands.a.desc;`
    )();
    expect(desc).toBe(prose);
  });

  it('should escape a control character in a translated key, as the untranslated path does', () => {
    // SIG-353: `quote()` escaped ESC, DEL and the C1 controls in a plain
    // description while `backtick()` wrote them raw into the module for a
    // translated one. Built from code points so that no tool between here and
    // the file turns an escape into the character
    const raw = [0x1b, 0x7f, 0x85, 0x2028, 0x2029].map((point) => String.fromCharCode(point));
    const key = `a ${raw.join(' b ')} \t end`;
    const source = generateCommands(treeWith(key, true), { from: '/app' });

    for (const char of raw) {
      expect(source.includes(char), JSON.stringify(char)).toBe(false);
    }
    // and the key the tag looks up is the one lifted, which is what the escape
    // has to keep: `__` reads the cooked quasis, and `\uXXXX` cooks back
    const body = source.replace(/^import .*\n/, '').replace('export const', 'const');
    // eslint-disable-next-line no-new-func
    const cooked = new Function('__', `${body}\nreturn commands.a.desc();`)(
      (parts: readonly string[]) => parts.join('')
    ) as string;
    expect(cooked).toBe(key);
  });

  it('should not leave a raw backtick in the template it printed', () => {
    // the round trip above is the claim; this is the one spelling worth
    // pinning, because an unescaped backtick is a syntax error rather than a
    // wrong string and `new Function` would report it as one either way
    const source = generateCommands(treeWith('a ' + BACKTICK + ' tick', true), { from: '/app' });

    expect(source).to.contain('\\' + BACKTICK);
  });
});

describe('the generated executable', () => {
  /** A one-command tree, so the entry has something to bake. */
  const tree = {
    commands: [{ commands: [], kind: 'module' as const, module: '/app/commands/a.js', name: 'a' }],
    diagnostics: [],
  };

  it('should bake the locale the config named as the bottom of the chain', () => {
    // the runtime cannot read `sigil.json` -- reading a file at startup is what
    // `Schema.locales` being a map rather than a directory convention exists to
    // avoid -- so the build is the only thing that can carry it across
    const source = generateBin({
      defaultLocale: 'de',
      from: '/app/out',
      schemaModule: '/app/src/index.ts',
      tree,
    });

    expect(source).to.contain('defaultLocale: schema.defaultLocale ?? "de"');
  });

  it('should import the tag from the runtime it imports `main` from', () => {
    // the entry names one runtime, so the tag has to come from the same place:
    // a tree printed against the default would import `@ttylabs/sigil/i18n`
    // into a module whose `main` came from somewhere else
    const source = generateBin({
      from: '/app/out',
      runtime: '@scope/runtime',
      schemaModule: '/app/src/index.ts',
      tree: {
        commands: [
          {
            commands: [],
            desc: 'build the app',
            descTranslated: true,
            kind: 'module',
            module: '/app/commands/a.js',
            name: 'a',
          },
        ],
        diagnostics: [],
      },
    });

    expect(source).to.contain('import { CLIError, errorHandler, main } from "@scope/runtime";');
    expect(source).to.contain('import { __ } from "@scope/runtime/i18n";');
  });

  /**
   * The startup chain both forms share: the export resolved and awaited, then
   * handed to `main()`, with only the schema's own failure rendered here.
   */
  const startup = [
    'Promise.resolve()',
    "  .then(() => (typeof declared === 'function' ? declared() : declared))",
    '  .then(compose)',
    '  .then(',
    '    (schema) => main({ schema }),',
    '    (err) => errorHandler(err, { crashes: "message" }),',
    '  )',
  ].join('\n');

  it('should await the schema export, function or Promise, and render its failure', () => {
    // SIG-353: `declared()` was spread unawaited, so an `async` schema was a
    // Promise and the built app had no name, description or options -- and a
    // Promise exported outright, or a function that threw, was no better. The
    // two-argument `.then()` is what keeps a rejection `main()` was asked to
    // make (`errorHandler: false`) away from the handler meant for the schema
    const source = generateBin({ from: '/app/out', schemaModule: '/app/src/index.ts', tree });

    expect(source).to.contain('import { CLIError, errorHandler, main } from "@ttylabs/sigil";');
    expect(source).to.contain(`\nawait ${startup};\n`);
    // the spread is its own step, before the last `.then()`: inside that one's
    // fulfilment handler a getter that throws escapes the handler beside it
    expect(source).to.contain(
      [
        'function compose(schema) {',
        "  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {",
        `    throw new CLIError(${JSON.stringify(`This app's entry exports no schema: ${SCHEMA_EXPORT}.`)});`,
        '  }',
        '  return {',
        '    ...schema,',
        '    commands,',
        '    settings: bake(schema.settings),',
        `    [Symbol.for('@ttylabs/sigil.builtCrashes')]: "message",`,
        '  };',
        '}',
      ].join('\n')
    );
  });

  it('should await it inside the function in the CommonJS form, where module scope cannot', () => {
    // rolldown refuses a top-level `await` in a `cjs` bundle, so the whole chain
    // -- the schema's resolution with it -- goes inside the async IIFE
    const source = generateBin({
      from: '/app/out',
      schemaModule: '/app/src/index.ts',
      tree,
      wrap: true,
    });

    expect(source).to.contain(`\nvoid (async () => {\n  await ${startup};\n})();\n`);
    // every `await` in the module is inside that function
    expect(source.slice(0, source.indexOf('void (async () => {'))).to.not.contain('await ');
  });

  it('should bake a generic crash line, and let the config bake the stack instead', () => {
    // the one thing that tells a built app from the source it came from is that
    // the build said so (SIG-602): `message` unless `crashes` in `sigil.json` says
    // otherwise, and baked beneath the schema's own `settings.crashes`
    const built = generateBin({ from: '/app/out', schemaModule: '/app/src/index.ts', tree });
    const stack = generateBin({
      crashes: 'stack',
      from: '/app/out',
      schemaModule: '/app/src/index.ts',
      tree,
    });

    expect(built).to.contain(
      'value: settings.crashes === undefined ? "message" : settings.crashes,'
    );
    expect(built).to.contain('errorHandler(err, { crashes: "message" })');
    expect(stack).to.contain('value: settings.crashes === undefined ? "stack" : settings.crashes,');
    expect(stack).to.contain('errorHandler(err, { crashes: "stack" })');
    expect(stack).to.not.contain('"message"');
  });

  it('should bake no locale when the config named none', () => {
    const source = generateBin({ from: '/app/out', schemaModule: '/app/src/index.ts', tree });

    expect(source).to.not.contain('defaultLocale');
  });

  it('should bake the version and the locale after `commands`, as fallbacks for the schema', () => {
    // `commands` is the one property the build knows better than the app, so it
    // is written unconditionally; the version and the locale only fill in what
    // the spread did not carry, which is what makes a stated value the app's
    // own (SIG-536). The version is replaced unless it is a string, because a
    // function is the spelling that reads a path a bundle moves
    const source = generateBin({
      defaultLocale: 'de',
      from: '/app/out',
      schemaModule: '/app/src/index.ts',
      tree,
      version: '1.2.3',
    });

    expect(source).to.contain(
      [
        '    ...schema,',
        '    commands,',
        '    settings: bake(schema.settings),',
        `    [Symbol.for('@ttylabs/sigil.builtCrashes')]: "message",`,
        `    version: typeof schema.version === 'string' ? schema.version : "1.2.3",`,
        '    defaultLocale: schema.defaultLocale ?? "de",',
      ].join('\n')
    );
  });
});

describe('an import specifier', () => {
  it('should be relative with an explicit ./', () => {
    // a bare `commands/build.js` is a package specifier to every resolver
    // there is, so it would be looked for in node_modules
    expect(specifier('/app', '/app/commands/build.js')).to.equal('./commands/build.js');
  });

  it('should reach upwards when it has to', () => {
    expect(specifier('/app/out', '/app/commands/build.js')).to.equal('../commands/build.js');
  });

  it('should use forward slashes whatever the platform separator is', () => {
    // a backslash in a specifier is an escape rather than a separator, so a
    // Windows build would emit `import("./commands\build.js")` and fail at run
    // time on the machine that produced it
    const written = specifier(commandsDir, join(commandsDir, 'db', 'migrate', 'up.js'));
    expect(written).to.equal('./db/migrate/up.js');
    expect(written).to.not.contain('\\');
  });
});

/**
 * A built app, end to end: the tree resolved, printed, written, imported, and
 * parsed against.
 *
 * Everything above this reads source or prints it. This is the only place that
 * asserts what the output *does*, which is the claim the whole ticket rests on
 * -- a generated tree routes the way the directory it came from did, and help
 * has every description without importing a thing.
 */
describe('a generated tree at run time', () => {
  const out = join(app, 'out');
  const file = join(out, 'commands.mjs');

  /** Writes the fixture app's tree out and imports it. */
  async function build(): Promise<Record<string, AnyCommand>> {
    const tree = resolveCommandTree(commandsDir);
    mkdirSync(out, { recursive: true });
    writeFileSync(file, generateCommands(tree, { from: out }), 'utf-8');

    // a cache buster, so a rebuilt tree is the one that gets imported rather
    // than whatever the ESM loader is still holding from the last run
    const mod = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
    return mod.commands as Record<string, AnyCommand>;
  }

  it('should dispatch a command as deep as the tree goes', async () => {
    const commands = await build();
    expect(
      await main({ argv: ['db', 'migrate', 'up'], schema: { commands, help: false } })
    ).to.deep.equal({ ok: true, value: 'up' });
  });

  it("should dispatch a subdirectory's own index module", async () => {
    const commands = await build();
    expect(await main({ argv: ['config'], schema: { commands, help: false } })).to.deep.equal({
      ok: true,
      value: 'configured',
    });
  });

  it('should dispatch a TypeScript command module', async () => {
    const commands = await build();
    expect(await main({ argv: ['build'], schema: { commands, help: false } })).to.deep.equal({
      ok: true,
      value: 'built',
    });
  });

  it('should describe every command without importing one', async () => {
    // the whole point: `--help` over a routes tree used to list sixty commands
    // by name alone, because a description lives inside a module and reading it
    // means importing it
    const commands = await build();
    const state = (await runCommand({ argv: [], schema: { commands, help: false } })).state!;
    const registry = state.contexts[0]![Internal].commands;

    expect(registry.find('build')?.desc).to.equal('build the app');
    expect(registry.find('config')?.desc).to.equal('configure the app');
    expect(registry.find('routes-pkg')?.desc).to.equal('a package that names itself');
    expect(registry.find('secret')?.hidden).to.equal(true);

    // ...and nothing was loaded to learn any of it
    for (const command of registry.values()) {
      expect(command[Internal].loaded, `${command.name} was loaded`).to.equal(false);
    }
  });

  it('should leave a command whose description it could not read undescribed', async () => {
    // exactly where an unbundled one is: described once its module loads, and
    // the build said so at the time
    const commands = await build();
    const state = (await runCommand({ argv: [], schema: { commands, help: false } })).state!;

    expect(state.contexts[0]![Internal].commands.find('computed')?.desc).to.equal(undefined);
    expect(await main({ argv: ['computed'], schema: { commands, help: false } })).to.deep.equal({
      ok: true,
      value: 'computed',
    });
  });

  it('should not route an underscore-prefixed module', async () => {
    const commands = await build();
    await expect(
      main({
        argv: ['_helpers'],
        schema: { commands, help: false },
        settings: { errorHandler: false },
      })
    ).rejects.toThrow('Unexpected argument "_helpers"');
  });
});

/**
 * A route is named by the file system, and the build reads it through the
 * runtime's own rules (SIG-389): a name a command name string would read --
 * whitespace, `,`, a leading `!`, `@`, `<` or `[` -- is refused with the
 * runtime's message rather than baked, and a scoped package registers as the
 * name after its scope. A built app that registered what the source run
 * refuses is the divergence `@ttylabs/sigil/internal/routes` exists to prevent.
 */
describe('resolving a tree whose names are the file system’s', () => {
  /** A directory holding the given files. */
  function tree(files: Record<string, string>): string {
    const dir = tempDir('sigil-tree-names-');
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    return dir;
  }

  const mod = "export default { desc: 'a module', run() {} };\n";
  const scoped = {
    'pkg/index.mjs': mod,
    'pkg/package.json': JSON.stringify({ main: 'index.mjs', name: '@acme/deploy', type: 'module' }),
  };

  it.each([
    ['my cmd.mjs', /Cannot route the file "my cmd\.mjs" in .*contains whitespace/],
    ['!secret.mjs', /Cannot route the file "!secret\.mjs" in .*starts with "!"/],
    ['[id].mjs', /Cannot route the file "\[id\]\.mjs" in .*starts with "\["/],
    ['a,b.mjs', /Cannot route the file "a,b\.mjs" in .*contains a ","/],
    ['@x.mjs', /Cannot route the file "@x\.mjs" in .*starts with "@"/],
  ])(
    'should refuse the file %j as the runtime does, naming commands.json',
    async (name, message) => {
      const dir = tree({ [name]: mod });

      expect(() => resolveCommandTree(dir)).toThrow(message);
      expect(() => resolveCommandTree(dir)).toThrow(/commands\.json beside it/);
      // the same words from the runtime, because one function says them
      await expect(
        main({ argv: [], schema: { commands: dir }, settings: { errorHandler: false } })
      ).rejects.toThrow(message);
    }
  );

  // a name with a control character in it cannot be made on Windows
  it.skipIf(process.platform === 'win32')(
    'should refuse a control or format character in a file name as the runtime does (SIG-662)',
    async () => {
      const dir = tree({
        [`a${String.fromCharCode(0x1b)}${String.fromCodePoint(0x202e)}b.mjs`]: mod,
      });
      const message =
        /Cannot route the file "a\\x1B\\u\{202E\}b\.mjs" in .*contains a control or format/;

      expect(() => resolveCommandTree(dir)).toThrow(message);
      await expect(
        main({ argv: [], schema: { commands: dir }, settings: { errorHandler: false } })
      ).rejects.toThrow(message);
    }
  );

  it('should refuse a control or format character in a commands.json alias as the runtime does (SIG-673)', async () => {
    // JSON can say it without a file system being able to, so this runs everywhere
    const dir = tree({
      'build.mjs': mod,
      'commands.json': JSON.stringify({
        build: { alias: [`a${String.fromCharCode(0x1b)}${String.fromCodePoint(0x202e)}b`] },
      }),
    });
    const message =
      /Invalid alias "a\\x1B\\u\{202E\}b" for "build" in .*commands\.json: it contains a control or format/;

    expect(() => resolveCommandTree(dir)).toThrow(message);
    await expect(
      main({ argv: [], schema: { commands: dir }, settings: { errorHandler: false } })
    ).rejects.toThrow(message);
  });

  it.each([
    ['whitespace', 'a b', /it contains whitespace/],
    ['a comma', 'a,b', /it contains a ","/],
    ['a slash', 'a/b', /it contains a "\/"/],
    ['a leading <', '<x>', /it starts with "<"/],
    ['a leading [', '[x]', /it starts with "\["/],
    ['a leading !', '!x', /it starts with "!"/],
    ['a leading @', '@x', /it starts with "@"/],
    ['an empty alias', '', /it is empty/],
  ])(
    'should refuse a commands.json alias holding %s as the runtime does (SIG-679)',
    async (_what, alias, reason) => {
      const dir = tree({
        'build.mjs': mod,
        'commands.json': JSON.stringify({ build: { alias: [alias] } }),
      });
      const message = new RegExp(
        `Invalid alias "${alias.replace(/[[\]/]/g, '\\$&')}" for "build" in .*commands\\.json: ${reason.source}`
      );

      expect(() => resolveCommandTree(dir)).toThrow(message);
      await expect(
        main({ argv: [], schema: { commands: dir }, settings: { errorHandler: false } })
      ).rejects.toThrow(message);
    }
  );

  it('should let a commands.json alias hold a joiner or a blank character, as the runtime does (SIG-673)', async () => {
    for (const code of [0x200c, 0x200d, 0x3164]) {
      const alias = `a${String.fromCodePoint(code)}b`;
      const dir = tree({
        'build.mjs': mod,
        'commands.json': JSON.stringify({ build: { alias: [alias] } }),
      });

      expect(at(resolveCommandTree(dir).commands, 'build').alias, `${code}`).toEqual([alias]);
      const result = await runCommand({
        argv: [alias],
        schema: { commands: dir },
        settings: { errorHandler: false },
      });
      expect(result.state?.cmd?.name, `${code}`).toBe('build');
    }
  });

  it('should refuse `my cmd.mjs` beside `my.mjs`, which used to be one command', () => {
    const dir = tree({ 'my cmd.mjs': mod, 'my.mjs': mod });
    expect(() => resolveCommandTree(dir)).toThrow(/Cannot route the file "my cmd\.mjs"/);
  });

  it('should refuse a directory named with a space, a level down', () => {
    const dir = tree({ 'db/my dir/index.mjs': mod, 'db/index.mjs': mod });
    expect(() => resolveCommandTree(dir)).toThrow(/Cannot route the directory "my dir" in /);
  });

  it('should name a scoped package by what follows its scope, as the runtime does', async () => {
    const dir = tree(scoped);
    const { commands } = resolveCommandTree(dir, { facts: false });
    expect(commands.map((command) => command.name)).to.deep.equal(['deploy']);

    const state = (
      await runCommand({
        argv: [],
        schema: { commands: dir, completion: false, schema: false, help: false },
      })
    ).state!;
    expect([...state.contexts[0]![Internal].commands.keys()]).to.deep.equal(['deploy']);
  });

  it.each(['@acme/my pkg', 'my pkg', '@acme/', '@acme', 'a/b', '!x'])(
    'should refuse the package name %j, naming the package',
    (name) => {
      const dir = tree({
        'pkg/index.mjs': mod,
        'pkg/package.json': JSON.stringify({ main: 'index.mjs', name }),
      });
      expect(() => resolveCommandTree(dir)).toThrow(
        /Cannot route the package ".*pkg" \(its package\.json name is/
      );
    }
  );

  it('should refuse a package whose manifest name is not a string, as the runtime does', async () => {
    // the build never builds a command for a walked route, so `{ "name": 42 }` was baked
    // as the key `42` and the built app answered a command source could not start
    const dir = tree({
      'pkg/index.mjs': mod,
      'pkg/package.json': JSON.stringify({ main: 'index.mjs', name: 42 }),
    });
    const message =
      /Cannot route the package ".*pkg": its package\.json name is 42, which is not a string/;

    expect(() => resolveCommandTree(dir)).toThrow(message);
    await expect(
      main({ argv: [], schema: { commands: dir }, settings: { errorHandler: false } })
    ).rejects.toThrow(message);
  });

  it.each(['null', '42'])(
    'should refuse a `.js` package whose manifest name is %s, which Node refuses and the build baked',
    async (json) => {
      const dir = tree({
        'pkg/index.js': mod,
        'pkg/package.json': `{ "main": "index.js", "name": ${json}, "type": "module" }`,
      });
      const message =
        /Cannot route the package ".*pkg": its package\.json name is .*, which is not a string/;

      expect(() => resolveCommandTree(dir)).toThrow(message);
      await expect(
        main({ argv: [], schema: { commands: dir }, settings: { errorHandler: false } })
      ).rejects.toThrow(message);
    }
  );

  it('should leave a control character in a refused name inert, in the build as in the runtime', async () => {
    const dir = tree({
      'pkg/index.mjs': mod,
      'pkg/package.json': JSON.stringify({ main: 'index.mjs', name: 'a b\x1b]0;PWNED\x07' }),
    });
    const message = 'a b\\x1B]0;PWNED\\x07';

    expect(() => resolveCommandTree(dir)).toThrow(message);
    let built = '';
    try {
      resolveCommandTree(dir);
    } catch (err) {
      built = (err as Error).message;
    }
    // the newlines before the owner path and the guide line a coded error carries are
    // its own, so what is held to the rule is the message less what `diagnostic()` added
    expect((splitDiagnostic(built)?.sentence ?? built).match(/\p{Cc}/u)).toBeNull();
    await expect(
      main({ argv: [], schema: { commands: dir }, settings: { errorHandler: false } })
    ).rejects.toThrow(message);
  });

  it('should collide on the name that registers, as the runtime does', () => {
    const dir = tree({
      'deploy.mjs': mod,
      ...Object.fromEntries(
        Object.entries(scoped).map(([name, text]) => [`ship-it/${name.split('/')[1]}`, text])
      ),
    });
    expect(() => resolveCommandTree(dir)).toThrow(
      /both declare a "deploy" command: "deploy\.mjs" and "ship-it"/
    );
  });

  it('should still hide and alias a route a commands.json describes', () => {
    const dir = tree({
      'commands.json': JSON.stringify({ secret: { hidden: true }, ship: { alias: ['s'] } }),
      'secret.mjs': mod,
      'ship.mjs': mod,
    });
    const { commands } = resolveCommandTree(dir, { facts: false });
    expect(at(commands, 'secret').hidden).to.equal(true);
    expect(at(commands, 'ship').alias).to.deep.equal(['s']);
  });
});

/**
 * Reads a generated module back, without writing it to disk.
 *
 * The `import()` calls are never reached -- nothing here calls a `load` -- so
 * the specifiers do not have to resolve for the literal to be read.
 *
 * @param source - The generated source.
 * @returns The exported tree.
 */
function evaluate(source: string): Record<string, any> {
  const body = `${source}\nreturn commands;`;
  // eslint-disable-next-line no-new-func
  return new Function(body.replace('export const', 'const'))();
}
