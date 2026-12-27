import { appKeys, checkCatalogs, findKeys, readAppCatalogs } from '../src/build/i18n.ts';
import { __, __n, loadCatalog, templateKey } from '@ttylabs/sigil/i18n';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(async () => {
  await loadCatalog(undefined, {});
});

/** A module that imports the tag, around one expression. */
const moduleAround = (expr: string): string =>
  `import { __, __n } from '@ttylabs/sigil/i18n';\nexport const out = ${expr};\n`;

/** The keys the extractor finds in one expression. */
const keysOf = (expr: string): string[] =>
  findKeys('app.ts', moduleAround(expr)).map((found) => found.key);

describe('the extractor and the running tag', () => {
  // every shape of template this repository writes, plus the ones that are
  // easy to get wrong: an empty literal, slots at both ends, a newline, a
  // literal brace, and an interpolation that is not a bare identifier
  const shapes = [
    '__`Options:`',
    '__`Unknown option "${"--x"}"`',
    '__`Invalid value "${1}" for ${"--p"}"`',
    '__`${"a"} leading slot`',
    '__`trailing slot ${"z"}`',
    '__`${"a"}${"b"}`',
    '__``',
    '__`two\nlines`',
    '__`a literal {0} brace`',
    '__`a {{0}} escape`',
    '__`${1 + 2} an expression`',
    '__`tab\tand quote "q"`',
    '__`unicode ✓ and emoji 😀 ${"v"}`',
  ];

  it.each(shapes)('should agree about the key for %s', (expr) => {
    const [key, ...rest] = keysOf(expr);

    expect(rest, 'one template, one key').toEqual([]);
    expect(key, 'the extractor read no key').toBeTypeOf('string');
  });

  it.each(shapes)('should look that key up at run time, for %s', async (expr) => {
    // the differential, and the one that matters: a catalog is built from the
    // key the *extractor* reported, and the tag is then evaluated for real. If
    // the two readings of the key rule had come apart the lookup would miss and
    // the answer would be the English -- which is exactly how `sigil check`
    // would come to report a missing key for a string that works
    const [key] = keysOf(expr);

    await loadCatalog({ de: async () => ({ [key]: 'HIT' }) }, {}, 'de');

    const run = new Function('__', '__n', `return ${expr};`) as (
      tag: typeof __,
      plural: typeof __n
    ) => string;

    expect(run(__, __n)).toBe('HIT');
  });

  it('should read the parts through the one key function, not a copy of it', () => {
    // `templateKey()` is exported from the runtime precisely so there is one
    // implementation; this pins that the extractor is calling it rather than
    // agreeing with it by coincidence
    expect(keysOf('__`a ${1} b ${2} c`')).toEqual([templateKey(['a ', ' b ', ' c'], [])]);
  });
});

describe('finding the keys', () => {
  it('should find a plural, keyed on its singular', () => {
    const found = findKeys('app.ts', moduleAround("__n(2, 'Alias:', 'Aliases:')"));

    expect(found).toEqual([
      { column: 20, key: 'Alias:', kind: 'plural', line: 2, plural: 'Aliases:' },
    ]);
  });

  it('should find an aliased import', () => {
    const source = `import { __ as t } from '@ttylabs/sigil/i18n';\nexport const x = t\`Options:\`;\n`;

    expect(findKeys('app.ts', source).map((f) => f.key)).toEqual(['Options:']);
  });

  it('should find a namespace member', () => {
    const source = `import * as i from '@ttylabs/sigil/i18n';\nexport const x = i.__\`Options:\`;\n`;

    expect(findKeys('app.ts', source).map((f) => f.key)).toEqual(['Options:']);
  });

  it('should find a parenthesized tag', () => {
    const source = `import { __ } from '@ttylabs/sigil/i18n';\nexport const x = (__)\`Options:\`;\n`;

    expect(findKeys('app.ts', source).map((f) => f.key)).toEqual(['Options:']);
  });

  it('should find a tag nested inside another tag`s interpolation', () => {
    // which is how the parser composes `Invalid value "{0}" for {1}` with the
    // `option {0}` that goes in its second slot -- so the walk has to carry on
    // into a template it has already claimed
    expect(keysOf('__`outer ${__`inner`}`')).toEqual(['outer {0}', 'inner']);
  });

  it('should decline a tag the module binds again', () => {
    // `reboundNames()` is module-wide, which is why `t` was refused as the
    // tag's name: a parameter called `t` anywhere in a file would drop every
    // string in it
    const source =
      `import { __ } from '@ttylabs/sigil/i18n';\n` +
      `function f(__) { return __\`Options:\`; }\n` +
      `export const x = f(String);\n`;

    expect(findKeys('app.ts', source)).toEqual([]);
  });

  it('should decline a tag nothing imported', () => {
    expect(findKeys('app.ts', 'const __ = String.raw;\nexport const x = __`Options:`;\n')).toEqual(
      []
    );
  });

  it('should decline a plural whose singular is not a literal', () => {
    // a key this pass cannot know is declined rather than guessed at: the
    // string still translates, and what is lost is only being told it is there
    expect(keysOf('__n(2, singular, plural)')).toEqual([]);
  });

  it('should read a template with no substitutions as the literal it is', () => {
    expect(keysOf('__n(2, `Alias:`, `Aliases:`)')).toEqual(['Alias:']);
  });

  it('should read a plural`s strings through type syntax, as the desc lift does', () => {
    // SIG-242: the plural's strings were read by a copy of `literalString()`
    // that did not look through `as`, `satisfies`, parentheses or `!`, so this
    // key was declined while the same spelling of a `desc` was lifted. One
    // reader of "a string somebody wrote" now, and the runtime key is the
    // string either way
    const found = findKeys(
      'app.ts',
      moduleAround("__n(2, ('Alias:' as string), 'Aliases:' satisfies string)")
    );

    expect(found.map(({ key, plural }) => [key, plural])).toEqual([['Alias:', 'Aliases:']]);
  });
});

describe('comparing the catalogs', () => {
  const check = (catalog: Record<string, string>, keys: string[], framework: string[] = []) =>
    checkCatalogs({
      catalogs: [{ catalog, locale: 'de' }],
      file: '/app/src/index.ts',
      framework,
      keys,
    }).map((d) => d.message);

  it('should name an app key the catalog has no translation for', () => {
    // the app's own are few and each is a specific string somebody wrote, so
    // naming it is what makes it fixable
    expect(check({}, ['Options:'])).toEqual([
      '"de" has no translation for "Options:"; it will render in English',
    ]);
  });

  it('should count the framework`s keys rather than naming each', () => {
    // a line per key turns the normal state of a half-finished translation into
    // a wall -- measured at 35 for one catalog -- and a wall is what teaches
    // people to stop reading warnings
    expect(check({}, [], ['a', 'b', 'c'])).toEqual([
      '"de" translates 0 of sigil\'s own 3 messages; the other 3 render in English. ' +
        'SIGIL_KEYS from "@ttylabs/sigil/internal/i18n-keys" is the list.',
    ]);
  });

  it('should say nothing about the framework once every key is carried', () => {
    expect(check({ a: 'A', b: 'B' }, [], ['a', 'b'])).toEqual([]);
  });

  it('should count what is carried, not only what is missing', () => {
    expect(check({ a: 'A' }, [], ['a', 'b', 'c'])[0]).toContain("translates 1 of sigil's own 3");
  });

  it('should report a key nothing asks for', () => {
    expect(check({ 'Old wording': 'Alte Formulierung' }, [])).toEqual([
      '"de" translates "Old wording", which nothing asks for; the English may have been reworded',
    ]);
  });

  it('should report a reword as one of each, which is the signal it is', () => {
    // the known weakness of keying on the English, and the reason the check is
    // both directions: a copy-edit orphans the translation, and what the
    // translator needs to see is which string changed
    const messages = check({ 'Old wording': 'Alte Formulierung' }, ['New wording']);

    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('no translation for "New wording"');
    expect(messages[1]).toContain('translates "Old wording"');
  });

  it('should not call a framework key the app also uses an orphan', () => {
    // an app that writes `__`Options:`` itself shares the framework's key,
    // which is the merge keying on the English buys -- and it must not then be
    // reported from both sides
    expect(check({ 'Options:': 'Optionen:' }, ['Options:'], ['Options:'])).toEqual([]);
  });

  it('should say nothing about a complete catalog', () => {
    expect(check({ 'Options:': 'Optionen:', own: 'eigen' }, ['own'], ['Options:'])).toEqual([]);
  });

  it('should warn rather than fail, because the app works in English', () => {
    const diagnostics = checkCatalogs({
      catalogs: [{ catalog: {}, locale: 'de' }],
      file: '/app/src/index.ts',
      framework: ['Options:'],
      keys: ['own'],
    });

    expect(diagnostics).not.toHaveLength(0);
    expect(diagnostics.every((d) => d.severity === 'warning')).toBe(true);
  });

  it('should report each locale separately', () => {
    const messages = checkCatalogs({
      catalogs: [
        { catalog: {}, locale: 'de' },
        { catalog: { own: 'propre' }, locale: 'fr' },
      ],
      file: '/app/src/index.ts',
      framework: [],
      keys: ['own'],
    }).map((d) => d.message);

    expect(messages).toEqual(['"de" has no translation for "own"; it will render in English']);
  });
});

describe('reading an app`s catalogs', () => {
  const fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'i18n');

  it('should follow a literal import specifier to the file', async () => {
    // statically, never by running the app: importing the entry would run it,
    // which is the rule the whole build keeps
    const { discoverApp } = await import('../src/build/discover.ts');
    const read = readAppCatalogs(discoverApp(fixture));

    expect(read.declared).toBe(true);
    expect(read.catalogs.map((c) => c.locale)).toEqual(['de']);
    expect(read.catalogs[0]?.catalog['Hello, {0}!']).toBe('Hallo, {0}!');
  });

  it('should say which loader it could not read rather than reporting a clean catalog', async () => {
    const { discoverApp } = await import('../src/build/discover.ts');
    const read = readAppCatalogs(discoverApp(fixture));

    expect(read.diagnostics).toHaveLength(1);
    expect(read.diagnostics[0]?.message).toContain('the loader for "fr"');
    expect(read.diagnostics[0]?.severity).toBe('warning');
  });

  it('should find the app`s own keys across its modules', () => {
    const keys = appKeys(fixture);

    // the entry's two, and one from a command module -- so the walk really is
    // the whole tree rather than the entry alone
    expect(keys).toContain('Hello, {0}!');
    expect(keys).toContain('{0} file changed');
    expect(keys).toContain('Building...');
    expect(keys).toContain('Where to put it');
  });

  describe('through a shared base spread into the schema', () => {
    /** An app whose schema is `source`, with a `de` and a `fr` catalog beside it. */
    const withSchema = async (source: string): Promise<ReturnType<typeof readAppCatalogs>> => {
      const { discoverApp } = await import('../src/build/discover.ts');
      const dir = mkdtempSync(join(tmpdir(), 'sigil-locales-'));
      try {
        writeFileSync(
          join(dir, 'package.json'),
          JSON.stringify({ dependencies: { '@ttylabs/sigil': '*' }, name: 'app', type: 'module' })
        );
        mkdirSync(join(dir, 'src'));
        writeFileSync(join(dir, 'src', 'de.json'), '{ "a": "A" }');
        writeFileSync(join(dir, 'src', 'fr.json'), '{ "b": "B" }');
        writeFileSync(join(dir, 'src', 'index.js'), source);
        return readAppCatalogs(discoverApp(dir));
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    };
    const loader = (locale: string) =>
      `${locale}: () => import('./${locale}.json', { with: { type: 'json' } })`;

    it('should read the schema`s own locales, which replace the base`s, and not the base as a schema', async () => {
      // SIG-728. The base was a second schema and the first one found, so the check
      // was about `de`, which the app never loads, and silent about `fr`
      const read = await withSchema(
        `const base = { locales: { ${loader('de')} } };\nexport default { ...base, locales: { ${loader('fr')} } };\n`
      );

      expect(read.catalogs.map((c) => c.locale)).toEqual(['fr']);
      expect(read.diagnostics).toEqual([]);
    });

    it('should read a base`s locales where the schema spells none', async () => {
      // the base is the only object with `locales`, which is what it always was
      const read = await withSchema(
        `const base = { locales: { ${loader('de')} } };\nexport default { ...base, name: 'app' };\n`
      );

      expect(read.catalogs.map((c) => c.locale)).toEqual(['de']);
    });

    it('should warn when a spread the build cannot read follows the locales it read', async () => {
      // SIG-728, review. The app loads the last `locales` spelled, which may be the base's
      const read = await withSchema(
        `const base = { locales: { ${loader('de')} }, get x() { return 1; } };\nexport default { locales: { ${loader('fr')} }, ...base };\n`
      );

      expect(read.diagnostics.map((d) => d.message)).toEqual([
        expect.stringContaining('"locales" is written before a spread or a computed key'),
      ]);
    });

    it('should warn that an accessor after the locales replaces them, which the check cannot read (SIG-730)', async () => {
      const read = await withSchema(
        `export default { locales: { ${loader('fr')} }, get locales() { return {}; } };\n`
      );

      expect(read.diagnostics.map((d) => d.message)).toEqual([
        expect.stringContaining(
          '"locales" is written before an accessor or a method of the same name, which replaces it when the app runs'
        ),
      ]);
    });

    it.each([
      ['a getter', `get locales() { return {}; }`],
      ['a method', `locales() { return {}; }`],
    ])(
      'should warn that a schema whose only locales is %s cannot be checked, and not skip it in silence (SIG-735)',
      async (_what, member) => {
        // the schema was not claimed, so `declared` was false and `sigil check` said
        // `no problems found` about catalogs the app loads
        const read = await withSchema(`export default { ${member} };\n`);

        expect(read.declared).toBe(true);
        expect(read.catalogs).toEqual([]);
        expect(read.diagnostics).toEqual([
          expect.objectContaining({
            message:
              '"locales" is an accessor or a method rather than an object literal, so the catalogs cannot be read at build time and are not checked',
            severity: 'warning',
          }),
        ]);
      }
    );

    it.each([
      [
        'two exported literals',
        `export default { locales: { ${loader('de')} } };\nexport const schema = { locales: { ${loader('fr')} } };\n`,
      ],
      [
        'an export and what main() is given',
        `import { main } from '@ttylabs/sigil';\nexport default { locales: { ${loader('de')} } };\nawait main({ locales: { ${loader('fr')} } });\n`,
      ],
    ])(
      'should check no catalogs when %s each declare locales, rather than the first (SIG-737)',
      async (_what, source) => {
        // `readAppCommands()` reads nothing over two schemas; this checked whichever
        // came first in the source, which may not be the one the app runs
        const read = await withSchema(source);

        expect(read.declared).toBe(true);
        expect(read.catalogs).toEqual([]);
        // at the second of them, as `readAppCommands()` points
        expect(read.diagnostics).toEqual([
          expect.objectContaining({
            line: source.split('\n').length - 1,
            message:
              'found 2 schemas in this module that declare "locales", so the catalogs are not checked: which of them the app runs cannot be told without running it',
            severity: 'warning',
          }),
        ]);
        // the clean guard keeps what either may import
        expect(read.files.map((file) => basename(file)).sort()).toEqual(['de.json', 'fr.json']);
      }
    );

    it('should read the schema`s locales and not a helper that has a getter of the name (review)', async () => {
      const read = await withSchema(
        `const i = { get locales() { return ['en']; } };\nconsole.log(i.locales);\nexport default { locales: { ${loader('fr')} } };\n`
      );

      expect(read.diagnostics).toEqual([]);
      expect(read.catalogs.map((c) => c.locale)).toEqual(['fr']);
    });

    it('should read the locales the schema spells after a base that has a getter of the name (review)', async () => {
      const read = await withSchema(
        `const base = { name: 'x', get locales() { return {}; } };\nconsole.log(base.name);\nexport default { ...base, locales: { ${loader('fr')} } };\n`
      );

      expect(read.diagnostics).toEqual([]);
      expect(read.catalogs.map((c) => c.locale)).toEqual(['fr']);
    });

    it('should not warn about a spread of a const that visibly holds no locales (SIG-730)', async () => {
      const read = await withSchema(
        `const mixin = { name: 'x', tags: [] };\nmixin.tags.push('y');\nexport default { locales: { ${loader('fr')} }, ...mixin };\n`
      );

      expect(read.diagnostics).toEqual([]);
      expect(read.catalogs.map((c) => c.locale)).toEqual(['fr']);
    });

    it('should warn about the same const once a locales is written to it (SIG-730)', async () => {
      const read = await withSchema(
        `const mixin = { name: 'x' };\nmixin.locales = {};\nexport default { locales: { ${loader('fr')} }, ...mixin };\n`
      );

      expect(read.diagnostics.map((d) => d.message)).toEqual([
        expect.stringContaining('"locales" is written before a spread or a computed key'),
      ]);
    });

    it('should check the default export where an exported base is a second literal (SIG-1537)', async () => {
      // SIG-728. An exported base may be changed by whoever imports it, so it is not
      // a part of the schema; the default export says which of the two the app runs
      const read = await withSchema(
        `export const base = { locales: { ${loader('de')} } };\nexport default { ...base, locales: { ${loader('fr')} } };\n`
      );

      expect(read.catalogs.map((catalog) => catalog.locale)).toEqual(['fr']);
      expect(read.diagnostics).toEqual([]);
    });

    it.each([
      ['a const holds', 'commands: { x: sub }', ['fr']],
      [
        'a const holds, beside a schema with its own',
        `locales: { ${loader('de')} }, commands: { x: sub }`,
        ['de', 'fr'],
      ],
      ['a list holds', 'commands: [sub]', ['fr']],
      ['is written in the map', `commands: { x: { locales: { ${loader('fr')} } } }`, ['fr']],
    ])(
      'should keep the files of a command %s, which is no schema (SIG-1537)',
      async (_what, members, files) => {
        // the bundle imports them, so the clean guard must not empty their directory
        const sub = `const sub = { name: 'x', locales: { ${loader('fr')} }, commands: {} };\n`;
        const read = await withSchema(
          `${members.includes('sub') ? sub : ''}export default { ${members} };\n`
        );

        expect(read.files.map((file) => basename(file)).sort()).toEqual(
          files.map((l) => `${l}.json`)
        );
        expect(read.catalogs.map((c) => c.locale)).toEqual(files.filter((l) => l !== 'fr'));
        expect(read.diagnostics).toEqual([]);
      }
    );
  });

  it('should answer nothing for an app that declares no locales', async () => {
    const { discoverApp } = await import('../src/build/discover.ts');
    const read = readAppCatalogs(discoverApp(join(fixture, '..', 'app')));

    expect(read).toEqual({ catalogs: [], declared: false, diagnostics: [], files: [] });
  });
});
