import { everything, holdClock, perCharacter } from './helpers.js';
import { highlightCode } from '@ttylabs/sigil/components/highlight';
import { TOKEN_ROLE } from '@ttylabs/sigil/theme';
import { describe, expect, it } from 'vitest';

holdClock();

/**
 * What the lexer and the grammar both read, one sample a language. Each is code a
 * lexer gets right, so that a difference between the two is the grammar's table and
 * not a corner only one of them knows: the corners are the next describe.
 */
const SHARED: readonly (readonly [lang: string, code: string])[] = [
  [
    'ts',
    [
      '// a comment',
      "import { a } from './a.js';",
      'const n = 42; /* block */',
      'export function greet(name: string): string {',
      '  return `hi ${name}` + "!" + n;',
      '}',
    ].join('\n'),
  ],
  ['json', '{ "a": 1, "b": [true, null, "x"], "c": { "d": 1.5e3 } }'],
  ['sh', '# list\nif [ -f x ]; then echo "a" | grep -v \'b\'; fi\n'],
  ['yaml', '# settings\nname: foo\nretries: 3\nok: true\nlist:\n  - "a"\n'],
  ['md', '# Title\n\nSome `code` here.\n\n```ts\nconst a = 1; // c\n```\n'],
  ['diff', '--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-old\n+new\n ctx\n'],
];

/** The tokens both highlighters say about the same thing, and mean the same by. */
const COMMON = ['comment', 'number', 'string'];

describe('against highlightCode(), on the languages both read', () => {
  it('should draw a comment, a number and a string wherever the lexer does', async () => {
    const highlight = await everything();

    for (const [lang, code] of SHARED) {
      const lexer = perCharacter(code, highlightCode(code, lang));
      const grammar = perCharacter(code, highlight(code, lang));
      for (let at = 0; at < code.length; at++) {
        const said = lexer[at];
        if (said === undefined || !COMMON.includes(said)) {
          continue;
        }
        // the lexer calls a Markdown link destination a string and a grammar a `link`;
        // the characters either calls these three are the ones that are compared
        expect(
          grammar[at],
          `${lang} @${at} ${JSON.stringify(code.slice(Math.max(0, at - 6), at + 6))}`
        ).toBe(said);
      }
    }
  });

  it('should draw a keyword wherever the lexer does, in the languages that have them', async () => {
    const highlight = await everything();
    const code =
      'export async function f() { if (a) { return await g(); } else { throw new Error(); } }';

    const lexer = perCharacter(code, highlightCode(code, 'ts'));
    const grammar = perCharacter(code, highlight(code, 'ts'));

    for (let at = 0; at < code.length; at++) {
      if (lexer[at] === 'keyword') {
        expect(grammar[at], `@${at} ${code.slice(at, at + 8)}`).toBe('keyword');
      }
    }
  });

  it('should draw in the same colors, since every token it names has a role or is a hook', async () => {
    const highlight = await everything();
    const hooks = new Set(['emphasis', 'strong']);

    for (const [lang, code] of SHARED) {
      for (const span of highlight(code, lang)) {
        expect(TOKEN_ROLE.has(span.token) || hooks.has(span.token), `${lang}: ${span.token}`).toBe(
          true
        );
      }
    }
  });

  it('should call the same text the same token, except where the two are known to differ', async () => {
    // a token both draw is the same role, so a theme colors the two the same: a pair
    // that differs here is a difference of kind, and only the ones kept on purpose
    // are allowed. Where only one of them draws a character there is nothing to compare
    const highlight = await everything();
    const allowed = new Set([
      // a fence's ```ts line is `meta` to the lexer, and the grammar's `code` is the
      // whole fenced block, so its delimiters are drawn as the block they open
      'md: meta -> code',
    ]);

    const differ = new Set<string>();
    for (const [lang, code] of SHARED) {
      const lexer = perCharacter(code, highlightCode(code, lang));
      const grammar = perCharacter(code, highlight(code, lang));
      for (let at = 0; at < code.length; at++) {
        const a = lexer[at];
        const b = grammar[at];
        if (a !== undefined && b !== undefined && a !== b) {
          differ.add(`${lang}: ${a} -> ${b}`);
        }
      }
    }
    expect([...differ].filter((pair) => !allowed.has(pair))).toStrictEqual([]);
  });
});

describe('where the lexer guesses and the grammar knows', () => {
  it('should draw a regular expression after a condition, which the lexer takes for a division', async () => {
    const highlight = await everything();
    const code = 'if (ok) /ab+/.test(s);';

    expect(perCharacter(code, highlightCode(code, 'ts'))[8]).not.toBe('regexp');
    expect(perCharacter(code, highlight(code, 'ts'))[8]).toBe('regexp');
  });

  it('should not draw a keyword used as a property name', async () => {
    const highlight = await everything();
    const code = 'const o = { default: 1, class: 2 };';
    const at = code.indexOf('default');

    expect(perCharacter(code, highlightCode(code, 'ts'))[at]).toBe('keyword');
    expect(perCharacter(code, highlight(code, 'ts'))[at]).toBeUndefined();
  });
});
