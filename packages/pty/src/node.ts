import type { Backend, Launch } from './spawn.js';
import type { PtyExit } from './types.js';
import { processIsGone } from '@ttylabs/sigil/which';
import { closeSync, constants as fsConstants, openSync, readSync } from 'node:fs';
import { createRequire } from 'node:module';
import { constants } from 'node:os';

/** The part of `@lydell/node-pty`'s child this reads. */
interface NodePtyChild {
  readonly pid: number;
  onData(listener: (data: string | Uint8Array) => void): unknown;
  onExit(listener: (exit: { exitCode: number; signal?: number }) => void): unknown;
  write(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
}

/** The part of a stream this listens to. */
interface Hangup {
  on(event: 'end', listener: () => void): unknown;
  on(event: 'error', listener: (err: unknown) => void): unknown;
}

/** The part of `@lydell/node-pty` this calls. */
interface NodePty {
  spawn(
    file: string,
    // a string is a command line, used as it is: Windows only, which is the only place it is passed
    args: string[] | string,
    options: {
      name: string;
      cols: number;
      rows: number;
      cwd?: string;
      env: Record<string, string>;
      encoding?: null;
    }
  ): NodePtyChild;
}

/**
 * What to do about node-pty not loading, which depends on where this is running.
 *
 * A Node single executable's `require` reaches builtins and nothing else, so nothing
 * installed can fix that one; anywhere else it is a matter of installing it where the app
 * runs. `node:sea` is asked through `require` rather than imported, because Bun has no
 * such module and this file is loaded there too.
 */
function advice(require: NodeJS.Require): string {
  let sea = false;
  try {
    sea = (require('node:sea') as { isSea(): boolean }).isSea();
  } catch {
    // a Node without the module is not a single executable
  }
  return sea
    ? 'A Node single executable cannot carry a native module. Package the app with --runtime bun, whose pty needs nothing installed, or ship what sigil build writes with @ttylabs/pty installed.'
    : 'It is a dependency of @ttylabs/pty, so @ttylabs/pty has to be installed where the app runs: an app built with sigil build lists it in dependencies and keeps it external. Alpine and other musl systems have no build of it.';
}

/** node-pty, once it has been asked for: never under Bun, where it does not work. */
let loaded: NodePty | undefined;

/**
 * Loads `@lydell/node-pty`, synchronously and only when a child is first spawned.
 *
 * Synchronously so that `spawn()` is, as `node:child_process`'s is. Not at import, so that
 * a program running under Bun -- a `bun build --compile` binary included, which has no
 * `node_modules` to find it in -- never reaches for a native module it has no use for.
 */
function nodePty(): NodePty {
  if (loaded === undefined) {
    const require = createRequire(import.meta.url);
    try {
      loaded = require('@lydell/node-pty') as NodePty;
    } catch (e: unknown) {
      throw new Error(
        `A pty under Node needs @lydell/node-pty and its build for ${process.platform}-${process.arch}, which could not be loaded: ${e instanceof Error ? e.message : String(e)}\n${advice(require)}`,
        { cause: e }
      );
    }
  }
  return loaded;
}

/**
 * Whether this Node's libuv gives up on a terminal's output at the first hangup, however
 * much of it is left.
 *
 * libuv 1.51, which Node 22 ships, answers a hangup that arrives with a partial read by
 * ending the stream, and a read from a pty is always partial: the line discipline hands
 * over at most 4,095 bytes at a time. A child that wrote more than that and exited before
 * the host had read it all lost the rest, up to a few kilobytes of it. libuv 1.52, in
 * Node 24, makes that answer only when there is nothing left to read. Only Linux is
 * affected: elsewhere the output is read to its end whatever the hangup says.
 */
export function endsReadAtHangup(uv: string | undefined, platform: string): boolean {
  if (platform !== 'linux' || uv === undefined) {
    return false;
  }
  const [major, minor] = uv.split('.').map(Number);
  // a version that does not read is not one known to be old
  return major === 1 && minor !== undefined && minor < 52;
}

/**
 * Whether the kernel throws away what a child wrote and nobody has read, a moment after
 * the child calls `exit`.
 *
 * macOS does, about 650 ms after: a child that wrote a kilobyte or less and exited while the host was not reading,
 * for that long, lost all of it -- measured with the master read directly, so it is gone
 * before libuv could have been asked. A longer write was not at risk because a macOS
 * terminal holds about a kilobyte, so the child is still waiting for the host to read when
 * the host looks. Linux keeps what was written until it is read.
 */
export function discardsUnreadOutput(platform: string): boolean {
  return platform === 'darwin';
}

/**
 * Opens the terminal's other end in this process, so that the kernel neither hangs the
 * terminal up when the child ends nor discards what is unread. See `endsReadAtHangup()`
 * and `discardsUnreadOutput()`: with it held, the output is read to its end. On Linux
 * node-pty then reports the exit once its own 200 ms wait for the hangup is over, instead
 * of at the hangup; on macOS the exit is as prompt as it was, because a child with unread
 * output is reaped once the host reads. Until then it is still in the kernel's exit path,
 * and a write to it is echoed, as `write()` says.
 *
 * The device is reached through node-pty's `ptsName`, which is not in its types. A name
 * it does not give, or a device that cannot be opened, leaves things as they were.
 * `O_NOCTTY` keeps a process with no terminal of its own from taking this one.
 *
 * @returns What closes it, which is to be called once the exit has been reported, or
 * nothing where it could not be held.
 */
function holdSlave(child: NodePtyChild): (() => void) | undefined {
  const name = (child as { ptsName?: unknown }).ptsName;
  if (typeof name !== 'string' || name === '') {
    return undefined;
  }
  let fd: number;
  try {
    fd = openSync(name, fsConstants.O_RDWR | fsConstants.O_NOCTTY);
  } catch {
    return undefined;
  }
  let held = true;
  return () => {
    // once: a number closed twice may by then be somebody else's
    if (held) {
      held = false;
      try {
        closeSync(fd);
      } catch {
        // already closed
      }
    }
  };
}

/**
 * What the child has already written, taken off the terminal's master side before
 * anything else can reach it.
 *
 * Opening the terminal's other end (`holdSlave()`) after the child has ended throws the
 * unread output away on macOS: a host that was not running between `spawn()` and the
 * open, for as long as a quick child takes to write and exit, found nothing, and node-pty
 * then reported the exit as though there had been none (SIG-1309). So the master is read
 * first, which is a synchronous read of a descriptor node-pty has made non-blocking, and
 * what it holds is what the open can no longer take. A read that would wait, a hangup and
 * anything else that fails all end it: what is still to come is read as it always was.
 *
 * The descriptor is node-pty's `fd`, which is not in its types. It is read here before
 * node-pty's stream has been asked for anything, so nothing is taken from under it.
 */
function drainMaster(child: NodePtyChild): Uint8Array[] {
  const fd = (child as { fd?: unknown }).fd;
  const chunks: Uint8Array[] = [];
  if (typeof fd !== 'number') {
    return chunks;
  }
  // a macOS terminal holds about a kilobyte, so one read is nearly always the lot
  const buffer = Buffer.alloc(4096);
  let total = 0;
  while (total < DRAIN_LIMIT) {
    let read: number;
    try {
      read = readSync(fd, buffer);
    } catch {
      break;
    }
    if (read === 0) {
      break;
    }
    chunks.push(Uint8Array.from(buffer.subarray(0, read)));
    total += read;
  }
  return chunks;
}

/**
 * Watches for the terminal ending by itself, and says afterwards whether it did not.
 *
 * node-pty reports an exit once the terminal has closed, and gives it 200 ms to close
 * after the child has ended before it destroys the stream and reports the exit anyway:
 * a macOS terminal that was flushed, or never read, does not close by itself, so that is
 * how it comes to be reported (SIG-1309). An end that the stream reached on its own is an
 * `end` or an `error`, which a destroyed stream does not emit, and node-pty's stream is
 * its own `_socket`, which is not in its types. One that is not there, or that does not
 * take a listener, is a node-pty this does not know, and says nothing rather than
 * guessing.
 *
 * @returns A function that is true once the exit has been reported with the terminal
 * never having ended by itself, and false when it did or when that cannot be told.
 */
export function watchHangup(child: NodePtyChild): () => boolean {
  const socket = (child as { _socket?: Hangup })._socket;
  if (typeof socket?.on !== 'function') {
    return () => false;
  }
  let ended = false;
  const mark = (): void => {
    ended = true;
  };
  socket.on('end', mark);
  // node-pty's own handler lets `EAGAIN` go by without closing, so it is not an end either
  socket.on('error', (err) => {
    if (!String((err as { code?: unknown } | undefined)?.code).includes('EAGAIN')) {
      mark();
    }
  });
  return () => !ended;
}

/** The most `drainMaster()` takes: a bound on a loop that a child writing as fast as it is read could keep going. */
const DRAIN_LIMIT = 1 << 20;

/**
 * How long a pid is waited for where node-pty names it after the spawn, which is Windows.
 * It arrives with ConPTY's connection, 22 to 64 ms after the spawn on CI; the bound is node-pty's
 * own for a connection that never completes, which it reports as an exit of its own.
 */
const PID_WAIT_MS = 5000;

/** How often the pid is asked for, while it is waited for. */
const PID_POLL_MS = 5;

/**
 * Resolves with the child's pid once node-pty has it, or `undefined` if the child ends
 * first or the bound passes.
 *
 * node-pty on Windows learns it when ConPTY's output pipe connects, which is after
 * `spawn()` has returned, and says so through nothing public: its `pid` is a plain
 * property that is `0` until then. So it is asked for until it is named.
 */
export function pidOf(
  child: Pick<NodePtyChild, 'pid'>,
  exited: Promise<unknown>
): Promise<number | undefined> {
  if (child.pid !== 0) {
    return Promise.resolve(child.pid);
  }
  return new Promise((resolve) => {
    const settle = (): void => {
      clearInterval(poll);
      clearTimeout(bound);
      resolve(child.pid || undefined);
    };
    const poll = setInterval(() => {
      if (child.pid !== 0) {
        settle();
      }
    }, PID_POLL_MS);
    const bound = setTimeout(settle, PID_WAIT_MS);
    void exited.then(settle);
  });
}

/** A signal's name from its number, as `ChildProcess` reports one. */
function signalName(signal: number): NodeJS.Signals | null {
  for (const [name, value] of Object.entries(constants.signals)) {
    if (value === signal) {
      return name as NodeJS.Signals;
    }
  }
  return null;
}

/** Turns what node-pty says about an exit into what `ChildProcess` would have said. */
export function nodeExit(exit: { exitCode: number; signal?: number }): PtyExit {
  if (process.platform === 'win32') {
    // a Windows exit code is a DWORD, which Node's own child reports unsigned and
    // node-pty reports signed: `0xC000013A` from a `kill()` arrives as -1073741510
    return { code: exit.exitCode >>> 0, signal: null };
  }
  if (exit.signal !== undefined && exit.signal !== 0) {
    return { code: null, signal: signalName(exit.signal) };
  }
  return { code: exit.exitCode, signal: null };
}

/**
 * Starts a child under node-pty.
 *
 * @param launch - What to run, and where and at what size.
 * @param deliver - Called with everything the child writes.
 * @param afterSpawn - Called with the child's pid (which Windows learns later, so 0 there) once it has been started and before this has done
 * anything about its terminal. It is a seam for a test, which blocks in it as a host the
 * scheduler took away at the one moment that matters would have been blocked.
 */
export function spawnNode(
  launch: Launch,
  deliver: (data: Uint8Array) => void,
  afterSpawn?: (pid: number) => void
): Backend {
  const windows = process.platform === 'win32';
  const child = nodePty().spawn(
    launch.command,
    launch.verbatim ? launch.args.join(' ') : [...launch.args],
    {
      cols: launch.cols,
      cwd: launch.cwd,
      // bytes, so that nothing here decodes a chunk that may end inside a character.
      // Windows has strings only and says so if asked otherwise
      ...(windows ? {} : { encoding: null }),
      env: launch.env,
      name: launch.env.TERM ?? 'xterm-256color',
      rows: launch.rows,
    }
  );
  if (windows) {
    // node-pty writes a key to ConPTY's input pipe through a socket of its own with no
    // `error` listener, and once the child has gone that write fails with `EAGAIN`: an
    // uncaught exception, from a key typed in the second before the exit is reported,
    // which on CI happened at the pace of typing. A key for a child that
    // has gone has nowhere to go, so the failure is dropped. The socket is reached through
    // node-pty's own fields, which the pinned version has; the exit-window test in
    // spawn.test.ts is what fails, on Windows, if a release moves them
    const input = (child as unknown as { _agent?: { inSocket?: NodeJS.EventEmitter } })._agent
      ?.inSocket;
    input?.on('error', () => {});
  }
  afterSpawn?.(child.pid);
  // read before the terminal is held, for what a late hold would throw away: see
  // `drainMaster()`. It is delivered in front of the first thing the event loop reports, a
  // chunk or the exit, or at the end of the loop's first turn if that comes sooner: never
  // before the loop turns, which is when output was always first delivered, so a listener
  // added at any point before then still sees all of it, in order. The turn is the half that
  // is easy to leave out. A child that writes once and then waits -- a prompt, `ready` and
  // nothing more until it is spoken to -- has nothing more for node-pty to report, so the
  // output the drain took was held for an event that never came and the screen stayed
  // empty: `drive.test.ts` waited 30 s on a macOS runner for a line the child had written
  let early = discardsUnreadOutput(process.platform) ? drainMaster(child) : [];
  const flushEarly = (): void => {
    const chunks = early;
    early = [];
    for (const chunk of chunks) {
      deliver(chunk);
    }
  };
  if (early.length > 0) {
    setImmediate(flushEarly);
  }
  // opened before anything is read, which is before the hangup of a child that has already
  // ended can be seen on Linux: the kernel asks whether the terminal is hung up when it is
  // polled
  const release =
    endsReadAtHangup(process.versions.uv, process.platform) ||
    discardsUnreadOutput(process.platform)
      ? holdSlave(child)
      : undefined;
  const neverClosed = discardsUnreadOutput(process.platform) ? watchHangup(child) : () => false;
  const encoder = new TextEncoder();
  child.onData((data) => {
    flushEarly();
    deliver(typeof data === 'string' ? encoder.encode(data) : data);
  });
  const exited = new Promise<PtyExit>((resolve) => {
    // node-pty reports the exit once the terminal's output has been read to its end,
    // so nothing the child wrote is still on its way
    child.onExit((exit) => {
      flushEarly();
      release?.();
      resolve(neverClosed() ? { ...nodeExit(exit), outputMayBeIncomplete: true } : nodeExit(exit));
      if (windows) {
        // node-pty on Windows closes nothing when a child ends by itself: the pseudoconsole
        // stays open and the worker thread that reads it keeps running, so a process that
        // ran a child there could never exit. A kill is what closes them both, and it ends
        // whatever the child left running on its console, as the close does elsewhere
        try {
          child.kill();
        } catch {
          // already closed
        }
      }
    });
  });
  return {
    exited,
    kill(signal) {
      // node-pty on Windows refuses any signal at all
      if (windows) {
        child.kill();
      } else {
        child.kill(signal);
      }
    },
    // read when asked: on Windows node-pty learns it only once the child has started,
    // which is after `spawn()` has returned
    get pid() {
      return child.pid;
    },
    started: windows ? pidOf(child, exited) : Promise.resolve(child.pid),
    resize(cols, rows) {
      try {
        child.resize(cols, rows);
      } catch {
        // the child ended between the last read and this call, and its terminal with it
      }
    },
    write(data) {
      // a terminal outlives its child until the host has read the hangup -- held open here
      // on Linux under Node 22 and on macOS, and for as long as the read takes to arrive
      // anywhere else -- and its line discipline is still there, and echoes what is
      // written to it back as though the child had written it: a key typed as the child
      // ends has nowhere to go. So it is dropped, whichever Node this is. Windows has no
      // line discipline to echo and drops what fails above. The child is asked about only
      // at a write, and a write in the moment between its end and this question is
      // echoed. On macOS that moment lasts as long as the host did not read, since a child
      // with unread output is still in the kernel's exit path and `kill(pid, 0)` succeeds
      if (!windows && processIsGone(child.pid)) {
        return;
      }
      child.write(data);
    },
  };
}
