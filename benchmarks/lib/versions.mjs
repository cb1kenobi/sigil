/**
 * Which version of a competitor was measured, read off the installed package
 * rather than typed beside the benchmark.
 *
 * A number in a report that says "commander" and nothing else is not a claim
 * anybody can check, and a version typed next to the code drifts the first
 * time the lockfile moves. So a suite names the *package* and this reads what
 * is installed.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Finds the `package.json` of an installed package. It starts from the file the
 * package's entry resolves to and walks up to the first manifest with that name,
 * so it does not need the package to export `./package.json`, which most do not.
 * Resolution starts at this module, which is inside `benchmarks/` and so sees
 * `benchmarks/node_modules`.
 *
 * @param {string} name - A package name, as `import` would take it.
 * @returns {{ name: string, version: string }} The manifest's name and version.
 * @throws {Error} When the package is not installed, or has no manifest of that name.
 */
export function installedPackage(name) {
  let entry;
  try {
    entry = fileURLToPath(import.meta.resolve(name));
  } catch (err) {
    throw new Error(
      `Cannot resolve ${name} from benchmarks/: is it installed (pnpm install there), and does its ` +
        `"exports" have an entry for "." that \`import\` can take? Give the package name, not a subpath.`,
      { cause: err }
    );
  }
  for (let dir = dirname(entry); dir !== dirname(dir); dir = dirname(dir)) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest)) {
      const json = JSON.parse(readFileSync(manifest, 'utf8'));
      if (json.name === name) {
        return { name: json.name, version: json.version };
      }
    }
  }
  throw new Error(`No package.json named ${name} above ${entry}`);
}

/**
 * The version of a package installed in a directory of its own, read off its
 * `node_modules/<name>/package.json`. A suite that installs what it measures
 * into a scratch directory (the footprint suite does) has no copy under
 * `benchmarks/node_modules` for `installedPackage()` to find, and the one
 * there, if any, is a different install.
 *
 * @param {string} name - A package name.
 * @param {string} from - The directory that has the `node_modules`.
 * @returns {{ name: string, version: string }} The manifest's name and version.
 * @throws {Error} When the package is not installed there, or its manifest names another.
 */
export function installedPackageAt(name, from) {
  const manifest = join(from, 'node_modules', ...name.split('/'), 'package.json');
  let json;
  try {
    json = JSON.parse(readFileSync(manifest, 'utf8'));
  } catch (err) {
    throw new Error(`${name} is not installed in ${from}: cannot read ${manifest}`, { cause: err });
  }
  if (json.name !== name) {
    throw new Error(`${manifest} is ${json.name}, not ${name}`);
  }
  return { name: json.name, version: json.version };
}

/**
 * The name and version a result records for what was measured. A `node:`
 * builtin has no manifest, and its version is the node that ran it.
 *
 * @param {string} name - A package name, or a `node:` builtin.
 * @param {string} [from] - A directory with its own `node_modules` to read the version
 *   from, instead of this one's.
 * @returns {{ package: string, version: string }} What to record.
 */
export function versionOf(name, from) {
  if (name.startsWith('node:')) {
    return { package: name, version: process.version };
  }
  const { version } = from === undefined ? installedPackage(name) : installedPackageAt(name, from);
  return { package: name, version };
}
