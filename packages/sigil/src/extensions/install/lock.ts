/**
 * A lock per mount, held while the mount's directory is changed.
 *
 * The store has no shared index, so two installs of **different** extensions
 * never touch a common file. Two of the **same** one do -- the same record, the
 * same directory -- and without a lock each moves its own version in, each writes
 * its own record, and each then sweeps whatever its own record does not name: so
 * the one that finishes first has its record written over and the other's sweep
 * removes the directory the surviving record names. This is the lock that stops
 * that, and it is the only shared state the layout has.
 *
 * It is a file, `<dir>/.lock-<mount>`, made with an exclusive create and holding
 * a token its holder made. It sits **beside** the mount's directory rather than in
 * it, because an uninstall removes that directory, and its name starts with a dot
 * so that `installedExtensions()` and `listMounts()` read past it.
 */

import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { assertMount } from './store.js';
import { randomBytes } from 'node:crypto';
import { readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** How long a lock may stand before it is taken for a dead process's, in ms. */
const STALE = 30_000;

/** How long a caller waits for a lock, in ms. More than {@link STALE}, so a lock left behind is always taken over inside the wait. */
const WAIT = 45_000;

/** The pause between looks, in ms. */
const POLL = 50;

/** What Windows answers for a file that is being deleted or is held by a scanner. */
const BUSY: ReadonlySet<string> = new Set(['EACCES', 'EBUSY', 'EPERM']);

/** What a caller may change about how long it waits, which is for a test to make short. */
export interface LockTiming {
  /** How long a lock may stand before it is taken over, in ms. */
  readonly stale?: number;
  /** How long to wait for it, in ms. */
  readonly wait?: number;
}

/** The lock's path. */
export function lockPath(dir: string, mount: string): string {
  return join(dir, `.lock-${assertMount(mount)}`);
}

/**
 * Runs `run` while holding the lock for one mount.
 *
 * Waits for a lock somebody else holds, takes one that has stood longer than
 * `stale` over, and always releases its own -- whether `run` returns or throws.
 * The extensions directory has to exist.
 *
 * @param dir - The extensions directory.
 * @param mount - The mount name.
 * @param run - What to do while holding it.
 * @param timing - How long to wait and when a lock is stale.
 * @returns What `run` returned.
 * @throws A `CLIError` when the lock is not free in time, or whatever `run` throws.
 */
export async function withMountLock<T>(
  dir: string,
  mount: string,
  run: () => Promise<T> | T,
  timing: LockTiming = {}
): Promise<T> {
  const file = lockPath(dir, mount);
  const stale = timing.stale ?? STALE;
  const wait = timing.wait ?? WAIT;
  const token = `${process.pid}:${randomBytes(8).toString('hex')}`;
  const deadline = Date.now() + wait;

  while (!tryCreate(file, token)) {
    takeOverIfStale(file, stale);

    if (Date.now() >= deadline) {
      throw new CLIError(
        `Another operation on "${escapeControls(mount)}" is in progress and did not finish in ${wait / 1000} seconds. Try again; if none is running, remove ${escapeControls(file)}.`
      );
    }

    await new Promise((done) => setTimeout(done, POLL));
  }

  try {
    return await run();
  } finally {
    // only a lock that still holds our token: one we were taken over from is
    // somebody else's now
    await release(file, token);
  }
}

/**
 * Makes the lock.
 *
 * `EEXIST` is the lock being held. So, **on Windows only**, are `EPERM`, `EBUSY`
 * and `EACCES`, which is what a file that is being deleted answers; they are
 * retried like `EEXIST` and the deadline is what ends them. On every other
 * platform they mean the directory cannot be written, which is not an answer
 * about the lock and is the caller's to hear at once, not after the wait.
 */
function tryCreate(file: string, token: string): boolean {
  try {
    writeFileSync(file, token, { flag: 'wx' });

    return true;
  } catch (error) {
    const code = (error as { code?: string }).code;

    if (code === 'EEXIST' || (process.platform === 'win32' && BUSY.has(code as string))) {
      return false;
    }

    throw error;
  }
}

/**
 * Removes the lock when it is older than `stale`, and only that lock.
 *
 * The token is read before the age is asked and again before the delete, and the
 * file is deleted only if both reads agree: a lock taken a moment after the first
 * read is a different one with a different token, and is left alone. A window
 * remains between the second read and the delete, which is a few microseconds
 * wide and requires two waiters to find one lock stale at once.
 */
function takeOverIfStale(file: string, stale: number): void {
  try {
    const token = readFileSync(file, 'utf8');

    if (Date.now() - statSync(file).mtimeMs <= stale) {
      return;
    }

    removeIf(file, token);
  } catch {
    // gone already, or being deleted: the next create finds out
  }
}

/**
 * Gives the lock back, retrying for about a second where Windows refuses the delete.
 *
 * A refusal that outlasts that leaves the lock to go stale, which costs the next
 * caller the wait rather than failing an operation that has already finished.
 */
async function release(file: string, token: string): Promise<void> {
  for (let tries = 0; tries < 20; tries++) {
    try {
      if (readFileSync(file, 'utf8') === token) {
        unlinkSync(file);
      }

      return;
    } catch (error) {
      if (!BUSY.has((error as { code?: string }).code as string)) {
        return;
      }
    }

    await new Promise((done) => setTimeout(done, POLL));
  }
}

/** Deletes `file` if it still holds `token`, and says nothing if it does not. */
function removeIf(file: string, token: string): void {
  try {
    if (readFileSync(file, 'utf8') === token) {
      unlinkSync(file);
    }
  } catch {
    // somebody else removed it, or it is held open on Windows and goes stale
  }
}
