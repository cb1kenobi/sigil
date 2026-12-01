import { createHistory } from '../../src/components/repl-history.js';
import { tempDir } from '../temp.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A lock whose unlink keeps failing must not outlast the patience of the process
 * waiting for it (SIG-742).
 *
 * On Windows a file a scanner is holding cannot be deleted, so a holder that finished
 * its trim can be left with a lock it cannot remove. It used to count as stale after ten
 * seconds, and a waiter gives up after five and writes with no lock at all, beside the
 * next trim -- which is the loss the lock exists for. The test is a second "process" (a
 * second history over the same file) that has to **get** the lock, which is told from
 * giving up by the report a waiter that gave up makes.
 *
 * The clock is faked and `sleepSync()` advances it, so seconds of waiting cost nothing
 * and the assertions are about the clock and not about how loaded the machine is.
 */

const held = vi.hoisted(() => ({
  /** The fake time, as `Date.now()`, until which every unlink of a lock is refused. */
  until: 0,
  /** The fake times at which a lock was deleted. */
  deleted: [] as number[],
  unlinks: 0,
}));

vi.mock('../../src/util/sleep-sync.js', () => ({
  sleepSync: (ms: number) => {
    vi.advanceTimersByTime(ms);
  },
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return {
    ...actual,
    unlinkSync: ((...args: Parameters<typeof actual.unlinkSync>) => {
      if (String(args[0]).endsWith('.lock') && Date.now() < held.until) {
        held.unlinks += 1;
        throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      }
      if (String(args[0]).endsWith('.lock')) {
        held.deleted.push(Date.now());
      }
      return actual.unlinkSync(...args);
    }) as typeof actual.unlinkSync,
  };
});

const real = process.platform;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  Object.defineProperty(process, 'platform', { value: 'win32' });
  held.until = 0;
  held.deleted = [];
  held.unlinks = 0;
});

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: real });
  vi.useRealTimers();
});

describe('a lock whose unlink keeps failing', () => {
  it('should be taken over by a second process within the five seconds it waits', () => {
    const file = join(tempDir('sigil-history-stuck-'), 'history');
    const lock = `${file}.lock`;
    const first = createHistory({ file });
    const errors: unknown[] = [];
    const second = createHistory({ file, onError: (error) => errors.push(error) });
    // refused for longer than the holder retries, and for less than a waiter waits
    held.until = Date.now() + 4000;

    first.add('one');

    // the holder gave up on deleting it, and what it left is the lock
    expect(held.unlinks).toBeGreaterThan(0);
    expect(existsSync(lock)).toBe(true);

    const started = Date.now();
    second.add('two');
    const waited = Date.now() - started;

    // it got the lock rather than giving up on it: the give-up is reported, and the line
    // it writes anyway is the one that can land beside a trim
    expect(errors).toEqual([]);
    expect(waited).toBeLessThan(5000);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n"two"\n');
    expect(existsSync(lock)).toBe(false);
  });

  it('should leave a lock alone for the three seconds its holder may still be working in it', () => {
    const file = join(tempDir('sigil-history-live-'), 'history');
    const holder = createHistory({ file });
    holder.add('one');
    // a holder that is alive and not finished: the lock is there and nothing removes it
    held.until = Number.MAX_SAFE_INTEGER;
    const made = Date.now();
    holder.add('two');
    held.until = 0;
    held.deleted = [];

    createHistory({ file }).add('three');

    // the first delete is the waiter's takeover, counted from when the lock was made. Not
    // before the three seconds, which is what a live holder is promised, and by the next
    // look after them, which is what keeps it inside the five a waiter waits
    const age = (held.deleted[0] ?? Number.NaN) - made;
    expect(age).toBeGreaterThanOrEqual(3000);
    expect(age).toBeLessThanOrEqual(3000 + 500 + 100);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n"two"\n"three"\n');
  });

  it('should be given up on by its holder after a second', () => {
    const file = join(tempDir('sigil-history-release-'), 'history');
    // refused for good: the holder retries for `RELEASE_WAIT` and no longer. The wait is
    // the clock and `sleepSync()` advances it, so nothing here waits it out and nothing
    // needs to make it a parameter
    held.until = Number.MAX_SAFE_INTEGER;
    const started = Date.now();

    createHistory({ file }).add('one');

    const took = Date.now() - started;
    expect(held.unlinks).toBeGreaterThan(1);
    expect(took).toBeGreaterThanOrEqual(1000);
    expect(took).toBeLessThan(1500);
  });
});
