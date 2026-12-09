import { parseModule } from '../../src/build/parse-module.ts';
import {
  checkRelativeExtensions,
  extensionsIn,
  isRelativeExtensionPath,
  readSchemaExtensions,
} from '../../src/build/schema-extensions.ts';
import { tempDir } from '../temp.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Reading a schema's `extensions` off source, and warning about a relative path in it
 * (SIG-1015).
 *
 * A warning is only worth having if it never fires on correct code, so the weight is on
 * what is **not** reported: a computed path, a bare word that is a package name, an entry
 * a later spread may have replaced, a schema that is changed after it is declared.
 */

/** Reads `source` as a module and returns what it says about `extensions`. */
function read(source: string, namedExport = true): ReturnType<typeof extensionsIn> {
  return extensionsIn(parseModule('index.ts', source), { namedExport });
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
  return checkRelativeExtensions(appOf({ 'index.ts': source })).map(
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

  it('should read the schema export only for the entry itself', () => {
    // a module a named import was followed into may export `schema` beside the one in use
    expect(read("export const schema = { extensions: { a: './x' } };", false)).toBeUndefined();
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
      })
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
    ['a package name', "'@acme/greeter'"],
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

    const [warning] = checkRelativeExtensions(app);

    expect(warning?.file).toBe(join(app.root, 'schema.ts'));
  });

  it('should have nothing to say about an entry that does not exist', () => {
    const app = appOf({});

    expect(readSchemaExtensions(app)).toBeUndefined();
    expect(checkRelativeExtensions(app)).toEqual([]);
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
  return checkRelativeExtensions(appOf({ 'index.ts': source })).map((d) => d.message);
}
