/**
 * The box a recording's player reserves, which is the size the player will draw at
 * (SIG-1259).
 *
 * `asciinema-player` with `fit: 'width'` draws a terminal scaled to the width it is
 * given, and a control bar of its own under that, so the player is taller than the
 * terminal it plays. The box used to reserve the terminal alone, at a shape that
 * ignored the terminal's own padding, so how far the player overflowed it depended on
 * the recording -- from nothing to about forty pixels -- and the page after it was
 * overlapped by that much.
 *
 * These are the library's own figures, which `test/recording-box.test.ts` reads out of
 * the installed package so that an upgrade that moves one fails there and not on the page.
 */

/** The terminal's line height, in ems. */
export const LINE_HEIGHT = 1.1;

/** About how wide a column is in the page, in pixels: what stops a small terminal being blown up to the page's width. */
export const COLUMN_PX = 10.5;

/** A cell's width in ems, in the player's own face. */
const CELL_EM = 0.6;

/** The terminal's horizontal padding, in cells, both sides together: `--pad-x` is `1ch * 10 / 8` on each. */
const PAD_COLUMNS = (2 * 10) / 8;

/** The terminal's vertical padding, in rows, both sides together: `--pad-y` is a line height `* 14 / 24` on each. */
const PAD_ROWS = (2 * 14) / 24;

/** The height of the player's control bar, in pixels, which it adds under the terminal whether it is shown or not. */
export const CONTROL_BAR_PX = 32;

/** What a box holds: the terminal's shape, the control bar under it, and how wide it may grow. */
export interface RecordingBox {
  /** The terminal, padding included, as a width over a height. */
  readonly aspectRatio: string;
  /** The widest the box is allowed to be, in pixels. */
  readonly maxWidth: number;
}

/**
 * The shape of a terminal of this size as the player draws it.
 *
 * @param columns - The terminal's width, in cells.
 * @param rows - The terminal's height, in rows.
 * @returns The box to reserve for the player before it has loaded.
 */
export function recordingBox(columns: number, rows: number): RecordingBox {
  return {
    aspectRatio: `${(columns + PAD_COLUMNS) * CELL_EM} / ${(rows + PAD_ROWS) * LINE_HEIGHT}`,
    maxWidth: Math.round(columns * COLUMN_PX),
  };
}
