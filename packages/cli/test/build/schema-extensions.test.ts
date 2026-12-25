import { parseModule } from '../../src/build/parse-module.ts';
import {
  checkRelativeExtensions,
  commandExtensionsIn,
  extensionsIn,
  isRelativeExtensionPath,
  readCommandExtensions,
  settledKey,
  readSchemaExtensions,
} from '../../src/build/schema-extensions.ts';
import { resolveCommandTree } from '../../src/build/tree.ts';
import { tempDir } from '../temp.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Reading a schema's `extensions` off source, and warning about a relative path in it
 * (SIG-1015).
 *
 * A warning is only worth having if it never fires on correct code, so the weight is on
 * what is **not** reported: a computed path, a package name beside a `baseDir`, an entry
 * a later spread may have replaced, a schema that is changed after it is declared.
 */

/** Reads `source` as a module and returns what it says about `extensions`. */
function read(source: string, name?: string): ReturnType<typeof extensionsIn> {
  return extensionsIn(parseModule('index.ts', source), name === undefined ? {} : { export: name });
}

/** A summary of the entries, which is what most of the tests compare. */
function summary(source: string): unknown {
  const found = read(source);
  return found?.entries.map((entry) => [entry.key, entry.literal, entry.value]);
}

/** An app on disk with a schema module and whatever else is given. */
function appOf(
  files: Record<string, string>,
  entry = 'index.ts'
): Parameters<typeof checkRelativeExtensions>[0] {
  const root = tempDir('sigil-schema-extensions-');
  for (const [name, source] of Object.entries(files)) {
    mkdirSync(join(root, name, '..'), { recursive: true });
    writeFileSync(join(root, name), source);
  }
  return {
    entry: join(root, entry),
    manifest: { dependencies: ['@ttylabs/sigil'], path: join(root, 'package.json') },
    root,
  };
}

/** The warnings for a schema module, as the lines they name. */
function warned(source: string): string[] {
  return checkRelativeExtensions(appOf({ 'index.ts': source }), []).map(
    (d) => `${d.line}:${d.column} ${d.message.split(' ')[1]}`
  );
}

describe('isRelativeExtensionPath()', () => {
  it.each(['./a', '../a', '.\\a', '..\\a', '.', '..', './', '../x/y.mjs'])(
    'should call %j relative',
    (path) => {
      expect(isRelativeExtensionPath(path)).toBe(true);
    }
  );

  it.each([
    // a bare word is a package name under SIG-999's rule, and a relative path under
    // the loader's current one: a warning right under both says nothing about it
    'extensions/shout.mjs',
    'shout',
    '@acme/greeter',
    '/abs/path',
    'C:\\abs',
    '.hidden',
    '..hidden',
    '.config/x',
    '',
  ])('should not call %j relative', (path) => {
    expect(isRelativeExtensionPath(path)).toBe(false);
  });
});

describe('reading the map', () => {
  it('should read a string and an object with a path, in the order the object lists them', () => {
    expect(
      summary(`export default {
        extensions: {
          shout: './extensions/shout.mjs',
          greeter: { path: '../greeter', desc: 'Greet' },
        },
      };`)
    ).toEqual([
      ['shout', true, './extensions/shout.mjs'],
      ['greeter', true, { path: '../greeter' }],
    ]);
  });

  it('should read the position of the entry', () => {
    const found = read(`export default {
  extensions: {
    shout: './x',
  },
};`);

    expect(found?.entries.map((entry) => [entry.line, entry.column])).toEqual([[3, 5]]);
    expect(found?.complete).toBe(true);
  });

  it('should read a quoted key, a string key and a template without substitutions', () => {
    expect(
      summary(
        "export default { extensions: { 'a-b': `./one`, ['c']: { path: `./two` } } satisfies X };"
      )
    ).toEqual([
      ['a-b', true, './one'],
      ['c', true, { path: './two' }],
    ]);
  });

  it('should look through parentheses and type assertions', () => {
    expect(
      summary(
        "export default { extensions: ({ a: ('./x' as string), b: { path: ('./y' as const) } }) as E };"
      )
    ).toEqual([
      ['a', true, './x'],
      ['b', true, { path: './y' }],
    ]);
  });

  it('should give the node of the value as written', () => {
    const found = read("export default { extensions: { a: './x' } };");

    expect(found?.entries[0]?.node.type).toBe('Literal');
  });

  it('should follow a const the default export names', () => {
    expect(summary(`const schema = { extensions: { a: './x' } };\nexport default schema;`)).toEqual(
      [['a', true, './x']]
    );
  });

  it('should read a spread of a literal as what it holds', () => {
    expect(summary("export default { extensions: { ...{ a: './x' }, b: './y' } };")).toEqual([
      ['a', true, './x'],
      ['b', true, './y'],
    ]);
  });

  it('should read the last of a key written twice, listed where it first was', () => {
    expect(summary("export default { extensions: { a: './one', b: '/b', a: './two' } };")).toEqual([
      ['a', true, './two'],
      ['b', true, '/b'],
    ]);
  });

  it('should have nothing to say about a schema with no extensions', () => {
    expect(read("export default { name: 'a' };")).toBeUndefined();
  });

  it('should have nothing to say about a schema that is not a literal', () => {
    expect(read('export default makeSchema();')).toBeUndefined();
    expect(read("export default defineSchema({ extensions: { a: './x' } });")).toBeUndefined();
  });

  it('should not read a schema something else is done to afterwards', () => {
    expect(
      read(`const schema = { extensions: { a: './x' } };
schema.extensions = { a: '/abs' };
export default schema;`)
    ).toBeUndefined();
  });
});

describe('what the object really says', () => {
  it.each(['1: abs', '1.0: abs', '0x1: abs'])(
    'should read a key a number is also spelled as once, and the last spelling wins: %s',
    (later) => {
      const found = read(`export default { extensions: { '1': './x', ${later} } };`);

      expect(found?.entries.map((entry) => [entry.key, entry.literal])).toEqual([['1', false]]);
      expect(found?.complete).toBe(true);
    }
  );

  it('should read a number written last as what runs, which can be the relative one', () => {
    expect(summary("export default { extensions: { '1': '/abs', 1: './one' } };")).toEqual([
      ['1', true, './one'],
    ]);
  });

  it('should list a numeric key as the key it is', () => {
    expect(summary("export default { extensions: { 1: './x', 2.0: { path: './y' } } };")).toEqual([
      ['1', true, './x'],
      ['2', true, { path: './y' }],
    ]);
  });

  // SIG-1034: `carries()` and `lacksKey()` compared a key with `propertyKey()`, which a number is not
  // one of, so a spread that sets `'1'` was a spread that could not
  it.each(['1', '1.0', '0x1', '0b1', '1n', '1_0e-1'])(
    'should not call an entry a spread of a conditional replaces literal, when it sets %s',
    (spelled) => {
      const found = read(
        `export default { extensions: { '1': './x', ...(on ? { ${spelled}: '/abs' } : {}) } };`
      );

      expect(found?.entries.map((entry) => [entry.key, entry.literal])).toEqual([['1', false]]);
      // and a spread that is not a literal may add others
      expect(found?.complete).toBe(false);
    }
  );

  it('should not call an entry a spread of a name replaces literal, when the name holds the number', () => {
    // the const is written to, so it is not resolved and the spread stays a spread of a name,
    // which is asked whether it visibly holds no such key -- and a number is one (SIG-1510)
    const found = read(`const extra = { 1: '/abs' };
extra.other = 'x';
export default { extensions: { '1': './x', ...extra } };`);

    expect(found?.entries.map((entry) => [entry.key, entry.literal])).toEqual([['1', false]]);
  });

  it('should read the number a spread of a const writes over the entry (SIG-1510)', () => {
    expect(
      summary(
        "const extra = { 1: './y' }; export default { extensions: { '1': './x', ...extra } };"
      )
    ).toEqual([['1', true, './y']]);
  });

  it('should still read an entry a spread of a number cannot replace as literal', () => {
    expect(
      summary("export default { extensions: { '1': './x', ...(on ? { 2: '/abs' } : {}) } };")
    ).toEqual([['1', true, './x']]);
  });

  it('should not take __proto__: value for a key, which sets the prototype', () => {
    const found = read("export default { extensions: { __proto__: './x.mjs', b: './y' } };");

    expect(found?.entries.map((entry) => entry.key)).toEqual(['b']);
    expect(found?.complete).toBe(false);
  });

  it('should take a shorthand __proto__ for the key it is', () => {
    const found = read("const __proto__ = './x'; export default { extensions: { __proto__ } };");

    expect(found?.entries.map((entry) => entry.key)).toEqual(['__proto__']);
  });

  it('should put the position at the spelling that runs', () => {
    const found = read(`export default { extensions: {
  shout: resolve('y'),

  shout: './x.mjs',
} };`);

    expect(found?.entries.map((entry) => [entry.key, entry.literal, entry.line])).toEqual([
      ['shout', true, 4],
    ]);
  });

  it('should read an exported const called schema where there is no default export', () => {
    expect(summary("export const schema = { extensions: { a: './x' } };")).toEqual([
      ['a', true, './x'],
    ]);
  });

  it.each([
    "const schema = { extensions: { a: './x' } };\nexport { schema };",
    "const local = { extensions: { a: './x' } };\nexport { local as schema };",
  ])('should read a schema exported by name: %s', (source) => {
    expect(summary(source)).toEqual([['a', true, './x']]);
  });

  it.each([
    "export const schema = { extensions: { a: './x' } };\nschema.extensions = { a: abs };",
    "const schema = { extensions: { a: './x' } };\nschema.extensions = { a: abs };\nexport { schema };",
    "const local = { extensions: { a: './x' } };\nlocal.extensions = { a: abs };\nexport { local as schema };",
  ])('should not read a schema export something else is done to: %s', (source) => {
    expect(read(source)).toBeUndefined();
  });

  it('should read only the export it is asked for', () => {
    // a module a walk followed into may export `schema` beside the one in use
    const source =
      "export default { extensions: { a: './d' } };\nexport const schema = { extensions: { a: './s' } };";

    expect(read(source, 'default')?.entries.map((entry) => entry.value)).toEqual(['./d']);
    expect(read(source, 'schema')?.entries.map((entry) => entry.value)).toEqual(['./s']);
    expect(read(source, 'other')).toBeUndefined();
    expect(read("export const schema = { extensions: { a: './x' } };", 'default')).toBeUndefined();
  });

  it('should read a named export under the name it is exported as', () => {
    expect(
      read("const local = { extensions: { a: './x' } };\nexport { local as real };")
    ).toBeUndefined();
    expect(
      read(
        "const local = { extensions: { a: './x' } };\nexport { local as real };",
        'real'
      )?.entries.map((entry) => entry.value)
    ).toEqual(['./x']);
  });

  it.each([
    "export * as default from './real.ts';\nexport const schema = { extensions: { a: './x' } };",
    "const d = {};\nexport { d as 'default' };\nexport const schema = { extensions: { a: './x' } };",
  ])('should leave the schema export alone where a default export wins: %s', (source) => {
    expect(read(source)).toBeUndefined();
  });

  it('should leave the schema export alone where a default export wins', () => {
    expect(
      read("export const schema = { extensions: { a: './x' } };\nexport default makeSchema();")
    ).toBeUndefined();
  });
});

describe('what is computed', () => {
  it.each([
    ['a call', 'resolve("x")'],
    ['a name', 'where'],
    ['a template with a substitution', '`./${name}`'],
    ['a concatenation', "'./' + name"],
    ['a member', 'paths.shout'],
  ])('should call %s computed', (_, value) => {
    expect(summary(`export default { extensions: { a: ${value} } };`)).toEqual([
      ['a', false, undefined],
    ]);
  });

  it('should call an object whose path is computed computed', () => {
    expect(summary("export default { extensions: { a: { path: where, desc: 'x' } } };")).toEqual([
      ['a', false, undefined],
    ]);
  });

  it('should call an object with no path computed rather than guess', () => {
    expect(summary("export default { extensions: { a: { desc: 'x' } } };")).toEqual([
      ['a', false, undefined],
    ]);
  });

  it('should call an object a spread may have given a path computed', () => {
    expect(summary("export default { extensions: { a: { path: './x', ...more } } };")).toEqual([
      ['a', false, undefined],
    ]);
  });

  it('should call an entry a later spread may have replaced computed', () => {
    const found = read("export default { extensions: { a: './x', ...installedExtensions(dir) } };");

    expect(found?.entries.map((entry) => [entry.key, entry.literal])).toEqual([['a', false]]);
    expect(found?.complete).toBe(false);
  });

  it('should keep an entry written after a spread, which is what wins', () => {
    const found = read("export default { extensions: { ...installedExtensions(dir), a: './x' } };");

    expect(found?.entries.map((entry) => [entry.key, entry.literal, entry.value])).toEqual([
      ['a', true, './x'],
    ]);
    expect(found?.complete).toBe(false);
  });

  it('should be incomplete for a key computed by an expression', () => {
    const found = read("export default { extensions: { [name]: './x', b: './y' } };");

    expect(found?.entries.map((entry) => entry.key)).toEqual(['b']);
    expect(found?.complete).toBe(false);
  });

  it('should say a map that is not a literal is unreadable and not absent', () => {
    expect(read('export default { extensions: installedExtensions(dir) };')).toMatchObject({
      complete: false,
      entries: [],
    });
    expect(read("export default { ...base, extensions: cond ? { a: './x' } : {} };")).toMatchObject(
      { complete: false, entries: [] }
    );
  });

  it('should say an `extensions` a spread may carry is unreadable', () => {
    // `...base` after the key may have replaced it
    expect(read("export default { extensions: { a: './x' }, ...base };")).toMatchObject({
      complete: false,
      entries: [],
    });
  });
});

describe('the warning', () => {
  it.each(['./extensions/shout.mjs', '../shout.mjs', '.', '..', '.\\shout.mjs', '..\\shout.mjs'])(
    'should be raised for the string %j',
    (path) => {
      expect(warned(`export default { extensions: { shout: ${JSON.stringify(path)} } };`)).toEqual([
        '1:32 "shout"',
      ]);
    }
  );

  it('should be raised for the path of an object entry', () => {
    const [warning] = checkRelativeExtensions(
      appOf({
        'index.ts': `export default {
  extensions: {
    shout: { path: './extensions/shout.mjs', desc: 'Say it louder' },
  },
};
`,
      }),
      []
    );

    expect(warning).toMatchObject({ column: 5, line: 3, severity: 'warning' });
    expect(warning?.message).toContain('"./extensions/shout.mjs"');
  });

  it('should say what the path is resolved against and what to do instead', () => {
    const [warning] = warnings("export default { extensions: { a: './x' } };");

    expect(warning).toContain('resolved when the app runs');
    expect(warning).toContain('`baseDir`');
    expect(warning).toContain('dist/chunks/');
    expect(warning).toContain('`installedExtensions(dir)`');
    expect(warning).toContain('an absolute path');
    expect(warning).toContain('a path the app computes');
    expect(warning).toContain('baseDir: import.meta.dirname');
    expect(warning).toContain('the build bundles it into the app');
  });

  it.each([
    ['a bare word', "'extensions/shout.mjs'"],
    ['an absolute path', "'/opt/extensions/shout.mjs'"],
    ['a call', "resolve('extensions/shout.mjs')"],
    ['a name', 'where'],
    ['a template with a substitution', '`./${dir}/shout.mjs`'],
    ['an object with a computed path', "{ path: resolve('./x') }"],
    ['an object with an absolute path', "{ path: '/x' }"],
  ])('should not be raised for %s', (_, value) => {
    expect(warned(`export default { extensions: { a: ${value} } };`)).toEqual([]);
  });

  it('should not be raised for an entry a later spread may have replaced', () => {
    expect(
      warned("export default { extensions: { a: './x', ...installedExtensions(dir) } };")
    ).toEqual([]);
  });

  it('should be raised for a literal entry beside a spread that cannot reach it', () => {
    expect(
      warned("export default { extensions: { ...installedExtensions(dir), a: './x' } };")
    ).toEqual(['1:61 "a"']);
  });

  it('should not be raised for a schema with no extensions, or none it can read', () => {
    expect(warned("export default { name: 'a' };")).toEqual([]);
    expect(warned('export default { extensions: installedExtensions(dir) };')).toEqual([]);
    expect(warned('export default defineSchema({ extensions: { a: "./x" } });')).toEqual([]);
  });

  it('should read the module the schema is written in, which is not always the entry', () => {
    const app = appOf({
      'index.ts': "import schema from './schema.ts';\nexport default schema;\n",
      'schema.ts': "export default { extensions: { a: './x' } };\n",
    });

    const [warning] = checkRelativeExtensions(app, []);

    expect(warning?.file).toBe(join(app.root, 'schema.ts'));
  });

  it('should have nothing to say about an entry that does not exist', () => {
    const app = appOf({});

    expect(readSchemaExtensions(app)).toBeUndefined();
    expect(checkRelativeExtensions(app, [])).toEqual([]);
  });

  it('should escape what it quotes: a key and a path are the app source', () => {
    const [warning] = warnings(
      `export default { extensions: { ${JSON.stringify('a\u001b]0;T\u0007')}: ${JSON.stringify('./x\u009b2J')} } };`
    );

    expect(warning).not.toMatch(/\p{Cc}/u);
  });
});

/** The warning messages for a schema module. */
function warnings(source: string): string[] {
  return checkRelativeExtensions(appOf({ 'index.ts': source }), []).map((d) => d.message);
}

describe('the schema export wherever the walk leads (SIG-1034)', () => {
  /** The entries `readSchemaExtensions()` finds in an app, as `[key, value]`. */
  function entriesOf(files: Record<string, string>): unknown {
    return readSchemaExtensions(appOf(files))?.entries.map((entry) => [entry.key, entry.value]);
  }

  it('should read a schema export an entry re-exports, in the file it is written in', () => {
    expect(
      entriesOf({
        'index.ts': "export { schema } from './schema.ts';\n",
        'schema.ts': "export const schema = { extensions: { a: './x' } };\n",
      })
    ).toEqual([['a', './x']]);
  });

  it('should read the export that was followed, not the default of the file it leads to', () => {
    // `export { schema as default }` is the entry's default, and the file's default is another's
    expect(
      entriesOf({
        'index.ts': "export { schema as default } from './schema.ts';\n",
        'schema.ts':
          "export default { extensions: { wrong: './x' } };\nexport const schema = { extensions: { right: './y' } };\n",
      })
    ).toEqual([['right', './y']]);
  });

  it('should read the default of a file when the default is what was followed', () => {
    expect(
      entriesOf({
        'index.ts': "import schema from './schema.ts';\nexport default schema;\n",
        'schema.ts':
          "export default { extensions: { right: './x' } };\nexport const schema = { extensions: { wrong: './y' } };\n",
      })
    ).toEqual([['right', './x']]);
  });

  it('should read the schema export where there is no default, in the entry as before', () => {
    expect(
      entriesOf({ 'index.ts': "export const schema = { extensions: { a: './x' } };\n" })
    ).toEqual([['a', './x']]);
  });

  it('should read a schema an entry hands to main() as an import with no default export', () => {
    expect(
      entriesOf({
        'index.ts': `import { main } from '@ttylabs/sigil';
import { real } from './schema.ts';
await main({ schema: real });
`,
        'schema.ts': "export const real = { extensions: { a: './x' } };\n",
      })
    ).toEqual([['a', './x']]);
  });

  it('should read neither of two exports of one file handed to main()', () => {
    expect(
      entriesOf({
        'index.ts': `import { main } from '@ttylabs/sigil';
import { schema, b } from './schema.ts';
await main({ schema });
await main({ schema: b });
`,
        'schema.ts':
          "export const schema = { extensions: { a: './x' } };\nexport const b = { extensions: { b: './y' } };\n",
      })
    ).toBeUndefined();
  });

  it('should leave a `schema` export beside the default the walk followed alone', () => {
    // the generated entry takes `default ?? schema`, so the default is the schema
    expect(
      entriesOf({
        'index.ts': "import schema from './schema.ts';\nexport default schema;\n",
        'schema.ts':
          "export default makeSchema();\nexport const schema = { extensions: { wrong: './y' } };\n",
      })
    ).toBeUndefined();
  });

  it('should not read a schema export something else is done to, wherever it is', () => {
    expect(
      entriesOf({
        'index.ts': "export { schema } from './schema.ts';\n",
        'schema.ts':
          "export const schema = { extensions: { a: './x' } };\nschema.extensions = { a: '/abs' };\n",
      })
    ).toBeUndefined();
  });
});

/** The maps of a command module, as `[command, [key, value]...]`. */
function commandMaps(source: string): unknown {
  return commandExtensionsIn(parseModule('/app/commands/deploy.ts', source)).map((map) => [
    map.command,
    map.entries.map((entry) => [entry.key, entry.value]),
  ]);
}

describe("a command's own extensions (SIG-1033)", () => {
  it("should read a command module's default export", () => {
    expect(
      commandMaps("export default { desc: 'x', extensions: { a: './x', b: { path: '../y' } } };")
    ).toEqual([
      [
        [],
        [
          ['a', './x'],
          ['b', { path: '../y' }],
        ],
      ],
    ]);
  });

  it('should read through `command({ ... })`, which is the identity the module is written with', () => {
    expect(commandMaps("export default command({ extensions: { a: './x' } });")).toEqual([
      [[], [['a', './x']]],
    ]);
  });

  it('should read a const the default export names', () => {
    expect(
      commandMaps("const deploy: Command = { extensions: { a: './x' } };\nexport default deploy;")
    ).toEqual([[[], [['a', './x']]]]);
  });

  it('should say where an inline command is, from the module down', () => {
    expect(
      commandMaps(`export default {
        extensions: { top: './t' },
        commands: {
          one: { extensions: { a: './a' } },
          two: { desc: 'none here', commands: { deep: command({ extensions: { b: './b' } }) } },
        },
      };`)
    ).toEqual([
      [[], [['top', './t']]],
      [['one'], [['a', './a']]],
      [['two', 'deep'], [['b', './b']]],
    ]);
  });

  it('should resolve against the directory the module is in, whatever else it says', () => {
    const [map] = commandExtensionsIn(
      parseModule(
        join('app', 'commands', 'deploy.ts'),
        "export default { baseDir: '/elsewhere', extensions: { a: './x' } };"
      )
    );

    expect(map?.baseDir).toBe(join('app', 'commands'));
  });

  it('should give an inline command the base of the module it is in, loaded or not', () => {
    const source = `export default { baseDir: import.meta.dirname, commands: { inner: { extensions: { a: './x' } } } };`;
    const bases = (loaded: boolean, text = source) =>
      commandExtensionsIn(parseModule(join('app', 'commands', 'deploy.ts'), text), { loaded }).map(
        (map) => [map.command, map.baseDir, map.loaded]
      );

    // the module's own \`baseDir\` where a \`load\` imported it, and the directory it is in where not
    expect(bases(true)).toEqual([[['inner'], join('app', 'commands'), true]]);
    expect(bases(false)).toEqual([[['inner'], join('app', 'commands'), undefined]]);
    expect(
      bases(true, "export default { commands: { inner: { extensions: { a: './x' } } } };")
    ).toEqual([[['inner'], undefined, true]]);
  });

  it('should not read a local binding the default export is not', () => {
    // another module's `x`, which is not this one's, and a type, which is erased
    expect(
      commandMaps(
        "const x = { extensions: { hi: './decoy' } };\nexport { x as default } from './other.ts';"
      )
    ).toEqual([]);
    expect(
      commandMaps("const x = { extensions: { hi: './decoy' } };\nexport type { x as default };")
    ).toEqual([]);
    expect(
      commandMaps("const x = { extensions: { hi: './decoy' } };\nexport { type x as default };")
    ).toEqual([]);
    // and the binding of this module still is
    expect(
      commandMaps("const x = { extensions: { hi: './real' } };\nexport { x as default };")
    ).toEqual([[[], [['hi', './real']]]]);
  });

  it('should not read what the command does not spell, or cannot be known', () => {
    expect(commandMaps("export default { desc: 'x' };")).toEqual([]);
    expect(commandMaps("export default makeCommand({ extensions: { a: './x' } }, other);")).toEqual(
      []
    );
    expect(commandMaps("export { other as default } from './other.ts';")).toEqual([]);
    // something else is done to it
    expect(
      commandMaps(
        "const c = { extensions: { a: './x' } };\nc.extensions = { a: '/abs' };\nexport default c;"
      )
    ).toEqual([]);
  });

  it('should call an entry a later spread may have replaced computed, as the schema does', () => {
    const [map] = commandExtensionsIn(
      parseModule(
        'deploy.ts',
        "export default { extensions: { a: './x', ...installedExtensions(dir) } };"
      )
    );

    expect(map?.entries.map((entry) => [entry.key, entry.literal])).toEqual([['a', false]]);
    expect(map?.complete).toBe(false);
  });

  it('should not read inline commands a later spread may have replaced', () => {
    expect(
      commandMaps(`export default {
        commands: { one: { extensions: { a: './a' } }, ...more },
      };`)
    ).toEqual([]);
    expect(
      commandMaps(`export default {
        commands: { one: { extensions: { a: './a' } }, one: other },
      };`)
    ).toEqual([]);
  });

  it('should not read a `commands` that is a path, a list or computed', () => {
    expect(
      commandMaps("export default { commands: './commands', extensions: { a: './x' } };")
    ).toEqual([[[], [['a', './x']]]]);
    expect(commandMaps("export default { commands: [{ extensions: { a: './x' } }] };")).toEqual([]);
  });

  describe('through the tree', () => {
    /** An app whose `commands/` holds these modules, and the resolved tree of it. */
    function treeOf(files: Record<string, string>): {
      commands: ReturnType<typeof resolveCommandTree>['commands'];
      root: string;
    } {
      const root = tempDir('sigil-command-extensions-');
      for (const [name, source] of Object.entries(files)) {
        mkdirSync(join(root, name, '..'), { recursive: true });
        writeFileSync(join(root, name), source);
      }
      return { commands: resolveCommandTree(join(root, 'commands')).commands, root };
    }

    it('should read each module of the tree once, with the module as the file', () => {
      const { commands, root } = treeOf({
        'commands/build.ts': "export default { extensions: { a: './a' } };\n",
        'commands/db/index.ts': "export default { desc: 'db' };\n",
        'commands/db/migrate.ts': "export default { extensions: { b: './b' } };\n",
      });

      const maps = readCommandExtensions(commands);

      expect(maps.map((map) => [map.file, map.entries.map((entry) => entry.key)])).toEqual([
        [join(root, 'commands', 'build.ts'), ['a']],
        [join(root, 'commands', 'db', 'migrate.ts'), ['b']],
      ]);
    });

    it('should read a module two commands share once', () => {
      const { commands } = treeOf({
        'commands/build.ts': "export default { extensions: { a: './a' } };\n",
      });
      const twice = [...commands, ...commands];

      expect(readCommandExtensions(twice)).toHaveLength(1);
    });

    it('should not stop at a module that cannot be read', () => {
      const { commands, root } = treeOf({
        'commands/a.ts': 'export default {};\n',
        'commands/b.ts': "export default { extensions: { b: './b' } };\n",
      });
      // broken after the tree was read, as a module is by whatever edits it meanwhile
      writeFileSync(join(root, 'commands', 'a.ts'), 'export default {{{ not typescript\n');

      expect(readCommandExtensions(commands).map((map) => map.entries[0]?.key)).toEqual(['b']);
    });

    it('should warn about a relative path in a command module, at its position', () => {
      const { commands, root } = treeOf({
        'commands/build.ts': `export default {
  extensions: {
    shout: './shout.mjs',
  },
};
`,
      });
      const app = appOf({ 'index.ts': "export default { commands: './commands' };\n" });

      const [warning, ...rest] = checkRelativeExtensions(app, commands);

      expect(rest).toEqual([]);
      expect(warning).toMatchObject({
        column: 5,
        file: join(root, 'commands', 'build.ts'),
        line: 3,
        severity: 'warning',
      });
      expect(warning?.message).toContain(
        'the "shout" extension is the relative path "./shout.mjs"'
      );
      expect(warning?.message).toContain("the directory the command's module is in");
      expect(warning?.message).toContain('a chunk of the bundle');
    });

    it('should warn about the schema first, and then each command', () => {
      const { commands } = treeOf({
        'commands/a.ts': "export default { extensions: { two: './b' } };\n",
      });
      const app = appOf({
        'index.ts': "export default { commands: './commands', extensions: { one: './a' } };\n",
      });

      expect(
        checkRelativeExtensions(app, commands).map((one) => one.message.split(' ')[1])
      ).toEqual(['"one"', '"two"']);
    });

    it.each([
      ['an absolute path', "'/opt/extensions/shout.mjs'"],
      ['a bare word the runtime refuses', "'extensions/shout.mjs'"],
      ['a call', "resolve('./shout.mjs')"],
    ])('should not warn about %s in a command module', (_, value) => {
      const { commands } = treeOf({
        'commands/a.ts': `export default { extensions: { a: ${value} } };\n`,
      });
      const app = appOf({ 'index.ts': "export default { commands: './commands' };\n" });

      expect(checkRelativeExtensions(app, commands)).toEqual([]);
    });

    it('should say nothing is bundled under --bin', () => {
      const { commands } = treeOf({
        'commands/a.ts': "export default { extensions: { a: './a' } };\n",
      });
      const app = appOf({ 'index.ts': "export default { commands: './commands' };\n" });

      const [warning] = checkRelativeExtensions(app, commands, new Set(), true);

      expect(warning?.message).toContain('Nothing is bundled under `--bin`');
      expect(warning?.message).not.toContain('is not affected');
    });
  });
});

describe('what an entry is settled as (SIG-1033)', () => {
  const entry = { column: 3, key: 'hi', line: 2, literal: true } as never;
  const map = { complete: true, entries: [], file: join('app', 'a.ts') };

  it('should tell apart two entries that differ in one thing only', () => {
    const keys = [
      settledKey(map, entry),
      settledKey({ ...map, file: join('app', 'b.ts') }, entry),
      settledKey({ ...map, command: [] }, entry),
      settledKey({ ...map, command: ['inner'] }, entry),
      settledKey(map, { ...(entry as object), line: 3 } as never),
      settledKey(map, { ...(entry as object), column: 4 } as never),
      settledKey(map, { ...(entry as object), key: 'ho' } as never),
    ];

    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('a package name with no baseDir (SIG-1415)', () => {
  /** The messages for a schema module. */
  const about = (source: string): string[] =>
    checkRelativeExtensions(appOf({ 'index.ts': source }), []).map((d) => d.message);

  it('should warn, naming what goes wrong and the line that fixes it', () => {
    const app = appOf({ 'index.ts': "export default { extensions: { auth: 'acme-auth' } };" });

    expect(checkRelativeExtensions(app, [])).toMatchObject([
      {
        column: 32,
        file: app.entry,
        line: 1,
        message:
          'the "auth" extension is the package "acme-auth" and the schema sets no `baseDir`, ' +
          'so it is looked up from the directory the app is run in: an app run inside a cloned ' +
          'repository runs the package of that name the repository holds. Add ' +
          '`baseDir: import.meta.dirname` to the schema',
        severity: 'warning',
      },
    ]);
  });

  it.each([
    ['a scoped name', "extensions: { a: '@acme/greeter' }"],
    ['the path of an object entry', "extensions: { a: { path: 'acme-auth', desc: 'x' } }"],
    ['a baseDir of undefined', "baseDir: undefined, extensions: { a: 'acme-auth' }"],
    ['an empty baseDir', "baseDir: '', extensions: { a: 'acme-auth' }"],
  ])('should warn about %s', (_, members) => {
    expect(about(`export default { ${members} };`)).toEqual([
      expect.stringContaining('the "a" extension is the package'),
    ]);
  });

  it('should warn once for each declaration', () => {
    expect(warned("export default { extensions: { a: 'one', b: 'two' } };")).toEqual([
      '1:32 "a"',
      '1:42 "b"',
    ]);
  });

  it.each([
    ['import.meta.dirname', 'baseDir: import.meta.dirname,'],
    ['an absolute baseDir', "baseDir: '/opt/app',"],
    ['a relative baseDir, which somebody chose', "baseDir: '.',"],
    ['a computed baseDir', 'baseDir: here(),'],
    ['a spread that may carry a baseDir', '...other,'],
  ])('should say nothing beside %s', (_, written) => {
    expect(about(`export default { ${written} extensions: { a: 'acme-auth' } };`)).toEqual([]);
  });

  it.each([
    ['a version', "'acme-auth@1.0.0'"],
    ['a URL', "'https://example.com/a.tgz'"],
    ['the home directory', "'~/acme-auth'"],
    ['a computed name', 'which'],
  ])('should not take %s for a package name', (_, value) => {
    expect(about(`export default { extensions: { a: ${value} } };`)).toEqual([]);
  });

  /** The warnings for one command module, read as a file or as what a `load` imports. */
  function command(source: string, loaded = false): string[] {
    const root = tempDir('sigil-package-command-');
    const commandsDir = join(root, 'commands');
    mkdirSync(commandsDir);
    writeFileSync(join(commandsDir, 'a.ts'), source);
    const app = appOf({ 'index.ts': "export default { commands: './commands' };" });
    const { commands } = resolveCommandTree(commandsDir);

    return checkRelativeExtensions(
      app,
      loaded ? commands.map((one) => ({ ...one, loaded: true })) : commands
    ).map((d) => d.message);
  }

  it('should warn about one a command module declares, which a built app looks for where it is run', () => {
    expect(command("export default { extensions: { a: 'acme-auth' } };")).toEqual([
      expect.stringMatching(
        /the command sets no `baseDir`, so from source .* once built from the directory the app is run in/u
      ),
    ]);
  });

  it('should not say a module a load imports has a directory from source', () => {
    const [warning, ...rest] = command("export default { extensions: { a: 'acme-auth' } };", true);

    expect(rest).toEqual([]);
    expect(warning).toContain('so it is looked up from the directory the app is run in');
    expect(warning).not.toContain('from source');
  });

  it('should ask the module for the baseDir of an inline command, which has none of its own', () => {
    const inline = "commands: { b: { baseDir: import.meta.dirname, extensions: { a: 'x' } } }";

    expect(command(`export default { ${inline} };`)).toHaveLength(1);
    expect(command(`export default { baseDir: import.meta.dirname, ${inline} };`)).toEqual([]);
  });

  it('should say nothing about a command module that sets a baseDir', () => {
    expect(
      command("export default { baseDir: import.meta.dirname, extensions: { a: 'acme-auth' } };")
    ).toEqual([]);
  });
});
