import { createEffects, effect, setErrorHandler, State } from '../../src/signals/index.js';
import { resetEffects } from '../../src/testing/index.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * `resetEffects()`, which stops what the default effect scope still holds (SIG-954).
 *
 * Every case reports through a handler of its own rather than the real stderr, so what a
 * reset does to a scope that gave up is read from what it said and not from a stream.
 */

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

let reported: string[];

beforeEach(() => {
  reported = [];
  setErrorHandler((error) => void reported.push(String((error as Error).message)));
});

afterEach(() => {
  // a reset that leaves something behind must not leave it for the next case
  resetEffects();
  setErrorHandler(undefined);
});

describe('resetEffects()', () => {
  it('should stop every effect the scope holds, running their cleanups', async () => {
    const n = new State(0);
    const ran: number[] = [];
    const cleaned: string[] = [];
    effect(() => {
      ran.push(n.get());
      return () => void cleaned.push('a');
    });
    effect(() => {
      ran.push(n.get() * 10);
      return () => void cleaned.push('b');
    });

    expect(resetEffects()).toBe(2);
    // last made, first stopped
    expect(cleaned).toEqual(['b', 'a']);

    n.set(1);
    await settle();
    expect(ran).toEqual([0, 0]);
  });

  it('should say nothing was left when nothing was', () => {
    const stop = effect(() => {});
    stop();

    expect(resetEffects()).toBe(0);
  });

  it('should count an effect made with nothing around it and not one made inside another', () => {
    effect(() => {
      effect(() => {});
      effect(() => {});
    });

    expect(resetEffects()).toBe(1);
  });

  it('should leave an effect a cleanup made in the set, for the next reset to find', async () => {
    const n = new State(0);
    const seen: number[] = [];
    effect(() => () => {
      effect(() => void seen.push(n.get()));
    });

    expect(resetEffects()).toBe(1);
    expect(resetEffects()).toBe(1);

    n.set(1);
    await settle();
    expect(seen).toEqual([0]);
  });

  it('should not count an effect whose first run threw, which nothing holds', () => {
    expect(() =>
      effect(() => {
        throw new Error('first run');
      })
    ).toThrow('first run');

    expect(resetEffects()).toBe(0);
  });

  it('should count an effect whose first run threw when its adopter holds the stop', () => {
    let held: (() => void) | undefined;
    expect(() =>
      effect(
        () => {
          throw new Error('first run');
        },
        { adopt: (stop) => void (held = stop) }
      )
    ).toThrow('first run');

    expect(resetEffects()).toBe(1);
    held?.();
    expect(resetEffects()).toBe(0);
  });

  it("should not count an effect made inside another scope's effect, which goes with its parent", async () => {
    const scope = createEffects();
    const n = new State(0);
    const seen: number[] = [];
    const stop = scope.effect(() => {
      n.get();
      effect(() => void seen.push(n.get()));
    });

    expect(resetEffects()).toBe(0);
    stop();
    n.set(1);
    await settle();
    expect(seen).toEqual([0]);
  });

  it("should not touch a scope made with createEffects(), which is its caller's", async () => {
    const scope = createEffects();
    const n = new State(0);
    const seen: number[] = [];
    const stop = scope.effect(() => void seen.push(n.get()));
    effect(() => {});

    expect(resetEffects()).toBe(1);
    n.set(1);
    await settle();
    expect(seen).toEqual([0, 1]);
    stop();
  });

  it('should stop all of them before it throws what the cleanups threw', async () => {
    const n = new State(0);
    const ran: number[] = [];
    effect(() => {
      n.get();
      ran.push(1);
      return () => {
        throw new Error('first cleanup');
      };
    });
    effect(() => {
      n.get();
      ran.push(2);
      return () => {
        throw new Error('second cleanup');
      };
    });
    effect(() => {
      n.get();
      ran.push(3);
    });

    let thrown: unknown;
    try {
      resetEffects();
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors.map((e: Error) => e.message)).toEqual([
      'second cleanup',
      'first cleanup',
    ]);
    // all three stopped, the third included, and the scope has nothing left to stop
    n.set(1);
    await settle();
    expect(ran).toEqual([1, 2, 3]);
    expect(resetEffects()).toBe(0);
  });

  it('should be safe from inside a flush, and the effects it stopped do not run again', async () => {
    const go = new State(false);
    const ran: string[] = [];
    // made first, so it is last in the drain's pass and the stop is of an effect already in
    // the snapshot that pass is working through
    effect(() => {
      if (go.get()) {
        ran.push('first');
      }
    });
    effect(() => {
      if (go.get()) {
        ran.push('resetter');
        expect(resetEffects()).toBe(3);
      }
    });
    effect(() => {
      if (go.get()) {
        ran.push('third');
      }
    });
    go.set(true);
    await settle();

    expect(ran).toEqual(['first', 'resetter']);
    expect(reported).toEqual([]);

    // and the scope is not wedged: what is made next runs
    const n = new State(0);
    const seen: number[] = [];
    effect(() => void seen.push(n.get()));
    n.set(1);
    await settle();
    expect(seen).toEqual([0, 1]);
  });

  it('should stop the effects of a scope that gave up on a cycle, so nothing reports again', async () => {
    const go = new State(false);
    const a = new State(0);
    const b = new State(0);
    effect(() => {
      if (go.get()) {
        b.set(a.get() + 1);
      }
    });
    effect(() => {
      if (go.get()) {
        a.set(b.get() + 1);
      }
    });
    go.set(true);
    await settle();

    // it gave up, once
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain('did not settle after 100 passes');

    expect(resetEffects()).toBe(2);
    reported.length = 0;

    // nothing is wedged and nothing reports again: an effect made now runs, and the cycle's
    // states can be written without anything answering
    const seen: number[] = [];
    const n = new State(0);
    effect(() => void seen.push(n.get()));
    a.set(100);
    n.set(1);
    await settle();
    expect(seen).toEqual([0, 1]);
    expect(reported).toEqual([]);
  });

  it('should stop the default scope effect in a chain of flushes that gave up', async () => {
    const other = createEffects();
    other.setErrorHandler(() => {});
    const go = new State(false);
    const a = new State(0);
    const b = new State(0);
    effect(() => {
      if (go.get()) {
        a.set(b.get() + 1);
      }
    });
    const stopOther = other.effect(() => {
      if (go.get()) {
        b.set(a.get() + 1);
      }
    });
    go.set(true);
    await settle();

    expect(reported.join('\n')).toContain('chained flushes');

    expect(resetEffects()).toBe(1);
    // the other scope is the caller's, and it is what keeps the chain going: stopped
    // by its owner, as a case does with `own()`
    stopOther();
    await settle();
    reported.length = 0;

    const seen: number[] = [];
    const n = new State(0);
    effect(() => void seen.push(n.get()));
    n.set(1);
    await settle();
    expect(seen).toEqual([0, 1]);
    expect(reported).toEqual([]);
  });

  it('should be reachable from the testing entry and from nothing an app imports', async () => {
    const testing = await import('../../src/testing/index.js');
    const signals = await import('../../src/signals/index.js');
    const renderer = await import('../../src/renderer/index.js');

    expect(testing.resetEffects).toBeTypeOf('function');
    for (const entry of [signals, renderer]) {
      expect(Object.keys(entry).filter((name) => /reset/i.test(name))).toEqual([]);
    }
  });
});
