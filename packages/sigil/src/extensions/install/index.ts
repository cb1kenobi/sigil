/**
 * `@ttylabs/sigil/extensions/install`: put an extension under a directory, and
 * the commands an app mounts to let its users do it.
 *
 * Its own subpath so that mounting -- `@ttylabs/sigil/extensions` -- never
 * imports a fetch, a tar reader or zlib. What is here that is heavy is loaded
 * by the first call that needs it: the three functions are asynchronous already,
 * so loading the module they live in on the way in costs nothing a caller can
 * see. `AGENTS.md` beside this file has the decisions.
 */

import type {
  InstalledExtension,
  InstallOptions,
  UpgradedExtension,
  UpgradeOptions,
} from './types.js';

export { extensionsCommand } from './command.js';
export {
  digestOf,
  formatIntegrity,
  INTEGRITY_ALGORITHMS,
  matchesIntegrity,
  parseIntegrity,
  readBody,
  redactUrl,
  timedFetch,
} from './download.js';
export type {
  Integrity,
  IntegrityAlgorithm,
  RedirectPolicy,
  TimedFetchOptions,
} from './download.js';
export { isRange, satisfies } from './range.js';
export { removeScratch } from './remove-scratch.js';
// the record's own types are `@ttylabs/sigil/extensions`', which reads it back
export type {
  InstalledExtension,
  InstallOptions,
  UpgradedExtension,
  UpgradeOptions,
} from './types.js';

/**
 * Installs an extension under `dir`, and writes its record. The package's
 * `dependencies`, when they are not inside it, are installed by a package
 * manager on `PATH`, with install scripts off.
 *
 * @param source - An npm package name with an optional `@version`, tag or range;
 *   an `https://` URL; a `.tgz` file; or a directory, which is linked where it
 *   is. A path may be written as a plain path or as a `file:` URL.
 * @param opts - Where to install, and optionally the name to mount it under, an
 *   `integrity` to verify the download against, and whether to replace a
 *   different extension that holds the name.
 * @returns What was installed, with `warnings` when a dependency declares an
 *   install script, which is not run unless `allowScripts` is set.
 * @throws A `CLIError` for anything the caller has to fix.
 */
export async function installExtension(
  source: string,
  opts: InstallOptions
): Promise<InstalledExtension> {
  return (await import('./install.js')).installExtension(source, opts);
}

/**
 * Removes an installed or linked extension.
 *
 * @param mount - The name it is mounted under.
 * @param opts - The directory.
 */
export async function uninstallExtension(mount: string, opts: { dir: string }): Promise<void> {
  return (await import('./install.js')).uninstallExtension(mount, opts);
}

/**
 * Uses a directory as an extension, where it is, with no copy.
 *
 * @param path - The package directory.
 * @param opts - The extensions directory, and optionally a name.
 * @returns What was linked.
 */
export async function linkExtension(
  path: string,
  opts: { dir: string; name?: string }
): Promise<InstalledExtension> {
  return (await import('./install.js')).linkExtension(path, opts);
}

/**
 * Installs the newest version an installed extension's source has, in the same mount.
 *
 * An npm record resolves its recorded spec again; a URL, a git repository and a file are fetched
 * again, when the record holds the whole address. A linked extension, one installed with an
 * `--integrity`, and an address whose query was never kept have nothing to upgrade and come back
 * as `skipped` with the reason. A failure throws and leaves what is installed as it was.
 *
 * @param mount - The name it is mounted under.
 * @param opts - The directory, and `dryRun` to be told what would change and change nothing: the
 *   source is asked which version it names now, nothing is installed (a registry and GitHub
 *   are not asked for the package; a URL or a file is read and checked, for its version, its name and its kind), and `would-upgrade`
 *   comes back where `upgraded` would have.
 * @returns `upgraded` with the install, `current`, or `skipped` with why.
 * @throws A `CLIError` when nothing is installed under the name, or the new version cannot be installed.
 */
export async function upgradeExtension(
  mount: string,
  opts: UpgradeOptions
): Promise<UpgradedExtension> {
  return (await import('./install.js')).upgradeExtension(mount, opts);
}
