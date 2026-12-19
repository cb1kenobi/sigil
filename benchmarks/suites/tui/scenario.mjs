/**
 * What both sides of the TUI suite are given: sizes, data and the rules for
 * reading a screen back. No framework is imported here, so a spawned fixture
 * that is not about sigil or Ink never loads either.
 */

/** The static tree: 40 elements in a 80 column string. */
export const STATIC = (() => {
  const panels = [
    ['cpu', '42%'],
    ['mem', '7.1 GiB'],
    ['disk', '61%'],
    ['net', '1.2 MB/s'],
  ].map(([name, value]) => `${name} ${value}`);
  // the gap after the id is in the data, because Ink's `Text` has no width and a
  // `text` trims the spaces that end it
  const rows = Array.from({ length: 9 }, (_, i) => [
    String(i + 1).padStart(3),
    `   service-${i + 1} ${i % 3 === 0 ? 'degraded' : 'running'}`,
  ]);
  return { columns: 80, rows, panels, title: 'Static render' };
})();

/** Elements in the static tree: the root, the header and its text, the panel row, four panels and their texts, the list, and three for each of nine rows. */
export const STATIC_ELEMENTS = 1 + 2 + 1 + 4 * 2 + 1 + STATIC.rows.length * 3;

/** The incremental update: one counter in a list of rows, changed `UPDATES` times. */
export const UPDATE = {
  columns: 80,
  rows: 40,
  items: 500,
  /** The row whose counter changes: in view, as a counter a user is looking at is. */
  target: 20,
  updates: 300,
  warmup: 30,
};

/**
 * The text of one row of the update list.
 *
 * @param {number} index - Zero based.
 * @param {number} count - The row's counter.
 */
export function updateRow(index, count) {
  return `row ${String(index + 1).padStart(3, '0')}  ${NAMES[index % NAMES.length].padEnd(10)}  count ${count}`;
}

const NAMES = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'];

/** The list scroll: ten thousand items, a window of `rows`, moved one row a frame. */
export const SCROLL = {
  columns: 80,
  rows: 30,
  items: 10_000,
  frames: 300,
  warmup: 30,
  /** What a list view's pointer column holds on every row but the current one. */
  gutter: '  ',
};

/**
 * The text of one item of the scroll list.
 *
 * @param {number} index - Zero based.
 */
export function scrollItem(index) {
  return `Item ${String(index + 1).padStart(5, '0')}  ${NAMES[index % NAMES.length]}`;
}

/** The first frame: a full-screen app that is the static tree, with a marker to look for. */
export const FIRST_FRAME = { columns: 100, rows: 30, marker: 'Static render' };

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const CONTROL = new RegExp(
  `${ESC}\\[[0-9;:?<=>]*[ -/]*[@-~]|${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)|${ESC}[()][A-Za-z0-9]|${ESC}[=>]`,
  'g'
);

/**
 * A string without its escape sequences.
 *
 * @param {string} text
 * @returns {string}
 */
export function stripControl(text) {
  return text.replace(CONTROL, '');
}

/**
 * A screen as lines: no trailing blanks, no trailing empty rows.
 *
 * @param {string[]} lines
 * @returns {string[]}
 */
export function trimScreen(lines) {
  const out = lines.map((line) => line.trimEnd());
  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }
  return out;
}

/**
 * The text of a screen with what a frame is drawn with taken out: the border
 * characters, the rules and every space. What is left is the words and the numbers
 * in the order they sit, which is what two renderers that lay a panel out slightly
 * differently still have to agree on.
 *
 * @param {string} text
 * @returns {string}
 */
export function words(text) {
  return text.replace(/[─│╭╮╰╯\s]/gu, '');
}

/**
 * The columns `from` to `to` of every line in `lines`, for reading one panel of a
 * screen.
 *
 * @param {string[]} lines
 * @param {number} from
 * @param {number} to
 * @returns {string[]}
 */
export function slice(lines, from, to) {
  return lines.map((line) => [...line].slice(from, to).join(''));
}

/** What a child process writes before its JSON, so the suite finds it among anything else the process printed. */
export const MARK = 'TUI_BENCH ';
