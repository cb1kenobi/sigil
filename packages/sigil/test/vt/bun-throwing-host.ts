import { createEmulator } from '../../src/vt/emulator.js';
import { spawnInEmulator } from '../../src/vt/spawn.js';

/**
 * An emulator listener that throws on every write, with Bun as the host and nothing but
 * `uncaughtException` to catch it, run by `spawn.test.ts` (SIG-1518).
 *
 * Arguments: the node to run the child with. It prints, as JSON on one line, the runtime it
 * ran under, the lines on the screen, whether the error was an uncaught exception, and the
 * child's exit code.
 */
const [execPath] = process.argv.slice(2);
if (execPath === undefined) {
  throw new Error('usage: bun bun-throwing-host.ts <node>');
}
let uncaught = 0;
process.on('uncaughtException', () => {
  uncaught++;
});
const vt = createEmulator({ cols: 40, rows: 8 });
vt.on('change', () => {
  throw new Error('boom');
});
// a line on each pipe in turn, far enough apart that each is a read of its own
const script = `let i = 0;
const timer = setInterval(() => {
  const stream = i % 2 ? process.stderr : process.stdout;
  stream.write((i % 2 ? 'err' : 'out') + (i >> 1) + '\\n');
  if (++i === 6) clearInterval(timer);
}, 100);`;
const child = spawnInEmulator(vt, execPath, ['-e', script]);
const { code } = await child.exited;
const result = {
  runtime: 'Bun' in globalThis ? 'bun' : 'node',
  // two pipes have no order between them
  lines: vt.text().filter(Boolean).sort(),
  uncaught: uncaught > 0,
  code,
};
process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(0));
