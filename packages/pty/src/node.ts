import type { Backend, Launch } from './spawn.js';
import type { PtyExit } from './types.js';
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

/** Starts a child under node-pty. */
export function spawnNode(launch: Launch, deliver: (data: Uint8Array) => void): Backend {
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
  const encoder = new TextEncoder();
  child.onData((data) => {
    deliver(typeof data === 'string' ? encoder.encode(data) : data);
  });
  const exited = new Promise<PtyExit>((resolve) => {
    // node-pty reports the exit once the terminal's output has been read to its end,
    // so nothing the child wrote is still on its way
    child.onExit((exit) => {
      resolve(nodeExit(exit));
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
    resize(cols, rows) {
      try {
        child.resize(cols, rows);
      } catch {
        // the child ended between the last read and this call, and its terminal with it
      }
    },
    write(data) {
      child.write(data);
    },
  };
}
