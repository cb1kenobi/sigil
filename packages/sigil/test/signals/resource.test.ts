import { createResource, createRoot } from '../../src/renderer/index.js';
import { createEffects, effect, resource, State } from '../../src/signals/index.js';
import { afterEach, describe, expect, it } from 'vitest';

interface Deferred<T> {
  readonly promise: Promise<T>;
  reject(error: unknown): void;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

/** Lets the default microtask scheduler flush and a settled promise's callbacks run. */
async function settled(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

/** A loader whose every call waits for the test to answer it, and which records what it was given. */
function loader() {
  const calls: { answer: Deferred<string>; key: string; signal: AbortSignal }[] = [];
  return {
    calls,
    load: (key: string, signal: AbortSignal): Promise<string> => {
      const answer = deferred<string>();
      calls.push({ answer, key, signal });
      return answer.promise;
    },
  };
}

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) {
    stop();
  }
});

/** A resource that is disposed when the test ends, so one never outlives it. */
function make<V>(res: ReturnType<typeof resource<string, V>>) {
  stops.push(res.dispose);
  return res;
}

describe('resource', () => {
  it('should load from the key, and read undefined until it lands', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    const res = make(resource(() => key.get(), load));
    expect(res.get()).toBeUndefined();
    expect(res.pending()).toBe(true);
    expect(calls.map((call) => call.key)).toEqual(['a']);

    calls[0]!.answer.resolve('A');
    await settled();
    expect(res.get()).toBe('A');
    expect(res.pending()).toBe(false);
  });

  it('should read the initial value before the first load lands', () => {
    const { load } = loader();
    const res = make(resource(() => 'a', load, { initial: 'none' }));
    expect(res.get()).toBe('none');
    expect(res.pending()).toBe(true);
  });

  it('should drop a late answer from a superseded load', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    const res = make(resource(() => key.get(), load));
    key.set('b');
    await settled();
    expect(calls.map((call) => call.key)).toEqual(['a', 'b']);

    calls[1]!.answer.resolve('B');
    await settled();
    // `a` answers last, and is not the answer any more
    calls[0]!.answer.resolve('A');
    await settled();
    expect(res.get()).toBe('B');
    expect(res.pending()).toBe(false);
  });

  it('should drop an answer that lands after the key changed but before the effect ran', async () => {
    // a frame scheduler runs the effect up to a frame after the write, and the old
    // key's answer can land in between
    const scope = createEffects();
    const queued: (() => void)[] = [];
    scope.setScheduler((run) => queued.push(run));
    const key = new State('a');
    const { calls, load } = loader();
    const res = resource(() => key.get(), load, { effect: scope.effect });
    stops.push(res.dispose);
    key.set('b');
    calls[0]!.answer.resolve('A');
    await settled();
    expect(res.get()).toBeUndefined();
    expect(res.pending()).toBe(true);
    for (const run of queued.splice(0)) {
      run();
    }
    expect(calls.map((call) => call.key)).toEqual(['a', 'b']);
    calls[1]!.answer.resolve('B');
    await settled();
    expect(res.get()).toBe('B');
  });

  it('should abort the load it superseded, and only that one', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    make(resource(() => key.get(), load));
    expect(calls[0]!.signal.aborted).toBe(false);
    key.set('b');
    await settled();
    expect(calls[0]!.signal.aborted).toBe(true);
    expect(calls[1]!.signal.aborted).toBe(false);
  });

  it('should hold the last value while the next one loads', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    const res = make(resource(() => key.get(), load));
    calls[0]!.answer.resolve('A');
    await settled();

    key.set('b');
    await settled();
    expect(res.get()).toBe('A');
    expect(res.pending()).toBe(true);
    calls[1]!.answer.resolve('B');
    await settled();
    expect(res.get()).toBe('B');
  });

  it('should abort the load in flight on disposal, and drop its answer', async () => {
    const { calls, load } = loader();
    const res = resource(() => 'a', load);
    res.dispose();
    expect(calls[0]!.signal.aborted).toBe(true);
    calls[0]!.answer.resolve('A');
    await settled();
    expect(res.get()).toBeUndefined();
  });

  it('should keep an error and rethrow it from get(), not from error()', async () => {
    const { calls, load } = loader();
    const res = make(resource(() => 'a', load));
    const boom = new Error('boom');
    calls[0]!.answer.reject(boom);
    await settled();
    expect(res.error()).toBe(boom);
    expect(() => res.get()).toThrow(boom);
    expect(res.pending()).toBe(false);
  });

  it('should clear the error when a later load succeeds, and keep it while one runs', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    const res = make(resource(() => key.get(), load));
    calls[0]!.answer.resolve('A');
    await settled();
    key.set('b');
    await settled();
    const boom = new Error('boom');
    calls[1]!.answer.reject(boom);
    await settled();
    key.set('c');
    await settled();
    expect(res.error()).toBe(boom);
    expect(res.pending()).toBe(true);
    calls[2]!.answer.resolve('C');
    await settled();
    expect(res.error()).toBeUndefined();
    expect(res.get()).toBe('C');
  });

  it('should never report a superseded load, whether it failed or not', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    const res = make(resource(() => key.get(), load));
    key.set('b');
    await settled();
    calls[1]!.answer.resolve('B');
    // what an aborted read rejects with, long after it stopped mattering
    calls[0]!.answer.reject(new DOMException('aborted', 'AbortError'));
    await settled();
    expect(res.error()).toBeUndefined();
    expect(res.get()).toBe('B');
  });

  it('should drop the answer of a loader that ignores the abort', async () => {
    const key = new State('a');
    // answered by hand, in the order that matters, and not by timers a loaded runner is free to
    // run in another: `b` lands first and `a`, whose abort nothing honors, lands after it
    const { calls, load } = loader();
    const res = make(resource(() => key.get(), load));
    key.set('b');
    await settled();
    calls[1]!.answer.resolve('B');
    await settled();
    calls[0]!.answer.resolve('A');
    await settled();
    // `a` finished last and was not stopped by anything but being dropped
    expect(res.get()).toBe('B');
  });

  it('should answer an error of the key itself, and recover when it stops throwing', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    const res = make(
      resource(() => {
        if (key.get() === 'bad') {
          throw new Error('no key');
        }
        return key.get();
      }, load)
    );
    key.set('bad');
    await settled();
    expect(res.error()).toMatchObject({ message: 'no key' });
    expect(res.pending()).toBe(false);
    expect(calls[0]!.signal.aborted).toBe(true);
    key.set('c');
    await settled();
    calls[1]!.answer.resolve('C');
    await settled();
    expect(res.get()).toBe('C');
  });

  it('should read a throw from the loader itself as the error', () => {
    const boom = new Error('sync');
    const res = make(
      resource(
        () => 'a',
        () => {
          throw boom;
        }
      )
    );
    expect(res.error()).toBe(boom);
    expect(res.pending()).toBe(false);
  });

  it('should say an error when a load rejects with nothing', async () => {
    const res = make(
      resource(
        () => 'a',
        () => Promise.reject<string>(undefined)
      )
    );
    await settled();
    expect(res.error()).toBeInstanceOf(Error);
    expect(() => res.get()).toThrow();
  });

  it('should not load again for a key that compares equal', async () => {
    const n = new State(1);
    const { calls, load } = loader();
    make(
      resource(
        () => ({ parity: n.get() % 2 }),
        (k, signal) => load(String(k.parity), signal),
        { equals: (a, b) => a.parity === b.parity }
      )
    );
    n.set(3);
    await settled();
    expect(calls).toHaveLength(1);
    n.set(4);
    await settled();
    expect(calls).toHaveLength(2);
  });

  it('should notify a reader of pending() only when pending changes', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    const res = make(resource(() => key.get(), load));
    let runs = 0;
    stops.push(
      effect(() => {
        res.pending();
        runs++;
      })
    );
    expect(runs).toBe(1);
    key.set('b');
    await settled();
    // still pending, from `a` to `b`: nothing for a reader of the flag to hear
    expect(runs).toBe(1);
    calls[1]!.answer.resolve('B');
    await settled();
    expect(runs).toBe(2);
  });

  it('should read the held value from latest() while an error is held, where get() throws', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    const res = make(resource(() => key.get(), load, { initial: 'none' }));
    expect(res.latest()).toBe('none');
    calls[0]!.answer.resolve('A');
    await settled();
    key.set('b');
    await settled();
    const boom = new Error('boom');
    calls[1]!.answer.reject(boom);
    await settled();
    expect(() => res.get()).toThrow(boom);
    expect(res.latest()).toBe('A');
    expect(res.error()).toBe(boom);
  });

  it('should track latest(), so a reader hears the value change while an error is held', async () => {
    const key = new State('a');
    const { calls, load } = loader();
    const res = make(resource(() => key.get(), load));
    const seen: (string | undefined)[] = [];
    stops.push(effect(() => void seen.push(res.latest())));
    calls[0]!.answer.resolve('A');
    await settled();
    key.set('b');
    await settled();
    calls[1]!.answer.reject(new Error('boom'));
    await settled();
    // a failed load leaves the value alone, so there is nothing for latest() to announce
    expect(seen).toEqual([undefined, 'A']);
    key.set('c');
    await settled();
    calls[2]!.answer.resolve('C');
    await settled();
    expect(seen).toEqual([undefined, 'A', 'C']);
  });
});

describe('createResource', () => {
  it('should abort the load in flight when its owner is disposed', async () => {
    const { calls, load } = loader();
    const key = new State('a');
    let res!: ReturnType<typeof createResource<string, string>>;
    const dispose = createRoot((stop) => {
      res = createResource(() => key.get(), load);
      return stop;
    });
    expect(calls[0]!.signal.aborted).toBe(false);
    dispose();
    expect(calls[0]!.signal.aborted).toBe(true);
    calls[0]!.answer.resolve('A');
    await settled();
    expect(res.get()).toBeUndefined();
    // and a key that changes after that starts nothing
    key.set('b');
    await settled();
    expect(calls).toHaveLength(1);
  });
});
