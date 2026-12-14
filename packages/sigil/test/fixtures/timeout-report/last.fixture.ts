import { spawn } from 'node:child_process';
import { it } from 'vitest';

/** A child process that runs for `ms`, and a promise for when it has closed. */
const child = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    spawn(process.execPath, ['-e', `setTimeout(() => {}, ${ms})`]).on('close', () => resolve());
  });

// the only test in its file, so the file ends the moment it is stopped, and what is
// said of it afterwards is said because the file was held open: a chain of two
// children, the second of which starts after the first has gone
it('is the last test of its file', async () => {
  await child(500);
  await child(500);
}, 300);
