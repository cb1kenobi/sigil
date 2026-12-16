/**
 * One row of the screen: a column's worth of characters and what they look like.
 *
 * Parallel typed arrays rather than an object per cell, because a screen is
 * `columns x rows` of them and a scrollback is thousands of rows more -- an
 * object per cell is an allocation per character a program prints, and a
 * colour, a set of attributes and a link are each a number. The character is the
 * one thing that is not: it is a string, because a cell holds a grapheme and a
 * combining mark is appended to it.
 *
 * A blank cell is a space, so painting a row is joining its characters. The
 * second column of a wide character is `''`: it is what tells a reader that the
 * column before it is the other half, and it prints as nothing, which the first
 * half's own width already covers.
 */

import { DEFAULT_COLOR } from '../canvas/style.js';

/** What a blank cell holds. */
export const BLANK = ' ';

/** What the second column of a wide character holds. */
export const WIDE_TAIL = '';

/**
 * One row of an emulated screen: the characters, colours, attributes and links it holds, column by
 * column.
 */
export class Line {
  /** One bit per attribute, in `ATTR`'s numbering. */
  readonly attrs: Uint8Array;
  readonly bg: Int32Array;
  readonly chars: string[];
  readonly fg: Int32Array;
  /** An index into the emulator's link table, `0` for none. */
  readonly link: Uint16Array;
  /**
   * Whether this row ended because the text ran past the last column, as
   * opposed to a newline. Kept so a copy of the screen can join a wrapped line
   * back together; nothing reflows on it.
   */
  wrapped = false;
  /**
   * Whether the last column is padding: a wide character did not fit in it, so it was left
   * blank and the character began the next row. Only meaningful with `wrapped`, and a copy
   * leaves that blank out, since the program never wrote it.
   */
  padded = false;
  readonly width: number;

  constructor(width: number, bg: number = DEFAULT_COLOR) {
    this.width = width;
    this.chars = Array.from({ length: width }, () => BLANK);
    this.fg = new Int32Array(width).fill(DEFAULT_COLOR);
    this.bg = new Int32Array(width).fill(bg);
    this.attrs = new Uint8Array(width);
    this.link = new Uint16Array(width);
  }

  /**
   * Blanks a range of columns to a background, which is what an erase leaves.
   *
   * The colour is the pen's, not the terminal's own -- a program that sets a
   * background and clears the line expects the whole line in it (xterm calls it
   * back-colour-erase, and `less` and `vim` both depend on it).
   *
   * @param from - The first column.
   * @param to - One past the last.
   * @param bg - The background to leave.
   */
  clear(from: number, to: number, bg: number): void {
    const end = Math.min(to, this.width);
    for (let x = Math.max(0, from); x < end; x++) {
      this.chars[x] = BLANK;
      this.fg[x] = DEFAULT_COLOR;
      this.bg[x] = bg;
      this.attrs[x] = 0;
      this.link[x] = 0;
    }
    if (from <= 0 && end >= this.width) {
      this.wrapped = false;
      this.padded = false;
    }
  }

  /** Copies one cell from another line. */
  copyCell(x: number, from: Line, fromX: number): void {
    this.chars[x] = from.chars[fromX] as string;
    this.fg[x] = from.fg[fromX] as number;
    this.bg[x] = from.bg[fromX] as number;
    this.attrs[x] = from.attrs[fromX] as number;
    this.link[x] = from.link[fromX] as number;
  }

  /**
   * Moves the cells from `x` to the end of the line `count` places right, and
   * blanks the gap: what ICH does. Whatever is pushed off the end is lost.
   */
  insert(x: number, count: number, bg: number): void {
    const n = Math.min(count, this.width - x);
    // a gap opened in the middle of a wide character takes both halves, and a
    // character whose tail is pushed off the end has no tail left to keep
    if (x > 0 && this.chars[x] === WIDE_TAIL) {
      this.clear(x - 1, x + 1, bg);
    }
    const cut = this.chars[this.width - n] === WIDE_TAIL;
    for (let i = this.width - 1; i >= x + n; i--) {
      this.copyCell(i, this, i - n);
    }
    this.clear(x, x + n, bg);
    if (cut) {
      this.clear(this.width - 1, this.width, bg);
    }
  }

  /** Moves the cells after `x + count` left over it and blanks the end: DCH. */
  delete(x: number, count: number, bg: number): void {
    const n = Math.min(count, this.width - x);
    // deleting from the tail leaves a head with no tail, and deleting a head
    // leaves its tail at the front of what moved up to take its place
    if (x > 0 && this.chars[x] === WIDE_TAIL) {
      this.clear(x - 1, x, bg);
    }
    for (let i = x; i < this.width - n; i++) {
      this.copyCell(i, this, i + n);
    }
    this.clear(this.width - n, this.width, bg);
    if (x < this.width && this.chars[x] === WIDE_TAIL) {
      this.clear(x, x + 1, bg);
    }
  }

  /**
   * A copy, cut or padded to a width.
   *
   * A wide character the new edge would cut in half is blanked, since half of
   * one is not something a cell can hold.
   */
  resized(width: number, bg: number): Line {
    const next = new Line(width, bg);
    const keep = Math.min(width, this.width);
    for (let x = 0; x < keep; x++) {
      next.copyCell(x, this, x);
    }
    if (keep < this.width && keep > 0 && this.chars[keep] === WIDE_TAIL) {
      next.clear(keep - 1, keep, bg);
    }
    next.wrapped = this.wrapped;
    // a row cut shorter no longer ends in the padding, and one padded wider is not it either
    next.padded = this.padded && width === this.width;
    return next;
  }

  /** The row as plain text, trailing blanks cut: what a test and a copy read. */
  text(): string {
    return this.chars.join('').trimEnd();
  }
}
