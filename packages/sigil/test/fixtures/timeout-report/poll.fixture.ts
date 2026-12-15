import { spawn } from 'node:child_process';
import { it } from 'vitest';

/** One short-lived child, the way a wait-for loop polls. */
const once = (): Promise<void> =>
  new Promise((resolve) => {
    spawn(process.execPath, ['-e', '/* poll-child */']).on('close', () => resolve());
  });

// the limit stops the test during the sleep. The loop is what the body does
// afterwards, and twelve is more than the three exit lines a record may print
it('polls with a child', async () => {
  await new Promise((resolve) => setTimeout(resolve, 400));
  for (let i = 0; i < 12; i++) {
    await once();
  }
});
