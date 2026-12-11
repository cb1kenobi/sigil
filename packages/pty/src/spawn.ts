import { spawnBun } from './bun.js';
import { spawnNode } from './node.js';
import type { Pty, PtyExit, PtyOptions } from './types.js';
import { whichSync } from '@ttylabs/sigil/which';
import { statSync } from 'node:fs';

/** What a backend is handed: everything `spawn()` settled before choosing one. */
export interface Launch {
  readonly command: string;
  readonly args: readonly string[];
  readonly cols: number;
  readonly rows: number;
  readonly cwd: string | undefined;
  readonly env: Record<string, string>;
}

/** What a backend gives back: the child, as the raw operations `Pty` is made of. */
export interface Backend {
  readonly pid: number;
  /** Resolves when the child has ended and its last output has been delivered. */
  readonly exited: Promise<PtyExit>;
  write(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  kill(signal: NodeJS.Signals): void;
}

/** Whether this is running under Bun, whose own pty is used in place of node-pty. */
export function underBun(): boolean {
  return process.versions.bun !== undefined;
}

/**
 * The largest size a terminal can be told: the kernel's `winsize` holds each side in 16
 * bits, so node-pty wrapped 70000 columns round to 4464 while Bun ignored the size whole.
 */
const MAX_CELLS = 0xffff;

/** A size in whole cells, from one to `MAX_CELLS`: a collapsed box is still a terminal of one cell. */
function cells(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(MAX_CELLS, Math.max(1, Math.floor(value)));
}

/** Whether two variable names are one, asked the way the platform asks: case-insensitively on Windows. */
function same(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toUpperCase() === b.toUpperCase() : a === b;
}

/** The variable `name` in `env`, asked the way the platform asks. */
function variable(env: Record<string, string>, name: string): string | undefined {
  const key = Object.keys(env).find((k) => same(k, name));
  return key === undefined ? undefined : env[key];
}

/**
 * Sets a variable, replacing it under any spelling the platform reads as the same name,
 * so that a caller's `PATH` on Windows replaces the inherited `Path` rather than sitting
 * beside it. `undefined` removes it.
 */
function assign(
  env: Record<string, string | undefined>,
  name: string,
  value: string | undefined
): void {
  for (const key of Object.keys(env)) {
    if (same(key, name)) {
      delete env[key];
    }
  }
  if (value !== undefined) {
    env[name] = value;
  }
}

/**
 * Where a command is looked up when the child has no `PATH`: the default `execvp()` and
 * `posix_spawnp()` fall back to, which is what both backends run the command with.
 */
const DEFAULT_PATH = '/usr/bin:/bin';

/**
 * The child's environment: the parent's, without the size it may have exported, then
 * `TERM`, then the caller's.
 *
 * `TERM` cannot be removed: node-pty puts one back whatever it is given, so `undefined`
 * there leaves `xterm-256color`, on both runtimes, rather than letting them disagree.
 */
function environment(extra: Record<string, string | undefined> = {}): Record<string, string> {
  const merged: Record<string, string | undefined> = { ...process.env };
  assign(merged, 'COLUMNS', undefined);
  assign(merged, 'LINES', undefined);
  assign(merged, 'TERM', 'xterm-256color');
  for (const [name, value] of Object.entries(extra)) {
    assign(merged, name, value);
  }
  if (variable(merged as Record<string, string>, 'TERM') === undefined) {
    merged.TERM = 'xterm-256color';
  }
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(merged)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  return env;
}

/**
 * The error a child that cannot be started is refused with, in the shape Node's own
 * `spawn()` gives one: a string `code` and a `syscall`, which sigil's error handler
 * reads as a report rather than a crash.
 */
function cannotStart(command: string, why: string): Error {
  return Object.assign(new Error(`spawn ${command} ENOENT: ${why}`), {
    code: 'ENOENT',
    path: command,
    syscall: `spawn ${command}`,
  });
}

/**
 * Starts a program under a pseudo-terminal of its own.
 *
 * Under Bun it is Bun's own `terminal`, and node-pty is never loaded; anywhere else it
 * is `@lydell/node-pty`. Either way the child reads `isTTY` as true, gets echo, line
 * editing and signals from keys from the terminal's line discipline, and learns its
 * size from the terminal rather than from the environment.
 *
 * A command that is not there is refused here, before anything starts, with the
 * error Node's `spawn()` raises for one -- node-pty would otherwise report it only as
 * an exit of `1` with nothing written, and Bun throws an error of its own shape.
 *
 * @param command - What to run: a name looked up on the child's `PATH`, or a path.
 * @param args - Its arguments.
 * @param options - The terminal's size, and where and how the child runs.
 * @returns The child, under its terminal.
 */
export function spawn(
  command: string,
  args: readonly string[] = [],
  options: PtyOptions = {}
): Pty {
  const env = environment(options.env);
  const cwd = options.cwd;
  if (cwd !== undefined) {
    let directory = false;
    try {
      directory = statSync(cwd).isDirectory();
    } catch {
      // not there, or not readable: either way not somewhere to start a child
    }
    if (!directory) {
      throw cannotStart(command, `the working directory ${JSON.stringify(cwd)} is not a directory`);
    }
  }
  const found = whichSync(command, {
    cwd,
    path: variable(env, 'PATH') ?? (process.platform === 'win32' ? '' : DEFAULT_PATH),
    pathExt: variable(env, 'PATHEXT'),
  });
  if (found === undefined) {
    throw cannotStart(command, 'no such executable on the PATH');
  }

  let cols = cells(options.cols, 80);
  let rows = cells(options.rows, 24);
  const launch: Launch = { args: [...args], command, cols, cwd, env, rows };

  const listeners = new Set<(data: Uint8Array) => void>();
  const deliver = (data: Uint8Array): void => {
    for (const listener of listeners) {
      listener(data);
    }
  };
  const backend = underBun() ? spawnBun(launch, deliver) : spawnNode(launch, deliver);

  let ended = false;
  const exited = backend.exited.then((exit) => {
    ended = true;
    return exit;
  });

  return {
    get cols() {
      return cols;
    },
    exited,
    kill(signal = 'SIGHUP') {
      if (!ended) {
        backend.kill(signal);
      }
    },
    onData(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    pid: backend.pid,
    resize(width, height) {
      if (ended) {
        return;
      }
      cols = cells(width, cols);
      rows = cells(height, rows);
      backend.resize(cols, rows);
    },
    get rows() {
      return rows;
    },
    write(data) {
      if (!ended) {
        backend.write(data);
      }
    },
  };
}
