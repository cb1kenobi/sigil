import type { ChildExit } from '@ttylabs/sigil/vt';

/** How a child under a pty ended: the same shape `spawnInEmulator()` over pipes reports. */
export type PtyExit = ChildExit;

/** What `spawn()` takes: the size of the terminal, where the child runs, and what it sees. */
export interface PtyOptions {
  /** The terminal's width in cells. Defaults to 80. */
  cols?: number;
  /** The terminal's height in cells. Defaults to 24. */
  rows?: number;
  /** Where the child runs. Defaults to the working directory. */
  cwd?: string;
  /**
   * The child's environment, over the parent's own. `undefined` removes a variable.
   *
   * `TERM` is `xterm-256color` unless this names one, and is never removed: node-pty
   * sets one whatever it is given, so both runtimes keep it. `COLUMNS` and `LINES` are
   * dropped from what is inherited: the size is the terminal's to say, and a stale
   * pair in the environment outranks it for a program that reads them first.
   */
  env?: Record<string, string | undefined>;
  /**
   * On Windows, hands `args` over as they are, joined with spaces, rather than quoting
   * each one for the C runtime. Ignored elsewhere. Node's `spawn()` option of the same
   * name, and for the same use: a line for `cmd.exe /d /s /c`, which the caller has
   * quoted for `cmd.exe` and which ordinary quoting would mangle by putting a backslash
   * before each `"` in it.
   */
  windowsVerbatimArguments?: boolean;
}

/** A child running under a pseudo-terminal of its own. */
export interface Pty {
  /**
   * The child's process id, which is also its process group and its session, or
   * `undefined` while it is not known: never `0`, which `process.kill()` reads as the
   * caller's own process group. It is known as soon as `spawn()` returns everywhere but
   * under Node on Windows, where node-pty learns it once the child has started, a moment
   * later. Await `started` rather than reading this in that moment.
   */
  readonly pid: number | undefined;
  /**
   * Resolves with the child's `pid` once it is known, which is at once wherever it is
   * known at `spawn()`. Resolves with `undefined` if the child ended before it was
   * named, or if it still had not been after five seconds, so that a
   * caller that awaits it is never left waiting on a child that cannot say.
   */
  readonly started: Promise<number | undefined>;
  /** The terminal's width in cells, as last set. */
  readonly cols: number;
  /** The terminal's height in cells, as last set. */
  readonly rows: number;
  /**
   * Resolves once the child has ended, after the last of what it wrote has been
   * handed to every `onData` listener. On Windows that is about a second after
   * the child itself has gone, because ConPTY's output is drained first.
   */
  readonly exited: Promise<PtyExit>;
  /**
   * Listens for what the child writes to its terminal, as bytes.
   *
   * Always bytes, on both runtimes and every platform: a chunk may end inside a
   * multi-byte character, so text is read through one streaming `TextDecoder`
   * rather than by decoding each chunk on its own.
   *
   * @param listener - Called with each chunk.
   * @returns A function that stops it.
   */
  onData(listener: (data: Uint8Array) => void): () => void;
  /**
   * Writes to the terminal, which is what typing at it does: keys, a paste, a
   * terminal's own replies. Ignored once the child has ended.
   */
  write(data: string | Uint8Array): void;
  /**
   * Gives the terminal a new size, which the child is told about by `SIGWINCH`
   * where there is one. A size below one cell is one cell. Ignored once the child
   * has ended.
   */
  resize(cols: number, rows: number): void;
  /**
   * Signals the child: `SIGHUP` unless told otherwise, which is what closing a
   * terminal sends and what the child's foreground group is sent in turn when it
   * ends. Windows has no signals, so the child is ended and the signal is not
   * passed on. Ignored once the child has ended.
   */
  kill(signal?: NodeJS.Signals): void;
}
