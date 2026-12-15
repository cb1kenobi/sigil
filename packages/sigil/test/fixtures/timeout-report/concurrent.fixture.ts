import { spawn } from 'node:child_process';
import { it } from 'vitest';

/** A child process that runs for 900 ms, named so two of them can be told apart. */
const child = (label: string): Promise<void> =>
  new Promise((resolve) => {
    spawn(process.execPath, ['-e', `setTimeout(() => {}, 900) // ${label}`]).on('close', () =>
      resolve()
    );
  });

// both are in flight together, each with its own child
it.concurrent('runs alpha', async () => {
  await child('child-alpha');
});

it.concurrent('runs beta', async () => {
  await child('child-beta');
});
