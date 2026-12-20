/**
 * The `fs.watch` source: the climb, the re-target and the one watcher per
 * directory.
 *
 * `node:fs` is wrapped the way `atomic-temp.test.ts` wraps it, and for its
 * reason: which directory the source ended up watching is visible nowhere
 * outside, and the alternative is a seam whose only reader would be this file.
 * The real `statSync` runs and the real directories are made; what the wrapper
 * adds is a record of which paths `fs.watch` was called with, a handle on the
 * listener so an event can be delivered with no sleeping, and a way to make one
 * call fail.
 *
 * A file of its own, because `vi.mock` is hoisted and module-wide: every test in
 * the file it sat in would run through the wrapper, which is a thing nobody
 * reading those tests would expect.
 *
 * What is **not** here is whether `fs.watch` really behaves the way this source
 * is built around -- that a file watch dies after the first atomic replace, that
 * a directory watch does not, and that an event in `a` says nothing about
 * `a/b/config.json`. Those are claims about the platform rather than about this
 * code, and `watch-real.test.ts` is where they are measured.
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** One entry per `fs.watch` call, as `watch <path>`. */
const calls: string[] = [];

/** The live watchers, so an event can be delivered and a close counted. */
interface Fake {
  closed: boolean;
  errors: ((e: Error) => void)[];
  fire: () => void;
  /** What `fs.watch` was given, because `persistent: false` is a claim. */
  opts: unknown;
  path: string;
}
const live: Fake[] = [];

/** Which call should fail next, and how many times. */
let failWatch = 0;

/** Whether a failing `fs.watch` also removes the directory it was given. */
let vanishOnFail = false;

/** Whether `close()` should throw, which a torn-down watcher really does. */
let failClose = false;

/** One entry per `fs.watchFile` call, as `poll <path> <interval> <persistent>`. */
const polls: string[] = [];

/** The listeners `fs.watchFile` was handed, so a removal can name which. */
const listeners: unknown[] = [];

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();

  return {
    ...real,
    // the **listener** is recorded as well as the path, because that is the
    // whole of what the poll disposer claims: `unwatchFile(path, listener)`
    // removes that one, where `unwatchFile(path)` removes *every* listener for
    // the path -- including another config's. The first version of the wrapper
    // discarded it, so the test for the disposer could only assert that a
    // second `stop()` does not throw, which a no-op disposer passes too. Found
    // by review
    unwatchFile(path: string, listener?: unknown): void {
      polls.push(`unwatch ${path} ${listener === undefined ? 'all' : listeners.indexOf(listener)}`);
    },
    watchFile(
      path: string,
      opts: { interval: number; persistent: boolean },
      listener: unknown
    ): unknown {
      listeners.push(listener);
      polls.push(`poll ${path} ${opts.interval} ${opts.persistent}`);
      return undefined;
    },
    watch(path: string, opts: unknown, listener: (t: string, n: string) => void): unknown {
      calls.push(`watch ${path}`);
      if (failWatch > 0) {
        failWatch--;
        // the directory can be made to vanish with the failure, which is the
        // only shape that makes the climb climb: a failure over a directory that
        // is still there is not the directory vanishing, and retrying the same
        // level cannot help
        if (vanishOnFail) {
          rmSync(path, { force: true, recursive: true });
        }
        const e = new Error('ENOENT') as Error & { code: string };
        e.code = 'ENOENT';
        throw e;
      }

      const it: Fake = {
        closed: false,
        errors: [],
        fire: () => listener('rename', 'config.json'),
        opts,
        path,
      };
      live.push(it);

      return {
        close(): void {
          it.closed = true;
          if (failClose) {
            throw new Error('already gone');
          }
        },
        on(event: string, handler: (e: Error) => void): void {
          if (event === 'error') {
            it.errors.push(handler);
          }
        },
      };
    },
  };
});

const { createSource, REARM_MAX_WAIT, REARM_SETTLE } = await import('../../src/config/watch.js');
// after the mock and through it, exactly as the subject reaches it: the source
// resolves with `realPathOf()`, so a fixture that spelled the expected path any
// other way is comparing against a second answer to the same question
const { realPathOf } = await import('../../src/config/atomic.js');
const realConfig = await import('../../src/config/index.js');

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sigil-watch-fs-'));
  calls.length = 0;
  listeners.length = 0;
  live.length = 0;
  polls.length = 0;
  failWatch = 0;
  vanishOnFail = false;
  failClose = false;
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

/** The watcher currently pointed at a path, if any. */
function watching(path: string): Fake | undefined {
  return live.find((it) => it.path === path && !it.closed);
}

describe('the fs source', () => {
  it('should watch the directory rather than the file', () => {
    // the one decision this whole module rests on: a rename swaps the inode, so
    // a watch on the path is watching a file nothing will write to again
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    createSource({})(join(dir, 'config.json'), () => {});
    expect(calls).to.deep.equal([`watch ${dir}`]);
  });

  it('should pass persistent: false, which is an FSWatcher unref', () => {
    // at construction rather than `unref()` afterwards, so there is no window
    // in which it is ref'd. Asserted on what `fs.watch` was handed, because the
    // claim is about the option: a count of calls would pass whatever it said
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    createSource({})(join(dir, 'config.json'), () => {});
    expect(live[0]?.opts).to.deep.equal({ persistent: false, recursive: false });
  });

  it('should watch the directory the real file is in, not the link', () => {
    // a symlinked config is a supported layout -- `write.test.ts` establishes
    // it as one and `writeAtomic()` resolves through the link on purpose -- so
    // an editor saving the real file replaces an entry in the **target's**
    // directory. Watching the link's own directory is watching a directory the
    // writer never writes in, and the config then answers stale values for the
    // life of the process.
    //
    // Asserted here rather than only in `watch-real.test.ts` because this is
    // the platform-independent half: macOS resolves the link for us -- FSEvents
    // is path-based, measured 6/6 -- so the real test is caught 1 run in 6 with
    // the resolution removed, while this is caught every time on every platform
    const dots = join(root, 'dotfiles');
    const conf = join(root, 'config');
    mkdirSync(dots);
    mkdirSync(conf);
    const real = join(dots, 'config.json');
    const link = join(conf, 'config.json');
    writeFileSync(real, '{}');
    symlinkSync(real, link);

    createSource({})(link, () => {});

    // through **the subject's own resolver** on both sides, because the answer
    // is physical and `/var` is itself a link on macOS -- a path compared
    // against another built the same way, which is this repository's own rule
    // about not spelling one twice.
    //
    // `realPathOf()` rather than `realpathSync`, which is the same rule one
    // step in and is what CI caught: the subject resolves with
    // `realpathSync.native` -- deliberately, because node's own `realpathSync`
    // begins with `path.resolve()` and collapses a `..` lexically where
    // `realpath(3)` does not -- and on Windows the two answer differently for
    // the same path, so this compared two one-element arrays that were not
    // equal. The comment here claimed "`realpathSync` on both sides" while the
    // subject's side was `.native`, which is the prose-against-code failure
    // that made it look checked
    expect(calls).to.deep.equal([`watch ${realPathOf(dots)}`]);
  });

  it('should fall back to the path as named where the real one cannot be found', () => {
    // `realPathOf()` **throws** for anything but the file not being there,
    // because for the writer a failed resolution means the write cannot land.
    // The watcher has a climb that walks past every way a path can be broken,
    // so for it a refusal is one more broken path -- and a throw here would
    // escape `#start()` and kill the whole watch. `ENOTDIR` from a parent that
    // is a regular file is the reachable one; the test above it is the same
    // path and is what caught this when the resolution was first added
    const notADir = join(root, 'cfg');
    writeFileSync(notADir, 'not a directory');

    expect(() => createSource({})(join(notADir, 'config.json'), () => {})).not.toThrow();
    expect(calls).to.deep.equal([`watch ${root}`]);
  });

  it('should climb past something that exists and is not a directory', () => {
    // `statSync()` succeeds for a file, so without asking whether it **is** a
    // directory the watch lands on one -- and then the climb never moves, since
    // a file cannot come to hold the config
    const notADir = join(root, 'cfg');
    writeFileSync(notADir, 'not a directory');
    createSource({})(join(notADir, 'config.json'), () => {});
    expect(calls).to.deep.equal([`watch ${root}`]);
  });

  it('should climb to the deepest existing ancestor of a missing directory', () => {
    // `fs.watch` on a missing path throws ENOENT, measured, and a config file
    // the user has not created yet is the ordinary case on a fresh install --
    // where neither the file nor its directory is there
    createSource({})(join(root, 'a', 'b', 'c', 'config.json'), () => {});
    expect(calls).to.deep.equal([`watch ${root}`]);
  });

  it('should re-target downward as the directories appear', () => {
    // which is **correctness** rather than tidiness: `recursive` is off, so an
    // event in `a` says nothing at all about a write to `a/b/config.json`.
    // Measured on a real filesystem in watch-real.test.ts
    const a = join(root, 'a');
    const b = join(a, 'b');
    const source = createSource({});
    source(join(b, 'config.json'), () => {});
    expect(calls).to.deep.equal([`watch ${root}`]);

    mkdirSync(a);
    watching(root)?.fire();
    expect(calls.at(-1)).toBe(`watch ${a}`);
    expect(watching(root)).toBeUndefined();

    mkdirSync(b);
    watching(a)?.fire();
    expect(calls.at(-1)).toBe(`watch ${b}`);
  });

  it('should re-target upward when the watched directory goes', () => {
    // the same rule both ways round, which is why there is one `retarget()`
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    const source = createSource({});
    source(join(dir, 'config.json'), () => {});
    expect(calls).to.deep.equal([`watch ${dir}`]);

    rmSync(dir, { recursive: true });
    watching(dir)?.fire();
    expect(calls.at(-1)).toBe(`watch ${root}`);
  });

  it('should tell the listeners when an error took the directory away', () => {
    // the error branch exists for the platforms where removing the watched
    // directory arrives as an error rather than an event -- and it re-targeted
    // without telling anybody, so `get()` went on answering the deleted file's
    // values for the life of the process. The probe cannot cover it: it tells
    // the listeners only where it **moved**, and the re-target here has already
    // moved. Found by review
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    let told = 0;
    createSource({ interval: 50 })(join(dir, 'config.json'), () => told++);
    const it = watching(dir);

    rmSync(dir, { recursive: true });
    it?.errors[0]?.(new Error('gone'));

    expect(calls.at(-1)).toBe(`watch ${root}`);
    expect(told).toBe(1);
  });

  it('should re-target rather than throw when an error arrives', () => {
    // an `error` event with no listener is an uncaught exception, which is the
    // rule the terminal's EPIPE guard is written for -- and this one really
    // fires, because the directory being watched is one somebody else may
    // delete. On macOS a removal arrives as an ordinary event instead, measured
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    createSource({})(join(dir, 'config.json'), () => {});
    const it = watching(dir);
    expect(it?.errors).toHaveLength(1);

    rmSync(dir, { recursive: true });
    expect(() => it?.errors[0]?.(new Error('gone'))).not.toThrow();
    expect(calls.at(-1)).toBe(`watch ${root}`);
  });

  it('should not re-watch where the deepest ancestor did not move', () => {
    // every event re-targets, so this is what keeps that from closing and
    // reopening a descriptor on each one
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    createSource({})(join(dir, 'config.json'), () => {});
    for (let i = 0; i < 3; i++) {
      watching(dir)?.fire();
    }
    expect(calls).to.deep.equal([`watch ${dir}`]);
  });

  it('should tell every listener in a directory, and only once per event', () => {
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    const source = createSource({});
    let a = 0;
    let b = 0;
    source(join(dir, 'one.json'), () => a++);
    source(join(dir, 'two.json'), () => b++);

    // one watcher for the two of them, which is what "one per directory"
    // comes to when the thing holding the count is the listener set
    expect(calls).to.deep.equal([`watch ${dir}`]);
    watching(dir)?.fire();
    expect([a, b]).to.deep.equal([1, 1]);
  });

  it('should keep the watcher until the last listener in the directory goes', () => {
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    const source = createSource({});
    const stopA = source(join(dir, 'one.json'), () => {});
    const stopB = source(join(dir, 'two.json'), () => {});

    stopA();
    expect(watching(dir)).toBeDefined();
    stopB();
    expect(watching(dir)).toBeUndefined();
  });

  it('should take a disposer called more than once', () => {
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    const source = createSource({});
    const stopA = source(join(dir, 'one.json'), () => {});
    const stopB = source(join(dir, 'two.json'), () => {});

    stopA();
    stopA();
    // without the latch the second call would take the other listener's
    // watcher down with it
    expect(watching(dir)).toBeDefined();
    stopB();
    expect(watching(dir)).toBeUndefined();
  });

  it('should take a disposer called again after the directory was re-registered', () => {
    // the sequence the latch is really for, which a two-listener fixture cannot
    // reach: both disposers called, so the entry is closed and removed from the
    // map, then a third file registered -- which makes a **new** entry -- then
    // the first disposer called again. Without the latch `held` is the old
    // entry, its listener set is empty, so it deletes the new entry from the map
    // and the next registration opens a second watcher on the same directory.
    // Found by review, after a sabotage had reported the latch as inert
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    const source = createSource({});
    const stopA = source(join(dir, 'one.json'), () => {});
    const stopB = source(join(dir, 'two.json'), () => {});
    stopA();
    stopB();
    expect(watching(dir)).toBeUndefined();

    source(join(dir, 'three.json'), () => {});
    expect(watching(dir)).toBeDefined();

    stopA();
    // still exactly one watcher for this directory, and a fourth registration
    // shares it rather than opening a second
    const was = calls.length;
    source(join(dir, 'four.json'), () => {});
    expect(calls.length).toBe(was);
    expect(live.filter((it) => it.path === dir && !it.closed)).toHaveLength(1);
  });

  it('should watch each directory separately', () => {
    const a = join(root, 'a');
    const b = join(root, 'b');
    mkdirSync(a);
    mkdirSync(b);
    const source = createSource({});
    source(join(a, 'config.json'), () => {});
    source(join(b, 'config.json'), () => {});
    expect(calls).to.deep.equal([`watch ${a}`, `watch ${b}`]);
  });

  it('should climb again where the directory it just found has gone', () => {
    // the only way `fs.watch` fails after a `statSync` said the directory is
    // there. The fixture has to **remove** it, which the first version did not:
    // it left the directory in place and expected two attempts at the same one,
    // which is the behaviour the retry fix deliberately stopped. Found by
    // following a review finding about the comment
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    failWatch = 1;
    vanishOnFail = true;
    createSource({})(join(dir, 'config.json'), () => {});
    // it tried the directory, the directory went, and it climbed one level
    expect(calls).to.deep.equal([`watch ${dir}`, `watch ${root}`]);
    expect(watching(root)).toBeDefined();
  });

  it('should not retry a level that is still there, which cannot have vanished', () => {
    // a failure over a directory that still exists is `EMFILE`, a watcher limit
    // or a permission -- and retrying the same level 32 times in a row, which
    // the probe then repeats every interval, is the recovery path amplifying
    // the pressure it is recovering from. Found by review
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    failWatch = 1000;
    createSource({ interval: 50 })(join(dir, 'config.json'), () => {});
    expect(calls).to.deep.equal([`watch ${dir}`]);
  });

  it('should give up rather than climb forever', () => {
    // a bound on the **depth** now rather than on the attempts, which is what
    // its own comment always claimed: reached only by something deleting a tree
    // underneath us as fast as we can walk it
    const deep = join(root, ...Array.from({ length: 50 }, (_, i) => `d${i}`));
    mkdirSync(deep, { recursive: true });
    failWatch = 1000;
    vanishOnFail = true;
    expect(() => createSource({})(join(deep, 'config.json'), () => {})).not.toThrow();
    expect(calls.length).toBeLessThan(40);
  });

  it('should survive a close that throws', () => {
    // `close()` can throw on a watcher the platform has already torn down, and
    // a teardown that threw would strand every other directory
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    const stop = createSource({})(join(dir, 'config.json'), () => {});
    failClose = true;
    expect(() => stop()).not.toThrow();
    // and `close()` was **reached**, which `not.toThrow()` alone cannot say: a
    // disposer that never called it passes that assertion too. The mock tracks
    // the flag whether or not the call threw. Found by review
    expect(live[0]?.closed).toBe(true);
  });

  it('should resolve a relative path, since a store may hold one', () => {
    // `expand()` normalizes rather than resolving, so a `json('./x.json')`
    // layer's own `source` is relative -- and `dirname('x.json')` is `.`
    createSource({})('x.json', () => {});
    expect(calls).to.deep.equal([`watch ${process.cwd()}`]);
  });
});

describe('the climb probe', () => {
  // the answer to the one thing no documentation would have said: a **cold**
  // watcher loses its event about 3% of the time under heavy parallel
  // filesystem load, and 0 of 30 times idle, where a warm one does not (0 of 40
  // replacements). In the steady state that costs latency and recovers; during
  // the climb it is **permanent**, because the event that creates the directory
  // is the only one that would ever move the watch down and a watcher created
  // microseconds earlier is exactly the cold one
  beforeEach(() => {
    vi.useFakeTimers();
    intervals.clear();
    // assigned rather than `vi.spyOn`'d: two of the tests below spy on these
    // same two globals themselves, and a second spy on a spied function is the
    // same spy, which then calls itself
    const set = globalThis.setInterval;
    const clear = globalThis.clearInterval;
    globalThis.setInterval = ((...args: Parameters<typeof set>) => {
      const handle = set(...args);
      intervals.add(handle);
      return handle;
    }) as never;
    globalThis.clearInterval = ((handle: Parameters<typeof clear>[0]) => {
      intervals.delete(handle);
      return clear(handle);
    }) as never;
    restore = () => {
      globalThis.setInterval = set;
      globalThis.clearInterval = clear;
    };
  });

  afterEach(() => {
    restore();
    vi.useRealTimers();
  });

  /**
   * The probes alive now, which `vi.getTimerCount()` cannot say: it counts the
   * one-shot re-read that every arming leaves as well, and that is not a probe.
   */
  const intervals = new Set<unknown>();
  let restore = (): void => {};
  const probes = (): number => intervals.size;

  it('should re-target with no event at all once the directory appears', () => {
    const a = join(root, 'a');
    const b = join(a, 'b');
    createSource({ interval: 100 })(join(b, 'config.json'), () => {});
    expect(calls).to.deep.equal([`watch ${root}`]);

    // no `fire()`: this is the dropped event
    mkdirSync(b, { recursive: true });
    vi.advanceTimersByTime(100);

    expect(calls.at(-1)).toBe(`watch ${b}`);
  });

  it('should tell the listeners when it moved, and not when it did not', () => {
    const b = join(root, 'a', 'b');
    let told = 0;
    createSource({ interval: 100 })(join(b, 'config.json'), () => told++);

    // nothing has appeared, so the probe has nothing to say -- and a directory
    // that never appears costs one statSync per interval rather than a read. The
    // one thing told is the re-read the arming itself left, once and not once an
    // interval
    vi.advanceTimersByTime(500);
    expect(told).toBe(1);

    mkdirSync(b, { recursive: true });
    vi.advanceTimersByTime(100);
    expect(told).toBe(2);
  });

  it('should keep one probe however many levels it climbs through', () => {
    // two hops, which is what it takes to see this: with one, `settle()` is only
    // reached once with the watch away from where it wants to be, so a version
    // that made a fresh interval per call looks identical
    const a = join(root, 'a');
    const b = join(a, 'b');
    createSource({ interval: 100 })(join(b, 'config.json'), () => {});
    expect(probes()).toBe(1);

    mkdirSync(a);
    watching(root)?.fire();
    expect(calls.at(-1)).toBe(`watch ${a}`);
    expect(probes()).toBe(1);

    mkdirSync(b);
    watching(a)?.fire();
    expect(calls.at(-1)).toBe(`watch ${b}`);
    expect(probes()).toBe(0);
  });

  it('should stop the moment the directory it wants is reached', () => {
    const b = join(root, 'a', 'b');
    createSource({ interval: 100 })(join(b, 'config.json'), () => {});
    expect(probes()).toBe(1);

    mkdirSync(b, { recursive: true });
    vi.advanceTimersByTime(100);

    // self-limiting: it exists only in the degenerate state
    expect(probes()).toBe(0);
  });

  it('should run no probe at all where the directory already exists', () => {
    // which is the ordinary case, and is why this costs nothing
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    createSource({})(join(dir, 'config.json'), () => {});
    expect(probes()).toBe(0);
  });

  it('should start again when the directory it was watching goes', () => {
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    createSource({ interval: 100 })(join(dir, 'config.json'), () => {});
    expect(probes()).toBe(0);

    rmSync(dir, { recursive: true });
    watching(dir)?.fire();
    expect(calls.at(-1)).toBe(`watch ${root}`);
    // and it is now somewhere it does not want to be, so it keeps asking
    expect(probes()).toBe(1);
  });

  it('should keep asking after the climb gave up', () => {
    // which makes `MAX_CLIMB` recoverable rather than final
    failWatch = 1000;
    createSource({ interval: 100 })(join(root, 'cfg', 'config.json'), () => {});
    expect(probes()).toBe(1);

    failWatch = 0;
    mkdirSync(join(root, 'cfg'));
    vi.advanceTimersByTime(100);
    expect(calls.at(-1)).toBe(`watch ${join(root, 'cfg')}`);
  });

  it('should floor the interval, because an interval that is zero is a spin', () => {
    // `debounce` has no floor because zero means "do not wait", which fires
    // once; an interval **repeats**, and `setInterval(fn, 0)` is clamped by node
    // to 1ms -- measured -- so `interval: 0` over a missing directory put a
    // `statSync` of the ancestor chain through a thousand times a second for the
    // life of the process. Clamped rather than fallen back to the default,
    // because somebody who wrote `0` meant "as fast as you can". Found by review
    const delays: unknown[] = [];
    const real = globalThis.setInterval;
    const spy = vi.spyOn(globalThis, 'setInterval').mockImplementation(((
      ...args: Parameters<typeof real>
    ) => {
      delays.push(args[1]);
      return real(...args);
    }) as never);

    try {
      for (const interval of [0, 1, 9]) {
        delays.length = 0;
        createSource({ interval })(join(root, 'a', 'b', 'config.json'), () => {});
        expect(delays, String(interval)).to.deep.equal([10]);
      }
      // and above the floor it is what was asked for
      delays.length = 0;
      createSource({ interval: 250 })(join(root, 'a', 'b', 'config.json'), () => {});
      expect(delays).to.deep.equal([250]);
    } finally {
      spy.mockRestore();
    }
  });

  it('should hold no timer the process has to wait for', () => {
    // the rule the debounce keeps, one layer down -- and a spy rather than a
    // count, because vitest's fake timers do not model `unref`
    const unreffed: boolean[] = [];
    const real = globalThis.setInterval;
    const spy = vi.spyOn(globalThis, 'setInterval').mockImplementation(((
      ...args: Parameters<typeof real>
    ) => {
      const handle = real(...args) as ReturnType<typeof real> & { unref?: () => unknown };
      const index = unreffed.push(false) - 1;
      const own = handle.unref;
      if (own) {
        handle.unref = () => {
          unreffed[index] = true;
          return own.call(handle) as never;
        };
      }
      return handle;
    }) as never);

    try {
      createSource({ interval: 100 })(join(root, 'a', 'b', 'config.json'), () => {});
      expect(unreffed).to.deep.equal([true]);
    } finally {
      spy.mockRestore();
    }
  });

  it('should forget the probe when the last listener goes', () => {
    const b = join(root, 'a', 'b');
    const stop = createSource({ interval: 100 })(join(b, 'config.json'), () => {});
    expect(probes()).toBe(1);
    stop();
    expect(probes()).toBe(0);
    // and the re-read the arming left, which is a timeout and so not a probe
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the re-read after the source changed what it watches', () => {
  // libuv serves every `fs.watch` in an event loop on macOS from one FSEvents
  // stream and destroys and recreates it whenever one is added or closed, so an
  // event in flight at that moment is dropped for **every** watcher -- measured
  // for a bare `fs.watch`, see "A watcher added or closed in the same event loop
  // drops an event in flight" in `AGENTS.md`. That is a fact about the
  // platform and is not asserted here; what is asserted is what the source
  // does about it, which is to tell its listeners to re-read once the dust has
  // settled, with **no event** having arrived to say so
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A directory that exists, with one listener counting what it was told. */
  function counted(
    name: string,
    source = createSource({})
  ): { dir: string; last: () => boolean | undefined; told: () => number; stop: () => void } {
    const dir = join(root, name);
    mkdirSync(dir, { recursive: true });
    let told = 0;
    let last: boolean | undefined;
    const stop = source(join(dir, 'config.json'), (recheck) => {
      told++;
      last = recheck;
    });
    return { dir, last: () => last, stop, told: () => told };
  }

  it('should tell the listener to re-read once the watch was armed, with no event', () => {
    const one = counted('one');
    expect(one.told()).toBe(0);

    // after a delay and not at once, which is the whole of the point: a read at
    // zero is a read before the new stream is up
    expect(REARM_SETTLE).toBeGreaterThan(0);
    vi.advanceTimersByTime(0);
    expect(one.told()).toBe(0);

    vi.advanceTimersByTime(REARM_SETTLE - 1);
    expect(one.told()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(one.told()).toBe(1);
    // and says nothing was seen, which is what lets `Config` leave an unsaved
    // edit alone
    expect(one.last()).toBe(true);

    // once: it is a one-shot, and nothing is left running while the watch is steady
    vi.advanceTimersByTime(REARM_SETTLE * 10);
    expect(one.told()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should tell a directory that did not change when another was armed beside it', () => {
    // the case the measurement is about: the second `fs.watch` restarts the
    // stream under the first, whose directory never moved
    const source = createSource({});
    const one = counted('one', source);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(one.told()).toBe(1);

    counted('two', source);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(one.told()).toBe(2);
  });

  it('should tell a directory that did not change when another was closed beside it', () => {
    const source = createSource({});
    const one = counted('one', source);
    const two = counted('two', source);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect([one.told(), two.told()]).to.deep.equal([1, 1]);

    two.stop();
    vi.advanceTimersByTime(REARM_SETTLE);
    expect([one.told(), two.told()]).to.deep.equal([2, 1]);
  });

  it('should re-read once for layers armed one after another, from the last of them', () => {
    // trailing: each layer of one `watch()` arms in turn, and a read apiece
    // would be one per layer to say the same thing
    const source = createSource({});
    const one = counted('one', source);
    vi.advanceTimersByTime(REARM_SETTLE - 40);
    counted('two', source);
    vi.advanceTimersByTime(REARM_SETTLE - 1);
    expect(one.told()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(one.told()).toBe(1);
  });

  it('should re-read after an event moved the watch, because that restarted the stream too', () => {
    const a = join(root, 'a');
    const b = join(a, 'b');
    let told = 0;
    createSource({ interval: 10_000 })(join(b, 'config.json'), () => told++);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(told).toBe(1);

    mkdirSync(a);
    watching(root)?.fire();
    // the event's own notification, now
    expect(told).toBe(2);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(told).toBe(3);
  });

  it('should arm nothing, and so re-read nothing, for a second file in a directory already watched', () => {
    const source = createSource({});
    const one = counted('one', source);
    vi.advanceTimersByTime(REARM_SETTLE);

    source(join(one.dir, 'other.json'), () => {});
    expect(calls).to.deep.equal([`watch ${one.dir}`]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should re-read the other directories after an error closed a watcher it could not reopen', () => {
    // the restart happened whether or not the reopen worked, so "the watch
    // moved" is the wrong question to ask: it did not, and the stream did
    const source = createSource({ interval: 60_000 });
    const one = counted('one', source);
    const two = counted('two', source);
    vi.advanceTimersByTime(REARM_SETTLE);

    failWatch = 1000;
    const watcher = watching(two.dir);
    watcher?.errors[0]?.(new Error('EPERM'));
    expect(watcher?.closed).toBe(true);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(one.told()).toBe(2);
  });

  it('should re-read the other directories after two restarts that ended where they began', () => {
    // the climb closes the watch on `two`, fails to open `sub` -- which vanished
    // with the failure -- and reopens `two`: `at` is what it was, and the stream
    // went twice
    const source = createSource({ interval: 60_000 });
    const one = counted('one', source);
    const two = join(root, 'two');
    const sub = join(two, 'sub');
    mkdirSync(two);
    source(join(sub, 'config.json'), () => {});
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(one.told()).toBe(1);

    mkdirSync(sub);
    failWatch = 1;
    vanishOnFail = true;
    watching(two)?.fire();
    expect(calls.slice(-2)).to.deep.equal([`watch ${sub}`, `watch ${two}`]);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(one.told()).toBe(2);
  });

  it('should re-read every directory when the app says it changed a watch of its own', () => {
    // SIG-1320: the app opened or closed an `fs.watch` this source knows nothing
    // about, which restarts the same stream. No `fs.watch` of ours was called, so
    // the answer is the one timer, asked for by name
    const source = createSource({});
    const one = counted('one', source);
    const two = counted('two', source);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect([one.told(), two.told()]).to.deep.equal([1, 1]);
    const watches = calls.length;

    source.recheck?.();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(REARM_SETTLE - 1);
    expect([one.told(), two.told()]).to.deep.equal([1, 1]);
    vi.advanceTimersByTime(1);
    expect([one.told(), two.told()]).to.deep.equal([2, 2]);
    // said as nothing seen, so a layer holding an unsaved edit keeps it
    expect(one.last()).toBe(true);
    // and it asked the filesystem for nothing: it is a re-read, not a re-arm
    expect(calls).to.have.length(watches);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should make calls close together one re-read, from the last of them', () => {
    const source = createSource({});
    const one = counted('one', source);
    vi.advanceTimersByTime(REARM_SETTLE);

    source.recheck?.();
    vi.advanceTimersByTime(REARM_SETTLE - 40);
    source.recheck?.();
    vi.advanceTimersByTime(REARM_SETTLE - 1);
    expect(one.told()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(one.told()).toBe(2);
    vi.advanceTimersByTime(REARM_SETTLE * 10);
    expect(one.told()).toBe(2);
  });

  it("should share the timer with the source's own restarts", () => {
    // one close of ours and one call of the app's, near each other, are one read
    const source = createSource({});
    const one = counted('one', source);
    const two = counted('two', source);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect([one.told(), two.told()]).to.deep.equal([1, 1]);

    two.stop();
    vi.advanceTimersByTime(60);
    source.recheck?.();
    expect(vi.getTimerCount()).toBe(1);
    // trailing from the call, so the timer the close set is the one moved: nothing
    // at the close's own deadline, one read at the call's
    vi.advanceTimersByTime(REARM_SETTLE - 60);
    expect(one.told()).toBe(1);
    vi.advanceTimersByTime(60);
    expect(one.told()).toBe(2);
    vi.advanceTimersByTime(REARM_SETTLE * 10);
    expect(one.told()).toBe(2);
  });

  it('should read within the cap while recheck() keeps arriving, once per burst', () => {
    // an app that opens and closes watchers as a pane scrolls calls recheck() more
    // often than the settle, and a trailing wait with no end was pushed back by
    // every one of them
    const source = createSource({});
    const one = counted('one', source);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(one.told()).toBe(1);

    const heard: number[] = [];
    let before = one.told();
    for (let at = 0; at <= 2000; at += 50) {
      source.recheck?.();
      vi.advanceTimersByTime(50);
      if (one.told() !== before) {
        // when it was heard, after the advance, so the bound below is the cap's own
        heard.push(at + 50);
        before = one.told();
      }
    }
    // the first read is no later than the cap after the first call, which was at 0
    expect(heard[0]).toBeLessThanOrEqual(REARM_MAX_WAIT);
    // one per burst and not one per call: forty calls, four or so reads
    expect(heard.length).toBeGreaterThanOrEqual(3);
    expect(heard.length).toBeLessThanOrEqual(5);
    // and every one of them is at least a cap after the one before, within a call
    for (let i = 1; i < heard.length; i++) {
      expect(heard[i]! - heard[i - 1]!).toBeGreaterThanOrEqual(REARM_MAX_WAIT - 50);
    }

    // the churn stops and what is left is read once, then nothing
    vi.advanceTimersByTime(REARM_MAX_WAIT * 4);
    const settled = one.told();
    vi.advanceTimersByTime(REARM_MAX_WAIT * 4);
    expect(one.told()).toBe(settled);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should not push the pending read back once the cap is reached', () => {
    const source = createSource({});
    const one = counted('one', source);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(one.told()).toBe(1);

    source.recheck?.();
    // calls inside the settle each move the timer, but never past the cap, so the
    // last of them, a few ms short of the cap, is read **at** the cap and not a
    // settle after its own call
    let elapsed = 0;
    while (elapsed + 60 <= REARM_MAX_WAIT - 20) {
      vi.advanceTimersByTime(60);
      elapsed += 60;
      source.recheck?.();
    }
    expect(one.told()).toBe(1);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(REARM_MAX_WAIT - elapsed - 1);
    expect(one.told()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(one.told()).toBe(2);
  });

  it('should follow a read the cap brought forward with one a settle after the last call', () => {
    // the read at the cap lands inside the restart of a call made just before it,
    // and with the churn over nothing else would read after that restart
    const source = createSource({});
    const one = counted('one', source);
    vi.advanceTimersByTime(REARM_SETTLE);
    expect(one.told()).toBe(1);

    source.recheck?.();
    let elapsed = 0;
    while (elapsed + 60 <= REARM_MAX_WAIT - 20) {
      vi.advanceTimersByTime(60);
      elapsed += 60;
      source.recheck?.();
    }
    // the last call is 20 ms short of the cap
    expect(REARM_MAX_WAIT - elapsed).toBe(20);
    vi.advanceTimersByTime(REARM_MAX_WAIT - elapsed);
    expect(one.told()).toBe(2);
    // the owed read, a settle after the last call and not a settle after the cap
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(elapsed + REARM_SETTLE - REARM_MAX_WAIT - 1);
    expect(one.told()).toBe(2);
    vi.advanceTimersByTime(1);
    expect(one.told()).toBe(3);
    // and that one, due a settle after the call, owes nothing
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(REARM_SETTLE * 10);
    expect(one.told()).toBe(3);
  });

  it('should start a new burst, and a new cap, with the call after the read', () => {
    const source = createSource({});
    const one = counted('one', source);
    vi.advanceTimersByTime(REARM_SETTLE);

    // keep the burst alive up to the cap, so the read is the cap's and not the settle's
    source.recheck?.();
    let elapsed = 0;
    while (elapsed + 60 <= REARM_MAX_WAIT - 20) {
      vi.advanceTimersByTime(60);
      elapsed += 60;
      source.recheck?.();
    }
    vi.advanceTimersByTime(REARM_MAX_WAIT - elapsed - 1);
    expect(one.told()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(one.told()).toBe(2);

    // a fresh burst waits the settle again rather than inheriting the spent cap
    source.recheck?.();
    vi.advanceTimersByTime(REARM_SETTLE - 1);
    expect(one.told()).toBe(2);
    vi.advanceTimersByTime(1);
    expect(one.told()).toBe(3);
  });

  it('should clear the cap with the last listener, so the next burst starts fresh', () => {
    const source = createSource({});
    const one = counted('one', source);
    // a burst still live, near its cap, when the last listener goes
    let elapsed = 0;
    while (elapsed + 60 <= REARM_MAX_WAIT - 20) {
      source.recheck?.();
      vi.advanceTimersByTime(60);
      elapsed += 60;
    }
    expect(one.told()).toBe(0);
    one.stop();
    expect(vi.getTimerCount()).toBe(0);

    const two = counted('two', source);
    vi.advanceTimersByTime(REARM_SETTLE - 1);
    expect(two.told()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(two.told()).toBe(1);
  });

  it('should set no timer while nothing is watched', () => {
    // the last disposer cleared it, and one set now would fire over no listener
    const source = createSource({});
    expect(vi.getTimerCount()).toBe(0);
    source.recheck?.();
    expect(vi.getTimerCount()).toBe(0);

    const one = counted('one', source);
    one.stop();
    source.recheck?.();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should have no recheck on the poll source, which loses nothing to a restart', () => {
    expect(createSource({ poll: true }).recheck).toBe(undefined);
  });

  it('should be what Config.recheck() reaches over the default source', () => {
    // the wiring and nothing else: `Config` asks the source it built, the built-in
    // source has a `recheck()`, and a write the platform never told anybody of
    // is read once the settle has passed
    const { createConfigSync, json } = realConfig;
    const file = join(root, 'config.json');
    writeFileSync(file, '{ "a": 1 }');
    const config = createConfigSync({ layers: [{ name: 'user', store: json(file) }], env: {} });
    const seen: unknown[] = [];
    config.watch('a', (change) => seen.push(change.value));
    vi.advanceTimersByTime(REARM_SETTLE + 50);
    expect(seen).to.deep.equal([]);

    writeFileSync(file, '{ "a": 2 }');
    // no event: the watcher is a fake that was never fired
    vi.advanceTimersByTime(REARM_SETTLE * 10);
    expect(seen).to.deep.equal([]);

    config.recheck();
    vi.advanceTimersByTime(REARM_SETTLE + 50);
    expect(seen).to.deep.equal([2]);
  });

  it('should forget a pending re-read when the last listener goes', () => {
    const one = counted('one');
    expect(vi.getTimerCount()).toBe(1);
    one.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should hold no timer the process has to wait for', () => {
    const unreffed: boolean[] = [];
    const real = globalThis.setTimeout;
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      ...args: Parameters<typeof real>
    ) => {
      const handle = real(...args) as ReturnType<typeof real> & { unref?: () => unknown };
      const index = unreffed.push(false) - 1;
      const own = handle.unref;
      if (own) {
        handle.unref = () => {
          unreffed[index] = true;
          return own.call(handle) as never;
        };
      }
      return handle;
    }) as never);

    try {
      counted('one');
      expect(unreffed).to.deep.equal([true]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('the poll source', () => {
  it('should poll the file itself, with no climb and no directory', () => {
    // the finding this module is built around: each poll is a fresh `stat()` of
    // the path, so polling is immune to everything the event source has to
    // handle -- a missing file fires once and goes quiet, it fires when the file
    // appears, it survives a rename-over, and Node already refcounts per path
    const stop = createSource({ interval: 25, poll: true })(
      join(root, 'a', 'b', 'config.json'),
      () => {}
    );
    expect(polls).to.deep.equal([`poll ${join(root, 'a', 'b', 'config.json')} 25 false`]);
    // and no `fs.watch` at all
    expect(calls).to.deep.equal([]);

    stop();
    // its own listener by index, which is the claim the disposer makes
    expect(polls.at(-1)).toBe(`unwatch ${join(root, 'a', 'b', 'config.json')} 0`);
  });

  it('should pass persistent: false, so a CLI that reads config still exits', () => {
    createSource({ poll: true })(join(root, 'config.json'), () => {});
    expect(polls[0]).toContain(' false');
  });

  it('should take the default interval where the caller named none', () => {
    createSource({ poll: true })(join(root, 'config.json'), () => {});
    // Node's own default is 5007ms, which is too slow to notice a change during
    // a run; chokidar's 100ms is ten stats a second forever
    expect(polls[0]).toContain(' 1000 ');
  });

  it('should resolve a relative path, since a store may hold one', () => {
    createSource({ poll: true })('x.json', () => {});
    expect(polls[0]).toContain(join(process.cwd(), 'x.json'));
  });

  it('should take a disposer called more than once', () => {
    // no latch, because `unwatchFile(path, listener)` answers for a listener it
    // does not hold -- so a second call is a no-op rather than a wrong answer.
    //
    // What that rests on is the disposer naming **its own** listener, which is
    // asserted rather than inferred: `unwatchFile(path)` with none removes
    // every listener for the path, so two layers in one file would take each
    // other's watch away. The first version of this test asserted only that a
    // second `stop()` does not throw, which a disposer calling the one-argument
    // form -- or doing nothing at all -- passes too. Found by review
    const at = join(root, 'config.json');
    const first = createSource({ poll: true });
    const stopA = first(at, () => {});
    const stopB = first(at, () => {});

    stopA();
    expect(polls).to.deep.equal([
      `poll ${at} 1000 false`,
      `poll ${at} 1000 false`,
      `unwatch ${at} 0`,
    ]);

    stopB();
    expect(polls.at(-1)).toBe(`unwatch ${at} 1`);

    // and twice over is a no-op rather than a wrong answer
    expect(() => stopA()).not.toThrow();
  });
});

describe('the source the options pick', () => {
  it('should take the one the caller passed over either built-in', () => {
    let asked = 0;
    const source = createSource({
      source: () => {
        asked++;
        return () => {};
      },
    });
    source('/x/config.json', () => {});
    expect(asked).toBe(1);
    expect(calls).to.deep.equal([]);
  });

  it('should use fs.watch unless poll was asked for', () => {
    const dir = join(root, 'cfg');
    mkdirSync(dir);
    createSource({ poll: false })(join(dir, 'config.json'), () => {});
    expect(calls).toHaveLength(1);
  });
});
