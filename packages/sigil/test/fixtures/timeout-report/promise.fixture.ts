import { it } from 'vitest';

// a body that is only waiting on a promise nothing will settle, in a file with no child
// process at all: the setup file can see nothing end here, so how long it holds the file
// open is how long it waits with nothing to wait for
it('waits on a promise that never settles', async () => {
  await new Promise(() => {});
}, 300);
