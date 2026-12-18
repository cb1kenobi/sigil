/**
 * Describing an edit to tree-sitter, and keeping spans in step with one.
 *
 * The seam hands a highlighter a value and never an edit, so for every seam but a text
 * area's `lines` the edit is recovered from the two values; `lines` is handed the
 * rows it replaced, and recovers the edit only inside those. Every function here is
 * pure, which is what lets them be tested without a parser.
 */

import type { HighlightSpan } from '@ttylabs/sigil/components';
import { Edit, type Point } from 'web-tree-sitter';

/**
 * The point `index` is at in `text`, advanced from a point already known.
 *
 * Tree-sitter asks for rows and columns as well as offsets, and a row is a `\n`:
 * the same unit its own lexer counts. A column is in UTF-16 code units, which is
 * what `web-tree-sitter` reads a string in.
 */
export function advance(from: Point, text: string, start: number, end: number): Point {
  let { row, column } = from;
  for (let at = start; at < end;) {
    const newline = text.indexOf('\n', at);
    if (newline < 0 || newline >= end) {
      column += end - at;
      break;
    }
    row++;
    column = 0;
    at = newline + 1;
  }
  return { column, row };
}

/**
 * What changed between two texts as one edit, from the ends in: the longest shared
 * prefix, then the longest shared suffix of what is left.
 *
 * The seam hands a highlighter a value, never an edit, so this is how the edit is
 * recovered, and how the rows a text area replaced are narrowed to what changed in
 * them -- and it is always a **correct** one, which is all `Tree.edit()` needs:
 * it says what to throw away and what to keep, and a larger edit than the
 * user's costs a little more parsing and changes nothing about the answer.
 */
export function editBetween(before: string, after: string): Edit {
  const limit = Math.min(before.length, after.length);
  let start = 0;
  while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) {
    start++;
  }
  let oldEnd = before.length;
  let newEnd = after.length;
  while (
    oldEnd > start &&
    newEnd > start &&
    before.charCodeAt(oldEnd - 1) === after.charCodeAt(newEnd - 1)
  ) {
    oldEnd--;
    newEnd--;
  }
  const startPosition = advance({ column: 0, row: 0 }, before, 0, start);
  return new Edit({
    newEndIndex: newEnd,
    newEndPosition: advance(startPosition, after, start, newEnd),
    oldEndIndex: oldEnd,
    oldEndPosition: advance(startPosition, before, start, oldEnd),
    startIndex: start,
    startPosition,
  });
}

/**
 * What an edit did to a list of spans, given the stretch that was read again.
 *
 * `middle` is the spans of the window `[from, to)` of the new text, and `previous` is
 * the spans of the text before the edit. Everything of `previous` that lies outside
 * the window is kept -- clipped where a span runs across a boundary, and shifted by
 * `delta` where it lies after -- and the result is what a read of the whole new text
 * would have said, which `should say what a whole read says, after every edit` holds
 * to: touching spans of one token are one span, as a whole read makes them.
 *
 * @param previous - The spans before the edit, in order.
 * @param middle - The spans of the window, as offsets into the new text.
 * @param from - Where the window starts, which is not after the edit.
 * @param to - Where the window ends in the new text, which is not before the edit's end.
 * @param delta - How many units the edit added: the new length less the old.
 */
export function splice(
  previous: readonly HighlightSpan[],
  middle: readonly HighlightSpan[],
  from: number,
  to: number,
  delta: number
): HighlightSpan[] {
  const out: HighlightSpan[] = [];
  const add = (span: HighlightSpan): void => {
    const last = out.at(-1);
    if (last !== undefined && last.end === span.start && last.token === span.token) {
      out[out.length - 1] = { end: span.end, start: last.start, token: last.token };
    } else {
      out.push(span);
    }
  };
  // the window, in the coordinates of the text before the edit
  const oldTo = to - delta;
  const after: HighlightSpan[] = [];
  for (const span of previous) {
    if (span.start < from) {
      add(span.end <= from ? span : { end: from, start: span.start, token: span.token });
    }
    // a span that runs across the whole window is in both halves
    if (span.end > oldTo) {
      const start = Math.max(span.start, oldTo);
      after.push({ end: span.end + delta, start: start + delta, token: span.token });
    }
  }
  for (const span of middle) {
    add(span);
  }
  for (const span of after) {
    add(span);
  }
  return out;
}

/**
 * An edit found inside a stretch of a text, as an edit of the whole text.
 *
 * The stretch starts at column `0` of row `row`, which is what a run of whole lines
 * does, so only the rows move: `at` is the offset it starts at in the text.
 */
export function shiftEdit(inner: Edit, at: number, row: number): Edit {
  const place = (point: Point): Point => ({ column: point.column, row: point.row + row });
  return new Edit({
    newEndIndex: inner.newEndIndex + at,
    newEndPosition: place(inner.newEndPosition),
    oldEndIndex: inner.oldEndIndex + at,
    oldEndPosition: place(inner.oldEndPosition),
    startIndex: inner.startIndex + at,
    startPosition: place(inner.startPosition),
  });
}

/**
 * A painted stretch of whole lines cut into one list of spans per line.
 *
 * Offsets are into the line, and a span that runs on over the break ends one past
 * the line's end, which is what `LineLexer` says: the area joins a comment over
 * several lines by adjacency, as a whole read's spans are. `painted` starts at the
 * first character of a line, and holds each line's break but the last line of the
 * text, which has none to paint.
 *
 * @param text - The text the painted stretch is of.
 * @param at - The offset of the first line in it.
 * @param rows - How many lines to cut.
 * @param read - Reads the spans of one line's painted cells.
 */
export function cutLines<T>(
  text: string,
  at: number,
  rows: number,
  read: (from: number, to: number) => T
): T[] {
  const out: T[] = [];
  let from = at;
  for (let row = 0; row < rows; row++) {
    const newline = text.indexOf('\n', from);
    const end = newline < 0 ? text.length : newline;
    // the break is a cell of the line when there is one
    out.push(read(from, newline < 0 ? end : end + 1));
    from = end + 1;
  }
  return out;
}
