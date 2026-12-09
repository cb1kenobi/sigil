import type { ExtensionKind } from '../types.js';

/** Where an extension came from, which a `list` shows. A URL's is as it is printed, so it is not one to fetch again. */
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
  /**
   * An https URL, as it is printed: its query is `?…`, since a token in a record
   * is one on disk. `integrity` is present only when the caller gave one to check against.
   */
  | { readonly integrity?: string; readonly type: 'url'; readonly url: string };

/**
 * `<dir>/<mount>/extension.json`: one installed extension, as an installer writes it and
 * {@link installedExtensions} reads it back.
 *
 * The mount name is the directory the record sits in, and is not in the record: it is
 * what the extension is mounted as, and `name` is the package's own.
 */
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
