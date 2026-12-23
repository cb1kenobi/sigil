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
   * The record an install or a link wrote over, when the name already held one that could be
   * read: what was replaced, and in its `source` where that had come from. Absent for the first
   * install under a name. An upgrade reports `from` instead.
   */
  readonly replaced?: ExtensionRecord;
  /**
   * What the caller should be told that is not an error, once each: today, the
   * dependencies that declare an install script, which was not run. Absent when
   * there is nothing to say.
   */
  readonly warnings?: readonly string[];
}

/** What {@link installExtension} may be told. */
export interface InstallOptions {
  /**
   * Run the install scripts of the package's dependencies, which are otherwise never run.
   * Each is code from a package somebody else wrote, run as the user, so `onScripts` is
   * told which packages they are **before** any of them runs.
   */
  readonly allowScripts?: boolean;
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
   * Told which packages' install scripts are about to run, when `allowScripts` is set. The
   * second argument is present when the scan for them was cut short, and says what it did
   * not read, as a phrase that finishes "the list is incomplete:".
   */
  readonly onScripts?: (packages: readonly string[], incomplete?: string) => void;
  /**
   * Draw a spinner on stderr while the package's dependencies are installed, when stderr is
   * a terminal. Nothing is drawn otherwise, and nothing unless this is set: a library call
   * does not write to the terminal of whoever called it.
   */
  readonly progress?: boolean;
  /**
   * The npm registry to resolve a package against, an https URL, and to install its
   * dependencies from, for a package from any source. It applies to every npm
   * package and outranks the environment; without it, a scoped package reads
   * `npm_config_@scope:registry` and then `@scope:registry` in the `.npmrc` files, and
   * then every package reads `npm_config_registry`, then `registry` in the `.npmrc`
   * files, and then `https://registry.npmjs.org`.
   */
  readonly registry?: string;
}

/** What {@link upgradeExtension} may be told. */
export interface UpgradeOptions {
  /** The extensions directory. */
  readonly dir: string;
  /**
   * Say what would change and change nothing (SIG-1057). The record's source is asked for the
   * version it names now and that is compared with the installed one, and nothing is installed
   * or recorded. A source that cannot name a version without its package -- a URL or a file -- is
   * read for it: the URL's archive is downloaded into memory and the file is read where it is,
   * unpacked in a scratch directory under `dir` that is removed, and what is in it is checked as an
   * upgrade checks it: a package that has renamed itself or no longer mounts is refused, as it
   * would be (SIG-1073). That needs `dir` to be writable, and says so when it is not.
   */
  readonly dryRun?: boolean;
}

/** What an upgrade of one extension came to. */
export type UpgradedExtension =
  /** Nothing newer: the version installed is the one the source gives now. */
  | { readonly mount: string; readonly status: 'current'; readonly version: string }
  /** Not an upgrade this can do, and why: written for the person who asked. */
  | { readonly mount: string; readonly reason: string; readonly status: 'skipped' }
  /** With `dryRun`: the source names a different version now, which is `to`. Nothing was installed. */
  | {
      readonly from: string;
      readonly mount: string;
      readonly status: 'would-upgrade';
      readonly to: string;
    }
  /** A newer version is installed, and `from` is the one it replaced. */
  | {
      readonly from: string;
      readonly installed: InstalledExtension;
      readonly mount: string;
      readonly status: 'upgraded';
    };
