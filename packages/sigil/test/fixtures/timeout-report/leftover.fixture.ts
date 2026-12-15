import { spawn } from 'node:child_process';
import { it } from 'vitest';

/** Resolves when the leftover callback's child has closed. */
let resolveExited: () => void = () => {};
const exited = new Promise<void>((resolve) => {
  resolveExited = resolve;
});

// the callback is created as the body returns, so it keeps this test's async
// context and runs after vitest has read the body's end. One spawn, after that
// read, is a callback that outlived the test, and it must not be charged to it
it('finishes and a callback it left behind spawns', async () => {
  await new Promise((resolve) => setTimeout(resolve, 400));
  setTimeout(() => {
    spawn(process.execPath, ['-e', '/* leftover-child */']).once('close', () => resolveExited());
  }, 0);
});

// this starts when the test above is stopped, which is before its body returns.
// waiting for the close is what makes a charged child's line exist on a slow
// process start. The file's 300 ms limit is too tight for that wait
it('waits for the leftover child to exit', { timeout: 5000 }, async () => {
  await exited;
});
