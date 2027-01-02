/**
 * Captured console output: a bounded ring of lines, and the patch that fills it.
 *
 * Split out of the debug overlay (SIG-310) because `runApp()` captures the
 * console by default now and the overlay is a scroll box, a pane and a stats
 * line that an app which never opens it must not carry. The overlay re-exports
 * everything here, so `@ttylabs/sigil/components` is the surface it always was;
 * what moved is which module a runner that only wants the ring has to load.
 * Imports nothing of the renderer, the element tree or the stylesheet.
 */
/**
 * Which console method produced a line.
 *
 * `trace` is not patched and is captured all the same: Node's `trace()` builds
 * its stack and hands it to `this.error()`, which is the patched one, so the
 * stack arrives as `error` lines -- one per frame. So do `table()`, `group()`,
 * `time*()`, `count()` and `assert()`, which end in `log` or `warn`. `dir()` and
 * `dirxml()` are the two that do not route through the public methods and write
 * through Node's own writer, so they are patched (as `log`) and nothing else is.
 */
type LogLevel = "debug" | "error" | "info" | "log" | "warn";
/** A console method the capture replaces: a level, or one of the two that bypass them. */
type Method = LogLevel | "dir" | "dirxml";
/** One captured line. */
interface LogEntry {
  /** When it was pushed, from the ring's clock. */
  at: number;
  /** Which console method it came through. */
  level: LogLevel;
  /**
   * A monotonic counter, so a reader can tell what it has already seen.
   *
   * Carried on the entry rather than derived from a position, because a `clear()`
   * leaves the positions meaning something different while the sequence numbers
   * go on meaning exactly what they did.
   */
  seq: number;
  /** The formatted text. One line: a multi-line write becomes several entries. */
  text: string;
}
/**
 * A bounded buffer of captured lines.
 *
 * **A ring rather than the unbounded buffer the full-screen backend keeps**, and
 * the reasoning inverts between the two rather than being inconsistent. That one
 * is unbounded because a cap that silently drops the start of a log is its own
 * trap -- that log is for *keeping*, and it is flushed to the main screen where
 * its reader is. This is for *watching*: the last few hundred lines are the ones
 * anybody reads off a pane, and an unbounded one behind a live overlay is a leak
 * for the life of the process.
 *
 * **And it is not a signal**, which is the ticket's own first loop hazard
 * answered rather than worked around. A signal write notifies, and a
 * notification reaches the renderer's scheduler -- so pushing a line would ask
 * for a frame, from inside whatever effect did the logging. What reads it is
 * `Renderer.onFrame()`, which is a frame that was already happening.
 */
interface LogRing {
  /** The entry at a position, oldest first, or `undefined` past the end. */
  at(index: number): LogEntry | undefined;
  /** How many lines it holds at most. */
  readonly capacity: number;
  /** Drops everything, which counts as a change. */
  clear(): void;
  /** How many lines have fallen off the front since it was built. */
  readonly dropped: number;
  /** Every line it holds, oldest first. A copy. */
  entries(): readonly LogEntry[];
  /**
   * Pushes one write, split into a line per newline.
   *
   * Split because the pane draws one row per entry at a fixed height, so a write
   * holding a newline would be one row with two lines in it -- which overflows
   * its slot. A write that is only whitespace is still a line: a blank line in a
   * log is something somebody printed.
   *
   * @param level - Which console method.
   * @param text - The formatted text.
   */
  push(level: LogLevel, text: string): void;
  /** How many lines it holds. */
  readonly size: number;
  /**
   * How many times it has changed: a push of a line, or a `clear()`.
   *
   * What a reader compares to find out whether it has anything to do, which is
   * why a `clear()` counts. Not "how many lines have ever been pushed" -- that
   * is each entry's own `seq`, and a counter that answered both questions would
   * answer one of them wrongly the first time anything was cleared.
   */
  readonly version: number;
}
interface LogRingOptions {
  /** How many lines to hold. Defaults to 500. A floor of one. */
  capacity?: number;
  /** Where `LogEntry.at` comes from. Defaults to `Date.now`. */
  now?: () => number;
  /**
   * Called with each line once it is in the ring, in order.
   *
   * What lets a ring be a destination and a pass-through at once: `runApp()` in
   * inline mode writes every captured line above the live region the moment it
   * arrives, and keeps the ring for `app.logs` besides (SIG-310). A write that
   * wraps the ring is called once per line it split into, after the line has
   * pushed an older one out if it had to. Not a signal and not a way to ask for a
   * frame -- see `LogRing` -- and a throw from it propagates to whoever called
   * `console.log()`, which is where a broken sink should be heard.
   */
  onPush?: (entry: LogEntry) => void;
}
/**
 * Builds a ring.
 *
 * @param opts - The capacity and the clock.
 * @returns The ring.
 */
declare function createLogRing(opts?: LogRingOptions): LogRing;
/** What `captureConsole()` hands back. */
interface ConsoleCapture {
  /**
   * Whether **this** call was the one that replaced the console methods.
   *
   * `false` where a capture was already installed, which is the rule
   * `hideCursor()`, `setRawMode()` and `enableBracketedPaste()` already keep:
   * put back what *you* attached, and say whether there was anything to put
   * back. A second capture is a no-op reporting `false` rather than an error,
   * because two live overlays in one process is a thing that can happen and is
   * not a failure -- the first one's ring is the one being filled.
   */
  readonly installed: boolean;
  /**
   * Puts back what this call replaced.
   *
   * Idempotent, and a no-op for a capture that did not install. A method whose
   * current value is no longer the one this installed is **left alone**: that is
   * somebody else's patch over ours, and "put back what you attached" taken
   * literally means not removing a patch we did not attach.
   *
   * What that leaves behind is an orphan, and it is inherent rather than a hole:
   * their patch is holding *ours* as its original, so when they restore, our
   * patch is live with nobody left holding the real method -- and the other
   * answer, writing our original over theirs, breaks their restore instead.
   * Two parties patching one global without coordinating cannot both be put
   * back, so what this does is say so rather than report a success it did not
   * have. The latch is freed either way, because holding it would let one
   * foreign patch refuse every later capture for the life of the process.
   *
   * @returns Whether the console is back. `false` for a capture that did not
   *   install, for a call made once it already was, and for one that found a
   *   method somebody else had patched over -- which stays **retryable**, so a
   *   later call made after they restore puts that one back and answers `true`.
   */
  restore(): boolean;
}
interface CaptureOptions {
  /**
   * The console to patch. Defaults to the global one.
   *
   * A parameter so that a test can exercise the patching without the suite's own
   * reporter losing its console, which is the same seam `ReportStream` is in the
   * toolchain. A capture installed on an object of its own is still exclusive of
   * a capture installed on the global one, for the reason the latch records.
   */
  console?: Partial<Record<Method, (...args: unknown[]) => void>>;
}
/**
 * Replaces the console methods with ones that push into a ring.
 *
 * Nothing is forwarded to the real console, and that is the feature rather than
 * an omission: forwarding into a full-screen backend's held buffer is exactly
 * the failure this exists for, and forwarding past it to the raw stream would
 * write into the alternate screen the renderer is diffing. The ring is the
 * destination. Anything that has to reach a file has `DEBUG` and `src/debug/`,
 * which is a different feature wearing the same hat.
 *
 * **`runApp()` calls this for you** and owns the pairing (SIG-310): it installs
 * one into a ring of its own, exposes it as `app.logs`, and puts the console back
 * on every way out. An app that installs its own before `runApp()` gets this one's
 * `installed: false` answer from the runner, which then leaves it alone -- the
 * patch is global, so one of the two owns it.
 *
 * @param ring - Where the lines go.
 * @param opts - The console to patch.
 * @returns Whether this call installed, and how to put it back.
 */
declare function captureConsole(ring: LogRing, opts?: CaptureOptions): ConsoleCapture;
export { LogRing as a, createLogRing as c, LogLevel as i, ConsoleCapture as n, LogRingOptions as o, LogEntry as r, captureConsole as s, CaptureOptions as t };