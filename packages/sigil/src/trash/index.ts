/**
 * `trash()`: moving a file or a directory to the trash, the way a desktop does.
 *
 * Written here rather than taken as a dependency, which is what the
 * zero-dependency constraint means in practice: each platform is reached with
 * what it already has. macOS through `NSFileManager`, by way of `osascript`;
 * Windows through the shell's `IFileOperation`, by way of PowerShell; and Linux
 * and every other Unix by the freedesktop.org spec, written out in
 * `freedesktop.ts` with nothing but `node:fs`.
 *
 * ## What it promises
 *
 * The item goes to the trash, or stays where it was and this throws. It never
 * deletes anything, as a fallback or otherwise: where the platform would delete an
 * item rather than keep it -- Windows, for one too large for its bin or on a drive
 * without one -- that is refused, and where the trash is on another device than
 * the item -- Linux, with no trash of its own on the item's mount -- it is not
 * copied there either. A delete the user can take back is the whole point, so
 * the one failure that cannot happen is a delete they cannot.
 *
 * ## Taking it back
 *
 * `restoreFromTrash()` moves an item back to where it came from, and refuses --
 * leaving it in the trash -- while anything is there now. `listTrash()` reads the
 * trash's own records, on Linux and Windows; macOS keeps them where a program
 * without Full Disk Access cannot read them, and in a format nothing documents,
 * so there it throws and says so. Restoring needs no list: what `trash()`
 * resolved with and the path it was handed are an item, on every platform.
 *
 * `AGENTS.md` beside this file says why each platform is reached the way it is.
 */

import { __ } from '../i18n/index.js';
import { baseDir } from '../paths.js';
import {
  listFreedesktop,
  newestFirst,
  restoreFreedesktop,
  trashFreedesktop,
} from './freedesktop.js';
import type { TrashItem } from './item.js';
import { listMacos, restoreMacos, trashMacos } from './macos.js';
import { binsWindows, readBins, restoreRecycled } from './recycle-bin.js';
import { trashWindows } from './windows.js';
import { lstat } from 'node:fs/promises';
import { resolve } from 'node:path';

export type { TrashItem } from './item.js';

/**
 * Moves a file or a directory to the trash.
 *
 * A symbolic link is moved as a link: what it points at is never touched. On
 * Linux the trash is the freedesktop.org one -- `$XDG_DATA_HOME/Trash`, or the
 * trash at the top of the item's own mount -- so pointing `XDG_DATA_HOME`
 * somewhere else points it at another trash, which is how a test keeps out of
 * the user's.
 *
 * The platform is read per call rather than when the module loads, the way
 * `which()` reads it.
 *
 * @param path - What to move, relative to the working directory or absolute.
 * @returns Where it is now, inside the trash -- for a message, or with `path`, as
 *   the item {@link restoreFromTrash} takes back out: an undo. Empty on Windows,
 *   in the rare case the shell recycled the item without saying where, which
 *   leaves {@link listTrash} as the way to find it.
 * @throws If it is not there, or the trash will not take it. Either way nothing
 *   was moved or deleted, and the message says why.
 */
export async function trash(path: string): Promise<string> {
  // `resolve('')` is the working directory, which is not what an empty string
  // asked for and is the last thing to move by accident
  if (typeof path !== 'string' || path === '') {
    throw new TypeError(`Expected a path to move to the trash`);
  }
  const absolute = resolve(path);
  try {
    // the link, never what it points at, and the same error for a missing path
    // on every platform rather than three phrasings of it
    await lstat(absolute);
    if (process.platform === 'darwin') {
      return await trashMacos(absolute);
    }
    if (process.platform === 'win32') {
      return await trashWindows(absolute);
    }
    return (await trashFreedesktop(absolute, { dataHome: dataHome() })).path;
  } catch (err) {
    throw failure(err, (why) => __`Could not move ${absolute} to the trash: ${why}`);
  }
}

/**
 * What is in the user's trash, with where each item came from and when it went.
 *
 * On Linux and every other Unix, the freedesktop.org trash: the home trash, and
 * the trash at the top of each mount that has one the user may use, read from
 * their `.trashinfo` files. On Windows, the Recycle Bin of every fixed and
 * removable drive, read from its `$I` records. Items any program put there are
 * listed, not only the ones `trash()` did. Nothing is changed by listing.
 *
 * On macOS it throws, and that is the answer rather than a gap: a program can read
 * the Trash only with Full Disk Access, and where each item came from is kept in
 * Finder's own undocumented records even then. The error's `cause` has the `code`
 * `ENOTSUP`. Restoring an item `trash()` moved needs no list -- see
 * {@link restoreFromTrash}.
 *
 * @returns Newest first; an item whose record does not say when comes last.
 * @throws If the trash cannot be read, rather than answering with less than is
 *   there -- and always on macOS.
 */
export async function listTrash(): Promise<TrashItem[]> {
  try {
    if (process.platform === 'darwin') {
      return listMacos();
    }
    if (process.platform === 'win32') {
      return (await readBins(await binsWindows())).sort(newestFirst);
    }
    return await listFreedesktop({ dataHome: dataHome() });
  } catch (err) {
    throw failure(err, (why) => __`Could not list the trash: ${why}`);
  }
}

/**
 * Moves an item out of the trash, back to where it came from.
 *
 * Refused, with the item left in the trash, while anything at all has the path
 * it came from -- a restore never writes over what is there now -- and the
 * error's `cause` then has the `code` `EEXIST`. The directory it goes back into
 * is made if it has gone. It is one rename, so an item that would have to cross
 * devices to get back stays where it is too. The trash's own record of the item
 * -- the `.trashinfo`, or the `$I` file -- goes with it.
 *
 * The item is an entry from {@link listTrash}, or -- which is how an app offers
 * an undo, and the only way on macOS -- the path `trash()` resolved with and the
 * path it was handed:
 *
 * ```ts
 * const path = await trash(file);
 * await restoreFromTrash({ original: file, path });
 * ```
 *
 * The path has to be in a trash, beside the platform's record of it where the
 * platform keeps one, so that this cannot be used to move an arbitrary file.
 * It is put back at `original` as given, which for a listed item is what the
 * trash recorded.
 *
 * @param item - Where it is in the trash, and where it goes; relative to the
 *   working directory, or absolute.
 * @returns Where it is now: `original`, absolute.
 * @throws If it is not in a trash, something has its original path, or the move
 *   fails. Either way the item is still in the trash, and the message says why.
 */
export async function restoreFromTrash(
  item: Pick<TrashItem, 'original' | 'path'>
): Promise<string> {
  const { original, path } = item ?? {};
  if (typeof path !== 'string' || path === '' || typeof original !== 'string' || original === '') {
    throw new TypeError(`Expected an item with the path it has in the trash and its original path`);
  }
  const from = resolve(path);
  const to = resolve(original);
  try {
    if (process.platform === 'darwin') {
      await restoreMacos(from, to);
    } else if (process.platform === 'win32') {
      await restoreRecycled(from, to);
    } else {
      await restoreFreedesktop(from, to);
    }
    return to;
  } catch (err) {
    throw failure(err, (why) => __`Could not restore ${to} from the trash: ${why}`);
  }
}

/**
 * `$XDG_DATA_HOME`, where the home freedesktop trash is: the spec's default
 * spelled as `paths.ts` spells it, through the same rule, so a `~` with no home
 * to put over it is not absolute and is no trash.
 */
function dataHome(): string {
  const found = baseDir(process.env.XDG_DATA_HOME) ?? baseDir('~/.local/share');
  if (!found) {
    throw new Error(__`there is no home directory to keep a trash in`);
  }
  return found;
}

/**
 * The error every function here throws: a message naming the whole path, and a
 * `cause` that is the reason alone -- for a screen that already shows the name.
 * For an errno error the paths node appends are cut from the reason, and the
 * original is the `cause`'s own `cause`; any other error is the `cause` itself,
 * so a `code` it carries is still on it.
 */
function failure(err: unknown, say: (why: string) => string): Error {
  const why = reasonOf(err);
  return new Error(say(why), {
    cause: why === (err as Error)?.message ? err : new Error(why, { cause: err }),
  });
}

/**
 * Why, without the paths: node puts them at the end of an errno error's message
 * -- `ENOENT: no such file or directory, lstat '/a/b'` -- and the `cause` is for a
 * screen that already shows the name. `err.code` and `err.path` are kept on the
 * error the reason wraps.
 */
function reasonOf(err: unknown): string {
  const e = err as NodeJS.ErrnoException;
  const message = e instanceof Error ? e.message : String(err);
  if (e?.code && e.syscall) {
    const at = message.indexOf(`, ${e.syscall} `);
    return at === -1 ? message : message.slice(0, at);
  }
  return message;
}
