/**
 * Testing an app built with sigil.
 *
 * Four answers to four problems, each of which this repository worked out for
 * its own suite and none of which is derivable from outside it:
 *
 * - `runCommand()` runs a schema through the **real** `main()` and hands back
 *   the exit code, stdout, stderr and the parsed values. A reimplementation
 *   would be a second answer to what a parse means.
 * - `runOnTerminal()` runs a whole program in a child whose streams claim to be
 *   a terminal, because **a test runner's streams are pipes** -- so a suite that
 *   never spawns one is green and silent about everything a terminal changes.
 *   With `stdin: true` the handle it returns types into the child (`press()`,
 *   `paste()`) and waits for its screen (`waitFor()`).
 * - `createTestTerminal()` is a terminal and a keyboard in-process, which is how
 *   a prompt is driven with no pty, and `Screen` is the model its frames are
 *   replayed against, because a canvas frame is a diff and the bytes alone say
 *   nothing about what is on screen. `frame()` is its clock: it paints the
 *   frame an app owes now, instead of the test waiting for it.
 * - `resetEffects()` stops every effect the default scope still holds and says how
 *   many it stopped: that scope is shared by every test in a file, and an effect a
 *   component made outlives its case and reports into the next.
 *
 * It is a subpath of the runtime rather than a package of its own, and the
 * reason is the one `sigil add` already records: an app depends on
 * `@ttylabs/sigil` at an exact version, so helpers that ship beside it always
 * match the `main()` they run and the `Terminal` they fake. A separate package
 * on its own version line could be a release ahead of the runtime under test,
 * which for `runCommand()` would mean running a `main()` that is not the app's.
 *
 * Nothing here is on the root entry's import graph, which is measured: importing
 * `@ttylabs/sigil` costs what it always did, and this is loaded only by a module
 * that asks for it.
 */
import { i as AppOptions, q as ParseState, rt as RunResult } from "./types-72169566.mjs";
import { t as App } from "./app-bba16f28.mjs";
import { a as Renderer } from "./index-38605496.mjs";
import { t as Ansi } from "./index-ec0da135.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { PassThrough } from "node:stream";
/** What a run came to. */
interface RanCommand {
  /**
   * The values the parse produced, which is what a command's `run()` reads.
   *
   * `{}` when the parse never got far enough to produce any -- a schema that
   * will not initialize, a working directory that is gone. `state` being
   * `undefined` is how to tell that from a parse that produced nothing.
   */
  readonly argv: Record<string, unknown>;
  /**
   * The exit code the run would have left behind: `process.exitCode` after
   * `main()`, or `0` where it set none.
   */
  readonly code: number;
  /** Everything written to stderr, which is where a handled error goes. */
  readonly err: string;
  /**
   * The error, after the `beforeError` hooks have had it.
   *
   * The object rather than the rendered message, so a test can ask whether it
   * was the right *kind* of failure rather than matching prose that is
   * translated. `undefined` for a run that did not fail, and for one whose
   * `settings.errorHandler` is `false` -- that one rethrows, and this rethrows
   * with it. Also `undefined` for a run whose `hooks` `parse()` refuses: the
   * wrap leaves such a schema alone, so no hook of its own is there to report
   * through, and `err` and `code` carry the refusal.
   */
  readonly error: unknown;
  /** Everything written to stdout: help, `--version`, and the command's own. */
  readonly out: string;
  /**
   * What `main()` resolved with: `{ ok: true, value }` with the command's own value,
   * `value` being `undefined` where it returned nothing or no command ran, and
   * `{ ok: false, error }` after a handled error. `error` there is the same object as
   * {@link RanCommand.error}, except for a run whose `hooks` `parse()` refuses: nothing
   * reports that one through a hook, so `RanCommand.error` is `undefined` and this holds it.
   */
  readonly result: RunResult;
  /** The parse state, where the parse got far enough to produce one. */
  readonly state: ParseState | undefined;
}
/**
 * Runs `main()` and reports what a user would have seen.
 *
 * The options are `main()`'s own, unchanged: a second shape for "how to run this
 * app" would be a second thing to keep in agreement with `AppOptions`, and the
 * point of this helper is that the app under test is configured the way it is in
 * its own bin.
 *
 * `argv` is the one worth passing every time. `main()` falls back to
 * `process.argv.slice(2)`, which under a test runner is the runner's own
 * arguments -- so a run that left it out would parse `--reporter=dot`.
 *
 * `importModule` is the one a test passes and a bin never does. `main()` imports
 * a command module with node's own `import()`, which cannot load a `.tsx` or
 * `.jsx` component the command imports; `(url) => import(url)`, written in the
 * test file, is the runner's import instead, and vitest compiles JSX (SIG-431).
 *
 * @param opts - What to run, as `main()` takes it.
 * @returns What it wrote, how it exited, and what it parsed.
 * @throws Whatever `main()` throws, which is only ever the error a
 *   `settings.errorHandler` of `false` asked to be given back.
 */
export declare function runCommand(opts?: AppOptions): Promise<RanCommand>;
/**
 * Stops every effect the default scope still holds, and says how many it stopped.
 *
 * The default scope is one per process, shared by every test in a file, and it has
 * no list to read. An effect a test made and kept the stop of can be stopped by the
 * test; one made inside a component, or by a helper the test never saw, cannot --
 * and it outlives its case and reports into the next one. Call this in `afterEach()`
 * and that case's leftovers are gone.
 *
 * **It reports by returning**, so a leak is visible rather than silently cleared:
 * `expect(resetEffects()).toBe(0)` is "this case left nothing running". Nothing is
 * written to a stream, since a test may be capturing them.
 *
 * - Last made is stopped first, and each goes through its own disposer, so its
 *   cleanup runs. A cleanup that throws does not stop the other effects: they are all
 *   stopped, and an `AggregateError` of what was thrown follows. (A throw from a
 *   cleanup of an effect made inside another's body ends that effect's teardown there,
 *   as its own stop function does, and what is left under it keeps running.)
 * - A scope that gave up on a cycle, or on a chain of flushes, settles once its
 *   effects are gone. The scheduler and the error handler are not touched; put those
 *   back with `setScheduler()` and `setErrorHandler()`, which return what they replaced.
 * - Safe to call from inside a flush: an effect stopped there does not run again.
 * - Only the default scope. A scope made with `createEffects()` is the caller's to stop.
 *
 * @returns How many top-level effects were stopped. An effect made inside another's
 * body goes with it and is not counted.
 */
export declare function resetEffects(): number;
/**
 * Something that has a frame loop to paint: the app `runApp()` returns, or the
 * renderer `render()` does.
 */
type Framed = Pick<App, "running" | "view"> | Pick<Renderer, "frame" | "mounted">;
/**
 * Lets what was sent land, and paints the frame it asked for.
 *
 * ## Why a test needs it
 *
 * A frame is drawn on the renderer's clock, about thirty a second, and not once
 * per key -- so a key leaves the screen as it was until the next tick. So does
 * anything an `onMount` wrote: the first paint is synchronous and so is the
 * mount, but a signal written in it is a signal write like any other and lands in
 * the frame after. A test that wants to read what a key did used to wait for the
 * clock, with a timer sized by guessing, which is a test that is slow when it is
 * right and wrong under load.
 *
 * ## What it does, and why it forces the frame
 *
 * It paints one **now** through `Renderer.frame()`, which settles the signal
 * graph and paints whatever it dirtied "whatever the pacing says". Waiting for
 * the clock would be the same answer arrived at slowly, and an awaitable that
 * resolved on the *next* frame would hang for a program that has nothing dirty
 * and so never schedules one. It turns the loop over by hand, which is the
 * deterministic reading of "the screen after this key".
 *
 * The turn of the event loop before it is `press()`'s own and for its reason: a
 * key reaches a handler through a promise chain, and the frame has to see what
 * the handler wrote. Once is what a key costs; a handler that does async work of
 * its own -- a sampler that resolves later -- is `await frame(app)` again.
 *
 * A program that has gone, or never started, is a no-op rather than a throw: the
 * last thing a test does is often to ask for the screen after a quit key, and
 * "the app is gone" is the answer it is about to read.
 *
 * This is for an app in the same process. A **spawned** program paints on its
 * own clock and the only thing the parent sees is bytes, so that is
 * `waitFor()` on the handle `runOnTerminal()` returns.
 *
 * @param app - The app, or the renderer.
 * @returns Settled, with the frame on the screen.
 */
export declare function frame(app: Framed): Promise<void>;
/**
 * A terminal screen to replay output against, with scrollback, a viewport and a cursor, so a test
 * asserts what a user would see.
 */
export declare class Screen {
  #private;
  column: number;
  /** Whether the cursor is hidden, so a test can assert who put it back. */
  cursorHidden: boolean;
  row: number;
  /** Whether the alternate buffer is in front. */
  alternate: boolean;
  /**
   * Which mouse reporting modes are on, as the program has left them.
   *
   * `buttons` is button-event tracking (`ESC[?1002h`, what `mouse: true` asks
   * for), `motion` is any-event tracking (`ESC[?1003h`, `{ motion: true }`), and
   * `sgr` is the encoding the reports come back in (`ESC[?1006h`). Each is the
   * state a terminal would be in now, so a program that handed the mouse back has
   * all three `false`, the way `alternate` is `false` once it left the alternate
   * screen. A fresh object on every read: holding one does not follow the screen.
   */
  get mouse(): {
    buttons: boolean;
    motion: boolean;
    sgr: boolean;
  };
  /**
   * Whether the last graphic write filled the final column.
   *
   * A terminal writing the last column of a row does not advance past it -- it
   * arms a wrap instead and stays put, and the next graphic character is what
   * moves down. Any cursor movement disarms it. Modelled because a full-width
   * canvas writes that column on every frame, and a model that walked the
   * cursor off the edge would disagree with the row the backend is tracking.
   */
  wrapPending: boolean;
  /**
   * What OSC 52 put on each selection, and in the order it arrived.
   *
   * Modelled rather than swallowed with the rest of the control strings, because
   * a clipboard write is the one OSC a test has a reason to assert and because
   * the payload is base64: decoding it here is what makes the model say what the
   * *user* would get rather than what the sequence looked like. A real terminal
   * may refuse the write -- several do by default, and tmux needs
   * `set -g set-clipboard on` -- which is exactly the half only
   * `terminal-probe.mjs --clipboard` can settle, so this models a terminal that
   * honours it.
   */
  clipboard: {
    selection: string;
    text: string;
  }[];
  /**
   * The cell of the most recent write made with reverse video in effect.
   *
   * The one piece of styling this model keeps, and it is kept because one thing
   * on screen *is* styling and nothing else: a prompt's caret is reverse video
   * over a cluster, so a model that holds characters alone cannot see it at all
   * -- the cell under the caret holds the same character either way. The
   * alternative is a second cursor tracker written inside a test, which is a
   * second model of the thing this one is for.
   *
   * The *most recent* rather than a list, because what a test asks is where the
   * caret is now: a frame repaints, and the caret is the last thing painted in
   * the one tree that draws one. A plain write to the recorded cell clears it,
   * since a cell cannot be both -- but a frame that draws **no** caret anywhere
   * leaves the last one in place, because this model has no notion of a frame to
   * hang a reset on. A test asking whether a caret went away reads the bytes for
   * `ESC[7m` instead.
   *
   * It is the **lead's** cell for a wide cluster, which is the rule a caret
   * already follows: it marks a cluster, and a cluster is where its lead is.
   */
  lastInverse: {
    column: number;
    row: number;
  } | undefined;
  /** Columns. */
  width: number;
  /** Rows in the viewport, which is what scrolls. */
  height: number;
  constructor(width: number, height: number);
  /** The viewport, trailing spaces trimmed, as a test wants to read it. */
  get viewport(): string[];
  /** Everything the main buffer has held: what scrolled off, then the viewport. */
  get log(): string[];
  /** The log with the blank rows below the last written one dropped. */
  get written(): string[];
  /**
   * What one cell holds, which is the only way to ask about a wide cluster.
   *
   * A row read as a string says what the user sees and cannot say which column a
   * cluster starts in -- so the claim "this cluster took two columns" is a claim
   * about a lead and the empty string beside it, and that is what this answers.
   * `''` is the far half of a wide cluster, as in `CellBuffer`.
   *
   * @param column - The column.
   * @param row - The row, counted from the top of the viewport.
   * @returns The cluster, or `undefined` off the screen.
   */
  cellAt(column: number, row: number): string | undefined;
  /**
   * Resizes, the way a terminal does when its window changes.
   *
   * Rows are padded or truncated. The viewport **grows** at the bottom and
   * **shrinks from the top**, which is what a terminal does -- so the cursor and
   * the recorded caret are moved up with the content rather than left at an
   * index it moved out from under. The sentence this replaces said it grows or
   * shrinks from the bottom, which was half true and was the half that let the
   * cursor drift. A real terminal rewraps, which is precisely the thing a backend
   * cannot predict and why a resize throws the old frame away rather than
   * diffing against it -- so modelling the rewrap would be modelling something
   * nothing is allowed to rely on.
   *
   * @param width - The new width.
   * @param height - The new height.
   */
  resize(width: number, height: number): void;
  /**
   * Applies a chunk of output, from wherever the cursor already is.
   *
   * A sequence split across two calls is **held** rather than refused, which is
   * what a terminal does: `write('\u001b')` then `write('[H')` is one cursor
   * move, and before this the first call threw `unparsed escape`. It matters
   * because a caller replaying captured output chunks it wherever the pipe did.
   * What is still refused is a *complete* sequence this has no answer for --
   * that is the diagnostic, and the one worth keeping.
   *
   * @param output - The bytes.
   */
  write(output: string): void;
}
/** A TTY write stream over a `Screen`, with a way to resize it from a test. */
interface ScreenStream {
  columns: number;
  isTTY: true;
  on(event: string, fn: (...args: unknown[]) => void): ScreenStream;
  removeListener(event: string, fn: (...args: unknown[]) => void): ScreenStream;
  /** Resizes the screen and tells whoever is listening, as a TTY does. */
  resize(width: number, height: number): void;
  rows: number;
  write(chunk: string): boolean;
}
/**
 * A terminal-shaped object over a `Screen`, for `createTerminal({ stdout })`.
 *
 * @param screen - The screen to write into.
 * @returns The stream, plus the resize hook a terminal listens for.
 */
export declare function screenStream(screen: Screen): ScreenStream;
/** Which of the child's output streams a run can fake. */
type FakeableStream = "stderr" | "stdout";
/** What to run, and what the child should believe about its streams. */
interface TerminalRunOptions {
  /** Arguments, after the module. */
  readonly argv?: readonly string[];
  /**
   * What colour level to force, or `false` for none at all.
   *
   * Omitted, the child detects from `TERM` -- which is `xterm-256color` when
   * anything claims to be a terminal and unset otherwise, so the default is
   * level 2 on a terminal and level 0 on a pipe. A number is `FORCE_COLOR` and
   * `false` is `NO_COLOR`, which outranks everything including a real terminal.
   */
  readonly color?: 0 | 1 | 2 | 3 | false;
  /** The width to report, through `COLUMNS` and the faked `columns`. Defaults to 80. */
  readonly columns?: number;
  /** The working directory. Defaults to the parent's. */
  readonly cwd?: string;
  /** Environment on top of the sanitised copy of the parent's. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The module to run. Exactly one of this and `source`. */
  readonly run?: string;
  /** The rows to report. Defaults to 24. */
  readonly rows?: number;
  /** An ES module to run inline. Exactly one of this and `run`. */
  readonly source?: string;
  /**
   * Whether stdin is a terminal the handle can type into. Defaults to `false`.
   *
   * Independent of `tty`, which is about the output. Off, stdin is `/dev/null`
   * and ends at once, as it always was. On, it is a pipe held open that claims
   * `isTTY` and accepts `setRawMode()`, and `press()` and `paste()` on the
   * handle write to it.
   */
  readonly stdin?: boolean;
  /** How long to wait before killing it. Defaults to 30 seconds. */
  readonly timeout?: number;
  /**
   * Which streams claim to be a terminal. `true` is both, `false` is neither.
   *
   * Defaults to `true`, because a terminal is what this is for -- and `false`
   * is the control a differential needs, since the interesting assertion is
   * usually that the two forms differ in the right way rather than that either
   * one is a particular string.
   */
  readonly tty?: boolean | readonly FakeableStream[];
}
/** What a run came to. */
interface RanOnTerminal {
  /** Its exit code, or `null` when a signal ended it. */
  readonly code: number | null;
  /** Everything it wrote to stderr. */
  readonly err: string;
  /** Everything it wrote to stdout. */
  readonly out: string;
  /** The signal that ended it, if one did. */
  readonly signal: NodeJS.Signals | null;
}
/** A run in progress: the promise of what it came to, and a way to type into it. */
interface TerminalRun extends Promise<RanOnTerminal> {
  /**
   * Stops the child, and settles the run with the signal that ended it.
   *
   * @param signal - Defaults to `SIGTERM`.
   */
  kill(signal?: NodeJS.Signals): void;
  /** The main buffer's lines so far, trailing blank rows dropped. As on `createTestTerminal()`. */
  readonly lines: string[];
  /** Everything it has written to stdout so far. */
  readonly output: string;
  /**
   * Sends a bracketed paste, which is not the same as typing the text.
   *
   * @param text - What was pasted.
   * @returns Settled once the bytes are on the pipe.
   * @throws Rejects if the run was not given `stdin: true`, if the program has gone,
   *   or with the spawn error if it never started.
   */
  paste(text: string): Promise<void>;
  /**
   * Writes each argument to the child's stdin, in order.
   *
   * The same vocabulary as `createTestTerminal().press()` -- `KEYS`, `ctrl()`
   * and `alt()` are what it takes -- with one difference that is a pipe's and not
   * this function's: **order is promised and read boundaries are not**. A kernel
   * is free to hand the child two writes as one read, so `press(KEYS.up, KEYS.enter)`
   * is two keys in that order and `press('chris')` is five characters, but
   * whether the program sees one read or several is not something a pipe can say.
   * Nothing a prompt or the key router does depends on it, and `paste()` is the
   * distinction that is observable.
   *
   * It resolves when the bytes are on the pipe, not when the program has drawn
   * what they caused. That is `waitFor()`, because the program paints on its own
   * clock and this process only ever sees bytes.
   *
   * @param chunks - The reads, in order.
   * @returns Settled once the last is on the pipe.
   * @throws Rejects if the run was not given `stdin: true`, if the program has gone,
   *   or with the spawn error if it never started.
   */
  press(...chunks: string[]): Promise<void>;
  /**
   * The child's stdout replayed against a screen model, as it is now.
   *
   * The same `Screen` `createTestTerminal()` has, sized to `columns` and `rows`,
   * because a full-screen frame is a diff and the bytes alone say nothing about
   * what is showing.
   */
  readonly screen: Screen;
  /** The viewport row by row, blank rows included. As on `createTestTerminal()`. */
  readonly viewport: string[];
  /**
   * Resolves when the screen shows `what`, and rejects if it never does.
   *
   * Looks at the viewport and at the main buffer, so a full-screen app's frame
   * and an inline one's log both count. A string is matched as text, a regular
   * expression against the rows joined by newlines, always from the start of them,
   * so a `g` or `y` pattern can be reused (`y` still matches only at the very
   * start). Already showing, it resolves
   * at once.
   *
   * Rejects, with the screen in the message, when the program exits first or
   * `timeout` passes -- a wait that cannot succeed has to say so rather than hold
   * the suite until the run's own timeout. Cleared either way, so a wait leaves no
   * timer behind.
   *
   * @param what - Text, or a pattern.
   * @param opts - `timeout` in milliseconds, 5 seconds by default.
   * @returns Settled once it is there.
   */
  waitFor(what: string | RegExp, opts?: {
    readonly timeout?: number;
  }): Promise<void>;
}
/**
 * Runs a module in a child whose streams claim to be a terminal.
 *
 * What it returns is a promise of what the run came to, so `await
 * runOnTerminal(...)` is what it always was, with the means to talk to the
 * child while it is still running: `press()`, `paste()`, `waitFor()` and the
 * screen. A full-screen program is driven by keys over time and ends when it is
 * told to, so the handle has to exist before the promise settles.
 *
 * Every refusal is a rejection. This is not an `async` function any more,
 * because an `async` function returns a promise and not a handle -- and the rule
 * that was written for it is *why* it was one: a function that returns a promise
 * and sometimes throws synchronously is one a caller has to guard twice. So a
 * refusal comes back as a rejected handle, and its methods reject with the same
 * error.
 *
 * It never throws. A refusal -- neither or both of `run` and `source`, a size
 * that is not a count -- is a rejected handle, and so is a run that had to be
 * killed for taking longer than `timeout` or never started (a `cwd` that is not
 * there). The rejection reaches whoever asked: `await run` gets it, and so does a
 * `waitFor()`, `press()` or `paste()` that was pending, with the spawn error
 * itself rather than "the program exited". Once a method has delivered a
 * rejection the run is marked handled, so a test that fails at a wait and never
 * reaches `await run` does not get the same error again as an unhandled
 * rejection after it. What it cannot do is end a child a failed test walked away
 * from: a test that can fail between starting a run and awaiting it ends the
 * child in a `finally` with `kill()`.
 *
 * @param opts - What to run and what to fake.
 * @returns A promise of what it wrote and how it ended, with a way to type into
 *   it. Rejected, never thrown, for everything above.
 */
export declare function runOnTerminal(opts: TerminalRunOptions): TerminalRun;
/**
 * A terminal a test can drive: a screen to read, and a way to press keys.
 *
 * ## Why a prompt needs this and not a pty
 *
 * Node has no pty and this package has no dependency to add one. What a prompt
 * actually reads about its terminal is `isTTY` on both ends -- `run()` rejects
 * outright when either is not one, which is `PromptError`'s whole purpose -- and
 * what it reads *from* it is bytes on an `InputStream`. Both of those are
 * satisfiable by objects, so a prompt is drivable in-process with no pty, no
 * child and no real clock, and `press()` is how.
 *
 * ## Why the frames are replayed rather than read
 *
 * A component draws through a canvas, and a canvas frame is a **diff against
 * the frame before it** -- so the last thing written is a handful of changed
 * cells with cursor movements between them, and asserting on it says nothing
 * about what is on screen. The bytes are replayed against `Screen` instead,
 * which answers the question a test means: after these frames, what is the user
 * looking at.
 *
 * ## The two details nobody guesses
 *
 * `proc` is a stub rather than `process`. A terminal installs `exit` and signal
 * handlers and puts an `EPIPE` guard on each stream it writes to, and a suite
 * builds a great many terminals -- which is how `live.test.ts` came to leave
 * eleven listeners on the *real* `process.stderr` and trip node's leak warning
 * over streams those tests never meant to touch.
 *
 * `ansi` is level 0 by default, so what a test reads is the text rather than the
 * styling. `Screen` keeps characters and not colour, bar the one attribute
 * something on screen is made of rather than merely wearing -- see
 * `Screen.lastInverse` -- so a claim about *colour* belongs in a run on
 * `runOnTerminal()`, where a real styler writes real sequences a test can read.
 */
/** A `data` listener's stream, as a real `PassThrough` rather than something shaped like one. */
interface TestInput extends PassThrough {
  isTTY: boolean;
  /** Whether raw mode is on, so a test can assert who put it back. */
  rawMode: boolean;
  setRawMode(mode: boolean): TestInput;
}
/** A terminal, a screen, and the keyboard. */
interface TestTerminal {
  /** A styler, at `level` -- 0 by default, so a frame reads as text. */
  readonly ansi: Ansi;
  /**
   * Everything the main buffer has held, trailing blank rows dropped.
   *
   * The **main** buffer, which is what is on screen until something switches to
   * the alternate one -- after that, `viewport` is what is showing and this is
   * the log behind it. Which is the distinction a full-screen app makes and the
   * reason both are here.
   *
   * This is the one to reach for. There is deliberately no `frame`: the
   * harness this grew out of had one meaning "the last row anything was drawn
   * on", which is the whole of a one-line component and is a trap for anything
   * taller -- `frame` on a three-row list answers its last row. `lines.at(-1)`
   * is that, spelled so nobody misreads it.
   */
  readonly lines: string[];
  /** Every byte written, for the few claims that really are bytes. */
  readonly output: string;
  /**
   * Sends a bracketed paste, which is not the same as typing the text.
   *
   * A terminal brackets a paste so that an application can tell content from
   * keystrokes, and the prompts read the markers: a newline inside a paste is
   * part of the value where a typed Enter submits. A test that wrote the text
   * bare would be testing the other thing.
   *
   * @param text - What was pasted.
   * @returns Settled, so the next assertion sees the frame it caused.
   */
  paste(text: string): Promise<void>;
  /**
   * Sends each argument as one read, letting what is listening act on it.
   *
   * One argument is one chunk, which is the distinction that matters: a
   * terminal delivers a keystroke as its own read and a paste as one read
   * holding many characters, and a prompt treats them differently. So
   * `press(KEYS.up, KEYS.enter)` is two keystrokes and `press('chris')` is one
   * read of five characters.
   *
   * The one key this cannot settle is a lone `KEYS.escape`: there is no byte
   * that tells Escape from the start of an Alt chord, so the router *holds* it
   * for `ESCAPE_TIMEOUT` and no number of turns of the event loop will make it
   * a key. Press it with `pressEscape()`, which waits for the router to decide,
   * or advance the clock, or press something after it -- see `alt()`.
   *
   * @param chunks - The reads, in order.
   * @returns Settled, so the next assertion sees the frames they caused.
   */
  press(...chunks: string[]): Promise<void>;
  /**
   * Hears a throw from one of the router's own timers, which `press()` cannot.
   *
   * A throw from a key handler comes back through the `write()` that delivered
   * the key, so `press()` rejects with it. The router also acts from timers --
   * the hold on a lone Escape, a key sequence's deadline, a paste that never
   * ended -- and a throw from one of those has no call to come back through, and
   * is an uncaught exception unless something is listening here. Where a router
   * has no `onError`, that is what this is for; where it has one, the throw is
   * the router's and goes there.
   *
   * A component's own timer is heard here too where it calls something the app
   * gave it and was built over this terminal: the toast's `onClose`, the clock's
   * `now`, and the decrypt's `now`, `random` and `onDone` (SIG-642).
   *
   * With no handler registered nothing changes: the throw is uncaught, as it is
   * in an app. Register one before advancing the clock, or waiting out the
   * timeout, and assert on what it was handed.
   *
   * @param handler - Called with what the timer's callback threw.
   * @returns A function that takes the handler off again.
   */
  onTimerError(handler: (error: unknown) => void): () => void;
  /** Resizes the screen and tells the terminal, as a window change does. */
  resize(width: number, height: number): void;
  /** The screen model, for the viewport, the cursor and the clipboard. */
  readonly screen: Screen;
  /** Stdin, for anything `press()` does not cover. */
  readonly stdin: TestInput;
  /** The terminal to hand a component. */
  readonly terminal: Terminal;
  /** The viewport row by row, blank rows included. */
  readonly viewport: string[];
}
/** How to build one. */
interface TestTerminalOptions {
  /**
   * The colour level the styler reports. Defaults to 0.
   *
   * Raising it changes what a component *writes* and not what `Screen` can be
   * asked: the model keeps characters. It is here for a test that reads
   * `output` for a sequence.
   *
   * It is the terminal's own level, so `render()` and `runApp()` read it from the
   * `terminal` they are given and a test says it once; a `colorLevel` named on
   * either still wins.
   */
  readonly colorLevel?: 0 | 1 | 2 | 3;
  /** Columns. Defaults to 40, which is narrow enough to see wrapping. */
  readonly columns?: number;
  /** The environment the terminal detects from. Defaults to none at all. */
  readonly env?: Record<string, string | undefined>;
  /** Whether stdin claims to be a terminal. Defaults to `isTTY`. */
  readonly inputTTY?: boolean;
  /** Whether the output claims to be a terminal. Defaults to `true`. */
  readonly isTTY?: boolean;
  /** Rows. Defaults to 8. */
  readonly rows?: number;
}
/** The keys `KEYS` names, as a union so that a misspelling is a type error. */
type TestKeyName = "backspace" | "delete" | "down" | "end" | "enter" | "escape" | "home" | "left" | "pageDown" | "pageUp" | "right" | "shiftTab" | "space" | "tab" | "up";
/**
 * The keys a terminal sends, by name.
 *
 * Written down because the bytes are not guessable and getting one wrong is a
 * test that passes while pressing nothing: an unrecognised CSI decodes to a key
 * whose name is its own sequence, and a prompt types nothing for it. The names
 * are a union rather than a `Record<string, string>` for the same reason --
 * `KEYS.pagedown` would otherwise be `undefined`, and pressing `undefined` is a
 * read of the word.
 *
 * Frozen, because it is exported and a caller that wrote to it would change what
 * every test in the process presses.
 *
 * `shiftTab` is the one shifted key here, and that is not an omission: the
 * legacy encoding has no spelling for shift with a plain character -- Shift-A
 * arrives as `A` with no flag -- so there is nothing for the others to be.
 */
export declare const KEYS: { readonly [K in TestKeyName]: string; };
/**
 * A letter held with Ctrl, as a terminal sends it.
 *
 * `Ctrl-A` is byte 1 and the alphabet runs from there, which is why this is
 * arithmetic rather than a table: the sixteen a prompt reads are no more
 * special than the ten it does not.
 *
 * @param letter - One ASCII letter, in either case.
 * @returns The byte the terminal sends.
 * @throws If it is not a letter, because there is no byte to send.
 */
export declare function ctrl(letter: string): string;
/**
 * A key held with Alt, which a terminal sends as `ESC` and then the key.
 *
 * Which is why a lone Escape costs `ESCAPE_TIMEOUT` before it is a key: there is
 * no byte that distinguishes the two, so the router waits to find out whether
 * something follows. A test pressing `KEYS.escape` has to let that timer fire,
 * and `press()` does not -- advance the clock, or press something after it.
 *
 * @param key - The key held, as a character or one of `KEYS`.
 * @returns The bytes.
 */
export declare function alt(key: string): string;
/**
 * Lets pending work settle, so what was sent has been acted on.
 *
 * `setImmediate` rather than a chain of resolved promises, and the difference is
 * observable rather than belt-and-braces. The stream here is a `PassThrough`,
 * which emits `data` synchronously from `write()`, so the keys *have* arrived --
 * what has not finished is everything downstream of them. A prompt queues each
 * key through a promise chain and a `validate` may be async, so a fixed number
 * of microtask turns stops part way through: measured, an `await
 * Promise.resolve()` twice leaves the validator's message off the screen where a
 * `setImmediate`, which drains every pending microtask before it runs, puts it
 * there. It is also what `helpers.ts` already uses, and two spellings of one
 * idea is how the two come to disagree.
 *
 * @param times - How many turns to take.
 * @returns Settled.
 */
export declare function tick(times?: number): Promise<void>;
/**
 * Waits until no router reading this terminal holds a key it is still waiting on.
 *
 * A lone Escape is held for `ESCAPE_TIMEOUT` on a real timer, in case it is the
 * start of a longer key, and a test that sleeps a fixed span past that is asking a
 * loaded machine to run two timers in order within a margin: the sleep returns
 * before the router has decided, and the assertion reads a screen the Escape has
 * not reached (SIG-695). This asks the router itself, so there is no margin to
 * lose -- it returns when the key has been decided, however long that took, and
 * not before.
 *
 * It waits on **real** timers. Under `vi.useFakeTimers()` the hold never ends by
 * itself, so advance the clock instead; this throws after three seconds
 * rather than waiting for the test's own timeout to say nothing. It takes no
 * account of a handler's own asynchronous work, beyond the turns of the loop
 * `tick()` gives, and a terminal no router reads from returns at once.
 *
 * Only a router built over a stream that carries the fixture's record of them can
 *   be waited for, which is the stream of a `createTestTerminal()`: a router over
 *   any other stream is not asked, and this returns as though nothing were held.
 *
 * @param term - The terminal the keys were pressed on.
 * @param timeout - How many milliseconds to wait for the router. Three thousand
 *   unless given, or where it is not a positive number.
 * @returns Settled, so the next assertion sees what the key did.
 * @throws If a router still holds a key after that long.
 */
export declare function settleKeys(term: {
  readonly stdin: object;
}, timeout?: number): Promise<void>;
/**
 * Presses a lone Escape and waits for the router to decide it is one.
 *
 * `press(KEYS.escape)` cannot: there is no byte that tells Escape from the start
 * of an Alt chord, so the router holds it for `ESCAPE_TIMEOUT` before it is a key.
 * This is that press followed by `settleKeys()`, which is what a test asserting on
 * what the Escape did needs, and which -- unlike a sleep past the timeout -- cannot
 * read the screen early on a slow machine, or pass over an Escape that was never
 * applied. See `settleKeys()` for what it does not wait on.
 *
 * @param term - The terminal to press it on.
 * @returns Settled, so the next assertion sees what the Escape did.
 */
export declare function pressEscape(term: Pick<TestTerminal, "press"> & {
  readonly stdin: object;
}): Promise<void>;
/**
 * Builds a terminal over a screen model, with a keyboard.
 *
 * @param opts - The size, the colour level, and whether either end is a terminal.
 * @returns The fixture.
 */
export declare function createTestTerminal(opts?: TestTerminalOptions): TestTerminal;
export type { FakeableStream, Framed, RanCommand, RanOnTerminal, ScreenStream, TerminalRun, TerminalRunOptions, TestInput, TestKeyName, TestTerminal, TestTerminalOptions };