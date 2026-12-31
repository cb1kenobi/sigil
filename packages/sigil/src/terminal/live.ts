import { stringWidth } from '../width/index.js';
import { type LiveClaim, type Terminal, terminal as defaultTerminal } from './index.js';
import {
  BEGIN_SYNC,
  crlf,
  crlfFor,
  CURSOR_HOME,
  cursorUp,
  END_SYNC,
  ERASE_DOWN,
  syncFrame,
} from './sequences.js';

/**
 * How many rows a frame occupies once the terminal has wrapped it.
 *
 * Counting newlines is not the answer: a line longer than the screen takes more
 * than one row, and the repaint walks the cursor up by this number. Count too
 * few and the next frame is written below the last one; count too many and the
 * cursor walks up into the log above the region and erases it.
 *
 * Measured with `stringWidth()` rather than `String.length`, because a CJK
 * character takes two columns and a combining mark takes none -- a progress bar
 * labelled in Japanese wraps at half the characters an ASCII one does.
 *
 * An empty line still occupies a row, which is what the `1` is for.
 *
 * @param frame - The frame, as it would be written.
 * @param columns - The width to wrap against.
 * @returns The number of rows.
 */
export function frameHeight(frame: string, columns: number): number {
  const width = columns > 0 ? columns : 1;
  let rows = 0;

  for (const line of frame.split('\n')) {
    rows += Math.max(1, Math.ceil(stringWidth(line) / width));
  }

  return rows;
}

/** What `createLiveRegion()` takes: the terminal to draw through. */
export interface LiveRegionOptions {
  /** The terminal to draw through. Defaults to the process's. */
  terminal?: Terminal;
}

/** A region of the screen that is repainted in place, such as a spinner or a progress bar. */
export interface LiveRegion {
  /** Whether this region still holds the terminal's live claim. */
  readonly active: boolean;
  /** Erases the region, leaving the cursor where it began. */
  clear(): void;
  /**
   * Leaves a last frame on screen and gives the region up.
   *
   * @param final - The frame to leave. Whatever is on screen, if omitted.
   */
  done(final?: string): void;
  /**
   * Whether frames can actually be repainted.
   *
   * `false` when this is not a terminal -- a pipe, a file, a CI log -- where
   * there is no cursor to move and nothing to repaint. An animating component
   * should not animate into that: pass what the frame *means* as `plain` and
   * one line is written per change, rather than one per tick.
   */
  readonly isLive: boolean;
  /**
   * Draws a frame, replacing the one before it.
   *
   * @param frame - What to draw.
   * @param plain - What to write instead when this is not a terminal.
   */
  render(frame: string, plain?: string): void;
  /** Erases the region and gives it up, leaving nothing behind. */
  stop(): void;
  /** The terminal being drawn through, for anything that sizes itself to it. */
  readonly terminal: Terminal;
  /**
   * Writes output that stays, above the region rather than through it.
   *
   * A `console.log()` while a spinner is running lands wherever the cursor
   * happens to be, which is inside the spinner's own line. This clears the
   * region, writes, and draws the frame again underneath.
   *
   * @param text - The line to write. A trailing newline is added if missing.
   * @param to - Where it goes. Defaults to stdout; `'stderr'` is what
   *   `terminal.writeStatus()` asks for while this region is on screen.
   */
  write(text: string, to?: 'stderr'): void;
}

/**
 * Claims the bottom of the screen and repaints it in place.
 *
 * Inline rather than full-screen: the region is the last few rows, and
 * everything above it scrolls the way it always did. That is the shape a build
 * tool needs -- its output is a log, and taking the whole screen to show a
 * spinner would cost the scrollback that log lives in.
 *
 * The claim is the terminal's, so a second region evicts the first: a spinner
 * still ticking underneath a prompt would draw over it on its next frame.
 *
 * @param opts - The terminal to draw through.
 * @returns The region.
 */
export function createLiveRegion(opts: LiveRegionOptions = {}): LiveRegion {
  const terminal = opts.terminal ?? defaultTerminal;

  let claim: LiveClaim | undefined;
  let frame: string | undefined;
  let plainWritten: string | undefined;
  let height = 0;
  let offResize: (() => void) | undefined;

  // whether this region is what hid the cursor, rather than whether the cursor
  // is hidden: showing it again is only this region's to do if it was
  let hidCursor = false;

  // after a resize the rows the last frame occupies is not the number it
  // occupied when it was drawn, and there is no way to recover the real one.
  // The next repaint cleans from where the cursor is rather than walking up a
  // number it cannot trust
  let stale = false;

  // while the process is stopped: nothing is drawn, and the last frame asked for is what
  // `resume` draws
  let paused = false;
  let owed: string | undefined;

  const pause = {
    suspend(): void {
      owed = frame;
      // forgets the frame as well, so that `resume` draws the same text again
      erase();
      paused = true;
    },
    resume(): void {
      if (!paused) {
        return;
      }
      paused = false;
      // the old frame was erased, so there is nothing to walk up over, and the shell has
      // written below it since
      stale = false;
      height = 0;
      const next = owed;
      owed = undefined;
      if (next !== undefined) {
        region.render(next);
      }
    },
  };

  const isLive = () => terminal.isTTY && !terminal.closed;

  function begin(): boolean {
    if (claim?.active) {
      return true;
    }
    if (claim) {
      // evicted, and an evicted region does not take the screen back
      return false;
    }

    claim = terminal.claimLive(
      () => {
        // something else wants the region: give back a clean line and stop
        erase();
        finish();
      },
      (text) => region.write(text, 'stderr'),
      pause
    );

    offResize = terminal.onResize(() => {
      stale = true;
    });

    if (isLive()) {
      // only if this is the call that hid it. A full-screen app that hid the
      // cursor before running a spinner is still hiding it when the spinner
      // stops, and a region that showed it anyway would be putting back a
      // cursor over somebody else's screen
      hidCursor = terminal.hideCursor();
    }

    return true;
  }

  /** Lets go of everything without drawing. */
  function finish(): void {
    offResize?.();
    offResize = undefined;

    if (hidCursor) {
      hidCursor = false;
      terminal.showCursor();
    }

    frame = undefined;
    plainWritten = undefined;
    height = 0;
    paused = false;
    owed = undefined;
  }

  /** The sequence that puts the cursor at the top of the region and clears it. */
  function eraseSequence(): string {
    if (stale) {
      // the old frame's height is unknowable, so clean from here down and
      // accept that rows above may linger rather than erasing a guess
      stale = false;
      height = 0;
      return CURSOR_HOME + ERASE_DOWN;
    }

    return height > 0 ? cursorUp(height - 1) + CURSOR_HOME + ERASE_DOWN : '';
  }

  function erase(): void {
    // nothing of this region's is on screen while paused, and what is there is the shell's
    if (!isLive() || paused) {
      return;
    }

    const seq = eraseSequence();
    if (seq) {
      terminal.write(seq);
    }

    frame = undefined;
    height = 0;
  }

  const region: LiveRegion = {
    get active() {
      return !!claim?.active;
    },

    clear(): void {
      if (claim?.active) {
        erase();
      }
    },

    done(final?: string): void {
      if (!claim) {
        return;
      }

      if (claim.active) {
        // a program that is running after all draws what it asked to leave
        pause.resume();

        if (final !== undefined) {
          this.render(final);
        }

        // the frame stays, so the cursor has to come off the end of it --
        // otherwise the next thing written lands on the last row of it
        if (isLive() && height > 0) {
          terminal.write('\r\n');
        }

        claim.release();
      }

      finish();
    },

    get isLive() {
      return isLive();
    },

    render(next: string, plain?: string): void {
      if (!begin()) {
        return;
      }

      if (!isLive()) {
        // nothing to repaint, so what is written is what changed. An animating
        // frame would be a line per tick, which is why `plain` exists
        const line = plain ?? next;
        if (line !== plainWritten) {
          plainWritten = line;
          terminal.write(line.endsWith('\n') ? line : `${line}\n`);
        }
        return;
      }

      if (paused) {
        owed = next;
        return;
      }

      if (next === frame && !stale) {
        return;
      }

      terminal.write(syncFrame(eraseSequence() + crlf(next)));
      frame = next;
      height = frameHeight(next, terminal.width);
    },

    stop(): void {
      if (claim?.active) {
        erase();
        claim.release();
      }
      finish();
    },

    terminal,

    write(text: string, to?: 'stderr'): void {
      const ended = text.endsWith('\n') ? text : `${text}\n`;
      // asked of the stream the line goes to: a file keeps its bare line feeds
      const line = crlfFor(terminal, ended, to);
      const out = (chunk: string): void => {
        if (to === 'stderr') {
          terminal.writeErr(chunk);
        } else {
          terminal.write(chunk);
        }
      };

      // a stderr that is not a screen has nothing for the region to get out of
      // the way of, and repainting would only flicker it for a line that is
      // going to a file
      if (!claim?.active || !isLive() || (to === 'stderr' && !terminal.stderr.isTTY)) {
        out(line);
        return;
      }

      // the frame is redrawn underneath rather than left where it was: the
      // text has to land above it, and the only way there is through it
      const lead = eraseSequence();
      if (frame === undefined) {
        // nothing is drawn, so there is no frame for the line to be part of
        terminal.write(lead);
        out(line);
        return;
      }

      const redraw = crlf(frame);
      height = frameHeight(frame, terminal.width);
      if (to !== 'stderr') {
        terminal.write(syncFrame(lead + line + redraw));
        return;
      }
      // the line is stderr's, so the frame is three writes, and a throw from the
      // second must not leave it open or the region erased
      terminal.write(BEGIN_SYNC + lead);
      try {
        out(line);
      } finally {
        terminal.write(redraw + END_SYNC);
      }
    },
  };

  return region;
}
