import { ESC } from '../ansi/codes.js';

/**
 * The cursor and erase sequences, which are CSI rather than SGR.
 *
 * `src/ansi/codes.ts` is the SGR table -- codes that end in `m` and describe how
 * text looks. These end in other letters and describe where the cursor is and
 * what is on the screen, which is a different question with a different owner:
 * the styler never moves the cursor, and the terminal never styles anything.
 *
 * Written out rather than generated, for the same reason the SGR table is: the
 * name a caller types and the sequence the terminal receives sit on one line.
 */

/** Hides the cursor. A repaint with it visible flickers it across the line. */
export const HIDE_CURSOR: string = `${ESC}[?25l`;

/** Shows the cursor. Whatever hid it owes the terminal this one. */
export const SHOW_CURSOR: string = `${ESC}[?25h`;

/** Erases from the cursor to the end of the line, leaving the cursor put. */
export const ERASE_LINE_END: string = `${ESC}[K`;

/** Erases the whole line the cursor is on, leaving the cursor put. */
export const ERASE_LINE: string = `${ESC}[2K`;

/**
 * Erases from the cursor to the end of the screen.
 *
 * What a repaint clears: the cursor goes to the first row of the live region
 * and everything from there down goes, which is one sequence rather than an
 * erase per row and does not care how many rows the last frame wrapped to.
 */
export const ERASE_DOWN: string = `${ESC}[0J`;

/** Moves the cursor to column one of the line it is on. */
export const CURSOR_HOME: string = `\r`;

/**
 * Moves the cursor up.
 *
 * Zero is not "up none" to a terminal -- `ESC[0A` moves up one, because the
 * parameter defaults to 1 when it is absent or zero -- so no sequence is written
 * at all for a request to move nowhere.
 *
 * @param n - How many rows.
 * @returns The sequence, or an empty string.
 */
export function cursorUp(n: number): string {
  return n > 0 ? `${ESC}[${n}A` : '';
}

/**
 * Moves the cursor down. Zero writes nothing, as with `cursorUp()`.
 *
 * @param n - How many rows.
 * @returns The sequence, or an empty string.
 */
export function cursorDown(n: number): string {
  return n > 0 ? `${ESC}[${n}B` : '';
}

/**
 * Moves the cursor right. Zero writes nothing, as with `cursorUp()`.
 *
 * @param n - How many columns.
 * @returns The sequence, or an empty string.
 */
export function cursorRight(n: number): string {
  return n > 0 ? `${ESC}[${n}C` : '';
}

/**
 * Moves the cursor to a cell of the screen, counted from zero.
 *
 * CUP is one-based, so this adds the one here rather than leaving it to every
 * caller.
 *
 * @param row - The row, from the top.
 * @param column - The column, from the left.
 * @returns The sequence.
 */
export function cursorTo(row: number, column: number): string {
  return `${ESC}[${Math.max(0, row) + 1};${Math.max(0, column) + 1}H`;
}

/**
 * Sets the shape of the cursor and whether it blinks (DECSCUSR).
 *
 * `1` and `2` are a block, `3` and `4` an underline and `5` and `6` a bar, the odd
 * one blinking and the even one steady. `0` is whatever the terminal's own setting
 * is, which is what puts back what an app took.
 *
 * @param code - Which, from `0` to `6`.
 * @returns The sequence.
 */
export function cursorStyle(code: number): string {
  return `${ESC}[${code} q`;
}

/**
 * Moves the cursor to the top-left of the screen.
 *
 * `CURSOR_HOME` is a carriage return, which is the *line's* home; this is the
 * screen's. A full-screen backend positions absolutely rather than relatively,
 * because it owns every row and has no log above it to be careful of.
 */
export const CURSOR_TOP_LEFT: string = `${ESC}[H`;

/**
 * Switches to the alternate screen buffer, which has no scrollback of its own.
 *
 * `1049` rather than `47` or `1047`: it saves the cursor, switches, and clears
 * in one sequence, and it is what every terminal worth supporting implements.
 * The pair of these is what makes a full-screen app leave the user's scrollback
 * exactly as it found it.
 */
export const ENTER_ALT_SCREEN: string = `${ESC}[?1049h`;

/** Returns to the main screen. Whatever left it owes the terminal this one. */
export const LEAVE_ALT_SCREEN: string = `${ESC}[?1049l`;

/**
 * Asks the terminal to wrap a paste in markers.
 *
 * Without it a pasted block arrives as though it had been typed, so a newline in
 * the middle of it is Enter and a text input submits half an address. With it
 * the paste arrives between `ESC [ 200 ~` and `ESC [ 201 ~`, and what is between
 * them is content rather than keys.
 */
export const ENABLE_PASTE: string = `${ESC}[?2004h`;

/** Stops the markers. Whatever asked for them owes the terminal this one. */
export const DISABLE_PASTE: string = `${ESC}[?2004l`;

/** What a bracketed paste starts with. */
export const PASTE_START: string = `${ESC}[200~`;

/** What a bracketed paste ends with. */
export const PASTE_END: string = `${ESC}[201~`;

/**
 * Asks the terminal to report the mouse in the SGR encoding.
 *
 * `1006` is not optional and is never written on its own: the legacy encoding
 * puts a coordinate in one byte of `32 + n`, so it runs out at column 223, and
 * what that looks like is an app ignoring clicks down the right-hand side of a
 * wide window. Enabled *before* a tracking mode and disabled *after* one, so
 * there is never a window in which the mouse is being reported in an encoding
 * nothing here reads.
 */
export const ENABLE_MOUSE_SGR: string = `${ESC}[?1006h`;

/** Stops the SGR encoding. Whatever asked for it owes the terminal this one. */
export const DISABLE_MOUSE_SGR: string = `${ESC}[?1006l`;

/**
 * Button-event tracking: presses, releases, and motion while a button is held.
 *
 * The default, because the alternative reports every cell the pointer crosses
 * forever over what may be an ssh link. What it costs is `:hover`, which needs to
 * know where the pointer is when nobody is pressing anything.
 */
export const ENABLE_MOUSE_BUTTONS: string = `${ESC}[?1002h`;

/** Stops button-event tracking. */
export const DISABLE_MOUSE_BUTTONS: string = `${ESC}[?1002l`;

/**
 * Any-event tracking: every cell the pointer crosses, held or not.
 *
 * What `:hover` actually needs, and opt-in for the reason it is not the default:
 * this is a report per cell of pointer travel, for as long as the app runs.
 */
export const ENABLE_MOUSE_MOTION: string = `${ESC}[?1003h`;

/** Stops any-event tracking. */
export const DISABLE_MOUSE_MOTION: string = `${ESC}[?1003l`;

/**
 * Asks the terminal to report keys the legacy encoding cannot spell, in the Kitty
 * keyboard protocol's own words: push the "disambiguate escape codes" flag, `1`,
 * onto the terminal's stack of keyboard modes.
 *
 * Flag `1` and no other. It is the smallest request that makes Shift-Enter, Ctrl-I
 * and Ctrl-Shift-letter arrive as `CSI code ; modifiers u`, and it leaves a key
 * that produces text as the text it always was -- so a program that never read the
 * protocol still reads a typed `a` as `a`. The flags that report key releases
 * (`2`), every key as an escape code (`8`) and the text with them (`16`) change
 * what a plain letter looks like, which is a change to every reader of the stream
 * rather than to the keys that could not be told apart.
 *
 * A push and not a set (`CSI = 1 ; 1 u`), because the stack is what makes this
 * safe to hand back: a pop restores whatever was there before, where a set
 * leaves nothing to restore *to*. Each screen has a stack of its own, so a push
 * and its pop have to be made on the same one -- see `Terminal.enableKeyboardProtocol()`.
 */
export const PUSH_KEYBOARD_FLAGS: string = `${ESC}[>1u`;

/** Pops the mode `PUSH_KEYBOARD_FLAGS` pushed. Whatever pushed it owes the terminal this one. */
export const POP_KEYBOARD_FLAGS: string = `${ESC}[<u`;

/**
 * Begins a frame of synchronized output (DECSET 2026): a terminal that knows the mode
 * keeps showing what it had until `END_SYNC`, so that nobody sees half a frame. One that
 * does not know it ignores both. It is not a stack: two begins take one end.
 */
export const BEGIN_SYNC: string = `${ESC}[?2026h`;

/** Ends the frame, which the terminal then shows. Whatever began one owes the terminal this. */
export const END_SYNC: string = `${ESC}[?2026l`;

/**
 * A whole frame, marked so that a terminal shows all of it at once.
 *
 * One string and not two writes, so that nothing can run between the markers: not a
 * signal's handler, not an `exit`, not a throw.
 *
 * @param frame - What the frame writes. Nothing is written for an empty one.
 * @returns What to write.
 */
export function syncFrame(frame: string): string {
  return frame === '' ? '' : BEGIN_SYNC + frame + END_SYNC;
}

/**
 * Line endings a terminal will still be reading as line endings.
 *
 * A bare `\n` reaches column zero only because something translates it -- a
 * line discipline's ONLCR. `stty raw` turns that off, and a stream that is a
 * terminal with no line discipline behind it (an ssh channel an app passes as
 * its stdout) never had it. Untranslated, the second line of anything written
 * starts under the end of the first. Written out here rather than left to the
 * terminal, because whether the terminal is doing it is not something this can
 * see.
 *
 * @param text - What the app asked to write, which may already hold some.
 * @returns The same text, with every line ending a carriage return and a line
 * feed.
 */
export function crlf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

/**
 * Text ended for the stream it goes to: a screen gets `crlf()`, and anything
 * else the bytes it was given.
 *
 * @param terminal - The terminal, asked about the one stream.
 * @param text - What is being written.
 * @param to - Stdout unless this says stderr.
 * @returns What to write.
 */
export function crlfFor(
  terminal: { isTTY: boolean; stderr: { isTTY?: boolean } },
  text: string,
  to?: 'stderr'
): string {
  return (to === 'stderr' ? terminal.stderr.isTTY : terminal.isTTY) ? crlf(text) : text;
}
