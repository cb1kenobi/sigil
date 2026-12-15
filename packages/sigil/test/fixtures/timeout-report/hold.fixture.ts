import { spawn } from 'node:child_process';
import { it } from 'vitest';

// a body nothing here can see end, so the hold is GRACE unless some other child
// is allowed to keep the file open
it('stalls on a promise', async () => {
  await new Promise(() => {});
});

// the child outlives GRACE. It is unref'd so the worker can exit without it:
// a pipe would hold the process open on its own, and the line would no longer
// be measuring the hold
it('leaves a child running and passes', () => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 12000) // unrelated'], {
    stdio: 'ignore',
  });
  child.unref();
}, 60_000);
