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
import { BLANK, type Line, WIDE_TAIL } from './line.js';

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

/**
 * The rows a word or a line that includes one row may reach: first and last, inclusive.
 *
 * All of them, but on the alternate screen the program's rows and the main screen's history are
 * two things that happen to be adjacent -- `Emulator.line(-1)` is still the main screen's newest
 * row there, and a view that was scrolled back keeps showing it -- so a walk stays on the side of
 * `emulator.scrolled` its row is on. Otherwise a wrapped newest history row would join the
 * program's first row, and `onSelect` would be handed text that is not on the screen.
 */
function reach(emulator: Emulator, row: number): [number, number] {
  const first = firstRow(emulator);
  const last = lastRow(emulator);
  if (!emulator.altScreen) {
    return [first, last];
  }
  return row >= emulator.scrolled ? [emulator.scrolled, last] : [first, emulator.scrolled - 1];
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

/** What kind of cell a column is, for finding the edges of a word. */
type CellClass = 'blank' | 'other' | 'word';

/**
 * The punctuation a word may hold, which is what kitty's `select_by_word_characters` defaults to.
 *
 * A path, a URL and an option are what a person double-clicks in a terminal, and `/`, `.`, `-`,
 * `~`, `?`, `&`, `=`, `%`, `+`, `#` and `@` are what is in them. Letters, digits and marks are
 * words whatever the language; everything else is a run of its own, so a bracket or a quote
 * ends the word it follows.
 */
const WORD_PUNCTUATION = '@-./_~?&=%+#';

/** The class of one cell's text. */
function classOf(text: string): CellClass {
  const first = text.codePointAt(0);
  if (first === undefined) {
    return 'blank';
  }
  const char = String.fromCodePoint(first);
  if (/^\s$/u.test(char)) {
    return 'blank';
  }
  return /^[\p{L}\p{M}\p{N}]$/u.test(char) || WORD_PUNCTUATION.includes(char) ? 'word' : 'other';
}

/**
 * The first column of the character a column belongs to: the second column of a wide
 * character is nothing, and is read as the first.
 */
function leadOf(chars: readonly string[], col: number): number {
  return col > 0 && chars[col] === WIDE_TAIL ? col - 1 : col;
}

/**
 * How many columns of a row are text: all of them, bar the column a wide character did not fit in,
 * which the emulator left blank at the end of a wrapped row and a copy skips as well.
 */
function textWidth(line: Line): number {
  return line.padded && line.wrapped ? line.width - 1 : line.width;
}

/**
 * The cell before one, in the stream, which is the last cell of the row above where that row
 * wrapped into this one -- a word does not stop at the end of a row the text carried on from.
 */
function before(emulator: Emulator, at: StreamPoint): StreamPoint | undefined {
  if (at.col > 0) {
    return {
      col: leadOf(emulator.line(at.row - emulator.scrolled)?.chars ?? [], at.col - 1),
      row: at.row,
    };
  }
  const above = emulator.line(at.row - 1 - emulator.scrolled);
  return above?.wrapped === true && at.row - 1 >= reach(emulator, at.row)[0]
    ? { col: leadOf(above.chars, textWidth(above) - 1), row: at.row - 1 }
    : undefined;
}

/** The cell after one, mirroring `before()`: the next row only where this one wrapped into it. */
function after(emulator: Emulator, at: StreamPoint): StreamPoint | undefined {
  const line = emulator.line(at.row - emulator.scrolled);
  if (line === undefined) {
    return undefined;
  }
  let col = at.col + 1;
  const width = textWidth(line);
  while (col < width && line.chars[col] === WIDE_TAIL) {
    col++;
  }
  if (col < width) {
    return { col, row: at.row };
  }
  return line.wrapped && at.row + 1 <= reach(emulator, at.row)[1]
    ? { col: 0, row: at.row + 1 }
    : undefined;
}

/**
 * The word at a cell: the run of cells of the same kind around it, as a double-click selects.
 *
 * Three kinds -- a word (letters, digits, marks and `WORD_PUNCTUATION`), a blank, and any other
 * character -- and a run is as far as the same kind goes in each direction, so a double-click on
 * a space selects the spaces and one on a bracket selects the brackets. A row that wrapped is
 * the same line as the next, so a path that broke across the edge is one word. The second
 * column of a wide character is the character, and a range ends on its second column so the
 * highlight covers it whole.
 *
 * @param emulator - The emulator the rows belong to.
 * @param point - The cell that was clicked.
 * @returns The first and last cell, inclusive, or `undefined` for a row the emulator no longer holds.
 */
export function wordAt(
  emulator: Emulator,
  point: StreamPoint
): [StreamPoint, StreamPoint] | undefined {
  const line = emulator.line(point.row - emulator.scrolled);
  if (line === undefined || point.row < reach(emulator, point.row)[0]) {
    return undefined;
  }
  const kind = (at: StreamPoint): CellClass =>
    classOf(emulator.line(at.row - emulator.scrolled)?.chars[at.col] ?? '');
  const start = { col: leadOf(line.chars, Math.min(point.col, line.width - 1)), row: point.row };
  const wanted = kind(start);

  let first = start;
  for (let at = before(emulator, first); at !== undefined && kind(at) === wanted;) {
    first = at;
    at = before(emulator, first);
  }
  let last = start;
  for (let at = after(emulator, last); at !== undefined && kind(at) === wanted;) {
    last = at;
    at = after(emulator, last);
  }
  return [first, endOf(emulator, last)];
}

/** A cell, moved to the second column of the wide character that begins there, if one does. */
function endOf(emulator: Emulator, at: StreamPoint): StreamPoint {
  const line = emulator.line(at.row - emulator.scrolled);
  return line !== undefined && at.col + 1 < line.width && line.chars[at.col + 1] === WIDE_TAIL
    ? { col: at.col + 1, row: at.row }
    : at;
}

/**
 * The line a cell is on, as a triple-click selects it: every row of it, where it wrapped.
 *
 * A line the program printed is one line however many rows it took, which is how a copy already
 * reads it (`Line.wrapped`), so this begins at the first row of the run and ends at the last
 * column of the last. What the last row holds past its text is blank, and a copy cuts it.
 *
 * @param emulator - The emulator the rows belong to.
 * @param point - The cell that was clicked.
 * @returns The first and last cell, inclusive, or `undefined` for a row the emulator no longer holds.
 */
export function lineAt(
  emulator: Emulator,
  point: StreamPoint
): [StreamPoint, StreamPoint] | undefined {
  const [top, bottom] = reach(emulator, point.row);
  if (emulator.line(point.row - emulator.scrolled) === undefined || point.row < top) {
    return undefined;
  }
  let first = point.row;
  while (first - 1 >= top && emulator.line(first - 1 - emulator.scrolled)?.wrapped) {
    first--;
  }
  let last = point.row;
  while (last + 1 <= bottom && emulator.line(last - emulator.scrolled)?.wrapped) {
    last++;
  }
  return [
    { col: 0, row: first },
    { col: emulator.cols - 1, row: last },
  ];
}
