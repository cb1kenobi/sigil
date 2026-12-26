import { same, spawn } from './spawn.js';
import type { Pty, PtyExit, PtyOptions } from './types.js';
import {
  type Emulator,
  type SpawnInEmulatorOptions as PipeOptions,
  writeFromChild,
} from '@ttylabs/sigil/vt';

/**
 * What `spawnInEmulator()` takes: everything `spawn()` does but the size, which is the
 * emulator's. Handed on whole, so that an option `spawn()` gains -- as
 * `windowsVerbatimArguments` was, which its own batch-file refusal tells a caller to
 * use -- is not one this silently drops.
 */
export interface SpawnInEmulatorOptions
  extends Omit<PtyOptions, 'cols' | 'rows' | 'env'>, Pick<PipeOptions, 'onError'> {
  /**
   * The child's environment, over the defaults below and the parent's own.
   * `undefined` removes a variable.
   */
  env?: Record<string, string | undefined>;
}

/**
 * A child running into an emulator under a pty: the surface `spawnInEmulator()` from
 * `@ttylabs/sigil/vt` returns, with the pty where that one has the child process.
 */
export interface EmulatorPty {
  /** The child's terminal, for anything else a caller needs of it. */
  readonly pty: Pty;
  /** Resolves when the child has ended and everything it wrote is on the emulator. */
  readonly exited: Promise<PtyExit>;
  /** Hangs the child up: `SIGHUP`, as closing its terminal would. */
  kill(): void;
  /** Tells the child its screen is now this size, which a pty can and pipes cannot. */
  resize(cols: number, rows: number): void;
  /** Writes to the child's terminal: keys, a paste, a terminal's own replies. */
  write(data: string | Uint8Array): void;
}

/**
 * Starts a program under a pty, with its screen drawn by an emulator.
 *
 * What `spawnInEmulator()` from `@ttylabs/sigil/vt` is, for a program that
 * will not draw over pipes: a shell, an editor, `top`. The terminal starts at the
 * emulator's size, what the child writes goes to the emulator as the bytes it was, and
 * what the emulator says back -- a cursor position report, a device report -- is written
 * to the child's terminal, so a program that asks the terminal a question is answered.
 *
 * Unlike the pipes version, nothing here fakes what a terminal does: the line discipline
 * turns a line feed into a carriage return and a line feed, echoes what is typed and
 * turns Ctrl-C into a `SIGINT`, stdout and stderr arrive in the order they were written,
 * and the session is hung up when the host exits, because the terminal closes with it.
 *
 * @param emulator - Where the child's output goes, and the terminal's starting size.
 * @param command - What to run: a name looked up on the child's `PATH`, or a path.
 * @param args - Its arguments.
 * @param options - Where it runs and what it sees.
 * @returns The child, as `TerminalView`'s `onInput` and `onResize` want it.
 */
export function spawnInEmulator(
  emulator: Emulator,
  command: string,
  args: readonly string[] = [],
  options: SpawnInEmulatorOptions = {}
): EmulatorPty {
  // the emulator draws a 24-bit colour, which `TERM` alone does not say. Only where the
  // caller's `env` does not name it under any spelling the platform reads as the same
  // name: `spawn()` applies removals before values, so on Windows a default beside a
  // caller's `colorterm: undefined` would be removed and then set again
  const env = { ...options.env };
  if (!Object.keys(env).some((key) => same(key, 'COLORTERM'))) {
    env.COLORTERM = 'truecolor';
  }
  const pty = spawn(command, args, {
    ...options,
    cols: emulator.cols,
    env,
    rows: emulator.rows,
  });
  // one byte stream into one emulator, so the emulator's own streaming decoder is the
  // only one: a character split across two reads is finished by the second
  const stopData = pty.onData((data) => writeFromChild(emulator, data, options.onError));
  const stopReplying = emulator.on('reply', (data) => pty.write(data));
  const exited = pty.exited.then((exit) => {
    stopReplying();
    stopData();
    return exit;
  });
  return {
    exited,
    kill: () => pty.kill('SIGHUP'),
    pty,
    resize: (cols, rows) => pty.resize(cols, rows),
    write: (data) => pty.write(data),
  };
}
