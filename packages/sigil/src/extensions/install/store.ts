/**
 * The store: one record per extension, and what sits beside it.
 *
 * ```
 * <dir>/
 *   a/extension.json    the record: mount name, package, version, kind, source
 *   a/1.4.0/            one complete install
 *   b/extension.json
 *   b/2.0.0/
 * ```
 *
 * There is **no shared index**, which is what makes two installs of different
 * extensions never race on one file: each owns `<dir>/<mount>/` and nothing else
 * is written by either. Two of the **same** one take `lock.ts`'s lock first. An
 * upgrade extracts beside the old version, rewrites the record atomically, and
 * then removes the old version -- so at every instant the record names a
 * directory that is complete, and a process that dies between any two of those
 * steps leaves an extension that works and, at worst, a directory nothing
 * names, which the next install sweeps.
 */

import { renameWithRetrySync, writeAtomic } from '../../config/atomic.js';
import type { ExtensionKind } from '../../types.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { isRootRelative } from '../installed.js';
import type { ExtensionRecord } from '../record.js';
import { RESERVED } from './names.js';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

/** The record's file name. */
export const RECORD_FILE = 'extension.json';

/** The prefix of a directory an install is being built in. */
const PARTIAL = '.partial-';

/** How old a `.partial-*` directory must be before it is taken for an interrupted install's. */
const STALE_PARTIAL = 60 * 60 * 1000;

/**
 * What a mount name may be, which is a good deal narrower than what a route may.
 *
 * It is a directory name on every platform as well as a command name, so the
 * rule is the intersection: letters, numbers and `. _ ~ -`, starting with a
 * letter or a number, and none of the names Windows will not make. A package's
 * name has no more than this in it already, and `--name` is how somebody gets a
 * different one.
 */
const MOUNT = /^[\p{L}\p{N}][\p{L}\p{N}._~-]*$/u;

/**
 * Refuses a name that cannot be a mount.
 *
 * @param name - The name.
 * @returns The name.
 * @throws A `CLIError` saying what is wrong with it and how to give another.
 */
export function assertMount(name: string): string {
  if (!MOUNT.test(name) || /[. ]$/.test(name) || RESERVED.test(name)) {
    throw new CLIError(
      `"${escapeControls(name)}" cannot be the name of an extension: it has to be a plain word -- letters, numbers and ". _ ~ -", starting with a letter or a number -- because it is a directory and a command. Give one with --name.`
    );
  }

  return name;
}

/** The directory an extension's files and record live in. */
export function mountDir(dir: string, mount: string): string {
  return join(dir, assertMount(mount));
}

/** Whether a version names a directory safely, which `package.json`'s `version` is not promised to. */
export function isDirectoryVersion(version: string): boolean {
  return (
    /^[0-9A-Za-z][0-9A-Za-z._+-]*$/.test(version) &&
    !version.endsWith('.') &&
    !RESERVED.test(version) &&
    version !== RECORD_FILE
  );
}

const KINDS: readonly ExtensionKind[] = ['executable', 'node', 'sigil'];

/**
 * Checks that a parsed value is a record this version reads.
 *
 * @param value - Whatever the file held.
 * @returns The record, or the reason it is not one.
 */
export function readRecordValue(value: unknown): ExtensionRecord | string {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return 'it is not a JSON object';
  }

  const record = value as Record<string, unknown>;

  if (record.format !== 1) {
    return `its format is ${escapeControls(JSON.stringify(record.format))}, and only 1 is read`;
  }

  for (const key of ['name', 'version', 'path'] as const) {
    if (typeof record[key] !== 'string' || !record[key]) {
      return `"${key}" is missing`;
    }
  }

  // `recordDir()` and the mount's reader (`installedExtensions()`) would put `C:pkg` and `\pkg`
  // in two places, which is what makes them a record nobody wrote
  if (isRootRelative(record.path as string)) {
    return '"path" is relative to a drive or to a root, which a record never is';
  }

  if (!KINDS.includes(record.kind as ExtensionKind)) {
    return `"kind" is ${escapeControls(JSON.stringify(record.kind))}, which is none of ${KINDS.join(', ')}`;
  }

  if (typeof record.linked !== 'boolean') {
    return '"linked" is not true or false';
  }

  const source = record.source as { registry?: unknown; type?: unknown } | null;

  if (
    source === null ||
    typeof source !== 'object' ||
    !['file', 'git', 'link', 'npm', 'url'].includes(source.type as string)
  ) {
    return '"source" is missing or of a kind this does not know';
  }

  // what a later resolution is asked of is read from here, so a value that is not
  // text is a record this does not read; whether it is a registry is
  // `recordedRegistry()`'s to say, when it is used, and `list` prints it redacted
  if (source.registry !== undefined && typeof source.registry !== 'string') {
    return '"source.registry" is not a string';
  }

  if (record.desc !== undefined && typeof record.desc !== 'string') {
    return '"desc" is not a string';
  }

  return record as unknown as ExtensionRecord;
}

/**
 * Reads one mount's record.
 *
 * @param dir - The extensions directory.
 * @param mount - The mount name.
 * @returns The record; `undefined` when there is none; or the reason there is a file and it is no record.
 */
export function readRecord(dir: string, mount: string): ExtensionRecord | string | undefined {
  let text: string;

  try {
    text = readFileSync(join(mountDir(dir, mount), RECORD_FILE), 'utf-8');
  } catch (error) {
    // absent is none, and so is a directory that is not one: the same answer
    // as nobody having installed anything under this name. Anything else --
    // a permission, a disk -- is a record that is there and cannot be read
    const code = (error as { code?: unknown }).code;

    return code === 'ENOENT' || code === 'ENOTDIR'
      ? undefined
      : `it cannot be read (${escapeControls((error as Error).message)})`;
  }

  try {
    return readRecordValue(JSON.parse(text));
  } catch {
    return 'it is not valid JSON';
  }
}

/** One entry of the directory: a record, or why there is not one. */
export interface Listed {
  /** The mount name, which is the directory's. */
  readonly mount: string;
  /** Why a record that is there cannot be used, when it cannot. */
  readonly problem?: string;
  /** The record, when it can. */
  readonly record?: ExtensionRecord;
}

/**
 * Every mount in the directory, sorted by name.
 *
 * A directory with no record is not an entry -- an install in progress has one,
 * and so does what an interrupted one left -- and a record that is there but
 * cannot be used is, with the reason, so that `list` can say what it skipped
 * and why rather than pretending it was never there.
 *
 * @param dir - The extensions directory.
 * @returns What is installed; `[]` when the directory does not exist.
 */
export function listMounts(dir: string): Listed[] {
  let names: string[];

  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }

  const listed: Listed[] = [];

  for (const mount of names.sort()) {
    if (mount.startsWith('.') || !MOUNT.test(mount)) {
      continue;
    }

    const record = readRecord(dir, mount);

    if (record === undefined) {
      continue;
    }

    if (typeof record === 'string') {
      listed.push({ mount, problem: `its ${RECORD_FILE} is unusable: ${record}` });
      continue;
    }

    const at = recordDir(dir, mount, record);

    listed.push(
      existsSync(at)
        ? { mount, record }
        : {
            mount,
            problem: `${record.linked ? 'the linked directory' : 'its files'} ${escapeControls(at)} is missing`,
            record,
          }
    );
  }

  return listed;
}

/** Where a record's package is, absolute. */
export function recordDir(dir: string, mount: string, record: ExtensionRecord): string {
  return isAbsolute(record.path) ? record.path : join(mountDir(dir, mount), record.path);
}

/**
 * A directory name for a version under a mount that is not taken.
 *
 * The version itself when free, and `<version>.1`, `<version>.2` when it is --
 * which is a reinstall of the version that is current, extracted beside it so
 * that the record only moves once the new copy is whole.
 *
 * @param mountPath - The mount's directory.
 * @param version - The version.
 * @returns A name that does not exist under it.
 */
export function freeName(mountPath: string, version: string): string {
  let name = version;

  for (let n = 1; existsSync(join(mountPath, name)); n++) {
    name = `${version}.${n}`;
  }

  return name;
}

/**
 * Writes a record, atomically.
 *
 * @param dir - The extensions directory.
 * @param mount - The mount name.
 * @param record - The record.
 */
export async function writeRecord(
  dir: string,
  mount: string,
  record: ExtensionRecord
): Promise<void> {
  await writeAtomic(
    join(mountDir(dir, mount), RECORD_FILE),
    `${JSON.stringify(record, null, 2)}\n`
  );
}

/**
 * Removes what a mount holds that its record does not name.
 *
 * What is left behind by an upgrade -- the old version, which Windows will not
 * delete while an executable in it is running -- is removed by the next install
 * under the name. Best effort and silent, **per entry**: one that cannot be
 * removed must not stop the rest being tidied, and must not fail an install
 * that succeeded.
 *
 * It removes everything in the mount's directory but the record and the
 * directory the record names, which is safe because that directory is the
 * installer's and nothing else lives in it.
 *
 * @param dir - The extensions directory.
 * @param mount - The mount name.
 * @param record - The current record.
 */
export function sweepMount(dir: string, mount: string, record: ExtensionRecord): void {
  const at = mountDir(dir, mount);
  const keep = new Set([RECORD_FILE, record.linked ? undefined : record.path]);

  for (const entry of safeList(at)) {
    // the temporary `writeAtomic()` renames over the record is its own, and
    // one a crash left behind is swept with the rest
    if (keep.has(entry)) {
      continue;
    }

    try {
      rmSync(join(at, entry), { force: true, maxRetries: 3, recursive: true, retryDelay: 50 });
    } catch {
      // swept again next time
    }
  }
}

/**
 * Removes the scratch directories interrupted installs left in the store.
 *
 * Ctrl-C ends node without running a `finally`, so an install killed while
 * extracting leaves its `.partial-*` directory for good. Only ones an hour old
 * are removed: a live install touches its directory far more often than that,
 * and a younger one may be another process's.
 *
 * @param dir - The extensions directory.
 */
export function sweepPartials(dir: string): void {
  for (const entry of safeList(dir)) {
    try {
      const at = join(dir, entry);

      if (entry.startsWith(PARTIAL) && Date.now() - statSync(at).mtimeMs > STALE_PARTIAL) {
        rmSync(at, { force: true, recursive: true });
      }
    } catch {
      // tidying is not the job
    }
  }
}

/** A directory listing that is empty rather than thrown when there is none. */
function safeList(at: string): string[] {
  try {
    return readdirSync(at);
  } catch {
    return [];
  }
}

/**
 * Makes the scratch directory a package is unpacked in, under the extensions directory (SIG-1073).
 *
 * The one place that makes one, for an install, an upgrade, a dry run and a git fetch alike, so
 * that a store that cannot be written is one answer and not four. Without it that is Node's own
 * `EACCES: permission denied, mkdtemp '<dir>/.partial-...'`, which says nothing of what to do and
 * names a directory the person never asked for.
 *
 * @param dir - The extensions directory, made when it is not there.
 * @returns The new directory, which the caller removes.
 * @throws A `CLIError` naming `dir` when it cannot be made or cannot be written to.
 */
export function makeScratch(dir: string): string {
  try {
    mkdirSync(dir, { recursive: true });

    return mkdtempSync(join(dir, PARTIAL));
  } catch (error) {
    const { code } = error as { code?: unknown };
    const said = typeof code === 'string' ? code : (error as Error).message;

    throw new CLIError(
      `Cannot write to the extensions directory ${escapeControls(dir)} (${escapeControls(said)}), which an install or an upgrade -- a dry run too -- unpacks a package in before it changes anything. ${scratchAdvice(code)}`,
      { cause: error }
    );
  }
}

/**
 * Removes a scratch directory from {@link makeScratch}, and never lets that replace an error the
 * caller is already throwing (SIG-1124).
 *
 * It is called from a `finally`, and a `finally` that throws replaces what the `try` was
 * throwing. Windows answers `EBUSY` for a directory a process has only just let go of -- the
 * scanner, or a handle outliving the child -- after the retries have run out, so an install
 * refused for being too large was told `EBUSY ... rmdir '<scratch>'` instead of why. So when
 * `failing`, a directory that cannot be removed is left where it is: it is a `.partial-*`
 * directory, and {@link sweepPartials} removes it once it is an hour old, at the next install
 * that unpacks something. When nothing is failing a removal that failed is still a failure --
 * the caller was about to report success and leave a directory behind -- and is reported with
 * the code and without the path, which is nothing a person asked for.
 *
 * @param scratch - The directory from {@link makeScratch}.
 * @param as - What the caller calls what was unpacked in it, for the message.
 * @param failing - Whether the caller is already throwing.
 * @throws A `CLIError` when it cannot be removed and `failing` is not set.
 */
export function removeScratch(scratch: string, as: string, failing: boolean): void {
  try {
    rmSync(scratch, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
  } catch (error) {
    if (failing) {
      return;
    }

    const { code } = error as { code?: unknown };
    const said = typeof code === 'string' ? code : (error as Error).message;

    throw new CLIError(
      `Could not remove the directory ${as} was unpacked in (${escapeControls(withoutScratch(said, scratch, as))}). It is left in the extensions directory, and a later install removes it once it is an hour old.`
    );
  }
}

/**
 * What to do about a store that cannot be written, which depends on why (SIG-1080).
 *
 * `EACCES` and `EPERM` are about who is asking, `EROFS` about where the directory is, and
 * `EEXIST` and `ENOTDIR` about a file sitting where the directory, or one of its parents, should
 * be -- for which making the directory writable is advice that cannot work. Anything else, a full
 * disk included, has no one thing to say that is true, so it says what is true of all of them.
 * Pure, so that every code is asked about on every platform, which no real directory can do.
 *
 * @param code - The `code` of what `mkdir` or `mkdtemp` threw, when it had a string one.
 * @returns A sentence, ending in a full stop.
 */
export function scratchAdvice(code: unknown): string {
  switch (code) {
    case 'EACCES':
    case 'EPERM':
      return 'Make it writable, or run this as a user who can write there.';

    case 'EEXIST':
    case 'ENOTDIR':
      return 'A file is where that directory, or one of its parents, should be: move it or remove it.';

    case 'EROFS':
      return 'It is on a read-only file system: remount it read-write, or run this where it can be written.';

    default:
      return 'Check that it can be created and written to, and that there is room on its disk.';
  }
}

/**
 * An error about a package or a repository, with the scratch directory it was made in taken out of
 * its message and `as` put in its place: the directory is an implementation detail, and a refusal
 * about what was in it is not the place to name it.
 *
 * @param error - What was thrown. Only an `Error` is changed, its message in place.
 * @param scratch - The directory from {@link makeScratch}, or one inside it.
 * @param as - What to call it.
 * @returns The same error.
 */
export function hideScratch(error: unknown, scratch: string, as: string): unknown {
  // a Node system error is a report too (SIG-1073): the one a rename or a read raises quotes the path
  if (error instanceof Error) {
    error.message = withoutScratch(error.message, scratch, as);
  }

  return error;
}

/** `text` with every spelling of `scratch` in it put as `as`: the one rule {@link hideScratch} and `extractTo()` share. */
export function withoutScratch(text: string, scratch: string, as: string): string {
  // the real path is what a package manager prints (a store reached through a link, /var on
  // a Mac), and it is asked first because the made one can be the end of it. Git for Windows
  // prints a path with forward slashes, so that spelling is asked as well
  const real = realpathOrSelf(scratch);
  // and the native one, which expands a Windows short name (`RUNNER~1`) that node's own does not
  const native = realpathOrSelf(scratch, true);
  const spellings = [real, native, scratch].flatMap((name) => [
    name,
    escapeControls(name),
    name.replaceAll('\\', '/'),
  ]);
  let hidden = text;

  for (const name of new Set(spellings)) {
    hidden = hidden.split(name).join(as);
  }

  return hidden;
}

/** A path with its links resolved, or as it was when it cannot be. */
function realpathOrSelf(path: string, native = false): string {
  try {
    return native ? realpathSync.native(path) : realpathSync(path);
  } catch {
    return path;
  }
}

/**
 * Moves a finished directory into place, retrying what Windows refuses as busy.
 *
 * @param from - The directory.
 * @param to - Where it goes, whose parent is made.
 */
export function moveInto(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  renameWithRetrySync(from, to);
}
