import { E as ExtensionKind } from "./types-72169566.mjs";
/**
 * What a path is, read off disk: the kind of extension, and what it runs.
 *
 * Nothing in it is imported: a manifest is a file read and a `stat`, which is what
 * lets an app mount a hundred extensions and pay for the ones argv names.
 */
interface ExtensionProgram {
  /** What the extension is for: the manifest's `description`. */
  desc?: string;
  kind: ExtensionKind;
  /** The module a sigil extension exports its schema from, absolute. */
  module?: string;
  /**
   * What the program calls itself: the package's name with its scope removed, or the
   * file's name without its extension. A **default for whoever has to pick a mount name**
   * -- an installer -- and never what the mount is called once there is a key.
   */
  name: string;
  /** The package directory or the file that was asked about, absolute. */
  path: string;
  /** What a node or executable extension runs, absolute. */
  program?: string;
  /**
   * The range of `@ttylabs/sigil` the extension says a host may share: its
   * `peerDependencies["@ttylabs/sigil"]`, as written, and nothing else (SIG-1013).
   * Absent when there is none, and not checked here: whoever shares asks `isRange()`.
   */
  peer?: string;
  /**
   * The form of a sigil extension that leaves `@ttylabs/sigil` as an import, absolute:
   * `"sigil": { "shared": "<module>" }`. A host that can supply a compatible runtime
   * mounts it in place of {@link module}, and every other host never reads it.
   *
   * Present only for a **file** that is there. One that is not is left out and not an
   * error, because the form is an optimisation with a fallback that always exists, and a
   * mismatch is meant to cost a second runtime and never a failure. `sigil check` is what
   * tells the author.
   */
  shared?: string;
}
/**
 * Which kind a file is, from its name.
 *
 * `.js`, `.mjs`, `.cjs`, `.ts`, `.mts` and `.cts` are Node programs, run as `node
 * <file>`: the same six a route is, and the same exclusion of a declaration file.
 * `.cmd` and `.bat` are refused, because Windows cannot start one without a shell and
 * a shell reads the arguments again, which is the one thing a verbatim pass-through
 * must not allow. Anything else is run as it is -- a native binary, or a script with
 * a shebang -- and a file that is not executable fails when it is run, with the
 * system's own message.
 *
 * @param file - The path.
 * @returns The kind, or `undefined` for one that cannot be spawned.
 */
declare function programKind(file: string): "executable" | "node" | undefined;
/**
 * Reads what a path is: a sigil app, a Node program or an executable.
 *
 * The decision is made from what is on disk, in order. A directory whose `package.json`
 * has `"sigil": { "extension": "<module>" }` is a sigil app. Otherwise the manifest's
 * `bin` is the program -- a string, the entry named for the package, or the only one --
 * and a bare file is the program itself. Whether that is a Node program or an
 * executable is its extension. This is the rule an installer records a kind by, so that
 * what it recorded and what the host mounts cannot be two answers.
 *
 * @param path - A package directory or a file.
 * @param baseDir - What a relative path is relative to: the working directory when
 *   there is none.
 * @returns What it is.
 * @throws {ExtensionError} If there is nothing here that can be mounted.
 */
declare function inspectExtension(path: string, baseDir?: string): ExtensionProgram;
/**
 * Whether a declared value is a package name, and which.
 *
 * It is the rule `locate()` follows, asked of the same `parseSource()`: a value that is a
 * path, a URL, a git source or a name with a version is not one, and neither is one the
 * classifier refuses. It answers instead of throwing, for a caller that has to tell "a
 * package to look for" from "something it does not resolve" -- `sigil build`, which finds a
 * package when it is built and leaves every other spelling to the app when it runs. Where the
 * package is, and what it is, is `inspectExtension()`'s answer for the same value and the
 * same `baseDir`.
 *
 * @param declared - An entry of `extensions` as written.
 * @returns The package's name, or `undefined` when the value is not one.
 */
declare function extensionPackageName(declared: string): string | undefined;
/**
 * A package's directory as `require()` finds it, in the order it looks: Yarn Plug'n'Play when it
 * is running, then `node_modules/<name>` in `from` and each directory above it (skipping one
 * that is itself a `node_modules`), then each directory of `NODE_PATH`. Its real path, so the
 * package's own dependencies are looked for where a package manager that links put them.
 *
 * `why` is what Yarn said when it refused the name, for the message that says nothing was found.
 * `what` is what the package is being looked for as, for the message that says one cannot be
 * read: `sigil add` finds a registry package by this walk too (SIG-1528).
 */
declare function findPackage(name: string, from: string, what?: string): {
  found?: string;
  why?: string;
};
export { programKind as a, inspectExtension as i, extensionPackageName as n, findPackage as r, ExtensionProgram as t };