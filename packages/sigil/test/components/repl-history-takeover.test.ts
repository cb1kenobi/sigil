import { createHistory } from '../../src/components/repl-history.js';
import { tempDir } from '../temp.js';
import { chmodSync, existsSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A lock taken over from a holder that stalled is its taker's, and nobody else deletes
 * it (SIG-756).
 *
 * The lock is taken over after three seconds, so a holder that stalls for longer than
 * that -- a suspended process, a file system that stopped for a while -- is robbed of it
 * while it works. When it wakes it finishes and deletes the lock **by name**, which is by
 * then its taker's, and a third process can enter beside the taker. The takeover is
 * played by hand here, by replacing the lock file at the moment the holder is inside it,
 * since a single thread cannot be a holder and a waiter at once; what is under test is
 * what the holder and a late waiter do about a file that is not the one they made or
 * found.
 *
 * The clock is faked and `sleepSync()` advances it, as in `repl-history-stuck-lock.test.ts`.
 */

const hooks = vi.hoisted(() => ({
  /** Runs once, right after the next append to the history file. */
  afterAppend: undefined as (() => void) | undefined,
  /** Runs once, right after the next stat of a lock. */
  afterLockStat: undefined as (() => void) | undefined,
  /** Runs once, instead of the next unlink of a lock, and may throw. */
  beforeLockUnlink: undefined as (() => void) | undefined,
  /** When set, the next write to a lock's descriptor throws this. */
  writeFails: undefined as string | undefined,
  /** The fake times at which a lock was deleted. */
  deleted: [] as number[],
}));

vi.mock('../../src/util/sleep-sync.js', () => ({
  sleepSync: (ms: number) => {
    vi.advanceTimersByTime(ms);
  },
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  /** Takes the hook out before running it, so a hook that triggers its own trigger runs once. */
  const once = (name: 'afterAppend' | 'afterLockStat'): void => {
    const hook = hooks[name];
    hooks[name] = undefined;
    hook?.();
  };
  return {
    ...actual,
    appendFileSync: ((...args: Parameters<typeof actual.appendFileSync>) => {
      const result = actual.appendFileSync(...args);
      once('afterAppend');
      return result;
    }) as typeof actual.appendFileSync,
    statSync: ((...args: Parameters<typeof actual.statSync>) => {
      const result = actual.statSync(...args);
      if (String(args[0]).endsWith('.lock')) {
        once('afterLockStat');
      }
      return result;
    }) as typeof actual.statSync,
    writeSync: ((...args: Parameters<typeof actual.writeSync>) => {
      const code = hooks.writeFails;
      hooks.writeFails = undefined;
      if (code !== undefined) {
        throw Object.assign(new Error(code), { code });
      }
      return actual.writeSync(...args);
    }) as typeof actual.writeSync,
    unlinkSync: ((...args: Parameters<typeof actual.unlinkSync>) => {
      if (String(args[0]).endsWith('.lock')) {
        const hook = hooks.beforeLockUnlink;
        hooks.beforeLockUnlink = undefined;
        hook?.();
        hooks.deleted.push(Date.now());
      }
      return actual.unlinkSync(...args);
    }) as typeof actual.unlinkSync,
  };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  hooks.afterAppend = undefined;
  hooks.afterLockStat = undefined;
  hooks.beforeLockUnlink = undefined;
  hooks.writeFails = undefined;
  hooks.deleted = [];
});

const real = process.platform;

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: real });
  vi.useRealTimers();
});

describe('a holder whose lock was taken over', () => {
  it('should not delete the new owner of the lock when it releases', () => {
    const file = join(tempDir('sigil-history-takeover-'), 'history');
    const lock = `${file}.lock`;
    // stalled inside the lock past the point where it counts as stale, and robbed: what is
    // at the name when the holder comes to release is somebody else's
    hooks.afterAppend = () => {
      vi.advanceTimersByTime(4000);
      writeFileSync(lock, 'taker');
    };

    createHistory({ file }).add('one');

    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
    expect(existsSync(lock)).toBe(true);
    expect(readFileSync(lock, 'utf8')).toBe('taker');
  });

  it('should read the lock again when its delete is refused, and not delete what appeared meanwhile', () => {
    const file = join(tempDir('sigil-history-retry-'), 'history');
    const lock = `${file}.lock`;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    // the first delete is refused as a scanner would refuse it, and the lock is taken over
    // before the retry
    hooks.beforeLockUnlink = () => {
      writeFileSync(lock, 'taker');
      throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    };

    createHistory({ file }).add('one');

    expect(readFileSync(lock, 'utf8')).toBe('taker');
  });

  it('should still delete its own lock when nobody took it over', () => {
    const file = join(tempDir('sigil-history-own-'), 'history');

    createHistory({ file }).add('one');

    expect(existsSync(`${file}.lock`)).toBe(false);
  });
});

describe('a waiter that found a lock stale', () => {
  it('should not delete the lock somebody took over in the meantime', () => {
    const file = join(tempDir('sigil-history-waiter-'), 'history');
    const lock = `${file}.lock`;
    // a dead process's lock, old enough to be taken
    writeFileSync(lock, 'dead');
    const old = new Date(Date.now() - 10_000);
    utimesSync(lock, old, old);
    // another waiter got there first, between this one's stat and its delete: the file is
    // a new lock, made now
    hooks.afterLockStat = () => {
      writeFileSync(lock, 'taker');
      utimesSync(lock, new Date(), new Date());
    };
    const made = Date.now();

    createHistory({ file }).add('one');

    // the new lock stands until it is itself three seconds old: the first delete is the
    // waiter taking that one over, and an unconditional delete would have been at once
    expect((hooks.deleted[0] ?? Number.NaN) - made).toBeGreaterThanOrEqual(3000);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'should take over a stale lock this user cannot read',
    () => {
      const file = join(tempDir('sigil-history-unreadable-'), 'history');
      const lock = `${file}.lock`;
      writeFileSync(lock, 'dead');
      const old = new Date(Date.now() - 10_000);
      utimesSync(lock, old, old);
      // made by another account: deleting it needs the directory, reading it needs the file
      chmodSync(lock, 0o000);
      const errors: unknown[] = [];

      createHistory({ file, onError: (error) => errors.push(error) }).add('one');

      expect(errors).toEqual([]);
      expect(readFileSync(file, 'utf8')).toBe('"one"\n');
      expect(existsSync(lock)).toBe(false);
    }
  );
});

describe('a lock that cannot be written to', () => {
  it('should be removed, and the line saved without it', () => {
    const file = join(tempDir('sigil-history-full-'), 'history');
    const errors: unknown[] = [];
    hooks.writeFails = 'ENOSPC';

    createHistory({ file, onError: (error) => errors.push(error) }).add('one');

    expect(errors).toHaveLength(1);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
    expect(existsSync(`${file}.lock`)).toBe(false);
  });
});
