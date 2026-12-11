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
      terminal: {
        cols: number;
        rows: number;
        data(terminal: BunTerminal, data: Uint8Array): void;
      };
    }
  ): BunSubprocess;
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
  });
  const terminal = child.terminal;
  if (terminal === undefined) {
    child.kill();
    throw new Error(
      `Bun ${process.versions.bun} gives a spawned child no terminal on ${process.platform}.`
    );
  }
  let closed = false;
  const exited = child.exited.then((): PtyExit => {
    // Bun leaves the terminal open after its child exits, and closing it is what hangs up
    // anything the child left running on it, as a terminal window closing would. Bun hands
    // over the last of the output before `exited` resolves, so nothing is lost by it
    closed = true;
    terminal.close();
    return { code: child.exitCode, signal: child.signalCode };
  });
  return {
    exited,
    kill(signal) {
      child.kill(process.platform === 'win32' ? undefined : signal);
    },
    pid: child.pid,
    resize(cols, rows) {
      if (!closed) {
        terminal.resize(cols, rows);
      }
    },
    write(data) {
      if (!closed) {
        terminal.write(data);
      }
    },
  };
}
