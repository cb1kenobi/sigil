import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';

/**
 * The parser takes argv as long as the stack of a thread with a quarter of
 * Node's default stack, which is as long as it takes to prove that it never
 * spreads it (SIG-769).
 *
 * `200,000 argv values threw RangeError` in `packages/sigil/test/parser/` counts
 * the widest call of the array methods it wraps, which is machine independent
 * and sees nothing else: `fn.apply(null, inputs)`, or a spread into a function
 * an app wrote, is a spread it does not wrap. A real overflow sees every one.
 * That used to be a million values in the test's own worker, 6.7 s on a CI runner
 * that took 0.4 s on a laptop, because a vitest worker's stack is four times a
 * main thread's. A `Worker` takes its stack size as an option, so the overflow
 * point is moved down to where a few tens of thousands of values cross it
 * instead of up to where the machine is slow.
 *
 * It lives here because a worker cannot load the parser's TypeScript source --
 * Node strips types and does not rewrite the `.js` specifiers -- so it loads the
 * built package, which is also what this package's tests are allowed to need.
 */

/**
 * The thread's stack in MB, which is a V8 limit and not a thread allocation:
 * Node makes the thread's stack 4 MB whatever this says, so a smaller number is
 * the same on every platform.
 */
const stackSizeMb = 0.5;

/**
 * Argument count at which a bare `[].push(...values)` was measured to overflow
 * at that size, 35,955 on node 24 (101,473 at 1 MB, 232,572 at 2 MB, 494,710 at
 * 4 MB -- it scales with the limit), and what the tests use is about twice that.
 * The worker checks the premise itself and reports `bare`, so a node whose limit
 * moved fails on that and not by passing vacuously.
 */
const count = 80_000;

/** What runs in the worker: a parse of `count` values, by the built package's `main()`. */
const WORKER = `
const { parentPort, workerData } = require('node:worker_threads');
(async () => {
  const { main } = await import(workerData.url);
  const values = Array.from({ length: workerData.count }, (_, i) => 'f' + i);
  const outcome = (error) => (error instanceof Error ? error.name + ': ' + error.message : String(error));
  let bare;
  try {
    [].push(...values);
    bare = 'did not overflow';
  } catch (error) {
    bare = outcome(error);
  }
  let parsed;
  try {
    const run = ({ _, argv }) => ({ extra: _.length, files: argv.files?.length, last: _[_.length - 1] });
    parsed = workerData.path === 'variadic'
      ? await main({ argv: values, schema: { args: ['<files...>'], run }, settings: { errorHandler: false } })
      : await main({
          argv: ['--', ...values],
          schema: { run },
          settings: { allowExtraArguments: true, errorHandler: false },
        });
  } catch (error) {
    parsed = outcome(error);
  }
  parentPort.postMessage({ bare, parsed });
})();
`;

/** Parses `count` values in a thread with a small stack, down the path named. */
function parseInSmallStack(path: 'variadic' | 'terminator'): Promise<{
  bare: string;
  parsed: unknown;
}> {
  const url = pathToFileURL(createRequire(import.meta.url).resolve('@ttylabs/sigil')).href;
  return new Promise((settle, fail) => {
    const worker = new Worker(WORKER, {
      eval: true,
      resourceLimits: { stackSizeMb },
      workerData: { count, path, url },
    });
    worker.on('message', settle);
    worker.on('error', fail);
  });
}

describe('argv as long as a small stack', () => {
  it('should take values past what a spread fits for a variadic argument', async () => {
    const { bare, parsed } = await parseInSmallStack('variadic');
    // the premise: this many arguments is more than the thread's stack takes
    expect(bare).toMatch(/^RangeError: Maximum call stack size exceeded/);
    expect(parsed).toEqual({ extra: count, files: count, last: `f${count - 1}` });
  });

  it('should take values past what a spread fits after the terminator', async () => {
    const { bare, parsed } = await parseInSmallStack('terminator');
    expect(bare).toMatch(/^RangeError: Maximum call stack size exceeded/);
    expect(parsed).toEqual({ extra: count, last: `f${count - 1}` });
  });
});
