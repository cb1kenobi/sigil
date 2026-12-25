/**
 * The halftone behind a page's opening: a glow drawn in square cells, stepped
 * between a few flat tones by an ordered dither, the way a screen with sixteen
 * colours drew a gradient (SIG-1396).
 *
 * The arithmetic is here and the drawing is not, because two things draw it: the
 * page, on a canvas (`components/halftone.tsx`), and the social cards, as an SVG
 * (`og.tsx`), which is drawn where there is no canvas.
 */

/** A cell's side on the page, in pixels. */
export const CELL_PX = 5;

/** The 4 by 4 Bayer matrix, as thresholds from 0 up to 1. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((it) => it / 16);

/**
 * `glow` is the home page's: brightest right of the middle, behind the app.
 * `sweep` is every other page's: dark under the words and brighter to the right.
 */
export type HalftoneVariant = 'glow' | 'sweep';

/** Each variant's tones, from the darkest, which is also the ground it is drawn on. */
export const HALFTONE_TONES: Readonly<Record<HalftoneVariant, readonly string[]>> = {
  glow: ['#0a0515', '#120830', '#1a0c40', '#2b1463'],
  sweep: ['#120a28', '#1d0f42', '#2c1564', '#401d87', '#5a2aa8'],
};

/**
 * Which tone a cell is.
 *
 * @param variant - The shape of the glow.
 * @param x - The cell's column.
 * @param y - The cell's row.
 * @param columns - How many columns the area has.
 * @param rows - How many rows it has.
 * @returns An index into the variant's `HALFTONE_TONES`.
 */
export function halftone(
  variant: HalftoneVariant,
  x: number,
  y: number,
  columns: number,
  rows: number
): number {
  const threshold = BAYER[(x & 3) + (y & 3) * 4]!;

  if (variant === 'glow') {
    const far =
      Math.hypot(((x - columns * 0.72) / columns) * 1.5, (y - rows * 0.5) / rows) + threshold * 0.3;
    return far < 0.42 ? 3 : far < 0.66 ? 2 : far < 0.86 ? 1 : 0;
  }

  const across = Math.max(0, (x / columns - 0.12) / 0.88) ** 1.35 * 3.7;
  const tone = across + (1 - y / rows) * 0.35 + threshold * 0.95;
  return Math.min(HALFTONE_TONES.sweep.length - 1, Math.floor(tone));
}
