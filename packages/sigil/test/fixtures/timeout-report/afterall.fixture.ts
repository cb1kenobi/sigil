import { spawn } from 'node:child_process';
import { afterAll, describe, it } from 'vitest';

let done: Promise<void>;

// the test passes and leaves the child running. The suite's afterAll is what
// waits for it, and that hook is what times out
describe('afterAll waits for a test', () => {
  it('starts a child and passes', () => {
    done = new Promise((resolve) => {
      spawn(process.execPath, ['-e', 'setTimeout(() => {}, 1200) // afterall-child']).on(
        'close',
        () => resolve()
      );
    });
  });
  afterAll(async () => {
    await done;
  });
});
