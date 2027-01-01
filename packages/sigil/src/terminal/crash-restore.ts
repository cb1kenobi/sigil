/**
 * Puts the terminal back after a death that runs no JavaScript: V8 aborting at its heap
 * limit, a `SIGKILL`, a fault in a native addon. Nothing in this process can, so a small
 * process beside it does.
 *
 * It is `/bin/sh` reading a pipe only this process holds. Each line says what would undo
 * the modes on now, and the last one is written once the pipe closes, which the kernel
 * does however the process ends. A terminal that restores itself kills it first.
 */

import type { OutputStream } from './index.js';
import type { ChildProcess } from 'node:child_process';

/** The process that waits for this one to end. */
export interface CrashRestore {
  /** Says what to write if this process dies now. */
  arm(sequence: string): void;
  /** Ends it, with nothing written. */
  end(): void;
}

/** Keeps the last line, and writes it once there are no more. `%b` reads `\033` as an escape. */
const SCRIPT = `s=; while IFS= read -r l; do s=$l; done; printf %b "$s"`;

/**
 * Starts the process, where the stream is this process's own and really a terminal.
 *
 * In a session of its own, so that a Ctrl-C, a stop or a hangup for the app's process
 * group is not for it, and in `/`, so that it keeps no directory busy. Nothing waits on
 * it: a process with only this left still ends.
 *
 * @param stream - The stream the modes are written to.
 * @returns The process, or `undefined` where there can be none: Windows, a stream that is
 *   not a terminal, or a process not allowed to start another.
 */
export function startCrashRestore(stream: OutputStream): CrashRestore | undefined {
  const fd =
    stream === process.stdout || stream === process.stderr
      ? (stream as { fd?: number }).fd
      : undefined;
  if (
    process.platform === 'win32' ||
    fd === undefined ||
    !process.getBuiltinModule('node:tty').isatty(fd)
  ) {
    return undefined;
  }

  let child: ChildProcess;
  try {
    // asked for rather than imported, so that a program that prints lines does not load it
    child = process.getBuiltinModule('node:child_process').spawn('/bin/sh', ['-c', SCRIPT], {
      cwd: '/',
      detached: true,
      env: {},
      stdio: ['pipe', fd, 'ignore'],
    });
  } catch {
    return undefined;
  }

  // one that could not start, or that somebody killed, leaves the terminal as it was
  // without it, which is no reason to end the app
  const ignore = (): void => {};
  child.on('error', ignore);
  child.stdin?.on('error', ignore);
  child.unref();
  (child.stdin as { unref?: () => void } | null)?.unref?.();

  let last = '';
  const arm = (sequence: string): void => {
    if (sequence !== last && child.stdin?.writable) {
      last = sequence;
      child.stdin.write(`${sequence.replaceAll('\u001b', '\\033')}\n`);
    }
  };
  return {
    arm,
    end() {
      // a signal and not a line that says so: Bun holds a write until a later turn, and
      // a process about to stop or to exit has none, which left the screen twice
      child.kill('SIGKILL');
    },
  };
}
