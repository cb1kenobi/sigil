import {
  closeSync,
  constants,
  fchownSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  statSync,
} from 'node:fs';
import type { MakeDirectoryOptions, Stats } from 'node:fs';
import { dirname, resolve } from 'node:path';

interface MkdirOwnerOptions extends MakeDirectoryOptions {
  gid?: number;
  uid?: number;
}

export function mkdirOwnerSync(dest: string, opts: MkdirOwnerOptions = {}): void {
  dest = resolve(dest);

  const { gid, uid } = opts;
  const applyOwner = !!process.getuid && process.getuid() === 0;
  let origin: string | undefined;
  let originStats: Stats | undefined;

  if (applyOwner) {
    // the deepest directory that already exists is the last one this call did not
    // make, so it is where what is given away has to stop, and where an owner is
    // read from when the caller named none and nothing below it turns out to be
    // there already. It was once only looked for to read an owner; a named one was
    // given the file system root instead, which is no ceiling at all -- that pass
    // climbed until it met a directory already owned by the target, so
    // `mkdirOwnerSync('/var/lib/app/cache', { uid, gid })` run as root handed `/var`
    // away along with what it had just made
    //
    // `0` is root's uid and gid, and it is falsy: `uid && gid` read a caller
    // asking for group `0` -- `wheel`, and the group of every ancestor under
    // `/var` -- as a caller who asked for nothing, and `gid ||= st.gid` then put
    // the same `0` back. Whether an owner was given is a question about
    // `undefined`, so `makeOwned()` asks it with `??`
    for (origin = dest; ;) {
      try {
        // a link is passed over here and followed by `makeOwned()`
        const st = lstatSync(origin);
        if (st.isDirectory()) {
          originStats = st;
          break;
        }
      } catch {
        // continue
      }

      // the walk ends at the root whether or not it found a directory there. It
      // relies on finding one in order to stop, and `dirname('/')` is `'/'`, so on
      // a path whose every ancestor `lstatSync()` refuses it had nothing left to
      // climb and no reason to stop climbing
      const parent = dirname(origin);
      if (parent === origin) {
        break;
      }
      origin = parent;
    }
  }

  // `0o777` and not `0o7777`, which asked for setuid, setgid and sticky as well:
  // macOS drops those on a new directory and Linux keeps the sticky bit, so the
  // same call made a different directory per kernel, and nobody wanted either.
  // The umask still applies, and a caller's own `mode` replaces this one
  const options = { mode: 0o777, recursive: true, ...opts };

  if (originStats) {
    makeOwned(dest, { path: origin!, stats: originStats }, { gid, uid }, options);
  } else {
    mkdirSync(dest, options);
  }
}

/** A directory, and which one it was when it was looked at. */
export interface Level {
  path: string;
  stats: Stats;
}

/**
 * Makes each missing directory below `origin` and gives the ones this call made
 * to the owner: the one the caller named, and for what the caller left out, the
 * one of the nearest directory above that this call did not make. A link found on
 * the way is followed, so that is the directory the new one is physically in and
 * not the one the link is in (SIG-1437).
 *
 * The owner is set on an open descriptor, never by path: whoever owns a directory
 * on the way can replace it with a symlink, and a `chown` by path follows one in
 * the middle of it. The open refuses a link only at the end of the path and Node
 * has no `openat()`, so what was opened counts only if every directory above it
 * is still the one it was. See "A directory made as root is given away through a
 * descriptor" in `../config/AGENTS.md` for what that leaves open.
 */
function makeOwned(
  dest: string,
  origin: Level,
  owner: { gid?: number; uid?: number },
  options: MakeDirectoryOptions
): void {
  const paths: string[] = [];
  for (let path = dest; path !== origin.path && path !== dirname(path); path = dirname(path)) {
    paths.unshift(path);
  }

  const above = [origin];
  // every descriptor is closed, whether or not what it names is given away
  const opened: number[] = [];
  const made: { fd: number; stats: Stats; gid: number; uid: number }[] = [];
  // the deepest directory on the way that was there already
  let from = origin.stats;
  let intact = true;

  try {
    for (const path of paths) {
      let isNew = true;
      try {
        mkdirSync(path, { ...options, recursive: false });
      } catch (e: unknown) {
        // already there, as a directory or a link to one, so not this call's to
        // give away. Anything else at `dest` is the error it always was
        const { code } = e as NodeJS.ErrnoException;
        if (code !== 'EEXIST' || (path === dest && !statSync(path).isDirectory())) {
          throw e;
        }
        isNew = false;
      }

      // once something has moved, the directories are still made and no more of
      // them are given away
      if (!intact) {
        continue;
      }

      try {
        if (!isNew) {
          from = statSync(path);
          above.push({ path, stats: from });
          continue;
        }

        const fd = openSync(
          path,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
        );
        opened.push(fd);
        const stats = fstatSync(fd);
        intact = above.every(isUnmoved) && stats.uid === (process.geteuid?.() ?? 0);
        if (intact) {
          made.push({ fd, stats, gid: owner.gid ?? from.gid, uid: owner.uid ?? from.uid });
          above.push({ path, stats });
        }
      } catch {
        intact = false;
      }
    }

    // the group is asked about as well as the owner: a directory just made as
    // root is root's, so `{ uid: 0, gid: 1000 }` matches on `uid` alone
    for (const { fd, stats, gid, uid } of made) {
      if (stats.uid !== uid || stats.gid !== gid) {
        try {
          fchownSync(fd, uid, gid);
        } catch {
          break;
        }
      }
    }
  } finally {
    for (const fd of opened) {
      closeSync(fd);
    }
  }
}

/** Whether a path still leads to the directory it did, through any link. */
export function isUnmoved({ path, stats }: Level): boolean {
  const now = statSync(path);
  return now.dev === stats.dev && now.ino === stats.ino;
}
