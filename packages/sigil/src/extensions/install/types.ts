/**
 * What the installer writes and returns.
 *
 * The record's shape is SIG-992's, which reads it back with
 * `installedExtensions()`; it is written here exactly as that ticket specifies,
 * and a reader the tests carry is what keeps the two honest until they are one
 * branch.
 */

/**
 * What an extension is, decided from what is on disk.
 *
 * - `sigil`: its `package.json` carries `"sigil": { "extension": "<module>" }`
 *   and the host mounts it in-process.
 * - `node`: a Node program, spawned as `node <file>`.
 * - `executable`: spawned directly.
 */
export type ExtensionKind = 'executable' | 'node' | 'sigil';

/** Where an extension came from, which `list` shows and an upgrade starts from. */
export type ExtensionSource =
  /** A directory used in place. */
  | { readonly path: string; readonly type: 'link' }
  /** A local tarball, extracted. */
  | { readonly integrity?: string; readonly path: string; readonly type: 'file' }
  /**
   * An npm package. `spec` is what was typed, `integrity` is the registry's
   * `dist.integrity` the download matched, and is always present: an npm
   * install is never unverified.
   */
  | { readonly integrity: string; readonly spec: string; readonly type: 'npm' }
  /** An https URL. `integrity` is present only when the caller gave one to check against. */
  | { readonly integrity?: string; readonly type: 'url'; readonly url: string };

/** `<dir>/<mount>/extension.json`: one installed extension. */
export interface ExtensionRecord {
  /** What the extension says about itself: `package.json`'s `description`. */
  readonly desc?: string;
  /** The record's own format. */
  readonly format: 1;
  /** What kind of extension it is. */
  readonly kind: ExtensionKind;
  /** Whether it is used where it is rather than copied. */
  readonly linked: boolean;
  /** The package's name, scope included. */
  readonly name: string;
  /** Relative to `<dir>/<mount>/`, or absolute when `linked`. */
  readonly path: string;
  /** Where it came from. */
  readonly source: ExtensionSource;
  /** The installed version: `package.json`'s, or a content hash when it has none. */
  readonly version: string;
}

/** What an install, a link or a read of the store answers. */
export interface InstalledExtension {
  /** The package directory, absolute: the version directory, or the linked path. */
  readonly dir: string;
  /** The name it is mounted under. */
  readonly mount: string;
  /** What is on record. */
  readonly record: ExtensionRecord;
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
  /** The mount name, when it is not the package's name with its scope removed. */
  readonly name?: string;
}
