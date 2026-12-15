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
  it('throws late', async () => {
    await sleep(600);
    throw new Error('thrown after the limit');
  });
  it('never finishes', async () => {
    await sleep(5000);
  });
});
