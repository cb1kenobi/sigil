import { lockPath, withMountLock } from '../../../src/extensions/install/lock.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { tempDir } from '../../temp.js';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The lock's platform branches, reached on every platform.
 *
 * What differs on Windows is what the file system answers, not what the code
 * asks, so each test forces `process.platform` and has `node:fs` answer the
 * way Windows does: a file that is being deleted or is held by a scanner is
 * `EBUSY`, `EPERM` or `EACCES`, where the same answers elsewhere mean a
 * directory that cannot be written.
 */

/** What the mocked calls do instead of the real ones, when a test sets one. */
const hooks = vi.hoisted(() => ({
  open: undefined as undefined | ((path: string) => void),
  unlink: undefined as undefined | ((path: string) => void),
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    openSync: ((...args: Parameters<typeof actual.openSync>) => {
      hooks.open?.(String(args[0]));

      return actual.openSync(...args);
    }) as typeof actual.openSync,
    unlinkSync: ((...args: Parameters<typeof actual.unlinkSync>) => {
      hooks.unlink?.(String(args[0]));

      return actual.unlinkSync(...args);
    }) as typeof actual.unlinkSync,
  };
});

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;

/** Makes `process.platform` say so, until the test ends. */
function pretendToBe(name: 'linux' | 'win32'): void {
  Object.defineProperty(process, 'platform', { ...platform, value: name });
}

/** An error the way Node raises one for a system call. */
function errno(code: string): Error {
  return Object.assign(new Error(`${code}: refused`), { code, syscall: 'open' });
}

let dir: string;

beforeEach(() => {
  dir = join(tempDir('sigil-ext-lock-platform-'), 'extensions');
  mkdirSync(dir, { recursive: true });
});

afterEach(() => {
  Object.defineProperty(process, 'platform', platform);
  hooks.open = undefined;
  hooks.unlink = undefined;
  vi.useRealTimers();
});

describe('creating the lock', () => {
  it.each(['EBUSY', 'EPERM', 'EACCES'])(
    'should read %s as held on Windows, and take the lock once it clears',
    async (code) => {
      pretendToBe('win32');

      let refused = 2;

      hooks.open = (path) => {
        if (path === lockPath(dir, 'deploy') && refused-- > 0) {
          throw errno(code);
        }
      };
      await expect(withMountLock(dir, 'deploy', () => 'ran', { wait: 5000 })).resolves.toBe('ran');
      expect(refused).toBeLessThan(0);
      expect(existsSync(lockPath(dir, 'deploy'))).toBe(false);
    }
  );

  it.each(['EBUSY', 'EPERM', 'EACCES'])(
    'should wait out the deadline on %s on Windows, and say what to remove',
    async (code) => {
      pretendToBe('win32');
      hooks.open = () => {
        throw errno(code);
      };

      const error = await withMountLock(dir, 'deploy', () => 'never', { wait: 120 }).catch(
        (e: unknown) => e
      );

      expect(error).toBeInstanceOf(CLIError);
      expect((error as CLIError).message).toContain(lockPath(dir, 'deploy'));
    }
  );

  it.each(['EBUSY', 'EPERM', 'EACCES'])(
    'should throw %s at once anywhere else, since it is not an answer about the lock',
    async (code) => {
      pretendToBe('linux');

      let tries = 0;

      hooks.open = () => {
        tries++;
        throw errno(code);
      };

      const started = Date.now();
      const error = await withMountLock(dir, 'deploy', () => 'never', { wait: 5000 }).catch(
        (e: unknown) => e
      );

      expect(error).not.toBeInstanceOf(CLIError);
      expect((error as { code?: string }).code).toBe(code);
      expect(tries).toBe(1);
      expect(Date.now() - started).toBeLessThan(2000);
    }
  );

  it('should throw anything else at once, on Windows too', async () => {
    pretendToBe('win32');
    hooks.open = () => {
      throw errno('ENOSPC');
    };
    await expect(withMountLock(dir, 'deploy', () => 'never', { wait: 5000 })).rejects.toMatchObject(
      { code: 'ENOSPC' }
    );
  });
});

describe('releasing the lock', () => {
  /** Makes the delete of the lock fail `times` times with `code`, and counts the tries. */
  function refuseDeletes(code: string, times: number): { tries: () => number } {
    let tries = 0;

    hooks.unlink = (path) => {
      if (path === lockPath(dir, 'deploy')) {
        tries++;

        if (tries <= times) {
          throw errno(code);
        }
      }
    };

    return { tries: () => tries };
  }

  it.each(['EBUSY', 'EPERM', 'EACCES'])(
    'should retry a delete that answers %s on Windows until it works',
    async (code) => {
      pretendToBe('win32');

      const deletes = refuseDeletes(code, 3);

      await withMountLock(dir, 'deploy', () => 'ran');
      expect(deletes.tries()).toBe(4);
      expect(existsSync(lockPath(dir, 'deploy'))).toBe(false);
    }
  );

  it('should give up after about a second on Windows, leave the lock to go stale, and not fail', async () => {
    pretendToBe('win32');
    vi.useFakeTimers({ toFake: ['setTimeout'] });

    const deletes = refuseDeletes('EPERM', Infinity);
    const held = withMountLock(dir, 'deploy', () => 'ran');

    await vi.advanceTimersByTimeAsync(5000);
    await expect(held).resolves.toBe('ran');
    // twenty looks at 50 ms: what a scanner holds a file for is well inside that
    expect(deletes.tries()).toBe(20);
    expect(readFileSync(lockPath(dir, 'deploy'), 'utf8')).toMatch(/^\d+:[0-9a-f]+$/);
  });

  it('should not retry a refused delete anywhere else, and not fail', async () => {
    pretendToBe('linux');

    const deletes = refuseDeletes('EPERM', Infinity);

    await expect(withMountLock(dir, 'deploy', () => 'ran')).resolves.toBe('ran');
    expect(deletes.tries()).toBe(1);
  });
});
