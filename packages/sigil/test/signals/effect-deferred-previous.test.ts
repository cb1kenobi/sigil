/**
 * A wrapper that calls the previous error handler later keeps its call's `crashes` (SIG-931).
 *
 * SIG-918 let a wrapper that calls `previous(error)` inside its own handler keep the slot
 * of the `main()` call the error came from, by way of a variable `handOver()` sets around the
 * call. One that keeps `previous` and calls it from a timer, a promise or a listener is
 * outside that call, and the default report asked whichever `main()` was running, which
 * from a listener is none. The slot travels with the error object now.
 *
 * A file of its own, since `DEBUG` is read once at the debug module's load.
 */

import { main } from '../../src/index.js';
import { effect, setErrorHandler, State } from '../../src/signals/index.js';
import type { Schema } from '../../src/types.js';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.DEBUG = 'sigil:error';
});

const GENERIC =
  'Error: Something went wrong. Run it again with DEBUG=sigil:error set to see what happened.\n';
const SECRET = '[SIGIL_SECRET] a thing the app author broke';

let stderr: string[];
let spies: Array<ReturnType<typeof vi.spyOn>>;
let exitCode: typeof process.exitCode;

beforeEach(() => {
  stderr = [];
  exitCode = process.exitCode;
  process.exitCode = undefined;
  spies = [
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
      stderr.push(String(chunk));
      return true;
    }) as never),
    // `DEBUG=sigil:error` logs the whole error here
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as never),
  ];
});

afterEach(() => {
  setErrorHandler(undefined);
  for (const spy of spies) {
    spy.mockRestore();
  }
  process.exitCode = exitCode;
});

/** A schema whose one command runs `body`, and what `crashes` it says. */
function app(body: () => void, crashes: 'message' | 'stack'): Schema {
  return { name: 'app', settings: { crashes }, commands: { go: { run: body } } };
}

/** How a wrapper puts off the call to `previous`. */
type Defer = (call: () => void, emitter: EventEmitter) => void;

const deferrals: Record<string, Defer> = {
  'a timer': (call) => {
    setTimeout(call, 0);
  },
  'a promise': (call) => {
    void Promise.resolve().then(call);
  },
  'an event listener': (call, emitter) => {
    emitter.once('later', call);
    setImmediate(() => emitter.emit('later'));
  },
};

/**
 * An effect made in the call, flushed from a listener, behind a handler that keeps
 * `previous` and calls it once the delivery is over.
 *
 * @param thrown - What the effect throws.
 * @param crashes - What the call says.
 * @param defer - How the wrapper puts the call off.
 */
async function deferred(thrown: () => unknown, crashes: 'message' | 'stack', defer: Defer) {
  const flush = new EventEmitter();
  const later = new EventEmitter();
  let delivered = 0;
  let called!: () => void;
  const finished = new Promise<void>((resolve) => (called = resolve));
  await main({
    argv: ['go'],
    schema: app(() => {
      const previous = setErrorHandler((error) => {
        delivered++;
        defer(() => {
          previous(error);
          called();
        }, later);
      });
      const count = new State(0);
      effect(() => {
        if (count.get() > 0) {
          throw thrown();
        }
      });
      flush.on('data', () => count.set(1));
    }, crashes),
  });
  flush.emit('data');
  await finished;
  return delivered;
}

describe('a wrapper that calls the previous handler after the delivery', () => {
  it.each(Object.keys(deferrals))('should print one generic line for %s', async (name) => {
    const delivered = await deferred(() => new TypeError(SECRET), 'message', deferrals[name]!);

    expect(delivered).toBe(1);
    expect(stderr.join('')).toBe(GENERIC);
  });

  it.each(Object.keys(deferrals))(
    'should print the whole message where the call said stack, for %s',
    async (name) => {
      await deferred(() => new TypeError(SECRET), 'stack', deferrals[name]!);

      expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
    }
  );

  it('should keep the slot of an error that is frozen', async () => {
    await deferred(() => Object.freeze(new TypeError(SECRET)), 'message', deferrals['a timer']!);

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should still ask the running call for an error it was never handed', async () => {
    const heard: Array<(error: unknown) => void> = [];
    await main({
      argv: ['go'],
      schema: app(() => {
        heard.push(setErrorHandler(() => undefined));
      }, 'message'),
    });
    heard[0]!(new TypeError(SECRET));

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
  });

  // the documented rule (SIG-937): an effect throws Error objects, and a thrown primitive has no
  // identity to carry the slot on, so a deferred call for one asks the running call
  it("should print a thrown string's whole message when its handler is called later, because the rule is to throw an Error", async () => {
    await deferred(() => SECRET, 'message', deferrals['a timer']!);

    expect(stderr.join('')).toBe(`Error in effect: ${SECRET}\n`);
  });

  /**
   * An effect and a handler made before any `main()`, so the effect has no slot of its own,
   * thrown inside one, and handed on from a listener the test emits on from outside it.
   */
  async function outside(thrown: unknown, crashes: 'message' | 'stack') {
    const later = new EventEmitter();
    const count = new State(0);
    let hold!: () => void;
    const held = new Promise<void>((resolve) => (hold = resolve));
    const previous = setErrorHandler((error) => {
      later.once('later', () => previous(error));
      hold();
    });
    const stop = effect(() => {
      if (count.get() > 0) {
        throw thrown;
      }
    });
    await main({ argv: ['go'], schema: app(() => count.set(1), crashes) });
    await held;
    later.emit('later');
    stop();
  }

  it('should keep the running call for an effect made outside any call', async () => {
    await outside(new TypeError(SECRET), 'message');

    expect(stderr.join('')).toBe(GENERIC);
  });

  it('should answer a reused error for the latest call and not an earlier one', async () => {
    const shared = new TypeError(SECRET);
    await outside(shared, 'stack');
    stderr.length = 0;
    // a second wrapper would be wrapped around the first, which is another test
    setErrorHandler(undefined);
    await outside(shared, 'message');

    expect(stderr.join('')).toBe(GENERIC);
  });
});
