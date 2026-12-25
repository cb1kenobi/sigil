import { displayPath, featurePlugins, foldDeclarations, foldReads } from '../src/build/index.ts';
import { parses } from '../src/build/parse-module.ts';
import { run } from '../src/index.js';
import { linkedFixture } from './copy-fixture.ts';
import { tempDir } from './temp.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Settling a feature in the code (SIG-1368): what the two rewrites do to a module, what they refuse,
 * and what a build that settles a feature leaves of it. "A build settles a feature" under
 * "Features" in `packages/sigil/src/parser/AGENTS.md` records the decisions.
 */

/** Off and on, and a name nobody settles is anything else. */
const SETTLED = new Map([
  ['off', false],
  ['on', true],
]);
const NOTHING_OFF = new Map([['on', true]]);
const FILE = join(tmpdir(), 'fold-app', 'mod.ts');

/** What folding a module's reads gave, as source, or the failures. */
function reads(source: string, settled: ReadonlyMap<string, boolean> = SETTLED) {
  const fold = foldReads(FILE, source, settled);

  return { code: fold?.folded?.code ?? source, failures: fold?.failures ?? [], fold };
}

/** What rewriting a module's declarations gave, as source, or the failures. */
function declarations(source: string, settled: ReadonlyMap<string, boolean> = SETTLED) {
  const fold = foldDeclarations(FILE, source, settled);
  const code = fold?.folded?.code ?? source;

  // whatever was written is source a bundler can read
  expect(parses(FILE, code), code).toBe(true);

  return { code, failures: fold?.failures ?? [], fold };
}

describe('foldReads', () => {
  const sigil = `import { getFeature, setFeature } from '@ttylabs/sigil';\n`;

  it('should fold getFeature() to the settled value, however the call is spelled', () => {
    expect(reads(`${sigil}export const a = getFeature('off'), b = getFeature('on');`).code).toBe(
      `${sigil}export const a = false, b = true;`
    );
    // an alias, a template literal with nothing in it, and a name asserted const
    expect(
      reads(
        `import { getFeature as is } from '@ttylabs/sigil'; export const a = is(\`off\`), b = is('on' as const);`
      ).code
    ).toBe(`import { getFeature as is } from '@ttylabs/sigil'; export const a = false, b = true;`);
    // a namespace member, and a callee that only erases types
    expect(
      reads(
        `import * as sigil from '@ttylabs/sigil'; export const a = sigil.getFeature('off'), b = (sigil.getFeature as any)('on'), c = sigil?.getFeature?.('on');`
      ).code
    ).toBe(`import * as sigil from '@ttylabs/sigil'; export const a = false, b = true, c = true;`);
  });

  it('should leave a feature nobody settled to the runtime, and a name it cannot read', () => {
    const source = `${sigil}export const a = getFeature('free'), b = getFeature(name), c = getFeature(...names);`;

    expect(foldReads(FILE, source, SETTLED)).toBeUndefined();
  });

  it('should not claim a function of the same name that is not the import', () => {
    const source = `function getFeature(name) { return name; } export const a = getFeature('free');`;

    expect(foldReads(FILE, source, SETTLED)).toBeUndefined();
  });

  it('should fold useFeature() to a constant read-only cell, with the import added once', () => {
    const { code, fold } = reads(
      `import { useFeature } from '@ttylabs/sigil/renderer';\nexport const a = useFeature('off'), b = useFeature('on').get();`
    );

    expect(fold?.folded?.sites).toBe(2);
    expect(code).toBe(
      `import { Computed as $featC } from '@ttylabs/sigil/signals';\nimport { useFeature } from '@ttylabs/sigil/renderer';\nexport const a = new $featC(() => false), b = true;`
    );
  });

  it('should fold useFeature().get() to the boolean, so the branch it guards is dead', () => {
    const { code, fold } = reads(
      `import { useFeature } from '@ttylabs/sigil/renderer';\nif (useFeature('off').get()) a();\nb(useFeature('on')?.get(), (useFeature('off'))!.get());`
    );

    expect(fold?.folded?.sites).toBe(3);
    // no cell is written, so no import is added for one
    expect(code).toBe(
      `import { useFeature } from '@ttylabs/sigil/renderer';\nif (false) a();\nb(true, false);`
    );
  });

  it('should leave a .get() that is not the signal read as a cell', () => {
    const { code } = reads(
      `import { useFeature } from '@ttylabs/sigil/renderer';\nexport const a = useFeature('off').get(1), b = useFeature('off')['get']();`
    );

    expect(code).toBe(
      `import { Computed as $featC } from '@ttylabs/sigil/signals';\nimport { useFeature } from '@ttylabs/sigil/renderer';\nexport const a = new $featC(() => false).get(1), b = new $featC(() => false)['get']();`
    );
  });

  it('should put the cell import after a shebang, and under a prefix the module does not use', () => {
    const { code } = reads(
      `#!/usr/bin/env node\nimport { useFeature } from '@ttylabs/sigil/renderer';\nconst $featC = 1;\nexport const a = useFeature('on');`
    );

    expect(code).toBe(
      `#!/usr/bin/env node\nimport { Computed as $feat0C } from '@ttylabs/sigil/signals';\nimport { useFeature } from '@ttylabs/sigil/renderer';\nconst $featC = 1;\nexport const a = new $feat0C(() => true);`
    );
  });

  it('should refuse setFeature() on a name settled off by naming nothing, and keep what it is given', () => {
    const { code } = reads(`${sigil}setFeature('off', compute());`);

    // the argument is still evaluated and the call still throws, as the unknown name it now is
    expect(code).toBe(`${sigil}setFeature('', compute());`);
  });

  it('should leave setFeature() on a name settled on to the runtime, which refuses it', () => {
    expect(foldReads(FILE, `${sigil}setFeature('on', true);`, SETTLED)).toBeUndefined();
  });

  it('should fold a read inside the arguments of another', () => {
    expect(reads(`${sigil}setFeature('off', getFeature('on'));`).code).toBe(
      `${sigil}setFeature('', true);`
    );
  });

  it('should leave a module that names none of them alone, and one with the names only in an import', () => {
    expect(foldReads(FILE, `export const a = 1;`, SETTLED)).toBeUndefined();
    expect(
      foldReads(
        FILE,
        `import { getFeature } from '@ttylabs/sigil'; export { getFeature as x };`,
        NOTHING_OFF
      )
    ).toBeUndefined();
  });

  describe('failing closed, where something is settled off', () => {
    const cases: [string, string, string, number, number][] = [
      [
        'a name used as a value',
        `${sigil}const f = getFeature;`,
        '`getFeature` is used as a value rather than called',
        2,
        11,
      ],
      [
        'a namespace member used as a value',
        `import * as sigil from '@ttylabs/sigil';\nexport const f = sigil.getFeature;`,
        '`sigil.getFeature` is used as a value rather than called',
        2,
        18,
      ],
      [
        'the namespace used as a value',
        `import * as sigil from '@ttylabs/sigil';\nuse(sigil);`,
        '`sigil` is the whole of `@ttylabs/sigil` used as a value',
        2,
        5,
      ],
      [
        'a re-export of the import',
        `export { getFeature as gf } from '@ttylabs/sigil';`,
        '`getFeature` is re-exported here',
        1,
        10,
      ],
      [
        'a re-export of the namespace',
        `import * as s from '@ttylabs/sigil';\nexport { s };`,
        '`s` is re-exported here',
        2,
        10,
      ],
      [
        'a star re-export of the package',
        `export * from '@ttylabs/sigil';`,
        'this re-exports everything',
        1,
        1,
      ],
      [
        'a namespace re-export of the renderer',
        `export * as r from '@ttylabs/sigil/renderer';`,
        'this re-exports everything',
        1,
        1,
      ],
      [
        'a re-export of a local binding of it',
        `${sigil}export { setFeature };`,
        '`setFeature` is re-exported here',
        2,
        10,
      ],
      [
        'computed access on the namespace',
        `import * as sigil from '@ttylabs/sigil';\nexport const f = sigil['getFeature'];`,
        'reads the package through a computed key',
        2,
        18,
      ],
      [
        'computed access on the namespace by a variable',
        `import * as sigil from '@ttylabs/sigil';\nexport const f = sigil[which];`,
        'reads the package through a computed key',
        2,
        18,
      ],
      [
        'a CommonJS require that names one',
        `const { getFeature } = require('@ttylabs/sigil');`,
        'reaches `@ttylabs/sigil` with `require()` or `import()`',
        1,
        24,
      ],
      [
        'a dynamic import that names one',
        `const sigil = await import('@ttylabs/sigil'); sigil.getFeature(name);`,
        'reaches `@ttylabs/sigil` with `require()` or `import()`',
        1,
        21,
      ],
      [
        'a callee the build cannot resolve to the import, with a name that is settled off',
        `import { getFeature } from './my-own.js';\nexport const f = getFeature('off');`,
        'names a feature that is settled off, and the build cannot resolve `getFeature`',
        2,
        18,
      ],
      [
        'a member of something else called the same, with a name that is settled off',
        `export const f = thing.useFeature(\`off\`);`,
        'names a feature that is settled off, and the build cannot resolve `useFeature`',
        1,
        18,
      ],
      [
        'a read the build can resolve and cannot fold',
        `${sigil}setFeature('off');`,
        'is called with 1 argument, which the build cannot fold',
        2,
        1,
      ],
    ];

    it.each(cases)(
      'should refuse %s, naming the file and the place',
      (_label, source, message, line, column) => {
        const { code, failures } = reads(source);

        expect(failures).toHaveLength(1);
        expect(failures[0]).toMatchObject({ column, file: FILE, line, severity: 'error' });
        expect(failures[0]!.message).toContain(message);
        // and a module that fails is not half-rewritten
        expect(code).toBe(source);
      }
    );

    it('should report every failure in a module, in source order', () => {
      const { failures } = reads(
        `${sigil}const a = getFeature;\nconst b = setFeature;\nexport { getFeature as c };`
      );

      expect(failures.map((one) => one.line)).toEqual([2, 3, 4]);
    });

    it('should not refuse the same shapes while nothing is settled off', () => {
      for (const source of [
        `${sigil}const f = getFeature;`,
        `import * as sigil from '@ttylabs/sigil';\nexport const f = sigil['getFeature'];`,
        `export { getFeature as gf } from '@ttylabs/sigil';`,
        `import { getFeature } from './my-own.js';\nexport const f = getFeature('on');`,
      ]) {
        expect(reads(source, NOTHING_OFF).failures, source).toEqual([]);
      }
    });

    it('should not refuse a read whose name it cannot read, which the runtime answers', () => {
      const { failures } = reads(`${sigil}export const f = getFeature(name);`);

      expect(failures).toEqual([]);
    });

    it('should not refuse a local function of that name called with a feature nobody settled off', () => {
      const { failures } = reads(`import { getFeature } from './my-own.js';\ngetFeature('free');`);

      expect(failures).toEqual([]);
    });
  });
});

describe('foldDeclarations', () => {
  it('should drop the property of a declaration settled on, and nothing else', () => {
    const { code } = declarations(
      `export default { options: { '--a': { desc: 'a', feature: 'on' }, '--b': { feature: 'free' } } };`
    );

    expect(code).toBe(
      `export default { options: { '--a': { desc: 'a' }, '--b': { feature: 'free' } } };`
    );
  });

  it('should delete a command settled off from a map, a list and a hook, inline run included', () => {
    const { code } = declarations(`
export default {
  commands: {
    keep: { desc: 'k' },
    gone: { desc: 'g', feature: 'off', run() { return 'GONE_MARKER'; } },
    wrapped: command({ feature: 'off', run() {} }) as const,
  },
  list: [{ name: 'a' }, { name: 'b', feature: 'off' }, command({ name: 'c', feature: 'off' }), { name: 'd' }],
  async hook({ commands }) {
    await commands.add({ name: 'x', feature: 'off', run() {} });
    await commands.add({ name: 'y', feature: 'on', run() {} });
  },
};`);

    expect(code).not.toContain('GONE_MARKER');
    expect(code).not.toContain('off');
    expect(code).toContain(`keep: { desc: 'k' }`);
    expect(code).toContain(`list: [{ name: 'a' }, { name: 'd' }]`);
    expect(code).toContain(`await void 0;`);
    // the one settled on is an ordinary declaration
    expect(code).toContain(`commands.add({ name: 'y', run() {} })`);
  });

  it('should refuse to take out a registering call whose result the app uses', () => {
    // `void 0` there would build, and then throw or be `undefined` when the hook runs
    for (const used of [
      `commands.add({ name: 'x', feature: 'off' }).then(done);`,
      `const cmd = await commands.add({ name: 'x', feature: 'off' });`,
      `return 2 ** args.push({ name: '[x]', feature: 'off' });`,
      `const p = commands.add({ name: 'x', feature: 'off' });`,
      `const cmds = await Promise.all(list.map((d) => commands.add({ ...d, feature: 'off' })));`,
      `await ready.then(() => commands.add({ name: 'x', feature: 'off' })).then(use);`,
      `list.forEach(function (d) { return run((e) => commands.add({ ...e, feature: 'off' })); });`,
    ]) {
      const source = `export default { async hook({ args, commands }) { ${used} } };`;
      const { code, failures } = declarations(source);

      expect(failures, used).toHaveLength(1);
      expect(failures[0]!.message).toContain('register it in a statement of its own');
      expect(code, used).toBe(source);
    }
  });

  it('should take out a registering call nothing reads, as a statement, awaited or a forEach callback', () => {
    const { code, failures } = declarations(
      `export default { async hook({ commands }) { commands.add({ name: 'a', feature: 'off' }); await (commands.add({ name: 'b', feature: 'off' })); list.forEach((d) => commands.add({ ...d, feature: 'off' })); } };`
    );

    expect(failures).toEqual([]);
    expect(code).toBe(
      `export default { async hook({ commands }) { void 0; await (void 0); list.forEach((d) => void 0); } };`
    );
  });

  it('should join a registering call it took out onto nothing, in an app written without semicolons', () => {
    const { code } = declarations(
      [
        `export default {`,
        `  async hook({ commands }) {`,
        `    const done = finish()`,
        `    commands.add({ name: 'x', feature: 'off', run() {} })`,
        `    return done`,
        `  },`,
        `}`,
      ].join('\n')
    );

    // `finish()` then `(void 0)` on the next line would be `finish()(void 0)`: a call of its result
    expect(code).toContain(`const done = finish()\n    void 0\n`);
  });

  it('should delete an argument settled off from an array and leave the others where they were', () => {
    const { code } = declarations(
      `export default { args: [{ name: '<a>', feature: 'off' }, '[b]', { name: '[c]', feature: 'off' }] };`
    );

    expect(code).toBe(`export default { args: ['[b]'] };`);
  });

  it('should leave a list empty and well-formed when every item goes, trailing comma or not', () => {
    expect(
      declarations(
        `export default { args: [{ feature: 'off' },], commands: { a: { feature: 'off' }, } };`
      ).code
    ).toBe(`export default { args: [], commands: { } };`);
  });

  it('should keep an option as a closed spelling, so the spelling is refused and not read as a value', () => {
    const { code } = declarations(
      `export default { options: { '--turbo': { desc: 'T', feature: 'off', default: true }, '-q, --quiet': { feature: 'off' } }, async hook({ options }) { await options.add({ format: '--x [v]', feature: 'off', desc: 'X' }); } };`
    );

    expect(code).toContain(`'--turbo': { feature: false }`);
    expect(code).toContain(`'-q, --quiet': { feature: false }`);
    expect(code).toContain(`options.add({ format: '--x [v]', feature: false })`);
    expect(code).not.toContain('off');
    expect(code).not.toContain('desc');
  });

  it('should keep an option whose key is a bare word, which declares the dashed spelling', () => {
    const { code } = declarations(
      `export default { options: { turbo: { feature: 'off', desc: 'T' } } };`
    );

    expect(code).toBe(`export default { options: { turbo: { feature: false } } };`);
  });

  it('should keep an option written in parentheses or with a type assertion, and leave the wrapper where it was', () => {
    const { code } = declarations(
      `export default { options: { '--a': ({ feature: 'off' }), '--b': { feature: 'off' } as const } };`
    );

    expect(code).toBe(
      `export default { options: { '--a': ({ feature: false }), '--b': { feature: false } as const } };`
    );
  });

  it('should keep the name, the alias and the negation of an option, which spell it as well', () => {
    const { code } = declarations(
      `export default { options: { '-q': { name: 'quick', alias: ['--fast'], negate: true, desc: 'D', feature: 'off' } } };`
    );

    expect(code).toBe(
      `export default { options: { '-q': { name: 'quick', alias: ['--fast'], negate: true, feature: false } } };`
    );
  });

  it('should keep an option in parentheses where it is not in a map, and still parse', () => {
    const { code } = declarations(
      `export const mk = () => ({ format: '--x', desc: 'd', feature: 'off' });\n({ format: '--y', feature: 'off' });`
    );

    expect(code).toBe(
      `export const mk = () => ({ format: '--x', feature: false });\n({ format: '--y', feature: false });`
    );
  });

  it('should keep a name-only option whatever holds the registry it is added to', () => {
    const { code } = declarations(
      `export default { hook({ cmd }) { cmd.options.add({ name: 'turbo', feature: 'off' }); this.options.add({ name: 'fast', feature: 'off' }); } };`
    );

    expect(code).toContain(`cmd.options.add({ name: 'turbo', feature: false })`);
    expect(code).toContain(`this.options.add({ name: 'fast', feature: false })`);
  });

  it('should keep an option handed to options.add() by its name alone', () => {
    const { code } = declarations(
      `export default { async hook({ options }) { await options.add({ name: 'turbo', feature: 'off' }); } };`
    );

    expect(code).toContain(`options.add({ name: 'turbo', feature: false })`);
  });

  it('should refuse an entry of a map it cannot tell is commands or options, rather than delete it', () => {
    // deleting `turbo` would free `--turbo`, which `allowUnknownOptions` then reads as a value
    for (const source of [
      `const opts = { turbo: { desc: 'T', feature: 'off' } };\nexport default { options: opts };`,
      `export default { options: defineOptions({ turbo: { desc: 'T', feature: 'off' } }) };`,
      `const cmds = { gone: { feature: 'off', run() {} } };\nexport default { commands: cmds };`,
    ]) {
      const { code, failures } = declarations(source);

      expect(failures, source).toHaveLength(1);
      expect(failures[0]!.message).toContain('cannot tell is a `commands` map or an `options` map');
      expect(code, source).toBe(source);
    }
  });

  it('should refuse a registering call on a registry it cannot name, rather than take it out', () => {
    // `opts` may be the options registry, and taking the call out would free `--turbo`
    for (const source of [
      `export default { hook({ options: opts }) { opts.add({ name: 'turbo', feature: 'off' }); } };`,
      `export default { async hook(ctx) { const r = ctx.registry; await r.add({ name: 'x', feature: 'off' }); } };`,
      `export default { hook() { reg().add({ name: 'x', feature: 'off' }); } };`,
      `const list = [];\nlist.push({ name: 'x', feature: 'off' });\nexport default { commands: list };`,
    ]) {
      const { code, failures } = declarations(source);

      expect(failures, source).toHaveLength(1);
      expect(failures[0]!.message).toContain(
        'a registry the build cannot tell is `commands`, `args` or `options`'
      );
      expect(code, source).toBe(source);
    }
  });

  it('should take out a call on commands or args, whatever holds the registry', () => {
    const { code, failures } = declarations(
      `export default { hook({ cmd, args }) { cmd.commands.add({ name: 'x', feature: 'off' }); this.args.push({ name: '[y]', feature: 'off' }); args.push({ name: '[z]', feature: 'off' }); } };`
    );

    expect(failures).toEqual([]);
    expect(code).toBe(`export default { hook({ cmd, args }) { void 0; void 0; void 0; } };`);
  });

  it('should still delete an entry of a commands map, through the type syntax around it', () => {
    const { code, failures } = declarations(
      `export default { commands: { keep: {}, gone: { feature: 'off' } } as const };`
    );

    expect(failures).toEqual([]);
    expect(code).toBe(`export default { commands: { keep: {} } as const };`);
  });

  it('should refuse a declaration it would delete from among several arguments of a call', () => {
    const { code, failures } = declarations(
      `export default { hook({ args }) { args.push('[entry]', { name: 'x', feature: 'off' }); } };`
    );

    expect(failures).toHaveLength(1);
    expect(failures[0]!.message).toContain('one of several arguments');
    expect(code).toContain("'[entry]'");
  });

  it('should not delete a call it does not know is a declaration, whatever its argument says', () => {
    const { failures } = declarations(
      `const sent = [track({ feature: 'off' }), 2];\nexport default { commands: {} };`
    );

    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ line: 1, severity: 'error' });
  });

  it('should refuse a feature written twice in one declaration', () => {
    const { failures } = declarations(
      `export default { commands: { a: { feature: 'off', feature: 'on', run() {} } } };`
    );

    expect(failures).toHaveLength(1);
    expect(failures[0]!.message).toContain('written more than once');
  });

  it('should delete every entry of a key with the one gated off, so no earlier one is uncovered (SIG-1473)', () => {
    const { code, failures } = declarations(
      `export default { commands: { a: { run() {} }, b: {}, 'a': { feature: 'off' } } };`
    );

    expect(failures).toEqual([]);
    expect(code).toBe(`export default { commands: { b: {} } };`);
  });

  it('should write nothing back into an earlier entry it deletes, which held a gated option (SIG-1473)', () => {
    const { code, failures } = declarations(
      `export default { commands: { 1: { options: { '--x': { feature: 'off' } } }, b: {}, 1: { feature: 'off' } } };`
    );

    expect(failures).toEqual([]);
    expect(code).toBe(`export default { commands: { b: {} } };`);
  });

  it('should delete every `feature` with the last one settled on, so no earlier one is uncovered (SIG-1473)', () => {
    const { code, failures } = declarations(
      `export default { options: { '--a': { feature: 'free', desc: 'd', feature: 'on' } } };`,
      NOTHING_OFF
    );

    expect(failures).toEqual([]);
    expect(code).toBe(`export default { options: { '--a': { desc: 'd' } } };`);
  });

  it('should keep a `feature` settled on where a spread before it may hold another (SIG-1473)', () => {
    const source = `export default (base) => ({ options: { '--a': { ...base, feature: 'on' } } });`;
    const { code, failures } = declarations(source, NOTHING_OFF);

    expect(failures).toEqual([]);
    expect(code).toBe(source);
  });

  it('should delete the entries of the features block that are settled off, and keep the others', () => {
    const { code, fold } = declarations(
      `export default { name: 'a', features: { off: { desc: 'o' }, on: { default: true }, free: {} }, commands: {} };`
    );

    expect(code).toBe(
      `export default { name: 'a', features: { on: { default: true }, free: {} }, commands: {} };`
    );
    expect(fold?.removed).toEqual(['off']);
  });

  it('should leave a module whose features are all unsettled exactly as it was', () => {
    expect(
      foldDeclarations(
        FILE,
        `export default { features: { free: {} }, commands: { a: { feature: 'free', run() {} } } };`,
        SETTLED
      )
    ).toBeUndefined();
  });

  it('should leave a module that does not say feature alone', () => {
    expect(foldDeclarations(FILE, `export default { commands: {} };`, SETTLED)).toBeUndefined();
  });

  it('should write a source map for what it rewrote', () => {
    const fold = foldDeclarations(
      FILE,
      `export default { commands: { a: { feature: 'off' } } };`,
      SETTLED
    );

    // a source map writes a path with `/` on every platform, so a Windows path comes back forward-slashed
    expect(fold?.folded?.map.sources).toEqual([FILE.split(sep).join('/')]);
    expect(fold?.folded?.map.mappings).not.toBe('');
  });

  describe('failing closed, where something is settled off', () => {
    const cases: [string, string, string, number, number][] = [
      [
        'a feature that is not a literal',
        `const name = 'off';\nexport default { commands: { a: { feature: name, run() {} } } };`,
        '`feature` is not a string literal',
        2,
        35,
      ],
      [
        'a feature that is a getter',
        `export default { commands: { a: { get feature() { return 'x'; } } } };`,
        '`feature` is an accessor or a method',
        1,
        35,
      ],
      [
        'a feature built by a function',
        `export default { options: { '--a': { feature: pick('off') } } };`,
        '`feature` is not a string literal',
        1,
        38,
      ],
      [
        'a feature a later spread may replace',
        `export default { commands: { a: { feature: 'on', ...more, run() {} } } };`,
        'may be replaced by a spread or a computed key after it',
        1,
        35,
      ],
      [
        'a feature spread in from elsewhere',
        `import more from './more.js';\nexport default { commands: { a: { ...more, run() {} }, b: { feature: 'on' } } };`,
        'may carry a `feature` from a spread or a computed key the build cannot read',
        2,
        35,
      ],
      [
        'a declaration it cannot delete, held in a variable',
        `const base = { feature: 'off', desc: 'x' };\nexport default { commands: { a: base } };`,
        'the build can delete one only where it is an item of an array',
        1,
        14,
      ],
      [
        'a declaration it cannot delete, passed to a call',
        `register({ feature: 'off', desc: 'x' });`,
        'the build can delete one only where it is an item of an array',
        1,
        10,
      ],
      [
        'a module that is a command and says so only itself',
        `export default { feature: 'off', run() {} };`,
        "the build cannot delete a module's own declaration; declare the gate on the placeholder",
        1,
        16,
      ],
      [
        'a features block that is not a literal',
        `const f = make();\nexport default { features: f, commands: {} };`,
        '`features` is not an object literal written in the schema',
        2,
        18,
      ],
      [
        'a features block with a spread',
        `import more from './more.js';\nexport default { features: { ...more, on: {} }, commands: {} };`,
        'this feature is declared by a spread or a computed key',
        2,
        30,
      ],
      [
        'a features block with a computed name',
        `const k = 'x';\nexport default { features: { [k]: {} }, commands: {} };`,
        'this feature is declared by a spread or a computed key',
        2,
        30,
      ],
      [
        'a schema that writes features twice',
        `export default { features: { off: { desc: 'o' } }, commands: {}, features: { on: {} } };`,
        '`features` is written more than once in this schema',
        1,
        18,
      ],
      [
        'a schema that writes features twice, once through a spread of a const',
        `const base = { features: { off: {} } };\nexport default { ...base, features: { on: {} } };`,
        '`features` is written more than once in this schema',
        2,
        18,
      ],
      [
        'two schemas that declare features',
        `const a = { features: { x: {} }, commands: {} };\nexport default { features: { y: {} }, commands: { a } };`,
        'found 2 schemas in this module that declare `features`',
        2,
        16,
      ],
    ];

    it.each(cases)(
      'should refuse %s, naming the file and the place',
      (_label, source, message, line, column) => {
        const { code, failures } = declarations(source);

        expect(failures.length).toBeGreaterThan(0);
        expect(failures[0]).toMatchObject({ column, file: FILE, line, severity: 'error' });
        expect(failures[0]!.message).toContain(message);
        expect(code).toBe(source);
      }
    );

    it('should not refuse the same shapes while nothing is settled off', () => {
      for (const source of [
        `const name = 'on';\nexport default { commands: { a: { feature: name, run() {} } } };`,
        `import more from './more.js';\nexport default { commands: { a: { ...more, run() {} } } };`,
        `const base = { feature: 'on', desc: 'x' };\nexport default { commands: { a: base } };`,
        `export default { feature: 'on', run() {} };`,
        `const f = make();\nexport default { features: f, commands: {} };`,
      ]) {
        expect(declarations(source, NOTHING_OFF).failures, source).toEqual([]);
      }
    });

    it('should not ask an object that is not a declaration about a spread', () => {
      const { failures } = declarations(`const o = { ...rest, x: 1 }; const feature = o;`);

      expect(failures).toEqual([]);
    });
  });
});

describe('featurePlugins', () => {
  /** Runs a plugin's transform over a module, as the bundler does after its filter. */
  function transform(
    plugin: { transform?: unknown },
    code: string,
    id: string
  ): { code: string } | null | undefined {
    const hook = plugin.transform as {
      filter: { code: RegExp };
      handler: (code: string, id: string) => { code: string } | null | undefined;
    };

    return hook.filter.code.test(code) ? hook.handler(code, id) : undefined;
  }

  it('should leave a module it is told is not the app’s untouched and say nothing of it', () => {
    const { finish, plugins } = featurePlugins({
      own: () => false,
      schema: FILE,
      settled: SETTLED,
    });

    for (const plugin of plugins) {
      expect(
        transform(
          plugin,
          `const f = getFeature;\nexport default { commands: { a: { feature: 'off' } } };`,
          FILE
        )
      ).toBeNull();
    }
    // nothing was rewritten, so the entry of what is settled off is still there, and that is the
    // one thing it says: a schema this build does not own is a name the app could switch on
    expect(finish().map((one) => one.message)).toEqual([
      expect.stringContaining('the `features` entry of "off"'),
    ]);
  });

  it('should not add a second complaint about the schema where it failed', () => {
    const { finish, plugins } = featurePlugins({ own: () => true, schema: FILE, settled: SETTLED });

    expect(
      transform(
        plugins[0]!,
        `const d = { feature: 'off', desc: 'x' };\nexport default { features: { off: {} } };`,
        FILE
      )
    ).toBeNull();
    expect(finish().map((one) => one.message)).toEqual([
      expect.stringContaining('the build can delete one only where'),
    ]);
  });

  it('should collect what each plugin refuses, and hand it back once the bundle is made', () => {
    const { finish, plugins } = featurePlugins({ own: () => true, schema: FILE, settled: SETTLED });
    const [declaring, reading] = plugins;

    // not the schema's module, so what the schema's own entry says is not in question
    const other = FILE.replace('mod.ts', 'other.ts');
    expect(transform(declaring!, `const d = { feature: 'off', desc: 'x' };`, other)).toBeNull();
    expect(
      transform(
        reading!,
        `import { getFeature } from '@ttylabs/sigil'; const f = getFeature;`,
        other
      )
    ).toBeNull();
    expect(finish().map((one) => one.message)).toEqual([
      expect.stringContaining('the build can delete one only where'),
      expect.stringContaining('is used as a value rather than called'),
    ]);
  });

  it('should say so when the schema is never rewritten, because it is not the app’s own', () => {
    const { finish } = featurePlugins({ own: () => false, schema: FILE, settled: SETTLED });

    expect(finish()).toEqual([
      expect.objectContaining({
        file: FILE,
        message: expect.stringContaining('could switch it on'),
      }),
    ]);
  });

  it('should say so when the schema was rewritten and a name settled off was not in its features', () => {
    const { finish, plugins } = featurePlugins({ own: () => true, schema: FILE, settled: SETTLED });

    // a placeholder is deleted and a `features` block is nowhere in the module
    expect(
      transform(
        plugins[0]!,
        `export default { commands: { a: { feature: 'off', path: './a.js' } } };`,
        FILE
      )
    ).toMatchObject({ code: expect.not.stringContaining('off') });
    expect(finish()).toEqual([
      expect.objectContaining({
        file: FILE,
        message: expect.stringContaining('the `features` entry of "off", which is settled off'),
      }),
    ]);
  });
});

const fixture = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'discover',
  'folded-feature'
);

/** The one name of a feature that occurs nowhere else in the repository, and a marker per place. */
const NAME = 'zqVioletRelic9';
const MARKERS = [
  'VIOLET_INLINE_MARKER',
  'VIOLET_MODULE_MARKER',
  'VIOLET_HEAVY_MARKER',
  'VIOLET_GLOW_MARKER',
];

/** Runs the toolchain with both streams captured, as `settle-features.test.ts` does. */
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

/** Every byte a build wrote, as one string: the code, the maps, the names of the files. */
function everything(dir: string): string {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.name}\n${readFileSync(join(entry.parentPath, entry.name), 'utf-8')}`)
    .join('\n');
}

describe('sigil build, folding settled features out of the code', () => {
  let exitCode: typeof process.exitCode;
  let out: string;
  let app: string;

  beforeEach(() => {
    exitCode = process.exitCode;
    out = tempDir('sigil-fold-out-');
    app = linkedFixture(fixture, 'sigil-fold-app-');
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  /** Builds the app with `sigil.json` holding `features`, and maps unless told not to. */
  async function build(features?: unknown, ...flags: string[]) {
    if (features !== undefined) {
      writeFileSync(join(app, 'sigil.json'), JSON.stringify({ features }));
    }

    return sigil('build', app, '--out', out, ...flags);
  }

  /** Asks the built app, with the list variable its schema's name makes. */
  function ask(argv: string[], features = '') {
    return spawnSync(process.execPath, [join(out, 'folded-feature.mjs'), ...argv], {
      cwd: tmpdir(),
      encoding: 'utf-8',
      env: { ...process.env, FOLDAPP_FEATURES: features },
    });
  }

  it('should keep the feature everywhere when nothing is settled, which is what makes the rest a check', async () => {
    await build();
    const bytes = everything(out);

    expect(process.exitCode).toBeFalsy();
    expect(bytes).toContain(NAME);
    for (const marker of ['VIOLET_MODULE_MARKER', 'VIOLET_HEAVY_MARKER', 'VIOLET_GLOW_MARKER']) {
      expect(bytes, marker).toContain(marker);
    }
    expect(bytes).toContain('"sourcesContent"');
    expect(ask(['open'], NAME).stdout).toContain('VIOLET_HEAVY_MARKER\nVIOLET_GLOW_MARKER');
  }, 60_000);

  it('should leave no byte of a feature settled off in anything the build wrote', async () => {
    const { err } = await build({ [NAME]: false });
    const bytes = everything(out);

    expect(process.exitCode, err).toBeFalsy();
    expect(err).toContain(`Settled ${NAME} off, leaving out 2 commands.`);
    // the name is in no output byte: not the code, not a map, not the name of a file
    expect(bytes).not.toContain(NAME);
    // nor is anything that only the feature reached: the routed module, the inline handler, and the
    // implementation `import()`ed inside the branch that asked
    for (const marker of MARKERS) {
      expect(bytes, marker).not.toContain(marker);
    }
    // the module behind the settled-off command is not a chunk
    expect(
      readdirSync(out, { recursive: true }).some((file) => String(file).includes('violet'))
    ).toBe(false);
    // and what is left is a control, so the above is a check: the neighbour is a chunk
    expect(
      readdirSync(out, { recursive: true }).some((file) => String(file).includes('open-'))
    ).toBe(true);
  }, 60_000);

  it('should write maps without the source they map when a feature is settled off, and with it otherwise', async () => {
    await build({ [NAME]: false });

    const maps = readdirSync(out, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith('.map'));

    expect(maps.length).toBeGreaterThan(0);
    for (const map of maps) {
      expect(readFileSync(join(out, map), 'utf-8'), map).not.toContain('sourcesContent');
    }

    // settled on leaves the name in, so there is nothing for the map to leave out
    const on = tempDir('sigil-fold-out-on-');
    writeFileSync(join(app, 'sigil.json'), JSON.stringify({ features: { [NAME]: true } }));
    await sigil('build', app, '--out', on);

    expect(everything(on)).toContain('"sourcesContent"');
  }, 60_000);

  it('should answer what the app asks of the feature as the build settled it, whatever the environment says', async () => {
    await build({ [NAME]: false });

    const open = ask(['open'], NAME);

    expect(open.status, open.stderr).toBe(0);
    // the read folded, the namespace read folded, the constant cell, and the refusal of a write
    expect(open.stdout).toBe(
      'open ran violet=false named=false amber=true cell=false refused=SIGIL_FEATURE_UNKNOWN\n'
    );
    // a feature nobody settled is still the environment's
    expect(ask(['open'], '-zqAmberKeep').stdout).toContain('amber=false');
    // the commands, the argument and the options it gated are absent, and refused
    for (const command of ['violet', 'inline']) {
      expect(ask([command], NAME).stderr, command).toContain(`Unexpected argument "${command}"`);
    }
    expect(ask(['open', '--tint'], NAME).stderr).toContain('Unknown option "--tint"');
    expect(ask(['--violet'], NAME).stderr).toContain('Unknown option "--violet"');
    expect(ask(['--amber', 'open']).stdout).toContain('open ran');
    // an undeclared spelling is read as a value, and a feature's is not
    expect(ask(['open', 'someone', 'more'], NAME).stderr).toContain('Unexpected argument');
    expect(ask(['--help'], NAME).stdout).not.toMatch(/violet|inline/i);
  }, 60_000);

  it('should settle a feature on: the gate goes, the implementation stays, and the write is refused', async () => {
    await build({ [NAME]: true });

    const open = ask(['open', '--tint', 'someone', 'more'], `-${NAME}`);

    expect(open.status, open.stderr).toBe(0);
    expect(open.stdout).toBe(
      'VIOLET_HEAVY_MARKER\nVIOLET_GLOW_MARKER\nopen ran violet=true named=true amber=true cell=true refused=SIGIL_FEATURE_SETTLED\n'
    );
    expect(ask(['violet'], `-${NAME}`).stdout).toContain('VIOLET_MODULE_MARKER');
    expect(ask(['--violet'], `-${NAME}`).status).toBe(0);
  }, 60_000);

  it('should hold only what is settled on in the frozen map', async () => {
    await build({ [NAME]: false, zqAmberKeep: true });

    // the one the map holds is the one whose name may stay; the other is in no byte of the output
    expect(everything(out)).not.toContain(NAME);
    expect(everything(out)).toContain('{"zqAmberKeep":true,"":false}');
    expect(ask(['open'], '-zqAmberKeep').stdout).toContain('amber=true');
  }, 60_000);

  it('should settle from --features over the file, as it does everywhere', async () => {
    await build({ [NAME]: true }, '--features', `-${NAME}`);

    expect(process.exitCode).toBeFalsy();
    expect(everything(out)).not.toContain(NAME);
    expect(ask(['open']).stdout).toContain('violet=false');
  }, 60_000);

  describe('refusing what it cannot settle', () => {
    /** Adds a module the app's command reaches, and builds with the feature settled off. */
    async function failing(source: string, file = join('src', 'commands', 'extra.js')) {
      const extra = join(app, file);

      writeFileSync(extra, source);
      writeFileSync(
        join(app, 'src', 'commands', 'open.js'),
        `import './extra.js';\n${readFileSync(join(app, 'src', 'commands', 'open.js'), 'utf-8')}`
      );

      return { ...(await build({ [NAME]: false })), extra: displayPath(file) };
    }

    it('should fail the build naming the file and the place, and write nothing', async () => {
      const { err, extra } = await failing(
        `import { getFeature } from '@ttylabs/sigil';\nexport const read = getFeature;\n`
      );

      expect(process.exitCode).toBe(1);
      expect(err).toContain(`${extra}:2:21`);
      expect(err).toContain('`getFeature` is used as a value rather than called');
      expect(existsSync(join(out, 'folded-feature.mjs'))).toBe(false);
    }, 60_000);

    it('should name the line the author wrote, below a declaration the build deleted', async () => {
      // the declarations fold deletes the item's five lines before the reads fold parses the
      // module, so the reads failure is found on line 4 of what it was handed and is on line 9
      const { err, extra } = await failing(
        [
          `import { getFeature } from '@ttylabs/sigil';`,
          `export const list = [`,
          `  {`,
          `    desc: 'x',`,
          `    feature: '${NAME}',`,
          `  },`,
          `  { desc: 'y' },`,
          `];`,
          `export const read = getFeature;`,
          ``,
        ].join('\n')
      );

      expect(process.exitCode).toBe(1);
      expect(err).toContain(`${extra}:9:21`);
      expect(err).toContain('`getFeature` is used as a value rather than called');
    }, 60_000);

    it('should fail on a declaration it cannot delete', async () => {
      const { err, extra } = await failing(
        `export const gated = { desc: 'x', feature: '${NAME}' };\n`
      );

      expect(process.exitCode).toBe(1);
      expect(err).toContain(`${extra}:1:22`);
      expect(err).toContain('the build can delete one only where it is an item of an array');
    }, 60_000);

    it('should not read a dependency or write to the app', async () => {
      // a module under node_modules is the dependency's own: it is not the app's to rewrite or refuse
      const dep = join(app, 'node_modules', 'gated-dep');
      const { mkdirSync } = await import('node:fs');

      mkdirSync(dep, { recursive: true });
      writeFileSync(
        join(dep, 'package.json'),
        '{ "name": "gated-dep", "type": "module", "main": "index.js" }'
      );
      writeFileSync(
        join(dep, 'index.js'),
        `export const table = { feature: '${NAME}', desc: 'kept' };\n`
      );
      const { err } = await failing(
        `import { table } from 'gated-dep';\nexport const t = table;\n`
      );

      expect(process.exitCode, err).toBeFalsy();
      expect(readFileSync(join(dep, 'index.js'), 'utf-8')).toContain(NAME);
    }, 60_000);

    it('should run an app whose dependency declares an option the settled feature gates, with it closed', async () => {
      // a module the build does not own keeps the name it is gated by, and the built app does not
      // declare that feature any more: the gate is closed, and not a crash
      const dep = join(app, 'node_modules', 'gated-dep');
      const { mkdirSync } = await import('node:fs');

      mkdirSync(dep, { recursive: true });
      writeFileSync(
        join(dep, 'package.json'),
        '{ "name": "gated-dep", "type": "module", "main": "index.js" }'
      );
      writeFileSync(
        join(dep, 'index.js'),
        `export const table = { '--deep': { desc: 'deep', feature: '${NAME}' } };\n`
      );
      const open = join(app, 'src', 'commands', 'open.js');
      writeFileSync(
        open,
        `import { table } from 'gated-dep';\n${readFileSync(open, 'utf-8').replace(
          /options: \{ '--tint'[^\n]*\n/,
          'options: table,\n'
        )}`
      );

      const { err } = await build({ [NAME]: false });

      expect(process.exitCode, err).toBeFalsy();
      const ran = ask(['open'], NAME);
      expect(ran.status, ran.stderr).toBe(0);
      expect(ran.stdout).toContain('open ran violet=false');
      const refused = ask(['open', '--deep'], NAME);
      expect(refused.status).toBe(2);
      expect(refused.stderr).toContain('Unknown option "--deep"');
    }, 60_000);

    it('should fail the build when the schema is not a module of the app, so the name stays declared', async () => {
      // the schema is re-exported from a directory the app does not own, so nothing is rewritten
      // there, and a name settled off that stayed declared could be switched on by the person
      // running the app
      const outside = tempDir('sigil-fold-schema-');
      const schema = readFileSync(join(app, 'src', 'index.js'), 'utf-8').replace(
        /'\.\/commands\/(\w+)\.js'/g,
        (_all, name: string) => JSON.stringify(join(app, 'src', 'commands', `${name}.js`))
      );

      writeFileSync(join(outside, 'schema.js'), schema);
      writeFileSync(
        join(app, 'src', 'index.js'),
        `export { default } from ${JSON.stringify(displayPath(relative(join(app, 'src'), join(outside, 'schema.js'))))};\n`
      );

      const { err } = await build({ [NAME]: false });

      expect(process.exitCode).toBe(1);
      expect(err).toContain(`the \`features\` entry of "${NAME}", which is settled off`);
      expect(existsSync(join(out, 'folded-feature.mjs'))).toBe(false);
    }, 60_000);
  });
});
