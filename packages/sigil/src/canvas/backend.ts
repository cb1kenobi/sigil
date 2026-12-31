/**
 * The other half of the canvas: where the rect actually sits.
 *
 * A canvas is a rect of cells and nothing else -- every coordinate it reports is
 * relative to its own top-left, and it deliberately does not know where that is.
 * A backend is the thing that knows. There are two, behind one interface, so
 * that nothing above this line knows which it is drawing through:
 *
 * - **inline**, where the canvas is the last few rows and everything above it
 *   scrolls the way it always did. This is what almost every component wants: a
 *   prompt is one row, a spinner is one row, a progress bar with a label is two,
 *   and taking the whole screen to show one would cost the log its scrollback.
 * - **full screen**, where the canvas is the alternate screen buffer. For a log
 *   viewer, a dashboard, a picker that wants more room than a list of lines.
 *
 * Which one an app gets is the *app's* decision and never a component's. A
 * component that unilaterally took the screen in the middle of a build log is
 * the failure this split exists to make impossible, and it is why a backend is
 * something you construct rather than something a spinner can ask for.
 *
 * They do not nest. The live claim is already exclusive -- one thing repaints at
 * a time, and claiming evicts whoever held it -- so an inline canvas inside a
 * full-screen one is a second holder of a claim that has one.
 */

import {
  CURSOR_HOME,
  CURSOR_TOP_LEFT,
  cursorDown,
  cursorRight,
  cursorUp,
  ERASE_DOWN,
  HIDE_CURSOR,
  type LiveClaim,
  type LiveSuspend,
  SHOW_CURSOR,
  type Terminal,
  terminal as defaultTerminal,
} from '../terminal/index.js';
import {
  BEGIN_SYNC,
  crlf,
  crlfFor,
  cursorStyle,
  cursorTo,
  syncFrame,
} from '../terminal/sequences.js';
import type { CursorPlacement, Painter } from './buffer.js';
import { type Canvas, createCanvas } from './index.js';

/**
 * Writes to the stream a backend's caller asked for.
 *
 * @param terminal - The terminal.
 * @param chunk - What to write.
 * @param to - Stdout unless this says stderr.
 */
function emit(terminal: Terminal, chunk: string, to?: 'stderr'): void {
  if (to === 'stderr') {
    terminal.writeErr(chunk);
  } else {
    terminal.write(chunk);
  }
}

/** What a backend is asked to draw: the same callback `Canvas.paint()` takes. */
export type Draw = (painter: Painter, canvas: Canvas) => void;

/**
 * Asks the terminal where the cursor is.
 *
 * Taken as an argument rather than done here, because one thing owns stdin: a
 * reply arrives interleaved with what the user is typing, so the asking is the
 * input router's and only the arithmetic is the backend's.
 *
 * @returns The one-based cursor position, or `undefined` from a terminal that did
 *   not answer.
 */
export type CursorProbe = () => Promise<{ column: number; row: number } | undefined>;

/** A canvas bound to a terminal, which owns how a frame reaches the screen. */
export interface CanvasBackend {
  /** Whether this backend still holds the screen. */
  readonly active: boolean;
  /** The canvas being drawn. Paint it directly and call `present()`, or use `render()`. */
  readonly canvas: Canvas;
  /**
   * Leaves the last frame on screen and gives the screen back.
   *
   * Inline, that means the frame stays in the log with the cursor below it.
   * Full screen, there is nowhere for a frame to stay -- the alternate buffer
   * goes away with everything on it -- so this is `stop()` with the queued
   * writes flushed.
   */
  done(): void;
  readonly height: number;
  /**
   * Whether frames can be repainted at all.
   *
   * `false` for a pipe, a file, a CI log: there is no cursor to move and
   * nothing to repaint, so each frame that differs is written once as plain
   * text rather than animated in place.
   */
  readonly isLive: boolean;
  /**
   * Learns where the canvas sits on the screen, so a mouse report can be read.
   *
   * A mouse report is in **screen** coordinates and a canvas is a rect that does
   * not know where it sits, so somebody has to close the gap, and the two
   * backends answer differently. Full screen is free -- the canvas is the
   * alternate buffer, which starts at the origin. Inline knows how many rows it
   * reserved and not which screen rows those are, because the log above it moves,
   * so it asks: the probe's answer minus where the backend knows it left the
   * cursor is the origin.
   *
   * Called again whenever `origin` has gone back to `undefined`, which is the
   * same invalidation list the anchor already has -- a resize, a write above the
   * region, an eviction.
   *
   * @param probe - Asks the terminal for the cursor position.
   * @returns Whether the origin is now known. `false` from a terminal that did
   *   not answer, and from a canvas whose rows are not on screen yet.
   */
  locate(probe: CursorProbe): Promise<boolean>;
  /**
   * Where the canvas's top-left sits on screen, zero-based, if that is known.
   *
   * `undefined` until `locate()` has succeeded, and again after anything that
   * threw the anchor away.
   */
  readonly origin: { x: number; y: number } | undefined;
  /**
   * Reconciles the screen with what is painted.
   *
   * @param opts - `full` repaints every cell rather than diffing.
   */
  present(opts?: { full?: boolean }): void;
  /**
   * Paints a frame and puts it on screen.
   *
   * @param draw - Called with a painter over the canvas.
   */
  render(draw: Draw): void;
  /**
   * Resizes the canvas.
   *
   * Inline only, and it is the app's to call: how many rows the region needs is
   * a question about the content. A full-screen canvas is the size of the
   * screen and follows it by itself.
   *
   * @param width - The new width.
   * @param height - The new height.
   */
  resize(width: number, height: number): void;
  /** Erases what was drawn and gives the screen back, leaving nothing behind. */
  stop(): void;
  /** The terminal being drawn through, for anything that sizes itself to it. */
  readonly terminal: Terminal;
  /**
   * Translates a screen coordinate into a canvas one.
   *
   * Takes what a mouse report carries -- one-based, from the top-left of the
   * screen -- and answers in the canvas's own zero-based cells. It does **not**
   * ask whether the point is inside the canvas: a point outside it is a real
   * answer, which is what lets a drag that wandered off the region still be
   * reported to whatever the press landed on, and whether that matters is the
   * router's to decide rather than an arithmetic function's.
   *
   * @param column - The screen column, one-based.
   * @param row - The screen row, one-based.
   * @returns The canvas coordinate, or `undefined` while `origin` is unknown.
   */
  toCanvas(column: number, row: number): { x: number; y: number } | undefined;
  readonly width: number;
  /**
   * Writes output that stays, rather than through the canvas.
   *
   * A `console.log()` while something is repainting lands wherever the cursor
   * happens to be, which is inside the frame. Inline, this clears the region,
   * writes above it, and repaints underneath. Full screen, there is no "above"
   * -- the alternate buffer has no scrollback -- so the line is held and
   * written to the main screen on the way out, which is where its reader is.
   *
   * @param text - The line to write. A trailing newline is added if missing.
   * @param to - Where it goes. Defaults to stdout; `'stderr'` is how `log` puts a
   *   status line above the frame without putting it in the output.
   */
  write(text: string, to?: 'stderr'): void;
}

/**
 * What `createInlineCanvas()` takes: the terminal, and how many rows and columns the canvas
 * occupies.
 */
export interface InlineCanvasOptions {
  /** How many rows the canvas occupies. Defaults to one. */
  height?: number;
  /** The terminal to draw through. Defaults to the process's. */
  terminal?: Terminal;
  /**
   * How many columns. Defaults to the terminal's width, and follows it.
   *
   * A canvas wider than the screen is one whose rows the terminal wraps, and a
   * wrapped row is an extra row the cursor arithmetic does not know about --
   * every erase and every move after it is off by as many rows as wrapped.
   */
  width?: number;
}

/** What `createFullscreenCanvas()` takes: the terminal to draw through. */
export interface FullscreenCanvasOptions {
  /** The terminal to draw through. Defaults to the process's. */
  terminal?: Terminal;
}

/**
 * What the terminal's own cursor was last told, so that a frame writes only the
 * difference and gives it all back.
 *
 * The backend hides the cursor for the whole of its claim, and what asks for it
 * back is a frame that has a `CursorPlacement`: it is moved there, given the shape
 * and blink asked for, and shown. It is hidden again by the first frame that does
 * not ask, and hidden *while* a frame draws, because a cursor left showing runs
 * across every cell the diff writes. The terminal's own idea of whether the cursor
 * is hidden is not touched -- it stays as `hideCursor()` left it, so that its
 * `restore()` still shows the cursor on the way out, however this ended.
 */
function createHardwareCursor() {
  /** The shape and blink as the one code the terminal reads them as. */
  const styleCode = (want: CursorPlacement): number => {
    const base = want.shape === 'block' ? 1 : want.shape === 'underline' ? 3 : 5;
    return want.blink ? base : base + 1;
  };

  /** Whether the cursor is on screen because a frame asked for it. */
  let shown = false;
  /** The DECSCUSR code in effect because a frame asked, `0` being the terminal's own. */
  let code = 0;
  /** What the last frame that asked asked for, which a frame that draws nothing is held to. */
  let placed: CursorPlacement | undefined;

  return {
    /**
     * What goes before a frame's cells: the cursor out of the way of the write.
     *
     * @param drew - Whether the frame writes anything at all.
     * @returns The sequence, or an empty string.
     */
    lead(drew: boolean): string {
      if (drew && shown) {
        shown = false;
        return HIDE_CURSOR;
      }
      return '';
    },

    /**
     * What goes after a frame's cells: the cursor where it was asked to be.
     *
     * @param want - What the frame asked for, if it did.
     * @param drew - Whether the frame wrote any cells, which moved the cursor.
     * @param move - The sequence that goes to a cell, from wherever the backend knows the cursor is.
     * @returns The sequence, or an empty string.
     */
    tail(
      want: CursorPlacement | undefined,
      drew: boolean,
      move: (x: number, y: number) => string
    ): string {
      if (want === undefined) {
        placed = undefined;
        if (shown) {
          shown = false;
          return HIDE_CURSOR;
        }
        return '';
      }
      if (
        !drew &&
        shown &&
        placed !== undefined &&
        placed.x === want.x &&
        placed.y === want.y &&
        placed.shape === want.shape &&
        placed.blink === want.blink
      ) {
        return '';
      }
      let out = move(want.x, want.y);
      const wanted = styleCode(want);
      if (wanted !== code) {
        code = wanted;
        out += cursorStyle(wanted);
      }
      if (!shown) {
        shown = true;
        out += SHOW_CURSOR;
      }
      placed = { ...want };
      return out;
    },

    /**
     * What puts back what a frame took.
     *
     * @param hidBefore - Whether the cursor was hidden by this claim rather than before it:
     *   in the second case somebody else is hiding it and it goes back hidden, and in the
     *   first the terminal's `showCursor()` is what shows it.
     * @returns The sequence, or an empty string.
     */
    release(hidBefore: boolean): string {
      let out = '';
      if (code !== 0) {
        code = 0;
        out += cursorStyle(0);
      }
      if (shown) {
        shown = false;
        if (!hidBefore) {
          out += HIDE_CURSOR;
        }
      }
      placed = undefined;
      return out;
    },
  };
}

/**
 * The shared half of both backends: the live claim, the cursor, and the
 * not-a-terminal fallback.
 *
 * @param terminal - The terminal to draw through.
 * @param onEvict - What to do when something else claims the region.
 * @param above - How a status line gets above the region.
 * @param pause - How the backend gets off the screen for a stop, and back.
 * @returns The shared state and its helpers.
 */
function createClaim(
  terminal: Terminal,
  onEvict: () => void,
  above: (text: string) => void,
  pause: LiveSuspend
) {
  let claim: LiveClaim | undefined;
  let hidCursor = false;
  const hardware = createHardwareCursor();

  return {
    get active(): boolean {
      return !!claim?.active;
    },

    /**
     * Takes the screen, or reports that this backend has been evicted.
     *
     * @returns Whether this backend may draw.
     */
    begin(): boolean {
      if (claim?.active) {
        return true;
      }
      if (claim) {
        // evicted, and an evicted backend does not take the screen back
        return false;
      }

      claim = terminal.claimLive(onEvict, above, pause);

      // only if this is the call that hid it: an app that hid the cursor
      // itself is still hiding it when this stops, and showing it anyway
      // would put back a cursor over somebody else's screen
      hidCursor = terminal.hideCursor();
      return true;
    },

    /** Whether anything was ever claimed, active or not. */
    get claimed(): boolean {
      return claim !== undefined;
    },

    /** The terminal's own cursor, which a frame may ask to be put somewhere. */
    cursor: hardware,

    /** Gives back the cursor's shape and place, for a stop or for good. */
    letCursorGo(): void {
      const given = hardware.release(hidCursor);
      if (given !== '' && terminal.isTTY && !terminal.closed) {
        terminal.write(given);
      }
    },

    /** Lets go of the cursor and the claim, drawing nothing. */
    finish(): void {
      this.letCursorGo();
      if (hidCursor) {
        hidCursor = false;
        terminal.showCursor();
      }
      claim?.release();
    },
  };
}

/**
 * A canvas anchored to the last rows of the screen.
 *
 * @param opts - The size and the terminal.
 * @returns The backend.
 */
export function createInlineCanvas(opts: InlineCanvasOptions = {}): CanvasBackend {
  const terminal = opts.terminal ?? defaultTerminal;
  const fixedWidth = opts.width;
  const canvas = createCanvas({
    height: Math.max(1, opts.height ?? 1),
    width: Math.max(1, fixedWidth ?? terminal.width),
  });

  /**
   * Where the last frame left the cursor, relative to the canvas's top-left.
   *
   * Every move a backend makes is relative, because the canvas's own row on the
   * screen is not a number anything here can learn -- the log above it scrolls.
   */
  let row = 0;

  /**
   * Whether the screen currently holds this canvas's rows.
   *
   * `false` before the first frame and after anything that threw the region
   * away: a resize, a write above it, an erase. The next present reserves the
   * rows again and repaints in full, because there is nothing on screen for a
   * diff to be a diff against.
   */
  let anchored = false;

  /**
   * What goes out in front of the next frame and inside it: the erase of rows a resize
   * gave up, or that and a line written above. Written by itself it would be a screen with
   * the region gone, which is the half a frame `syncFrame()` keeps off it.
   */
  let pending = '';

  /** The last frame written when this is not a terminal, so repeats are not. */
  let plainWritten: string | undefined;

  /** Where the canvas's top-left is on the screen, once something asked. */
  let origin: { x: number; y: number } | undefined;

  /**
   * Which anchor the origin describes, bumped every time the rows are given up.
   *
   * A cursor position report comes back a round trip later, so the position it
   * names is where the cursor was when the query went out. Frames in between move
   * the cursor and not the origin, which is why `locate()` captures the row it
   * asked at -- but a *re-anchor* in between moves the origin too, and then the
   * answer describes a canvas that is somewhere else. This is what says so.
   */
  let generation = 0;

  /** While the process is stopped: a present draws nothing, and `resume` draws the canvas. */
  let paused = false;
  /** Whether there was a frame on screen to draw again. */
  let owed = false;

  const isLive = (): boolean => terminal.isTTY && !terminal.closed;

  const pause: LiveSuspend = {
    suspend(): void {
      if (!isLive()) {
        return;
      }
      owed = anchored;
      erase();
      claim.letCursorGo();
      paused = true;
    },
    resume(): void {
      if (!paused) {
        return;
      }
      paused = false;
      if (owed) {
        backend.present({ full: true });
      }
    },
  };

  const claim = createClaim(
    terminal,
    () => {
      // something else wants the region: give back a clean line and stop
      erase();
      claim.finish();
    },
    (text) => backend.write(text, 'stderr'),
    pause
  );

  /** Puts the cursor at the canvas's top-left and clears from there down. */
  function eraseSequence(): string {
    return anchored ? cursorUp(row) + CURSOR_HOME + ERASE_DOWN : pending;
  }

  /** Gives the rows up, so the next present reserves them again. */
  function unanchor(): void {
    anchored = false;
    pending = '';
    row = 0;
    // the rows are not where they were, so neither is the top-left. Both halves
    // matter: clearing it is what makes the router ask again, and the bump is
    // what stops a reply already on the wire answering for the anchor that has
    // just gone
    origin = undefined;
    generation++;
  }

  function erase(): void {
    if (isLive()) {
      terminal.write(eraseSequence());
    }
    unanchor();
  }

  const offResize = terminal.onResize(() => {
    if (fixedWidth !== undefined || !claim.active) {
      return;
    }

    // re-laid out at the new width and repainted whole, rather than diffed
    // against a grid that described a screen that no longer exists. The old
    // frame's rows are not even a number any more: they were written at the old
    // width and the terminal rewrapped them wherever it liked
    erase();
    canvas.resize(Math.max(1, terminal.width), canvas.height);
  });

  function stopDrawing(): void {
    offResize();
    claim.finish();
    plainWritten = undefined;
  }

  const backend: CanvasBackend = {
    get active() {
      return claim.active;
    },

    canvas,

    done(): void {
      if (!claim.claimed) {
        return;
      }

      // a program that is running after all leaves what it asked to
      if (claim.active) {
        pause.resume();
      }

      // the frame stays, so the cursor has to come off the end of it --
      // otherwise the next thing written lands on the last row of the frame
      if (claim.active && isLive() && anchored) {
        terminal.write(cursorUp(row) + CURSOR_HOME + '\n'.repeat(canvas.height));
        unanchor();
      } else if (claim.active) {
        // resized and never drawn again, so the rows it gave up are still there
        erase();
      }

      stopDrawing();
    },

    get height() {
      return canvas.height;
    },

    get isLive() {
      return isLive();
    },

    async locate(probe: CursorProbe): Promise<boolean> {
      // nothing to be relative to: the rows are not on screen yet, so the cursor
      // is wherever the log left it and says nothing about a canvas that has not
      // been drawn. The router asks again after the next frame
      if (!anchored) {
        return false;
      }

      // captured before the await, because that is what the answer will be
      // about: a frame between the question and the reply moves the cursor
      const asked = generation;
      const at = row;

      const found = await probe();
      if (!found || generation !== asked || !anchored) {
        return false;
      }

      // the canvas's left edge is column one, always: every frame is written
      // from a carriage return, so there is no horizontal offset to learn
      origin = { x: 0, y: found.row - 1 - at };
      return true;
    },

    get origin() {
      return origin;
    },

    present(presentOpts = {}): void {
      if (!claim.begin()) {
        return;
      }

      if (paused) {
        // the cells keep what was painted
        owed = true;
        return;
      }

      if (!isLive()) {
        // nothing to repaint, so what is written is what changed. An animating
        // frame would otherwise be one line per tick down a log file
        const text = canvas.toString();
        if (text !== plainWritten) {
          plainWritten = text;
          terminal.write(`${text}\n`);
        }
        return;
      }

      let lead = '';
      let full = presentOpts.full === true;

      if (anchored) {
        lead = cursorUp(row) + CURSOR_HOME;
      } else {
        // the rows have to exist before anything is painted into them.
        // Downward movement is CUD, which stops at the bottom margin and never
        // scrolls -- so a canvas rendered with the cursor on the last row of
        // the screen would paint every one of its rows onto that line. The
        // newlines are what scroll the log up to make room; the walk back up
        // is what puts the cursor where the diff expects to start
        lead = pending + '\n'.repeat(canvas.height - 1) + cursorUp(canvas.height - 1) + CURSOR_HOME;
        pending = '';
        full = true;
      }

      const result = canvas.present({ full });
      const drew = result.output !== '';
      const want = canvas.cells.cursor;

      // the cursor is hidden for the write and put where a frame asked for it
      // after, moving from where the write left it. A carriage return and a move
      // right rather than an absolute column, as the diff does: the canvas's left
      // edge is column one. A first frame writes its reservation of rows even
      // when it has no cells to write, which moves the cursor as well
      const moved = drew || !anchored;
      const hide = claim.cursor.lead(moved);
      const at = moved ? result.row : row;
      let landed = at;
      const place = claim.cursor.tail(want, moved, (x, y) => {
        landed = y;
        return (y > at ? cursorDown(y - at) : cursorUp(at - y)) + CURSOR_HOME + cursorRight(x);
      });

      // an unchanged frame with the rows already reserved is nothing to write,
      // and writing the reposition alone would move the cursor off the place
      // this is tracking it
      if (!drew && anchored && place === '') {
        return;
      }

      // the way back to the top-left is for a diff to start from, and a frame with no
      // cells to write has nothing starting there: the cursor is already where it was left
      terminal.write(syncFrame(hide + (moved ? lead : '') + result.output + place));
      anchored = true;
      row = landed;
    },

    render(draw: Draw): void {
      canvas.paint(draw);
      backend.present();
    },

    resize(width: number, height: number): void {
      const next = { height: Math.max(1, height), width: Math.max(1, width) };
      if (next.width === canvas.width && next.height === canvas.height) {
        return;
      }

      // the region goes and is reserved again at the new height on the next
      // present. A canvas that grew needs rows the screen has not given it, and
      // the only way to get them is to scroll the log; one that shrank leaves
      // the rows it is giving up blank behind it, which is a cost paid where it
      // is visible rather than by walking the log up to close the gap. The erase goes out
      // with that present, so that the rows are never seen gone
      const lead = isLive() ? eraseSequence() : '';
      unanchor();
      pending = lead;
      canvas.resize(next.width, next.height);
    },

    stop(): void {
      if (claim.active) {
        erase();
      }
      stopDrawing();
    },

    terminal,

    toCanvas(column: number, screenRow: number): { x: number; y: number } | undefined {
      // named away from the `row` this closure already has, which is where the
      // cursor sits *inside* the canvas -- a different number entirely
      return origin ? { x: column - 1 - origin.x, y: screenRow - 1 - origin.y } : undefined;
    },

    get width() {
      return canvas.width;
    },

    write(text: string, to?: 'stderr'): void {
      const line = text.endsWith('\n') ? text : `${text}\n`;

      if (!claim.active || !isLive()) {
        emit(terminal, crlfFor(terminal, line, to), to);
        return;
      }

      // a stderr that is not a screen has no row for the canvas to get out of
      // the way of, and erasing and repainting it would only make the frame
      // flicker for a line that is going to a file
      if (to === 'stderr' && !terminal.stderr.isTTY) {
        terminal.writeErr(line);
        return;
      }

      if (paused) {
        // the screen is the shell's, with nothing of this canvas's to get past
        emit(terminal, crlf(line), to);
        owed = true;
        return;
      }

      // the text has to land above the canvas, and the only way there is
      // through it: erase, write, and reserve the rows again underneath
      const lead = eraseSequence();
      unanchor();

      if (to !== 'stderr') {
        pending = lead + crlf(line);
        backend.present({ full: true });
        return;
      }

      // the erase is stdout's, since that is where the canvas was drawn, and
      // the line is stderr's: two streams onto one screen, in that order. The
      // present ends the frame this begins, whether or not the line went out
      terminal.write(BEGIN_SYNC + lead);
      try {
        terminal.writeErr(crlf(line));
      } finally {
        backend.present({ full: true });
      }
    },
  };

  return backend;
}

/**
 * A canvas that is the whole alternate screen.
 *
 * @param opts - The terminal.
 * @returns The backend.
 */
/**
 * Where a full-screen canvas sits, which is never anywhere else.
 *
 * Frozen and shared rather than built per read: it is the same answer every time,
 * and a caller that could mutate it would be moving a canvas that has not moved.
 */
const ORIGIN: { x: number; y: number } = Object.freeze({ x: 0, y: 0 });

/**
 * Returns a backend that draws on the alternate screen, taking it at the first frame and giving it
 * back when it stops.
 */
export function createFullscreenCanvas(opts: FullscreenCanvasOptions = {}): CanvasBackend {
  const terminal = opts.terminal ?? defaultTerminal;
  const canvas = createCanvas({
    height: Math.max(1, terminal.height),
    width: Math.max(1, terminal.width),
  });

  /**
   * Output that asked to stay, held until the main screen is back.
   *
   * The alternate buffer has no scrollback and is thrown away wholesale when it
   * is left, so there is no "above the region" to write to and nothing written
   * here would survive being read. Held rather than dropped: a log line the app
   * thought it had written is worse than a log line that arrives late.
   */
  const held: { text: string; to?: 'stderr' }[] = [];

  /** Whether this backend is what switched screens, and so owes a switch back. */
  let entered = false;
  let plainWritten: string | undefined;

  /** While the process is stopped: a present draws nothing, and `resume` draws the canvas. */
  let paused = false;

  const isLive = (): boolean => terminal.isTTY && !terminal.closed;

  // the terminal leaves the alternate screen and enters it again, which clears it
  const pause: LiveSuspend = {
    suspend(): void {
      if (isLive()) {
        claim.letCursorGo();
        paused = true;
      }
    },
    resume(): void {
      if (!paused) {
        return;
      }
      paused = false;
      if (entered) {
        backend.present({ full: true });
      }
    },
  };

  const claim = createClaim(
    terminal,
    () => {
      // something else claimed the region, `restore()` included. The alternate
      // screen is this backend's and goes back with it, which is also what puts
      // the evictor on a screen anybody can see
      const left = leave();
      claim.finish();
      // only off a screen this backend switched to: somebody else's alternate
      // screen is still up, and a line written there is thrown away with it
      if (left) {
        flushHeld();
      }
    },
    (text) => backend.write(text, 'stderr'),
    pause
  );

  /** Switches back, and says whether this backend was the one that had switched. */
  function leave(): boolean {
    if (!entered) {
      return false;
    }
    entered = false;
    terminal.leaveAltScreen();
    return true;
  }

  function flushHeld(): void {
    // in the order they were held, each to the stream it asked for: a status
    // line on stderr must not turn up in the output a script is reading
    for (const { text, to } of held.splice(0)) {
      emit(terminal, crlfFor(terminal, text, to), to);
    }
  }

  const offResize = terminal.onResize(({ height, width }) => {
    if (!claim.active) {
      return;
    }
    // a full-screen canvas is the size of the screen by definition, so it
    // follows it rather than waiting to be told. Both grids go, which makes the
    // next present a full repaint of a screen the terminal has just cleared
    canvas.resize(Math.max(1, width), Math.max(1, height));
  });

  const backend: CanvasBackend = {
    get active() {
      return claim.active;
    },

    canvas,

    done(): void {
      backend.stop();
    },

    get height() {
      return canvas.height;
    },

    get isLive() {
      return isLive();
    },

    locate(): Promise<boolean> {
      // free: the alternate buffer starts at the top-left of the screen, so there
      // is nothing to ask and no round trip to pay. The probe goes unused, which
      // is the whole difference between the two backends
      return Promise.resolve(true);
    },

    get origin() {
      return ORIGIN;
    },

    present(presentOpts = {}): void {
      if (!claim.begin() || paused) {
        return;
      }

      if (!isLive()) {
        const text = canvas.toString();
        if (text !== plainWritten) {
          plainWritten = text;
          terminal.write(`${text}\n`);
        }
        return;
      }

      let full = presentOpts.full === true;
      if (!entered) {
        // entering clears the alternate buffer, so there is nothing on it for
        // a diff to be a diff against
        entered = terminal.enterAltScreen();
        full = true;
      }

      const result = canvas.present({ full });
      const drew = result.output !== '';
      const hide = claim.cursor.lead(drew);
      const place = claim.cursor.tail(canvas.cells.cursor, drew, (x, y) => cursorTo(y, x));
      if (!drew && place === '') {
        return;
      }

      // absolute rather than relative: this backend owns every row, so there is
      // no log above to be careful of and no cursor position to carry between
      // frames
      terminal.write(syncFrame(hide + (drew ? CURSOR_TOP_LEFT + result.output : '') + place));
    },

    render(draw: Draw): void {
      canvas.paint(draw);
      backend.present();
    },

    resize(): void {
      // the screen decides, and `onResize` has already said so
    },

    stop(): void {
      offResize();
      leave();
      claim.finish();
      flushHeld();
      plainWritten = undefined;
    },

    terminal,

    toCanvas(column: number, row: number): { x: number; y: number } | undefined {
      return { x: column - 1, y: row - 1 };
    },

    get width() {
      return canvas.width;
    },

    write(text: string, to?: 'stderr'): void {
      const line = text.endsWith('\n') ? text : `${text}\n`;

      if (!claim.active || !isLive()) {
        emit(terminal, crlfFor(terminal, line, to), to);
        return;
      }

      held.push({ text: line, to });
    },
  };

  return backend;
}

/**
 * A backend that draws nowhere, for a run that was asked to be quiet.
 *
 * `mountLive()`'s one decision about whether anything may draw, made where bytes
 * are decided rather than in each component: what writes to a terminal is a
 * backend, so a quiet run is a backend that writes nothing. Nothing a component
 * draws can leak a byte past this, whatever it draws, which is a guarantee by
 * construction rather than by every built-in remembering to check.
 *
 * The *tree* is still built and its effects still run, and that is not waste --
 * it is what makes a quiet run work at all. `await decrypt(text)` is settled by
 * an effect created inside the build, so a mount that skipped the build would
 * never resolve it: measured, the promise hangs. What a component needs in order
 * to finish is to be told the level, which `resolveOutput()` answers as `quiet`
 * and every built-in already reads as "do not move" -- so a quiet component
 * takes the same path a piped one takes, and ends at once.
 *
 * What is load bearing here is that **no method writes through the terminal**,
 * and `render()` doing nothing is a cost saving on top of that rather than the
 * guarantee: a sabotage that made it paint into the 1x1 canvas changed no answer
 * at all, because nothing downstream of it writes either. So a quiet frame costs
 * a layout against one cell and no paint, and what stops the bytes is the
 * absence of a `terminal.write()` anywhere below. A real canvas is kept rather
 * than faked because the renderer reads `canvas.cells` and `canvas.stats`, and a
 * `Canvas` that lies about its own size is a worse thing to hand it than one row
 * of nothing.
 *
 * @param opts - The terminal, which is reported and never written to.
 * @returns The backend.
 */
export function createSinkCanvas(opts: { terminal?: Terminal } = {}): CanvasBackend {
  const terminal = opts.terminal ?? defaultTerminal;
  const canvas = createCanvas({ height: 1, width: 1 });

  return {
    active: false,
    canvas,
    done(): void {},
    get height(): number {
      return canvas.height;
    },
    isLive: false,
    async locate(): Promise<boolean> {
      // nothing is on screen, so there is no origin to learn and no report to
      // wait a round trip for
      return false;
    },
    origin: undefined,
    present(): void {},
    // the draw callback is never invoked, unlike both other backends: a quiet
    // frame has no audience, so what the interface calls "paints a frame and
    // puts it on screen" does neither half here. What reads the cells it would
    // have painted is a selection, which a quiet run has none of, and the
    // canvas's own counters, which stay at zero -- so `FrameStats.bytes` and
    // `cells` do not lie upward. What it does leave is `painted: needPaint` true
    // for a frame nothing painted, which a `gatherStats` consumer would read as
    // one. Written down rather than fixed: a quiet run has no audience for frame
    // stats either
    render(): void {},
    resize(width: number, height: number): void {
      canvas.resize(Math.max(1, width), Math.max(1, height));
    },
    stop(): void {},
    terminal,
    toCanvas(): undefined {
      return undefined;
    },
    get width(): number {
      return canvas.width;
    },
    write(): void {},
  };
}
