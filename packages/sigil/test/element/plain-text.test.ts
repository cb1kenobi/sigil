import { type Element, resolveStyles, text } from '../../src/element/index.js';
import { maxOf, stringWidth } from '../../src/width/index.js';
import { words } from '../../src/wrap/breaks.js';
import { wrap } from '../../src/wrap/index.js';
import { describe, expect, it } from 'vitest';

/**
 * A text that is a label or a glyph is measured without `wrap()` (SIG-1339), and
 * this is what holds that to the answer `wrap()` gives.
 *
 * The reference is the algorithm the fast path stands in for, written out here
 * rather than called: wrap the content, measure each line, take the widest, and
 * take the longest word for what the text can be squeezed to. Every case is asked
 * at widths either side of where the text stops fitting, because the fast path
 * answers only for a width the text fits in and has to leave the rest alone.
 */

/**
 * What the general path answers: the lines, their widths, and the measurement.
 *
 * Of what the element draws, which is the text with its control characters
 * dealt with, and not of what it was given.
 */
function reference(element: Element, width: number, nowrap: boolean) {
  const content = element.displayText;
  const lines = nowrap || width <= 0 ? content.split('\n') : wrap(content, { width }).split('\n');
  const widths = lines.map((line) => stringWidth(line));
  const widest = maxOf(widths, 0);
  let longest = 0;
  for (const word of words(content)) {
    longest = Math.max(longest, stringWidth(word));
  }
  return {
    lines,
    measurement: {
      height: lines.length,
      minHeight: lines.length,
      minWidth: nowrap ? widest : longest,
      width: widest,
    },
    widths,
  };
}

/** A text with its style resolved, so that `white-space` is the one it was given. */
function resolved(content: string, nowrap: boolean): Element {
  const element = text(content, nowrap ? { 'white-space': 'nowrap' } : {});
  resolveStyles(element);
  return element;
}

/** What the fast path is for, what it must leave alone, and what only looks like either. */
const CORPUS = [
  // ASCII labels, single spaces: the fast path
  'Option 1',
  'Option 200',
  'a',
  'Pick one',
  'one two three four five',
  'x-y_z/w.v:u',
  '!~',
  // glyphs: the fast path by way of the cache
  '❯',
  '◯',
  '◉',
  '✓',
  'é',
  '日',
  '日本語',
  '\u{1F600}',
  '\u{1F1EB}\u{1F1F7}',
  // not plain: a blank run, an edge blank, a tab, a newline, a control, an escape
  'two  spaces',
  ' leading',
  'trailing ',
  '   ',
  'tab\there',
  'line\nbreak',
  'a\r\nb',
  'bell\u0007',
  '\u001B[31mred\u001B[39m',
  '\u001B]8;;https://example.com\u001B\\link\u001B]8;;\u001B\\',
  // not plain: format characters, blanks that do not break, combining marks, joined emoji
  'a\u200Bb',
  'a\u00A0b',
  'a\u3000b',
  'e\u0301',
  '\u0301',
  '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}',
  'a \u0301b',
  'é café',
  '日本 語',
  // empty, and past the length the fast path looks at
  '',
  'a'.repeat(70),
  `${'word '.repeat(20)}end`,
  '❯'.repeat(70),
];

describe('a plain text, measured without wrapping it', () => {
  for (const nowrap of [false, true]) {
    for (const content of CORPUS) {
      it(`should answer ${JSON.stringify(content)}${nowrap ? ' under nowrap' : ''} as wrap() does, at every width`, () => {
        const length = stringWidth(content);
        const widths = new Set([-1, 0, 1, 2, 3, 5, 80, length - 1, length, length + 1, length + 5]);
        for (const width of widths) {
          // a fresh element each time: the answer is cached per width, and a
          // cache that was filled by the fast path is what is being asked about
          const element = resolved(content, nowrap);
          expect(element.wrapped(width), `${width} wide`).toEqual(
            reference(element, width, nowrap)
          );
        }
      });
    }
  }

  it('should answer every printable ASCII string of up to three characters as wrap() does', () => {
    const alphabet = [' ', '!', '-', '0', 'a', 'Z', '~'];
    const strings = [''];
    for (let length = 1; length <= 3; length++) {
      const shorter = strings.filter((s) => s.length === length - 1);
      for (const head of shorter) {
        for (const c of alphabet) {
          strings.push(head + c);
        }
      }
    }
    for (const content of strings) {
      for (const width of [0, 1, 2, 3, 4]) {
        const element = resolved(content, false);
        expect(element.wrapped(width), JSON.stringify(content)).toEqual(
          reference(element, width, false)
        );
      }
    }
  });

  it('should answer a text again from what the first answer cached, and a changed text afresh', () => {
    const element = resolved('Option 1', false);
    expect(element.wrapped(80)).toEqual(reference(element, 80, false));
    element.setText('Option 12');
    expect(element.wrapped(80)).toEqual(reference(element, 80, false));
    expect(element.wrapped(5)).toEqual(reference(element, 5, false));
  });
});
