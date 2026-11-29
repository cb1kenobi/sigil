/**
 * Reading the Windows Recycle Bin back, and taking an item out of it.
 *
 * Read from the bin's own records rather than through the shell's Recycle Bin
 * folder. Each drive with a bin keeps the user's items in `$Recycle.Bin\<sid>`:
 * `$R<id>.<ext>` is the item, and `$I<id>.<ext>` beside it is a small record of
 * where it came from and when -- written by the shell, read by Explorer, and
 * plain enough to read with `node:fs`. The shell's own view of the same folder
 * names an item by its display name, which hides an extension where Explorer is
 * set to, and its restore verb is a menu entry that opens a dialog when the
 * original path is taken, which is the one thing a restore here must refuse
 * without asking.
 */

import { __ } from '../i18n/index.js';
import { exists, moveBack, type TrashItem } from './item.js';
import { powershell, run } from './spawn.js';
import { readdir, readFile, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

/** Milliseconds from 1601-01-01, where a `FILETIME` counts from, to 1970-01-01. */
const EPOCH_1601 = 11_644_473_600_000;

/**
 * A `$I` record, read: where the item came from and when it was recycled.
 *
 * Two layouts, told apart by the version in the first eight bytes. Both go on
 * with the item's size (eight bytes) and the time as a `FILETIME` (eight), then
 * the path in UTF-16: in version 1 (Windows Vista to 8.1) in a fixed field of 260
 * characters, and in version 2 (Windows 10 on) after a four-byte count of the
 * characters, the terminating NUL among them.
 *
 * @param record - The file's bytes.
 * @returns The path and the time, or nothing for a record in neither layout.
 */
export function parseRecord(record: Buffer): { deleted: Date; original: string } | undefined {
  if (record.length < 24) {
    return;
  }
  const version = record.readBigUInt64LE(0);
  let text: Buffer;
  if (version === 1n) {
    if (record.length < 24 + 520) {
      return;
    }
    text = record.subarray(24, 24 + 520);
  } else if (version === 2n) {
    if (record.length < 28) {
      return;
    }
    const chars = record.readUInt32LE(24);
    if (record.length < 28 + chars * 2) {
      return;
    }
    text = record.subarray(28, 28 + chars * 2);
  } else {
    return;
  }
  const decoded = text.toString('utf16le');
  const end = decoded.indexOf('\u0000');
  const original = end === -1 ? decoded : decoded.slice(0, end);
  if (original === '') {
    return;
  }
  const deleted = new Date(Number(record.readBigUInt64LE(16) / 10_000n) - EPOCH_1601);
  return { deleted, original };
}

/**
 * The items in some bins: every `$I` record that has its `$R` item beside it.
 *
 * A bin that is not there is a drive the user has recycled nothing on, and is
 * skipped; any other failure to read one is thrown rather than left out, so a
 * bin that cannot be read is never reported as empty.
 *
 * @param bins - Each a user's directory in a drive's bin: `C:\$Recycle.Bin\<sid>`.
 * @returns In the order the bins and their records were read.
 */
export async function readBins(bins: readonly string[]): Promise<TrashItem[]> {
  const items: TrashItem[] = [];
  for (const bin of bins) {
    let names: string[];
    try {
      names = await readdir(bin);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        continue;
      }
      throw err;
    }
    for (const name of names) {
      if (!/^\$I/i.test(name)) {
        continue;
      }
      const path = join(bin, `$R${name.slice(2)}`);
      if (!(await exists(path))) {
        continue;
      }
      let bytes: Buffer;
      try {
        bytes = await readFile(join(bin, name));
      } catch (err) {
        // restored or emptied between the listing and the read
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          continue;
        }
        throw err;
      }
      const record = parseRecord(bytes);
      if (record !== undefined) {
        items.push({ deleted: record.deleted, original: record.original, path });
      }
    }
  }
  return items;
}

/**
 * What the bins are found with: the user's SID, from `whoami`, and the roots of
 * the drives that can hold a bin -- fixed and removable, and ready, so a card
 * reader with no card is not asked. Not a network drive, which has no bin, and
 * which a `readdir()` would wait on for as long as the server takes to time out.
 *
 * Plain text, since a SID and a drive root are ASCII whatever the console's code
 * page.
 */
const WHERE = `$ErrorActionPreference = 'Stop'
& (Join-Path $env:SystemRoot 'System32\\whoami.exe') /user /fo csv /nh
[IO.DriveInfo]::GetDrives() | Where-Object { ($_.DriveType -eq 'Fixed' -or $_.DriveType -eq 'Removable') -and $_.IsReady } | ForEach-Object { $_.RootDirectory.FullName }
`;

/**
 * The user's directory in every drive's bin, from one PowerShell run.
 *
 * @returns `X:\$Recycle.Bin\<sid>` for each drive, whether or not it is there.
 * @throws If PowerShell fails, or does not name the user.
 */
export async function binsWindows(): Promise<string[]> {
  const out = await run(powershell(), [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(WHERE, 'utf16le').toString('base64'),
  ]);
  return binsFrom(out);
}

/**
 * What {@link WHERE} printed, as bins.
 *
 * @param out - The SID somewhere in `whoami`'s line, then one drive root a line.
 * @returns The bins.
 * @throws If there is no SID in it.
 */
export function binsFrom(out: string): string[] {
  const sid = /S-1-\d+(?:-\d+)+/.exec(out)?.[0];
  if (sid === undefined) {
    throw new Error(__`Windows did not say who the user is`);
  }
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[A-Za-z]:\\$/.test(line))
    .map((root) => `${root}$Recycle.Bin\\${sid}`);
}

/**
 * Moves an item out of the Recycle Bin to where it came from, then removes its
 * `$I` record.
 *
 * The item has to be a `$R` entry with its `$I` record beside it, which is what
 * tells a recycled item from any other path. The record goes after the move,
 * never before, and one that will not go once the item has moved is left rather
 * than reporting a failure for a restore that happened: Explorer shows nothing
 * for a record without its item.
 *
 * @param path - The `$R` item. Absolute.
 * @param original - Where it goes. Absolute.
 * @throws If it is not in the bin, or something is at `original` (`code` is
 *   `EEXIST`), or the move fails. The item stays in the bin.
 */
export async function restoreRecycled(path: string, original: string): Promise<void> {
  const name = basename(path);
  const record = join(dirname(path), `$I${name.slice(2)}`);
  if (!/^\$R/i.test(name) || !(await exists(record))) {
    throw new Error(__`the Recycle Bin has no record of it`);
  }
  await moveBack(path, original);
  await unlink(record).catch(() => {});
}
