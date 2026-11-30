/**
 * What every platform's half shares: what an item in the trash is, and the one
 * move that takes it back out.
 */

import { __ } from '../i18n/index.js';
import { lstat, mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';

/** One item in the trash, as the trash's own record describes it. */
export interface TrashItem {
  /**
   * When it was trashed, or nothing where the record does not say in a form
   * that can be read -- the `.trashinfo` a program other than this one wrote.
   */
  readonly deleted?: Date;
  /** Where it came from, absolute: where restoring it puts it. */
  readonly original: string;
  /** Where it is now, inside the trash: what `trash()` resolved with. */
  readonly path: string;
}

/** Whether anything, even a dangling link, has this path: `lstat()`, so a link is asked about and not its target. */
export async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Moves an item out of the trash to where it came from, or leaves it where it is
 * and throws.
 *
 * Refused while anything has the original path, a dangling link included, with
 * an error whose `code` is `EEXIST`: a restore never writes over what is there
 * now. The directory it goes back into is made if it has gone, the way a file
 * manager's restore makes it. One `rename()`, so an item on another device than
 * the path it came from -- a drive letter that now names another drive -- is a
 * failure and never a copy.
 *
 * @param from - Where it is in the trash.
 * @param to - Where it goes.
 */
export async function moveBack(from: string, to: string): Promise<void> {
  // the item first, so a path that is not in the trash any more says so rather
  // than being reported as taken
  await lstat(from);
  if (await exists(to)) {
    throw Object.assign(new Error(__`something is already there`), { code: 'EEXIST' });
  }
  await mkdir(dirname(to), { recursive: true });
  await rename(from, to);
}
