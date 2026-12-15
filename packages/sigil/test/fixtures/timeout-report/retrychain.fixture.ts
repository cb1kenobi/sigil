import { spawn } from 'node:child_process';
import { it } from 'vitest';

/** A child process that runs for `ms`, and a promise for when it has closed. */
const child = (label: string, ms: number): Promise<void> =>
  new Promise((resolve) => {
    spawn(process.execPath, ['-e', `setTimeout(() => {}, ${ms}) // ${label}`]).on('close', () =>
      resolve()
    );
  });

let attempt = 0;

// both attempts time out. The first body's child outlives the second attempt's
// stop, so the first body ends while the accessor on the task is the second
// attempt's. The second attempt then starts two more children, and those have
// to be named on its record
it('retries a chain after the earlier attempt is still running', { retry: 1 }, async () => {
  attempt++;
  if (attempt === 1) {
    await child('retry-chain-1', 900);
    return;
  }
  await child('retry-chain-first', 800);
  await child('retry-chain-second', 1500);
  await child('retry-chain-third', 1500);
});
