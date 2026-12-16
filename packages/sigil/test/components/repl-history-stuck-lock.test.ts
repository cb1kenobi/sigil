import { createHistory } from '../../src/components/repl-history.js';
import { tempDir } from '../temp.js';
import { existsSync, readFileSync, statSync, utimesSync } from 'node:fs';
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
 * and the assertions are about the clock and not about how loaded the machine is. A
 * waiter reads the lock's age as that clock minus the file's mtime, and the file system
 * stamps the mtime from the real clock, so a test that waits on the age sets the stamp
 * itself (SIG-1173).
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

/**
 * How far ahead of the fake now the stamp sits, so the takeover lands off the
 * look the other case hits. 700 ms is what SIG-1144 measured a loaded runner
 * leaving a lock ahead of a frozen clock; counted from the stamp, the offset
 * only moves that look.
 */
const AHEAD = 700;

/** Three seconds, then one look, plus the slack that bound already carried. */
const TAKEOVER = 3000 + 500 + 100;

/**
 * Stamps `lock` with `when` and returns the mtime the file system kept.
 *
 * `when` is a time on the fake clock. Reading it back is the mtime the waiter
 * subtracts, so a file system that rounds the stamp is the same number on both sides.
 */
function stamp(lock: string, when: number): number {
  const at = new Date(when);

  utimesSync(lock, at, at);

  return statSync(lock).mtimeMs;
}

/**
 * Leaves a lock standing, as a holder whose unlink was refused, stamps it at
 * `ahead` milliseconds past the fake now, and returns how old that stamp was
 * when a second history deleted the lock.
 */
function takeoverAge(ahead: number): number {
  const file = join(tempDir('sigil-history-live-'), 'history');
  const lock = `${file}.lock`;
  const holder = createHistory({ file });

  holder.add('one');
  // a holder that is alive and not finished: the lock is there and nothing removes it
  held.until = Number.MAX_SAFE_INTEGER;
  holder.add('two');
  held.until = 0;
  held.deleted = [];

  const made = stamp(lock, Date.now() + ahead);

  createHistory({ file }).add('three');

  expect(readFileSync(file, 'utf8')).toBe('"one"\n"two"\n"three"\n');

  return (held.deleted[0] ?? Number.NaN) - made;
}

describe('a lock whose unlink keeps failing', () => {
  it('should be taken over by a second process within the five seconds it waits', () => {
    const file = join(tempDir('sigil-history-stuck-'), 'history');
    const lock = `${file}.lock`;
    const first = createHistory({ file });
    const errors: unknown[] = [];
    const second = createHistory({ file, onError: (error) => errors.push(error) });
    // refused for longer than the holder retries, and for less than a waiter waits.
    // `born` is the fake time the lock is made; the stamp below has to be that.
    const born = Date.now();
    held.until = born + 4000;

    first.add('one');

    // the holder gave up on deleting it, and what it left is the lock
    expect(held.unlinks).toBeGreaterThan(0);
    expect(existsSync(lock)).toBe(true);
    // the waiter reads the age as the fake clock minus the file's mtime. Stamp
    // the time the lock was made, not now: it has to go stale while this unlink
    // is still refused, which is what tells a takeover that touches the lock
    // first from one that does not. Stamping now, a second later, puts that
    // look past the refusal (SIG-742). The stamp is also what keeps a real
    // stall out of the age (SIG-1173).
    stamp(lock, born);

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
    // counted from the stamp, which is when the lock was left. Not before the three
    // seconds a live holder is promised, and by the next look after them, which is
    // what keeps it inside the five a waiter waits
    const age = takeoverAge(0);

    expect(age).toBeGreaterThanOrEqual(3000);
    expect(age).toBeLessThanOrEqual(TAKEOVER);
  });

  it(`should take over a lock stamped ${AHEAD} ms ahead within one look of three seconds`, () => {
    // off the look the other case lands on. The age is the stamp, so this is the
    // same bound at another phase, not the stall SIG-1144 measured: that one
    // counted a real mtime against the fake clock, and any offset still inside
    // the bound passes here.
    const age = takeoverAge(AHEAD);

    expect(age).toBeGreaterThanOrEqual(3000);
    expect(age).toBeLessThanOrEqual(TAKEOVER);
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
