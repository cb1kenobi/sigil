/**
 * Removing a scratch directory, which never fails.
 *
 * Its own module, which imports `node:fs` and nothing else, because it is exported from
 * `@ttylabs/sigil/extensions/install` for `@ttylabs/cli` as well as used by the installer, and an
 * entry that mounts extensions pays for every module its static graph reaches (`store.ts` is
 * seventeen kilobytes of the installer's own).
 */

import { rmSync } from 'node:fs';

/**
 * Removes a scratch directory, and never fails (SIG-1124).
 *
 * It is called from a `finally`, and a `finally` that throws replaces what the `try` was
 * throwing. Windows answers `EBUSY` from `rmdir` on node 22, and `EPERM` from `rm` on node 24
 * and later, for a directory a process has only just let go of -- the scanner, or a handle
 * outliving the child -- after the retries have run out (SIG-1131). An install refused for
 * being too large was told that removal's error instead of why. A directory
 * that cannot be removed is left where it is whether or not an error is in flight, **and the
 * caller says what reclaims it**: for `makeScratch()`'s `.partial-*` it is `sweepPartials()`, an
 * hour on, and for a runtime download's `.partial-*` the sweep that runs before the next download.
 * Failing an operation that worked over a directory that is cleaned up anyway would only move the
 * failure from the refusal to the success. A caller whose directory has **no** sweep and is not
 * the operating system's to clean (SIG-1125) must not use this unless something else makes what is
 * left harmless. There is one (SIG-1129): `distrust()` in `@ttylabs/cli` removes a cached runtime
 * that failed its check, and an entry it could not remove is never used, because every use asks
 * `distrust()` first and a download renames over it.
 *
 * It retries a refusal five times, which is about 2.1 s of blocking on Windows with node 24 and
 * later when the holder stays, and about 6 s on node 22 for a file in use (SIG-1161). That is right for a holder that is about to let go, which a scanner or a
 * handle outliving a child is, and wasted on one the caller already knows is not: pass
 * `{ retry: false }` for a directory that **this** process has just been refused the removal of,
 * and the removal is still tried, once.
 *
 * @param scratch - The directory, which is everything under it as well.
 * @param options - `retry: false` to try once and not five times. A removal that is not given it
 *   retries, as it always has.
 * @returns `true` if the removal threw and the directory may still be there, `false` if it was
 *   removed. A caller that only needed the directory gone ignores it. `distrust()` is the one
 *   that reports the answer, rather than looking to see whether the path is there afterwards: a
 *   path that is there again may be another build's (SIG-1195).
 */
export function removeScratch(scratch: string, options: { retry?: boolean } = {}): boolean {
  try {
    rmSync(scratch, {
      force: true,
      maxRetries: options.retry === false ? 0 : 5,
      recursive: true,
      retryDelay: 100,
    });

    return false;
  } catch {
    // left for whatever reclaims it
    return true;
  }
}
