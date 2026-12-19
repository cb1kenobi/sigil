import { spawnNode } from '../src/node.js';
import { closeSync, constants, openSync, readFileSync, readSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, it } from 'vitest';

// SIG-1323 diagnostic probe: throwaway, reverted in the next commit. It never fails.
interface Child {
  pid: number;
  fd?: number;
  ptsName?: string;
  onData(l: (d: Uint8Array | string) => void): unknown;
  onExit(l: (e: { exitCode: number }) => void): unknown;
  kill(s?: string): void;
}
const require = createRequire(import.meta.url);
const pty = require('@lydell/node-pty') as {
  spawn(f: string, a: string[], o: Record<string, unknown>): Child;
};

const log = (...parts: unknown[]): void => {
  console.log('SIG1323PROBE', ...parts);
};

function ended(pid: number): boolean {
  if (process.platform !== 'linux') {
    return Date.now() % 1000 > 0 && pid > 0 ? tick() : false;
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) === 'Z';
  } catch (e: unknown) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

const tick = (): boolean => true;
function block(pid: number): void {
  const pause = new Int32Array(new SharedArrayBuffer(4));
  const start = Date.now();
  while (!ended(pid) && Date.now() < start + 3000) {
    Atomics.wait(pause, 0, 0, 2);
  }
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const env = (): Record<string, string> => {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) {
      e[k] = v;
    }
  }
  return e;
};
const opts = (): Record<string, unknown> => ({
  cols: 80,
  encoding: null,
  env: env(),
  name: 'xterm-256color',
  rows: 24,
});
const cmd = (n: number): string[] => ['-c', `head -c ${n} /dev/zero | tr '\\000' x`];

function summarize(label: string, rows: { got: number; ms: number }[], want: number): void {
  const got = rows.map((r) => r.got);
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  const short = got.filter((g) => g < want).length;
  log(
    label,
    `want=${want}`,
    `runs=${rows.length}`,
    `short=${short}`,
    `min=${Math.min(...got)}`,
    `max=${Math.max(...got)}`,
    `exit_ms_med=${ms[Math.floor(ms.length / 2)]}`,
    `exit_ms_max=${ms[ms.length - 1]}`
  );
}

describe.skipIf(process.platform !== 'linux' && !process.env.PROBE_ANY)(
  'SIG-1323 linux drain probe',
  () => {
    it('describes the master', async () => {
      log('versions', process.version, 'uv', process.versions.uv, 'platform', process.platform);
      try {
        const c = pty.spawn('/bin/sleep', ['2'], opts());
        log('fd', typeof c.fd, c.fd, 'ptsName', typeof c.ptsName);
        if (typeof c.fd === 'number') {
          const info = readFileSync(`/proc/self/fdinfo/${c.fd}`, 'utf8');
          const flags = /flags:\s*(\d+)/.exec(info)?.[1] ?? '?';
          const nonblock = (parseInt(flags, 8) & constants.O_NONBLOCK) !== 0;
          log('fdinfo flags(octal)', flags, 'O_NONBLOCK', nonblock);
          if (nonblock) {
            try {
              readSync(c.fd, Buffer.alloc(16));
              log('empty read returned without throwing');
            } catch (e: unknown) {
              log('empty read threw', (e as NodeJS.ErrnoException).code);
            }
          } else {
            log('NOT non-blocking: no read attempted');
          }
        }
        c.kill();
        await sleep(400);
        const d = pty.spawn('/bin/sh', cmd(10), opts());
        block(d.pid);
        if (typeof d.fd === 'number') {
          const b = Buffer.alloc(64);
          for (let i = 0; i < 4; i++) {
            try {
              const n = readSync(d.fd, b);
              log('read after exit', i, n);
            } catch (e: unknown) {
              log('read after exit', i, 'threw', (e as NodeJS.ErrnoException).code);
              break;
            }
          }
        }
        await sleep(400);
      } catch (e: unknown) {
        log('describe failed', String(e));
      }
    }, 60_000);

    it('measures a late hold', async () => {
      const N = 25;
      for (const size of [13, 3000, 4095, 4097, 6000, 8000, 10000]) {
        const rowsPlain: { got: number; ms: number }[] = [];
        const rowsSpawnNode: { got: number; ms: number }[] = [];
        const rowsDrain: { got: number; ms: number }[] = [];
        const rowsDrainHold: { got: number; ms: number }[] = [];
        try {
          for (let i = 0; i < N; i++) {
            // plain node-pty, host blocked until the child is gone, no hold, no drain
            {
              let got = 0;
              const c = pty.spawn('/bin/sh', cmd(size), opts());
              const t = Date.now();
              block(c.pid);
              c.onData((d) => (got += d.length));
              const ms = await new Promise<number>((r) => c.onExit(() => r(Date.now() - t)));
              await sleep(30);
              rowsPlain.push({ got, ms });
            }
            // spawnNode as shipped, blocked in afterSpawn
            {
              let got = 0;
              const t = Date.now();
              const b = spawnNode(
                {
                  args: cmd(size),
                  cols: 80,
                  command: '/bin/sh',
                  cwd: undefined,
                  env: env(),
                  rows: 24,
                  verbatim: false,
                },
                (d) => (got += d.length),
                (pid) => block(pid)
              );
              await b.exited;
              const ms = Date.now() - t;
              await sleep(30);
              rowsSpawnNode.push({ got, ms });
            }
            // drain after the block, before anything is held
            for (const hold of [false, true]) {
              let got = 0;
              const c = pty.spawn('/bin/sh', cmd(size), opts());
              const t = Date.now();
              block(c.pid);
              let drained = 0;
              if (typeof c.fd === 'number') {
                const b = Buffer.alloc(4096);
                for (let k = 0; k < 64; k++) {
                  try {
                    const n = readSync(c.fd, b);
                    if (n === 0) break;
                    drained += n;
                  } catch {
                    break;
                  }
                }
              }
              let fd = -1;
              if (hold && typeof c.ptsName === 'string') {
                try {
                  fd = openSync(c.ptsName, constants.O_RDWR | constants.O_NOCTTY);
                } catch {
                  // not held
                }
              }
              c.onData((d) => (got += d.length));
              const ms = await new Promise<number>((r) => c.onExit(() => r(Date.now() - t)));
              if (fd >= 0) closeSync(fd);
              await sleep(30);
              (hold ? rowsDrainHold : rowsDrain).push({ got: got + drained, ms });
            }
          }
        } catch (e: unknown) {
          log('size', size, 'failed', String(e));
        }
        summarize('plain', rowsPlain, size);
        summarize('spawnNode', rowsSpawnNode, size);
        summarize('drain', rowsDrain, size);
        summarize('drain+hold', rowsDrainHold, size);
      }
    }, 600_000);
  }
);
