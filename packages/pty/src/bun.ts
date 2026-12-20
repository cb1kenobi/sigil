import type { Backend, Launch } from './spawn.js';
import type { PtyExit } from './types.js';

/** The part of a Bun terminal this calls. */
interface BunTerminal {
  write(data: string | Uint8Array): unknown;
  resize(cols: number, rows: number): void;
  close(): void;
}

/** The part of a Bun subprocess this reads. */
interface BunSubprocess {
  readonly pid: number;
  readonly exited: Promise<number>;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  readonly terminal?: BunTerminal;
  kill(signal?: NodeJS.Signals): void;
}

/** The part of the `Bun` global this calls. Declared here so the package needs no Bun types. */
interface BunGlobal {
  spawn(
    command: string[],
    options: {
      cwd?: string;
      env: Record<string, string>;
      windowsVerbatimArguments?: boolean;
      terminal: {
        cols: number;
        rows: number;
        data(terminal: BunTerminal, data: Uint8Array): void;
      };
    }
  ): BunSubprocess;
}

/**
 * Runs a call on the terminal that may find it closed.
 *
 * Bun can close the terminal itself once the child has gone and before `exited`
 * resolves, and then `write()` throws `Terminal is closed`: a key or an emulator reply
 * that arrives as a shell exits is the ordinary case, not an error. Measured as 7 throws
 * in 15 runs of a write loop over a child exiting at once (SIG-336's review).
 */
function settle(call: () => unknown): void {
  try {
    call();
  } catch {
    // the terminal or the child has already gone, which is what was being ended
  }
}

/** Starts a child under Bun's own pty, which needs nothing installed. */
export function spawnBun(launch: Launch, deliver: (data: Uint8Array) => void): Backend {
  const bun = (globalThis as { Bun?: BunGlobal }).Bun as BunGlobal;
  const child = bun.spawn([launch.command, ...launch.args], {
    cwd: launch.cwd,
    env: launch.env,
    terminal: {
      cols: launch.cols,
      data: (_terminal, data) => deliver(data),
      rows: launch.rows,
    },
    ...(launch.verbatim ? { windowsVerbatimArguments: true } : {}),
  });
  const terminal = child.terminal;
  if (terminal === undefined) {
    child.kill();
    throw new Error(
      `Bun ${process.versions.bun} gives a spawned child no terminal on ${process.platform}.`
    );
  }
  const exited = child.exited.then((): PtyExit => {
    // Bun can leave the terminal open after its child exits, and closing it is what hangs
    // up anything the child left running on it, as a terminal window closing would. Bun
    // hands over the last of the output before `exited` resolves, so nothing is lost by it
    settle(() => terminal.close());
    return { code: child.exitCode, signal: child.signalCode };
  });
  return {
    exited,
    kill(signal) {
      settle(() => child.kill(process.platform === 'win32' ? undefined : signal));
    },
    pid: child.pid,
    resize(cols, rows) {
      settle(() => terminal.resize(cols, rows));
    },
    // Bun has it when it returns from the spawn, on every platform
    started: Promise.resolve(child.pid),
    write(data) {
      settle(() => terminal.write(data));
    },
  };
}
