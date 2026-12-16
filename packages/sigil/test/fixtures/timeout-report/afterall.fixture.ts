import { spawn } from 'node:child_process';
import { afterAll, describe, it } from 'vitest';

let done: Promise<void>;

/** How long the child lives, and so what the report's figure for it comes to. */
const CHILD_MS = 1800;
/** The hook's own limit: how long into the child's life the stop falls. */
const HOOK_MS = 800;

// the test passes and leaves the child running. The suite's afterAll is what
// waits for it, and that hook is what times out. The limit is given to the hook
// itself and is well into the child's life, so a figure measured from the stop
// and not from the spawn is 0.8 s short of the child's life, which a floor a
// quarter of a second under it can tell apart, where the config's 300 ms could not
describe('afterAll waits for a test', () => {
  it('starts a child and passes', () => {
    done = new Promise((resolve) => {
      spawn(process.execPath, ['-e', `setTimeout(() => {}, ${CHILD_MS}) // afterall-child`]).on(
        'close',
        () => resolve()
      );
    });
  });
  afterAll(async () => {
    await done;
  }, HOOK_MS);
});
