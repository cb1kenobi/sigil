import { parseStylesheet, StyleError } from '../../src/style/index.js';
import { sentence } from '../sentence.js';
import { describe, expect, it } from 'vitest';

/**
 * What a coded style error says when a parser inside a stylesheet found the
 * fault. See "Coded diagnostics for templates, elements and styles" in
 * `src/template/AGENTS.md`.
 */

function thrown(source: string): StyleError & { code?: string } {
  try {
    parseStylesheet(source);
  } catch (error) {
    return error as StyleError;
  }
  throw new Error('nothing was thrown');
}

describe('a style error inside a stylesheet', () => {
  it('should keep the code of the parser that found the fault, with the line in its sentence', () => {
    const error = thrown('\n\n.a { color: nonsense }');

    expect(error.code).toBe('SIGIL_STYLE_VALUE');
    expect(sentence(error.message)).toBe('Invalid stylesheet (line 3): Invalid colour "nonsense"');
  });

  it('should say its guide once, and not once inside the line wrap and again after it', () => {
    for (const source of ['.a { color: nonsense }', '.a. { color: red }', '.a { colour: red }']) {
      const { message } = thrown(source);

      expect(message.match(/\[SIGIL_/gu), source).toHaveLength(1);
      expect(message.match(/See /gu), source).toHaveLength(1);
      expect(message.endsWith(`#${thrown(source).code?.toLowerCase()}`), source).toBe(true);
    }
  });

  it('should carry a different code for each kind of fault, whatever wrapped it', () => {
    expect(thrown('.a { color: nonsense }').code).toBe('SIGIL_STYLE_VALUE');
    expect(thrown('.a { colour: red }').code).toBe('SIGIL_STYLE_UNKNOWN_PROPERTY');
    expect(thrown('.a. { color: red }').code).toBe('SIGIL_SELECTOR_SYNTAX');
    expect(thrown('.a { color: red').code).toBe('SIGIL_STYLESHEET_SYNTAX');
    expect(thrown('@media (orientation: landscape) { .a { color: red } }').code).toBe(
      'SIGIL_STYLESHEET_SYNTAX'
    );
  });

  it('should hold the bare sentence on `sentence`, for a parser that wraps it', () => {
    expect(thrown('.a { colour: red }').sentence).toBe(
      'Invalid stylesheet (line 1): Unknown property "colour"'
    );
  });
});

describe('a StyleError an app throws itself', () => {
  it('should have no code, and its message for its sentence', () => {
    const error = new StyleError('my own words');

    expect((error as { code?: unknown }).code).toBeUndefined();
    expect(error.sentence).toBe('my own words');
    expect(error.message).toBe('my own words');
  });
});
