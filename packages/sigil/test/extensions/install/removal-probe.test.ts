import { removeScratch } from '../../../src/extensions/install/remove-scratch.js';
import { HOLD, releaseHolders } from '../../executable.js';
import { tempDir } from '../../temp.js';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// TEMPORARY PROBE (SIG-1161): what a refused removal costs on Windows, by retry count
const WINDOWS = process.platform === 'win32';
const box = tempDir('sigil-probe-');
let n = 0;

function hold(dir: string, until?: number): void {
  const ready = join(box, `ready-${n}`);
  const pids = join(box, 'pids.log');
  const child = spawn(process.execPath, ['-e', HOLD], {
    cwd: dir,
    detached: true,
    env: { ...process.env, HOLD_READY: ready },
    stdio: 'ignore',
    windowsHide: true,
  });

  child.unref();
  appendFileSync(pids, `${child.pid}\n`);

  const stop = Date.now() + 30_000;

  while (!existsSync(ready) && Date.now() < stop) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }

  if (until !== undefined) {
    // ends the holder `until` ms from now, from a process of its own, since this one will block
    const killer = spawn(
      process.execPath,
      ['-e', `setTimeout(() => process.kill(${child.pid}), ${until})`],
      { detached: true, stdio: 'ignore', windowsHide: true }
    );

    killer.unref();
  }
}

afterEach(async () => {
  await releaseHolders(join(box, 'pids.log'));
});

function timed(label: string, run: () => unknown): void {
  const start = performance.now();
  let outcome = 'removed';

  try {
    run();
  } catch (error) {
    outcome = `refused ${(error as NodeJS.ErrnoException).code}`;
  }

  console.info(
    `PROBE ${label}: ${Math.round(performance.now() - start)} ms, ${outcome}, node ${process.versions.node}`
  );
}

describe.runIf(WINDOWS)('probe: what a refused removal costs', () => {
  for (const retries of [0, 1, 5]) {
    it(`held for good, maxRetries ${retries}`, () => {
      const dir = join(box, `held-${++n}`);

      mkdirSync(dir);
      writeFileSync(join(dir, 'a'), 'x');
      hold(dir);
      timed(`held for good, maxRetries ${retries}`, () =>
        rmSync(dir, { force: true, maxRetries: retries, recursive: true, retryDelay: 100 })
      );
      expect(existsSync(dir)).toBe(true);
    }, 60_000);
  }

  it('held for good, removeScratch()', () => {
    const dir = join(box, `held-${++n}`);

    mkdirSync(dir);
    hold(dir);
    timed('held for good, removeScratch()', () => removeScratch(dir));
  }, 60_000);

  for (const [retries, until] of [
    [0, 250],
    [5, 250],
    [0, 1000],
    [5, 1000],
  ] as const) {
    it(`held ${until} ms, maxRetries ${retries}`, () => {
      const dir = join(box, `brief-${++n}`);

      mkdirSync(dir);
      hold(dir, until);
      timed(`held ${until} ms, maxRetries ${retries}`, () =>
        rmSync(dir, { force: true, maxRetries: retries, recursive: true, retryDelay: 100 })
      );
      console.info(`PROBE   gone afterwards: ${!existsSync(dir)}`);
      rmSync(dir, { force: true, maxRetries: 30, recursive: true, retryDelay: 100 });
    }, 60_000);
  }
});
