/**
 * A selection over an emulator's stream: the history and the screen as one run of rows.
 *
 * A selection over the painted grid is two cells of the screen, and a scroll moves the text
 * out from under it -- which is why the renderer drops one when a view moves. A terminal's
 * own selection is not that: it is anchored to **rows**, so it follows its text up into the
 * history, can reach rows that are not on the screen, and is still there when the view
 * scrolls back. So this one names rows by how many had scrolled off when they were written:
 * a row's **stream row** is `emulator.scrolled + index`, where `index` is what
 * `Emulator.line()` takes, and a row keeps that number while it moves from the screen into the
 * history. The oldest row still held is `scrolled - scrollbackLength` and the last row of the
 * screen is `scrolled + rows - 1`.
 *
 * Linear only, as a terminal's plain drag is: from the first cell to the last, whole rows in
 * between. What it reads is `Line.wrapped`, which is the one thing the emulator keeps for it:
 * a row that ended because the text ran past the last column is joined to the next one with no
 * break, so a long command that wrapped three times copies as one line.
 */

import type { Emulator } from './emulator.js';
import { BLANK, WIDE_TAIL } from './line.js';

/** One cell of the stream: a stream row and a column. */
export interface StreamPoint {
  readonly col: number;
  readonly row: number;
}

/** A selection: where the drag began and where it is now, in either order. */
export interface StreamSelection {
  readonly anchor: StreamPoint;
  readonly focus: StreamPoint;
}

/** The oldest stream row the emulator still holds. */
export function firstRow(emulator: Emulator): number {
  return emulator.scrolled - emulator.scrollbackLength;
}

/** The last stream row, which is the bottom of the screen. */
export function lastRow(emulator: Emulator): number {
  return emulator.scrolled + emulator.rows - 1;
}

/**
 * The selection's two ends in reading order, cut to the rows the emulator still holds.
 *
 * A row the history has since dropped is not there to be read, so an end before the oldest row
 * is moved to the start of it and a selection that lies wholly before it is nothing at all.
 * Rows past the screen cannot happen -- a row comes from a cell somebody pointed at -- but are
 * cut the same way, so that a screen that shrank under a selection reads as what is left.
 *
 * @param emulator - The emulator the rows belong to.
 * @param selection - The selection.
 * @returns The start and the end, inclusive, or `undefined` where nothing of it is held.
 */
export function selectionRange(
  emulator: Emulator,
  selection: StreamSelection
): [StreamPoint, StreamPoint] | undefined {
  const { anchor, focus } = selection;
  let start = anchor;
  let end = focus;
  if (start.row > end.row || (start.row === end.row && start.col > end.col)) {
    [start, end] = [end, start];
  }
  const first = firstRow(emulator);
  const last = lastRow(emulator);
  if (end.row < first || start.row > last) {
    return undefined;
  }
  if (start.row < first) {
    start = { col: 0, row: first };
  }
  if (end.row > last) {
    end = { col: emulator.cols - 1, row: last };
  }
  return [start, end];
}

/**
 * Which columns of one stream row a selection covers, inclusive.
 *
 * What the paint highlights, asked a row at a time. A row between the ends is covered whole,
 * to the last column, as a terminal highlights it; the ends are cut at their own cells.
 *
 * @param range - The ordered ends from `selectionRange()`.
 * @param row - A stream row.
 * @param width - The row's width in columns.
 * @returns The first and last column, or `undefined` for a row the selection does not reach.
 */
export function rowSpan(
  range: readonly [StreamPoint, StreamPoint],
  row: number,
  width: number
): [number, number] | undefined {
  const [start, end] = range;
  if (row < start.row || row > end.row || width <= 0) {
    return undefined;
  }
  const from = row === start.row ? start.col : 0;
  const to = row === end.row ? end.col : width - 1;
  return from > to ? undefined : [Math.max(0, from), Math.min(width - 1, to)];
}

/**
 * The text a selection holds.
 *
 * A row that ends in a break is followed by a newline and one that **wrapped** is not: the next
 * row is the rest of the same line, and the cells at the end of it are text and kept -- a space
 * the wrap fell after is a space the program wrote. The one exception is the column a wide
 * character did not fit in, which the emulator left blank (`Line.padded`). Trailing blanks are cut only from a row
 * that did not wrap, where they are what an erased row is made of and nobody wrote them. The
 * second column of a wide character is nothing, and a range that begins on one begins on its
 * first column, so a cluster is copied whole or not at all.
 *
 * @param emulator - The emulator the rows belong to.
 * @param selection - The selection.
 * @returns The text, or `''` where nothing is held.
 */
export function selectedText(emulator: Emulator, selection: StreamSelection): string {
  const range = selectionRange(emulator, selection);
  if (range === undefined) {
    return '';
  }
  const [start, end] = range;
  let text = '';
  for (let row = start.row; row <= end.row; row++) {
    const line = emulator.line(row - emulator.scrolled);
    if (line === undefined) {
      continue;
    }
    const span = rowSpan(range, row, line.width);
    let piece = '';
    if (span !== undefined) {
      let from = span[0];
      if (from > 0 && line.chars[from] === WIDE_TAIL) {
        from--;
      }
      // the column a wide character did not fit in is the emulator's padding, not text
      const padding =
        line.padded && line.wrapped && span[1] === line.width - 1 && line.chars[span[1]] === BLANK;
      piece = line.chars.slice(from, padding ? span[1] : span[1] + 1).join('');
    }
    // a row that wrapped is full to its last column, so what it ends in is text (bar the
    // padding above); a row that did not is cut at its last written cell
    text += line.wrapped ? piece : piece.replace(/ +$/, '');
    if (row < end.row && !line.wrapped) {
      text += '\n';
    }
  }
  return text;
}
