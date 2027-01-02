/**
 * Mounting another program as one of an app's commands.
 *
 * `@ttylabs/sigil/extensions` is the mount path: it reads a manifest and builds a
 * command, and fetches nothing and unpacks nothing. Installing is
 * `@ttylabs/sigil/extensions/install`, which an app that only mounts never loads. See
 * `src/extensions/AGENTS.md`.
 *
 * @module
 */
import { E as ExtensionKind, T as ExtensionDeclaration, ct as SkippedExtension, q as ParseState } from "./types-72169566.mjs";
import { t as CLIError } from "./cli-error-30545554.mjs";
import { a as programKind, i as inspectExtension, n as extensionPackageName, t as ExtensionProgram } from "./manifest-858fb565.mjs";
import { n as ExtensionSource, t as ExtensionRecord } from "./record-a4afe946.mjs";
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
export declare function installedExtensions(dir: string): Record<string, ExtensionDeclaration>;
/**
 * Why an extension cannot be mounted, as something a person can read.
 *
 * A `CLIError` because it is addressed to whoever installed or listed the extension,
 * and is printed alone when argv names one that fails; it is **caught** where the tree
 * is built, which is the whole of "a broken extension never breaks the host".
 */
export declare class ExtensionError extends CLIError {
  constructor(message: string, options?: {
    cause?: unknown;
  });
}
/**
 * The extensions an app declared that are **not** in its tree, and why.
 *
 * Mounting never fails the app: one that cannot be read, or that takes the name of a
 * command the app declared, is left out where the tree is built and logged under
 * `DEBUG=sigil:extensions`. This is the other half of that -- what a command such as
 * `extensions list` asks, so that the person who installed one is told why it is not
 * there rather than left to wonder. It reads the commands of the run's chain, outermost
 * first, so an extension a subcommand declared is reported where that subcommand ran.
 *
 * @param state - The parse state a `run()` was handed.
 * @returns Each skipped extension, with the path as it was declared.
 */
export declare function skippedExtensions(state: Pick<ParseState, "contexts">): SkippedExtension[];
export { type ExtensionDeclaration, type ExtensionKind, type ExtensionProgram, type ExtensionRecord, type ExtensionSource, type SkippedExtension, extensionPackageName, inspectExtension, programKind };