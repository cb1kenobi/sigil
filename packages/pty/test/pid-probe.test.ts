// A measurement, removed before review: when node-pty on Windows names a child's pid,
// against the other things it signals.
import { fixture } from './helpers.js';
import { createRequire } from 'node:module';
import { describe, it } from 'vitest';

interface Probed {
  pid: number;
  _socket?: NodeJS.EventEmitter;
  _agent?: { innerPid: number };
  onData(l: (d: unknown) => void): unknown;
  onExit(l: (e: unknown) => void): unknown;
  kill(): void;
}

function probe(label: string, args: string[], killAfter: number): Promise<void> {
  const require = createRequire(import.meta.url);
  const pty = require('@lydell/node-pty') as {
    spawn(f: string, a: string[], o: object): Probed;
  };
  return new Promise((resolve) => {
    const t0 = performance.now();
    const marks: string[] = [];
    const mark = (what: string): void => {
      marks.push(
        `${what}@${(performance.now() - t0).toFixed(1)}ms(pid=${child.pid},inner=${child._agent?.innerPid})`
      );
    };
    const child = pty.spawn(process.execPath, args, {
      cols: 80,
      rows: 24,
      env: { ...process.env } as Record<string, string>,
      name: 'xterm-256color',
      ...(process.platform === 'win32' ? {} : { encoding: null }),
    });
    mark('spawned');
    child._socket?.once('ready_datapipe', () => mark('ready_datapipe'));
    let first = true;
    child.onData(() => {
      if (first) {
        first = false;
        mark('data');
      }
    });
    let seen = false;
    const timer = setInterval(() => {
      if (!seen && child.pid !== 0) {
        seen = true;
        mark('pid-poll');
      }
    }, 1);
    child.onExit(() => {
      mark('exit');
      clearInterval(timer);
      console.log(`PIDPROBE ${process.platform} ${label}: ${marks.join(' ')}`);
      resolve();
    });
    if (killAfter > 0) {
      setTimeout(() => {
        try {
          child.kill();
        } catch {
          // gone
        }
      }, killAfter);
    }
  });
}

describe('pid probe', () => {
  for (let i = 0; i < 3; i++) {
    it(`silent ${i}`, () => probe('silent', [fixture('silent.mjs')], 1500), 20000);
    it(`chatty ${i}`, () => probe('chatty', [fixture('wait.mjs')], 1500), 20000);
    it(`instant ${i}`, () => probe('instant', ['-e', '0'], 0), 20000);
  }
});
