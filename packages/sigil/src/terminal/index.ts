import type { ColorLevel } from '../ansi/index.js';
import { isStreamGone } from '../output.js';
import { raiseSignal, removeSignalListener } from '../util/held-signal.js';
import { holdSuspend } from '../util/suspend.js';
import { DEFAULT_WIDTH, terminalWidth } from '../wrap/index.js';
import { type CrashRestore, startCrashRestore } from './crash-restore.js';
import {
  BEGIN_SYNC,
  crlf,
  DISABLE_MOUSE_BUTTONS,
  DISABLE_MOUSE_MOTION,
  DISABLE_MOUSE_SGR,
  DISABLE_PASTE,
  ENABLE_MOUSE_BUTTONS,
  ENABLE_MOUSE_MOTION,
  ENABLE_MOUSE_SGR,
  ENABLE_PASTE,
  END_SYNC,
  ENTER_ALT_SCREEN,
  HIDE_CURSOR,
  LEAVE_ALT_SCREEN,
  POP_KEYBOARD_FLAGS,
  PUSH_KEYBOARD_FLAGS,
  SHOW_CURSOR,
} from './sequences.js';

export {
  CLIPBOARD_LIMIT,
  type ClipboardCopy,
  type ClipboardOptions,
  type ClipboardRefusal,
  type ClipboardSequence,
  clipboardSequence,
  type ClipboardTarget,
  copyToClipboard,
} from './clipboard.js';
export { raiseSignal, removeSignalListener } from '../util/held-signal.js';
export { createLiveRegion, frameHeight, type LiveRegion, type LiveRegionOptions } from './live.js';
export {
  BEGIN_SYNC,
  CURSOR_HOME,
  CURSOR_TOP_LEFT,
  cursorDown,
  cursorRight,
  cursorUp,
  DISABLE_MOUSE_BUTTONS,
  DISABLE_MOUSE_MOTION,
  DISABLE_MOUSE_SGR,
  DISABLE_PASTE,
  ENABLE_MOUSE_BUTTONS,
  ENABLE_MOUSE_MOTION,
  ENABLE_MOUSE_SGR,
  ENABLE_PASTE,
  END_SYNC,
  ENTER_ALT_SCREEN,
  ERASE_DOWN,
  ERASE_LINE,
  ERASE_LINE_END,
  HIDE_CURSOR,
  LEAVE_ALT_SCREEN,
  PASTE_END,
  PASTE_START,
  POP_KEYBOARD_FLAGS,
  PUSH_KEYBOARD_FLAGS,
  SHOW_CURSOR,
} from './sequences.js';

/** What a terminal is assumed to be tall when there is no terminal to ask. */
export const DEFAULT_HEIGHT: number = 24;

/** The signals a terminal restores itself on. */
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/** Only what a terminal actually asks of an output stream. */
export interface OutputStream {
  columns?: number;
  isTTY?: boolean;
  rows?: number;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
  write(chunk: string): boolean;
}

/** Only what a terminal actually asks of an input stream. */
export interface InputStream {
  isTTY?: boolean;
  setRawMode?(mode: boolean): unknown;
}

/** Only what a terminal actually asks of the process. */
export interface ProcessLike {
  listenerCount?(event: string): number;
  listeners?(event: string): unknown[];
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  pid?: number;
  kill?(pid: number, signal: string): unknown;
  removeListener(event: string, listener: (...args: unknown[]) => void): unknown;
}

/**
 * What `createTerminal()` takes: the streams, the environment, and the process to attach handlers
 * to, each the real one by default.
 */
export interface TerminalOptions {
  /**
   * The colour level this terminal has, when somebody knows it.
   *
   * Left out, a terminal does not claim one and whatever draws on it asks the
   * environment, which is what it always did. Named, it is the terminal's answer
   * to "how many colours" and `render()` and `runApp()` read it from the
   * terminal they are given -- which is how a test terminal built at a level
   * does not have to be told the same level a second time.
   */
  colorLevel?: ColorLevel;
  /**
   * Whether a small process waits beside this one while the alternate screen or the mouse
   * is on, to put the terminal back if this one dies without running any JavaScript: an
   * out-of-memory abort, a `SIGKILL`. Defaults to `true`. None is started on Windows, or
   * where the output stream is not the process's own and a terminal.
   */
  crashRestore?: boolean;
  /** The environment to read `COLUMNS` from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** Overrides TTY detection, which is otherwise the output stream's. */
  isTTY?: boolean;
  /** The process to install signal and exit handlers on. Defaults to `process`. */
  proc?: ProcessLike;
  /** Defaults to `process.stderr`. */
  stderr?: OutputStream;
  /** Defaults to `process.stdin`. */
  stdin?: InputStream;
  /** Defaults to `process.stdout`. */
  stdout?: OutputStream;
}

/** A hold on the one region of the screen that may be repainted in place. */
export interface LiveClaim {
  /** `false` once something else has claimed the region, or it was released. */
  readonly active: boolean;
  /** Gives the region up. Idempotent, and does not evict a later claim. */
  release(): void;
}

/**
 * What the holder of the live region does about a stop with `SIGTSTP`, which it has to
 * take part in because only it knows what it drew.
 */
export interface LiveSuspend {
  /**
   * The process is about to stop: erases what was drawn, and draws nothing until
   * `resume()`. What the program paints meanwhile is kept for then.
   */
  suspend(): void;
  /**
   * The process is running again, with the terminal's modes back on: draws again, below
   * whatever was written while it was stopped.
   */
  resume(): void;
}

/**
 * The terminal a program writes to: its size, its streams, the cursor, and the modes it has
 * switched on, which it puts back on exit.
 */
export interface Terminal {
  /**
   * Whether the terminal is wrapping a paste in markers, whoever asked it to.
   *
   * What the input router asks before it reads `ESC [ 200 ~` as the start of a
   * paste: a terminal brackets a paste only once it has been told to, so a
   * marker on a stdin nobody told is a key sequence like any other rather than
   * an instruction to hold everything after it.
   */
  readonly bracketedPaste: boolean;
  /**
   * The colour level the terminal was built with, or `undefined` when nobody said.
   *
   * `undefined` is the real terminal's answer: it does not know, and the renderer
   * detects from the environment as it always has. It is set by a terminal that
   * is a fixture, and `render()` reads it *below* an explicit `colorLevel` and
   * above the environment.
   */
  readonly colorLevel?: ColorLevel;
  /**
   * Takes the live region, evicting whoever held it.
   *
   * Only one thing may repaint the bottom of the screen: a spinner still
   * ticking underneath a prompt writes over it on its next frame. The previous
   * holder's `onEvict` runs first and is expected to clear what it drew, so the
   * new holder starts on a clean line.
   *
   * @param onEvict - Called if something else claims the region.
   * @param above - How to put a line on **stderr** above the region, which is
   *   what `writeStatus()` calls while this claim is held. A holder that draws
   *   in place has to take part, because only it knows how to get out of the
   *   way and back; one that does not say gets the line written straight
   *   through. For a stderr that is a TTY the line arrives ended, with `\r\n`;
   *   otherwise it is the caller's string, which may lack a newline.
   * @param pause - How to get off the screen while the process is stopped, and back.
   * @returns The claim.
   */
  claimLive(onEvict?: () => void, above?: (text: string) => void, pause?: LiveSuspend): LiveClaim;
  /** Whether the far end has gone away, after which writes do nothing. */
  readonly closed: boolean;
  /**
   * Switches to the alternate screen, and registers to switch back however the
   * process ends.
   *
   * The switching back is the whole reason this lives here rather than in a
   * backend writing the sequence itself: a CLI that dies on the alternate
   * buffer and never comes back has eaten the user's terminal, and `restore()`
   * is what already runs on a signal, on `exit`, and on the way out of an
   * uncaught throw.
   *
   * @returns Whether this call is what switched, mirroring `hideCursor()`.
   * `false` when something had already switched or there is no terminal to
   * switch -- either way the caller owes no `leaveAltScreen()`.
   */
  enterAltScreen(): boolean;
  /** Rows, from the stream, or 24 when there is nothing to ask. */
  readonly height: number;
  /**
   * Hides the cursor, and registers to show it again however the process ends.
   *
   * @returns Whether this call is what hid it. `false` when something had
   * already hidden it, or when there is no terminal to hide one on -- either
   * way the caller owes no `showCursor()`, because showing it would put back a
   * cursor somebody else is still hiding.
   */
  hideCursor(): boolean;
  /** Whether this is a terminal, and so whether repainting means anything. */
  readonly isTTY: boolean;
  /** Returns to the main screen, if this terminal is what left it. */
  leaveAltScreen(): void;
  /**
   * Asks the terminal to wrap a paste in markers, and registers to stop asking
   * however the process ends.
   *
   * On the restore list for the same reason the alternate screen is: a CLI that
   * dies with this left on hands the user a shell that puts `ESC [ 200 ~` into
   * every paste, which is a terminal that has to be reset by hand.
   *
   * @returns Whether this call is what turned it on, mirroring `hideCursor()`.
   */
  enableBracketedPaste(): boolean;
  /** Stops the markers, if this terminal is what asked for them. */
  disableBracketedPaste(): void;
  /**
   * Asks the terminal to report the mouse, and registers to stop asking however
   * the process ends.
   *
   * On the restore list, and it is the entry with the loudest failure: a shell
   * left in a tracking mode prints `ESC [ < 35 ; 40 ; 12 M` into whatever the
   * user types next every time they move the pointer over the window, which has
   * to be reset by hand. That is worse than the paste markers and much worse
   * than a hidden cursor.
   *
   * Always SGR, and the tracking mode is written after it -- so there is never a
   * moment in which the mouse is being reported in an encoding nothing reads.
   *
   * @param opts - `motion` asks for every cell the pointer crosses rather than
   *   only motion while a button is held. Off by default, because on it is a
   *   report per cell of pointer travel for as long as the app runs.
   * @returns Whether this call is what turned it on, mirroring `hideCursor()`.
   *   `false` when tracking was already on -- including when it was on in the
   *   *other* mode, because the caller that turned it on owns which one it is.
   */
  enableMouse(opts?: { motion?: boolean }): boolean;
  /** Stops mouse reporting, if this terminal is what asked for it. */
  disableMouse(): void;
  /**
   * Asks the terminal to report keys the legacy encoding cannot spell -- the Kitty
   * keyboard protocol's "disambiguate" flag -- and registers to take the request
   * back however the process ends.
   *
   * Called only once the terminal has said it understands the protocol, which is
   * `queryKeyboard()`'s job: a terminal that never heard of `CSI > 1 u` is not
   * guaranteed to ignore it, and the one thing worse than a key that cannot be told
   * apart is a shell left in a mode that turns Ctrl-C into `CSI 99 ; 5 u`.
   * On the restore list for that reason, with the loudest failure after the
   * mouse's.
   *
   * The terminal keeps a stack of keyboard modes **per screen**, so what is asked
   * for is kept for the alternate screen as it comes and goes: the mode is pushed on
   * the screen that is showing, popped from the alternate one before it is left, and
   * pushed again when it is entered, so a mode never stays behind on the screen that
   * was left. (A `runApp()` canvas that a prompt evicts does not come back -- an
   * evicted backend does not take the screen again -- so this is for a caller that
   * leaves and enters the screen itself.) A pop is always written on the screen its
   * push was.
   *
   * @returns Whether this call is what turned it on, mirroring `hideCursor()`.
   */
  enableKeyboardProtocol(): boolean;
  /**
   * Whether this terminal has asked for the keyboard protocol and not yet taken it
   * back. What was asked for, which is not the same as what is on the screen that
   * is showing: the mode follows the screen, and is off for the moment between
   * leaving one and the push on the next.
   */
  readonly keyboardProtocol: boolean;
  /** Takes the keyboard request back, if this terminal is what made it. */
  disableKeyboardProtocol(): void;
  /**
   * Subscribes to resizes.
   *
   * @param fn - Called with the new size.
   * @returns Unsubscribes.
   */
  onResize(fn: (size: { height: number; width: number }) => void): () => void;
  /** Puts back everything this terminal changed. Idempotent. */
  restore(): void;
  /** Enters or leaves raw mode, if the input stream is a TTY. */
  /**
   * Puts the terminal in or out of raw mode.
   *
   * @param raw - Whether keys should arrive unbuffered and unechoed.
   * @returns Whether this call is what changed it, mirroring `hideCursor()`.
   *   A prompt inside a full-screen app that is already raw must not turn raw
   *   mode off when it is answered: the app is still reading keys, and what it
   *   gets back is a cooked stream that echoes.
   */
  setRawMode(raw: boolean): boolean;
  /** Shows the cursor. */
  showCursor(): void;
  readonly stderr: OutputStream;
  readonly stdin: InputStream | undefined;
  readonly stdout: OutputStream;
  /**
   * Columns. A terminal that is a TTY and reports a width answers for itself,
   * then `COLUMNS`, then 80. Any other stream reads `COLUMNS` first, then its own
   * `columns`, then 80.
   *
   * Uncapped, unlike `terminalWidth()`, which stops at `MAX_WIDTH` because a
   * line of prose is hard to read much past it. That cap is about generated
   * text; this is the number the cursor math needs, and a progress bar told the
   * screen is 100 columns when it is 200 erases the wrong amount.
   */
  readonly width: number;
  /** Writes to stderr. Never throws; returns `false` once the far end is gone. */
  writeErr(chunk: string): boolean;
  /** Writes to stdout. Never throws; returns `false` once the far end is gone. */
  write(chunk: string): boolean;
  /**
   * Writes a line to stderr that stays, **above** whatever holds the live region.
   *
   * A status line from `log` has no handle on the spinner or bar that happens
   * to be running, and should not need one: the claim is the terminal's, so
   * this asks the holder to get out of the way rather than the caller finding
   * it. With no holder it is `writeErr()`.
   *
   * @param chunk - The line. A trailing newline is added if missing, and on a
   *   stderr that is a TTY every line feed goes out with a carriage return.
   * @returns `false` once the far end is gone.
   */
  writeStatus(chunk: string): boolean;
}

/**
 * Builds a terminal over a set of streams.
 *
 * Nothing is installed on the process here. A CLI that only ever prints lines
 * should not acquire signal handlers by importing a module, so the `exit` and
 * signal listeners are attached the first time there is something to put back --
 * a hidden cursor, raw mode, a live claim -- and removed again once there is
 * not. While they are on, a stop with `SIGTSTP` gives everything back first and
 * `SIGCONT` takes it again. A signal nothing else listens for keeps one listener for two turns of the
 * event loop after that, so that one which arrived during synchronous work still
 * ends the process. `process.exit()` leaves no turn, and loses it.
 *
 * @param opts - The streams to wrap and where to read the size from.
 * @returns The terminal.
 */
export function createTerminal(opts: TerminalOptions = {}): Terminal {
  const stdout = opts.stdout ?? process.stdout;
  const stderr = opts.stderr ?? process.stderr;
  const stdin = 'stdin' in opts ? opts.stdin : process.stdin;
  const proc = opts.proc ?? (process as unknown as ProcessLike);
  const env = opts.env ?? process.env;

  const isTTY = opts.isTTY ?? !!stdout.isTTY;

  let closed = false;
  let altScreen = false;
  let bracketedPaste = false;
  let cursorHidden = false;
  /** Whether the keyboard mode was asked for, which is what is kept up on whichever screen shows. */
  let keyboard = false;
  /**
   * Which screens have the mode pushed. The two screens' stacks are independent, so
   * a push is popped on the screen it was written on and never on the other one:
   * a pop there takes an entry somebody else pushed and leaves ours.
   */
  const pushed = { alt: false, main: false };
  let rawMode = false;
  /** Which tracking mode is on, so that the right one is turned back off. */
  let mouse: 'buttons' | 'motion' | undefined;
  let claim: InternalClaim | undefined;
  /**
   * Whether stdout has a `BEGIN_SYNC` with no `END_SYNC` after it. A frame is one write
   * with both, so this is a write that broke off inside one, or the middle of a line that
   * goes to stderr above a region.
   */
  let midFrame = false;

  // what has been attached to the process and to the streams, so that each is
  // attached once and removed when the last reason for it goes away
  let restoreAttached = false;
  const resizeListeners = new Set<(size: { height: number; width: number }) => void>();
  let resizeAttached = false;

  interface InternalClaim extends LiveClaim {
    above?: (text: string) => void;
    evict(): void;
    pause?: LiveSuspend;
  }

  /**
   * Whether the screen has been given back for a stop. What is asked for meanwhile is
   * recorded and not written, and `resume()` writes it.
   */
  let suspended = false;
  let releaseSuspend: (() => void) | undefined;

  function width(): number {
    // `max: Infinity` because the cap `terminalWidth()` applies by default is a
    // readability limit on generated prose, and this is the width of the actual
    // screen -- erasing a wrapped line needs the real number
    //
    // a live terminal answers for itself, and `COLUMNS` is only what is left
    // when it does not: an exported `COLUMNS` is whatever the shell last said,
    // and it would otherwise outlive every resize. A stream that is not a
    // terminal has nothing to ask but the variable, which is its job there
    return terminalWidth({
      env,
      fallback: DEFAULT_WIDTH,
      max: Infinity,
      stream: stdout,
      streamFirst: isTTY,
    });
  }

  function height(): number {
    const rows = stdout.rows;
    return typeof rows === 'number' && rows > 0 ? Math.floor(rows) : DEFAULT_HEIGHT;
  }

  function writeTo(stream: OutputStream, chunk: string): boolean {
    if (closed || chunk === '') {
      return !closed;
    }

    // before the write rather than after it: an `EPIPE` this very write
    // provokes arrives as an event, and one with no listener is the uncaught
    // exception the guard exists to prevent
    guard(stream);

    // the two ends of the chunk and not a search of it, since this is every write there is
    if (stream === stdout) {
      midFrame = chunk.startsWith(BEGIN_SYNC) || midFrame;
    }

    try {
      stream.write(chunk);
      if (stream === stdout && chunk.endsWith(END_SYNC)) {
        midFrame = false;
      }
      return true;
    } catch (err) {
      // a synchronous throw is the pipe being gone already. Anything else is a
      // real fault and is not this module's to swallow
      if (isStreamGone(err, stream)) {
        closed = true;
        return false;
      }
      throw err;
    }
  }

  /**
   * Swallows the far end going away.
   *
   * `EPIPE` usually arrives as an `error` event rather than a throw, and an
   * `error` event with no listener is an uncaught exception -- which is how
   * `mycli --help | head -1` kills a CLI that did nothing wrong. Attached to the
   * stream being written and on the first write to it, since a stream nothing
   * writes to cannot produce one, and removed by `restore()` along with the
   * process handlers.
   */
  const guards = new Map<OutputStream, (...args: unknown[]) => void>();

  function guard(stream: OutputStream): void {
    if (guards.has(stream)) {
      return;
    }

    const onStreamError = (...args: unknown[]) => {
      if (isStreamGone(args[0], stream)) {
        closed = true;
      }
    };

    guards.set(stream, onStreamError);
    stream.on?.('error', onStreamError);
  }

  function detachGuards(): void {
    for (const [stream, onStreamError] of guards) {
      stream.removeListener?.('error', onStreamError);
    }
    guards.clear();
  }

  /** Ends a frame that was left open, so that the terminal shows what comes next. */
  function endFrame(): void {
    if (midFrame) {
      writeTo(stdout, END_SYNC);
    }
  }

  let crashRestore: CrashRestore | undefined;

  /**
   * What would undo every mode that is on, in the order `restore()` uses.
   *
   * @param repeatable - Only what does no harm written twice: not the keyboard modes,
   *   which are a stack, nor the alternate screen, which moves the cursor.
   */
  function undo(repeatable = false): string {
    let out = '';
    if (mouse) {
      out +=
        (mouse === 'motion' ? DISABLE_MOUSE_MOTION : DISABLE_MOUSE_BUTTONS) + DISABLE_MOUSE_SGR;
    }
    if (bracketedPaste) {
      out += DISABLE_PASTE;
    }
    if (pushed.alt && !repeatable) {
      out += POP_KEYBOARD_FLAGS;
    }
    if (altScreen && !repeatable) {
      out += LEAVE_ALT_SCREEN;
    }
    if (pushed.main && !repeatable) {
      out += POP_KEYBOARD_FLAGS;
    }
    if (cursorHidden) {
      out += SHOW_CURSOR;
    }
    return out;
  }

  /**
   * Tells the process that outlives this one what is on now, starting it with the first
   * of the two modes that take a terminal over and ending it with the last. A stop ends
   * it as well, since the terminal is the shell's until `resume()`.
   */
  function syncCrashRestore(): void {
    if (suspended || (!altScreen && !mouse)) {
      crashRestore?.end();
      crashRestore = undefined;
      return;
    }
    if (crashRestore === undefined && opts.crashRestore !== false) {
      crashRestore = startCrashRestore(stdout);
    }
    // the end of a frame first, since the process may die inside one, and it is ignored outside
    crashRestore?.arm(END_SYNC + undo(), END_SYNC + undo(true));
  }

  /** Writes a mode, unless the screen has been given back for a stop. */
  function writeMode(chunk: string): void {
    syncCrashRestore();
    if (!suspended) {
      writeTo(stdout, chunk);
    }
  }

  /**
   * Gives everything back before the process stops, keeping the record of what was held.
   * In the order `restore()` uses.
   */
  function suspend(): void {
    if (suspended) {
      return;
    }
    endFrame();
    // the holder first, while the screen it drew on is still up
    claim?.pause?.suspend();
    suspended = true;

    if (rawMode) {
      stdin?.setRawMode?.(false);
    }
    writeTo(stdout, undo());
    syncCrashRestore();
  }

  /** Takes everything again after a stop, and has the holder draw. */
  function resume(): void {
    if (!suspended) {
      return;
    }

    // a resize while the process was stopped went to whoever was in the foreground, so
    // the stream is asked to look again. Before anything is taken, so that what redraws
    // on a resize is still paused
    (stdout as { _refreshSize?: () => void })._refreshSize?.();
    suspended = false;

    if (rawMode) {
      stdin?.setRawMode?.(true);
    }
    let out = '';
    if (pushed.main) {
      out += PUSH_KEYBOARD_FLAGS;
    }
    if (altScreen) {
      out += ENTER_ALT_SCREEN;
    }
    if (pushed.alt) {
      out += PUSH_KEYBOARD_FLAGS;
    }
    if (bracketedPaste) {
      out += ENABLE_PASTE;
    }
    if (mouse) {
      out += ENABLE_MOUSE_SGR + (mouse === 'motion' ? ENABLE_MOUSE_MOTION : ENABLE_MOUSE_BUTTONS);
    }
    if (cursorHidden) {
      out += HIDE_CURSOR;
    }
    syncCrashRestore();
    writeTo(stdout, out);
    claim?.pause?.resume();
  }

  function onExit(): void {
    restore();
  }

  function onSignal(signal: string): void {
    restore();

    // a listener on a signal replaces the default action, so a CLI that hid its
    // cursor would stop dying on Ctrl-C -- which is a far worse bug than the
    // one this is fixing. Stand down and let the signal land the way it would
    // have: our own listeners are gone by now, so if nothing else is waiting on
    // it, re-raising gets the default
    detachRestore();
    raiseSignal(signal, proc);
  }

  const signalHandlers = new Map<string, () => void>();

  function attachRestore(): void {
    if (restoreAttached) {
      return;
    }
    restoreAttached = true;

    proc.on('exit', onExit);
    for (const signal of SIGNALS) {
      const handler = () => onSignal(signal);
      signalHandlers.set(signal, handler);
      proc.on(signal, handler);
    }
    releaseSuspend = holdSuspend({ resume, suspend }, proc);
  }

  function detachRestore(): void {
    if (!restoreAttached) {
      return;
    }
    restoreAttached = false;

    proc.removeListener('exit', onExit);
    for (const [signal, handler] of signalHandlers) {
      removeSignalListener(signal, handler, proc);
    }
    signalHandlers.clear();

    releaseSuspend?.();
    releaseSuspend = undefined;
    // nothing is held, so there is nothing for a `SIGCONT` to take again
    suspended = false;
  }

  /**
   * Attaches or detaches the restore handlers to match whether there is
   * anything to restore, so a terminal that has gone back to normal stops
   * holding the process's signal handling.
   */
  function syncRestore(): void {
    if (
      altScreen ||
      bracketedPaste ||
      cursorHidden ||
      pushed.alt ||
      pushed.main ||
      mouse ||
      rawMode ||
      claim?.active
    ) {
      attachRestore();
    } else {
      detachRestore();
    }
  }

  function onStreamResize(): void {
    const size = { height: height(), width: width() };

    // a copy, and `has`. The copy is not for the reason this used to give: a
    // listener *unsubscribing* during the walk is handled by a bare `Set`
    // iterator, which skips an entry removed before it is reached. It is for
    // the other direction -- a listener that subscribes another would otherwise
    // have that one notified about a resize it was not yet listening for -- and
    // the copy then costs the first half back, since a snapshot still holds the
    // listener that has just gone. Asking the live set is what keeps both. The
    // same rule as the input router's, written there at length
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const fn of [...resizeListeners]) {
      if (!resizeListeners.has(fn)) {
        continue;
      }
      fn(size);
    }
  }

  function syncResize(): void {
    const want = resizeListeners.size > 0;
    if (want === resizeAttached) {
      return;
    }
    resizeAttached = want;

    // a TTY write stream emits `resize` itself, which is the same event
    // `SIGWINCH` would carry and is scoped to the stream rather than to the
    // process. Nothing to fall back to when the stream cannot be asked: a
    // stream that is not a terminal has no size to change
    if (want) {
      stdout.on?.('resize', onStreamResize);
    } else {
      stdout.removeListener?.('resize', onStreamResize);
    }
  }

  /**
   * Turns the tracking mode off and then the encoding, which is the reverse of
   * the order they went on in: the mouse stops being reported before the thing
   * that says how to read a report does.
   *
   * @returns Whether there was anything to turn off.
   */
  function stopMouse(): boolean {
    if (!mouse) {
      return false;
    }
    const was = mouse;
    mouse = undefined;
    writeMode(
      (was === 'motion' ? DISABLE_MOUSE_MOTION : DISABLE_MOUSE_BUTTONS) + DISABLE_MOUSE_SGR
    );
    return true;
  }

  /**
   * Makes the screen that is showing agree with whether the keyboard mode is asked for.
   *
   * Only ever the screen that is up: the other one's stack cannot be written to, so
   * a pop owed there waits for the screen to come back -- `leaveAltScreen()` and
   * `restore()` ask again once the screens have moved.
   *
   * @returns Whether anything was written.
   */
  function syncKeyboard(): boolean {
    const screen = altScreen ? 'alt' : 'main';
    if (keyboard === pushed[screen]) {
      return false;
    }
    pushed[screen] = keyboard;
    if (keyboard) {
      attachRestore();
    }
    writeMode(keyboard ? PUSH_KEYBOARD_FLAGS : POP_KEYBOARD_FLAGS);
    return true;
  }

  function restore(): void {
    // before anything else: a terminal still holding a frame back may hold these too
    endFrame();

    if (claim?.active) {
      claim.evict();
    }

    if (rawMode) {
      rawMode = false;
      // already off where the screen was given back for a stop
      if (!suspended) {
        stdin?.setRawMode?.(false);
      }
    }

    // before the paste markers and for the same reason, only more so: a shell
    // left in a tracking mode puts a report into the user's next command line
    // every time the pointer crosses the window
    stopMouse();

    if (bracketedPaste) {
      bracketedPaste = false;
      writeMode(DISABLE_PASTE);
    }

    // a mode pushed on the alternate screen is popped before it is left, and one
    // pushed on the main screen after: each screen has a stack of its own
    keyboard = false;
    syncKeyboard();

    // the alternate screen goes back first, so that a cursor hidden while it was
    // up is shown again on the screen that is about to be looked at
    if (altScreen) {
      altScreen = false;
      writeMode(LEAVE_ALT_SCREEN);
    }

    syncKeyboard();

    if (cursorHidden) {
      cursorHidden = false;
      writeMode(SHOW_CURSOR);
    }

    detachRestore();

    // after the writes above, since each of them re-guards the stream it goes
    // to. Only `restore()` does this and never `syncRestore()`: a terminal with
    // nothing left to put back is still a terminal being written to, and
    // dropping the guard there would take it off in the window where an `EPIPE`
    // from the write that just happened is still on its way
    detachGuards();
  }

  return {
    colorLevel: opts.colorLevel,

    claimLive(
      onEvict?: () => void,
      above?: (text: string) => void,
      pause?: LiveSuspend
    ): LiveClaim {
      const previous = claim;
      previous?.evict();

      let active = true;
      const it: InternalClaim = {
        above,
        pause,
        get active() {
          return active;
        },
        evict() {
          if (active) {
            active = false;
            onEvict?.();
          }
        },
        release() {
          if (active) {
            active = false;
            // only if still the holder: releasing a claim something else has
            // already taken would hand the region to nobody
            if (claim === it) {
              claim = undefined;
              syncRestore();
            }
          }
        },
      };

      claim = it;
      syncRestore();
      return it;
    },

    get bracketedPaste() {
      return bracketedPaste;
    },

    get closed() {
      return closed;
    },

    disableBracketedPaste(): void {
      if (bracketedPaste) {
        bracketedPaste = false;
        writeMode(DISABLE_PASTE);
        syncRestore();
      }
    },

    disableKeyboardProtocol(): void {
      if (keyboard) {
        keyboard = false;
        syncKeyboard();
        syncRestore();
      }
    },

    disableMouse(): void {
      if (stopMouse()) {
        syncRestore();
      }
    },

    enableBracketedPaste(): boolean {
      if (bracketedPaste || !isTTY) {
        return false;
      }
      bracketedPaste = true;
      attachRestore();
      writeMode(ENABLE_PASTE);
      return true;
    },

    enableKeyboardProtocol(): boolean {
      if (keyboard || !isTTY) {
        return false;
      }
      keyboard = true;
      syncKeyboard();
      return true;
    },

    enableMouse(mouseOpts: { motion?: boolean } = {}): boolean {
      if (mouse || !isTTY) {
        return false;
      }
      mouse = mouseOpts.motion === true ? 'motion' : 'buttons';
      attachRestore();
      writeMode(
        ENABLE_MOUSE_SGR + (mouse === 'motion' ? ENABLE_MOUSE_MOTION : ENABLE_MOUSE_BUTTONS)
      );
      return true;
    },

    enterAltScreen(): boolean {
      if (altScreen || !isTTY) {
        return false;
      }
      altScreen = true;
      attachRestore();
      writeMode(ENTER_ALT_SCREEN);
      // a stack that is empty is what the new screen starts with, so what was asked
      // for is pushed onto it
      syncKeyboard();
      return true;
    },

    get height() {
      return height();
    },

    hideCursor(): boolean {
      if (cursorHidden || !isTTY) {
        return false;
      }
      cursorHidden = true;
      attachRestore();
      writeMode(HIDE_CURSOR);
      return true;
    },

    isTTY,

    get keyboardProtocol() {
      return keyboard;
    },

    leaveAltScreen(): void {
      if (altScreen) {
        // popped while its screen is still the one showing. What was asked for is not
        // pushed onto the screen that comes back -- an app that is ending would write
        // a push and a pop for nothing, and what shows there is a prompt, which reads
        // keys either way -- but a pop that screen was owed is paid now
        const asked = keyboard;
        keyboard = false;
        syncKeyboard();
        keyboard = asked;
        altScreen = false;
        writeMode(LEAVE_ALT_SCREEN);
        if (!keyboard) {
          syncKeyboard();
        }
        syncRestore();
      }
    },

    onResize(fn: (size: { height: number; width: number }) => void): () => void {
      resizeListeners.add(fn);
      syncResize();

      return () => {
        resizeListeners.delete(fn);
        syncResize();
      };
    },

    restore,

    setRawMode(raw: boolean): boolean {
      if (raw === rawMode || !stdin?.isTTY || typeof stdin.setRawMode !== 'function') {
        return false;
      }
      rawMode = raw;
      if (!suspended) {
        stdin.setRawMode(raw);
      }
      syncRestore();
      return true;
    },

    showCursor(): void {
      if (cursorHidden) {
        cursorHidden = false;
        writeMode(SHOW_CURSOR);
        syncRestore();
      }
    },

    stderr,
    stdin,
    stdout,

    get width() {
      return width();
    },

    write(chunk: string): boolean {
      return writeTo(stdout, chunk);
    },

    writeErr(chunk: string): boolean {
      return writeTo(stderr, chunk);
    },

    writeStatus(chunk: string): boolean {
      if (closed) {
        return false;
      }

      const ended = (text: string): string => (text.endsWith('\n') ? text : `${text}\n`);
      // a screen's line is finished before the holder has it, so that every holder
      // writes the same bytes. Anything else is handed on as given
      const line = stderr.isTTY ? crlf(ended(chunk)) : chunk;

      if (claim?.active && claim.above) {
        claim.above(line);
        return true;
      }

      return writeTo(stderr, ended(line));
    },
  };
}

/**
 * The terminal bound to this process's streams.
 *
 * Built on import, which costs nothing: `createTerminal()` reads no size and
 * installs no handler until something asks it to.
 */
export const terminal: Terminal = createTerminal();
