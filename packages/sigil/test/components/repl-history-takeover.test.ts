import { createHistory } from '../../src/components/repl-history.js';
import { tempDir } from '../temp.js';
import {
  chmodSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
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
  /** Runs once, right after the next flush of a file, which is a rewrite's last step before its rename. */
  afterFlush: undefined as (() => void) | undefined,
  /** Runs once, instead of the next rename, and may throw. */
  beforeRename: undefined as (() => void) | undefined,
  /** Runs once, right after the next stat of a lock. */
  afterLockStat: undefined as (() => void) | undefined,
  /** Runs once, instead of the next unlink of a lock, and may throw. */
  beforeLockUnlink: undefined as (() => void) | undefined,
  /** When set, the next write to a descriptor throws this, after `writeSkips` that succeed. */
  writeFails: undefined as string | undefined,
  writeSkips: 0,
  /** The fake times at which a lock was deleted. */
  deleted: [] as number[],
  /** What each lock held in the instant its name came to exist, however it was made. */
  atCreation: [] as string[],
  /** When set, the next lock link is refused with this and made no other way. */
  linkFails: undefined as string | undefined,
  /** When set, every touch of a staged file throws this. */
  utimesFails: undefined as string | undefined,
}));

vi.mock('../../src/util/sleep-sync.js', () => ({
  sleepSync: (ms: number) => {
    vi.advanceTimersByTime(ms);
  },
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  /** Takes the hook out before running it, so a hook that triggers its own trigger runs once. */
  const once = (name: 'afterAppend' | 'afterFlush' | 'afterLockStat' | 'beforeRename'): void => {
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
    fsyncSync: ((fd: number) => {
      actual.fsyncSync(fd);
      once('afterFlush');
    }) as typeof actual.fsyncSync,
    renameSync: ((...args: Parameters<typeof actual.renameSync>) => {
      once('beforeRename');
      actual.renameSync(...args);
    }) as typeof actual.renameSync,
    statSync: ((...args: Parameters<typeof actual.statSync>) => {
      const result = actual.statSync(...args);
      if (String(args[0]).endsWith('.lock')) {
        once('afterLockStat');
      }
      return result;
    }) as typeof actual.statSync,
    utimesSync: ((...args: Parameters<typeof actual.utimesSync>) => {
      const code = hooks.utimesFails;
      if (code !== undefined && String(args[0]).endsWith('.tmp')) {
        throw Object.assign(new Error(code), { code });
      }
      return actual.utimesSync(...args);
    }) as typeof actual.utimesSync,
    linkSync: ((...args: Parameters<typeof actual.linkSync>) => {
      const code = hooks.linkFails;
      if (String(args[1]).endsWith('.lock') && code !== undefined) {
        hooks.linkFails = undefined;
        throw Object.assign(new Error(code), { code });
      }
      const result = actual.linkSync(...args);
      if (String(args[1]).endsWith('.lock')) {
        hooks.atCreation.push(actual.readFileSync(args[1], 'utf8'));
      }
      return result;
    }) as typeof actual.linkSync,
    openSync: ((...args: Parameters<typeof actual.openSync>) => {
      const result = actual.openSync(...args);
      if (String(args[0]).endsWith('.lock') && args[1] === 'wx') {
        hooks.atCreation.push(actual.readFileSync(args[0], 'utf8'));
      }
      return result;
    }) as typeof actual.openSync,
    writeSync: ((...args: Parameters<typeof actual.writeSync>) => {
      let code = hooks.writeFails;
      if (code !== undefined && hooks.writeSkips > 0) {
        hooks.writeSkips -= 1;
        code = undefined;
      } else {
        hooks.writeFails = undefined;
      }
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
  hooks.afterFlush = undefined;
  hooks.beforeRename = undefined;
  hooks.afterLockStat = undefined;
  hooks.beforeLockUnlink = undefined;
  hooks.writeFails = undefined;
  hooks.writeSkips = 0;
  hooks.deleted = [];
  hooks.atCreation = [];
  hooks.linkFails = undefined;
  hooks.utimesFails = undefined;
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
    // and the file the token was being written to is not left behind either
    expect(readdirSync(join(file, '..'))).toEqual([basename(file)]);
  });

  it('should be removed where it was made by create and write and the write failed', () => {
    const file = join(tempDir('sigil-history-full-fallback-'), 'history');
    const errors: unknown[] = [];
    // the link is refused, so the lock is made in place, and the write into it is the
    // second one: the first was the staged file's
    hooks.linkFails = 'ENOTSUP';
    hooks.writeSkips = 1;
    hooks.writeFails = 'ENOSPC';

    createHistory({ file, onError: (error) => errors.push(error) }).add('one');

    expect(errors).toHaveLength(1);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
    expect(readdirSync(join(file, '..'))).toEqual([basename(file)]);
  });
});

describe('a lock made after a wait', () => {
  it("should not be born stale: its age is the lock's and not the wait's", () => {
    const file = join(tempDir('sigil-history-born-stale-'), 'history');
    const lock = `${file}.lock`;
    // a dead process's lock, young: the waiter has to wait it out, three seconds of the
    // fake clock, before the lock is its to take
    writeFileSync(lock, 'dead');
    let age = Number.NaN;
    hooks.afterAppend = () => {
      age = Date.now() - statSync(lock).mtimeMs;
    };

    createHistory({ file }).add('one');

    // a hard link keeps the times of the file linked, which was made when the call began
    // -- so the lock was three seconds old as it was taken, and the next waiter that
    // looked took it over from a holder that had only just begun
    expect(age).toBeLessThan(100);
  });

  it('should be made in place where the staged file is old and cannot be touched', () => {
    const file = join(tempDir('sigil-history-untouchable-'), 'history');
    writeFileSync(`${file}.lock`, 'dead');
    hooks.utimesFails = 'EPERM';

    createHistory({ file }).add('one');

    // linked as it was it would be three seconds old and the next waiter would take it, so
    // it is made where it is: by create and write, which is the one lock that is empty for
    // an instant. (Its age is not read: the fake clock is ahead of the real mtime of a
    // file made now.)
    expect(hooks.atCreation).toEqual(['']);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
    expect(readdirSync(join(file, '..'))).toEqual([basename(file)]);
  });

  it('should leave nothing behind when it gives up waiting', () => {
    const file = join(tempDir('sigil-history-gave-up-'), 'history');
    const lock = `${file}.lock`;
    writeFileSync(lock, 'taker');
    // a live holder for the whole of the wait: a lock from the future is never stale
    const future = new Date(Date.now() + 600_000);
    utimesSync(lock, future, future);
    const errors: unknown[] = [];

    createHistory({ file, onError: (error) => errors.push(error) }).add('one');

    expect(errors).toHaveLength(1);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
    expect(readdirSync(join(file, '..')).sort()).toEqual([basename(file), basename(lock)]);
  });
});

describe('an empty lock', () => {
  it('should never be what a waiter finds: a lock holds its token from the instant it has a name', () => {
    const file = join(tempDir('sigil-history-never-empty-'), 'history');

    createHistory({ file }).add('one');

    // read inside the create and not after it, which is the window an empty lock lived in:
    // an exclusive create and then a write is two calls, and a waiter between them read
    // `''` -- and so did one that had read `''` from a lock that was stale, and found it
    // equal to the new one (SIG-762)
    expect(hooks.atCreation).toHaveLength(1);
    expect(hooks.atCreation[0]).not.toBe('');
  });

  it('should not be what a lock is made as where hard links are refused and a lock is made by create and write', () => {
    const file = join(tempDir('sigil-history-link-refused-'), 'history');
    hooks.linkFails = 'ENOTSUP';

    createHistory({ file }).add('one');

    // the old way, the same lock, and the only one that is empty for a moment
    expect(hooks.atCreation).toEqual(['']);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
    expect(readdirSync(join(file, '..'))).toEqual([basename(file)]);
  });

  it('should be taken over when stale: a lock left by an older version, or by a holder that died between its two calls', () => {
    const file = join(tempDir('sigil-history-legacy-'), 'history');
    const lock = `${file}.lock`;
    writeFileSync(lock, '');
    const old = new Date(Date.now() - 10_000);
    utimesSync(lock, old, old);

    createHistory({ file }).add('one');

    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
    expect(existsSync(lock)).toBe(false);
  });

  it('should not cost the lock of a process that made one after a waiter read it as empty', () => {
    const file = join(tempDir('sigil-history-empty-waiter-'), 'history');
    const lock = `${file}.lock`;
    // empty and stale: what the waiter reads as `''`
    writeFileSync(lock, '');
    const old = new Date(Date.now() - 10_000);
    utimesSync(lock, old, old);
    // between the waiter's read and its delete the stale lock goes and another process
    // takes the lock and writes its line. It dies before it can release it, so what
    // stands at the name is a fresh lock holding that process's token, which is not `''`.
    // Only the ordering is played here; that a new lock is never empty is the test above,
    // since one thread cannot be a waiter and a holder inside the same two calls
    hooks.afterLockStat = () => {
      rmSync(lock);
      hooks.beforeLockUnlink = () => {
        throw Object.assign(new Error('EIO'), { code: 'EIO' });
      };
      createHistory({ file }).add('other');
    };
    const made = Date.now();

    createHistory({ file }).add('one');

    // the new lock stands until it is itself three seconds old
    expect((hooks.deleted[0] ?? Number.NaN) - made).toBeGreaterThanOrEqual(3000);
    expect(readFileSync(file, 'utf8').split('\n').filter(Boolean)).toEqual(['"other"', '"one"']);
  });
});

describe('a trim that was taken over (SIG-1545)', () => {
  /**
   * What another session does while the trim stands still: finds the lock stale, takes it
   * over and appends. Nothing is played by hand but the time, and the stamp is set because
   * the file system's clock is not the fake one (SIG-1173).
   */
  function stall(file: string, errors: unknown[]): void {
    const now = new Date();
    utimesSync(`${file}.lock`, now, now);
    vi.advanceTimersByTime(4000);
    createHistory({ file, onError: (error) => errors.push(error) }).add('late');
  }

  /** Every file beside the history, which is none once a trim has cleaned up. */
  function beside(file: string): string[] {
    return readdirSync(join(file, '..')).filter((name) => name !== basename(file));
  }

  it('should not erase what the taker wrote when it wakes just before its rename', () => {
    const file = join(tempDir('sigil-history-stalled-trim-'), 'history');
    writeFileSync(file, '"one"\n"two"\n');
    const errors: unknown[] = [];
    const history = createHistory({ file, onError: (error) => errors.push(error) });
    let stalled = false;
    hooks.afterFlush = () => {
      stalled = true;
      stall(file, errors);
    };

    history.trim();

    expect(stalled).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n"two"\n"late"\n');
    // a trim that did not happen is not a failure, as one that never got the lock is not
    expect(errors).toEqual([]);
    expect(beside(file)).toEqual([]);
    history.sync();
    expect(history.entries).toEqual(['one', 'two', 'late']);
  });

  it('should ask again before each retry of a rename that Windows refused', () => {
    const real = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const file = join(tempDir('sigil-history-refused-trim-'), 'history');
      writeFileSync(file, '"one"\n"two"\n');
      const errors: unknown[] = [];
      const history = createHistory({ file, onError: (error) => errors.push(error) });
      let refusals = 0;
      hooks.beforeRename = () => {
        refusals += 1;
        stall(file, errors);
        throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      };

      history.trim();

      expect(refusals).toBe(1);
      expect(readFileSync(file, 'utf8')).toBe('"one"\n"two"\n"late"\n');
      expect(errors).toEqual([]);
      expect(beside(file)).toEqual([]);
    } finally {
      Object.defineProperty(process, 'platform', { value: real });
    }
  });

  it('should still rewrite the file when nobody took the lock over', () => {
    const file = join(tempDir('sigil-history-live-trim-'), 'history');
    writeFileSync(file, '"one"\n"two"\n"three"\n');
    const history = createHistory({ file, max: 3 });
    writeFileSync(file, '"one"\n"two"\n"three"\n"four"\n');

    history.trim();

    expect(readFileSync(file, 'utf8')).toBe('"two"\n"three"\n"four"\n');
    expect(beside(file)).toEqual([]);
  });
});
