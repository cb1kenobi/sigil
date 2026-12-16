// TEMPORARY probe for SIG-1203: removed before the PR is finished.
import { fixture } from './helpers.js';
import { spawn as ptySpawn } from '@lydell/node-pty';
import { spawn as nodeSpawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { it } from 'vitest';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Result {
  bytes: number;
  atExit: number;
  destroyedBy: string;
  destroyAt: number;
  errCode: string;
  exitAt: number;
  closeAt: number;
  dataAfterDestroy: number;
  loopStall: number;
}

async function once(): Promise<Result> {
  const child = ptySpawn(process.execPath, [fixture('flood.mjs'), '300000'], {
    cols: 80,
    rows: 24,
    name: 'xterm-256color',
    env: process.env as Record<string, string>,
    encoding: null,
  } as never) as never as {
    onData(l: (d: Uint8Array) => void): void;
    onExit(l: () => void): void;
    _socket: {
      destroy: (...a: unknown[]) => unknown;
      on(e: string, l: (...a: unknown[]) => void): void;
      destroyed: boolean;
    };
  };
  const t0 = performance.now();
  const r: Result = {
    bytes: 0,
    atExit: -1,
    destroyedBy: 'none',
    destroyAt: -1,
    errCode: '',
    exitAt: -1,
    closeAt: -1,
    dataAfterDestroy: 0,
    loopStall: 0,
  };
  const socket = child._socket;
  const destroy = socket.destroy.bind(socket);
  socket.destroy = (...a: unknown[]) => {
    if (r.destroyAt < 0) {
      r.destroyAt = performance.now() - t0;
      r.destroyedBy = (new Error().stack ?? '')
        .split('\n')
        .slice(2, 4)
        .join('|')
        .replace(/\s+/g, ' ');
    }
    return destroy(...a);
  };
  socket.on('error', (e) => {
    r.errCode = String((e as { code?: string }).code);
  });
  socket.on('close', () => {
    r.closeAt = performance.now() - t0;
  });
  let last = performance.now();
  const stall = setInterval(() => {
    const now = performance.now();
    r.loopStall = Math.max(r.loopStall, now - last - 5);
    last = now;
  }, 5);
  child.onData((d) => {
    r.bytes += d.length;
    if (r.destroyAt >= 0) {
      r.dataAfterDestroy += d.length;
    }
  });
  await new Promise<void>((resolve) => {
    child.onExit(() => {
      r.atExit = r.bytes;
      r.exitAt = performance.now() - t0;
      resolve();
    });
  });
  await sleep(300);
  clearInterval(stall);
  return r;
}

async function loop(label: string, n: number): Promise<void> {
  const lines: string[] = [];
  let lost = 0;
  for (let i = 0; i < n; i++) {
    const r = await once();
    if (r.atExit !== 300003 || r.bytes !== 300003) {
      lost++;
      lines.push(JSON.stringify(r));
    }
  }
  console.log(`PROBE ${label}: ${lost}/${n} lost`, process.platform, process.version);
  for (const l of lines.slice(0, 8)) {
    console.log('PROBE   ', l);
  }
}

it('probe: idle', async () => {
  await loop('idle', 60);
}, 120_000);

it('probe: loaded', async () => {
  const burners = Array.from({ length: 6 }, () =>
    nodeSpawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' })
  );
  try {
    await loop('loaded', 60);
  } finally {
    for (const b of burners) {
      b.kill('SIGKILL');
    }
  }
}, 240_000);

it('probe: through spawn()', async () => {
  const { spawn } = await import('../src/index.js');
  let lost = 0;
  const burners = Array.from({ length: 6 }, () =>
    nodeSpawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' })
  );
  try {
    for (let i = 0; i < 60; i++) {
      const pty = spawn(process.execPath, [fixture('flood.mjs'), '300000']);
      let bytes = 0;
      pty.onData((d) => (bytes += d.length));
      await pty.exited;
      if (bytes !== 300003) {
        lost++;
      }
    }
  } finally {
    for (const b of burners) {
      b.kill('SIGKILL');
    }
  }
  console.log(`PROBE spawn(): ${lost}/60 lost`);
}, 240_000);
void createRequire;
