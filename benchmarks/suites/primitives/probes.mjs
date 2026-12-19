/**
 * Small inputs chosen to show where the packages disagree, and what each says.
 *
 * `DISAGREEMENTS.md` is generated from this list, so the table is what the
 * installed packages do and not what anybody remembers them doing, and a
 * package upgrade that moves an answer fails `primitives.test.mjs` until the
 * file is generated again. Every row is a decision somebody made, in sigil's
 * case written down in `packages/sigil/src/width/AGENTS.md`,
 * `packages/sigil/src/wrap/AGENTS.md` and the root `AGENTS.md`: the table says
 * what differs, and not which side is right.
 *
 * A scenario that is marked as a disagreement names its row here in `probe`,
 * and `primitives.test.mjs` fails if that row does not exist or does not
 * disagree.
 */
import { stripping, styling, truncating, widths, wrapping } from './adapters.mjs';

const ESC = '\u001b';
const BEL = '\u0007';

/**
 * @typedef {object} Probe
 * @property {string} operation - The table it is in.
 * @property {string} label - The row's name. Unique within the operation.
 * @property {string} input - What every competitor is given.
 * @property {import('./adapters.mjs').Adapter[]} adapters
 * @property {'exact' | 'appearance'} equal
 * @property {string} [args] - What else the operation was told, for the row's name.
 */

/**
 * @param {string} operation
 * @param {Pick<Probe, 'adapters' | 'equal'> & { args?: string }} how
 * @param {[string, string][]} rows - Label and input.
 * @returns {Probe[]}
 */
function rows(operation, how, rows) {
  return rows.map(([label, input]) => ({ operation, label, input, ...how }));
}

export const probes = [
  ...rows('style', { adapters: styling.basic, equal: 'appearance' }, [
    ['style: red around two lines', 'first\nsecond'],
    ['style: red around its own close', `a${ESC}[39mb`],
    ['style: red around a reset', `a${ESC}[0mb`],
    ['style: red around a combined close', `${ESC}[1ma${ESC}[22;39mb`],
    ['style: red around a truecolor with a 0 in it', `${ESC}[38;2;255;0;0mb${ESC}[39mc`],
  ]),

  ...rows('strip', { adapters: stripping, equal: 'exact' }, [
    ['strip: SGR', `a${ESC}[1;31mb${ESC}[0mc`],
    ['strip: truecolor with a color space', `a${ESC}[38;2;;255;0;0mb${ESC}[39mc`],
    ['strip: OSC 8 link, ST', `a${ESC}]8;;https://x.test${ESC}\\b${ESC}]8;;${ESC}\\c`],
    ['strip: OSC 8 link, BEL', `a${ESC}]8;;https://x.test${BEL}b${ESC}]8;;${BEL}c`],
    ['strip: window title', `a${ESC}]0;title${BEL}b`],
    ['strip: cursor and erase', `a${ESC}[?25lb${ESC}[2Kc`],
    ['strip: two-character escape', `a${ESC}Mb${ESC}7c`],
    ['strip: 8-bit CSI', 'a\u009b31mb'],
    ['strip: DCS string', `a${ESC}P1$r${ESC}\\b`],
    ['strip: unterminated CSI', `a${ESC}[b`],
    ['strip: unterminated OSC', `a${ESC}]8;;http://x b`],
    ['strip: lone ESC at the end', `a${ESC}`],
  ]),

  ...rows('width', { adapters: widths.plain, equal: 'exact' }, [
    ['width: ASCII', 'hello world'],
    ['width: CJK', '日本語のテキスト'],
    ['width: Hangul', '한국어'],
    ['width: halfwidth katakana', 'ｱｲｳ'],
    ['width: East Asian ambiguous', '±°αβ'],
    ['width: combining accent', 'é ä'],
    ['width: ZWJ family', '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}\u200d\u{1F466}'],
    ['width: ZWJ rainbow flag', '\u{1F3F3}\ufe0f\u200d\u{1F308}'],
    ['width: ZWJ without its selector', '\u{1F3F3}\u200d\u{1F308}'],
    ['width: flags', '\u{1F1EF}\u{1F1F5}\u{1F1FA}\u{1F1F8}'],
    ['width: keycap', '1\ufe0f\u20e3'],
    ['width: skin tone', '\u{1F44D}\u{1F3FD}'],
    ['width: heart with VS16', '❤\ufe0f'],
    ['width: heart without VS16', '❤'],
    ['width: tab', 'a\tb'],
    ['width: BEL and NUL', 'a\u0007\u0000b'],
    ['width: zero width space', 'a\u200bb'],
  ]),
  ...rows('width', { adapters: widths.all, equal: 'exact' }, [
    ['width: SGR', `${ESC}[1;38;2;255;0;0mred${ESC}[0m plain`],
    ['width: OSC 8 link, ST', `${ESC}]8;;https://x.test${ESC}\\link${ESC}]8;;${ESC}\\ after`],
    ['width: OSC 8 link, BEL', `${ESC}]8;;https://x.test${BEL}link${ESC}]8;;${BEL}`],
  ]),

  ...rows('wrap', { adapters: wrapping(5), equal: 'appearance', args: 'width 5' }, [
    ['wrap: indentation', '  indented text here'],
    ['wrap: trailing spaces', 'ab   \ncd   '],
    ['wrap: blank lines', 'ab\n\n\ncd'],
    ['wrap: a word longer than the line', 'abcdefghijklmnop'],
    ['wrap: a tab', 'a\tb\tc'],
    ['wrap: a wide character at the edge', 'abcd日本'],
    ['wrap: color across a break', `${ESC}[31mab cd ef${ESC}[39m`],
    ['wrap: link across a break', `${ESC}]8;;https://x.test${ESC}\\ab cd ef${ESC}]8;;${ESC}\\`],
  ]),

  ...rows(
    'truncate',
    { adapters: truncating('ellipsis', 6), equal: 'appearance', args: 'ellipsis, 6' },
    [
      ['truncate: ellipsis inside a color', `${ESC}[31mabcdefghij${ESC}[39m`],
      [
        'truncate: ellipsis after a link',
        `${ESC}]8;;https://x.test${ESC}\\abcdefghij${ESC}]8;;${ESC}\\`,
      ],
      ['truncate: a wide character at the edge', 'abcde日本'],
      ['truncate: a ZWJ family at the edge', 'abcd\u{1F468}\u200d\u{1F469}\u200d\u{1F467}ef'],
      ['truncate: text that fits', 'abcdef'],
    ]
  ),
  ...rows(
    'truncate',
    { adapters: truncating('ellipsis-start', 6), equal: 'appearance', args: 'ellipsis-start, 6' },
    [['truncate: ellipsis-start where a color ends', `${ESC}[31mabcdef${ESC}[39mghijkl`]]
  ),
  ...rows(
    'truncate',
    { adapters: truncating('ellipsis-middle', 7), equal: 'appearance', args: 'ellipsis-middle, 7' },
    [['truncate: ellipsis-middle where a color ends', `${ESC}[31mabcdef${ESC}[39mghijkl`]]
  ),
  ...rows('truncate', { adapters: truncating('clip', 6), equal: 'appearance', args: 'clip, 6' }, [
    ['truncate: clip a color', `${ESC}[31mabcdefghij${ESC}[39m`],
    ['truncate: clip a wide character at the edge', 'abcde日本'],
  ]),
];
