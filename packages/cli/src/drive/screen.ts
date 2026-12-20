/**
 * An emulator's screen, as text an agent can read (SIG-1268).
 *
 * Plain cells first: the rows as the program drew them, trailing blanks cut,
 * and below them one line saying where the cursor is, what the title is and
 * whether the program is still running. A separate way to ask for colours and
 * styles lists the runs of cells whose look is not the terminal's own, because
 * a highlighted row is the only place a focus shows in most full-screen apps and
 * plain text cannot say it.
 */

import type { Exit } from './session.ts';
import { ATTR, DEFAULT_COLOR, rgbChannels } from '@ttylabs/sigil/canvas';
import type { Emulator } from '@ttylabs/sigil/vt';

/** What `screenText()` and `styleRuns()` read, besides the emulator. */
export interface ScreenOptions {
  /** Rows of history above the screen to include. */
  readonly scrollback?: number;
}

/**
 * What an agent is told when the pty says a program's output may not all have arrived
 * (SIG-1321). It is the one thing that tells an empty screen that is the truth from one
 * that is not, so it says what to do about it and not only that it happened.
 */
export const INCOMPLETE_OUTPUT =
  "output may be incomplete: on macOS a program that ends before its terminal is read can lose what it printed, so a blank or short screen may not be all it wrote. Run it again, or keep it running for a moment after it prints, as sh -c 'program; s=$?; sleep 1; exit $s' does, which keeps the exit code the program's and not sleep's";

/** The attribute names, in the order they are listed. */
const ATTRIBUTES: readonly (readonly [string, number])[] = [
  ['bold', ATTR.bold],
  ['dim', ATTR.dim],
  ['italic', ATTR.italic],
  ['underline', ATTR.underline],
  ['inverse', ATTR.inverse],
  ['hidden', ATTR.hidden],
  ['strikethrough', ATTR.strikethrough],
  ['overline', ATTR.overline],
];

/**
 * A colour as one word: `ansi:4` for the palette, which is what a program that
 * asked for "blue" gets, and `#rrggbb` for a 24-bit one.
 *
 * @param color - A cell's colour, which is not the default.
 * @returns The word.
 */
function colorWord(color: number): string {
  const channels = rgbChannels(color);
  return channels === undefined
    ? `ansi:${color}`
    : `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The screen's rows as text, with the history above it where asked.
 *
 * Rows below the last one with anything on it are dropped, and the cursor's row
 * is kept even when it is blank, so a prompt waiting at an empty line is not
 * lost. Everything else is as drawn: a blank row in the middle is a blank line.
 *
 * @param emulator - The screen.
 * @param opts - How much history.
 * @returns The lines, and how many of them are history.
 */
export function screenLines(
  emulator: Emulator,
  opts: ScreenOptions = {}
): { history: number; lines: string[] } {
  const history = Math.min(Math.max(opts.scrollback ?? 0, 0), emulator.scrollbackLength);
  const lines: string[] = [];
  for (let row = -history; row < 0; row++) {
    lines.push(emulator.line(row)?.text() ?? '');
  }
  const screen = emulator.text();
  let last = screen.length - 1;
  while (last > 0 && screen[last] === '' && last > emulator.cursor.y) {
    last--;
  }
  lines.push(...screen.slice(0, last + 1));
  return { history, lines };
}

/**
 * What is on the screen, and the one line that says the rest.
 *
 * @param emulator - The screen.
 * @param exit - How the program ended, when it has.
 * @param opts - How much history.
 * @returns The text.
 */
export function screenText(
  emulator: Emulator,
  exit: Exit | undefined,
  opts?: ScreenOptions
): string {
  const { history, lines } = screenLines(emulator, opts);
  return `${lines.join('\n')}\n${footer(emulator, exit, history)}`;
}

/**
 * The line under a screen: its size, where the cursor is (zero-based, row then
 * column), the title, and whether the program is running.
 *
 * @param emulator - The screen.
 * @param exit - How the program ended, when it has.
 * @param history - How many of the lines above are history, which shifts every row number.
 * @returns The line.
 */
export function footer(emulator: Emulator, exit: Exit | undefined, history = 0): string {
  const { cursor } = emulator;
  const parts = [
    `${emulator.cols}x${emulator.rows}`,
    cursor.visible
      ? `cursor row ${cursor.y + history} col ${cursor.x}`
      : `cursor hidden (last at row ${cursor.y + history} col ${cursor.x})`,
    ...(emulator.title ? [`title ${JSON.stringify(emulator.title)}`] : []),
    exit === undefined
      ? 'running'
      : exit.signal
        ? `ended by ${exit.signal}`
        : `exited with code ${exit.code}`,
    ...(exit?.outputMayBeIncomplete === true ? [INCOMPLETE_OUTPUT] : []),
  ];
  return `-- ${parts.join(' | ')}${history > 0 ? ` | ${history} lines of history above the screen` : ''}`;
}

/**
 * The cells whose look is not the terminal's own, as runs along a row.
 *
 * A blank cell with a background counts, since that is what a highlighted row
 * is; a blank one in the terminal's own colours does not, so an ordinary screen
 * lists nothing.
 *
 * @param emulator - The screen.
 * @returns One line per run: `row 3 col 1-58: fg=ansi:7 bg=ansi:4`.
 */
export function styleRuns(emulator: Emulator): string[] {
  const runs: string[] = [];
  for (let row = 0; row < emulator.rows; row++) {
    const line = emulator.line(row);
    if (line === undefined) {
      continue;
    }
    let from = -1;
    const flush = (to: number): void => {
      if (from < 0) {
        return;
      }
      const fg = line.fg[from] as number;
      const bg = line.bg[from] as number;
      const attrs = line.attrs[from] as number;
      const words = [
        ...ATTRIBUTES.filter(([, bit]) => (attrs & bit) !== 0).map(([name]) => name),
        ...(fg === DEFAULT_COLOR ? [] : [`fg=${colorWord(fg)}`]),
        ...(bg === DEFAULT_COLOR ? [] : [`bg=${colorWord(bg)}`]),
      ];
      runs.push(`row ${row} col ${from}${to - 1 > from ? `-${to - 1}` : ''}: ${words.join(' ')}`);
      from = -1;
    };
    for (let x = 0; x < line.width; x++) {
      const same =
        from >= 0 &&
        line.fg[x] === line.fg[from] &&
        line.bg[x] === line.bg[from] &&
        line.attrs[x] === line.attrs[from];
      const plain =
        line.fg[x] === DEFAULT_COLOR && line.bg[x] === DEFAULT_COLOR && line.attrs[x] === 0;
      if (same) {
        continue;
      }
      flush(x);
      if (!plain) {
        from = x;
      }
    }
    flush(line.width);
  }
  return runs;
}
