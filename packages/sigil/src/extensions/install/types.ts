/**
 * What the installer returns and is told.
 *
 * The record it writes is `ExtensionRecord`, which `@ttylabs/sigil/extensions`
 * declares and `installedExtensions()` reads back: one definition, so the
 * installer and the mount cannot come to disagree about its shape.
 */

import type { ExtensionRecord } from '../record.js';

/** What an install, a link or a read of the store answers. */
export interface InstalledExtension {
  /** The package directory, absolute: the version directory, or the linked path. */
  readonly dir: string;
  /** The name it is mounted under. */
  readonly mount: string;
  /** What is on record. */
  readonly record: ExtensionRecord;
  /**
   * What the caller should be told that is not an error, once each: today, the
   * dependencies that declare an install script, which was not run. Absent when
   * there is nothing to say.
   */
  readonly warnings?: readonly string[];
}

/** What {@link installExtension} may be told. */
export interface InstallOptions {
  /** The extensions directory. */
  readonly dir: string;
  /** Replace what is installed under the name, if it is a different package. */
  readonly force?: boolean;
  /**
   * An SRI string -- `sha512-...` -- the bytes must match. Without one, an https URL is
   * installed with nothing verified; an npm install is verified against the registry's.
   */
  readonly integrity?: string;
  /**
   * Where the project's `.npmrc` is looked for from: the nearest directory at or above
   * it with a `package.json`. Defaults to the working directory. Only an npm install
   * reads a `.npmrc`.
   */
  readonly cwd?: string;
  /** The mount name, when it is not the package's name with its scope removed. */
  readonly name?: string;
  /**
   * The npm registry to resolve a package against, an https URL, and to install its
   * dependencies from, for a package from any source. It applies to every npm
   * package and outranks the environment; without it, `npm_config_@scope:registry`
   * and then `npm_config_registry` are read, then the same two settings in the `.npmrc`
   * files, and then `https://registry.npmjs.org`.
   */
  readonly registry?: string;
}
