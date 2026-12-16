/**
 * A grandchild that never stops writing, and does not start until its host has seen the
 * exit (SIG-1079, SIG-1144, SIG-1202).
 *
 * It is a module of its own because two cap tests run it: `spawn.test.ts` under Node, and
 * `bun-quiet-host.ts` under Bun, so one definition of the scenario is what both measure.
 */

import { HOLDS_PIPES } from './grandchild.js';

/**
 * The script of a parent that starts a grandchild, waits to hear that it is up, and leaves.
 * The grandchild floods stdout, which is the pipe the host reads, **once its stdin has ended**.
 *
 * Two things are ordered, and each by something the other side can only do after it:
 *
 * - **The exit does not race the grandchild's start (SIG-1144).** The grandchild says `r` on
 *   stderr, a pipe to its parent alone, once it is running, and the parent exits on that. A
 *   parent that left at once ended the wait at 250 ms with nothing read on a runner that was
 *   slow to start the grandchild.
 * - **The flood does not start before the host has seen the exit (SIG-1202).** A Bun host
 *   whose loop is already in the reads of a pipe that never empties does not deliver the
 *   child's `exit` at all: measured on 1.4.4, ten runs in ten, the event had not come 12 s
 *   after the parent left, which is the 40 s timeout of the cap test. So the grandchild reads
 *   stdin, which is the host's pipe to the child that the grandchild inherited, and the
 *   host ends it in its `exit` listener (`seenExit()`). The grandchild has not opened
 *   stdout until then, which is also what SIG-1099 asks of it: a node that exits restores the
 *   blocking mode it started with on a shared pipe.
 *
 * What is measured from there is the one thing the cap tests are about: a host that has the
 * exit and then meets a pipe that never goes quiet.
 *
 * @param execPath - The node to run the grandchild with.
 */
export function floodParent(execPath: string): string {
  const flood = `const b = 'x'.repeat(4096); const go = () => { while (process.stdout.write(b)); }; process.stdout.on('drain', go); process.stdout.write(b); go();`;
  const grandchild = `process.stdin.on('end', () => { ${flood} }); process.stdin.resume(); process.stderr.write('r');`;
  return `const c = require('node:child_process').spawn(${JSON.stringify(execPath)}, ['-e', ${JSON.stringify(grandchild)}], { ${HOLDS_PIPES}stdio: ['inherit', 'inherit', 'pipe'] }); c.stderr.once('data', () => process.exit(0));`;
}

/**
 * Tells the grandchild of `floodParent()` that the host has the exit, by ending the stdin it
 * inherited. Call it from the child's `exit` listener.
 *
 * `child_process` ends that stream itself when it reports an exit, and this is the same thing
 * said where a reader can see that the flood depends on it. It is idempotent, so whichever
 * of the two runs first, the grandchild hears it once.
 */
export function seenExit(child: { stdin?: { destroy(): unknown } | null }): void {
  child.stdin?.destroy();
}
