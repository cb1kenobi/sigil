import { extractCommand } from '../../src/build/extract.js';
import { describe, it, expect } from 'vitest';

/**
 * What `sigil build` can read out of a command module without importing it.
 *
 * The whole reason this exists is that a lazily loaded command appears in help
 * by name alone, because its `desc` is inside the module and reading it means
 * importing it. Filesystem routing makes that the common case rather than a
 * rare one, so the build reads each module statically and bakes the answer in.
 *
 * Every case here is one of three things: a spelling of a literal that has to
 * be read, a spelling of a computed value that has to be *reported* rather
 * than guessed at, and the handful where guessing would be silently wrong.
 */
describe('extracting a command module', () => {
  describe('a literal', () => {
    it('should lift a description and a hidden flag', () => {
      const { diagnostics, facts } = extractCommand(
        'build.js',
        `export default { desc: 'build the app', hidden: true, run: () => {} };`
      );
      expect(facts).to.deep.equal({ desc: 'build the app', hidden: true });
      expect(diagnostics).to.deep.equal([]);
    });

    it('should read a template literal with nothing in it', () => {
      // `\`build the app\`` is a string somebody wrote, and refusing it would
      // make the two spellings of one thing disagree
      const { diagnostics, facts } = extractCommand(
        'build.ts',
        'export default { desc: `build the app` };'
      );
      expect(facts.desc).to.equal('build the app');
      expect(diagnostics).to.deep.equal([]);
    });

    it('should read a quoted key', () => {
      const { facts } = extractCommand('build.js', `export default { 'desc': 'quoted' };`);
      expect(facts.desc).to.equal('quoted');
    });

    it('should read false as a hidden flag rather than as nothing', () => {
      // `undefined` and `false` are different answers: one is "the module said
      // nothing" and the other is "the module said no"
      const { facts } = extractCommand('a.js', `export default { hidden: false };`);
      expect(facts.hidden).to.equal(false);
    });

    it('should leave a module that declares neither with no facts and no complaints', () => {
      const { diagnostics, facts } = extractCommand('a.js', `export default { run: () => {} };`);
      expect(facts).to.deep.equal({});
      expect(diagnostics).to.deep.equal([]);
    });
  });

  describe('a translated description', () => {
    /** A module that imports the tag and describes itself with it. */
    const mod = (body: string, importer = `import { __ } from '@ttylabs/sigil/i18n';`) =>
      `${importer}\nexport default { ${body} };`;

    it('should lift the catalog key and say that it is one', () => {
      // a tagged template is not a string literal, so this was reported as
      // computed and the command was listed by name alone -- with the key
      // sitting right there in the source. What the generated tree then
      // carries is `() => __\`...\``, so the built app renders it through its
      // own catalog rather than baking the English in
      const { diagnostics, facts } = extractCommand(
        'build.js',
        mod('desc: __`build the app`, run: () => {}')
      );
      expect(facts).to.deep.equal({ desc: 'build the app', descTranslated: true });
      expect(diagnostics).to.deep.equal([]);
    });

    it('should lift it under whatever name the import was given', () => {
      const { facts } = extractCommand(
        'build.js',
        mod('desc: L`build the app`', `import { __ as L } from '@ttylabs/sigil/i18n';`)
      );
      expect(facts).to.deep.equal({ desc: 'build the app', descTranslated: true });
    });

    it('should lift it through a namespace import', () => {
      const { facts } = extractCommand(
        'build.js',
        mod('desc: t.__`build the app`', `import * as t from '@ttylabs/sigil/i18n';`)
      );
      expect(facts).to.deep.equal({ desc: 'build the app', descTranslated: true });
    });

    it('should lift it through parentheses around the tag', () => {
      // `(__)` is a `ParenthesizedExpression` where the tag goes, which is the
      // shape `bindingName()` unwraps
      const { facts } = extractCommand('build.js', mod('desc: (__)`build the app`'));
      expect(facts).to.deep.equal({ desc: 'build the app', descTranslated: true });
    });

    it('should lift it through parentheses around the whole tagged template', () => {
      // and this is the other one: here the *value* is the
      // `ParenthesizedExpression`, so it is `translatedKey()`'s own unwrap that
      // reaches it. Two shapes rather than one, because a test that used only
      // the first passed with the second unwrap deleted
      const { facts } = extractCommand('build.js', mod('desc: (__`build the app`)'));
      expect(facts).to.deep.equal({ desc: 'build the app', descTranslated: true });
    });

    it('should report an interpolated one as the interpolation rather than as computed', () => {
      // said separately on purpose: "computed rather than a string literal"
      // about a `__` tag whose neighbour lifted perfectly well names nothing
      // the author can act on
      const { diagnostics, facts } = extractCommand('build.js', mod('desc: __`build ${target}`'));
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain('translated string with a value interpolated');
    });

    it('should leave a tag the module did not import alone', () => {
      // a local `__` is not the import, which is the rule `findTemplates()`
      // already keeps: the binding is the question, not the spelling
      const { diagnostics, facts } = extractCommand(
        'build.js',
        'const __ = (s) => s.raw[0];\nexport default { desc: __`build the app` };'
      );
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics[0]!.message).to.contain('"desc" is computed');
    });

    it('should leave a tag imported from somewhere else alone', () => {
      const { facts, diagnostics } = extractCommand(
        'build.js',
        mod('desc: __`build the app`', `import { __ } from 'some-other-i18n';`)
      );
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics[0]!.message).to.contain('"desc" is computed');
    });

    it('should leave a name the module rebinds alone', () => {
      // `reboundNames()` is module-wide, which is the whole reason the tag is
      // called `__` rather than `t`
      const { facts, diagnostics } = extractCommand(
        'build.js',
        `import { __ } from '@ttylabs/sigil/i18n';
        function f(__) { return __; }
        export default { desc: __\`build the app\` };`
      );
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics[0]!.message).to.contain('"desc" is computed');
    });

    it('should not mark a plain string as translated', () => {
      const { facts } = extractCommand('build.js', mod(`desc: 'build the app'`));
      expect(facts).to.deep.equal({ desc: 'build the app' });
    });
  });

  describe('the wrappers that change nothing', () => {
    it('should look through command()', () => {
      // `command()` is documented as the identity function and exists only so
      // inference reaches a nested literal, so what it wraps says exactly what
      // the bare literal says
      const { facts } = extractCommand(
        'a.ts',
        `import { command } from '@ttylabs/sigil';
         export default command({ desc: 'wrapped' });`
      );
      expect(facts.desc).to.equal('wrapped');
    });

    it('should look through satisfies and as', () => {
      expect(
        extractCommand('a.ts', `export default { desc: 'sat' } satisfies Command;`).facts.desc
      ).to.equal('sat');
      expect(
        extractCommand('a.ts', `export default { desc: 'as' } as Command;`).facts.desc
      ).to.equal('as');
    });

    // SIG-575: `unwrapShallow()` gained the angle-bracket assertion in SIG-569 and
    // only `schema-module.ts` had a test, so a lift that stopped seeing through
    // `<T>{ ... }` went back to "help will list this command by name alone" with
    // nothing failing. `.ts` and never `.tsx`, where `<T>x` is JSX
    it.each([
      ['<T>', "<Command>{ desc: 'x', hidden: true }"],
      ['as', "{ desc: 'x', hidden: true } as Command"],
      ['satisfies', "{ desc: 'x', hidden: true } satisfies Command"],
    ])('should read a literal under %s as it reads the bare one', (_wrapper, written) => {
      const bare = extractCommand('a.ts', `export default { desc: 'x', hidden: true };`);
      const wrapped = extractCommand('a.ts', `export default ${written};`);
      expect(wrapped.facts).to.deep.equal({ desc: 'x', hidden: true });
      expect(wrapped.facts).to.deep.equal(bare.facts);
      expect(wrapped.diagnostics).to.deep.equal(bare.diagnostics);
      expect(wrapped.diagnostics).to.deep.equal([]);
    });

    it('should read a literal under `<T>` inside command() as well', () => {
      const { diagnostics, facts } = extractCommand(
        'a.ts',
        `import { command } from '@ttylabs/sigil';
         export default command(<Command>{ desc: 'inner' });`
      );
      expect(facts.desc).to.equal('inner');
      expect(diagnostics).to.deep.equal([]);
    });

    it('should look through parentheses', () => {
      expect(extractCommand('a.js', `export default ({ desc: 'paren' });`).facts.desc).to.equal(
        'paren'
      );
    });

    it('should not step into a call that takes more than the object', () => {
      // a wrapper doing anything more interesting than passing its argument
      // through almost always takes something else too, and reading the literal
      // out of one that transforms it is a wrong answer with no warning on it
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default withDefaults({ desc: 'inner' }, { desc: 'outer' });`
      );
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.severity).to.equal('warning');
    });

    // SIG-591: `?.` can make the call `undefined`, and a command that is `undefined`
    // when the module runs has no description to lift. The update-check reader
    // may read `wrap?.({ ... })` as the plain call and this one may not
    it('should not step into an optional call, which may be undefined', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default wrap?.({ desc: 'inner' });`
      );
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.severity).to.equal('warning');
    });
  });

  describe('a computed value', () => {
    it('should report a computed description rather than guess at it', () => {
      const { diagnostics, facts } = extractCommand(
        'deploy.js',
        `export default { desc: describe() };`
      );
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]).to.include({ file: 'deploy.js', line: 1, severity: 'warning' });
      expect(diagnostics[0]!.message).to.contain('"desc" is computed');
    });

    it('should report a concatenation, which is computed however simple it looks', () => {
      const { diagnostics, facts } = extractCommand('a.js', `export default { desc: 'a' + 'b' };`);
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics[0]!.message).to.contain('"desc" is computed');
    });

    it('should report a template literal that interpolates', () => {
      const { facts, diagnostics } = extractCommand(
        'a.js',
        'export default { desc: `build ${target}` };'
      );
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics[0]!.message).to.contain('"desc" is computed');
    });

    it('should report a shorthand, which names a binding rather than a value', () => {
      const { facts, diagnostics } = extractCommand(
        'a.js',
        `const desc = 'x';
        export default { desc };`
      );
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics[0]!.message).to.contain('"desc" is computed');
    });

    it('should read a computed key that is a string, and not one that is a name', () => {
      // `['desc']` is `desc` and `[key]` may be anything, and they used to be
      // the same thing here: a pass that reads one half of a construct it can tell
      // apart is no worse than one that reads both. `[key]` stays unread, and
      // beside an absent `desc` it is not reported, as it never was
      // (SIG-433, SIG-434)
      const read = extractCommand('a.js', `export default { ['desc']: 'sneaky' };`);
      expect(read.facts.desc).to.equal('sneaky');
      expect(read.diagnostics).to.deep.equal([]);

      const unread = extractCommand('a.js', `export default { [key]: 'sneaky' };`);
      expect(unread.facts.desc).to.equal(undefined);
    });

    it('should report an accessor', () => {
      const { facts, diagnostics } = extractCommand(
        'a.js',
        `export default { get desc() { return 'x'; } };`
      );
      expect(facts.desc).to.equal(undefined);
      expect(diagnostics[0]!.message).to.contain('accessor');
    });

    it('should refuse a non-boolean hidden rather than read it as truthy', () => {
      // the runtime throws on a non-boolean `hidden` rather than coercing it,
      // so reading this as `true` would bake a value the app refuses to start
      // with
      const { facts, diagnostics } = extractCommand('a.js', `export default { hidden: 1 };`);
      expect(facts.hidden).to.equal(undefined);
      expect(diagnostics[0]!.message).to.contain('"hidden" is computed');
    });

    it('should carry a line and a column to the value rather than to the file', () => {
      const { diagnostics } = extractCommand('a.js', `export default {\n\tdesc: compute(),\n};`);
      expect(diagnostics[0]).to.include({ line: 2 });
      expect(diagnostics[0]!.column).to.be.greaterThan(1);
    });
  });

  describe('a default export that is a reference', () => {
    // not a style anybody chose: `--isolatedDeclarations` refuses to infer a
    // default export, so an app that has it on cannot write the literal
    // inline -- and this toolchain is one of those apps, so a lift that
    // stopped at the reference reported "help will list this command by name
    // alone" about every one of its own commands
    it('should follow `export default cmd` to the const it names', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `const cmd = { desc: 'x' };\nexport default cmd;`
      );
      expect(facts).to.deep.equal({ desc: 'x' });
      expect(diagnostics).to.have.lengthOf(0);
    });

    it.each(['cmd as Command', 'cmd satisfies Command', '<Command>cmd', '(cmd)', 'cmd!'])(
      'should follow `export default %s`, which is the same statement with syntax on it',
      (written) => {
        // the reference was checked raw, so a type assertion on it declined a
        // command the bare form read
        const { diagnostics, facts } = extractCommand(
          'a.ts',
          `const cmd = { desc: 'x' };\nexport default ${written};`
        );
        expect(facts).to.deep.equal({ desc: 'x' });
        expect(diagnostics).to.have.lengthOf(0);
      }
    );

    it('should follow `export { cmd as default }` the same way', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `const cmd = { desc: 'x' };\nexport { cmd as default };`
      );
      expect(facts).to.deep.equal({ desc: 'x' });
      expect(diagnostics).to.have.lengthOf(0);
    });

    it('should follow one through the wrappers that change nothing', () => {
      // `command()` is the identity function, and it is what every command
      // module in this repo is written with
      const { facts } = extractCommand(
        'a.js',
        `const cmd = command({ desc: 'x' });\nexport default cmd;`
      );
      expect(facts).to.deep.equal({ desc: 'x' });
    });

    it('should follow one the const exports in place', () => {
      const { facts } = extractCommand(
        'a.js',
        `export const cmd = { desc: 'x' };\nexport default cmd;`
      );
      expect(facts).to.deep.equal({ desc: 'x' });
    });

    it('should refuse a `let`, which can be reassigned before the module runs', () => {
      // what the binding held when the file was read is not what it holds
      // when the module runs, and a lift that guessed would bake a
      // description the app does not have
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `let cmd = { desc: 'x' };\ncmd = { desc: 'y' };\nexport default cmd;`
      );
      expect(facts).to.deep.equal({});
      expect(diagnostics[0]!.severity).to.equal('warning');
    });

    it('should warn when the reference does not resolve to a literal', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `const cmd = build();\nexport default cmd;`
      );
      expect(facts).to.deep.equal({});
      expect(diagnostics[0]!.severity).to.equal('warning');
    });

    it('should warn when the reference names nothing in the module', () => {
      const { diagnostics } = extractCommand(
        'a.js',
        `import cmd from './x.js';\nexport default cmd;`
      );
      expect(diagnostics[0]!.severity).to.equal('warning');
    });
  });

  describe('a default export it cannot read', () => {
    it('should report no default export at all as an error', () => {
      // a module the runtime would refuse too; the build is finding out first
      const { diagnostics } = extractCommand('a.js', `export const nope = 1;`);
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.severity).to.equal('error');
      expect(diagnostics[0]!.message).to.contain('no default export');
    });

    it('should report a function export as a warning', () => {
      const { diagnostics } = extractCommand('a.js', `export default function build() {}`);
      expect(diagnostics[0]!.severity).to.equal('warning');
      expect(diagnostics[0]!.message).to.contain('not an object literal');
    });
  });

  describe('a spread', () => {
    it('should report an absent description beside one as unknown rather than absent', () => {
      // the spread may well carry a `desc`, and nothing here can see it -- which
      // is the difference between a description the build missed and one nobody
      // wrote
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default { ...base, hidden: true };`
      );
      expect(facts.hidden).to.equal(true);
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain('spreads another object');
    });

    it('should say nothing when the object writes its own description anyway', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default { ...base, desc: 'mine' };`
      );
      expect(facts.desc).to.equal('mine');
      expect(diagnostics).to.deep.equal([]);
    });

    it('a computed desc written after a spread was also said to be one the spread might carry', () => {
      // SIG-421. A `desc` after the last spread decides whatever the spread
      // carried, so the only thing unknown about it is its own value -- which
      // the computed warning already says
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default { ...base, desc: f() };`
      );

      expect(facts).to.deep.equal({});
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain('"desc" is computed');
    });

    it('a desc or hidden written before a spread was lifted with no warning, though the spread wins at run time', () => {
      // SIG-352. Object-literal order is what the module runs with, so in
      // `{ desc: 'early', hidden: false, ...base }` both values are whatever
      // `base` carries -- and the build baked `early` and `false`
      const { diagnostics, facts } = extractCommand(
        'a.js',
        // `let`, so that the spread is of a name the build cannot resolve (SIG-440)
        `let base = { desc: 'from base', hidden: true };
         export default { desc: 'early', hidden: false, ...base, run() {} };`
      );

      // nothing baked for either key, which leaves the command where an
      // unbundled one is until its module loads
      expect(facts).to.deep.equal({});
      expect(diagnostics.map((d) => d.message)).to.deep.equal([
        '"desc" is written before a spread or a computed key, which may replace it when the module runs, so it cannot be read at build time; write "desc" after the last of them to have it appear in help',
        '"hidden" is written before a spread or a computed key, which may replace it when the module runs, so it cannot be read at build time; write "hidden" after the last of them, or this command will be listed in help until its module loads',
      ]);
      expect(diagnostics.map((d) => [d.severity, d.line])).to.deep.equal([
        ['warning', 2],
        ['warning', 2],
      ]);
    });

    it('should read a key written after the last spread, wherever the others are', () => {
      // the *last* spread is the one that matters: a key between two spreads
      // is as unknown as one before both
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default { hidden: true, ...a, desc: 'between', ...b, hidden: false };`
      );

      expect(facts).to.deep.equal({ hidden: false });
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain('"desc" is written before a spread');
    });

    it('should say nothing about a key before a spread that is written again after it', () => {
      // the later spelling wins whatever the spread carried, so the earlier one
      // is dead code rather than an unknown
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default { desc: 'first', ...base, desc: 'second' };`
      );

      expect(facts.desc).to.equal('second');
      expect(diagnostics).to.deep.equal([]);
    });

    it('should not lift a translated desc written before a spread', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `import { __ } from '@ttylabs/sigil/i18n';
         export default { desc: __\`early\`, ...base };`
      );

      expect(facts).to.deep.equal({});
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain('"desc" is written before a spread');
    });

    it('should warn once about a key written twice before a spread', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default { desc: 'a', desc: 'b', ...base };`
      );

      expect(facts).to.deep.equal({});
      expect(diagnostics.map((d) => d.message)).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain('"desc" is written before a spread');
    });

    it.each([
      ['a computed key naming another', `export default { desc: 'a', ['path']: 'x' };`],
      ['a template key naming another', 'export default { desc: `a`, [`path`]: 1 };'],
      [
        'a spread of a literal without it',
        `export default { desc: 'a', ...{ run() {}, ...{ hidden: true } } };`,
      ],
    ])(
      'a desc before %s was taken for one that may be replaced, though nothing can replace it',
      (_, source) => {
        // SIG-421, review round 2. Whether a later property may carry a key is
        // read rather than assumed, by the `lastReplacing()` the placeholder
        // read shares -- so the spelling before it is the one that runs
        const { diagnostics, facts } = extractCommand('a.js', source);

        expect(facts.desc).to.equal('a');
        expect(diagnostics).to.deep.equal([]);
      }
    );

    it.each([
      ['a spread of a literal that carries it', `export default { desc: 'a', ...{ desc: 'b' } };`],
      ['a nested one', `export default { desc: 'a', ...{ ...{ desc: 'b' } } };`],
      ['a string computed key', `export default { desc: 'a', ['desc']: 'b' };`],
    ])('should read the desc a literal puts after it, not the one before %s', (_, source) => {
      // SIG-433, SIG-434. The lift reads what the literal spells, as a
      // placeholder does -- `flatten()`'s list -- so a spread of an object
      // literal is what it holds and `['desc']` is `desc`. Read, not evaluated
      const { diagnostics, facts } = extractCommand('a.js', source);

      expect(facts.desc).to.equal('b');
      expect(diagnostics).to.deep.equal([]);
    });

    it.each([
      ['a spread of a call', `export default { desc: 'a', ...wrap({ run() {} }) };`],
      ['a key computed from a name', `export default { desc: 'a', [key]: 'b' };`],
    ])('should still read a desc before %s as unknown', (_, source) => {
      const { diagnostics, facts } = extractCommand('a.js', source);

      expect(facts).to.deep.equal({});
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain('"desc" is written before a spread');
    });

    it('said a spread that cannot carry a desc might carry one', () => {
      // SIG-421, review round 2
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default { hidden: true, ...{ run() {} } };`
      );

      expect(facts).to.deep.equal({ hidden: true });
      expect(diagnostics).to.deep.equal([]);
    });

    it.each([
      ['an array', `export default { desc: 'a', ...[1, 2] };`],
      ['a string', `export default { desc: 'a', ...'ab' };`],
      ['a template', 'export default { desc: `a`, ...`b${c}` };'],
      ['a boolean', `export default { desc: 'a', ...false };`],
      ['null', `export default { desc: 'a', ...null };`],
      ['a number and a bigint', `export default { desc: 'a', ...1, ...1n };`],
      ['a regular expression', `export default { desc: 'a', .../desc/ };`],
      ['undefined', `export default { desc: 'a', ...undefined, ...void 0, ...void f() };`],
      ['an array of null', `export default { desc: 'a', ...[null, , 1] };`],
      // what a conditional or a logical expression may carry is what its arms
      // may carry, so arms that hold no desc hold none (SIG-433)
      [
        'a conditional of two literals without one',
        `export default { desc: 'a', ...(flag ? { run() {} } : { run() {} }) };`,
      ],
      [
        'a conditional of a literal and nothing',
        `export default { desc: 'a', ...(flag ? { run() {} } : null) };`,
      ],
      ['a logical and of a literal', `export default { desc: 'a', ...(flag && { run() {} }) };`],
      [
        'a logical or of two literals',
        `export default { desc: 'a', ...({ hidden: true } || { run() {} }) };`,
      ],
      [
        'a symbol key',
        `export default { desc: 'a', [Symbol.for('desc')]: 0, [Symbol.iterator]: 0 };`,
      ],
      ['a number key', `export default { desc: 'a', [1]: 0 };`],
      ['a bigint key', `export default { desc: 'a', [1n]: 0 };`],
      ['a boolean key', `export default { desc: 'a', [true]: 0 };`],
      ['a null key', `export default { desc: 'a', [null]: 0 };`],
    ])(
      'a desc before a spread or computed key of %s was taken for one that may be replaced, though a literal like it carries no desc',
      (_, source) => {
        // SIG-421, review round 3. An array or a string spreads its indices, a
        // primitive spreads nothing, and a literal key is what `String()` makes
        // of it -- all read off the literal, nothing evaluated
        const { diagnostics, facts } = extractCommand('a.js', source);

        expect(facts.desc).to.equal('a');
        expect(diagnostics).to.deep.equal([]);
      }
    );

    it.each([
      ['a key built by an expression', `export default { desc: 'a', ['de' + 'sc']: 'b' };`],
      [
        'a conditional with a literal arm that holds one',
        `export default { desc: 'a', ...(flag ? { desc: 'b' } : { run() {} }) };`,
      ],
      [
        'a conditional with an arm that is a name',
        `export default { desc: 'a', ...(flag ? { run() {} } : base) };`,
      ],
      [
        'a logical and of a literal that holds one',
        `export default { desc: 'a', ...(flag && { desc: 'b' }) };`,
      ],
      ['a logical or with a name', `export default { desc: 'a', ...(base || { run() {} }) };`],
      ['a sequence', `export default { desc: 'a', ...(0, { run() {} }) };`],
    ])('should read a desc before %s as unknown, because nothing is evaluated', (_, source) => {
      // the rule is that literals are read and expressions are not evaluated,
      // which can only turn a bake into a warning and never bake a wrong value
      const { diagnostics, facts } = extractCommand('a.js', source);

      expect(facts).to.deep.equal({});
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain('"desc" is written before a spread');
    });

    it.each([
      ['an array holding a spread', `export default { desc: 'a', ...[...null] };`],
      ['an array holding a spread of a name', `export default { desc: 'a', ...[...items] };`],
    ])(
      'a desc before a spread of %s was baked, though that spread is not known to carry indices or nothing',
      (_, source) => {
        // SIG-421, review round 4. A spread inside an array is an expression
        // rather than a literal -- `[...null]` throws when the object is
        // evaluated -- so it is not read, and the array may carry anything
        const { diagnostics, facts } = extractCommand('a.js', source);

        expect(facts).to.deep.equal({});
        expect(diagnostics).to.have.lengthOf(1);
        expect(diagnostics[0]!.message).to.contain('"desc" is written before a spread');
      }
    );

    it.each([
      ['a regular expression key', `export default { desc: 'a', [/desc/]: 0 };`],
      ['one with flags', `export default { desc: 'a', [/desc/gi]: 0 };`],
    ])(
      'a desc before %s was taken for one that may be replaced, though String() makes it "/desc/..."',
      (_, source) => {
        // SIG-421, review round 4. A regular expression is a literal too, and
        // the key it converts to is its source between slashes
        const { diagnostics, facts } = extractCommand('a.js', source);

        expect(facts.desc).to.equal('a');
        expect(diagnostics).to.deep.equal([]);
      }
    );

    it('said a spread of an array might carry a desc', () => {
      // SIG-421, review round 3
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default { hidden: true, ...[1] };`
      );

      expect(facts).to.deep.equal({ hidden: true });
      expect(diagnostics).to.deep.equal([]);
    });

    it.each([
      ['an identifier', `const k = 'desc'; export default { desc: 'early', [k]: 'late' };`],
      ['a key after a spread', `export default { ...base, desc: 'early', [k]: 'late' };`],
    ])(
      'a desc written before a computed key holding %s was lifted, though the computed key may replace it',
      (_, source) => {
        // SIG-352. `[k]` may be `desc` as easily as anything else, which is the
        // spread's own case -- and the reason `keyedPackage()` refuses either
        const { diagnostics, facts } = extractCommand('a.js', source);

        expect(facts).to.deep.equal({});
        expect(diagnostics).to.have.lengthOf(1);
        expect(diagnostics[0]!.message).to.contain(
          '"desc" is written before a spread or a computed key'
        );
      }
    );
  });

  describe('a spread of a const that visibly holds no such key (SIG-730)', () => {
    it('should read a desc written before it, though the const is not sealed', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `const mixin = { run() {}, tags: [] };\nmixin.tags.push('x');\nexport default { desc: 'early', ...mixin };`
      );

      expect(facts).to.deep.equal({ desc: 'early' });
      expect(diagnostics).to.deep.equal([]);
    });

    it('should not say a spread may carry a desc nobody wrote, when the const holds none (SIG-731)', () => {
      // the same question from the other side: a desc spelled nowhere is absent,
      // not unknown, where nothing can have put one on the spread const
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `const mixin = { tags: [] };\nmixin.tags.push('x');\nexport default { ...mixin, run() {} };`
      );

      expect(facts).to.deep.equal({});
      expect(diagnostics).to.deep.equal([]);
    });

    it('should still say a spread may carry a desc once something writes one to the const', () => {
      const { diagnostics } = extractCommand(
        'a.js',
        `const mixin = { tags: [] };\nmixin.desc = 'late';\nexport default { ...mixin, run() {} };`
      );

      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain('which may carry a "desc" this cannot see');
    });

    it('should leave the desc unknown once a method of the const is called, which is handed it', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `const mixin = { run() {} };\nmixin.valueOf().desc = 'late';\nexport default { desc: 'early', ...mixin };`
      );

      expect(facts).to.deep.equal({});
      expect(diagnostics).to.have.lengthOf(1);
    });

    it('should leave the desc unknown once something writes one to the const', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `const mixin = { run() {} };\nmixin.desc = 'late';\nexport default { desc: 'early', ...mixin };`
      );

      expect(facts).to.deep.equal({});
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.message).to.contain(
        '"desc" is written before a spread or a computed key'
      );
    });
  });

  describe('a key written twice', () => {
    it.each([
      ['a computed value', `export default { desc: 'a', desc: f() };`, '"desc" is computed'],
      [
        'an accessor',
        `export default { desc: 'a', get desc() { return 'g'; } };`,
        '"desc" is an accessor',
      ],
      [
        'a computed hidden',
        `export default { hidden: true, hidden: flag };`,
        '"hidden" is computed',
      ],
    ])(
      'an earlier literal was baked beside a later %s, which is what runs',
      (_, source, warning) => {
        // SIG-352. The last spelling of a key is the one an object literal
        // keeps, so the earlier literal is not the module's value and the
        // warning's "by name alone" was false while it was baked
        const { diagnostics, facts } = extractCommand('a.js', source);

        expect(facts).to.deep.equal({});
        expect(diagnostics).to.have.lengthOf(1);
        expect(diagnostics[0]!.message).to.contain(warning);
      }
    );

    it('a later plain desc kept the earlier translated flag, baking prose as a catalog key', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `import { __ } from '@ttylabs/sigil/i18n';
         export default { desc: __\`key\`, desc: 'plain' };`
      );

      expect(facts).to.deep.equal({ desc: 'plain' });
      expect(diagnostics).to.deep.equal([]);
    });

    it.each([
      ['computed value', `export default { desc: f(), desc: 'a' };`, { desc: 'a' }],
      ['accessor', `export default { get desc() { return 'g'; }, desc: 'a' };`, { desc: 'a' }],
      ['computed hidden', `export default { hidden: flag, hidden: true };`, { hidden: true }],
      [
        'interpolated tag',
        `import { __ } from '@ttylabs/sigil/i18n';
         export default { desc: __\`a \${x}\`, desc: 'b' };`,
        { desc: 'b' },
      ],
    ])(
      'an earlier %s was warned about beside a later literal, which is what runs and was baked',
      (_, source, expected) => {
        // SIG-421. The reverse of the case above: the later literal was baked,
        // which is right, and the earlier spelling's warning -- "by name alone",
        // or "fall back to loading the module" -- was printed anyway, about a
        // value the module never runs with
        const { diagnostics, facts } = extractCommand('a.js', source);

        expect(facts).to.deep.equal(expected);
        expect(diagnostics).to.deep.equal([]);
      }
    );

    it('should read a later undefined as not declared, as the runtime does', () => {
      const { diagnostics, facts } = extractCommand(
        'a.js',
        `export default { desc: 'a', desc: undefined };`
      );

      expect(facts).to.deep.equal({});
      expect(diagnostics).to.deep.equal([]);
    });
  });

  describe('TypeScript', () => {
    it('should read a .ts module with types in it', () => {
      const { diagnostics, facts } = extractCommand(
        'deploy.ts',
        `import type { Command } from '@ttylabs/sigil';
         const target: string = 'prod';
         export default { desc: 'deploy', run: (): void => { void target; } } satisfies Command;`
      );
      expect(facts.desc).to.equal('deploy');
      expect(diagnostics).to.deep.equal([]);
    });

    it('should read a .cts module, which is CommonJS syntax with types', () => {
      // a `.cts` is CommonJS and exports with `module.exports`, so there is no
      // ESM default export to find -- which is a warning rather than a wrong
      // description
      const { diagnostics } = extractCommand(
        'edit.cts',
        `const cmd: unknown = { desc: 'edit' };\nmodule.exports = cmd;`
      );
      expect(diagnostics).to.have.lengthOf(1);
      expect(diagnostics[0]!.severity).to.equal('error');
    });
  });

  it('should throw on a module that does not parse rather than warn about it', () => {
    // guessing past a syntax error is how a build reports a missing description
    // for a file whose real problem is a missing brace
    expect(() => extractCommand('broken.js', `export default { desc:`)).to.throw(
      /Failed to parse broken\.js:1:/
    );
  });

  describe("a routed module's name, alias and default", () => {
    // SIG-316. A module is read after argv matched the name it is routed by,
    // so none of these can route anything. Only said when the caller knows the
    // module is routed, and only for what differs from the route
    const routing = (
      body: string,
      route = 'list',
      rest: { default?: boolean; gated?: string; index?: boolean } = {}
    ) => extractCommand('list.js', `export default { ${body} };`, { name: route, ...rest }).routing;

    it('should say nothing when it was not told what routes to the module', () => {
      const { routing: none } = extractCommand('a.js', `export default { name: 'a, b' };`);
      expect(none).to.deep.equal([]);
    });

    it('should warn about a spelling in the name string that the route does not have', () => {
      const [warning, ...rest] = routing(`name: 'list, ls'`);
      expect(rest).to.deep.equal([]);
      expect(warning?.severity).to.equal('warning');
      expect(warning?.message).toContain('"name" declares "ls", which does not route');
      expect(warning?.message).toContain("commands: { 'list, ls': ");
    });

    it('should warn about a rename, which is a spelling the route does not have', () => {
      expect(routing(`name: 'show'`)[0]?.message).toContain('"name" declares "show"');
    });

    it('should say nothing where the name repeats the route, in any prefix', () => {
      expect(routing(`name: 'list'`)).to.deep.equal([]);
      expect(routing(`name: 'list <dir>'`)).to.deep.equal([]);
      expect(routing(`name: 'list, ls'`, 'list, ls')).to.deep.equal([]);
      expect(routing(`name: '@ls, list'`, 'list, ls')).to.deep.equal([]);
    });

    it('should warn about a name it cannot read', () => {
      expect(routing(`name: spelling()`)[0]?.message).toContain('"name" is computed');
    });

    it('should warn about an alias, written either way', () => {
      expect(routing(`alias: 'ls'`)[0]?.message).toContain('"alias" declares "ls"');
      expect(routing(`alias: ['ls', 'l']`)[0]?.message).toContain('"alias" declares "ls", "l"');
      expect(routing(`alias: names`)[0]?.message).toContain('"alias" is not a list');
      expect(routing(`alias: 'ls'`, 'list, ls')).to.deep.equal([]);
    });

    it('should warn about a default that is not false, and name where to say it', () => {
      expect(routing(`default: true`)[0]?.message).toContain('"default" has no effect here');
      expect(routing(`default: true`)[0]?.message).toContain(
        "commands: { 'list': { default: true, path: "
      );
      expect(routing(`default: flag`)).to.have.lengthOf(1);
      expect(routing(`default: false`)).to.deep.equal([]);
    });

    it('should point each warning at the property it is about', () => {
      const [alias] = routing(`desc: 'x', alias: 'ls'`);
      expect(alias).to.include({ line: 1 });
      expect(alias?.column).to.equal(`export default { desc: 'x', `.length + 1);
    });

    it('should keep them out of the diagnostics a placeholder description silences', () => {
      const result = extractCommand('a.js', `export default { alias: 'ls' };`, { name: 'a' });
      expect(result.diagnostics).to.deep.equal([]);
      expect(result.routing).to.have.lengthOf(1);
    });

    it('should treat an explicit undefined as not declared, the way the runtime does', () => {
      // `placeholderRouting()` reads these as absent, and a warning about a
      // declaration the runtime does not see is a false one
      expect(routing(`name: undefined`)).to.deep.equal([]);
      expect(routing(`alias: undefined`)).to.deep.equal([]);
      expect(routing(`default: undefined`)).to.deep.equal([]);
      expect(routing(`name: void 0, alias: void 0`)).to.deep.equal([]);
    });

    it("a module's feature that differed from its placeholder's was not warned about, since only whether there was one was recorded (SIG-1366)", () => {
      // help lists the command by the route's feature, and once the module loads it is
      // refused unless the module's is on too: listed, then `Unexpected argument`
      const differs = '"feature" "b" differs from the "a" that "list" is routed with';
      expect(routing(`feature: 'b'`, 'list', { gated: 'a' })[0]?.message).toContain(differs);
      expect(routing(`feature: 'b'`, 'list', { gated: 'a' })[0]?.message).toContain(
        'on the schema key that routes it'
      );
      // repeating the route's feature says nothing wrong
      expect(routing(`feature: 'a'`, 'list', { gated: 'a' })).to.deep.equal([]);
      // a feature this cannot read does not repeat anything
      expect(routing(`feature: flag`, 'list', { gated: 'a' })[0]?.message).toContain(
        'a "feature" this cannot read differs from the "a"'
      );
      // and with no gate on the route, the module's is the only one and applies late
      expect(routing(`feature: 'b'`)[0]?.message).toContain(
        '"feature" gates this command only once its module is loaded'
      );
      expect(routing(`desc: 'x'`, 'list', { gated: 'a' })).to.deep.equal([]);
    });

    it('should say nothing when the placeholder declares the default too', () => {
      expect(routing(`default: true`, 'list', { default: true })).to.deep.equal([]);
      expect(routing(`default: true`, 'list', { default: false })).to.have.lengthOf(1);
      // a value this cannot read does not repeat anything
      expect(routing(`default: flag`, 'list', { default: true })).to.have.lengthOf(1);
    });

    it('should say a spelling written twice once, in the message and in the example', () => {
      const [alias] = routing(`alias: ['ls', 'ls']`);
      expect(alias?.message).toContain('declares "ls", which');
      expect(alias?.message).toContain("commands: { 'list, ls': ");
      const [name] = routing(`name: 'list, ls, ls'`);
      expect(name?.message).toContain('declares "ls", which');
    });

    it('should name the directory in the advice for an index module', () => {
      // a key pointed at `db/index.ts` is one command with no subcommands, so
      // `database migrate` stops working; pointed at `./db` it keeps them
      const [first, second] = routing(`alias: 'database', default: true`, 'db', { index: true });
      expect(first?.message).toContain("commands: { 'db, database': './path/to/this-directory' }");
      // and `default` has nowhere to go: a key's string value is the only thing
      // that walks a directory and it cannot carry `default`, while an object's
      // `path` is imported as a file and a directory there crashes from source
      expect(second?.message).toContain('cannot be made the default from the schema');
      expect(second?.message).not.toContain('path:');
      expect(routing(`alias: 'database'`, 'db')[0]?.message).toContain('./path/to/this-file');
    });

    describe('through a spread', () => {
      // SIG-726. `unroutable()` read the keys written in the literal and nothing a
      // spread carried, so `{ ...base, run }` with a `name` in `base` was said
      // nothing about, though the runtime reads the name through the spread
      const routed = (source: string) =>
        extractCommand('list.js', source, { name: 'list' }).routing;

      it('should read a name, an alias and a default a literal spread carries', () => {
        const [name, alias, fallback, ...rest] = routed(
          `export default { ...{ name: 'list, ls', alias: 'l', default: true }, run() {} };`
        );
        expect(rest).to.deep.equal([]);
        expect(name?.message).toContain('"name" declares "ls", which does not route');
        expect(alias?.message).toContain('"alias" declares "l", which does not route');
        expect(fallback?.message).toContain('"default" has no effect here');
      });

      it('should read them off a const nothing else touches, and point at the spread', () => {
        const source = [
          `const base = { alias: 'ls' };`,
          ``,
          `export default {`,
          `  desc: 'x',`,
          `  ...base,`,
          `  run() {},`,
          `};`,
        ].join('\n');
        const [alias, ...rest] = routed(source);
        expect(rest).to.deep.equal([]);
        expect(alias?.message).toContain('"alias" declares "ls", which does not route');
        // the `alias` is the const's text, and the line the author can change is
        // the spread that brought it in, not the declaration at the top
        expect(alias).to.include({ column: 3, line: 5 });
      });

      it('should say a spread it cannot read may carry them, and name which', () => {
        for (const declaration of [
          `let base = { name: 'x' };`,
          `const base = { name: 'x' };\nbase.name = 'list, ls';`,
          `const base = load();`,
        ]) {
          const [warning, ...rest] = routed(
            `${declaration}\nexport default { ...base, run() {} };`
          );
          expect(rest, declaration).to.deep.equal([]);
          expect(warning?.severity).to.equal('warning');
          expect(warning?.message).toContain(
            'the default export spreads another object, which may carry "name", "alias" or "default" this cannot see'
          );
          expect(warning?.message).toContain('so none of them can route from here');
          expect(warning?.column, declaration).to.equal('export default { '.length + 1);
        }
      });

      it('should not ask about a key that is written, or a spread that cannot carry one', () => {
        // `name` is spelled after the spread, so only the other two are unknown
        const [warning, ...rest] = routed(`export default { ...base(), name: 'list' };`);
        expect(rest).to.deep.equal([]);
        expect(warning?.message).toContain('may carry "alias" or "default" this cannot see');
        // nothing a literal spreads can carry what it does not hold
        expect(routed(`export default { ...{ run() {} }, ...{ desc: 'x' } };`)).to.deep.equal([]);
        // a primitive and an array spread indices, which are not these keys
        expect(routed(`export default { ...[1, 2], ...'ab', run() {} };`)).to.deep.equal([]);
      });

      it('should say a spelling written before a spread may be replaced by it', () => {
        // the written spelling is what it is, and what a later spread may replace
        // is one more thing it may carry
        const [warning, ...rest] = routed(`export default { name: 'list', ...m, run() {} };`);
        expect(rest).to.deep.equal([]);
        expect(warning?.message).toContain(
          'may carry "name", "alias" or "default" this cannot see'
        );
        // `undefined` is not declared, so a spread after it is the same question
        const undefinedName = routed(
          `export default { name: undefined, ...m, alias: 'x', default: false };`
        ).find((each) => each.message.includes('may carry'));
        expect(undefinedName?.message).toContain('may carry "name" this cannot see');
      });

      it('should ask each spread for what it can carry, and point at it', () => {
        const source = [
          `export default {`,
          `  ...(on && { alias: 'q' }),`,
          `  ...m,`,
          `  run() {},`,
          `};`,
        ].join('\n');
        const [conditional, other, ...rest] = routed(source);
        expect(rest).to.deep.equal([]);
        // the conditional can carry an alias and nothing else, and `m` all three
        expect(conditional?.message).toContain('may carry "alias" this cannot see');
        expect(conditional).to.include({ column: 3, line: 2 });
        expect(other?.message).toContain('may carry "name", "alias" or "default" this cannot see');
        expect(other).to.include({ column: 3, line: 3 });
      });

      it('should say each of two spreads may carry what the module does not spell', () => {
        const [first, second, ...rest] = routed(`export default { name: 'list', ...a, ...b };`);
        expect(rest).to.deep.equal([]);
        for (const warning of [first, second]) {
          expect(warning?.message).toContain(
            'may carry "name", "alias" or "default" this cannot see'
          );
        }
        expect(first?.column).to.be.lessThan(second!.column!);
      });

      it('should say a computed key may be one of them, and read one written as a string', () => {
        const [computed] = routed(`export default { [key]: 1, run() {} };`);
        expect(computed?.message).toContain('has a computed key, which may carry "name"');
        const [quoted, ...rest] = routed(`export default { ['name']: 'list, ls' };`);
        expect(rest).to.deep.equal([]);
        expect(quoted?.message).toContain('"name" declares "ls"');
      });

      it('should still say nothing for a module that spreads and repeats its route', () => {
        expect(
          routed(`export default { ...{ name: 'list', alias: [] }, run() {} };`)
        ).to.deep.equal([]);
      });
    });

    describe('in a walked directory', () => {
      // SIG-324. A walked route has no schema key to put a spelling on, and the
      // `commands.json` beside it is the place that routes one -- so that is
      // what the advice names, with the entry that says it
      const walked = (body: string, rest: { index?: boolean; name?: string } = {}) =>
        extractCommand('list.js', `export default { ${body} };`, {
          manifest: { file: 'commands.json', key: 'list' },
          name: rest.name ?? 'list',
          ...(rest.index ? { index: true } : {}),
        }).routing;

      it("should point a name's extra spelling at the commands.json beside the module", () => {
        const [name] = walked(`name: 'list, ls'`);
        expect(name?.message).toContain('"name" declares "ls", which does not route');
        expect(name?.message).toContain(
          'declare it in the commands.json beside this module instead, such as `{ "list": { "alias": ["ls"] } }`'
        );
        expect(name?.message).not.toContain('commands: {');
      });

      it('should point an alias there too, and a default', () => {
        expect(walked(`alias: ['ls', 'l']`)[0]?.message).toContain(
          '`{ "list": { "alias": ["ls", "l"] } }`'
        );
        expect(walked(`default: true`)[0]?.message).toContain('`{ "list": { "default": true } }`');
      });

      it('should say nothing about a spelling the commands.json already routes', () => {
        // the walk joins the entry's alias onto the name it is routed by
        expect(walked(`alias: 'ls'`, { name: 'list, ls' })).to.deep.equal([]);
      });

      it("should give a directory's index the file beside the directory, default and all", () => {
        // which is what a walk can say and a schema key cannot
        const [alias, fallback] = walked(`alias: 'database', default: true`, { index: true });
        expect(alias?.message).toContain('the commands.json beside this directory');
        expect(fallback?.message).toContain('`{ "list": { "default": true } }`');
        expect(fallback?.message).not.toContain('can only be removed');
      });

      it('should name the spelling of the file the level has', () => {
        const [alias] = extractCommand('list.js', `export default { alias: 'ls' };`, {
          manifest: { file: 'commands.jsonc', key: 'list' },
          name: 'list',
        }).routing;
        expect(alias?.message).toContain('the commands.jsonc beside this module');
      });
    });
  });
});
