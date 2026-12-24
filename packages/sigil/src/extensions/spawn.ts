import { escapeControls } from '../util/escape-controls.js';
import { dropHeld, removeSignalListener } from '../util/held-signal.js';
import { whichSync } from '../which.js';
import { ExtensionError } from './error.js';
import type { ExtensionInfo } from './manifest.js';
import type { ChildProcess } from 'node:child_process';

/**
 * Runs a node or executable extension, with the rest of argv, and becomes its exit.
 *
 * This is the whole of the two spawn kinds, and the rules are the ones `cli-kit` got
 * wrong, so they are written down:
 *
 * - **The child gets the terminal.** `stdio: 'inherit'`, so it sees a TTY, draws what
 *   it likes, reads the keyboard, and writes binary to a pipe unchanged. Piping its
 *   output through the parent cost the child its TTY and every byte that was not text.
 * - **The arguments are verbatim.** They are `state.passthrough`, which the parser
 *   handed over untouched -- `--help` included, which is the child's to answer -- and
 *   they go to `spawn()` as an array with **no shell**, so nothing reads them again.
 *   That is also why a `.cmd` is refused: Windows cannot start one without a shell.
 * - **Ctrl-C is the child's.** The terminal sends SIGINT to the whole foreground
 *   process group, so both ends get it; the parent ignores it while the child runs and
 *   lets the child decide what it means. SIGTERM and SIGHUP are sent to the parent
 *   alone, so they are forwarded. One that arrives as the child ends, and is heard of
 *   after it, has no child to go to and ends the parent; a SIGINT that late is dropped,
 *   as one is while the child runs.
 * - **The exit is the child's.** Its code becomes `process.exitCode`, and a child a
 *   signal killed is mirrored: the parent re-raises that signal on itself once its
 *   listeners are off, so a shell watching it sees what it would have seen from the
 *   child, and where that cannot kill it -- Windows, or a listener somebody else
 *   holds -- the exit code is `128 + n`, the convention a shell uses.
 *
 * @param info - What was mounted.
 * @param args - The rest of argv, exactly as typed.
 * @throws {ExtensionError} If the program could not be started.
 */
export async function runProgram(info: ExtensionInfo, args: readonly string[]): Promise<void> {
  const [command, argv] = await invocation(info, args);
  // imported here and not at the top, because a built app is one file: a static import
  // would put `node:child_process` into the entry of every app that mounts nothing
  const { spawn } = await import('node:child_process');
  const { constants } = await import('node:os');

  let child: ChildProcess;
  try {
    child = spawn(command, argv, { stdio: 'inherit' });
  } catch (cause) {
    // a throw before there is a child, which is a refusal of the arguments themselves
    throw unstarted(info, cause);
  }

  // the listeners are the parent's side of the bargain, and they are put back
  // whichever way the child ends. SIGINT is a no-op rather than absent: with no
  // listener the default action ends the parent, which is the one thing it must
  // not do while the child is deciding what the interrupt means
  const ignore = (): void => {};
  const forward = (signal: NodeJS.Signals): void => {
    child.kill(signal);
  };
  const forwarded = (['SIGHUP', 'SIGTERM'] as const).map(
    (signal) => [signal, () => forward(signal)] as const
  );

  process.on('SIGINT', ignore);
  // a terminal that has only just let go, a spinner's for one, has a listener left on
  // that would raise a late Ctrl-C once `ignore` is off
  dropHeld(process, 'SIGINT');
  for (const [signal, listener] of forwarded) {
    process.on(signal, listener);
  }

  let ended: { code: number | null; signal: NodeJS.Signals | null };
  try {
    ended = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
  } catch (cause) {
    throw unstarted(info, cause);
  } finally {
    process.off('SIGINT', ignore);
    for (const [signal, listener] of forwarded) {
      removeSignalListener(signal, listener);
    }
  }

  if (ended.signal) {
    // the fallback first, because the re-raise below may not end the process
    process.exitCode = 128 + (constants.signals[ended.signal] ?? 0);
    // not on Windows, where `process.kill()` ends the process whatever listeners it has, which
    // would skip everything `main()` does after the command -- the exit code above is the answer
    if (process.platform !== 'win32') {
      // one left to hear a late signal would hear this one, a turn too late for a
      // host that exits first
      dropHeld(process, ended.signal);
      process.kill(process.pid, ended.signal);
    }
    return;
  }

  if (ended.code) {
    process.exitCode = ended.code;
  }
}

/** The error for a program that could not be started, with the system's words escaped. */
function unstarted(info: ExtensionInfo, cause: unknown): ExtensionError {
  const reason = cause instanceof Error ? cause.message : String(cause);

  return new ExtensionError(
    `The "${escapeControls(info.name)}" extension could not be started: ${escapeControls(reason)}`,
    { cause }
  );
}

/**
 * What to start: the program, and every argument it is given.
 *
 * A Node program runs under the interpreter this process is running under, which is
 * `process.execPath` -- unless this process is itself a packaged binary, where
 * `process.execPath` is the app and not a runtime, and starting it would run the app
 * again. There the interpreter is whatever `node` is on `PATH`.
 */
async function invocation(
  info: ExtensionInfo,
  args: readonly string[]
): Promise<[command: string, args: string[]]> {
  if (info.kind === 'executable') {
    return [info.program!, [...args]];
  }

  // asked only here: a spawned executable never needs to know
  const { compiledHost } = await import('../updates/host.js');
  const node = (await compiledHost()) ? whichSync('node', { excludeCwd: true }) : process.execPath;

  if (node === undefined) {
    throw new ExtensionError(
      `The "${info.name}" extension is a Node program and this app has no Node of its own to run it with, but there is no "node" on PATH`
    );
  }

  return [node, [info.program!, ...args]];
}
