import { createEmulator } from '../../src/vt/emulator.js';
import { spawnInEmulator } from '../../src/vt/spawn.js';
import { spawn } from 'node:child_process';
import { describe, it } from 'vitest';

// TEMPORARY SIG-833 probe: how a grandchild holding the pipes behaves on this platform
const say = (line: string): void => {
  process.stderr.write(`PROBE ${process.platform} ${line}\n`);
};

const spawnGrandchild = (detached: boolean, lifeMs: number): string =>
  `const g = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(
    `setInterval(() => process.stdout.write('g'), 100); setTimeout(() => process.exit(0), ${lifeMs})`
  )}], { stdio: 'inherit', detached: ${detached} }); g.unref(); process.stdout.write('parent done')`;

describe('SIG-833 probe', () => {
  for (const detached of [false, true]) {
    it(`raw spawn, detached grandchild ${detached}`, async () => {
      const t0 = performance.now();
      const child = spawn(process.execPath, ['-e', spawnGrandchild(detached, 3000)], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let bytes = 0;
      let lastData = 0;
      child.stdout.on('data', (d: Buffer) => {
        bytes += d.length;
        lastData = performance.now() - t0;
      });
      child.stderr.on('data', () => {});
      const at: Record<string, number> = {};
      child.once('exit', (code) => {
        at.exit = Math.round(performance.now() - t0);
        say(`raw detached=${detached} exit code=${code} at ${at.exit}ms`);
      });
      await new Promise<void>((resolve) =>
        child.once('close', () => {
          at.close = Math.round(performance.now() - t0);
          resolve();
        })
      );
      say(
        `raw detached=${detached} exit=${at.exit}ms close=${at.close}ms bytes=${bytes} lastData=${Math.round(lastData)}ms`
      );
    }, 15_000);

    it(`spawnInEmulator, detached grandchild ${detached}`, async () => {
      const vt = createEmulator({ cols: 40, rows: 6 });
      const t0 = performance.now();
      const child = spawnInEmulator(vt, process.execPath, ['-e', spawnGrandchild(detached, 3000)]);
      const at: Record<string, number> = {};
      child.process.once('exit', () => {
        at.exit = Math.round(performance.now() - t0);
      });
      const closed = new Promise<void>((resolve) =>
        child.process.once('close', () => {
          at.close = Math.round(performance.now() - t0);
          resolve();
        })
      );
      const { code } = await child.exited;
      at.exited = Math.round(performance.now() - t0);
      const screenAtExited = vt.text()[0];
      const closedAtExited = at.close !== undefined;
      await closed;
      say(
        `emulator detached=${detached} code=${code} exit=${at.exit}ms exited=${at.exited}ms close=${at.close}ms closedBeforeExited=${closedAtExited} screen=${JSON.stringify(screenAtExited)}`
      );
    }, 15_000);
  }
});
