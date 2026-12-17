import { CAPTURE_TOKENS, ERASE, tokenForCapture } from '../src/captures.js';
import { BUILT_IN_LANGUAGES, builtIn, INLINE } from '../src/grammars.js';
import { TOKEN_ROLE } from '@ttylabs/sigil/theme';
import { describe, expect, it } from 'vitest';
import { Language, Parser, Query } from 'web-tree-sitter';

/**
 * The tokens a theme has no role for and an app's sheet may still name: `highlightCode()`
 * says `emphasis` and `strong` too, and its own documentation says they draw in none.
 */
const HOOKS = new Set(['emphasis', 'strong']);

describe('the capture table', () => {
  it('should draw every token it names in a role or leave it to an app sheet on purpose', () => {
    for (const [capture, token] of CAPTURE_TOKENS) {
      if (typeof token === 'string') {
        expect(TOKEN_ROLE.has(token) || HOOKS.has(token), `${capture} -> ${token}`).toBe(true);
      }
    }
  });

  it('should map every capture a shipped query uses', async () => {
    await Parser.init();
    const seen = new Map<string, string[]>();
    for (const name of [...BUILT_IN_LANGUAGES, INLINE] as const) {
      const grammar = await builtIn(name);
      const language = await Language.load(grammar.wasm);
      const query = new Query(language, grammar.highlights);
      for (const capture of query.captureNames) {
        seen.set(capture, [...(seen.get(capture) ?? []), name]);
        const token = tokenForCapture(capture, grammar.captures);
        // `undefined` is a capture nobody decided about, and it would draw as nothing
        // in silence: `null` is the decision to
        expect(token, `@${capture} in ${name}`).not.toBeUndefined();
        if (typeof token === 'string') {
          expect(
            TOKEN_ROLE.has(token) || HOOKS.has(token),
            `@${capture} in ${name} is ${token}`
          ).toBe(true);
        }
      }
    }
    // a read of nothing would pass all of the above
    expect(seen.size).toBeGreaterThan(30);
    expect(seen.has('keyword')).toBe(true);
    expect(seen.has('text.title')).toBe(true);
    expect(seen.has('diff.plus')).toBe(true);
  });

  it('should find a capture by its longest dotted prefix', () => {
    expect(tokenForCapture('keyword.function')).toBe('keyword');
    expect(tokenForCapture('keyword.control.repeat')).toBe('keyword');
    expect(tokenForCapture('string.special.key')).toBe('property');
    expect(tokenForCapture('string.special.path')).toBe('string');
    expect(tokenForCapture('string.escape')).toBeNull();
    expect(tokenForCapture('variable.builtin')).toBe('variable');
    expect(tokenForCapture('variable.parameter')).toBeNull();
    expect(tokenForCapture('constant.builtin')).toBe('constant');
    expect(tokenForCapture('punctuation.bracket')).toBeNull();
    expect(tokenForCapture('markup.link.label')).toBe('link');
  });

  it('should say nothing for a capture it was never told about', () => {
    expect(tokenForCapture('quux')).toBeUndefined();
    expect(tokenForCapture('quux.keyword')).toBeUndefined();
  });

  it('should clear what an earlier pattern drew for @none, and for no operator', () => {
    expect(tokenForCapture('none')).toBe(ERASE);
    expect(tokenForCapture('operator')).toBeNull();
  });

  it('should read an override before the table, at any prefix', () => {
    const overrides = new Map<string, string | null>([
      ['keyword', 'type'],
      ['property', null],
    ]);
    expect(tokenForCapture('keyword.function', overrides)).toBe('type');
    expect(tokenForCapture('property', overrides)).toBeNull();
    expect(tokenForCapture('comment', overrides)).toBe('comment');
    // a null override is a decision and is not read through to the table
    expect(tokenForCapture('variable.member', new Map([['variable', null]]))).toBe('property');
  });

  it('should keep a role for every token that is not a hook', () => {
    // the other direction: a theme names a token this package could draw
    const drawn = new Set(
      [...CAPTURE_TOKENS.values()].filter((token): token is string => typeof token === 'string')
    );
    for (const token of ['comment', 'function', 'keyword', 'number', 'string', 'type']) {
      expect(drawn.has(token), token).toBe(true);
    }
  });
});
