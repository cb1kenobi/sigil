import debug from '../debug/index.js';
import { routeNameProblem } from '../parser/command/routes.js';
import type { ExtensionDeclaration } from '../types.js';
import { byCodeUnit } from '../util/by-code-unit.js';
import { errorMessage } from '../util/error-message.js';
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

const { log } = debug('sigil:extensions');

/**
 * Reads the records an installer wrote, as declarations to mount.
 *
 * One file per extension, `<dir>/<mount>/extension.json`, listed with `readdir`: two
 * installs never share a file to race on. What is read from each is the mount name -- the
 * directory it sits in -- and the `path` to the installed package, which is relative to
 * `<dir>/<mount>/` and absolute when the extension is linked in place. `desc` is the
 * record's cache of the package's description, so help can list an extension without
 * opening its manifest, and is the only other field read: the rest (`version`, `source`,
 * `integrity`) is the installer's to use.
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

    found.push([
      mount,
      {
        ...(typeof it.desc === 'string' ? { desc: it.desc } : {}),
        path: isAbsolute(it.path) ? it.path : join(dir, mount, it.path),
      },
    ]);
  }

  // fromEntries defines each key, so a directory called `__proto__` is a key like any other
  return Object.fromEntries(found);
}
