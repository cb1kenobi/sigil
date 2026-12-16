// TEMPORARY probe for SIG-1203: removed before the PR is finished.
import { fixture } from './helpers.js';
import { spawn as ptySpawn } from '@lydell/node-pty';
import { spawn as nodeSpawn } from 'node:child_process';
import { it } from 'vitest';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const N = Number(process.env.PROBE_N ?? 150);

interface Sock {
  destroyed: boolean;
  readableLength: number;
  readableFlowing: boolean | null;
  readable: boolean;
}

async function raw(): Promise<string | undefined> {
  const child = ptySpawn(process.execPath, [fixture('flood.mjs'), '300000'], {
    cols: 80,
    rows: 24,
    name: 'xterm-256color',
    env: process.env as Record<string, string>,
    encoding: null,
  } as never) as never as {
    onData(l: (d: Uint8Array) => void): void;
    onExit(l: () => void): void;
    _socket: Sock;
    _boundClose: boolean;
    _emittedClose: boolean;
  };
  const t0 = performance.now();
  let bytes = 0;
  let atExit = -1;
  let late = 0;
  let lastData = 0;
  let exitAt = -1;
  let sock = '';
  child.onData((d) => {
    bytes += d.length;
    lastData = performance.now() - t0;
    if (atExit >= 0) {
      late += d.length;
    }
  });
  await new Promise<void>((resolve) => {
    child.onExit(() => {
      atExit = bytes;
      exitAt = performance.now() - t0;
      const s = child._socket;
      sock = `destroyed=${s.destroyed} len=${s.readableLength} flowing=${s.readableFlowing} readable=${s.readable} bound=${child._boundClose} emitted=${child._emittedClose}`;
      resolve();
    });
  });
  await sleep(300);
  if (atExit !== 300003) {
    return JSON.stringify({ atExit, final: bytes, late, exitAt, lastData, sock });
  }
  return undefined;
}

async function viaSpawn(): Promise<string | undefined> {
  const { spawn } = await import('../src/index.js');
  const pty = spawn(process.execPath, [fixture('flood.mjs'), '300000']);
  let bytes = 0;
  let atExit = -1;
  pty.onData((d) => (bytes += d.length));
  await pty.exited.then(() => {
    atExit = bytes;
  });
  await sleep(300);
  return atExit === 300003 ? undefined : JSON.stringify({ atExit, final: bytes });
}

async function loop(label: string, f: () => Promise<string | undefined>): Promise<void> {
  const lines: string[] = [];
  for (let i = 0; i < N; i++) {
    const r = await f();
    if (r !== undefined) {
      lines.push(r);
    }
  }
  console.log(`PROBE ${label}: ${lines.length}/${N} lost`, process.platform, process.version);
  for (const l of lines.slice(0, 10)) {
    console.log('PROBE   ', l);
  }
}

for (const [label, f] of [
  ['raw', raw],
  ['spawn', viaSpawn],
] as const) {
  for (const loaded of [false, true]) {
    it(`probe: ${label} ${loaded ? 'loaded' : 'idle'}`, async () => {
      const burners = loaded
        ? Array.from({ length: 6 }, () =>
            nodeSpawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' })
          )
        : [];
      try {
        await loop(`${label} ${loaded ? 'loaded' : 'idle'}`, f);
      } finally {
        for (const b of burners) {
          b.kill('SIGKILL');
        }
      }
    }, 300_000);
  }
}
