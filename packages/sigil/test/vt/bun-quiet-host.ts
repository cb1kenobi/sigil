import type { Emulator } from '../../src/vt/emulator.js';
import { spawnInEmulator } from '../../src/vt/spawn.js';
import { twoTurns } from '../turns.js';
import { floodParent, seenExit } from './flood.js';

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
const baseline = ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP'].reduce(
  (n, e) => n + process.listenerCount(e),
  0
);
// the grandchild writes as fast as the pipe takes it and no faster, so it costs the machine nothing
// when nobody reads, and not before this host has seen the exit (`flood.ts`)
const child = spawnInEmulator(vt, execPath, ['-e', floodParent(execPath)]);
// the test reads these, on the pipe it runs this host over, to say what a host that never
// finished was waiting for: its pid, to take the group down, and how far it got
const trace = (line: string): void => void process.stderr.write(`${line}\n`);
trace(`child ${child.process.pid}`);
// `close` may come as soon as the pipes are given up, so it is listened for from the start
let closedAt: (closed: boolean) => void = () => {};
const closed = new Promise<boolean>((resolve) => {
  closedAt = resolve;
  child.process.once('close', () => resolve(true));
});
let exitedAt = 0;
child.process.once('exit', () => {
  exitedAt = performance.now();
  trace('exit');
  seenExit(child.process);
});
await child.exited;
trace('exited');
// timed from here, since `close` follows the exit by the wait itself
setTimeout(() => closedAt(false), 5000).unref();
const waited = Math.round(performance.now() - exitedAt);
child.kill();
const hooks = (): number =>
  ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP'].reduce((n, e) => n + process.listenerCount(e), 0);
const didClose = await closed;
// a signal listener stays for two turns after the last group is let go
await twoTurns();
const runtime = 'Bun' in globalThis ? 'bun' : 'node';
const result = {
  runtime,
  waited,
  read: reads > 0,
  closed: didClose,
  left: hooks() - baseline,
};
process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(0));
