/**
 * Running a program and showing its output in an emulator, over pipes.
 *
 * Node has no pseudo-terminal and `@ttylabs/sigil` takes no dependency to get
 * one, so this is the version that needs nothing: the child's stdout and stderr
 * are the emulator's input, and what the person types is its stdin. The child
 * sees pipes, reads `isTTY` as false and may well decline to draw -- which is why
 * the environment asks politely (`TERM`, `COLORTERM`, `FORCE_COLOR`, `COLUMNS` and
 * `LINES`) and why the programs this suits are the ones that draw anyway: build
 * tools, test runners, anything with a `--color=always`. A shell, an editor or
 * `top` needs the pty `@ttylabs/pty` is for (SIG-336), which gives a child a
 * terminal of its own and implements the same four-method surface this returns.
 *
 * ```js
 * const vt = createEmulator({ cols: 80, rows: 24 });
 * const child = spawnInEmulator(vt, 'npm', ['test']);
 * await child.exited;
 * ```
 */

import type { Emulator } from './emulator.js';
import { type ChildProcess, spawn } from 'node:child_process';

/**
 * A function that turns each bare line feed in a stream into a carriage return and a line feed.
 *
 * What a terminal's line discipline does to a program's output (`ONLCR`) and a
 * pipe does not: a program prints `a\nb\n` and a tty makes it `a\r\nb\r\n`. An
 * emulator is only the display, so fed the pipe's bytes it draws a staircase --
 * each line starting where the last one ended. A line feed that already has its
 * carriage return is left alone, including across two reads.
 */
function newlines(): (chunk: Uint8Array) => Uint8Array {
  /** Whether the last byte of the previous read was a carriage return. */
  let afterReturn = false;
  return (chunk) => {
    const start = afterReturn;
    let previous = start;
    let extra = 0;
    for (const byte of chunk) {
      if (byte === 0x0a && !previous) {
        extra++;
      }
      previous = byte === 0x0d;
    }
    afterReturn = previous;
    if (extra === 0) {
      return chunk;
    }
    const out = new Uint8Array(chunk.length + extra);
    let at = 0;
    previous = start;
    for (const byte of chunk) {
      if (byte === 0x0a && !previous) {
        out[at++] = 0x0d;
      }
      out[at++] = byte;
      previous = byte === 0x0d;
    }
    return out;
  };
}

/** How long a child that has exited is given for its pipes to close before it is reported. */
const DRAIN_MS = 250;

/** The longest a child that has exited is waited for while its pipes keep producing output. */
const DRAIN_CAP_MS = 2000;

export interface SpawnInEmulatorOptions {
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
}

/** How a child ended. */
export interface ChildExit {
  /** Its exit code, or `null` when a signal ended it. */
  readonly code: number | null;
  /** The signal that ended it, or `null`. */
  readonly signal: NodeJS.Signals | null;
}

/** A child running into an emulator. The same four things a pty gives. */
export interface EmulatorChild {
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
   * sends, so swapping the pipes for a pty changes nothing for the program. A
   * platform with no signals ends the process the one way it can. It reaches the
   * child and not what the child started: closing a pty ends the whole session and
   * closing a pipe does not, so a runner a script launched is left running.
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
 * @param command - What to run. Not a shell command line: `spawn()`'s own rule.
 * @param args - Its arguments.
 * @param options - Where it runs and what it sees.
 * @returns The child, as a pty would give it.
 */
export function spawnInEmulator(
  emulator: Emulator,
  command: string,
  args: readonly string[] = [],
  options: SpawnInEmulatorOptions = {}
): EmulatorChild {
  const env: Record<string, string | undefined> = {
    ...process.env,
    COLORTERM: 'truecolor',
    COLUMNS: String(emulator.cols),
    FORCE_COLOR: '3',
    LINES: String(emulator.rows),
    TERM: 'xterm-256color',
    ...options.env,
  };
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) {
      delete env[name];
    }
  }

  const child = spawn(command, [...args], {
    cwd: options.cwd,
    shell: options.shell,
    env: env as NodeJS.ProcessEnv,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const write = (data: string): void => {
    if (child.stdin?.writable) {
      child.stdin.write(data);
    }
  };
  // a child that closes its stdin before we write to it is not an error in the
  // app, and an unhandled `EPIPE` on the stream is what would make it one
  child.stdin?.on('error', () => {});

  // two pipes into one screen have no order between them, which is the one thing
  // a pty gives that this cannot: the interleaving is whatever the kernel read first
  /** Told by each read of a pipe, so a child that has exited is not reported mid-output. */
  let reading: (() => void) | undefined;
  // each pipe is decoded on its own: they share an emulator and not a byte stream, so
  // a character half-written to one must not be finished by what the other sends
  for (const stream of [child.stdout, child.stderr]) {
    const map = newlines();
    const decoder = new TextDecoder();
    stream?.on('data', (chunk: Uint8Array) => {
      emulator.write(decoder.decode(map(chunk), { stream: true }));
      reading?.();
    });
  }
  const stopReplying = emulator.on('reply', write);

  const exited = new Promise<ChildExit>((resolve) => {
    let ended: ChildExit | undefined;
    // `close` rather than `exit`: it comes after both pipes have drained, so the
    // last of what the child wrote is on the screen before anyone is told it ended.
    // But a grandchild that inherited the pipes holds them open after the child is
    // gone -- `npm test` leaves a runner behind -- so a child that has exited is
    // waited for until its pipes have been quiet for a moment, or for a few seconds
    // at the most, and then reported
    let grace: ReturnType<typeof setTimeout> | undefined;
    let exitedAt = 0;
    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      clearTimeout(grace);
      reading = undefined;
      stopReplying();
      resolve(ended ?? { code, signal });
    };
    const settle = (): void => {
      clearTimeout(grace);
      const left = Math.min(DRAIN_MS, exitedAt + DRAIN_CAP_MS - Date.now());
      grace = setTimeout(
        () => {
          // the pipes are given up: what the grandchild writes from here on still
          // reaches the screen, but no longer keeps this process alive for it
          for (const stream of [child.stdout, child.stderr, child.stdin]) {
            (stream as { unref?: () => void } | null)?.unref?.();
          }
          finish(ended?.code ?? null, ended?.signal ?? null);
        },
        Math.max(0, left)
      );
      grace.unref();
    };
    child.on('error', (error) => {
      emulator.write(`${error.message}\r\n`);
      ended = { code: null, signal: null };
      // a child that never started has no pipes to close and no `close` to come
      if (child.pid === undefined) {
        finish(null, null);
      }
    });
    child.once('exit', (code, signal) => {
      ended = { code, signal };
      exitedAt = Date.now();
      reading = settle;
      settle();
    });
    child.once('close', finish);
  });

  return {
    exited,
    kill() {
      if (process.platform === 'win32') {
        child.kill();
      } else {
        child.kill('SIGHUP');
      }
    },
    process: child,
    resize() {
      if (process.platform !== 'win32' && child.exitCode === null) {
        child.kill('SIGWINCH');
      }
    },
    write,
  };
}
