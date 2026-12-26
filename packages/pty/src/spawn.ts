import { spawnBun } from './bun.js';
import { spawnNode } from './node.js';
import type { Pty, PtyExit, PtyOptions } from './types.js';
import { deliverFromChild } from '@ttylabs/sigil/vt';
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
  /** Whether `args` go to Windows as they are, joined with spaces. Only ever true there. */
  readonly verbatim: boolean;
}

/** What a backend gives back: the child, as the raw operations `Pty` is made of. */
export interface Backend {
  /** `0` while it is not known, which is node-pty on Windows until the child has started. */
  readonly pid: number;
  /** The pid once it is known, or `undefined` if the child ended or never named one. */
  readonly started: Promise<number | undefined>;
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
 * The largest size a terminal can be told: the kernel's `winsize` holds each side in an
 * unsigned 16 bits, so node-pty wrapped 70000 columns round to 4464 while Bun ignored the
 * size whole, and ConPTY's `COORD` holds it in a signed 16 bits.
 */
function maxCells(): number {
  return process.platform === 'win32' ? 0x7fff : 0xffff;
}

/** A size in whole cells, from one to `maxCells()`: a collapsed box is still a terminal of one cell. */
function cells(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(maxCells(), Math.max(1, Math.floor(value)));
}

/** Whether two variable names are one, asked the way the platform asks: case-insensitively on Windows. */
export function same(a: string, b: string): boolean {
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
 * `TERM`, then the caller's. The caller's removals go before its values, so that on
 * Windows `{ PATH: dir, Path: undefined }` sets `PATH` whatever order the keys are in.
 *
 * `TERM` cannot be removed or emptied: node-pty puts one back whatever it is given, so
 * `undefined` or `''` there leaves `xterm-256color`, on both runtimes, rather than
 * letting them disagree.
 */
function environment(extra: Record<string, string | undefined> = {}): Record<string, string> {
  const merged: Record<string, string | undefined> = { ...process.env };
  assign(merged, 'COLUMNS', undefined);
  assign(merged, 'LINES', undefined);
  assign(merged, 'TERM', 'xterm-256color');
  const entries = Object.entries(extra);
  for (const [name, value] of entries) {
    if (value === undefined) {
      assign(merged, name, undefined);
    }
  }
  for (const [name, value] of entries) {
    if (value !== undefined) {
      assign(merged, name, value);
    }
  }
  if (!variable(merged as Record<string, string>, 'TERM')) {
    assign(merged, 'TERM', 'xterm-256color');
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
function cannotStart(command: string, why: string, code = 'ENOENT', path = command): Error {
  return Object.assign(new Error(`spawn ${command} ${code}: ${why}`), {
    code,
    path,
    syscall: `spawn ${command}`,
  });
}

/**
 * A batch file, which Windows starts through `cmd.exe` whatever it is asked: `cmd.exe`
 * parses the command line, and node-pty quotes an argument only for a space, so `&`,
 * `|`, `^` and `%` in one would run as commands (CVE-2024-27980). Trailing dots and
 * spaces are allowed for, because Windows drops them from a file name: `run.cmd.` is
 * `run.cmd`, which is how Node's first fix was got round (CVE-2024-36138).
 */
const BATCH = /\.(?:bat|cmd)[\s.]*$/i;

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
 * an exit of `1` with nothing written, and Bun throws an error of its own shape. On
 * Windows a `.bat` or `.cmd` is refused with `EINVAL`, as Node refuses one: it would
 * run through `cmd.exe`, which reads shell characters in an argument as commands.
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
  const windows = process.platform === 'win32';
  const lookup = {
    cwd,
    // on Windows a child with no `PATH` is looked up on the parent's, which is undefined here
    path: variable(env, 'PATH') ?? (windows ? undefined : DEFAULT_PATH),
    pathExt: variable(env, 'PATHEXT'),
  };
  // not in the child's directory, which may be a cloned repository holding a `git`
  const found = whichSync(command, { ...lookup, excludeCwd: true });
  if (found === undefined) {
    throw cannotStart(command, 'no such executable on the PATH');
  }
  if (windows && BATCH.test(found)) {
    // refused as Node's own spawn() refuses one without `shell`, which this has none of
    throw cannotStart(
      command,
      `${found} is a batch file, which Windows runs through cmd.exe; run spawn('cmd.exe', ['/d', '/s', '/c', '"<line>"'], { windowsVerbatimArguments: true }) with the line quoted for cmd.exe`,
      'EINVAL',
      found
    );
  }

  let cols = cells(options.cols, 80);
  let rows = cells(options.rows, 24);
  // on Windows the path found is what is started, so that nothing after this looks the
  // name up again, on some other PATH or without PATHEXT. Elsewhere the name is, unless
  // the second lookup `execvp()` does would find another file, through an empty or
  // relative PATH entry
  const launch: Launch = {
    args: [...args],
    command: windows || whichSync(command, lookup) !== found ? found : command,
    cols,
    cwd,
    env,
    rows,
    verbatim: windows && options.windowsVerbatimArguments === true,
  };

  const listeners = new Set<(data: Uint8Array) => void>();
  const { onError } = options;
  // each listener on its own, so that one that throws takes nothing from the others, and
  // nothing is thrown into node-pty's or Bun's data callback
  const deliver = (data: Uint8Array): void => {
    for (const listener of listeners) {
      deliverFromChild(listener, data, onError, 'Error in pty listener');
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
    get pid() {
      // never 0, which `process.kill()` reads as the caller's own group
      return backend.pid || undefined;
    },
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
    started: backend.started,
    write(data) {
      if (!ended) {
        backend.write(data);
      }
    },
  };
}
