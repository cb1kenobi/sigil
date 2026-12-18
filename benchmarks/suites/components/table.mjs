/**
 * The table scenario: a thousand rows by six columns, rendered to a string.
 *
 * Nothing is drawn on a terminal. `table()` returns a string, so does
 * cli-table3's `toString()`, and `console.table()` writes to a stream that
 * counts, so what is timed is building the table and not showing it.
 *
 * What differs by design, and is in each result's notes:
 *
 * - sigil's `table()` has **no borders**: it is written for a build tool's log,
 *   where rules around a table are noise. Its option list has no `border`, so a
 *   bordered scenario is not-applicable for sigil and is not emulated. The
 *   comparison is cli-table3 with its borders taken off, which its README shows
 *   how to do. cli-table3 with its default borders is in the same result as a
 *   second row, so a reader can see what the borders cost it, and
 *   `console.table()` is the floor: built in, borders and an index column.
 * - Every side is given its own idiomatic shape of the same data. sigil and
 *   cli-table3 take arrays of cells; `console.table()` needs objects to print
 *   column headings, so it gets the same rows as objects, built outside the
 *   timed call.
 */
import { assertColoured, Table } from './competitors.mjs';
import { FakeOutput } from './fake-tty.mjs';
import { strip } from '@ttylabs/sigil/ansi';
import { table as sigilTable } from '@ttylabs/sigil/components/table';
import { Console } from 'node:console';

export const ROWS = 1000;

/**
 * What a table is made of, in two scripts. Cells hold no spaces, so a cell is one
 * token to whoever reads the output back, and none holds a box-drawing character.
 */
export const DATA = {
  ascii: {
    headers: ['Id', 'Name', 'Region', 'Status', 'Owner', 'Note'],
    cell: (/** @type {number} */ row, /** @type {number} */ column) =>
      [
        `id${row}`,
        `service-${row % 97}`,
        ['us-east', 'eu-west', 'ap-south'][row % 3],
        ['running', 'stopped', 'degraded'][row % 3],
        `owner${row % 41}`,
        'n'.repeat(1 + (row % 7)) + row,
      ][column],
  },
  cjk: {
    headers: ['番号', '名前', '地域', '状態', '担当', '備考'],
    cell: (/** @type {number} */ row, /** @type {number} */ column) =>
      [
        `番${row}`,
        `サービス${row % 97}`,
        ['東京', '大阪', '札幌'][row % 3],
        ['稼働中', '停止', '縮退'][row % 3],
        `担当${row % 41}`,
        '備'.repeat(1 + (row % 7)) + row,
      ][column],
  },
};

/**
 * @param {keyof typeof DATA} script
 * @param {number} [count]
 * @returns {string[][]} The rows, as arrays of cells.
 */
export function makeRows(script, count = ROWS) {
  const { headers, cell } = DATA[script];
  return Array.from({ length: count }, (_, row) => headers.map((_, column) => cell(row, column)));
}

/**
 * @param {keyof typeof DATA} script
 * @param {string[][]} rows
 * @returns {Record<string, string>[]} The same rows as objects keyed by heading.
 */
export function asObjects(script, rows) {
  const { headers } = DATA[script];
  return rows.map((row) => Object.fromEntries(headers.map((header, i) => [header, row[i]])));
}

/** cli-table3's own recipe for a table with no borders. */
const NO_BORDERS = {
  chars: {
    top: '',
    'top-mid': '',
    'top-left': '',
    'top-right': '',
    bottom: '',
    'bottom-mid': '',
    'bottom-left': '',
    'bottom-right': '',
    left: '',
    'left-mid': '',
    mid: '',
    'mid-mid': '',
    right: '',
    'right-mid': '',
    middle: ' ',
  },
  style: { 'padding-left': 0, 'padding-right': 0 },
};

/**
 * @typedef {object} TableInput
 * @property {keyof typeof DATA} script
 * @property {string[]} headers
 * @property {string[][]} rows
 * @property {Record<string, string>[]} objects
 *
 * @typedef {object} TableContender
 * @property {string} name
 * @property {string} package
 * @property {boolean} skipsIndexColumn - Whether the first token of a row is an index to drop.
 * @property {boolean} coloured - Whether it colours its heading, and so has to have drawn colour.
 * @property {(input: TableInput) => string} run - Returns what it rendered.
 * @property {string} [notes]
 */

/** @type {TableContender[]} */
export const contenders = [
  {
    name: 'cli-table3',
    package: 'cli-table3',
    skipsIndexColumn: false,
    // cli-table3 decides on colour when it draws, so a run that lost `FORCE_COLOR` by
    // then compares a plain table against sigil's coloured one
    coloured: true,
    run({ headers, rows }) {
      const table = new Table({ head: headers, ...NO_BORDERS });
      table.push(...rows);
      return table.toString();
    },
  },
  {
    name: 'cli-table3 (default borders)',
    package: 'cli-table3',
    skipsIndexColumn: false,
    coloured: true,
    run({ headers, rows }) {
      const table = new Table({ head: headers });
      table.push(...rows);
      return table.toString();
    },
  },
  {
    name: 'console.table',
    package: 'node:console',
    skipsIndexColumn: true,
    // `colorMode: false`: it colours values by type, which no other side does
    coloured: false,
    run({ objects }) {
      const sink = new FakeOutput({ isTTY: false, retain: true });
      new Console({ stdout: sink, colorMode: false }).table(objects);
      return sink.text;
    },
  },
  {
    name: 'sigil table()',
    package: '@ttylabs/sigil',
    skipsIndexColumn: false,
    coloured: true,
    run({ headers, rows }) {
      return sigilTable(rows, {
        columns: headers.map((header) => ({ header })),
        colorLevel: 3,
      });
    },
  },
];

/**
 * @param {keyof typeof DATA} script
 * @returns {TableInput}
 */
export function inputFor(script) {
  const rows = makeRows(script);
  return { script, headers: DATA[script].headers, rows, objects: asObjects(script, rows) };
}

/** The box-drawing block, which is what every border here is made of. */
function isBorder(/** @type {string} */ char) {
  const code = char.codePointAt(0) ?? 0;
  return code >= 0x2500 && code <= 0x257f;
}

/**
 * The cells a rendered table holds, line by line: its escape sequences gone, its
 * borders read as gaps, and what is left split on whitespace. A line that is only
 * border has no cells and is dropped. `console.table()` quotes a string and adds
 * an index column, and a contender says so.
 *
 * @param {string} rendered
 * @param {{ skipsIndexColumn: boolean }} how
 * @returns {string[][]}
 */
export function cells(rendered, { skipsIndexColumn }) {
  return strip(rendered)
    .split('\n')
    .map((line) =>
      [...line]
        .map((char) => (isBorder(char) ? ' ' : char))
        .join('')
        .split(/\s+/)
        .filter((token) => token !== '')
    )
    .filter((tokens) => tokens.length > 0)
    .map((tokens) => (skipsIndexColumn ? tokens.slice(1) : tokens))
    .map((tokens) => (skipsIndexColumn ? tokens.map((t) => t.replace(/^'|'$/g, '')) : tokens));
}

/**
 * Throws unless every contender's table holds the same cells, in the same
 * order, as the data it was given: the headings, then each row. One that colours
 * its heading has to have drawn colour, since the cells are compared without it.
 *
 * @param {keyof typeof DATA} script
 * @param {TableContender[]} [list] - Who is checked. Default all of them; a test passes a broken one.
 * @returns {void}
 */
export function verify(script, list = contenders) {
  const input = inputFor(script);
  const expected = [input.headers, ...input.rows];
  for (const contender of list) {
    const rendered = contender.run(input);
    if (contender.coloured) {
      assertColoured(contender.name, rendered);
    }
    const got = cells(rendered, contender);
    if (got.length !== expected.length) {
      throw new Error(
        `${contender.name} drew ${got.length} rows of cells for ${expected.length} given (${script})`
      );
    }
    for (let i = 0; i < expected.length; i++) {
      if (got[i].join('\u0000') !== expected[i].join('\u0000')) {
        throw new Error(
          `${contender.name} drew row ${i} as ${JSON.stringify(got[i])}, not ${JSON.stringify(expected[i])} (${script})`
        );
      }
    }
  }
}
