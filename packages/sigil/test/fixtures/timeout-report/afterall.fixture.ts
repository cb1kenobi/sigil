import { spawn } from 'node:child_process';
import { writeSync } from 'node:fs';
import { afterAll, describe, it } from 'vitest';

let done: Promise<void>;

/** How long the child lives. */
const CHILD_MS = 1500;
/** The hook's own limit: how far into the child's life the stop falls. */
const HOOK_MS = 800;

// the test passes and leaves the child running. The suite's afterAll is what
// waits for it, and that hook is what times out. The hook has a limit of its own,
// unlike the rest of the file's 300 ms, because it falls well into the child's
// life: a figure counted from the stop and not from the spawn is then 0.5 s short
// of the right one, which the test can tell apart and the config's 300 ms could not.
//
// The fixture also times the child itself, from the line after `spawn()` returns
// to an `exit` listener that runs before the report's, and writes it to stderr.
// That interval is inside the report's whatever the load, so the report's figure
// can be required to reach it. A constant would have to guess how late the loaded
// parent gets back from `spawn()`
describe('afterAll waits for a test', () => {
  it('starts a child and passes', () => {
    done = new Promise((resolve) => {
      const child = spawn(process.execPath, [
        '-e',
        `setTimeout(() => {}, ${CHILD_MS}) // afterall-child`,
      ]);
      const began = performance.now();
      child.prependOnceListener('exit', () => {
        writeSync(2, `[afterall-child] ran ${Math.round(performance.now() - began)} ms\n`);
      });
      child.on('close', () => resolve());
    });
  });
  afterAll(async () => {
    await done;
  }, HOOK_MS);
});
