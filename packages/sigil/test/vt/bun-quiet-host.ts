import type { Emulator } from '../../src/vt/emulator.js';
import { spawnInEmulator } from '../../src/vt/spawn.js';

/**
 * A grandchild that never stops writing, with Bun as the host, run by `spawn.test.ts`
 * (SIG-1079).
 *
 * Bun reads a pipe that keeps producing in a loop that serves neither its timers nor its
 * immediates, so the 2 s cap that Node keeps by a timer is not kept by one there. Only a Bun
 * process can measure that. Arguments: the node to run the children with. It prints, as JSON
 * on one line, the runtime it ran under and how long after the child exited `exited`
 * resolved, on a real clock. The emulator is a stub that counts what it was written: what is
 * measured is the wait.
 */
const [execPath] = process.argv.slice(2);
if (execPath === undefined) {
  throw new Error('usage: bun bun-quiet-host.ts <node>');
}
let reads = 0;
const vt = {
  cols: 80,
  rows: 6,
  write: () => {
    reads++;
  },
  on: () => () => {},
} as unknown as Emulator;
// writes as fast as the pipe takes it and no faster, so it costs the machine nothing when
// nobody reads
const chatter = `const b = 'x'.repeat(4096); const go = () => { while (process.stdout.write(b)); }; process.stdout.on('drain', go); go();`;
const child = spawnInEmulator(vt, execPath, [
  '-e',
  `require('node:child_process').spawn(${JSON.stringify(execPath)}, ['-e', ${JSON.stringify(chatter)}], { stdio: 'inherit' }).unref()`,
]);
let exitedAt = 0;
child.process.once('exit', () => {
  exitedAt = performance.now();
});
await child.exited;
const waited = Math.round(performance.now() - exitedAt);
child.kill();
const runtime = 'Bun' in globalThis ? 'bun' : 'node';
process.stdout.write(`${JSON.stringify({ runtime, waited, read: reads > 0 })}\n`, () =>
  process.exit(0)
);
