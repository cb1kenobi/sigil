/**
 * A terminal emulator: bytes a program wrote, turned into a grid of cells.
 *
 * It is the other side of what `@ttylabs/sigil/terminal` does. That wrapper is a
 * program writing to a terminal; this is the terminal. Everything a child prints
 * -- text, a cursor move, a clear, a colour, the alternate screen -- is applied
 * to a screen model that an element can paint and a test can read as text, and
 * what the terminal would have written back (a cursor position report, which a
 * full-screen editor asks for before it draws) is handed to a listener.
 *
 * ```js
 * const vt = createEmulator({ cols: 80, rows: 24 });
 * vt.on('reply', (data) => child.stdin.write(data));
 * vt.write('hello\r\n\x1b[31mred\x1b[0m');
 * vt.text(); // ['hello', 'red', '', ...]
 * ```
 *
 * The subset, which is the decision recorded in `AGENTS.md`: VT100's cursor,
 * erase, scroll-region and charset commands, xterm's SGR with 256 colours and
 * truecolor, the alternate screen, the cursor and keypad modes, bracketed paste,
 * mouse reporting modes, and OSC 0/2 titles and OSC 8 hyperlinks. A sequence
 * outside it is dropped rather than printed, which is what a terminal does with
 * one it does not know.
 */

import { ATTR, DEFAULT_COLOR } from '../canvas/style.js';
import { charWidth, graphemeWidth } from '../width/index.js';
import { KITTY_SUPPORTED } from './keys.js';
import { Line, WIDE_TAIL } from './line.js';
import { type CsiSequence, createParser, ownCopy, type Parser } from './parser.js';

/** Which mouse events a program asked to be told about. */
export type MouseTracking = 'any' | 'button' | 'none' | 'normal' | 'x10';

/** How a mouse report is written: the legacy bytes, UTF-8 coordinates, or SGR's decimals. */
export type MouseEncoding = 'sgr' | 'utf8' | 'x10';

/** The shape a program asked its cursor to be drawn in. */
export type CursorShape = 'bar' | 'block' | 'underline';

/** What the program has switched on, which is what decides how keys and the mouse are sent. */
export interface EmulatorModes {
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
export interface EmulatorCursor {
  readonly blink: boolean;
  readonly shape: CursorShape;
  readonly visible: boolean;
  readonly x: number;
  readonly y: number;
}

/** What `createEmulator()` takes: the columns and rows, and how much scrollback to keep. */
export interface EmulatorOptions {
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
export interface EmulatorEvents {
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

/** The most columns or rows an emulator is built at, so a bad size cannot ask for gigabytes. */
const MAX_SIZE = 1000;

/** How many pushes of the Kitty keyboard flags a screen keeps, which is what kitty keeps. */
const MAX_KEYBOARD_STACK = 100;

/** The Kitty keyboard flags of one screen: what is in effect, and what a pop goes back to. */
interface KeyboardStack {
  current: number;
  readonly stack: number[];
}

/** The default scrollback, which is what xterm keeps. */
const DEFAULT_SCROLLBACK = 1000;

/** The longest cluster one cell holds, in UTF-16 units. */
const MAX_CLUSTER = 32;

/** The most links one emulator remembers, which is what a cell's index can name. */
const MAX_LINKS = 0xffff;

/**
 * The most characters the link targets one emulator keeps may add up to, in UTF-16
 * units. A target is up to 8 KiB, so the count alone let a program hold 1 GB.
 */
const MAX_LINK_CHARS = 8_000_000;

/** How big the link table gets before the first sweep for links no cell holds. */
const MIN_SWEEP = 4096;

/** How many new links to take without a sweep after one that freed almost nothing. */
const SWEEP_HOLD_OFF = 4096;

/** A sweep that leaves less room than this under the limit was not worth its scan, and the next one waits. */
const SWEEP_WORTH = 256;

/** The same for the character budget: less room than this left, and the next sweep waits. */
const SWEEP_WORTH_CHARS = 1_000_000;

/**
 * DEC special graphics: what `ESC ( 0` makes of `0x5f` to `0x7e`.
 *
 * The line-drawing set every ncurses box is drawn with. Written as a string so
 * the table is read as the glyphs it is.
 */
const LINE_DRAWING = String.fromCodePoint(
  0x20,
  0x25c6,
  0x2592,
  0x2409,
  0x240c,
  0x240d,
  0x240a,
  0xb0,
  0xb1,
  0x2424,
  0x240b,
  0x2518,
  0x2510,
  0x250c,
  0x2514,
  0x253c,
  0x23ba,
  0x23bb,
  0x2500,
  0x23bc,
  0x23bd,
  0x251c,
  0x2524,
  0x2534,
  0x252c,
  0x2502,
  0x2264,
  0x2265,
  0x3c0,
  0x2260,
  0xa3,
  0xb7
);

/** Bidi controls and isolates, which reorder what is drawn around them. */
const BIDI = /\p{Bidi_Control}/gu;

/** The same without `g`, whose `test()` remembers where it stopped. */
const BIDI_CONTROL = /\p{Bidi_Control}/u;

/** What a title may not hold: control and format characters, the way a message is cleaned. */
const UNSAFE_TITLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** The zero width joiner, which glues the emoji after it to the one before. */
const ZWJ = String.fromCodePoint(0x200d);

/** What a joiner glues on: the emoji of a sequence. */
const PICTOGRAPH = /\p{Extended_Pictographic}/u;

/** A regional indicator, two of which make a flag. */
function isRegional(cp: number): boolean {
  return cp >= 0x1f1e6 && cp <= 0x1f1ff;
}

/** The pen: what is applied to the next character written. */
interface Pen {
  attrs: number;
  bg: number;
  fg: number;
  link: number;
}

/** What DECSC saves and DECRC puts back. */
interface Saved {
  charsets: string[];
  gl: number;
  origin: boolean;
  pen: Pen;
  wrapPending: boolean;
  x: number;
  y: number;
}

/**
 * A palette colour, `0` to `255`.
 *
 * The same number `palette()` in the canvas returns, written here as itself so
 * that this module need not call a function per SGR parameter.
 */
function indexed(n: number): number {
  return n;
}

/** 24-bit colour, packed the way `rgb()` in the canvas packs it. */
function packed(r: number, g: number, b: number): number {
  return 0x100 + ((r << 16) | (g << 8) | b);
}

/** Clamps a number a program sent to a channel, or `-1` when it is not one. */
function channel(n: number): number {
  return n >= 0 && n <= 255 ? n : -1;
}

/** A terminal emulator: the bytes a program wrote go in, and a grid of cells comes out. */
export class Emulator {
  readonly #listeners: { [E in keyof EmulatorEvents]: Set<(...args: EmulatorEvents[E]) => void> } =
    { bell: new Set(), change: new Set(), reply: new Set(), title: new Set() };
  readonly #parser: Parser;
  readonly #linkIndex = new Map<string, number>();
  readonly #links: string[] = [''];
  /** Table slots a sweep emptied, taken before the table grows. */
  readonly #freeLinks: number[] = [];
  /** The length of every target in the table, added up. */
  #linkChars = 0;
  readonly #scrollbackLimit: number;
  #alt = false;
  /** Whether the alternate screen was entered by 1049, which is what saved the main screen's cursor. */
  #altSavedCursor = false;
  #altLines: Line[] = [];
  #blink = true;
  #charsets: string[] = ['B', 'B', 'B', 'B'];
  #cols: number;
  #decoder: TextDecoder | undefined;
  /** The first thing a listener threw during the call in progress, raised once it is done. */
  #failed: { error: unknown } | undefined;
  #gl = 0;
  #lastPrinted = '';
  /** The table size that makes the next new link sweep first. */
  #sweepAt = MIN_SWEEP;
  /** New links still to take before a sweep is allowed again. */
  #sweepHoldOff = 0;
  #lines: Line[] = [];
  #mainLines: Line[] = [];
  #origin = false;
  #pen: Pen = { attrs: 0, bg: DEFAULT_COLOR, fg: DEFAULT_COLOR, link: 0 };
  #rows: number;
  #saved: Saved | undefined;
  #savedAlt: Saved | undefined;
  #scrollback: Line[] = [];
  #scrolled = 0;
  #scrollBottom = 0;
  #scrollTop = 0;
  #shape: CursorShape = 'block';
  #syncFrames = 0;
  #tabs: boolean[] = [];
  #title = '';
  #version = 0;
  #visible = true;
  #wrap = true;
  #wrapPending = false;
  #insert = false;
  /** Whether the last thing written was a joiner, which the next character may belong to. */
  #joiner = false;
  #x = 0;
  #y = 0;

  /**
   * What the program has switched on. The live object: read it, and do not write it,
   * since the emulator is what writes it as the program asks.
   */
  readonly modes: EmulatorModes = {
    alternateScroll: true,
    appCursor: false,
    appKeypad: false,
    bracketedPaste: false,
    focusEvents: false,
    keyboard: 0,
    lineFeedNewLine: false,
    mouse: 'none',
    mouseEncoding: 'x10',
    reverseVideo: false,
    syncOutput: false,
  };

  /** The Kitty keyboard flags of the main screen and of the alternate one: each has a stack of its own. */
  #keyboardMain: KeyboardStack = { current: 0, stack: [] };
  #keyboardAlt: KeyboardStack = { current: 0, stack: [] };

  constructor(options: EmulatorOptions = {}) {
    const cols = options.cols ?? 80;
    const rows = options.rows ?? 24;
    assertSize(cols, 'columns');
    assertSize(rows, 'rows');
    const scrollback = options.scrollback ?? DEFAULT_SCROLLBACK;
    if (!Number.isInteger(scrollback) || scrollback < 0) {
      throw new TypeError(`Expected scrollback to be a whole number of rows, not ${scrollback}`);
    }
    this.#cols = cols;
    this.#rows = rows;
    this.#scrollbackLimit = scrollback;
    this.#scrollBottom = rows - 1;
    this.#mainLines = blankLines(rows, cols);
    this.#lines = this.#mainLines;
    this.#tabs = defaultTabs(cols);
    this.#parser = createParser({
      csi: (sequence) => this.#csi(sequence),
      control: (code) => this.#control(code),
      escape: (intermediates, final) => this.#escape(intermediates, final),
      osc: (data) => this.#osc(data),
      print: (text) => this.#print(text),
    });
  }

  /** Whether the program is on the alternate screen, which has no scrollback. */
  get altScreen(): boolean {
    return this.#alt;
  }

  /** The number of columns. */
  get cols(): number {
    return this.#cols;
  }

  /** Where the cursor is and how it looks. */
  get cursor(): EmulatorCursor {
    return {
      blink: this.#blink,
      shape: this.#shape,
      visible: this.#visible,
      x: this.#x,
      y: this.#y,
    };
  }

  /** The number of rows. */
  get rows(): number {
    return this.#rows;
  }

  /**
   * How many rows have moved from the screen into the history, net of the ones a
   * grow took back. Unlike `scrollbackLength` it keeps counting once the history is
   * full and the oldest rows are being cut, which is what lets a view that is
   * reading old output stay on the same rows while new ones arrive.
   */
  get scrolled(): number {
    return this.#scrolled;
  }

  /**
   * How many times synchronized output has been begun: set while it was not.
   *
   * A view that only sees the emulator between writes cannot tell a frame that
   * went on from one that ended and another that began inside the same write, and
   * this is what says so.
   */
  get syncFrames(): number {
    return this.#syncFrames;
  }

  /** How many rows of history there are above the screen. */
  get scrollbackLength(): number {
    return this.#scrollback.length;
  }

  /** The program's title for the terminal, or `''` while it has set none. */
  get title(): string {
    return this.#title;
  }

  /**
   * A number that changes whenever the screen does, for something that wants to
   * know whether to repaint without listening.
   */
  get version(): number {
    return this.#version;
  }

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
  line(index: number): Line | undefined {
    return index >= 0 ? this.#lines[index] : this.#scrollback[this.#scrollback.length + index];
  }

  /**
   * The target of a link a cell carries.
   *
   * @param index - A row's `link` entry.
   * @returns The URL, or `''` for no link.
   */
  link(index: number): string {
    return this.#links[index] ?? '';
  }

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
  on<E extends keyof EmulatorEvents>(
    event: E,
    listener: (...args: EmulatorEvents[E]) => void
  ): () => void {
    const set = this.#listeners[event] as Set<(...args: EmulatorEvents[E]) => void>;
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  /**
   * Resets everything but what has scrolled off: what RIS does.
   */
  reset(): void {
    const outer = this.#hold();
    this.#hardReset();
    this.#changed();
    this.#release(outer);
  }

  #hardReset(): void {
    this.#parser.reset();
    this.#decoder = undefined;
    this.#alt = false;
    this.#altSavedCursor = false;
    this.#lines = this.#mainLines;
    this.#softReset();
    this.#pen = { attrs: 0, bg: DEFAULT_COLOR, fg: DEFAULT_COLOR, link: 0 };
    this.#tabs = defaultTabs(this.#cols);
    const titled = this.#title !== '';
    this.#title = '';
    // after a full reset REP has nothing to repeat; see the entry in AGENTS.md
    this.#lastPrinted = '';
    for (const line of this.#mainLines) {
      line.clear(0, this.#cols, DEFAULT_COLOR);
    }
    this.#altLines = [];
    this.#x = 0;
    this.#y = 0;
    this.#saved = undefined;
    this.#savedAlt = undefined;
    // with no history nothing holds a link now, so the table can go without a scan
    if (this.#scrollback.length === 0) {
      this.#linkIndex.clear();
      this.#links.length = 1;
      this.#freeLinks.length = 0;
      this.#linkChars = 0;
      this.#sweepAt = MIN_SWEEP;
      this.#sweepHoldOff = 0;
    }
    // last, so a listener reads an emulator that has been reset
    if (titled) {
      this.#emit('title', '');
    }
  }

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
  resize(cols: number, rows: number): void {
    assertSize(cols, 'columns');
    assertSize(rows, 'rows');
    if (cols === this.#cols && rows === this.#rows) {
      return;
    }

    const outer = this.#hold();
    const bg = DEFAULT_COLOR;
    if (cols !== this.#cols) {
      this.#mainLines = this.#mainLines.map((line) => line.resized(cols, bg));
      this.#altLines = this.#altLines.map((line) => line.resized(cols, bg));
      this.#tabs = defaultTabs(cols, this.#tabs, this.#cols);
    }

    this.#cols = cols;
    if (this.#alt) {
      // the main screen is behind the alternate one, and the cursor that says
      // which of its rows matter is the one 1049 saved: entered by 47 or 1047, which
      // save nothing and share the cursor, there is none to keep in view, and it is
      // cut at the bottom -- whatever an earlier DECSC left in `#saved`
      const saved = this.#altSavedCursor ? this.#saved : undefined;
      const shift = this.#resizeRows(this.#mainLines, rows, saved?.y, true);
      if (saved !== undefined) {
        saved.y += shift;
      }
      this.#y += this.#resizeRows(this.#altLines, rows, this.#y, false);
    } else {
      this.#y += this.#resizeRows(this.#mainLines, rows, this.#y, true);
    }
    this.#lines = this.#alt ? this.#altLines : this.#mainLines;
    this.#rows = rows;
    this.#scrollTop = 0;
    this.#scrollBottom = rows - 1;
    this.#x = Math.min(this.#x, cols - 1);
    this.#y = Math.min(this.#y, rows - 1);
    this.#wrapPending = false;
    for (const saved of [this.#saved, this.#savedAlt]) {
      if (saved !== undefined) {
        saved.x = Math.min(saved.x, cols - 1);
        saved.y = Math.min(saved.y, rows - 1);
      }
    }
    this.#changed();
    this.#release(outer);
  }

  /**
   * The screen as lines of text, trailing blanks cut.
   *
   * @returns One string per row of the screen.
   */
  text(): string[] {
    return this.#lines.map((line) => line.text());
  }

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
  write(data: string | Uint8Array): void {
    let text: string;
    if (typeof data === 'string') {
      text = data;
    } else {
      this.#decoder ??= new TextDecoder('utf-8');
      text = this.#decoder.decode(data, { stream: true });
    }
    if (text === '') {
      return;
    }
    const outer = this.#hold();
    this.#parser.write(text);
    this.#changed();
    this.#release(outer);
  }

  /** Drops the history, which is what `ESC [ 3 J` and a "clear scrollback" ask for. */
  clearScrollback(): void {
    if (this.#scrollback.length > 0) {
      const outer = this.#hold();
      this.#scrollback = [];
      this.#changed();
      this.#release(outer);
    }
  }

  // --- events ---------------------------------------------------------------

  #emit<E extends keyof EmulatorEvents>(event: E, ...args: EmulatorEvents[E]): void {
    // a copy, so a listener that stops listening while it is called does not
    // skip the one after it
    for (const listener of Array.from(this.#listeners[event])) {
      // held, not thrown from here: the parser is part way through a write and the
      // emulator part way through a sequence, and neither can be picked up again
      try {
        (listener as (...a: EmulatorEvents[E]) => void)(...args);
      } catch (error) {
        this.#failed ??= { error };
      }
    }
  }

  /**
   * Starts a call that emits. A listener may call back in, so what the call around
   * this one is holding is set aside for `#release()` to put back.
   */
  #hold(): { error: unknown } | undefined {
    const outer = this.#failed;
    this.#failed = undefined;
    return outer;
  }

  /** Ends it: throws the first thing a listener threw during the call. */
  #release(outer: { error: unknown } | undefined): void {
    const failed = this.#failed;
    this.#failed = outer;
    if (failed !== undefined) {
      throw failed.error;
    }
  }

  #changed(): void {
    this.#version++;
    this.#emit('change');
  }

  #reply(data: string): void {
    this.#emit('reply', data);
  }

  // --- printing -------------------------------------------------------------

  #print(text: string): void {
    for (let i = 0; i < text.length;) {
      let cp = text.codePointAt(i) as number;
      i += cp > 0xffff ? 2 : 1;

      if (this.#charsets[this.#gl] === '0' && cp >= 0x5f && cp <= 0x7e) {
        cp = LINE_DRAWING.codePointAt(cp - 0x5f) as number;
      }
      // a C1 character in a string of text is dropped, as in the parser
      if (cp >= 0x7f && cp <= 0x9f) {
        continue;
      }
      const char = String.fromCodePoint(cp);
      // a bidi control would reorder what is drawn around it, and nothing in a
      // cell grid has a direction to reorder
      if (cp >= 0x61c && BIDI_CONTROL.test(char)) {
        continue;
      }

      const width = charWidth(cp);
      if (width === 0 || ((this.#joiner || isRegional(cp)) && this.#joinsPrevious(cp))) {
        this.#combine(char);
      } else {
        this.#put(char, width);
      }
    }
  }

  /**
   * Whether a character belongs in the cluster the last one started, though it
   * has a width of its own: the emoji after a joiner, and the second half of a
   * flag.
   */
  #joinsPrevious(cp: number): boolean {
    const at = this.#lastCell();
    if (at === undefined) {
      return false;
    }
    const previous = this.#lines[at.y].chars[at.x];
    if (previous.endsWith(ZWJ)) {
      // joined only to a pictograph: Indic scripts use the joiner between consonants
      return PICTOGRAPH.test(String.fromCodePoint(cp));
    }
    return (
      isRegional(cp) && [...previous].length === 1 && isRegional(previous.codePointAt(0) as number)
    );
  }

  /** Where the last character written is: the cell before the cursor, or under it at the edge. */
  #lastCell(): { x: number; y: number } | undefined {
    let x = this.#wrapPending ? this.#x : this.#x - 1;
    if (x < 0) {
      return undefined;
    }
    if (this.#lines[this.#y].chars[x] === WIDE_TAIL) {
      x--;
    }
    return x < 0 ? undefined : { x, y: this.#y };
  }

  /** Adds a character that has no column of its own to the one before it. */
  #combine(char: string): void {
    const at = this.#lastCell();
    if (at === undefined) {
      return;
    }
    this.#joiner = char === ZWJ;
    const line = this.#lines[at.y];
    // a cell holds a grapheme, and a program that sends thousands of marks to one
    // is not drawing one: the rest are dropped, as xterm caps them
    if (line.chars[at.x].length + char.length > MAX_CLUSTER) {
      // a character with a column of its own still gets one
      const width = charWidth(char.codePointAt(0) as number);
      if (width > 0) {
        this.#put(char, width);
      }
      return;
    }
    const cluster = line.chars[at.x] + char;
    line.chars[at.x] = cluster;

    // a variation selector or a joined emoji can make the cluster wider than the
    // cell it was written into: widen it when the next cell is free to take it
    const wasWide = at.x + 1 < line.width && line.chars[at.x + 1] === WIDE_TAIL;
    if (!wasWide && graphemeWidth(cluster) === 2 && at.x + 1 < this.#cols) {
      const next = at.x + 1;
      this.#breakWide(line, next);
      line.chars[next] = WIDE_TAIL;
      line.fg[next] = line.fg[at.x];
      line.bg[next] = line.bg[at.x];
      line.attrs[next] = line.attrs[at.x];
      line.link[next] = line.link[at.x];
      if (this.#x === next && !this.#wrapPending) {
        // the cursor stood on the cell that is now a tail
        if (next + 1 < this.#cols) {
          this.#x = next + 1;
        } else {
          this.#wrapPending = true;
        }
      }
    }
  }

  /**
   * Blanks a range, and the other half of a wide character the range cuts.
   *
   * A range that starts on a tail takes the head with it, and one that ends just
   * before a tail takes the tail: half a wide character is not something a cell
   * can hold.
   */
  #erase(line: Line, from: number, to: number): void {
    const end = Math.min(to, this.#cols);
    if (from > 0 && line.chars[from] === WIDE_TAIL) {
      line.clear(from - 1, from, this.#pen.bg);
    }
    if (end < line.width && line.chars[end] === WIDE_TAIL) {
      line.clear(end, end + 1, this.#pen.bg);
    }
    line.clear(from, end, this.#pen.bg);
    // an erase that reaches the last column ends the row there: it no longer runs on into the
    // next, which is what xterm's own `ClearRight()` says
    if (end >= this.#cols) {
      line.wrapped = false;
      line.padded = false;
    }
  }

  /** Blanks the other half of a wide character that is about to lose one half. */
  #breakWide(line: Line, x: number): void {
    if (line.chars[x] === WIDE_TAIL && x > 0) {
      line.clear(x - 1, x, line.bg[x]);
    } else if (x + 1 < line.width && line.chars[x + 1] === WIDE_TAIL) {
      line.clear(x + 1, x + 2, line.bg[x]);
    }
  }

  /** Writes one character, which is one column wide or two. */
  #put(char: string, width: number): void {
    if (this.#wrapPending && this.#wrap) {
      this.#lines[this.#y].wrapped = true;
      this.#x = 0;
      this.#index();
    }
    this.#wrapPending = false;
    this.#joiner = false;
    if (width === 2 && this.#cols < 2) {
      return;
    }

    if (width === 2 && this.#x === this.#cols - 1) {
      if (!this.#wrap) {
        return;
      }
      // no room for both halves: the last column stays blank and the character
      // starts the next line, which is what every terminal does
      this.#breakWide(this.#lines[this.#y], this.#x);
      this.#lines[this.#y].clear(this.#x, this.#x + 1, this.#pen.bg);
      this.#lines[this.#y].wrapped = true;
      this.#lines[this.#y].padded = true;
      this.#x = 0;
      this.#index();
    }

    const line = this.#lines[this.#y];
    if (this.#x + width >= this.#cols) {
      // a cell written in the last column is the program's, so it is no padding
      line.padded = false;
    }
    if (this.#insert) {
      line.insert(this.#x, width, this.#pen.bg);
    }
    this.#breakWide(line, this.#x);
    if (width === 2) {
      this.#breakWide(line, this.#x + 1);
    }
    this.#setCell(line, this.#x, char);
    if (width === 2) {
      this.#setCell(line, this.#x + 1, WIDE_TAIL);
    }
    this.#lastPrinted = char;

    this.#x += width;
    if (this.#x >= this.#cols) {
      this.#x = this.#cols - 1;
      this.#wrapPending = true;
    }
  }

  #setCell(line: Line, x: number, char: string): void {
    line.chars[x] = char;
    line.fg[x] = this.#pen.fg;
    line.bg[x] = this.#pen.bg;
    line.attrs[x] = this.#pen.attrs;
    line.link[x] = this.#pen.link;
  }

  // --- scrolling ------------------------------------------------------------

  /** A line feed's vertical motion: down, scrolling the region at its bottom. */
  #index(): void {
    if (this.#y === this.#scrollBottom) {
      this.#scrollUp(1);
    } else if (this.#y < this.#rows - 1) {
      this.#y++;
    }
  }

  #reverseIndex(): void {
    if (this.#y === this.#scrollTop) {
      this.#scrollDown(1);
    } else if (this.#y > 0) {
      this.#y--;
    }
  }

  /**
   * Moves the region's content up, which is how output reaches the bottom.
   *
   * @param count - How many rows.
   * @param history - Whether what leaves the top is kept as scrollback. Lines
   *   deleted from inside a screen are not history; lines that scrolled off are.
   */
  #scrollUp(count: number, history = true): void {
    const top = this.#scrollTop;
    const bottom = this.#scrollBottom;
    const n = Math.min(count, bottom - top + 1);
    if (n <= 0) {
      return;
    }
    const removed = this.#lines.splice(top, n);
    // only the main screen keeps history, and only for a region that starts at
    // the top: a status line pinned under a scrolling pane is not history
    if (history && !this.#alt && top === 0 && this.#scrollbackLimit > 0) {
      for (const line of removed) {
        this.#scrollback.push(line);
      }
      this.#scrolled += removed.length;
      const over = this.#scrollback.length - this.#scrollbackLimit;
      if (over > 0) {
        this.#scrollback.splice(0, over);
      }
    }
    const fresh = blankLines(n, this.#cols, this.#pen.bg);
    this.#lines.splice(bottom - n + 1, 0, ...fresh);
  }

  #scrollDown(count: number): void {
    const top = this.#scrollTop;
    const bottom = this.#scrollBottom;
    const n = Math.min(count, bottom - top + 1);
    if (n <= 0) {
      return;
    }
    this.#lines.splice(bottom - n + 1, n);
    this.#lines.splice(top, 0, ...blankLines(n, this.#cols, this.#pen.bg));
  }

  /**
   * Gives one buffer a new row count.
   *
   * A buffer with the cursor loses rows from the top while the cursor is below
   * the new bottom, so the line being typed stays in view, and gets rows back
   * from the history when it grows. A buffer without one is cut and padded at
   * the bottom.
   *
   * @param lines - The buffer's rows, changed in place.
   * @param rows - The new count.
   * @param cursorY - The row of the cursor this buffer is read against: the live one,
   *   or the one 1049 saved for the main screen while the alternate screen is up.
   *   `undefined` when there is none, and the buffer is cut and padded at the bottom.
   * @param history - Whether this buffer is the one the scrollback belongs to.
   * @returns How many rows that cursor moved: negative for rows lost from the top, positive
   *   for rows taken back from the history.
   */
  #resizeRows(lines: Line[], rows: number, cursorY: number | undefined, history: boolean): number {
    const have = lines.length;
    let shift = 0;
    if (rows < have) {
      const drop =
        cursorY === undefined ? 0 : Math.min(have - rows, Math.max(0, cursorY - (rows - 1)));
      const gone = lines.splice(0, drop);
      if (history && this.#scrollbackLimit > 0) {
        this.#scrollback.push(...gone);
        this.#scrolled += gone.length;
        const over = this.#scrollback.length - this.#scrollbackLimit;
        if (over > 0) {
          this.#scrollback.splice(0, over);
        }
      }
      lines.length = rows;
      shift = -drop;
    } else if (rows > have) {
      let add = rows - have;
      if (cursorY !== undefined && history && this.#scrollback.length > 0) {
        const pulled = this.#scrollback.splice(-Math.min(add, this.#scrollback.length));
        this.#scrolled -= pulled.length;
        lines.unshift(...pulled.map((line) => line.resized(this.#cols, DEFAULT_COLOR)));
        shift = pulled.length;
        add -= pulled.length;
      }
      lines.push(...blankLines(add, this.#cols));
    }
    return shift;
  }

  // --- control characters ---------------------------------------------------

  #control(code: number): void {
    switch (code) {
      case 0x07: {
        this.#emit('bell');
        break;
      }
      case 0x08: {
        // BS
        this.#wrapPending = false;
        if (this.#x > 0) {
          this.#x--;
        }
        break;
      }
      case 0x09: {
        this.#wrapPending = false;
        this.#x = this.#nextTab(this.#x, 1);
        break;
      }
      case 0x0a:
      case 0x0b:
      case 0x0c: {
        this.#wrapPending = false;
        this.#index();
        if (this.modes.lineFeedNewLine) {
          this.#x = 0;
        }
        break;
      }
      case 0x0d: {
        this.#wrapPending = false;
        this.#x = 0;
        break;
      }
      case 0x0e: {
        this.#gl = 1;
        break;
      }
      case 0x0f: {
        this.#gl = 0;
        break;
      }
      default: {
        break;
      }
    }
  }

  /** The column `count` tab stops on, which stops at the last column. */
  #nextTab(x: number, count: number): number {
    let at = x;
    for (let n = 0; n < count; n++) {
      at++;
      while (at < this.#cols - 1 && !this.#tabs[at]) {
        at++;
      }
    }
    return Math.min(at, this.#cols - 1);
  }

  #previousTab(x: number, count: number): number {
    let at = x;
    for (let n = 0; n < count; n++) {
      at--;
      while (at > 0 && !this.#tabs[at]) {
        at--;
      }
    }
    return Math.max(at, 0);
  }

  // --- ESC ------------------------------------------------------------------

  #escape(intermediates: string, final: string): void {
    if (intermediates === '') {
      switch (final) {
        case '7': {
          this.#saveCursor();
          break;
        }
        case '8': {
          this.#restoreCursor();
          break;
        }
        case 'D': {
          this.#wrapPending = false;
          this.#index();
          break;
        }
        case 'E': {
          this.#wrapPending = false;
          this.#x = 0;
          this.#index();
          break;
        }
        case 'H': {
          this.#tabs[this.#x] = true;
          break;
        }
        case 'M': {
          this.#wrapPending = false;
          this.#reverseIndex();
          break;
        }
        case 'c': {
          this.#hardReset();
          break;
        }
        case '=': {
          this.modes.appKeypad = true;
          break;
        }
        case '>': {
          this.modes.appKeypad = false;
          break;
        }
        default: {
          break;
        }
      }
      return;
    }

    if (intermediates === '#' && final === '8') {
      // DECALN, the screen alignment pattern: a screen of `E`
      for (const line of this.#lines) {
        line.clear(0, this.#cols, DEFAULT_COLOR);
        line.chars.fill('E');
      }
      this.#x = 0;
      this.#y = 0;
      this.#wrapPending = false;
      return;
    }

    // `ESC ( B` designates a character set to G0, `)` to G1, `*` to G2 and `+` to G3
    const slot = '()*+'.indexOf(intermediates);
    if (intermediates.length === 1 && slot >= 0) {
      this.#charsets[slot] = final === '0' ? '0' : 'B';
    }
  }

  // --- OSC ------------------------------------------------------------------

  #osc(data: string): void {
    const semicolon = data.indexOf(';');
    const command = semicolon === -1 ? data : data.slice(0, semicolon);
    const rest = semicolon === -1 ? '' : data.slice(semicolon + 1);

    switch (command) {
      case '0':
      case '2': {
        this.#title = rest.replaceAll(UNSAFE_TITLE, '').replaceAll(BIDI, '');
        this.#emit('title', this.#title);
        break;
      }
      case '8': {
        // `OSC 8 ; params ; uri`: the params are `id=...` pairs and say which cells
        // are one link, which a cell grid has no use for
        const uri = rest.slice(rest.indexOf(';') + 1);
        this.#pen.link = rest.includes(';') ? this.#intern(uri) : 0;
        break;
      }
      default: {
        // OSC 52 would let a child write the user's clipboard, and 4 and 10 to 12
        // are colour queries a cell grid has no palette to answer: dropped
        break;
      }
    }
  }

  #intern(uri: string): number {
    // a target with a control character in it is not one a terminal should be
    // handed back, and an empty one is how a link is closed
    if (uri === '' || /[\p{Cc}\p{Cf}]/u.test(uri)) {
      return 0;
    }
    const known = this.#linkIndex.get(uri);
    if (known !== undefined) {
      return known;
    }
    const overBudget = this.#linkChars + uri.length > MAX_LINK_CHARS;
    const tableFull = this.#freeLinks.length === 0 && this.#links.length >= this.#sweepAt;
    if (overBudget || tableFull) {
      if (this.#sweepHoldOff > 0) {
        this.#sweepHoldOff--;
      } else {
        this.#sweepLinks();
      }
    }
    if (
      this.#linkChars + uri.length > MAX_LINK_CHARS ||
      (this.#freeLinks.length === 0 && this.#links.length > MAX_LINKS)
    ) {
      return 0;
    }
    // `uri` is a slice of the whole OSC string, params and all
    const kept = ownCopy(uri);
    const index = this.#freeLinks.pop() ?? this.#links.length;
    this.#links[index] = kept;
    this.#linkIndex.set(kept, index);
    this.#linkChars += kept.length;
    return index;
  }

  /**
   * Frees the table entries that no cell holds, so a program that prints a link per
   * line neither grows the table without bound nor runs out of indices.
   *
   * It marks every index a cell can still be read with -- the main screen, the
   * alternate one, the history, and the pens a program has saved or is writing
   * with -- and empties the rest. A live index is never moved or reused, which is
   * the rule that matters: a cell holding it would read the wrong URL. A freed one
   * is reused by the next new link.
   */
  #sweepLinks(): void {
    const links = this.#links;
    const marked = new Uint8Array(links.length);
    marked[this.#pen.link] = 1;
    marked[this.#saved?.pen.link ?? 0] = 1;
    marked[this.#savedAlt?.pen.link ?? 0] = 1;
    for (const buffer of [this.#mainLines, this.#altLines, this.#scrollback]) {
      for (const line of buffer) {
        const link = line.link;
        for (let x = 0; x < link.length; x++) {
          marked[link[x]] = 1;
        }
      }
    }

    // trailing dead entries shorten the table, so what is left is dense at the front
    let end = links.length;
    while (end > 1 && marked[end - 1] === 0) {
      end--;
    }
    for (let i = end; i < links.length; i++) {
      this.#linkChars -= links[i].length;
      this.#linkIndex.delete(links[i]);
    }
    links.length = end;
    this.#freeLinks.length = 0;
    let live = 0;
    for (let i = end - 1; i >= 1; i--) {
      if (marked[i] === 1) {
        live++;
      } else {
        if (links[i] !== '') {
          this.#linkChars -= links[i].length;
          this.#linkIndex.delete(links[i]);
          links[i] = '';
        }
        this.#freeLinks.push(i);
      }
    }
    // the next sweep waits until the table has doubled, so what a sweep costs is
    // paid for by the links that filled it
    this.#sweepAt = Math.min(MAX_LINKS + 1, Math.max(MIN_SWEEP, (live + 1) * 2));
    // a table or a budget that is nearly all live sweeps to no purpose each time it is full
    const noRoom =
      MAX_LINKS - live < SWEEP_WORTH || MAX_LINK_CHARS - this.#linkChars < SWEEP_WORTH_CHARS;
    this.#sweepHoldOff = noRoom ? SWEEP_HOLD_OFF : 0;
  }

  // --- CSI ------------------------------------------------------------------

  /** A parameter's value, or `fallback` when it was omitted or is zero where zero means default. */
  #n(sequence: CsiSequence, at: number, fallback: number, zeroIsDefault = true): number {
    const value = sequence.params[at]?.[0] ?? -1;
    if (value < 0 || (zeroIsDefault && value === 0)) {
      return fallback;
    }
    return value;
  }

  #csi(sequence: CsiSequence): void {
    const { final, intermediates, marker } = sequence;

    if (marker === '?') {
      if (intermediates === '') {
        if (final === 'h' || final === 'l') {
          for (const param of sequence.params) {
            this.#setPrivateMode(param[0], final === 'h');
          }
        } else if (final === 'n' && sequence.params[0]?.[0] === 6) {
          this.#reply(`\x1b[?${this.#reportY()};${this.#x + 1}R`);
        } else if (final === 'u') {
          // the Kitty keyboard protocol's query: which flags are in effect now
          this.#reply(`\x1b[?${this.modes.keyboard}u`);
        }
      } else if (intermediates === '$' && final === 'p') {
        // DECRQM: is this mode set? A program asks for 2026 to learn whether it may use it
        const mode = Math.max(0, sequence.params[0]?.[0] ?? 0);
        this.#reply(`\x1b[?${mode};${this.#privateModeState(mode)}$y`);
      }
      return;
    }

    if (marker === '>') {
      if (final === 'c' && intermediates === '') {
        // secondary device attributes: a VT100-class terminal with no firmware
        this.#reply('\x1b[>0;0;0c');
      } else if (final === 'u' && intermediates === '') {
        this.#pushKeyboard(this.#n(sequence, 0, 0, false));
      }
      return;
    }

    if (marker === '<') {
      if (final === 'u' && intermediates === '') {
        this.#popKeyboard(this.#n(sequence, 0, 1));
      }
      return;
    }

    if (marker === '=') {
      if (final === 'u' && intermediates === '') {
        this.#setKeyboard(this.#n(sequence, 0, 0, false), this.#n(sequence, 1, 1));
      }
      return;
    }

    if (marker !== '') {
      return;
    }

    if (intermediates === ' ') {
      if (final === 'q') {
        this.#cursorStyle(this.#n(sequence, 0, 0, false));
      }
      return;
    }
    if (intermediates === '!') {
      if (final === 'p') {
        this.#softReset();
      }
      return;
    }
    if (intermediates === '$') {
      if (final === 'p') {
        const mode = Math.max(0, sequence.params[0]?.[0] ?? 0);
        const state =
          mode === 4
            ? this.#insert
              ? 1
              : 2
            : mode === 20
              ? this.modes.lineFeedNewLine
                ? 1
                : 2
              : 0;
        this.#reply(`\x1b[${mode};${state}$y`);
      }
      return;
    }
    if (intermediates !== '') {
      return;
    }

    switch (final) {
      case '@': {
        this.#wrapPending = false;
        this.#lines[this.#y].insert(this.#x, this.#n(sequence, 0, 1), this.#pen.bg);
        break;
      }
      case 'A': {
        this.#moveTo(this.#x, this.#y - this.#n(sequence, 0, 1), 'up');
        break;
      }
      case 'B':
      case 'e': {
        this.#moveTo(this.#x, this.#y + this.#n(sequence, 0, 1), 'down');
        break;
      }
      case 'C':
      case 'a': {
        this.#moveTo(this.#x + this.#n(sequence, 0, 1), this.#y);
        break;
      }
      case 'D': {
        this.#moveTo(this.#x - this.#n(sequence, 0, 1), this.#y);
        break;
      }
      case 'E': {
        this.#moveTo(0, this.#y + this.#n(sequence, 0, 1), 'down');
        break;
      }
      case 'F': {
        this.#moveTo(0, this.#y - this.#n(sequence, 0, 1), 'up');
        break;
      }
      case 'G':
      case '`': {
        this.#moveTo(this.#n(sequence, 0, 1) - 1, this.#y);
        break;
      }
      case 'H':
      case 'f': {
        // the row comes first in the sequence and the column second
        this.#position(this.#n(sequence, 1, 1) - 1, this.#n(sequence, 0, 1) - 1);
        break;
      }
      case 'I': {
        this.#wrapPending = false;
        this.#x = this.#nextTab(this.#x, this.#n(sequence, 0, 1));
        break;
      }
      case 'J': {
        this.#eraseDisplay(this.#n(sequence, 0, 0, false));
        break;
      }
      case 'K': {
        this.#eraseLine(this.#n(sequence, 0, 0, false));
        break;
      }
      case 'L': {
        this.#insertLines(this.#n(sequence, 0, 1));
        break;
      }
      case 'M': {
        this.#deleteLines(this.#n(sequence, 0, 1));
        break;
      }
      case 'P': {
        this.#wrapPending = false;
        this.#lines[this.#y].delete(this.#x, this.#n(sequence, 0, 1), this.#pen.bg);
        break;
      }
      case 'S': {
        this.#scrollUp(this.#n(sequence, 0, 1));
        break;
      }
      case 'T': {
        // `CSI Pt ; Pl ; Pb ; Pr ; Pc T` is a mouse tracking initiation, which
        // is not a scroll
        if (sequence.params.length <= 1) {
          this.#scrollDown(this.#n(sequence, 0, 1));
        }
        break;
      }
      case 'X': {
        this.#erase(this.#lines[this.#y], this.#x, this.#x + this.#n(sequence, 0, 1));
        break;
      }
      case 'Z': {
        this.#wrapPending = false;
        this.#x = this.#previousTab(this.#x, this.#n(sequence, 0, 1));
        break;
      }
      case 'b': {
        if (this.#lastPrinted !== '') {
          const count = Math.min(this.#n(sequence, 0, 1), this.#cols * this.#rows);
          this.#print(this.#lastPrinted.repeat(count));
        }
        break;
      }
      case 'c': {
        // primary device attributes: a VT100 with the advanced video option
        this.#reply('\x1b[?1;2c');
        break;
      }
      case 'd': {
        this.#position(this.#x, this.#n(sequence, 0, 1) - 1, true);
        break;
      }
      case 'g': {
        const mode = this.#n(sequence, 0, 0, false);
        if (mode === 0) {
          this.#tabs[this.#x] = false;
        } else if (mode === 3) {
          this.#tabs.fill(false);
        }
        break;
      }
      case 'h':
      case 'l': {
        for (const param of sequence.params) {
          const mode = param[0];
          if (mode === 4) {
            this.#insert = final === 'h';
          } else if (mode === 20) {
            this.modes.lineFeedNewLine = final === 'h';
          }
        }
        break;
      }
      case 'm': {
        this.#sgr(sequence.params);
        break;
      }
      case 'n': {
        const what = this.#n(sequence, 0, 0, false);
        if (what === 5) {
          this.#reply('\x1b[0n');
        } else if (what === 6) {
          this.#reply(`\x1b[${this.#reportY()};${this.#x + 1}R`);
        }
        break;
      }
      case 'r': {
        this.#setRegion(this.#n(sequence, 0, 1) - 1, this.#n(sequence, 1, this.#rows) - 1);
        break;
      }
      case 's': {
        if (sequence.params.length === 0) {
          this.#saveCursor();
        }
        break;
      }
      case 't': {
        if (this.#n(sequence, 0, 0, false) === 18) {
          this.#reply(`\x1b[8;${this.#rows};${this.#cols}t`);
        }
        break;
      }
      case 'u': {
        this.#restoreCursor();
        break;
      }
      default: {
        break;
      }
    }
  }

  /** The flags of whichever screen is showing, which `modes.keyboard` follows. */
  #syncKeyboard(): void {
    this.modes.keyboard = (this.#alt ? this.#keyboardAlt : this.#keyboardMain).current;
  }

  /** `CSI > flags u`: remember the flags in effect and take these. */
  #pushKeyboard(flags: number): void {
    const keyboard = this.#alt ? this.#keyboardAlt : this.#keyboardMain;
    if (keyboard.stack.length >= MAX_KEYBOARD_STACK) {
      // the oldest goes, as the protocol says: a program that pushes without popping
      // cannot grow it
      keyboard.stack.shift();
    }
    keyboard.stack.push(keyboard.current);
    keyboard.current = flags & KITTY_SUPPORTED;
    this.#syncKeyboard();
  }

  /** `CSI < n u`: go back `n` pushes, and to none when there are not that many. */
  #popKeyboard(count: number): void {
    const keyboard = this.#alt ? this.#keyboardAlt : this.#keyboardMain;
    for (let i = 0, n = Math.min(count, keyboard.stack.length + 1); i < n; i++) {
      keyboard.current = keyboard.stack.pop() ?? 0;
    }
    this.#syncKeyboard();
  }

  /** `CSI = flags ; mode u`: set, add or remove flags in the entry on top, without a push. */
  #setKeyboard(flags: number, mode: number): void {
    const keyboard = this.#alt ? this.#keyboardAlt : this.#keyboardMain;
    const wanted = flags & KITTY_SUPPORTED;
    if (mode === 1) {
      keyboard.current = wanted;
    } else if (mode === 2) {
      keyboard.current |= wanted;
    } else if (mode === 3) {
      keyboard.current &= ~wanted;
    } else {
      return;
    }
    this.#syncKeyboard();
  }

  /** The row a cursor position report gives, which origin mode counts from the region. */
  #reportY(): number {
    return (this.#origin ? this.#y - this.#scrollTop : this.#y) + 1;
  }

  /**
   * Moves the cursor to a cell, clamped to the screen.
   *
   * A vertical move stops at the scroll region's edge when it starts inside it
   * and at the screen's when it starts outside, which is what lets a status line
   * under a region be reached by the one command and kept out of the other's way.
   */
  #moveTo(x: number, y: number, vertical?: 'down' | 'up'): void {
    this.#wrapPending = false;
    this.#x = Math.min(Math.max(x, 0), this.#cols - 1);
    let top = 0;
    let bottom = this.#rows - 1;
    if (vertical === 'up' && this.#y >= this.#scrollTop) {
      top = this.#scrollTop;
    } else if (vertical === 'down' && this.#y <= this.#scrollBottom) {
      bottom = this.#scrollBottom;
    }
    this.#y = Math.min(Math.max(y, top), bottom);
  }

  /** CUP and VPA: an absolute position, counted from the region in origin mode. */
  #position(x: number, y: number, keepColumn = false): void {
    this.#wrapPending = false;
    if (!keepColumn) {
      this.#x = Math.min(Math.max(x, 0), this.#cols - 1);
    }
    if (this.#origin) {
      this.#y = Math.min(Math.max(y + this.#scrollTop, this.#scrollTop), this.#scrollBottom);
    } else {
      this.#y = Math.min(Math.max(y, 0), this.#rows - 1);
    }
  }

  #setRegion(top: number, bottom: number): void {
    // a bottom past the screen is the screen's, as xterm takes it: a program that
    // has not yet heard about a shrink sends exactly that. A region of one row or
    // fewer is refused, since scrolling nothing over nothing is a miscount
    const last = Math.min(bottom, this.#rows - 1);
    if (top < 0 || top >= last) {
      return;
    }
    this.#scrollTop = top;
    this.#scrollBottom = last;
    this.#position(0, 0);
  }

  #eraseDisplay(mode: number): void {
    const bg = this.#pen.bg;
    this.#wrapPending = false;
    switch (mode) {
      case 0: {
        this.#eraseLine(0);
        for (let y = this.#y + 1; y < this.#rows; y++) {
          this.#lines[y].clear(0, this.#cols, bg);
        }
        break;
      }
      case 1: {
        for (let y = 0; y < this.#y; y++) {
          this.#lines[y].clear(0, this.#cols, bg);
        }
        this.#eraseLine(1);
        break;
      }
      case 2: {
        for (const line of this.#lines) {
          line.clear(0, this.#cols, bg);
        }
        break;
      }
      case 3: {
        this.#scrollback = [];
        break;
      }
      default: {
        break;
      }
    }
  }

  #eraseLine(mode: number): void {
    const line = this.#lines[this.#y];
    if (mode === 0) {
      this.#erase(line, this.#x, this.#cols);
    } else if (mode === 1) {
      this.#erase(line, 0, this.#x + 1);
    } else if (mode === 2) {
      line.clear(0, this.#cols, this.#pen.bg);
    }
  }

  #insertLines(count: number): void {
    if (this.#y < this.#scrollTop || this.#y > this.#scrollBottom) {
      return;
    }
    const top = this.#scrollTop;
    this.#scrollTop = this.#y;
    this.#scrollDown(count);
    this.#scrollTop = top;
    this.#x = 0;
    this.#wrapPending = false;
  }

  #deleteLines(count: number): void {
    if (this.#y < this.#scrollTop || this.#y > this.#scrollBottom) {
      return;
    }
    const top = this.#scrollTop;
    this.#scrollTop = this.#y;
    // a deleted line is gone, not history
    this.#scrollUp(count, false);
    this.#scrollTop = top;
    this.#x = 0;
    this.#wrapPending = false;
  }

  // --- modes ----------------------------------------------------------------

  #setPrivateMode(mode: number | undefined, on: boolean): void {
    switch (mode) {
      case 1: {
        this.modes.appCursor = on;
        break;
      }
      case 5: {
        this.modes.reverseVideo = on;
        break;
      }
      case 6: {
        this.#origin = on;
        this.#position(0, 0);
        break;
      }
      case 7: {
        this.#wrap = on;
        break;
      }
      case 9: {
        this.modes.mouse = on ? 'x10' : 'none';
        break;
      }
      case 12: {
        this.#blink = on;
        break;
      }
      case 25: {
        this.#visible = on;
        break;
      }
      case 47:
      case 1047: {
        this.#useAlt(on);
        break;
      }
      case 1048: {
        if (on) {
          this.#saveCursor();
        } else {
          this.#restoreCursor();
        }
        break;
      }
      case 1049: {
        if (on === this.#alt) {
          break;
        }
        if (on) {
          this.#saveCursor();
          this.#useAlt(true);
          this.#altSavedCursor = true;
        } else {
          this.#useAlt(false);
          this.#restoreCursor();
        }
        break;
      }
      case 1000: {
        this.modes.mouse = on ? 'normal' : 'none';
        break;
      }
      case 1002: {
        this.modes.mouse = on ? 'button' : 'none';
        break;
      }
      case 1003: {
        this.modes.mouse = on ? 'any' : 'none';
        break;
      }
      case 1004: {
        this.modes.focusEvents = on;
        break;
      }
      case 1007: {
        this.modes.alternateScroll = on;
        break;
      }
      case 1005: {
        this.modes.mouseEncoding = on ? 'utf8' : 'x10';
        break;
      }
      case 1006: {
        this.modes.mouseEncoding = on ? 'sgr' : 'x10';
        break;
      }
      case 2004: {
        this.modes.bracketedPaste = on;
        break;
      }
      case 2026: {
        if (on && !this.modes.syncOutput) {
          this.#syncFrames++;
        }
        this.modes.syncOutput = on;
        break;
      }
      default: {
        // the rest are accepted and ignored
        break;
      }
    }
  }

  /**
   * What DECRQM says about a private mode: `1` set, `2` reset, `0` not recognized.
   *
   * Only the modes this emulator acts on are recognized. A mode that is accepted and
   * ignored answers `0`, which is the truth a program can act on: it must not
   * assume what it asked for happened.
   */
  #privateModeState(mode: number): 0 | 1 | 2 {
    const { modes } = this;
    let on: boolean;
    switch (mode) {
      case 1: {
        on = modes.appCursor;
        break;
      }
      case 5: {
        on = modes.reverseVideo;
        break;
      }
      case 6: {
        on = this.#origin;
        break;
      }
      case 7: {
        on = this.#wrap;
        break;
      }
      case 9: {
        on = modes.mouse === 'x10';
        break;
      }
      case 12: {
        on = this.#blink;
        break;
      }
      case 25: {
        on = this.#visible;
        break;
      }
      case 47:
      case 1047:
      case 1049: {
        on = this.#alt;
        break;
      }
      case 1000: {
        on = modes.mouse === 'normal';
        break;
      }
      case 1002: {
        on = modes.mouse === 'button';
        break;
      }
      case 1003: {
        on = modes.mouse === 'any';
        break;
      }
      case 1004: {
        on = modes.focusEvents;
        break;
      }
      case 1007: {
        on = modes.alternateScroll;
        break;
      }
      case 1005: {
        on = modes.mouseEncoding === 'utf8';
        break;
      }
      case 1006: {
        on = modes.mouseEncoding === 'sgr';
        break;
      }
      case 2004: {
        on = modes.bracketedPaste;
        break;
      }
      case 2026: {
        on = modes.syncOutput;
        break;
      }
      default: {
        return 0;
      }
    }
    return on ? 1 : 2;
  }

  #useAlt(on: boolean): void {
    if (on === this.#alt) {
      return;
    }
    this.#alt = on;
    this.#altSavedCursor = false;
    this.#wrapPending = false;
    // the alternate screen starts with no flags and leaves with none, so a program
    // that was killed in it cannot leave the shell behind it with keys it cannot read
    this.#keyboardAlt = { current: 0, stack: [] };
    this.#syncKeyboard();
    if (on) {
      this.#altLines = blankLines(this.#rows, this.#cols);
      this.#lines = this.#altLines;
      this.#scrollTop = 0;
      this.#scrollBottom = this.#rows - 1;
    } else {
      this.#lines = this.#mainLines;
      this.#altLines = [];
      this.#scrollTop = 0;
      this.#scrollBottom = this.#rows - 1;
    }
  }

  #cursorStyle(style: number): void {
    // 0 and 1 are a blinking block, 2 a steady one, 3 and 4 an underline, 5 and 6 a bar
    if (style > 6) {
      return;
    }
    this.#shape = style >= 5 ? 'bar' : style >= 3 ? 'underline' : 'block';
    this.#blink = style === 0 || style % 2 === 1;
  }

  #saveCursor(): void {
    const saved: Saved = {
      charsets: [...this.#charsets],
      gl: this.#gl,
      origin: this.#origin,
      pen: { ...this.#pen },
      wrapPending: this.#wrapPending,
      x: this.#x,
      y: this.#y,
    };
    if (this.#alt) {
      this.#savedAlt = saved;
    } else {
      this.#saved = saved;
    }
  }

  #restoreCursor(): void {
    const saved = this.#alt ? this.#savedAlt : this.#saved;
    if (saved === undefined) {
      // nothing saved is home, with the pen as it was reset to
      this.#pen = { attrs: 0, bg: DEFAULT_COLOR, fg: DEFAULT_COLOR, link: 0 };
      this.#x = 0;
      this.#y = 0;
      this.#wrapPending = false;
      this.#origin = false;
      return;
    }
    this.#x = Math.min(saved.x, this.#cols - 1);
    this.#y = Math.min(saved.y, this.#rows - 1);
    this.#pen = { ...saved.pen };
    this.#charsets = [...saved.charsets];
    this.#gl = saved.gl;
    this.#origin = saved.origin;
    this.#wrapPending = saved.wrapPending;
  }

  /** DECSTR: modes and the pen go back to what they start as, and the screen is left alone. */
  #softReset(): void {
    this.modes.alternateScroll = true;
    this.modes.appCursor = false;
    this.modes.appKeypad = false;
    this.modes.bracketedPaste = false;
    this.modes.focusEvents = false;
    this.#keyboardMain = { current: 0, stack: [] };
    this.#keyboardAlt = { current: 0, stack: [] };
    this.modes.keyboard = 0;
    this.modes.lineFeedNewLine = false;
    this.modes.mouse = 'none';
    this.modes.mouseEncoding = 'x10';
    this.modes.reverseVideo = false;
    this.modes.syncOutput = false;
    this.#insert = false;
    this.#origin = false;
    this.#wrap = true;
    this.#visible = true;
    this.#blink = true;
    this.#shape = 'block';
    this.#charsets = ['B', 'B', 'B', 'B'];
    this.#gl = 0;
    this.#pen = { attrs: 0, bg: DEFAULT_COLOR, fg: DEFAULT_COLOR, link: 0 };
    this.#scrollTop = 0;
    this.#scrollBottom = this.#rows - 1;
    this.#wrapPending = false;
    this.#saved = undefined;
    this.#savedAlt = undefined;
  }

  // --- SGR ------------------------------------------------------------------

  #sgr(params: readonly (readonly number[])[]): void {
    const pen = this.#pen;
    if (params.length === 0) {
      pen.attrs = 0;
      pen.fg = DEFAULT_COLOR;
      pen.bg = DEFAULT_COLOR;
      return;
    }

    for (let i = 0; i < params.length; i++) {
      const group = params[i];
      const code = group[0] < 0 ? 0 : group[0];

      switch (code) {
        case 0: {
          pen.attrs = 0;
          pen.fg = DEFAULT_COLOR;
          pen.bg = DEFAULT_COLOR;
          break;
        }
        case 1: {
          pen.attrs |= ATTR.bold;
          break;
        }
        case 2: {
          pen.attrs |= ATTR.dim;
          break;
        }
        case 3: {
          pen.attrs |= ATTR.italic;
          break;
        }
        case 4: {
          // `4:0` is the colon form's way of turning it off, and the other
          // sub-parameters are styles of underline a cell cannot tell apart
          if (group.length > 1 && group[1] === 0) {
            pen.attrs &= ~ATTR.underline;
          } else {
            pen.attrs |= ATTR.underline;
          }
          break;
        }
        case 7: {
          pen.attrs |= ATTR.inverse;
          break;
        }
        case 8: {
          pen.attrs |= ATTR.hidden;
          break;
        }
        case 9: {
          pen.attrs |= ATTR.strikethrough;
          break;
        }
        case 21: {
          pen.attrs |= ATTR.underline;
          break;
        }
        case 22: {
          pen.attrs &= ~(ATTR.bold | ATTR.dim);
          break;
        }
        case 23: {
          pen.attrs &= ~ATTR.italic;
          break;
        }
        case 24: {
          pen.attrs &= ~ATTR.underline;
          break;
        }
        case 27: {
          pen.attrs &= ~ATTR.inverse;
          break;
        }
        case 28: {
          pen.attrs &= ~ATTR.hidden;
          break;
        }
        case 29: {
          pen.attrs &= ~ATTR.strikethrough;
          break;
        }
        case 39: {
          pen.fg = DEFAULT_COLOR;
          break;
        }
        case 49: {
          pen.bg = DEFAULT_COLOR;
          break;
        }
        case 53: {
          pen.attrs |= ATTR.overline;
          break;
        }
        case 55: {
          pen.attrs &= ~ATTR.overline;
          break;
        }
        case 38:
        case 48:
        case 58: {
          const read = this.#extendedColor(params, i);
          i = read.next;
          if (read.color !== undefined) {
            if (code === 38) {
              pen.fg = read.color;
            } else if (code === 48) {
              pen.bg = read.color;
            }
            // 58 is the underline's colour, which a cell has no slot for
          }
          break;
        }
        default: {
          if (code >= 30 && code <= 37) {
            pen.fg = indexed(code - 30);
          } else if (code >= 40 && code <= 47) {
            pen.bg = indexed(code - 40);
          } else if (code >= 90 && code <= 97) {
            pen.fg = indexed(code - 90 + 8);
          } else if (code >= 100 && code <= 107) {
            pen.bg = indexed(code - 100 + 8);
          }
          // 5 and 6 (blink), 25, and the rest have nothing to set
          break;
        }
      }
    }
  }

  /**
   * Reads the colour after a `38`, `48` or `58`, in either of its spellings.
   *
   * The colon form carries the whole colour inside one parameter --
   * `38:2::255:0:0` -- so there is nothing after it to skip. The semicolon form
   * spreads it over the parameters that follow, and that is the half that has to
   * say how many it took, or the channels are read as attributes: `38;2;255;0;0`
   * contains a `0`, which is a reset. It is five parameters, or six when the
   * colour-space slot of ITU T.416 is written empty (`38;2;;255;0;0`) -- and only
   * an empty one, since a non-empty one is exactly as likely to be a red.
   *
   * @returns The colour, if it was a valid one, and the index of the last
   *   parameter it used.
   */
  #extendedColor(
    params: readonly (readonly number[])[],
    at: number
  ): { color: number | undefined; next: number } {
    const group = params[at];
    if (group.length > 1) {
      const mode = group[1];
      if (mode === 5 && group.length >= 3) {
        const n = group[2];
        return { color: n >= 0 && n <= 255 ? indexed(n) : undefined, next: at };
      }
      if (mode === 2 && group.length >= 5) {
        // `2:r:g:b` or `2:cs:r:g:b`
        const [r, g, b] = group.length >= 6 ? group.slice(3, 6) : group.slice(2, 5);
        return {
          color: channel(r) < 0 || channel(g) < 0 || channel(b) < 0 ? undefined : packed(r, g, b),
          next: at,
        };
      }
      return { color: undefined, next: at };
    }

    const mode = params[at + 1]?.[0];
    if (mode === 5) {
      const n = params[at + 2]?.[0] ?? -1;
      return { color: n >= 0 && n <= 255 ? indexed(n) : undefined, next: at + 2 };
    }
    if (mode === 2) {
      let from = at + 2;
      let used = at + 4;
      // the empty colour-space slot: six parameters, but only when six are there
      if ((params[from]?.[0] ?? 0) === -1 && params.length >= at + 6) {
        from++;
        used++;
      }
      const r = params[from]?.[0] ?? -1;
      const g = params[from + 1]?.[0] ?? -1;
      const b = params[from + 2]?.[0] ?? -1;
      const valid = channel(r) >= 0 && channel(g) >= 0 && channel(b) >= 0;
      return {
        color: valid ? packed(r, g, b) : undefined,
        next: Math.min(used, params.length - 1),
      };
    }
    return { color: undefined, next: at };
  }
}

/** Creates an emulator. */
export function createEmulator(options: EmulatorOptions = {}): Emulator {
  return new Emulator(options);
}

function assertSize(value: number, what: string): void {
  if (!Number.isInteger(value) || value < 1 || value > MAX_SIZE) {
    throw new RangeError(
      `Expected ${what} to be a whole number from 1 to ${MAX_SIZE}, not ${value}`
    );
  }
}

function blankLines(count: number, cols: number, bg: number = DEFAULT_COLOR): Line[] {
  return Array.from({ length: count }, () => new Line(cols, bg));
}

/** A tab stop every eight columns, keeping the ones already set when the screen only widens. */
function defaultTabs(cols: number, old?: boolean[], oldCols = 0): boolean[] {
  const tabs = Array.from({ length: cols }, (_, x) => x % 8 === 0 && x > 0);
  if (old !== undefined) {
    for (let x = 0; x < Math.min(cols, oldCols); x++) {
      tabs[x] = old[x] === true;
    }
  }
  return tabs;
}
