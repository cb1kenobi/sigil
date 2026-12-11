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
import { closeSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from 'node:fs';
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
 * Waits for a lock somebody else holds, takes one over that has stood longer than
 * `stale` or whose holder's process is gone, and always releases its own -- whether `run` returns or throws.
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

  let cleared = false;

  while (!tryCreate(file, token)) {
    // a lock that was just removed is asked for again at once, whatever the
    // clock says: giving up on the iteration that cleared the way would blame
    // a lock that is no longer there
    // (once per sleep, so a delete that does not clear the name cannot spin)
    if (!cleared && takeOverIfAbandoned(file, stale)) {
      cleared = true;
      continue;
    }

    if (Date.now() >= deadline) {
      throw new CLIError(
        `Another operation on "${escapeControls(mount)}" is in progress and did not finish in ${wait / 1000} seconds. Try again; if none is running, remove ${escapeControls(file)}.`
      );
    }

    cleared = false;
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
  let fd: number;

  try {
    fd = openSync(file, 'wx');
  } catch (error) {
    const code = (error as { code?: string }).code;

    if (code === 'EEXIST' || (process.platform === 'win32' && BUSY.has(code as string))) {
      return false;
    }

    throw error;
  }

  try {
    writeSync(fd, token);

    return true;
  } catch (error) {
    // the name exists and nobody holds it: a lock this call made and cannot
    // use is removed here, since the release is for a lock that was got
    try {
      unlinkSync(file);
    } catch {
      // goes stale
    }

    throw error;
  } finally {
    closeSync(fd);
  }
}

/**
 * Removes the lock when it is older than `stale` or its holder is gone, and only that lock.
 *
 * The token is read before the age is asked and again before the delete, and the
 * file is deleted only if both reads agree (a lock that cannot be read is judged by
 * its age alone): a lock taken a moment after the first
 * read is a different one with a different token, and is left alone. A window
 * remains between the second read and the delete, which is a few microseconds
 * wide and requires two waiters to find one lock abandoned at once, whether it is old
 * or its holder is gone.
 */
function takeOverIfAbandoned(file: string, stale: number): boolean {
  let token: string | undefined;

  try {
    token = readFileSync(file, 'utf8');
  } catch (error) {
    // gone: the next create finds out. Anything else is a lock this process
    // cannot read -- a mode, a second user, a scanner -- which is no reason
    // to leave it for ever: it is taken over by age alone
    if ((error as { code?: string }).code === 'ENOENT') {
      return false;
    }
  }

  try {
    // a holder that is gone is not waited for until the lock is old: the token
    // says whose it is, and this machine can say whether that process is still
    // there. An old lock is taken over whoever it names, so a pid that was
    // reused cannot hold one for ever
    if (token !== undefined && holderIsGone(token)) {
      return removeIf(file, token);
    }

    if (Date.now() - statSync(file).mtimeMs <= stale) {
      return false;
    }

    if (token === undefined) {
      unlinkSync(file);

      return true;
    }

    return removeIf(file, token);
  } catch {
    return false;
  }
}

/**
 * Whether the process a token names is known not to exist.
 *
 * `process.kill(pid, 0)` sends nothing and says whether the process could be
 * signalled: `ESRCH` is that there is no such process, and `EPERM` is that there
 * is one that belongs to somebody else, which is alive. Any other answer, a
 * token that does not start with a pid, and a pid that is not a plain positive
 * integer (`0` and a negative one name a process **group**, which is not a
 * holder) say nothing, and the lock is judged by its age as before. A process
 * that is gone and whose pid was reused reads as alive, which costs the wait
 * and no more.
 */
function holderIsGone(token: string): boolean {
  const match = /^([1-9][0-9]{0,9}):/.exec(token);

  if (match === null) {
    return false;
  }

  return processIsGone(Number(match[1]));
}

/**
 * Whether there is known to be no process with this number, which `process.kill(pid, 0)` asks
 * without sending anything: `ESRCH` is none, and anything else (`EPERM` is somebody else's
 * process, and Windows has its own refusals for one it will not open) is one that may be there.
 * A number that has been given out again is somebody else's and reads as there, which errs
 * toward the process still running.
 */
export function processIsGone(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return false;
  } catch (error) {
    return (error as { code?: string }).code === 'ESRCH';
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
      // a refusal is transient only on Windows; elsewhere it is an answer
      if (process.platform !== 'win32' || !BUSY.has((error as { code?: string }).code as string)) {
        return;
      }
    }

    await new Promise((done) => setTimeout(done, POLL));
  }
}

/** Deletes `file` if it still holds `token`, and says nothing if it does not. */
function removeIf(file: string, token: string): boolean {
  try {
    if (readFileSync(file, 'utf8') === token) {
      unlinkSync(file);

      return true;
    }
  } catch {
    // somebody else removed it, or it is held open on Windows and goes stale
  }

  return false;
}
