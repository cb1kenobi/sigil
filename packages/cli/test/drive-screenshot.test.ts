import { EmulatorGrid, MAX_SCREENSHOT_CELLS, screenPng } from '../src/drive/screenshot.ts';
import { endClients, McpClient } from './drive-client.ts';
import { BUILTIN_PALETTES, type Rgb } from '@ttylabs/screenshot';
import { decodePng, type RgbaImage } from '@ttylabs/sigil/png';
import { createEmulator } from '@ttylabs/sigil/vt';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * `sigil mcp`'s screenshot: the screen of a session as a PNG (SIG-1287). The
 * emulator is fed bytes the way a program's output would be, so these are the
 * cells a real run draws without a pty; the last block is the end to end, over
 * the protocol.
 */

const ESC = String.fromCodePoint(0x1b);

const here = dirname(fileURLToPath(import.meta.url));

afterEach(endClients);

/** One pixel of an image. */
function pixel(image: RgbaImage, x: number, y: number): [number, number, number] {
  const at = (y * image.width + x) * 4;
  return [image.data[at] as number, image.data[at + 1] as number, image.data[at + 2] as number];
}

/** Whether any pixel of a rectangle differs from the first one in it. */
function varies(image: RgbaImage, x: number, y: number, width: number, height: number): boolean {
  const first = pixel(image, x, y).join();
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      if (pixel(image, x + dx, y + dy).join() !== first) {
        return true;
      }
    }
  }
  return false;
}

/** A colour as the three numbers a pixel is read as. */
function channels(color: Rgb): [number, number, number] {
  return [color.r, color.g, color.b];
}

describe('screenPng()', () => {
  it('should be sized to the terminal, a whole number of pixels per cell', async () => {
    const small = decodePng(await screenPng(createEmulator({ cols: 10, rows: 4 })));
    const large = decodePng(await screenPng(createEmulator({ cols: 20, rows: 8 })));
    expect(small.width % 10).toBe(0);
    expect(small.height % 4).toBe(0);
    expect(small.width).toBeGreaterThan(10);
    // a cell is the same size however many of them there are
    expect(large.width).toBe(small.width * 2);
    expect(large.height).toBe(small.height * 2);
  });

  it('should draw what is on the screen, and not a blank one', async () => {
    const blank = createEmulator({ cols: 12, rows: 3 });
    const drawn = createEmulator({ cols: 12, rows: 3 });
    drawn.write('hello');
    const empty = decodePng(await screenPng(blank));
    const image = decodePng(await screenPng(drawn));
    const cellWidth = image.width / 12;
    const cellHeight = image.height / 3;

    // nothing on a screen is one colour all over, and the same screen with text is not
    expect(varies(empty, 0, 0, empty.width, empty.height)).toBe(false);
    expect(varies(image, 0, 0, cellWidth * 5, cellHeight)).toBe(true);
    // below the text is the background, in the terminal's own colour
    expect(pixel(image, 0, image.height - 1)).toStrictEqual(
      channels(BUILTIN_PALETTES.dark.background)
    );
  });

  it('should draw a cell in the colours the program gave it', async () => {
    const vt = createEmulator({ cols: 12, rows: 3 });
    // a blank cell with a background is how a focus shows, and a 24-bit one beside it
    vt.write(`${ESC}[44m ${ESC}[0m${ESC}[48;2;255;128;0m ${ESC}[0m`);
    const image = decodePng(await screenPng(vt));
    const cellWidth = image.width / 12;

    expect(pixel(image, 0, 0)).toStrictEqual(channels(BUILTIN_PALETTES.dark.palette[4]!));
    expect(pixel(image, cellWidth, 0)).toStrictEqual([255, 128, 0]);
    expect(pixel(image, cellWidth * 2, 0)).toStrictEqual(
      channels(BUILTIN_PALETTES.dark.background)
    );
  });

  it('should draw an inverse cell with the colours swapped, which is how many apps show a focus', async () => {
    const vt = createEmulator({ cols: 12, rows: 3 });
    vt.write(`${ESC}[7m ${ESC}[0m`);
    const image = decodePng(await screenPng(vt));

    expect(pixel(image, 0, 0)).toStrictEqual(channels(BUILTIN_PALETTES.dark.foreground));
  });

  it('should refuse a screen too large to be a picture', async () => {
    const vt = createEmulator({ cols: 1000, rows: 1000 });
    await expect(screenPng(vt)).rejects.toThrow(`at most ${MAX_SCREENSHOT_CELLS} cells`);
  });
});

describe('EmulatorGrid', () => {
  it('should hold a wide character in the cell it begins, and nothing in the one it covers', () => {
    const vt = createEmulator({ cols: 6, rows: 2 });
    vt.write('a中z');
    const grid = new EmulatorGrid(vt);
    expect([0, 1, 2, 3].map((x) => grid.charAt(x, 0))).toStrictEqual(['a', '中', '', 'z']);
  });

  it('should say what a cell looks like, with the link it carries', () => {
    const vt = createEmulator({ cols: 6, rows: 2 });
    vt.write(`${ESC}[1;31mb${ESC}[0m${ESC}]8;;https://example.com${ESC}\\l${ESC}]8;;${ESC}\\`);
    const grid = new EmulatorGrid(vt);
    expect(grid.cellStyle(0, 0)).toMatchObject({ attrs: 1, bg: -1, fg: 1, link: '' });
    expect(grid.cellStyle(1, 0)).toMatchObject({ link: 'https://example.com' });
    expect(grid.cellStyle(2, 0)).toMatchObject({ attrs: 0, fg: -1, link: '' });
  });
});

describe('app_screen with format "png"', () => {
  it('should answer an image the size of the terminal, and the status line', async () => {
    const client = new McpClient();
    await client.initialize();
    const started = await client.call('app_start', {
      args: [join(here, 'fixtures', 'drive', 'echo.mjs')],
      cols: 40,
      command: process.execPath,
      rows: 10,
    });
    const id = String(started.structuredContent?.session);
    await client.text('app_wait', { session: id, text: 'ready 40x10', timeout_ms: 30_000 });

    const answer = (await client.call('app_screen', { format: 'png', session: id })) as {
      content: { data?: string; mimeType?: string; text?: string; type: string }[];
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
    };
    expect(answer.isError).toBeUndefined();
    const [image, status] = answer.content;
    expect(image).toMatchObject({ mimeType: 'image/png', type: 'image' });
    const png = decodePng(Buffer.from(image?.data ?? '', 'base64'));
    expect(png.width % 40).toBe(0);
    expect(png.height % 10).toBe(0);
    // the first row says `ready 40x10`, which is not a blank picture
    expect(varies(png, 0, 0, (png.width / 40) * 11, png.height / 10)).toBe(true);
    // the rows are the picture's, and are not said twice
    expect(status?.text).toMatch(/^-- 40x10 \| .*running$/);
    expect(answer.content).toHaveLength(2);
    expect(answer.structuredContent).toMatchObject({ cols: 40, rows: 10, running: true });

    const history = await client.call('app_screen', { format: 'png', scrollback: 5, session: id });
    expect(history.isError).toBe(true);
    expect(history.content[0]?.text).toContain('scrollback');

    // the other tools answer text, and refuse a picture they have no place for
    const wait = await client.call('app_wait', { format: 'png', session: id });
    expect(wait.isError).toBe(true);

    client.close();
    expect(await client.exited).toStrictEqual({ code: 0, signal: null });
  }, 60_000);
});
