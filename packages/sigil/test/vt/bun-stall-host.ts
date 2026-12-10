import { stallScenario } from './stall-host.js';

/**
 * The stall scenario with Bun as the host, run by `spawn.test.ts` (SIG-1072).
 *
 * Bun reads a pipe later in its loop than Node does, which is why the grace yields twice,
 * and that is a detail of the runtime that only a Bun host can measure. Arguments: the
 * node to run the children with, an empty directory, and the stall in milliseconds. It
 * prints what the screen held when the exit was reported, as JSON on one line.
 */
const [execPath, dir, stall] = process.argv.slice(2);
if (execPath === undefined || dir === undefined || stall === undefined) {
  throw new Error('usage: bun bun-stall-host.ts <node> <dir> <stallMs>');
}
const { child, text } = await stallScenario({ execPath, dir, stallMs: Number(stall) });
child.kill();
const runtime = 'Bun' in globalThis ? 'bun' : 'node';
process.stdout.write(`${JSON.stringify({ runtime, text })}\n`, () => process.exit(0));
