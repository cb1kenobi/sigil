/**
 * An emulator's screen, as a PNG an agent can look at (SIG-1287).
 *
 * `@ttylabs/screenshot` reads a grid of cells, and an emulator's rows already
 * hold what it reads -- a character, a foreground and a background in the
 * canvas's own colour numbering, and attribute bits in the canvas's own order --
 * so the adapter below is a view and copies nothing.
 */

import type { CellGrid } from '@ttylabs/screenshot';
import { DEFAULT_STYLE, type Style } from '@ttylabs/sigil/canvas';
import type { Emulator } from '@ttylabs/sigil/vt';

/**
 * The most cells a screenshot is taken of. A session may be 1000 by 1000, which
 * would be a PNG some 8,000 by 18,000 pixels and many megabytes of base64 in
 * one tool result -- more than a client will show, whatever the format allows.
 * 20,000 is 200 by 100: about 1,700 by 1,700 pixels at the default size.
 */
export const MAX_SCREENSHOT_CELLS = 20_000;

/**
 * The screen of an emulator as a `CellGrid`.
 *
 * `styleAt()` is `0` everywhere because there is no table to index: every cell
 * answers `cellStyle()`, which is what the screenshot reads first, so the index
 * is never asked for a style.
 */
export class EmulatorGrid implements CellGrid {
  readonly #emulator: Emulator;

  constructor(emulator: Emulator) {
    this.#emulator = emulator;
  }

  get height(): number {
    return this.#emulator.rows;
  }

  get width(): number {
    return this.#emulator.cols;
  }

  charAt(x: number, y: number): string {
    return this.#emulator.line(y)?.chars[x] ?? ' ';
  }

  cellStyle(x: number, y: number): Style | undefined {
    const line = this.#emulator.line(y);
    if (line === undefined || x >= line.width) {
      return DEFAULT_STYLE;
    }
    return {
      attrs: line.attrs[x] as number,
      bg: line.bg[x] as number,
      fg: line.fg[x] as number,
      link: this.#emulator.link(line.link[x] as number),
    };
  }

  styleAt(): number {
    return 0;
  }
}

/**
 * The screen as PNG bytes, at the terminal's own size.
 *
 * `@ttylabs/screenshot` is loaded here and not at import, so a server that never
 * takes a screenshot never reads its fonts -- and `tools/list` answers on a
 * machine where it is missing. The colours are the screenshot package's dark
 * defaults, with the environment not consulted: the server's variables are not
 * the terminal's, and the same screen is the same picture everywhere. The cursor
 * is not drawn, as the package never draws one.
 *
 * @param emulator - The screen.
 * @returns The PNG.
 * @throws Where the screen is larger than `MAX_SCREENSHOT_CELLS`.
 */
export async function screenPng(emulator: Emulator): Promise<Uint8Array> {
  const cells = emulator.cols * emulator.rows;
  if (cells > MAX_SCREENSHOT_CELLS) {
    throw new RangeError(
      `The screen is ${emulator.cols}x${emulator.rows}, which is too large for a PNG (at most ${MAX_SCREENSHOT_CELLS} cells, for instance 200x100): resize it, or read it as text`
    );
  }
  const { screenshot } = await import('@ttylabs/screenshot');
  return screenshot(new EmulatorGrid(emulator), { env: {}, format: 'png' });
}
