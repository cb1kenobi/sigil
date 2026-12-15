import { spawn } from 'node:child_process';
import { it } from 'vitest';

// a test that is stopped and then seen to finish is over, and a server it left
// running is charged to it. It is unref'd so the worker can exit without it.
// The body outlives the 300 ms limit so that the test is stopped with the child
// already charged to it
it('times out, finishes, and leaves a server running', async () => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 12000) // left-server'], {
    stdio: 'ignore',
  });
  child.unref();
  await new Promise((resolve) => setTimeout(resolve, 600));
});

// a body nothing can see end, with no child of its own. The hold for it is
// GRACE, and the server above, whose test is over, must not stretch it
it('stalls on a promise after it', async () => {
  await new Promise(() => {});
});
