import debug from '../debug/index.js';
import { routeNameProblem } from '../parser/command/routes.js';
import type { ExtensionDeclaration } from '../types.js';
import { byCodeUnit } from '../util/by-code-unit.js';
import { errorMessage } from '../util/error-message.js';
import { escapeControls } from '../util/escape-controls.js';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, win32 } from 'node:path';

const { log } = debug('sigil:extensions');

/**
 * Whether a record's `path` is relative to a drive (`C:pkg`) or to a root (`\pkg`), which
 * is neither where `join()` would put it nor where a reader expects: `resolve()` answers a
 * drive-relative path from the working directory **of that drive** and a root-relative one
 * from the current drive's root, so the record would name a different directory depending
 * on where the app was started. An installer writes a name below the mount's directory or a
 * fully absolute path and never one of these; a hand-edited record that holds one is a
 * mistake, and is skipped like any other record this version does not read.
 *
 * Only Windows has either: `C:pkg` and `\pkg` are ordinary file names anywhere else.
 *
 * @param path - A record's `path`.
 * @param windows - Whether to read it as a Windows path, which is the process's platform
 *   unless a test is asking about the other.
 * @returns Whether it is drive-relative or root-relative.
 */
export function isRootRelative(
  path: string,
  windows: boolean = process.platform === 'win32'
): boolean {
  // two separators start a UNC name, which is as fully qualified as `isFullyQualified()` in
  // `@ttylabs/cli`'s build says it is: the two answer one question from either side
  return windows && !/^[\\/]{2}/.test(path) && /^(?:[A-Za-z]:|[\\/])$/.test(win32.parse(path).root);
}

/**
 * Reads the records an installer wrote, as declarations to mount.
 *
 * One file per extension, `<dir>/<mount>/extension.json`, listed with `readdir`: two
 * installs never share a file to race on. What is read from each is the mount name -- the
 * directory it sits in -- and the `path` to the installed package, which is relative to
 * `<dir>/<mount>/` and absolute when the extension is linked in place. `desc` is the
 * record's cache of the package's description, so help can list an extension without
 * opening its manifest, and is the only other field read: the rest (`version`, `source`,
 * `integrity`) is the installer's to use. A `path` relative to a drive or to a root, on
 * Windows (`C:pkg`, `\pkg`), is not read: see {@link isRootRelative}.
 *
 * Nothing here fails. A directory that does not exist is no extensions, and an entry
 * that is not a directory, has no record, or has one that does not parse is skipped and
 * logged under `DEBUG=sigil:extensions` -- an installed extension that is broken must not
 * be what stops the app that mounts it.
 *
 * @param dir - The directory an installer writes to.
 * @returns A declaration for each record, keyed by mount name, in the order of the names (sorted by code unit, but for a name that is an integer,
 *   which an object lists first);
 *   `{}` when the directory is not there. It is `extensions` as it stands, so an app
 *   spreads it: `extensions: { ...installedExtensions(dir), greeter: './greeter' }` -- and
 *   an entry written after the spread wins a name it shares.
 */
export function installedExtensions(dir: string): Record<string, ExtensionDeclaration> {
  let mounts: string[];
  try {
    mounts = readdirSync(dir);
  } catch (err) {
    log(`No extensions directory at ${dir}: ${errorMessage(err)}`);
    return {};
  }

  const found: [string, ExtensionDeclaration][] = [];

  for (const mount of mounts.sort(byCodeUnit)) {
    // a dot is how an installer's own scratch space is named
    if (mount.startsWith('.')) {
      continue;
    }

    // a directory is a name the app is handed, and one a route could not have is skipped
    // rather than thrown over: it is whatever happens to be installed
    const problem = routeNameProblem(mount);
    if (problem !== undefined) {
      log(`Skipping ${join(dir, mount)}: the name ${problem}`);
      continue;
    }

    const file = join(dir, mount, 'extension.json');

    let record: unknown;
    try {
      record = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      log(`Skipping ${file}: ${errorMessage(err)}`);
      continue;
    }

    const it = record as { desc?: unknown; format?: unknown; path?: unknown } | null;

    if (
      !it ||
      typeof it !== 'object' ||
      it.format !== 1 ||
      typeof it.path !== 'string' ||
      it.path === ''
    ) {
      log(`Skipping ${file}: not a record this version reads`);
      continue;
    }

    if (isRootRelative(it.path)) {
      log(
        `Skipping ${file}: the path ${escapeControls(JSON.stringify(it.path))} is relative to a drive or to a root, which resolves differently depending on where the app is started`
      );
      continue;
    }

    found.push([
      mount,
      {
        ...(typeof it.desc === 'string' ? { desc: it.desc } : {}),
        path: resolve(dir, mount, it.path),
      },
    ]);
  }

  // fromEntries defines each key, so a directory called `__proto__` is a key like any other
  return Object.fromEntries(found);
}
