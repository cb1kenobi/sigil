/**
 * `@ttylabs/sigil/vt`: a terminal emulator, with nothing but Node's own modules.
 *
 * Bytes a program wrote go in; a grid of cells comes out, with the cursor, the
 * colours, the alternate screen and the scrollback. The other direction is
 * here too: what to write to the program for a key, a paste, a mouse event or
 * a change of focus. The element that draws it is `TerminalView` in
 * `@ttylabs/sigil/components/terminal-view`.
 *
 * ```js
 * import { createEmulator, spawnInEmulator } from '@ttylabs/sigil/vt';
 *
 * const vt = createEmulator({ cols: 100, rows: 30 });
 * const child = spawnInEmulator(vt, 'ls', ['--color=always']);
 * await child.exited;
 * console.log(vt.text().join('\n'));
 * ```
 */
import { a as EmulatorModes, c as MouseTracking, i as EmulatorEvents, l as createEmulator, n as Emulator, o as EmulatorOptions, r as EmulatorCursor, s as MouseEncoding, t as CursorShape, u as Line } from "./emulator-851b449f.mjs";
import { n as Key } from "./keys-fa601273.mjs";
import { t as MouseButton } from "./mouse-9af8819e.mjs";
import { ChildProcess } from "node:child_process";
/**
 * The modes the encoding of a key depends on.
 *
 * `keyboard` is the Kitty keyboard protocol's flags in effect, and a caller
 * that predates it may leave it out, which is none.
 */
type KeyModes = Pick<EmulatorModes, "appCursor"> & Partial<Pick<EmulatorModes, "keyboard">>;
/**
 * Encodes a key for a child.
 *
 * Alt is the usual `ESC` prefix on a character and a modifier parameter on a
 * named key, which is what xterm does and what every program reading a terminal
 * expects.
 *
 * @param key - The key as the router decoded it.
 * @param modes - The emulator's modes: application cursor, and the Kitty keyboard
 *   flags the child pushed.
 * @returns What to write to the child. `''` for a key with no encoding, which is
 *   a key that was never sent to a terminal in the first place, and for a coded key
 *   the router could not name -- a Super combination, a release, the keypad's
 *   Insert -- which is the host's protocol and not one the child asked for.
 */
export declare function encodeKey(key: Key, modes: KeyModes): string;
/**
 * Wraps pasted text for a child.
 *
 * With bracketed paste on, the text goes between `ESC [ 200 ~` and `ESC [ 201 ~`
 * so the program can tell it from typing -- and **the closing marker is cut out
 * of it**, since a paste that carries one would end the bracket early and let
 * whatever follows be read as keys. Without it, a paste is typed: a line break
 * is the CR a terminal sends for Return.
 *
 * @param text - What was pasted.
 * @param modes - The emulator's modes.
 * @returns What to write to the child.
 */
export declare function encodePaste(text: string, modes: Pick<EmulatorModes, "bracketedPaste">): string;
/**
 * What a terminal sends when it gains or loses the focus, for a program that
 * turned on focus reporting.
 *
 * @param focused - Whether it gained the focus.
 * @returns The report.
 */
export declare function encodeFocus(focused: boolean): string;
/** A pointer event for a child, in the terminal's own cells. */
interface MouseReport {
  /** Which button, for a press, a release and motion with one held. */
  readonly button?: MouseButton;
  readonly ctrl?: boolean;
  readonly kind: "move" | "press" | "release" | "wheel";
  readonly meta?: boolean;
  readonly shift?: boolean;
  /** Which way the wheel turned, for `wheel`. */
  readonly wheel?: "down" | "left" | "right" | "up";
  /** The column, zero-based, within the terminal. */
  readonly x: number;
  /** The row, zero-based, within the terminal. */
  readonly y: number;
}
/**
 * Encodes a pointer event for a child, if the child asked to hear it.
 *
 * What a child asked for is `modes.mouse`: `x10` is a press and nothing else,
 * `normal` adds the release and the wheel, `button` adds motion while a button
 * is held, and `any` adds motion with nothing held. How it is written is
 * `modes.mouseEncoding`: SGR's decimals, which have no limit, or the legacy
 * single byte per coordinate. It stops at column 95 here, since a report is text and
 * a byte above 127 is two bytes of it.
 *
 * An extra button's code is past that byte and outside what X10 mode covers, so it
 * is sent in SGR or UTF-8 and otherwise not at all, never as another button.
 *
 * @param report - The event.
 * @param modes - The emulator's modes.
 * @returns What to write to the child, or `undefined` when it did not ask for this
 *   event or cannot be told where it was.
 */
export declare function encodeMouse(report: MouseReport, modes: Pick<EmulatorModes, "mouse" | "mouseEncoding">): string | undefined;
/**
 * What `spawnInEmulator()` takes: where the child runs, its environment, and whether the command
 * is a line for the shell.
 */
interface SpawnInEmulatorOptions {
  /**
   * Whether the command is a line for the platform's shell.
   *
   * `spawn()`'s own option. It is what runs `npm` on Windows, where a `.cmd` is not
   * an executable; elsewhere it is left off.
   */
  shell?: boolean;
  /** Where the child runs. Defaults to the working directory. */
  cwd?: string;
  /**
   * The child's environment, over the defaults below and the parent's own.
   * `undefined` removes a variable.
   */
  env?: Record<string, string | undefined>;
  /**
   * Called with what an emulator listener threw while the child's output was being
   * written to it. Without this the error is an uncaught exception.
   */
  onError?: (error: unknown) => void;
}
/**
 * Hands what a child produced to a function of the app's, and takes what it threw.
 *
 * For a source that calls the app with nobody to catch: a pipe's `data` listener or a
 * terminal's data callback. The error goes to `onError`, and one that `onError` throws is
 * written to stderr with it and sets the exit code. Without `onError` it is thrown again
 * from a microtask, so it is still an uncaught exception, and never through the source
 * that delivered the data: a throw out of a `data` listener stops Bun reading that pipe.
 *
 * @param receive - What to call with the data.
 * @param data - What the child wrote.
 * @param onError - What to call with what `receive` threw.
 * @param what - What the error is in, as the lead of the lines written when `onError` throws.
 */
export declare function deliverFromChild<T>(receive: (data: T) => void, data: T, onError: ((error: unknown) => void) | undefined, what: string): void;
/**
 * Writes what a child produced into an emulator, and takes what a listener threw.
 *
 * For whatever feeds an emulator from a pipe or a terminal, where there is no caller
 * for `write()`'s throw to reach. The write has been applied in full by the time it
 * throws. The error is taken as `deliverFromChild()` takes one.
 *
 * @param emulator - Where the output goes.
 * @param data - What the child wrote.
 * @param onError - What to call with a listener's error.
 */
export declare function writeFromChild(emulator: Emulator, data: Uint8Array | string, onError?: (error: unknown) => void): void;
/** How a child ended. */
interface ChildExit {
  /** Its exit code, or `null` when a signal ended it. */
  readonly code: number | null;
  /** The signal that ended it, or `null`. */
  readonly signal: NodeJS.Signals | null;
}
/** A child running into an emulator. The same four things a pty gives. */
interface EmulatorChild {
  /** The child, for anything else a caller needs of one. */
  readonly process: ChildProcess;
  /**
   * Resolves when the child has ended and what it wrote has been given to the emulator:
   * when its pipes close, or once they have been quiet for a moment after it exits,
   * since a grandchild can hold them open for as long as it likes.
   */
  readonly exited: Promise<ChildExit>;
  /**
   * Ends the child.
   *
   * `SIGHUP`, which is what closing a terminal does and what a pty's `kill()`
   * sends, so swapping the pipes for a pty changes nothing for the program. It goes
   * to the child's whole process group, so a runner a script launched is hung up with
   * it, as closing a pty would. A platform with no signals ends the process the one
   * way it can, which is the child alone: Windows has no group to signal, so what a
   * child started there may outlive it: a grandchild a node child starts without
   * `detached` is ended with it there, and one that is `detached` is not (SIG-833). One
   * that a shell or a native program started is expected to outlive it too, which was
   * not measured. One that keeps writing holds the pipes, and `close` waits for them: a
   * caller that is done with the output calls `child.process.stdout.destroy()` and
   * `child.process.stderr.destroy()`, and the grandchild's next write fails (SIG-1247).
   * `end()` is not enough: it closes only the half the host writes, and the host goes on
   * reading what the grandchild writes.
   */
  kill(): void;
  /**
   * Tells the child the screen is now this size.
   *
   * With pipes there is nothing to tell it with: a size is a property of a
   * terminal, and this child has none. It is sent `SIGWINCH` where there is one,
   * which a program that re-reads `COLUMNS` and `LINES` may act on and one that
   * asks the terminal will fail to. A pty is what makes it true.
   */
  resize(cols: number, rows: number): void;
  /** Writes to the child's stdin: keys, a paste, a terminal's own replies. */
  write(data: string): void;
}
/**
 * Starts a program with its output going to an emulator.
 *
 * What the emulator says back -- a cursor position report, a device report -- is
 * written to the child's stdin, so a program that asks the terminal a question
 * is answered rather than left waiting.
 *
 * @param emulator - Where the child's output goes.
 * @param command - What to run: a name looked up on the child's `PATH`, never in its
 *   working directory, or a path. Not a shell command line, unless `shell` says so, and
 *   then the shell looks its names up as it always does.
 * @param args - Its arguments.
 * @param options - Where it runs and what it sees.
 * @returns The child, as a pty would give it.
 */
export declare function spawnInEmulator(emulator: Emulator, command: string, args?: readonly string[], options?: SpawnInEmulatorOptions): EmulatorChild;
export { type ChildExit, type CursorShape, Emulator, type EmulatorChild, type EmulatorCursor, type EmulatorEvents, type EmulatorModes, type EmulatorOptions, type KeyModes, type Line, type MouseEncoding, type MouseReport, type MouseTracking, type SpawnInEmulatorOptions, createEmulator };