/**
 * The macOS trash, through `NSFileManager`, which `osascript` reaches from
 * JavaScript for Automation.
 *
 * Not Finder, and not a `rename()` into `~/.Trash`. AGENTS.md beside this file
 * has the comparison; the short of it is that this is the one of the three that
 * needs no permission prompt, no GUI session, and no rules of ours about which
 * volume's trash an item belongs in or what a second `a.txt` is called.
 */

import { __ } from '../i18n/index.js';
import { moveBack } from './item.js';
import { run } from './spawn.js';
import { basename, dirname } from 'node:path';

/**
 * The script. The path comes in as an argument, never inside the source, so no
 * name can be read as code. The answer is JSON with every character past ASCII
 * escaped, so nothing depends on what encoding `osascript` writes.
 *
 * `$()` rather than `Ref()` for the two out parameters: `Ref()` crashes
 * `osascript` with a segfault on this call once the item has already been moved,
 * which is the one moment a crash cannot be allowed -- the caller would be told
 * it failed about a file that is in the trash.
 */
const SCRIPT = `ObjC.import('Foundation');
function run(argv) {
  const url = $.NSURL.fileURLWithPath(argv[0]);
  const moved = $();
  const error = $();
  const ok = $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError(url, moved, error);
  const answer = ok ? { path: moved.path.js } : { error: error.localizedDescription.js };
  return JSON.stringify(answer).replace(/[\\u007f-\\uffff]/g, (c) => '\\\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}`;

/**
 * Moves a file or a directory to the trash for the volume it is on.
 *
 * @param path - Absolute.
 * @returns Where it went, which `NSFileManager` chose, `a 2.txt` beside an
 *   `a.txt` already in the trash.
 * @throws If `NSFileManager` would not, with its reason.
 */
export async function trashMacos(path: string): Promise<string> {
  const out = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT, path]);
  let answer: { error?: string; path?: string };
  try {
    answer = JSON.parse(out);
  } catch {
    throw new Error(__`osascript answered ${JSON.stringify(out.trim())}`);
  }
  if (answer.path === undefined) {
    throw new Error(answer.error ?? __`osascript gave no reason`);
  }
  return answer.path;
}

/**
 * Why the macOS Trash is not listed, which is the whole of what listing it does.
 *
 * Measured as of SIG-489 on macOS 27, from a terminal without Full Disk Access:
 * `readdir()` of `~/.Trash` and a read of the `.DS_Store` in it are both `EPERM`.
 * And granting it would not be enough, which is why the message does not send
 * anybody to grant it: where each item came from is kept in that `.DS_Store`, in
 * Finder's own undocumented format, and in nothing on the item itself -- a
 * trashed file carries no attribute naming its origin. So there is no list that
 * could say where an item goes back to, and an empty one would say the Trash is
 * empty.
 *
 * @throws Always, with `code` `ENOTSUP`.
 */
export function listMacos(): never {
  throw Object.assign(
    new Error(
      __`macOS lets a program read the Trash only with Full Disk Access, and even then keeps where each item came from in Finder's own records, which are not read here`
    ),
    { code: 'ENOTSUP' }
  );
}

/**
 * Moves an item out of the macOS Trash, back to the path it is known to have
 * come from.
 *
 * Needs no Full Disk Access: the Trash cannot be listed or read without it, but
 * renaming an item whose path is already known -- the path `trashMacos()`
 * answered -- out of it can, which is measured rather than assumed. Finder's
 * put-back record for it is left in the `.DS_Store`, which cannot be written
 * without the access either, and is harmless: Finder offers Put Back only for an
 * item that is still in the Trash.
 *
 * @param path - Where it is: directly inside `~/.Trash`, or a volume's
 *   `.Trashes/<uid>`, which is where `NSFileManager` puts an item. Absolute.
 * @param original - Where it goes. Absolute.
 * @throws If it is not in a trash, or something is at `original` (`code` is
 *   `EEXIST`), or the move fails. The item stays in the Trash.
 */
export async function restoreMacos(path: string, original: string): Promise<void> {
  const parent = dirname(path);
  const inTrash =
    basename(parent) === '.Trash' ||
    (basename(dirname(parent)) === '.Trashes' && basename(parent) === String(process.getuid?.()));
  if (!inTrash) {
    throw new Error(__`it is not in a trash`);
  }
  await moveBack(path, original);
}
