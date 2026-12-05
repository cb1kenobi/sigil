/**
 * The picture at the top of the repository README: stills of the example apps, in one image.
 *
 * Nothing here drives an app. Every example already has a scripted session, recorded to
 * `website/public/recordings/<name>.cast`, and each recording marks the frame worth stopping
 * on -- the one the gallery shows before it plays. This replays a recording up to that marker
 * through the terminal emulator, which keeps colour, and hands the screen it holds to
 * `rasterize()`. So a still is the recording's own frame, and a change to an example reaches
 * the README the way it reaches the gallery: `pnpm record`, then `pnpm readme`.
 *
 * It is in `test/` because `readme.test.ts` is both of its callers: it compares the committed
 * image to this one, and `pnpm readme` is that test with vitest's `-u`, as `pnpm record` is for
 * the recordings.
 */
import { rasterize } from '../src/rasterize.js';
import type { RgbaImage } from '@ttylabs/sigil/png';
import { createEmulator } from '@ttylabs/sigil/vt';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../..');

/** Where the recordings are kept. */
export const RECORDINGS: string = join(root, 'website/public/recordings');

/** Where the image is written, and what the README links. */
export const OUT: string = join(root, '.github/readme/examples.png');

/** The examples in the picture, in reading order: two to a row. */
export const EXAMPLES: readonly string[] = [
  'dashboard',
  'git-client',
  'editor',
  'file-manager',
  'chat',
  'system-monitor',
];

/** How many tiles are in a row. */
const COLUMNS = 2;

/** The font size of a tile, in pixels: small, because a row of two has to fit a page. */
const FONT_SIZE = 8;

/** The space between tiles and around them, in pixels. */
const GAP = 10;

/** What shows between the tiles. */
const BACKGROUND: readonly [number, number, number] = [13, 17, 23];

/** The label of the marker that says which frame a recording is shown by. */
const POSTER = 'poster';

/**
 * One recording's poster frame as an image.
 *
 * @param cast - The text of the `.cast` file.
 * @returns The frame, drawn in the dark scheme with no terminal's own colours in it.
 */
export function poster(cast: string): RgbaImage {
  const [first = '', ...rest] = cast.split('\n').filter((line) => line !== '');
  const header = JSON.parse(first) as { height: number; width: number };
  const vt = createEmulator({ cols: header.width, rows: header.height, scrollback: 0 });
  let marked = false;
  for (const line of rest) {
    const [, kind, text] = JSON.parse(line) as [number, string, string];
    if (kind === 'm' && text === POSTER) {
      marked = true;
      break;
    }
    if (kind === 'o') {
      vt.write(text);
    }
  }
  if (!marked) {
    throw new Error('A recording with no poster marker cannot be a still');
  }
  return rasterize(
    {
      cellStyle: (x, y) => {
        const line = vt.line(y);
        return line === undefined
          ? undefined
          : { attrs: line.attrs[x], bg: line.bg[x], fg: line.fg[x], link: '' };
      },
      charAt: (x, y) => vt.line(y)?.chars[x] ?? ' ',
      height: vt.rows,
      styleAt: () => 0,
      width: vt.cols,
    },
    { colorScheme: 'dark', env: {}, fontSize: FONT_SIZE }
  );
}

/**
 * The tiles laid out in rows on one background.
 *
 * Every column is as wide as the widest tile and every row as tall as the tallest in it, and a
 * smaller tile sits at the top left of its own cell, so the grid stays a grid whatever size
 * each terminal was.
 *
 * @param tiles - The images, in reading order.
 * @returns The picture.
 */
export function compose(tiles: readonly RgbaImage[]): RgbaImage {
  const cellWidth = Math.max(...tiles.map((tile) => tile.width));
  const rowHeights: number[] = [];
  for (const [index, tile] of tiles.entries()) {
    const row = Math.floor(index / COLUMNS);
    rowHeights[row] = Math.max(rowHeights[row] ?? 0, tile.height);
  }
  const tops = rowHeights.map((_, row) =>
    rowHeights.slice(0, row).reduce((sum, height) => sum + height + GAP, GAP)
  );
  const width = GAP + COLUMNS * (cellWidth + GAP);
  const height = GAP + rowHeights.reduce((sum, rowHeight) => sum + rowHeight + GAP, 0);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data.set([...BACKGROUND, 255], i);
  }
  for (const [index, tile] of tiles.entries()) {
    const left = GAP + (index % COLUMNS) * (cellWidth + GAP);
    const top = tops[Math.floor(index / COLUMNS)] ?? GAP;
    for (let y = 0; y < tile.height; y++) {
      const from = y * tile.width * 4;
      data.set(tile.data.subarray(from, from + tile.width * 4), ((top + y) * width + left) * 4);
    }
  }
  return { data, height, width };
}

/**
 * The picture, from the recordings on disk.
 *
 * @returns The image the README shows.
 */
export function renderReadmeImage(): RgbaImage {
  return compose(
    EXAMPLES.map((name) => poster(readFileSync(join(RECORDINGS, `${name}.cast`), 'utf8')))
  );
}
