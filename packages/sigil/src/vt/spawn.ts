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

import { handOver } from '../signals/effect.js';
import { raiseSignal, removeSignalListener } from '../util/held-signal.js';
import { whichSync } from '../which.js';
import type { Emulator } from './emulator.js';
import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { basename, join, parse } from 'node:path';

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

/** The signals that end a host, and so the ones a child's group has to be taken down on. */
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/** The process groups of children that have been started and whose pipes have not all closed. */
const groups = new Set<number>();

/** Takes the hooks off the process again; set while there is a group to take down. */
let detach: (() => void) | undefined;

/** Sends `SIGHUP` to every group still held, as a terminal closing would. */
function hangUpAll(): void {
  for (const pid of groups) {
    try {
      process.kill(-pid, 'SIGHUP');
    } catch {
      // a group with nobody left in it is what this is for
    }
  }
}

/**
 * Holds a child's group, and takes it down with the host where the host ends by itself.
 *
 * A child that leads a group of its own is no longer in the host's terminal's
 * foreground group or its session, so a Ctrl-C, a hung-up terminal or a `kill`
 * that reaches the host stops reaching the child -- which is a process left
 * running with nobody to read it. The `exit` event covers a host that ends by
 * `process.exit()` or by running out of work. A signal that ends a host with no
 * listener never raises it, so `SIGINT`, `SIGTERM` and `SIGHUP` are heard too, and
 * stand down the way `createTerminal()`'s do: a listener replaces the default
 * action, so once the groups are taken down this one is removed and the signal is
 * raised again if nothing else is listening to it -- as it is where one arrives as the
 * last child's pipes close, for which `removeSignalListener()` leaves a listener behind for two
 * turns of the loop. What none of it can reach is
 * `SIGKILL`, or a host that crashes outright: the group lives on. The hooks are on
 * the process only while there is a group to take down.
 */
function hold(pid: number): void {
  groups.add(pid);
  if (detach !== undefined) {
    return;
  }
  const handlers = new Map<NodeJS.Signals, () => void>();
  const stop = (): void => {
    process.removeListener('exit', hangUpAll);
    for (const [signal, handler] of handlers) {
      removeSignalListener(signal, handler);
    }
    detach = undefined;
  };
  process.on('exit', hangUpAll);
  for (const signal of SIGNALS) {
    const handler = (): void => {
      hangUpAll();
      groups.clear();
      stop();
      raiseSignal(signal);
    };
    handlers.set(signal, handler);
    process.on(signal, handler);
  }
  detach = stop;
}

/** Lets go of a group whose pipes have all closed, and of the process's hooks when none is left. */
function release(pid: number): void {
  groups.delete(pid);
  if (groups.size === 0) {
    detach?.();
  }
}

/** How long a child that has exited is given for its pipes to close before it is reported. */
const DRAIN_MS = 250;

/** The longest a child that has exited is waited for while its pipes keep producing output. */
const DRAIN_CAP_MS = 2000;

/**
 * How long after the first read that finds the cap past the reads wait for the timer before
 * they end the wait themselves.
 *
 * A loop that is working reaches the cap's timer, and its yield, within a turn of the first
 * such read, and a host that was stalled wakes to its timer first and then reads what is
 * waiting on both pipes. One whose reads starve its timers and its immediates -- Bun's, and
 * Node's too for a pipe that is never empty -- never reaches them, and this is the bound for
 * that one.
 */
const STARVED_MS = 500;

/**
 * What `spawnInEmulator()` takes: where the child runs, its environment, and whether the command
 * is a line for the shell.
 */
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
export function deliverFromChild<T>(
  receive: (data: T) => void,
  data: T,
  onError: ((error: unknown) => void) | undefined,
  what: string
): void {
  try {
    receive(data);
  } catch (error) {
    if (onError === undefined) {
      queueMicrotask(() => {
        throw error;
      });
    } else {
      handOver(onError, error, what);
    }
  }
}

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
export function writeFromChild(
  emulator: Emulator,
  data: Uint8Array | string,
  onError?: (error: unknown) => void
): void {
  deliverFromChild((bytes) => emulator.write(bytes), data, onError, 'Error in emulator');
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
 * What to start for a command that is not a shell line: the file a bare name is on the
 * child's `PATH`, never one in its working directory, or `undefined` when there is none.
 * On Windows the working directory is otherwise looked in first, so a `git.exe` in a
 * cloned repository would be the one run.
 */
function programFor(
  command: string,
  env: Record<string, string | undefined>,
  cwd: string | undefined
): string | undefined {
  // a path names its file and is not looked up; the empty string is Node's to refuse
  if (command === '' || basename(command) !== command) {
    return command;
  }
  const windows = process.platform === 'win32';
  // of two spellings, Node hands a Windows child the first in sorted order
  const key = windows
    ? Object.keys(env)
        .sort()
        .find((name) => name.toUpperCase() === 'PATH')
    : 'PATH';
  const path = key === undefined ? undefined : env[key];
  // a POSIX child with no PATH is searched for in the system's default, which has no
  // relative entry. A Windows one is searched for on the parent's, as `which` does
  if (path === undefined && !windows) {
    return command;
  }
  // `.com` and `.exe` are all Node's own search tries, and a `.cmd` found ahead of an
  // `.exe` is one it refuses to start
  return whichSync(command, { cwd, excludeCwd: true, path, pathExt: '.COM;.EXE' });
}

/**
 * A directory there is none of, under a root: a `TMPDIR` that is a file or is too long would
 * make `spawn()` throw.
 */
function missingDirectory(): string {
  return join(parse(process.execPath).root, `sigil-none-${randomUUID()}`);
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

  const program = options.shell ? command : programFor(command, env, options.cwd);
  const settings = {
    // the name as it was given, not the path it was found at
    argv0: options.shell ? undefined : command,
    shell: options.shell,
    env: env as NodeJS.ProcessEnv,
    // a group of its own, on a platform that has them, so `kill()` can reach what the
    // child started; it is a session of its own too, which is what `hold()` is for
    detached: process.platform !== 'win32',
    windowsHide: true,
  };
  // a name that was not found is spawned in a directory there is none of, which fails as
  // Node fails a missing program, on every platform, and can start nothing
  const child = spawn(program ?? command, [...args], {
    ...settings,
    cwd: program === undefined ? missingDirectory() : options.cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  /** The child's process group, which may have members until every pipe it held has closed. */
  const pid = process.platform !== 'win32' ? child.pid : undefined;
  if (pid !== undefined) {
    hold(pid);
    child.once('close', () => release(pid));
  }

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
  /** Told by each read, so a pipe that never goes quiet can end the wait that no timer will. */
  let overdue: (() => void) | undefined;
  // each pipe is decoded on its own: they share an emulator and not a byte stream, so
  // a character half-written to one must not be finished by what the other sends
  for (const stream of [child.stdout, child.stderr]) {
    const map = newlines();
    const decoder = new TextDecoder();
    stream?.on('data', (chunk: Uint8Array) => {
      writeFromChild(emulator, decoder.decode(map(chunk), { stream: true }), options.onError);
      overdue?.();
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
    /** When a read first found the cap past, or 0 before one did. */
    let lateAt = 0;
    let finished = false;
    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      clearTimeout(grace);
      // nothing is waiting on the grace any more, which is also what tells a yield that is
      // still on its way that `close` got there first
      grace = undefined;
      reading = undefined;
      overdue = undefined;
      finished = true;
      stopReplying();
      resolve(ended ?? { code, signal });
    };
    const giveUp = (): void => {
      // the pipes are given up: what the grandchild writes from here on still
      // reaches the screen, unless the read that ended the wait closed them, but no longer
      // keeps this process alive for it
      for (const stream of [child.stdout, child.stderr, child.stdin]) {
        (stream as { unref?: () => void } | null)?.unref?.();
      }
      finish(ended?.code ?? null, ended?.signal ?? null);
    };
    // Node reads in the poll phase, which is between the timers and the first immediate;
    // Bun was measured to run the first immediate before it reads and the second after, so
    // there are two, which costs Node one more turn of a loop that has nothing waiting
    const yieldToPipes = (then: () => void): void => {
      setImmediate(() => setImmediate(then));
    };
    const settle = (): void => {
      clearTimeout(grace);
      const left = Math.min(DRAIN_MS, exitedAt + DRAIN_CAP_MS - Date.now());
      const timer = setTimeout(
        () => {
          // a loop that was held past the grace wakes to its timers before it polls its
          // pipes, so what was written meanwhile may be waiting unread. Yielding lets
          // the loop reach its pipes, and a read there starts the grace again, which is
          // what `grace === timer` asks about
          if (exitedAt + DRAIN_CAP_MS - Date.now() <= 0) {
            // the cap is the bound, and a pipe that never goes quiet would find something
            // to read at every yield, so there is one last yield here -- a host stalled
            // past the cap woke to its timers first as well -- and then it is given up
            // whatever the yield found. What was read meanwhile is on the screen. A read in
            // the yield may start the grace again, and it does no harm: the give-up below
            // is not conditional on one
            yieldToPipes(() => {
              if (!finished) {
                giveUp();
              }
            });
            return;
          }
          yieldToPipes(() => {
            if (grace === timer) {
              giveUp();
            }
          });
        },
        Math.max(0, left)
      );
      grace = timer;
      timer.unref();
    };
    child.on('error', (error) => {
      writeFromChild(emulator, `${error.message}\r\n`, options.onError);
      ended = { code: null, signal: null };
    });
    child.once('exit', (code, signal) => {
      ended = { code, signal };
      exitedAt = Date.now();
      reading = settle;
      // Bun reads a pipe that keeps producing in a loop that serves neither a timer nor an
      // immediate, and does not run what `await exited` is waiting to do until the reads
      // stop: measured at 5 to 44 s after the cap on 1.4.4. So a read that finds the cap
      // `STARVED_MS` past the first read that found it so, with nothing having ended the wait, ends it itself and closes the
      // pipes, which is what lets the loop get to the rest. They are closed and not paused: a
      // paused pipe never reads its end, so `close` never comes and the group and the
      // process's hooks are never let go. What the grandchild writes from here on is not
      // shown, and it may find its pipe closed; that is what a bound that does not depend on
      // reading costs. A loop that gets to its timer ends the wait there and this is not reached,
      // and a pipe that is never empty gets here under Node as well
      overdue = () => {
        const now = Date.now();
        if (now < exitedAt + DRAIN_CAP_MS) {
          return;
        }
        // not the first late read: a host that was stalled past the cap reads a chunk of one
        // pipe before the other's, and the timer's yield is what delivers the rest
        lateAt ||= now;
        if (now - lateAt >= STARVED_MS) {
          giveUp();
          child.stdout?.destroy();
          child.stderr?.destroy();
        }
      };
      settle();
    });
    child.once('close', finish);
  });

  return {
    exited,
    kill() {
      // a child that was never started has no pid, and Node 22, and 24 as far as 24.18,
      // signal the host's own process group for one that is asked before the failure is reported
      if (child.pid === undefined) {
        return;
      }
      if (process.platform === 'win32') {
        child.kill();
        return;
      }
      if (pid !== undefined && groups.has(pid)) {
        try {
          process.kill(-pid, 'SIGHUP');
          return;
        } catch {
          // nobody is left in it, or it is not ours to signal: the child is all there is
        }
      }
      child.kill('SIGHUP');
    },
    process: child,
    resize() {
      if (process.platform !== 'win32' && child.pid !== undefined && child.exitCode === null) {
        child.kill('SIGWINCH');
      }
    },
    write,
  };
}
