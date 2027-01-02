/**
 * One row of an emulated screen: the characters, colours, attributes and links it holds, column by
 * column.
 */
declare class Line {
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
  wrapped: boolean;
  /**
   * Whether the last column is padding: a wide character did not fit in it, so it was left
   * blank and the character began the next row. Only meaningful with `wrapped`, and a copy
   * leaves that blank out, since the program never wrote it.
   */
  padded: boolean;
  readonly width: number;
  constructor(width: number, bg?: number);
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
  clear(from: number, to: number, bg: number): void;
  /** Copies one cell from another line. */
  copyCell(x: number, from: Line, fromX: number): void;
  /**
   * Moves the cells from `x` to the end of the line `count` places right, and
   * blanks the gap: what ICH does. Whatever is pushed off the end is lost.
   */
  insert(x: number, count: number, bg: number): void;
  /** Moves the cells after `x + count` left over it and blanks the end: DCH. */
  delete(x: number, count: number, bg: number): void;
  /**
   * A copy, cut or padded to a width.
   *
   * A wide character the new edge would cut in half is blanked, since half of
   * one is not something a cell can hold.
   */
  resized(width: number, bg: number): Line;
  /** The row as plain text, trailing blanks cut: what a test and a copy read. */
  text(): string;
}
/** Which mouse events a program asked to be told about. */
type MouseTracking = "any" | "button" | "none" | "normal" | "x10";
/** How a mouse report is written: the legacy bytes, UTF-8 coordinates, or SGR's decimals. */
type MouseEncoding = "sgr" | "utf8" | "x10";
/** The shape a program asked its cursor to be drawn in. */
type CursorShape = "bar" | "block" | "underline";
/** What the program has switched on, which is what decides how keys and the mouse are sent. */
interface EmulatorModes {
  /**
   * DECSET 1007, alternate scroll: on the alternate screen, with no mouse tracking
   * on, the wheel is the Up and Down arrow keys. On unless the program turns it off,
   * which is how most terminals ship it -- xterm's own default is off, and a pager
   * never asks, so the wheel would do nothing in `less` there.
   */
  alternateScroll: boolean;
  /** DECCKM: arrows are `ESC O A` rather than `ESC [ A`. */
  appCursor: boolean;
  /** DECKPAM: the keypad sends application sequences. */
  appKeypad: boolean;
  /** DECSET 2004: a paste is wrapped so the program can tell it from typing. */
  bracketedPaste: boolean;
  /** DECSET 1004: the program wants to hear when the terminal gains or loses focus. */
  focusEvents: boolean;
  /**
   * The Kitty keyboard protocol's flags in effect on the screen being shown, a
   * bitmask: `1` disambiguate escape codes, `8` report all keys as escape codes,
   * `16` report the text a key types. `0` is the legacy encoding, which is what a
   * program that never pushed any gets. Only those three are kept: see
   * `KITTY_SUPPORTED` in `keys.ts` for why the others cannot be.
   */
  keyboard: number;
  /** LNM: a line feed also returns the carriage. */
  lineFeedNewLine: boolean;
  /** DECSET 1000 and its relatives. */
  mouse: MouseTracking;
  /** DECSET 1005 and 1006. */
  mouseEncoding: MouseEncoding;
  /** DECSCNM: the whole screen drawn inverted. */
  reverseVideo: boolean;
  /**
   * DECSET 2026, synchronized output: the program is in the middle of a frame, and
   * what is on the screen now is not one to show. The emulator applies everything as
   * it arrives and does not hold anything back itself; a view that paints is the one
   * to wait for this to clear.
   */
  syncOutput: boolean;
}
/** Where the cursor is and how it looks. */
interface EmulatorCursor {
  readonly blink: boolean;
  readonly shape: CursorShape;
  readonly visible: boolean;
  readonly x: number;
  readonly y: number;
}
/** What `createEmulator()` takes: the columns and rows, and how much scrollback to keep. */
interface EmulatorOptions {
  /** Columns. Defaults to 80. */
  cols?: number;
  /**
   * How many rows scrolled off the top are kept, on the main screen. Defaults
   * to 1000, which is what xterm keeps and what a terminal tab is used to; `0`
   * keeps none.
   */
  scrollback?: number;
  /** Rows. Defaults to 24. */
  rows?: number;
}
/** What an emulator tells whoever is listening, and with what. */
interface EmulatorEvents {
  bell: [];
  /** The screen changed. Once per `write()`, however much the write changed. */
  change: [];
  /** What the terminal says back to the program: a position report, a device report. */
  reply: [data: string];
  /**
   * The program set a title, with control and format characters already gone, or a
   * full reset cleared one, which is `''`.
   */
  title: [title: string];
}
/** A terminal emulator: the bytes a program wrote go in, and a grid of cells comes out. */
declare class Emulator {
  #private;
  /**
   * What the program has switched on. The live object: read it, and do not write it,
   * since the emulator is what writes it as the program asks.
   */
  readonly modes: EmulatorModes;
  constructor(options?: EmulatorOptions);
  /** Whether the program is on the alternate screen, which has no scrollback. */
  get altScreen(): boolean;
  /** The number of columns. */
  get cols(): number;
  /** Where the cursor is and how it looks. */
  get cursor(): EmulatorCursor;
  /** The number of rows. */
  get rows(): number;
  /**
   * How many rows have moved from the screen into the history, net of the ones a
   * grow took back. Unlike `scrollbackLength` it keeps counting once the history is
   * full and the oldest rows are being cut, which is what lets a view that is
   * reading old output stay on the same rows while new ones arrive.
   */
  get scrolled(): number;
  /**
   * How many times synchronized output has been begun: set while it was not.
   *
   * A view that only sees the emulator between writes cannot tell a frame that
   * went on from one that ended and another that began inside the same write, and
   * this is what says so.
   */
  get syncFrames(): number;
  /** How many rows of history there are above the screen. */
  get scrollbackLength(): number;
  /** The program's title for the terminal, or `''` while it has set none. */
  get title(): string;
  /**
   * A number that changes whenever the screen does, for something that wants to
   * know whether to repaint without listening.
   */
  get version(): number;
  /**
   * One row, counted from the top of the screen.
   *
   * Negative indices are the scrollback, so `-1` is the row that scrolled off
   * most recently; that is how an element paints a window onto both with one
   * subtraction.
   *
   * @param index - `0` to `rows - 1` for the screen, below `0` for history.
   * @returns The row, or `undefined` outside what there is.
   */
  line(index: number): Line | undefined;
  /**
   * The target of a link a cell carries.
   *
   * @param index - A row's `link` entry.
   * @returns The URL, or `''` for no link.
   */
  link(index: number): string;
  /**
   * Starts listening.
   *
   * What a listener throws comes out of the call that emitted the event, once that
   * call has done all of its work.
   *
   * @param event - Which event.
   * @param listener - What to call.
   * @returns Stops listening.
   */
  on<E extends keyof EmulatorEvents>(event: E, listener: (...args: EmulatorEvents[E]) => void): () => void;
  /**
   * Resets everything but what has scrolled off: what RIS does.
   */
  reset(): void;
  /**
   * Gives the screen a new size.
   *
   * Nothing reflows: a line is cut or padded to the new width, so what was
   * wrapped stays wrapped where it was. Rows are what a shrink loses from the
   * top into the scrollback, so the cursor stays on the screen, and what a
   * grow brings back from it.
   *
   * @param cols - The new column count.
   * @param rows - The new row count.
   */
  resize(cols: number, rows: number): void;
  /**
   * The screen as lines of text, trailing blanks cut.
   *
   * @returns One string per row of the screen.
   */
  text(): string[];
  /**
   * Applies what a program wrote.
   *
   * Bytes are decoded as UTF-8 here, with a decoder that keeps a character split
   * across two writes until the rest of it arrives -- which is the one thing a
   * caller reading a pipe cannot be left to do, since every `data` event is cut
   * wherever the kernel cut it. A string is taken as it is.
   *
   * @param data - Bytes or text from the program.
   */
  write(data: string | Uint8Array): void;
  /** Drops the history, which is what `ESC [ 3 J` and a "clear scrollback" ask for. */
  clearScrollback(): void;
}
/** Creates an emulator. */
declare function createEmulator(options?: EmulatorOptions): Emulator;
export { EmulatorModes as a, MouseTracking as c, EmulatorEvents as i, createEmulator as l, Emulator as n, EmulatorOptions as o, EmulatorCursor as r, MouseEncoding as s, CursorShape as t, Line as u };