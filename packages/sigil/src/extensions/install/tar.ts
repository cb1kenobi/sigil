/**
 * A tar reader: ustar and pax over `node:zlib`, which refuses what an extension
 * has no use for.
 *
 * Our own and not the system's `tar`, for two reasons that are both about
 * trust. The first is which `tar` it would be: Git's GNU tar is first on `PATH`
 * on a Windows machine that has Git, and it reads `C:\...` as a remote host.
 * The second is what it would do with an archive nobody vouched for, which is
 * everything an `https://` URL without an `--integrity` is: `tar -x` happily
 * writes a symbolic link pointing anywhere and then writes through it. Reading
 * the archive ourselves is what lets the answer be "no" to a link of either
 * kind, an absolute path and a `..` before a byte of it is written.
 *
 * The same precedent as `src/png/`: a format with a specification and a
 * standard library to do the hard part, and no dependency.
 */

import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { RESERVED } from './names.js';
import { gunzipSync } from 'node:zlib';

/** One thing an archive holds: a file or a directory. A link never gets this far. */
export interface TarEntry {
  /** The bytes, empty for a directory. */
  readonly data: Buffer;
  /** The permission bits the archive recorded. */
  readonly mode: number;
  /** `/` separated, relative, with no `.` or `..` segment: safe to join onto a directory. */
  readonly path: string;
  /** What it is. */
  readonly type: 'directory' | 'file';
}

/** What a reader will accept, so a hostile archive is refused rather than endured. */
export interface TarLimits {
  /** Entries, files and directories together. */
  readonly entries: number;
  /** Bytes after the gunzip, which is what a gzip bomb inflates. */
  readonly inflated: number;
}

/** The limits a reader is run with unless a test lowers them. */
export const TAR_LIMITS: TarLimits = { entries: 50_000, inflated: 512 * 1024 * 1024 };

const BLOCK = 512;

/**
 * Checks an entry's path and returns it normalized.
 *
 * Refused outright, not repaired: an absolute path, a `..` segment, a
 * backslash (a separator on Windows and a name character here, and which one
 * it is must not depend on where it is read), a colon in any segment (a drive,
 * or an NTFS stream), a control character, and the reserved names above. A `.`
 * segment and an empty one -- `a//b`, `./a` -- are dropped, which is what every
 * tar writer's `./` prefix needs and costs nothing.
 *
 * @param raw - The path as the archive spells it.
 * @param shown - How to name the archive in a message.
 * @returns The path, or `''` for an entry that is only the archive's own root (`./`).
 * @throws A `CLIError` for one that is not safe.
 */
export function safePath(raw: string, shown: string): string {
  const refuse = (why: string): never => {
    throw new CLIError(
      `Refusing ${shown}: it contains the path "${escapeControls(raw)}", which ${why}. Nothing was extracted.`
    );
  };

  if (raw.includes('\0')) {
    refuse('has a NUL in it');
  }

  if (raw.startsWith('/')) {
    refuse('is absolute');
  }

  if (raw.includes('\\')) {
    refuse('has a backslash, which is a separator on one platform and a letter on another');
  }

  const segments: string[] = [];

  for (const segment of raw.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }

    if (segment === '..') {
      refuse('climbs out of the directory it is extracted into with ".."');
    }

    if (segment.includes(':')) {
      refuse('has a ":" in it, which names a drive or a stream on Windows');
    }

    if (/\p{Cc}/u.test(segment)) {
      refuse('has a control character in it');
    }

    if (RESERVED.test(segment) || /[. ]$/.test(segment)) {
      refuse('is a name Windows will not write as it is spelled');
    }

    segments.push(segment);
  }

  return segments.join('/');
}

/** An octal field, which a header pads with NUL and space. */
function octal(field: Buffer): number {
  // base-256, for a size over 8 GiB, which is no extension
  if (field[0]! & 0x80) {
    return Number.NaN;
  }

  const text = field
    .toString('latin1')
    .replace(/[\0 ]+$/, '')
    .replace(/^[\0 ]+/, '');

  return text === '' ? 0 : /^[0-7]+$/.test(text) ? parseInt(text, 8) : Number.NaN;
}

/** A NUL-terminated string field. */
function text(field: Buffer): string {
  const end = field.indexOf(0);

  return field.toString('utf8', 0, end === -1 ? field.length : end);
}

/** The `key=value` records of a pax header, whose lengths are in bytes and include their own digits. */
function paxRecords(body: Buffer): Map<string, string> {
  const records = new Map<string, string>();
  let at = 0;

  while (at < body.length) {
    const space = body.indexOf(0x20, at);
    const length = Number(body.toString('latin1', at, space));

    if (
      space === -1 ||
      !Number.isInteger(length) ||
      length <= space - at ||
      at + length > body.length
    ) {
      throw new CLIError('Refusing the archive: a pax header in it is malformed.');
    }

    const record = body.toString('utf8', space + 1, at + length - 1);
    const equals = record.indexOf('=');

    if (equals > 0) {
      records.set(record.slice(0, equals), record.slice(equals + 1));
    }

    at += length;
  }

  return records;
}

/** The checksum a header should carry: every byte as unsigned, the checksum field as spaces. */
function checksum(header: Buffer): number {
  let sum = 0;

  for (let at = 0; at < BLOCK; at++) {
    sum += at >= 148 && at < 156 ? 0x20 : header[at]!;
  }

  return sum;
}

/** The gzip magic. */
function isGzip(bytes: Buffer): boolean {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * Reads an archive.
 *
 * Gzipped or not, by its first two bytes. Every entry is checked as it is read
 * and the first one that is not allowed ends the read: a symbolic link, a hard
 * link, a device, a pipe, a path that is unsafe (see {@link safePath}). Nothing
 * is written here, so there is nothing to clean up after a refusal.
 *
 * The ustar name and prefix, the pax `path` and `size` (per entry; a global
 * header is skipped, since one that renames every entry is no archive anyone
 * built on purpose) and GNU's long name record are read. A file's mode keeps
 * only whether anybody may execute it, which is what the caller needs and all a
 * setuid bit could be.
 *
 * @param input - The archive, gzipped or not.
 * @param limits - What to accept.
 * @returns Its files and directories, in archive order.
 * @throws A `CLIError` for something that is not a tar archive, is cut off,
 *   holds more than the limits allow, or holds a link or anything not allowed.
 */
export function readTar(input: Buffer, limits: TarLimits = TAR_LIMITS): TarEntry[] {
  let bytes = input;

  if (isGzip(input)) {
    try {
      bytes = gunzipSync(input, { maxOutputLength: limits.inflated });
    } catch (error) {
      const code = (error as { code?: unknown }).code;

      throw new CLIError(
        code === 'ERR_BUFFER_TOO_LARGE'
          ? `Refusing the archive: it inflates to more than ${Math.round(limits.inflated / (1024 * 1024))} MiB, which is more than an extension is.`
          : `The archive is not readable: ${escapeControls((error as Error).message)}.`
      );
    }
  }

  const entries: TarEntry[] = [];
  let at = 0;
  let pax = new Map<string, string>();
  let longName: string | undefined;

  while (at + BLOCK <= bytes.length) {
    const header = bytes.subarray(at, at + BLOCK);

    // two zero blocks end an archive, and one is enough to say so
    if (header.every((byte) => byte === 0)) {
      if (at === 0) {
        throw new CLIError('The file is not a tar archive: it holds nothing.');
      }

      return entries;
    }

    const stored = octal(header.subarray(148, 156));

    if (stored !== checksum(header)) {
      throw new CLIError(
        entries.length === 0
          ? 'The file is not a tar archive: its first header does not check out.'
          : 'The archive is damaged: a header in it does not check out.'
      );
    }

    const type = String.fromCharCode(header[156] || 0x30);
    const ustar = header.toString('latin1', 257, 263) === 'ustar\0';
    const size = pax.has('size') ? Number(pax.get('size')) : octal(header.subarray(124, 136));

    if (!Number.isSafeInteger(size) || size < 0 || at + BLOCK + size > bytes.length) {
      throw new CLIError('The archive is cut off, or a size in it is not one it can read.');
    }

    const body = bytes.subarray(at + BLOCK, at + BLOCK + size);
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;

    // metadata for what follows, never an entry of its own
    if (type === 'x') {
      pax = paxRecords(body);
      continue;
    }

    if (type === 'g' || type === 'K') {
      continue;
    }

    if (type === 'L') {
      longName = text(body);
      continue;
    }

    const prefix = ustar ? text(header.subarray(345, 500)) : '';
    const own = text(header.subarray(0, 100));
    const raw = pax.get('path') ?? longName ?? (prefix ? `${prefix}/${own}` : own);

    pax = new Map();
    longName = undefined;

    const shown = 'the archive';

    switch (type) {
      case '1':
        throw new CLIError(
          `Refusing ${shown}: "${escapeControls(raw)}" is a hard link, which an extension has no use for and which can point at a file it has no business with. Nothing was extracted.`
        );
      case '2':
        throw new CLIError(
          `Refusing ${shown}: "${escapeControls(raw)}" is a symbolic link, which an extension has no use for and which can point at a file it has no business with. Nothing was extracted.`
        );
      case '3':
      case '4':
      case '6':
        throw new CLIError(
          `Refusing ${shown}: "${escapeControls(raw)}" is a device or a pipe, which is not a file an extension can ship. Nothing was extracted.`
        );
      case '0':
      case '7':
      case '5':
        break;
      default:
        throw new CLIError(
          `Refusing ${shown}: "${escapeControls(raw)}" is an entry of a kind this reader does not know (type ${escapeControls(type)}). Nothing was extracted.`
        );
    }

    if (entries.length >= limits.entries) {
      throw new CLIError(
        `Refusing ${shown}: it holds more than ${limits.entries} entries, which is more than an extension is.`
      );
    }

    // what bsdtar writes beside anything that has an extended attribute on a
    // Mac, as `._name`: a file of metadata for that platform and nothing a
    // package shipped. Left in, a root-level `._pkg` stops the wrapper being
    // taken off and `._.` is a name Windows refuses
    if (/(?:^|\/)\._[^/]*\/?$/.test(raw)) {
      continue;
    }

    // an old tar marks a directory with a trailing slash and a file type
    const isDirectory = type === '5' || raw.endsWith('/');
    const path = safePath(raw, shown);

    // `./` on its own: the archive's root, which is nothing to write
    if (path === '') {
      continue;
    }

    entries.push({
      data: isDirectory ? Buffer.alloc(0) : Buffer.from(body),
      mode: octal(header.subarray(100, 108)) || 0o644,
      path,
      type: isDirectory ? 'directory' : 'file',
    });
  }

  // the data ran out without the zero block that ends an archive: a file cut
  // off at a block boundary, or in the middle of a header
  throw new CLIError(
    entries.length === 0 && at === 0
      ? 'The file is not a tar archive: it is too short to hold a header.'
      : 'The archive is cut off: it ends without the blocks that say it is finished.'
  );
}
