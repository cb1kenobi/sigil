import { E as ExtensionKind } from "./types-72169566.mjs";
/** Where an extension came from, which a `list` shows. A URL's is as it is printed, so it is not one to fetch again. */
type ExtensionSource =
/** A directory used in place. */
{
  readonly path: string;
  readonly type: "link";
} | /** A local tarball, extracted. */ {
  readonly integrity?: string;
  readonly path: string;
  readonly type: "file";
} | /**
 * An npm package. `spec` is what was typed, `integrity` is the registry's
 * `dist.integrity` the download matched, and is always present: an npm
 * install is never unverified. `registry` is the registry it was resolved from,
 * as an https address with no trailing slash, no userinfo, no query and no
 * fragment -- origin and path and nothing else -- and is absent from a record an
 * older installer wrote (SIG-1021).
 */ {
  readonly integrity: string;
  readonly registry?: string;
  readonly spec: string;
  readonly type: "npm";
} | /**
 * A git repository: `github:owner/repo`, or a git address as it is printed (no
 * credentials, and a query is `?…`). `ref` is the branch, tag or commit that was
 * typed after the `#`, when one was; the commit that was installed is the
 * record's `version`.
 */ {
  readonly ref?: string;
  readonly type: "git";
  readonly url: string;
} | /**
 * An https URL, as it is printed: its query is `?…`, since a token in a record
 * is one on disk. `integrity` is present only when the caller gave one to check against.
 */ {
  readonly integrity?: string;
  readonly type: "url";
  readonly url: string;
};
/**
 * `<dir>/<mount>/extension.json`: one installed extension, as an installer writes it and
 * {@link installedExtensions} reads it back.
 *
 * The mount name is the directory the record sits in, and is not in the record: it is
 * what the extension is mounted as, and `name` is the package's own.
 */
interface ExtensionRecord {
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
  /** The installed version: `package.json`'s, a content hash when it has none, or the full commit of a git source. */
  readonly version: string;
}
export { ExtensionSource as n, ExtensionRecord as t };