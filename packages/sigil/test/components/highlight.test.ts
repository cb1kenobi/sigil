import { diff } from '../../src/components/diff.js';
import { CODE_LANGUAGES, codeLanguage, highlightCode } from '../../src/components/highlight.js';
import { markdown } from '../../src/components/markdown.js';
import { type HighlightSpan, multiline, tokensOf } from '../../src/components/prompt.js';
import { TextArea } from '../../src/components/text-area.js';
import { renderToString } from '../../src/element/index.js';
import { FRAMEWORK_CSS, TOKEN_ROLE, themedCascade } from '../../src/theme/index.js';
import { growthOf } from '../growth.js';
import { screenSetup, tick } from './helpers.js';
import { PerformanceObserver, performance } from 'node:perf_hooks';
import v8 from 'node:v8';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * `highlightCode()`: a lexer per language, and the four seams it feeds.
 *
 * Most of these read the spans as `[text, token]` pairs, which says what was
 * marked without anybody counting offsets by hand. The rest are the properties
 * every language has to keep -- in order, never overlapping, inside the code, and
 * linear on the inputs a lexer is classically quadratic on -- and the seams, each
 * handed `highlightCode` as it is.
 */

const ESC = String.fromCharCode(0x1b);

/** The marked stretches of some code, as the text and the token. */
function pairs(code: string, lang: string): [string, string][] {
  return highlightCode(code, lang).map((span) => [code.slice(span.start, span.end), span.token]);
}

/** The token a stretch of text was marked as, the first time it appears marked. */
function tokenOf(code: string, lang: string, text: string): string | undefined {
  return pairs(code, lang).find(([marked]) => marked === text)?.[1];
}

/** Something written in each language, touching most of what its lexer reads. */
const SAMPLES: Record<string, string> = {
  diff: [
    'diff --git a/x.ts b/x.ts',
    'index 1234..5678 100644',
    '--- a/x.ts',
    '+++ b/x.ts',
    '@@ -1,3 +1,3 @@ function f() {',
    ' context',
    '-old',
    '--- removed, not a header',
    '+new',
    '\\ No newline at end of file',
  ].join('\n'),
  js: [
    '#!/usr/bin/env node',
    "import { a } from 'b';",
    '// a comment',
    '/* a block',
    '   comment */',
    'const re = /ab+c[/]/gi, n = 0x1f + 1_000n + .5e-3;',
    'const t = `x ${a + `y ${b}`} z`;',
    'class Foo extends Bar { static x = null; }',
    'export default function f(x) { return x / 2 / g(this.default); }',
  ].join('\n'),
  json: '{\n  // a comment\n  "a": [1, -2.5e3, true, null],\n  "b": "c",\n  "d": oops\n}',
  markdown: [
    '# A title',
    '',
    'Some *em*, **strong**, `code` and a [link](https://x.dev).',
    '',
    '- item <https://y.dev>',
    '> quoted <!-- note -->',
    '',
    '```json',
    '{ "k": 1 }',
    '```',
    '',
    '---',
  ].join('\n'),
  sh: [
    '#!/bin/sh',
    'NAME=world # a comment',
    'for f in *.txt; do',
    '  echo "hello $NAME ${f%.txt}" \'raw $x\' 2>&1 | grep -v x',
    'done',
    'cat <<EOF',
    'body $x',
    'EOF',
    'if [ -n "$1" ]; then exit 1; fi',
  ].join('\n'),
  ts: [
    'interface A { b: string; type: number }',
    'type C = keyof A;',
    'export abstract class D implements A {}',
    'const e = f satisfies unknown as any;',
  ].join('\n'),
  yaml: [
    '--- # doc',
    'name: sigil',
    'version: 1.2',
    'on: true',
    'url: http://x.dev:80/a',
    'list:',
    '  - "quoted": yes',
    '  - &anchor !!str value',
    '  - *anchor',
    'flow: {a: 1, "b": [x, null]}',
    'script: |',
    '  echo one',
    '',
    '  echo two',
    'after: ~',
  ].join('\n'),
};

describe('highlightCode()', () => {
  describe('the languages', () => {
    it('should read every name a language goes by, and nothing it does not know', () => {
      expect(codeLanguage('TypeScript')).toBe('ts');
      expect(codeLanguage(' yml ')).toBe('yaml');
      expect(codeLanguage('mjs')).toBe('js');
      expect(codeLanguage('zsh')).toBe('sh');
      expect(codeLanguage('patch')).toBe('diff');
      expect(codeLanguage('md')).toBe('markdown');
      expect(codeLanguage('python')).toBeUndefined();
      expect(codeLanguage('constructor')).toBeUndefined();
      expect(codeLanguage(undefined)).toBeUndefined();
      for (const language of CODE_LANGUAGES) {
        expect(codeLanguage(language)).toBe(language);
      }
    });

    it('should mark nothing in a language it does not know, rather than guess', () => {
      expect(highlightCode('const a = 1', 'python')).toEqual([]);
      expect(highlightCode('const a = 1')).toEqual([]);
    });

    it.each(Object.keys(SAMPLES))(
      'should keep its %s spans in order, apart, inside the code and nameable',
      (lang) => {
        const code = SAMPLES[lang]!;
        const spans = highlightCode(code, lang);
        expect(spans.length).toBeGreaterThan(3);
        let last = 0;
        for (const span of spans) {
          expect(span.start).toBeGreaterThanOrEqual(last);
          expect(span.end).toBeGreaterThan(span.start);
          expect(span.end).toBeLessThanOrEqual(code.length);
          last = span.end;
        }
        // the validator every seam runs them through
        expect(() => tokensOf(code, spans)).not.toThrow();
      }
    );

    it('should give a role to every token it emits but the two Markdown leaves to a sheet', () => {
      const emitted = new Set(
        Object.entries(SAMPLES).flatMap(([lang, code]) =>
          highlightCode(code, lang).map((span) => span.token)
        )
      );
      const roleless = [...emitted].filter((token) => !TOKEN_ROLE.has(token)).sort();
      expect(roleless).toEqual(['emphasis', 'strong']);
    });

    it('should name only roles the framework sheet declares', () => {
      for (const role of new Set(TOKEN_ROLE.values())) {
        expect(FRAMEWORK_CSS, role).toContain(`.${role} {`);
      }
    });
  });

  describe('JavaScript and TypeScript', () => {
    const js = SAMPLES.js!;

    it('should read comments, the shebang and every kind of string', () => {
      expect(tokenOf(js, 'js', '#!/usr/bin/env node')).toBe('comment');
      expect(tokenOf(js, 'js', '// a comment')).toBe('comment');
      expect(tokenOf(js, 'js', '/* a block\n   comment */')).toBe('comment');
      expect(tokenOf(js, 'js', "'b'")).toBe('string');
    });

    it('should tell a regular expression from a division by what came before it', () => {
      expect(tokenOf(js, 'js', '/ab+c[/]/gi')).toBe('regexp');
      expect(pairs('a / b / c', 'js')).toEqual([]);
      expect(pairs('x = (a) / 2 / 3', 'js')).toEqual([
        ['2', 'number'],
        ['3', 'number'],
      ]);
      expect(pairs('return /x/.test(y)', 'js')).toEqual([
        ['return', 'keyword'],
        ['/x/', 'regexp'],
        ['test', 'function'],
      ]);
    });

    it('should read the code in a template hole, at any depth', () => {
      expect(pairs('`a ${b + `c ${d()}`} e`', 'js')).toEqual([
        ['`a ${', 'string'],
        ['`c ${', 'string'],
        ['d', 'function'],
        // two strings that touch are one span, which is the same cells
        ['}`} e`', 'string'],
      ]);
      expect(pairs('`${ {a: 1} }`', 'js')).toEqual([
        ['`${', 'string'],
        ['1', 'number'],
        ['}`', 'string'],
      ]);
    });

    it('should read numbers in every base', () => {
      expect(pairs('0x1f 0o17 0b101 1_000n .5 1e-3 2.', 'js').map(([, token]) => token)).toEqual(
        Array.from({ length: 7 }, () => 'number')
      );
    });

    it('should mark keywords, constants, calls and the names of types', () => {
      expect(tokenOf(js, 'js', 'class')).toBe('keyword');
      expect(tokenOf(js, 'js', 'Foo')).toBe('type');
      expect(tokenOf(js, 'js', 'Bar')).toBe('type');
      expect(tokenOf(js, 'js', 'null')).toBe('constant');
      expect(tokenOf(js, 'js', 'f')).toBe('function');
      expect(tokenOf(js, 'js', 'g')).toBe('function');
      expect(tokenOf('const MAX = 1', 'js', 'MAX')).toBe('constant');
    });

    it('should leave a member alone unless it is called', () => {
      expect(pairs('a.default + a.new + a.b', 'js')).toEqual([]);
      expect(pairs('a.b()', 'js')).toEqual([['b', 'function']]);
      // a spread is not a member access
      expect(pairs('[...Foo]', 'js')).toEqual([['Foo', 'type']]);
    });

    it('should read `from` as a keyword only before a module name', () => {
      expect(pairs("import a from 'b'", 'js')).toEqual([
        ['import', 'keyword'],
        ['from', 'keyword'],
        ["'b'", 'string'],
      ]);
      expect(pairs('const from = 1', 'js')).toEqual([
        ['const', 'keyword'],
        ['1', 'number'],
      ]);
    });

    it("should read TypeScript's words only as TypeScript", () => {
      const ts = SAMPLES.ts!;
      expect(tokenOf(ts, 'ts', 'interface')).toBe('keyword');
      expect(tokenOf(ts, 'ts', 'string')).toBe('type');
      expect(tokenOf(ts, 'ts', 'keyof')).toBe('keyword');
      expect(tokenOf(ts, 'ts', 'satisfies')).toBe('keyword');
      expect(tokenOf('interface A {}', 'js', 'interface')).toBeUndefined();
    });

    it('should read `type` as a keyword only where a name follows it', () => {
      expect(pairs('type C = D', 'ts')[0]).toEqual(['type', 'keyword']);
      expect(pairs('{ type: number }', 'ts')).toEqual([['number', 'type']]);
      expect(pairs('a.type', 'ts')).toEqual([]);
    });

    it('should stop an unclosed string at the end of its line', () => {
      expect(pairs("'abc\nconst", 'js')).toEqual([
        ["'abc", 'string'],
        ['const', 'keyword'],
      ]);
    });
  });

  describe('JSON', () => {
    const json = SAMPLES.json!;

    it('should tell a key from a string by the colon after it', () => {
      expect(tokenOf(json, 'json', '"a"')).toBe('property');
      expect(tokenOf(json, 'json', '"c"')).toBe('string');
      expect(pairs('{"a"\n  : 1}', 'json')[0]).toEqual(['"a"', 'property']);
    });

    it('should read numbers, the constants and JSONC comments', () => {
      expect(tokenOf(json, 'json', '-2.5e3')).toBe('number');
      expect(tokenOf(json, 'json', 'true')).toBe('constant');
      expect(tokenOf(json, 'json', 'null')).toBe('constant');
      expect(tokenOf(json, 'json', '// a comment')).toBe('comment');
    });

    it('should mark what JSON has no reading of as invalid, as one span', () => {
      expect(tokenOf(json, 'json', 'oops')).toBe('invalid');
      expect(pairs("{'a': 1x}", 'json')).toEqual([
        ["'a'", 'invalid'],
        ['1x', 'invalid'],
      ]);
    });
  });

  describe('shell', () => {
    const sh = SAMPLES.sh!;

    it('should mark the command each line runs, and keywords where a command would be', () => {
      expect(tokenOf(sh, 'sh', 'echo')).toBe('function');
      expect(tokenOf(sh, 'sh', 'grep')).toBe('function');
      expect(tokenOf(sh, 'sh', 'for')).toBe('keyword');
      expect(tokenOf(sh, 'sh', 'in')).toBe('keyword');
      expect(tokenOf(sh, 'sh', 'done')).toBe('keyword');
      expect(tokenOf(sh, 'sh', 'fi')).toBe('keyword');
      // an argument that happens to be a keyword is an argument
      expect(pairs('echo if then', 'sh')).toEqual([['echo', 'function']]);
    });

    it('should cut expansions out of a double-quoted string, and leave single quotes whole', () => {
      expect(pairs('"hello $NAME ${f%.txt}"', 'sh')).toEqual([
        ['"hello ', 'string'],
        ['$NAME', 'variable'],
        [' ', 'string'],
        ['${f%.txt}', 'variable'],
        ['"', 'string'],
      ]);
      expect(tokenOf(sh, 'sh', "'raw $x'")).toBe('string');
    });

    it('should read an assignment, and the loop variable, as variables', () => {
      expect(tokenOf(sh, 'sh', 'NAME')).toBe('variable');
      expect(pairs('for f in a', 'sh')).toEqual([
        ['for', 'keyword'],
        ['f', 'variable'],
        ['in', 'keyword'],
      ]);
      expect(pairs('case "$x" in', 'sh')).toEqual([
        ['case', 'keyword'],
        ['"', 'string'],
        ['$x', 'variable'],
        ['"', 'string'],
        ['in', 'keyword'],
      ]);
    });

    it('should step over a space it has no case for, rather than read nothing forever', () => {
      // a no-break space is `\s` to the word pattern and not a blank to the loop
      expect(pairs('a\u00a0b', 'sh')).toEqual([['a', 'function']]);
    });

    it('should start a comment only where a word starts', () => {
      expect(tokenOf(sh, 'sh', '# a comment')).toBe('comment');
      expect(pairs('echo a#b', 'sh')).toEqual([['echo', 'function']]);
    });

    it('should not read a redirection or a substitution as the next command', () => {
      expect(pairs('a 2>&1 b', 'sh')).toEqual([
        ['a', 'function'],
        ['2', 'number'],
      ]);
      expect(pairs('echo $(date) now', 'sh')).toEqual([
        ['echo', 'function'],
        ['date', 'function'],
      ]);
    });

    it('should read the command in a substitution inside a string, quotes and all', () => {
      expect(pairs('X="$(cd "$d" && pwd)/bin"', 'sh')).toEqual([
        ['X', 'variable'],
        ['"', 'string'],
        ['cd', 'function'],
        ['"', 'string'],
        ['$d', 'variable'],
        ['"', 'string'],
        ['pwd', 'function'],
        ['/bin"', 'string'],
      ]);
    });

    it('should read a `case` pattern as a word, and the command after it as a command', () => {
      expect(pairs('case $1 in\n  test) run ;;\n  *) echo ;;&\nesac', 'sh')).toEqual([
        ['case', 'keyword'],
        ['$1', 'variable'],
        ['in', 'keyword'],
        ['run', 'function'],
        ['echo', 'function'],
        ['esac', 'keyword'],
      ]);
    });

    it("should read a here-document's body as a string, up to its delimiter", () => {
      expect(tokenOf(sh, 'sh', 'body $x\n')).toBe('string');
      expect(pairs('cat <<-EOF\n\tone\n\tEOF\nls', 'sh')).toEqual([
        ['cat', 'function'],
        ['\tone\n', 'string'],
        ['ls', 'function'],
      ]);
    });
  });

  describe('YAML', () => {
    const yaml = SAMPLES.yaml!;

    it('should read a key by its colon, and not a colon inside a value', () => {
      expect(tokenOf(yaml, 'yaml', 'name')).toBe('property');
      expect(tokenOf(yaml, 'yaml', 'url')).toBe('property');
      expect(pairs('url: http://x.dev:80/a', 'yaml')).toEqual([['url', 'property']]);
      expect(tokenOf(yaml, 'yaml', '"quoted"')).toBe('property');
    });

    it('should read the scalars that are constants and numbers, and leave the rest plain', () => {
      expect(tokenOf(yaml, 'yaml', '1.2')).toBe('number');
      expect(tokenOf(yaml, 'yaml', 'true')).toBe('constant');
      expect(tokenOf(yaml, 'yaml', 'yes')).toBe('constant');
      expect(tokenOf(yaml, 'yaml', '~')).toBe('constant');
      expect(tokenOf(yaml, 'yaml', 'sigil')).toBeUndefined();
    });

    it('should read anchors, aliases, tags, comments and the document marker', () => {
      expect(tokenOf(yaml, 'yaml', '&anchor')).toBe('variable');
      expect(tokenOf(yaml, 'yaml', '*anchor')).toBe('variable');
      expect(tokenOf(yaml, 'yaml', '!!str')).toBe('type');
      expect(tokenOf(yaml, 'yaml', '# doc')).toBe('comment');
      expect(tokenOf(yaml, 'yaml', '---')).toBe('meta');
    });

    it('should read the keys and scalars inside a flow collection', () => {
      expect(pairs('flow: {a: 1, "b": [x, null]}', 'yaml')).toEqual([
        ['flow', 'property'],
        ['a', 'property'],
        ['1', 'number'],
        ['"b"', 'property'],
        ['null', 'constant'],
      ]);
    });

    it("should read a block scalar's lines as a string, blank lines and all", () => {
      expect(tokenOf(yaml, 'yaml', 'echo one')).toBe('string');
      expect(tokenOf(yaml, 'yaml', 'echo two')).toBe('string');
      expect(tokenOf(yaml, 'yaml', 'after')).toBe('property');
    });

    it("should end a list item's block scalar at the item's next key", () => {
      // a GitHub Actions step: the block belongs to `run`, whose column is past the
      // `- `, so `env` is the item's next key rather than more of the script
      const steps = ['steps:', '  - run: |', '      npm test', '    env:', '      CI: true'].join(
        '\n'
      );
      expect(pairs(steps, 'yaml')).toEqual([
        ['steps', 'property'],
        ['run', 'property'],
        ['npm test', 'string'],
        ['env', 'property'],
        ['CI', 'property'],
        ['true', 'constant'],
      ]);
      // and a block opened by a bare `- |` still runs to the item's own indent
      expect(pairs(['- |', '  one', '  two', '- three'].join('\n'), 'yaml')).toEqual([
        ['one', 'string'],
        ['two', 'string'],
      ]);
    });
  });

  describe('Markdown', () => {
    const md = SAMPLES.markdown!;

    it('should read the block structure', () => {
      expect(tokenOf(md, 'markdown', '# A title')).toBe('heading');
      expect(tokenOf(md, 'markdown', '```json')).toBe('meta');
      expect(tokenOf(md, 'markdown', '---')).toBe('meta');
      expect(tokenOf(md, 'markdown', '<!-- note -->')).toBe('comment');
    });

    it('should read the inline marks', () => {
      expect(tokenOf(md, 'markdown', '*em*')).toBe('emphasis');
      expect(tokenOf(md, 'markdown', '**strong**')).toBe('strong');
      expect(tokenOf(md, 'markdown', '`code`')).toBe('code');
      expect(tokenOf(md, 'markdown', '[link]')).toBe('link');
      expect(tokenOf(md, 'markdown', '(https://x.dev)')).toBe('string');
      expect(tokenOf(md, 'markdown', '<https://y.dev>')).toBe('link');
    });

    it('should highlight a fenced block in its own language, where it reads that one', () => {
      expect(tokenOf(md, 'markdown', '"k"')).toBe('property');
      expect(pairs('```python\nx = 1\n```', 'markdown')).toEqual([
        ['```python', 'meta'],
        ['x = 1', 'code'],
        ['```', 'meta'],
      ]);
    });

    it('should close a code span on a run of exactly as many backticks', () => {
      expect(pairs('a `` b ` c `` d', 'markdown')).toEqual([['`` b ` c ``', 'code']]);
    });

    it('should not read emphasis inside a word spelled with underscores', () => {
      expect(pairs('snake_case_name', 'markdown')).toEqual([]);
    });
  });

  describe('a diff', () => {
    const patch = SAMPLES.diff!;

    it('should read the lines a patch is made of', () => {
      expect(tokenOf(patch, 'diff', 'diff --git a/x.ts b/x.ts')).toBe('meta');
      expect(tokenOf(patch, 'diff', '--- a/x.ts')).toBe('meta');
      expect(tokenOf(patch, 'diff', '+++ b/x.ts')).toBe('meta');
      expect(tokenOf(patch, 'diff', '@@ -1,3 +1,3 @@')).toBe('hunk');
      expect(tokenOf(patch, 'diff', '-old')).toBe('deleted');
      expect(tokenOf(patch, 'diff', '+new')).toBe('inserted');
      expect(tokenOf(patch, 'diff', '\\ No newline at end of file')).toBe('comment');
    });

    it('should read a removed line that starts with dashes as removed, not as a header', () => {
      expect(tokenOf(patch, 'diff', '--- removed, not a header')).toBe('deleted');
    });
  });

  describe('linear time', () => {
    // Each shape is read at one size and at eight times it, and the larger must
    // cost less than three times eight, where linear is eight and quadratic
    // sixty-four. This was a 2-second deadline on a million characters, and no
    // deadline works everywhere (SIG-429): under CI's coverage the linear `(/[`
    // read took 1.7 s and 2.3 s on macOS runners, while a quadratic made of one
    // `indexOf()` per opener, which runs at memory speed, read the same million in
    // 2.4 s on a laptop without coverage. Coverage and a slow runner scale both
    // sides of a ratio alike.
    //
    // The measurement is `growthOf()` in `test/growth.ts`, shared with
    // `markdown-malformed.test.ts` (SIG-649): CPU time rather than wall time
    // (SIG-627), and a span rather than a floor (SIG-640). The reasons are written
    // there, beside the code they are about.
    const SIZE = 32 * 1024;

    // SIG-1251 DIAGNOSTIC
    const gcs: { at: number; ms: number; kind: number }[] = [];
    const rows: string[] = [];
    const obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        gcs.push({
          at: e.startTime,
          ms: e.duration,
          kind: (e as unknown as { detail: { kind: number } }).detail?.kind,
        });
      }
    });
    obs.observe({ entryTypes: ['gc'] });
    const windows: { row: number; t0: number; t1: number }[] = [];
    afterAll(async () => {
      await new Promise((r) => setTimeout(r, 100));
      const lines = rows.map((row, i) => {
        const w = windows[i]!;
        const inside = gcs.filter((g) => g.at >= w.t0 && g.at <= w.t1);
        const major = inside.filter((g) => g.kind === 4 || g.kind === 2);
        return `${row} gc ${inside.length}/${inside.reduce((a, g) => a + g.ms, 0).toFixed(0)}ms major ${major.length}/${major.reduce((a, g) => a + g.ms, 0).toFixed(0)}ms`;
      });
      console.log(`DIAG-1251\n${lines.join('\n')}`);
    });

    /** How much more a document `factor` times the size costs to highlight. */
    const growth = (
      lang: string,
      make: (size: number) => string,
      factor: number,
      limit: number
    ): number => {
      const args = [
        (code: string) => highlightCode(code, lang),
        make(SIZE),
        make(SIZE * factor),
        factor,
        `${lang}: ${make(12).slice(0, 12)}...`,
        undefined,
      ] as const;
      const heap = v8.getHeapStatistics();
      (globalThis as unknown as { __PLANT?: boolean }).__PLANT =
        lang === 'markdown' && make(12).startsWith('> a');
      const t0 = performance.now();
      const real = growthOf(...args, limit);
      const t1 = performance.now();
      (globalThis as unknown as { __PLANT?: boolean }).__PLANT = false;
      const firsts = [growthOf(...args, Infinity), growthOf(...args, Infinity)];
      windows.push({ row: rows.length, t0, t1 });
      rows.push(
        `${(rows.length + '').padStart(2)} ${lang} ${JSON.stringify(make(12).slice(0, 8))} limit ${limit} real ${real.toFixed(1)} in ${Math.round(t1 - t0)}ms, first looks ${firsts.map((f) => f.toFixed(1)).join(' ')}, heap used ${(heap.used_heap_size / 1048576).toFixed(0)}MB total ${(heap.total_heap_size / 1048576).toFixed(0)}MB`
      );
      return real;
    };

    const repeat =
      (unit: string) =>
      (size: number): string =>
        unit.repeat(Math.ceil(size / unit.length));
    const opened = (opener: string) => (size: number) => `${opener}${'a'.repeat(size)}`;

    // [language, text of a size, factor (8), the ratio it must stay under (3 times the factor)]
    const PATHOLOGICAL: [string, (size: number) => string, number?, number?][] = [
      ['js', opened('/*')],
      ['js', opened("'")],
      ['js', opened('`')],
      ['js', repeat('(/[')],
      ['js', repeat('`${')],
      ['js', repeat('a / ')],
      ['ts', repeat('type ')],
      ['json', repeat('"')],
      ['json', repeat('"a" ')],
      ['json', repeat('{[')],
      ['sh', repeat('${')],
      ['sh', repeat('"$')],
      ['sh', repeat('a[ ')],
      ['sh', repeat('<<')],
      ['sh', repeat('$(')],
      // a line is where a lexer's state turns over, so each one that keeps state
      // across lines is given a document of short lines (SIG-640): one line is
      // all the shapes above give it, and a cost per line is a cost per input
      // character on a line that long
      ['sh', repeat('<<a\n')],
      ['sh', repeat('a \\\n')],
      ['sh', repeat('if a\n')],
      ['sh', repeat('<<a\na\n')],
      // A subshell on every line keeps one state per line alive, and a read of 256 KB of
      // them is scavenged more than linearly where the young generation is small:
      // node 22 starts this shape with a 32 MB new space, node 26 with 64 and node 24
      // with 128, and its first look read a median of 23.0 on node 22 (11.8 to 29.6, 7 of
      // 20 over 24), 19.1 on 26 and 8.0 on 24, and 8 to 10 on every node when read alone
      // (SIG-1143). A growth that is a heap's and not the lexer's is not the check's to
      // call, so this shape alone is allowed 40, where a quadratic is 64 and read 57 to 61
      // with one planted in the paren stack. Every other shape keeps three times its factor.
      ['sh', repeat('(\n'), 8, 40],
      // every here-document queued on one line, and then closed by a line each
      [
        'sh',
        (size) => `${'<<a '.repeat(Math.ceil(size / 6))}\n${'a\n'.repeat(Math.ceil(size / 6))}`,
      ],
      ['js', repeat('// a\n')],
      ['js', repeat('a\n/ b\n')],
      ['js', repeat('`${\n')],
      ['ts', repeat('type a\n')],
      ['json', repeat('"a"\n')],
      ['json', repeat('// a\n')],
      ['yaml', repeat('a:a')],
      ['yaml', repeat('  ')],
      ['yaml', repeat('{"')],
      ['yaml', repeat('- ')],
      ['yaml', repeat('a: b\n')],
      ['yaml', repeat('- - a\n')],
      ['yaml', repeat('a: |\n  b\n')],
      ['yaml', repeat('"a\n')],
      ['yaml', repeat('a: [\n')],
      ['yaml', repeat('# a\n---\n')],
      ['markdown', repeat('[')],
      ['markdown', repeat('*')],
      ['markdown', repeat('_a')],
      ['markdown', repeat('![x](')],
      ['markdown', repeat('<a:')],
      ['markdown', repeat('<!--')],
      ['markdown', repeat('[a\n')],
      ['markdown', repeat('*a\n')],
      ['markdown', repeat('x\n')],
      ['markdown', repeat('```\n')],
      ['markdown', (size) => `\`\`\`\n${'a\n'.repeat(Math.ceil(size / 2))}`],
      ['markdown', repeat('<!--\n-->\n')],
      ['markdown', repeat('- a\n')],
      ['markdown', repeat('> a\n')],
      ['markdown', repeat('a\n===\n')],
      ['markdown', repeat('`a\n')],
      ['markdown', repeat('# a\n')],
      // a run of each length, so every opener is unclosed and a search per opener
      // is a scan of the rest of the line. There are only a square root of the
      // size of them, so that search is n^1.5, which grows 23-fold at eight times
      // the size and passes; at sixty-four times it grows 512-fold
      [
        'markdown',
        (size) => {
          const runs: string[] = [];
          for (let length = 1, total = 0; total < size; total += length + 1, length++) {
            runs.push('`'.repeat(length));
          }
          return runs.join('a');
        },
        64,
      ],
      ['diff', repeat('--- a\n')],
      ['diff', repeat('-a\n')],
      ['diff', repeat('+a\n')],
      ['diff', repeat('--- a\n+++ b\n')],
      ['diff', repeat('\\ No newline at end of file\n')],
      ['diff', repeat('diff --git a b\n')],
      ['diff', repeat('@@ -1 +1 @@\n')],
    ];

    it.each(PATHOLOGICAL)(
      'should read %s %#  in linear time',
      (lang, make, factor = 8, limit = 3 * factor) => {
        // the bound is what `growth()` samples towards (SIG-681), so it is one number
        expect(
          growth(lang, make, factor, limit),
          `${lang}: ${make(12).slice(0, 12)}...`
        ).toBeLessThan(limit);
      }
    );
  });
});

describe('the four seams, each handed highlightCode as it is', () => {
  it('should colour a markdown code block in the language its fence names', () => {
    const out = markdown('```json\n{ "key": 1 }\n```', {
      colorLevel: 1,
      env: {},
      highlight: highlightCode,
      platform: 'linux',
      width: 40,
    });
    // a key is a property, which is the accent; a number is info, which is blue
    expect(out).toContain(`${ESC}[36m"key"`);
    expect(out).toMatch(new RegExp(`${ESC}\\[34m1`));
  });

  it("should hand a diff's highlighter each file's own language, from its name", () => {
    const patch = [
      '--- a/config.json',
      '+++ b/config.json',
      '@@ -1 +1 @@',
      '-{ "a": 1 }',
      '+{ "a": 2 }',
      '--- /dev/null',
      '+++ b/run.sh',
      '@@ -0,0 +1 @@',
      '+echo hi',
    ].join('\n');
    const asked: (string | undefined)[] = [];
    const out = diff(
      { patch },
      {
        colorLevel: 1,
        env: {},
        highlight: (code, lang) => {
          asked.push(lang);
          return highlightCode(code, lang);
        },
        platform: 'linux',
        width: 60,
      }
    );

    // the deleted side of a new file is named /dev/null, so it takes the other's
    expect(asked).toEqual(['json', 'json', 'sh', 'sh']);
    expect(out).toContain(`${ESC}[36m"a"`);
    expect(out).toContain('echo');
  });

  it("should let a diff's `lang` beat the names, and name none for two unnamed texts", () => {
    const asked: (string | undefined)[] = [];
    const hook = (code: string, lang?: string): HighlightSpan[] => {
      asked.push(lang);
      return highlightCode(code, lang);
    };
    diff({ new: 'b', newName: 'x.ts', old: 'a', oldName: 'x.js' }, { highlight: hook });
    diff({ new: 'b', newName: 'x.ts', old: 'a' }, { highlight: hook, lang: 'yaml' });
    diff({ new: 'b', old: 'a' }, { highlight: hook });

    expect(asked).toEqual(['js', 'ts', 'yaml', 'yaml', undefined, undefined]);
  });

  it("should hand a text area's highlighter its `lang`", () => {
    const area = TextArea({ highlight: highlightCode, lang: 'ts', value: 'const n = 1' });
    const out = renderToString(area, {
      cascade: themedCascade(),
      colorLevel: 1,
      height: 1,
      width: 20,
    });

    expect(out).toMatch(new RegExp(`${ESC}\\[36mconst`));
    expect(out).toMatch(new RegExp(`${ESC}\\[34m1`));
    expect(() => TextArea({ lang: 7 as never })).toThrow(/lang to be a string/);
  });

  it("should hand the multiline prompt's highlighter its `lang`", async () => {
    const asked: (string | undefined)[] = [];
    const ui = screenSetup();
    const answer = multiline({
      ansi: ui.ansi,
      colorLevel: 1,
      highlight: (code, lang) => {
        asked.push(lang);
        return highlightCode(code, lang);
      },
      initial: 'a: true',
      lang: 'yaml',
      message: 'Config',
      terminal: ui.terminal,
    });

    ui.stdin.send('\u0004');
    await tick();
    expect(await answer).toBe('a: true');
    expect(asked[0]).toBe('yaml');
    expect(ui.output).toMatch(new RegExp(`${ESC}\\[(?:\\d+;)*36ma`));
  });
});

describe('highlightCode.lines', () => {
  const { lines } = highlightCode;
  const READ = ['diff', 'js', 'json', 'markdown', 'sh', 'ts', 'yaml'];

  /** What a text area does with the lexer for a whole value: a line at a time, state carried. */
  function folded(code: string, lang: string): HighlightSpan[] {
    let state: unknown = lines.start(lang);
    const rows = code.split('\n');
    const spans: HighlightSpan[] = [];
    let at = 0;
    for (const [index, text] of rows.entries()) {
      const done = lines.line(text, state, lines.peeks?.(state) ? rows[index + 1] : undefined);
      for (const span of done.spans) {
        spans.push({ ...span, end: at + span.end, start: at + span.start });
      }
      state = done.state;
      at += text.length + 1;
    }
    return spans;
  }

  it('should read the languages it can a line at a time, and say so for no others', () => {
    for (const lang of [
      ...READ,
      'md',
      'tsx',
      'jsx',
      'yml',
      'patch',
      'TypeScript',
      'jsonc',
      'bash',
      'zsh',
    ]) {
      expect(lines.start(lang), lang).not.toBeUndefined();
    }
    for (const lang of ['python', '', undefined]) {
      expect(lines.start(lang), String(lang)).toBeUndefined();
    }
  });

  it.each(READ)('should say what the whole value says, read a line at a time (%s)', (lang) => {
    const sample = SAMPLES[lang]!;
    // the sample's own lines, and then every prefix of it, each of which is a value
    // somebody typed their way to: an unclosed comment or template at every length
    for (let end = 0; end <= sample.length; end += 1) {
      const code = sample.slice(0, end);
      const want = tokensOf(code, highlightCode(code, lang));
      expect(tokensOf(code, folded(code, lang)), `${lang}: ${JSON.stringify(code)}`).toEqual(want);
    }
  });

  it('should end a span that runs on over a line break one past the line, and resume it at 0', () => {
    let state: unknown = lines.start('ts');
    const first = lines.line('x /* open', state);
    // `/* open` is columns 2 to 9, and the break is the cell after it
    expect(first.spans).toEqual([{ end: 10, start: 2, token: 'comment' }]);
    expect(lines.equal!(first.state, state)).toBe(false);
    state = first.state;
    const middle = lines.line('', state);
    expect(middle.spans).toEqual([{ end: 1, start: 0, token: 'comment' }]);
    expect(lines.equal!(middle.state, state)).toBe(true);
    const last = lines.line('close */ y', middle.state);
    expect(last.spans).toEqual([{ end: 8, start: 0, token: 'comment' }]);
    expect(lines.equal!(last.state, lines.start('ts')!)).toBe(false);
  });

  it('should carry a template, a string that ends in a backslash and a block scalar', () => {
    const open = lines.start('ts')!;
    const template = lines.line('`a ${', open);
    expect(template.spans).toEqual([{ end: 5, start: 0, token: 'string' }]);
    // inside the hole, which is code, and then the template's text again
    const hole = lines.line('b + c }', template.state);
    expect(hole.spans).toEqual([{ end: 8, start: 6, token: 'string' }]);
    expect(lines.line('d`;', hole.state).spans).toEqual([{ end: 2, start: 0, token: 'string' }]);

    const quote = lines.line("'a\\", open);
    expect(quote.spans).toEqual([{ end: 4, start: 0, token: 'string' }]);
    expect(lines.line("b' + 1", quote.state).spans).toEqual([
      { end: 2, start: 0, token: 'string' },
      { end: 6, start: 5, token: 'number' },
    ]);

    const block = lines.line('a: |', lines.start('yaml')!);
    expect(lines.line('  text', block.state).spans).toEqual([
      { end: 6, start: 2, token: 'string' },
    ]);
    expect(lines.line('b: 1', block.state).spans[0]).toEqual({
      end: 1,
      start: 0,
      token: 'property',
    });
  });

  it('should hand back the state it was given while a line changes nothing, and say two are the same', () => {
    const open = lines.start('ts')!;
    const a = lines.line('const a = 1;', open);
    const b = lines.line('const a = 1;', a.state);
    expect(b.state).toBe(a.state);
    // lines that end in the same thing leave the same state, which is what lets an edit stop
    expect(lines.equal!(lines.line('x();', open).state, a.state)).toBe(true);
    expect(lines.equal!(lines.line('x(', open).state, a.state)).toBe(true);
    expect(lines.equal!(lines.line('x(`', open).state, a.state)).toBe(false);
    expect(lines.equal!(lines.line('x({', open).state, a.state)).toBe(false);
    // and a state of one language is never the state of another
    expect(lines.equal!(lines.start('ts')!, lines.start('json')!)).toBe(false);
  });

  it('should say which states read the line after them', () => {
    expect(lines.peeks!(lines.start('diff')!)).toBe(true);
    expect(lines.peeks!(lines.start('json')!)).toBe(true);
    expect(lines.peeks!(lines.start('ts')!)).toBe(false);
    expect(lines.peeks!(lines.start('yaml')!)).toBe(false);
  });
  it('should tell two deep stacks of template holes apart without walking them', () => {
    // `${` on every line is a stack as deep as the file, and the two files here
    // differ only at the bottom of it and share no tail: a comparison that walks
    // the stack costs the depth, and a text area makes one for every line it reads
    // on through after an edit to the first -- the square of the file
    const open = (head: string, count: number): unknown => {
      let state: unknown = lines.start('ts');
      state = lines.line(head, state).state;
      for (let line = 0; line < count; line++) {
        state = lines.line('`${', state).state;
      }
      return state;
    };
    const pair = (count: number): { a: unknown; b: unknown } => ({
      a: open('{`${', count),
      b: open('`${{', count),
    });
    expect(lines.equal!(pair(8).a, pair(8).b)).toBe(false);
    expect(lines.equal!(pair(8).a, pair(8).a)).toBe(true);
    // One comparison is about 0.01 µs. 262144 of them are about 3 ms, so the 10 ms
    // second look stops on the cap and a tick clock refuses the read (SIG-1175).
    // Repeating it a fixed number of times keeps the ratio -- both sides repeat
    // alike -- and puts one read at about 1 µs, which fills that span.
    const TIMES = 128;
    const growth = growthOf(
      ({ a, b }) => {
        let same = false;
        for (let at = 0; at < TIMES; at++) {
          same = lines.equal!(a, b);
        }
        return same;
      },
      pair(2_000),
      pair(16_000),
      8,
      'equal() over a stack of holes',
      undefined,
      24
    );
    expect(growth).toBeLessThan(24);
  });
});
