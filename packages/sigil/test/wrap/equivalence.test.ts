import {
  truncate,
  type TruncateMode,
  type WrapOptions,
  wrap,
  wrapRows,
} from '../../src/wrap/index.js';
import * as reference from './reference.js';
import { describe, expect, it } from 'vitest';

/**
 * The wrapper and the truncater read a text where it lies, and make no token for
 * a character that is plain ASCII. What they promise in exchange is the answer
 * they gave when every character was a token, and that is what is asked here:
 * `reference.ts` is the old walk, whole, and every text below goes through both.
 *
 * The corpus is made of the things the AGENTS.md entries name -- a hyperlink
 * open across a break, an SGR that carries a color, a combining mark after a
 * space, a cluster wider than the room, an indent that leaves none, a lone CR --
 * mixed at random by a seeded generator, so the same texts are asked on
 * every machine.
 */

/** A small seeded generator, so a failure names a text that can be asked again. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ESC = String.fromCharCode(0x1b);

/** The pieces a text is made of. Every character that is not printable is an escape. */
const pieces = [
  // plain words, long ones included, and the spaces between them
  'a',
  'word',
  'words',
  'longerword',
  'abcdefghijklmnopqrstuvwxyz0123456789',
  '/usr/local/lib/node_modules/@scope/package',
  ' ',
  ' ',
  ' ',
  '  ',
  '     ',
  '\t',
  ' \t ',
  // sequences: color, bold, resets, an extended color in both forms
  `${ESC}[31m`,
  `${ESC}[1m`,
  `${ESC}[0m`,
  `${ESC}[m`,
  `${ESC}[39m`,
  `${ESC}[22;39m`,
  `${ESC}[38;2;255;0;0m`,
  `${ESC}[38;2;;255;0;0m`,
  `${ESC}[38;5;39m`,
  `${ESC}[48;2;40;40;40;38;2;200;200;200m`,
  `${ESC}[4:3m`,
  // sequences the state cannot reopen: a hyperlink, cursor movement, a title
  `${ESC}]8;;https://example.com/a${ESC}\\`,
  `${ESC}]8;;${ESC}\\`,
  `${ESC}]8;;https://example.com/b\u0007`,
  `${ESC}]8;;\u0007`,
  `${ESC}[2K`,
  `${ESC}]0;title\u0007`,
  // sequences that are cut short, which the matcher reads to the end of what is there
  `${ESC}[3`,
  `${ESC}]8;;https://example.com/unterminated`,
  ESC,
  `${ESC}7`,
  '\u009b31m',
  '\u009d8;;x\u009c',
  '\u0085',
  // East Asian width, and a cluster wider than a narrow room
  '日本語',
  '日',
  '한국어',
  'ｱｲｳ',
  // emoji: a joined family, a flag, a keycap, a selector, a tone
  '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}',
  '\u{1F1EF}\u{1F1F5}',
  '1\uFE0F\u20E3',
  '\u2764\uFE0F',
  '\u2600',
  '\u{1F44D}\u{1F3FD}',
  '\u{1F1E9}',
  // what joins to the character in front of it, or in front of what follows
  'e\u0301',
  '\u0301',
  ' \u0301',
  ' \u200D',
  '\u200B',
  '\u200D',
  '\u0600',
  '\u0600a',
  'क\u093E',
  '\u00A0',
  '\u3000',
  '\u2003',
  // controls, and the line breaks
  '\r',
  '\n',
  '\r\n',
  '\n\n',
  '\u0007',
  '\u007f',
  '\u0000',
];

/**
 * A text of between one and `count` pieces.
 *
 * @param next - The generator.
 * @param count - The most pieces.
 * @param drawn - The pieces to draw from.
 * @returns The text.
 */
function text(next: () => number, count: number, drawn: readonly string[] = pieces): string {
  const length = 1 + Math.floor(next() * count);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += drawn[Math.floor(next() * drawn.length)];
  }
  return out;
}

/** Prose: ASCII words and single spaces, which is the text the fast paths exist for. */
const prose = ['the', 'quick', 'brown', 'fox', 'jumps', 'over', 'lazy', 'dogs', ' ', ' ', ' ', ' '];

/** Prose with the odd styled word, a tab, a double space, and a name that is not ASCII. */
const styled = [
  ...prose,
  `${ESC}[32m`,
  `${ESC}[39m`,
  `${ESC}[1m`,
  `${ESC}[22m`,
  `${ESC}]8;;https://example.com${ESC}\\`,
  `${ESC}]8;;${ESC}\\`,
  '\t',
  '  ',
  '山田太郎',
  'Zoe\u0301',
];

const widths = [1, 2, 3, 4, 5, 7, 8, 10, 13, 20, 40, 80, 0.5, 2.5, 0, -1, Number.NaN, Infinity];
const indents: (number | string)[] = [0, 0, 0, 1, 2, 4, '> ', '', '\u3000'];

/**
 * The options one text is wrapped with, drawn so that every flag and every kind of
 * indentation turns up.
 *
 * @param next - The generator.
 * @returns The options.
 */
function options(next: () => number): WrapOptions {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  return {
    continued: next() < 0.2,
    hangingIndent: pick(indents),
    hard: next() < 0.8,
    indent: pick(indents),
    width: pick(widths),
  };
}

/**
 * Asks the wrapper and the reference for the same answer, and fails with the text
 * and the options that made them differ.
 *
 * @param input - The text.
 * @param opts - The options.
 */
function same(input: string, opts: WrapOptions): void {
  const ends: number[] = [];
  const rows = reference.layout(input, opts, ends);
  const got = wrapRows(input, opts);

  // the message is only built once there is something to say: stringifying a text for every
  // one of a hundred thousand agreements is most of what the suite would otherwise cost
  if (got.rows.join('\n') !== rows.join('\n') || got.ends.join() !== ends.join()) {
    const context = JSON.stringify({ input, opts });
    expect(got.rows, context).to.deep.equal(rows);
    expect(got.ends, context).to.deep.equal(ends);
  }
  if (wrap(input, opts) !== rows.join('\n')) {
    expect(wrap(input, opts), JSON.stringify({ input, opts })).to.equal(rows.join('\n'));
  }
}

describe('wrap() against the walk that made a token of every character', () => {
  it('should wrap a mix of everything the entries name as the token walk did', () => {
    const next = random(0x5167);
    for (let i = 0; i < 6000; i++) {
      same(text(next, 14), options(next));
    }
  });

  it('should wrap prose as the token walk did, at every width', () => {
    const next = random(0xc0ffee);
    for (let i = 0; i < 2000; i++) {
      const input = text(next, 60, prose);
      for (const width of [1, 3, 6, 10, 17, 40]) {
        same(input, { width });
      }
    }
  });

  it('should wrap styled prose as the token walk did, over several lines', () => {
    const next = random(0xbeef);
    for (let i = 0; i < 2000; i++) {
      let input = text(next, 40, styled);
      if (next() < 0.5) {
        input += `\n${text(next, 20, styled)}\n${text(next, 10, styled)}`;
      }
      same(input, { ...options(next), width: [4, 9, 16, 30][Math.floor(next() * 4)] as number });
    }
  });

  it('should keep a word, a tab and a hyperlink at a break as the token walk did', () => {
    const link = `${ESC}]8;;https://example.com/docs${ESC}\\the docs${ESC}]8;;${ESC}\\`;
    const inputs = [
      `See ${link} for every option, or ${ESC}[34;4m${link}${ESC}[0m if this is your first.`,
      `${ESC}[1;31merror${ESC}[22;39m: the ${ESC}[4mbuild${ESC}[24m could not read it`,
      'word\ttab\t\tword2 \t word3',
      '          word',
      '    words',
      `${ESC}[31m    ${ESC}[39mword`,
      '日本語 日本語日本語 abc',
      'a \u0301b c',
      'aaa\n   bbbbbbbbbbbb',
      'one\r\ntwo\rthree\r\n',
      '',
      ' ',
      '\n',
      `${ESC}[31m`,
      `word ${ESC}[0m`,
      `word  ${ESC}]8;;x${ESC}\\`,
    ];
    for (const input of inputs) {
      for (const width of [1, 2, 3, 4, 5, 6, 8, 12, 80]) {
        for (const hard of [true, false]) {
          for (const indent of [0, 2]) {
            same(input, { hangingIndent: 1, hard, indent, width });
            same(input, { continued: true, hard, indent, width });
          }
        }
      }
    }
  });

  it('should wrap words that are broken across a plain stretch and a segmented one as the token walk did', () => {
    // a word of that kind is segmented on its own, and was once read with the matcher from the
    // word to the end of the line, which is the cost of the line squared
    const input = 'd\u00E9veloppement-durable '.repeat(60);
    for (const width of [3, 8, 11, 40]) {
      same(input, { width });
      same(input, { hard: false, width });
    }
  });

  it('should wrap a long plain paragraph as the token walk did', () => {
    const next = random(0xfeed);
    const input = text(next, 900, prose);
    for (const width of [10, 37, 60, 79, 120]) {
      same(input, { width });
    }
  });
});

/**
 * The truncater and the reference, which have to give the same text.
 *
 * @param input - The text.
 * @param width - The budget.
 * @param mode - Where the mark goes.
 * @param ascii - Whether the mark is `...`.
 */
function cut(input: string, width: number, mode: TruncateMode, ascii: boolean): void {
  const want = reference.truncate(input, width, mode, { ascii });
  const got = truncate(input, width, mode, { ascii });

  if (got !== want) {
    expect(got, JSON.stringify({ input, width, mode, ascii })).to.equal(want);
  }
}

const modes: TruncateMode[] = ['ellipsis', 'clip', 'ellipsis-start', 'ellipsis-middle'];

describe('truncate() against the walk that made a token of every character', () => {
  it('should cut a mix of everything the entries name as the token walk did', () => {
    const next = random(0x1234);
    for (let i = 0; i < 1200; i++) {
      const input = text(next, 16);
      for (const mode of modes) {
        for (const width of [0.5, 1, 2, 4, 9]) {
          cut(input, width, mode, next() < 0.25);
        }
      }
    }
  });

  it('should cut prose and styled prose as the token walk did, where the cut falls anywhere', () => {
    const next = random(0xabcd);
    for (let i = 0; i < 400; i++) {
      const input = text(next, 40, i % 2 === 0 ? prose : styled);
      for (const mode of modes) {
        for (let width = 1; width <= 24; width += 1 + Math.floor(next() * 3)) {
          cut(input, width, mode, next() < 0.25);
        }
      }
    }
  });

  it('should keep the sequences and the zero-width clusters after an end cut as the token walk did', () => {
    const inputs = [
      `${ESC}[31mabcdef${ESC}[0m`,
      `abcdef${ESC}[0m${ESC}]8;;${ESC}\\`,
      `abcdef\u200B\u200B`,
      `abcdef\u200B${ESC}[0m\u0301`,
      `abc${ESC}[1mdef${ESC}[22m\u200B${ESC}[0m`,
      `ab${ESC}]8;;https://example.com${ESC}\\cdef${ESC}]8;;${ESC}\\`,
      `abc\u0301def`,
      `abcdef\u0301`,
      `abcde \u0301f`,
      `abcdef${ESC}[`,
      'ab\tcdef',
      'abcdef\r\n',
      '日本語日本語',
      '日本語日本語\u200B',
      'abc日本語def',
      `abc\u{1F468}\u200D\u{1F469}def`,
      '\u{1F1EF}\u{1F1F5}\u{1F1FA}\u{1F1F8}\u{1F1E9}',
      '1\uFE0F\u20E3 keycap',
      `\u0600abcdef`,
      `abcdef`,
      // wider as the whole than as the tokens it is cut into, so that nothing is hidden
      `\u00A9${ESC}[m\uFE0F`,
      `\u2764${ESC}[m\uFE0F`,
    ];
    for (const input of inputs) {
      for (const mode of modes) {
        for (let width = 0; width <= 12; width++) {
          cut(input, width, mode, false);
          cut(input, width, mode, true);
        }
      }
    }
  });

  it('should cut a long plain paragraph as the token walk did', () => {
    const next = random(0x9999);
    const input = text(next, 400, prose);
    for (const mode of modes) {
      for (const width of [1, 2, 3, 40, 80, 81, input.length - 1, input.length, input.length + 1]) {
        cut(input, width, mode, false);
      }
    }
  });
});
