/**
 * `@ttylabs/sigil/internal/addon`: what a packaged binary runs to load an N-API addon it carries
 * (SIG-1246).
 *
 * `process.dlopen()` loads from a real file and nothing else, so an addon embedded in a binary has
 * to be written out before it is loaded. `sigil package` makes a module for each `.node` file the
 * bundle reaches and that module calls `loadAddon()` with the file's name, its SHA-256, its size
 * and a function that hands back the bytes -- `node:sea`'s `getRawAsset()` under Node, a file
 * embedded by `bun build --compile` under Bun. Everything else is decided here, once, for both
 * runtimes.
 *
 * The file goes in the user's cache directory, named by a hash of its bytes, and is **checked on
 * every start rather than trusted**: a file of the right size and the wrong content is written
 * again, as is a truncated one. That is what a name alone cannot say -- Bun's own extraction
 * checks the size and loads a file corrupted in place (measured). It is written to a temporary name
 * and renamed, so a second instance starting at the same moment, or a crash in the middle of a
 * write, never leaves a half-written file under the real name; and a cache directory is not a
 * temporary directory, so there is nothing to leave behind on every run and nothing for a
 * `noexec` mount of `/tmp` to refuse.
 *
 * Not for apps: the `internal/` segment says so, and `@ttylabs/cli` pins the exact version of this
 * package it was built against. It imports `node:` modules and `../paths.js` and nothing else, so
 * it is zero-dependency like the rest of the package.
 */

import { cache } from '../paths.js';
import { CLIError } from '../util/cli-error.js';
import { escapeControls } from '../util/escape-controls.js';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** What `loadAddon()` is given beside the addon itself, for a test to say where and how. */
export interface AddonOptions {
  /** Where an addon is written, instead of `<cache>/sigil/addons`. */
  readonly dir?: string;
  /** What loads the file, instead of `process.dlopen()`. */
  readonly dlopen?: (module: { exports: unknown }, file: string) => void;
}

/** How many hex digits of the hash are in the file's name: 64 bits, which is a name and not a check. */
const NAME_DIGITS = 16;

/**
 * Whether the file at a path is the addon: the size, and then the bytes.
 *
 * Never throws, since a file that cannot be read is a file that is not the addon.
 *
 * @param file - The path.
 * @param hash - The SHA-256 of what it should hold, as hex.
 * @param size - How many bytes that is.
 * @returns Whether it is.
 */
function holds(file: string, hash: string, size: number): boolean {
  try {
    return (
      statSync(file).size === size &&
      createHash('sha256').update(readFileSync(file)).digest('hex') === hash
    );
  } catch {
    return false;
  }
}

/**
 * Writes an addon where it can be loaded from, unless it is there already.
 *
 * @param name - What the file is called, without the hash or the extension.
 * @param hash - The SHA-256 of the addon, as hex.
 * @param size - How many bytes it is.
 * @param bytes - Reads the addon out of the binary. Not called when the file is already there.
 * @param options - Where to write it.
 * @returns The path of the file, which holds exactly the addon.
 * @throws A `CLIError`, when there is no directory to write to or the write fails.
 */
export function extractAddon(
  name: string,
  hash: string,
  size: number,
  bytes: () => ArrayBuffer | Uint8Array,
  options: AddonOptions = {}
): string {
  const dir = options.dir ?? cache('sigil', 'addons');

  if (dir === undefined) {
    throw new CLIError(
      `Cannot load the native addon ${escapeControls(name)}: there is no cache directory to write it to. Set XDG_CACHE_HOME to a directory that can be written to.`
    );
  }

  const file = join(dir, `${name}-${hash.slice(0, NAME_DIGITS)}.node`);

  if (holds(file, hash, size)) {
    return file;
  }

  const data = new Uint8Array(bytes());

  // the binary's own copy against what the build recorded, so a file is never written under a
  // name that does not describe it -- which is also what lets a later start trust the name to
  // find it and the hash to check it
  if (data.byteLength !== size || createHash('sha256').update(data).digest('hex') !== hash) {
    throw new CLIError(
      `Cannot load the native addon ${escapeControls(name)}: the copy inside this program is not the one it was built with. It is damaged, so install it again.`
    );
  }

  // unique per process and per call, so two instances writing at once write two files and the
  // rename decides which is the file -- both hold the same bytes
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;

  try {
    mkdirSync(dir, { mode: 0o700, recursive: true });
    // `wx`: a file already there is somebody else's, and is never written through
    writeFileSync(temp, data, { flag: 'wx', mode: 0o700 });
    renameSync(temp, file);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      // nothing to remove, which is the ordinary reason this fails
    }

    // Windows refuses to replace a file that is loaded, and a second instance that got there
    // first has loaded exactly the file wanted: the failure is not one
    if (holds(file, hash, size)) {
      return file;
    }

    throw new CLIError(
      `Cannot load the native addon ${escapeControls(name)}: it could not be written to ${escapeControls(dir)}${
        error instanceof Error ? ` (${escapeControls(error.message)})` : ''
      }. Set XDG_CACHE_HOME to a directory that can be written to.`,
      { cause: error }
    );
  }

  return file;
}

/**
 * Loads an N-API addon that the binary carries, writing it out first if it has to.
 *
 * What `require()` of the `.node` file answered when the package ran unpackaged.
 *
 * @param name - What the file is called, without the hash or the extension.
 * @param hash - The SHA-256 of the addon, as hex.
 * @param size - How many bytes it is.
 * @param bytes - Reads the addon out of the binary.
 * @param options - Where to write it, and what loads it.
 * @returns The addon's exports.
 * @throws A `CLIError` when the file cannot be written, and whatever `dlopen()` threw otherwise.
 */
export function loadAddon(
  name: string,
  hash: string,
  size: number,
  bytes: () => ArrayBuffer | Uint8Array,
  options: AddonOptions = {}
): unknown {
  const file = extractAddon(name, hash, size, bytes, options);
  const module: { exports: unknown } = { exports: {} };

  (options.dlopen ?? ((m, f) => process.dlopen(m, f)))(module, file);

  return module.exports;
}
