import { spawn } from 'node:child_process';
import { it } from 'vitest';

/** A child process that runs for `ms`, and a promise for when it has closed. */
const child = (label: string, ms: number): Promise<void> =>
  new Promise((resolve) => {
    spawn(process.execPath, ['-e', `setTimeout(() => {}, ${ms}) // ${label}`]).on('close', () =>
      resolve()
    );
  });

// the first child is in flight when the 300 ms limit stops the test, and the
// second starts only after that, as the next step of the body
it('starts the next child after it was stopped', async () => {
  await child('chain-first', 400);
  await child('chain-next', 400);
});
