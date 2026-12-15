import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { describe, it } from 'vitest';

/** A stall of `ms`, which no test here is given the time for. */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A child process that runs for `ms` and a promise that settles when it has closed. */
const child = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    spawn(process.execPath, ['-e', `setTimeout(() => {}, ${ms})`]).on('close', () => resolve());
  });

describe('stalls', () => {
  it('async wait', async () => {
    await sleep(900);
  });
  it('async child', async () => {
    await child(900);
  });
  it('sync chain', () => {
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 400)']);
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 400)']);
  });
  it('sync execFile', () => {
    execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 400) // sync-execfile']);
  });
  // an await on either side of the slow spawn, which is the usual shape: the
  // synchronous child has to be named even though the body is not synchronous
  it('sync then await', async () => {
    await sleep(10);
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 500) // mixed-sync']);
    await sleep(200);
  });
  it('awaits then sync after the stop', async () => {
    await sleep(400);
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 200) // sync-after-stop']);
  });
  // one slow child and four fast ones, so a line that printed every one of them
  // would be the chain of calls a stall actually is
  it('many sync', () => {
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 2000) // many-slow']);
    for (let i = 0; i < 4; i++) {
      spawnSync(process.execPath, ['-e', `/* many-${i} */`]);
    }
  });
  it('throws late', async () => {
    await sleep(600);
    throw new Error('thrown after the limit');
  });
  it('never finishes', async () => {
    await sleep(5000);
  });
});
