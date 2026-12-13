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
 * resolved, on a real clock, and whether the child's `close` followed once it was ended and
 * the process's hooks were let go. The emulator is a stub that counts what it was written: what is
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
// the grandchild says on stderr, a pipe to its parent alone, that it has written, and the parent
// exits on that, so the exit never races the grandchild's start (SIG-1144)
const chatter = `const b = 'x'.repeat(4096); const go = () => { while (process.stdout.write(b)); }; process.stdout.on('drain', go); process.stdout.write(b); process.stderr.write('r'); go();`;
const parent = `const c = require('node:child_process').spawn(${JSON.stringify(execPath)}, ['-e', ${JSON.stringify(chatter)}], { stdio: ['inherit', 'inherit', 'pipe'] }); c.stderr.once('data', () => process.exit(0));`;
const baseline = ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP'].reduce(
  (n, e) => n + process.listenerCount(e),
  0
);
const child = spawnInEmulator(vt, execPath, ['-e', parent]);
// `close` may come as soon as the pipes are given up, so it is listened for from the start
let closedAt: (closed: boolean) => void = () => {};
const closed = new Promise<boolean>((resolve) => {
  closedAt = resolve;
  child.process.once('close', () => resolve(true));
});
let exitedAt = 0;
child.process.once('exit', () => {
  exitedAt = performance.now();
});
await child.exited;
// timed from here, since `close` follows the exit by the wait itself
setTimeout(() => closedAt(false), 5000).unref();
const waited = Math.round(performance.now() - exitedAt);
child.kill();
const hooks = (): number =>
  ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP'].reduce((n, e) => n + process.listenerCount(e), 0);
const didClose = await closed;
const runtime = 'Bun' in globalThis ? 'bun' : 'node';
const result = {
  runtime,
  waited,
  read: reads > 0,
  closed: didClose,
  left: hooks() - baseline,
};
process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(0));
