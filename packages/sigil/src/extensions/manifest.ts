import { moduleName, routeNameProblem, unscoped } from '../parser/command/routes.js';
import { isInside } from '../paths.js';
import {
  Internal,
  type ExtensionDeclaration,
  type ExtensionKind,
  type InternalCommand,
} from '../types.js';
import { CLIError } from '../util/cli-error.js';
import { diagnostic } from '../util/diagnostic.js';
import { errorMessage } from '../util/error-message.js';
import { escapeControls } from '../util/escape-controls.js';
import { isAddress, redactUrl } from './install/download.js';
import { parseSource } from './install/source.js';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, delimiter, dirname, extname, join, resolve, sep } from 'node:path';

/**
 * What a path is, read off disk: the kind of extension, and what it runs.
 *
 * Nothing in it is imported: a manifest is a file read and a `stat`, which is what
 * lets an app mount a hundred extensions and pay for the ones argv names.
 */
export interface ExtensionProgram {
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

/** What a declaration came to: {@link ExtensionProgram}, under the name it is mounted as. */
export interface ExtensionInfo extends ExtensionProgram {
  /** `alias`, as declared. */
  alias?: string[];
  /** What the extension is for, from the declaration or the manifest. */
  desc?: string;
  /** `hidden`, as declared. */
  hidden?: boolean;
  /** What the mount is called: the key it was declared under. */
  name: string;
}

/** The declaration with its string form written out. */
export type ExtensionEntry = Exclude<ExtensionDeclaration, string>;

/**
 * Why an extension cannot be mounted, as something a person can read.
 *
 * A `CLIError` because it is addressed to whoever installed or listed the extension,
 * and is printed alone when argv names one that fails; it is **caught** where the tree
 * is built, which is the whole of "a broken extension never breaks the host".
 */
export class ExtensionError extends CLIError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, { cause: options?.cause, code: 'extension-unusable' });
    this.name = 'ExtensionError';
  }
}

/**
 * The error for a token that names an extension the tree was built without.
 *
 * An extension that could not be mounted is left out and recorded, so the parser has
 * never heard of its name and a person who types it would get `Unexpected argument` --
 * a usage error about a word they can read in their own configuration, with no reason.
 * This is asked where that error would be thrown, and by `help <name>`, of the contexts
 * the token could have named a command in: the innermost, where commands resolve, and
 * the one above it when the innermost is a default command argv never named, since the
 * name would have matched there. A name or an alias the declaration gave is the extension.
 *
 * An `ExtensionError` and not a `UsageError`: argv is not what is wrong. The name is
 * one the app declared and the person typed it correctly; what failed is the program
 * behind it, which is the installation's to repair and not the person's arguments to
 * retype, and a `UsageError` exits `2` and says as much to a script that reads the
 * code. It exits `1`, like every other failure of an extension that argv named.
 *
 * @param subject - The token, as argv had it.
 * @param contexts - The contexts whose skipped extensions the token could have named, in
 *   the order to ask them.
 * @returns The error, or `undefined` when the token is not the name of a skipped one.
 */
export function unusableExtension(
  subject: unknown,
  contexts: readonly InternalCommand[]
): ExtensionError | undefined {
  if (typeof subject !== 'string') {
    return undefined;
  }
  for (const ctx of contexts) {
    const skipped = ctx[Internal].skippedExtensions?.find(
      (it) => it.name === subject || it.alias?.includes(subject)
    );
    if (skipped !== undefined) {
      return new ExtensionError(
        `The "${escapeControls(skipped.name)}" extension cannot be used: ${escapeControls(skipped.reason)}`
      );
    }
  }
  return undefined;
}

/**
 * Checks the shape of a declaration, which is the app's own mistake and so is thrown
 * rather than skipped.
 *
 * @param decl - One entry of `extensions`.
 * @param where - What declared it, for the message: `the "deploy" command`.
 * @returns The declaration as an object.
 */
export function normalizeDeclaration(decl: unknown, where = 'extensions'): ExtensionEntry {
  const entry = typeof decl === 'string' ? { path: decl } : decl;

  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      `Expected each value of ${where} to be a path, a package name or an object with one`
    );
  }

  const it = entry as Record<string, unknown>;

  if (typeof it.path !== 'string' || !it.path) {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      `Expected an extension's path to be a non-empty string in ${where}`
    );
  }

  if ('name' in it) {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      `An extension has no "name" in ${where}: the key it is declared under is the name it is mounted as`
    );
  }

  if (it.desc !== undefined && typeof it.desc !== 'string') {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      `Expected an extension's desc to be a string in ${where}`
    );
  }

  if (it.hidden !== undefined && typeof it.hidden !== 'boolean') {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      `Expected an extension's hidden to be a boolean in ${where}`
    );
  }

  if (
    it.alias !== undefined &&
    (!Array.isArray(it.alias) || it.alias.some((alias) => typeof alias !== 'string'))
  ) {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      `Expected an extension's alias to be a list of strings in ${where}`
    );
  }

  for (const alias of (it.alias ?? []) as string[]) {
    const problem = routeNameProblem(alias);
    if (problem !== undefined) {
      throw diagnostic(
        TypeError,
        'SIGIL_COMMAND_NAME_INVALID',
        `The extension alias "${escapeControls(alias)}" in ${where} ${problem}. An alias is taken literally, like the name it is for`
      );
    }
  }

  return it as ExtensionEntry;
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
export function programKind(file: string): 'executable' | 'node' | undefined {
  if (moduleName(file) !== undefined) {
    return 'node';
  }

  // case-insensitively, since a Windows file system is
  return /^\.(?:cmd|bat)$/iu.test(extname(file)) ? undefined : 'executable';
}

/**
 * What a bare file is called when nothing else says: its name without the extension.
 *
 * A module's own extension goes, as a route's does, and so does `.exe` -- which is what
 * a native binary is called on Windows and what nobody types.
 */
function fileName(file: string): string {
  const name = basename(file);
  return moduleName(name) ?? name.replace(/\.exe$/iu, '');
}

/** A `package.json`, read as far as an extension needs. */
interface Manifest {
  bin?: unknown;
  description?: unknown;
  name?: unknown;
  peerDependencies?: unknown;
  sigil?: unknown;
}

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
export function inspectExtension(path: string, baseDir?: string): ExtensionProgram {
  return inspect(locate(path, baseDir), shownValue(path));
}

/**
 * Reads a declaration into what it is mounted as.
 *
 * @param name - The mount name: the key the declaration was under, already checked.
 * @param declaration - The value of `extensions` for it, already checked.
 * @param baseDir - What a relative path is relative to: the working directory when
 *   there is none, as for `commands`.
 * @returns What it is.
 * @throws {ExtensionError} If there is nothing here that can be mounted.
 */
export function readExtension(
  name: string,
  declaration: ExtensionEntry,
  baseDir?: string
): ExtensionInfo {
  const program = inspect(locate(declaration.path, baseDir), shownValue(declaration.path));

  return {
    ...program,
    alias: declaration.alias,
    desc: declaration.desc ?? program.desc,
    hidden: declaration.hidden,
    name,
  };
}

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
export function extensionPackageName(declared: string): string | undefined {
  try {
    const source = parseSource(declared);
    return source.kind === 'npm' && source.spec === '' ? source.name : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A declared value as a message shows it: inert, and with a URL's credentials and query hidden.
 *
 * Only text `isAddress()` finds an address in is passed through `redactUrl()`, which is the one rule
 * for what an address is -- `https://`, a slashless `https:user:pw@host`, and not a drive such as
 * `C:\` -- so a declaration and an error message agree on it. `redactUrl()` also drops whatever
 * follows a `?` or a `#`, and a file path may hold either, so a path is shown whole.
 */
function shownValue(value: string): string {
  return escapeControls(isAddress(value) ? redactUrl(value) : value);
}

/**
 * Where a declared value is on disk: a path, or a package name found through `node_modules`.
 *
 * Which of the two it is, is the installer's rule and is asked of the installer's own
 * `parseSource()`, so `extensions install` and a hand-written `extensions` read one value
 * one way: a drive letter, a UNC path, anything starting with `.`, `/`, `\`, `~`, a `file:`
 * URL or a name ending in `.tgz` is a path, and what is left that is an npm package name is
 * one. It is asked as a declaration, which words its refusals without the installing and keeps
 * a space at the end of a path. A path is resolved against `baseDir` (the working directory when there is none)
 * and a name is looked for as `require()` would: through Yarn Plug'n'Play when it is running,
 * then in the `node_modules` of `baseDir` and of every directory above it, then in `NODE_PATH`
 * -- by `stat`, and not by `require.resolve()`, which refuses a
 * package whose `exports` leaves out `./package.json`, and an extension need not export
 * a thing for a mount to read it.
 *
 * @throws {ExtensionError} If it is neither, names a URL or a version, or is not installed.
 */
function locate(declared: string, baseDir?: string): string {
  const shown = shownValue(declared);

  let source;
  try {
    source = parseSource(declared, { context: 'declaration' });
  } catch (cause) {
    throw new ExtensionError(
      `The extension "${shown}" is neither a path nor a package name (${escapeControls(errorMessage(cause))}). A path is written ./name or an absolute path, and a package is written as it is in node_modules`,
      { cause }
    );
  }

  if (source.kind === 'path') {
    return baseDir ? resolve(baseDir, source.path) : resolve(source.path);
  }

  if (source.kind === 'url') {
    throw new ExtensionError(
      `The extension "${shown}" is a URL, and a mount reads what is on disk. Install it with an extensions command, and mount the directory it was installed to`
    );
  }

  // `extensions install` reads a bare `owner/repo` as GitHub, which is also what a
  // relative path looks like with no ./ on it, so the message says how to write both
  if (source.kind === 'github' || source.kind === 'git') {
    throw new ExtensionError(
      `The extension "${shown}" is neither a path nor a package name: it reads as a git repository, and git sources are installed rather than mounted. A path is written ./name or an absolute path, and a repository is installed with an extensions command and the directory it was installed to mounted`
    );
  }

  if (source.spec !== '') {
    throw new ExtensionError(
      `The extension "${shown}" has a version in it, and a mount takes a package name only: the version in node_modules is the one mounted`
    );
  }

  const from = realDirectory(baseDir ? resolve(baseDir) : resolve('.'));
  const { found, why } = findPackage(source.name, from);
  if (found === undefined) {
    const pnp = why === undefined ? '' : ` (Yarn Plug'n'Play: ${why})`;
    throw new ExtensionError(
      `The extension "${shown}" is a package name and is not in any node_modules from ${escapeControls(from)}${pnp}. Install it as a dependency, or write a path as ./${shown}`
    );
  }
  return found;
}

/** A directory by its real path, as `require()` reads the directory it walks from; as given when it has none. */
function realDirectory(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return dir;
  }
}

/**
 * A package's directory as `require()` finds it, in the order it looks: Yarn Plug'n'Play when it
 * is running, then `node_modules/<name>` in `from` and each directory above it (skipping one
 * that is itself a `node_modules`), then each directory of `NODE_PATH`. Its real path, so the
 * package's own dependencies are looked for where a package manager that links put them.
 *
 * `why` is what Yarn said when it refused the name, for the message that says nothing was found.
 */
function findPackage(name: string, from: string): { found?: string; why?: string } {
  const pnp = findThroughPnp(name, from);
  if (pnp.found !== undefined) {
    return pnp;
  }

  for (let dir = from; ; dir = dirname(dir)) {
    // Windows compares the segment without regard to case, as it does every name
    const segment = process.platform === 'win32' ? basename(dir).toLowerCase() : basename(dir);
    if (segment !== 'node_modules') {
      const found = packageIn(join(dir, 'node_modules'), name);
      if (found !== undefined) {
        return { found };
      }
    }

    if (dirname(dir) === dir) {
      break;
    }
  }

  // `require()` reads it after the walk, and a relative entry is the working directory's
  for (const entry of (process.env['NODE_PATH'] ?? '').split(delimiter)) {
    const found = entry === '' ? undefined : packageIn(resolve(entry), name);
    if (found !== undefined) {
      return { found };
    }
  }

  return { why: pnp.why };
}

/**
 * `<modules>/<name>` as a real path if it is a directory. Only `ENOENT` and `ENOTDIR` mean "not
 * here": an entry that is there and cannot be read is an error, where going on to the next
 * place would mount a different package and say nothing.
 */
function packageIn(modules: string, name: string): string | undefined {
  return directoryAt(join(modules, ...name.split('/')), name);
}

/** `candidate` as a real path if it is a directory, by the rule of {@link packageIn}. */
function directoryAt(candidate: string, name: string): string | undefined {
  try {
    if (statSync(candidate).isDirectory()) {
      return realpathSync(candidate);
    }
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      throw new ExtensionError(
        `The extension "${escapeControls(name)}" is in ${escapeControls(candidate)}, which cannot be read: ${escapeControls(errorMessage(cause))}`,
        { cause }
      );
    }
  }
  return undefined;
}

/**
 * Where Yarn Plug'n'Play says a package is, when it is what is running: `process.versions.pnp`
 * is set by it and by nothing else, and `pnpapi` is a module its runtime answers to and no
 * installed package provides. Nothing is imported until that is so, and nothing of Yarn is
 * depended on: a run without it never asks.
 *
 * `resolveToUnqualified()` is the call that does not need the package to export a file, which
 * is the reason `require.resolve()` is not used. A name Yarn refuses -- one the app does not
 * declare as a dependency, which is how PnP keeps a package from reaching one it did not ask
 * for -- is a name not found here, with Yarn's own words kept for the message; the walk
 * still runs, so a project whose `.pnp.cjs` does not cover `from` loses nothing it had.
 */
function findThroughPnp(name: string, from: string): { found?: string; why?: string } {
  if (!process.versions['pnp']) {
    return {};
  }

  let api: {
    resolveToUnqualified(request: string, issuer: string | null): string | null;
  };
  try {
    api = createRequire(join(from, 'noop.js'))('pnpapi');
  } catch {
    // Yarn's runtime answers for a directory its `.pnp.cjs` covers and not for any other, so
    // this is a base directory outside the project: nothing was asked, and nothing was refused
    return {};
  }

  let location;
  try {
    // an issuer that is a directory ends in a separator, or Yarn reads its last segment as a file
    location = api.resolveToUnqualified(name, `${from}${sep}`);
  } catch (cause) {
    // its message runs on for paragraphs naming the issuer and the fix, and the first is the reason
    const [reason = ''] = errorMessage(cause).split(/\r?\n/u);
    return { why: escapeControls(reason) };
  }

  // what Yarn names is read by the rule the walk follows, so an entry that is there and cannot
  // be read stops the lookup, and a file (Yarn answers a main file outside the tree) is not one
  return typeof location === 'string' ? { found: directoryAt(resolve(location), name) } : {};
}

function inspect(path: string, shown: string): ExtensionProgram {
  let stats;
  try {
    stats = statSync(path);
  } catch (cause) {
    throw new ExtensionError(`The extension "${shown}" was not found at ${shownValue(path)}`, {
      cause,
    });
  }

  let kind: ExtensionKind;
  let module: string | undefined;
  let program: string | undefined;
  let desc: string | undefined;
  let name: string | undefined;
  let peer: string | undefined;
  let shared: string | undefined;

  if (stats.isDirectory()) {
    const manifest = readManifest(path, shown);
    desc = typeof manifest.description === 'string' ? manifest.description : undefined;

    if (manifest.name !== undefined && typeof manifest.name !== 'string') {
      throw new ExtensionError(
        `The extension "${shown}" has a package.json whose name is not a string`
      );
    }
    name = manifest.name === undefined ? undefined : unscoped(manifest.name);

    const sigil = manifest.sigil;
    if (sigil !== undefined) {
      const entry =
        sigil && typeof sigil === 'object' ? (sigil as { extension?: unknown }).extension : null;
      if (typeof entry !== 'string' || !entry) {
        throw new ExtensionError(
          `The extension "${shown}" has a "sigil" key in its package.json that does not name a module: expected { "extension": "./dist/extension.mjs" }`
        );
      }

      module = resolve(path, entry);
      requireFile(module, shown, `its "sigil.extension" module`);
      kind = 'sigil';

      // the shared form is read here and nowhere else, so that what an installer
      // recorded and what a host builds with are one answer
      const other = (sigil as { shared?: unknown }).shared;
      // inside the package, because the host shares a runtime with the modules under that
      // directory and no others: one outside it would be imported with nothing to share
      // and **really** inside it: a `dist` that is a link to somewhere else holds modules the host
      // reaches by their real paths, which are outside the directory it shares a runtime with
      if (
        typeof other === 'string' &&
        other &&
        isInside(path, resolve(path, other)) &&
        isFile(resolve(path, other)) &&
        isInside(realOf(path), realOf(resolve(path, other)))
      ) {
        shared = resolve(path, other);
      }

      const peers = manifest.peerDependencies;
      const range =
        peers && typeof peers === 'object' && !Array.isArray(peers)
          ? (peers as Record<string, unknown>)['@ttylabs/sigil']
          : undefined;
      peer = typeof range === 'string' && range ? range : undefined;
    } else {
      program = resolve(path, binOf(manifest, shown));
      requireFile(program, shown, 'its "bin"');
      kind = programOf(program, shown);
    }
  } else if (stats.isFile()) {
    program = path;
    kind = programOf(path, shown);
  } else {
    throw new ExtensionError(`The extension "${shown}" is neither a directory nor a file`);
  }

  return {
    desc,
    kind,
    module,
    name: name ?? fileName(path),
    ...(peer !== undefined && { peer }),
    path,
    program,
    ...(shared !== undefined && { shared }),
  };
}

/** The kind of a program, or an error saying why it cannot be spawned. */
function programOf(file: string, shown: string): 'executable' | 'node' {
  const kind = programKind(file);
  if (kind === undefined) {
    throw new ExtensionError(
      `The extension "${shown}" is a ${extname(file).toLowerCase()} file, which Windows cannot start without a shell, and a shell would read its arguments again. Point at the program it runs, or at an executable`
    );
  }
  return kind;
}

/** A path with its links followed, or as it is where that cannot be said. */
function realOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** Whether a path is a file, which a path that is not there is not. */
function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Refuses a path that is not a file, naming what pointed at it. */
function requireFile(file: string, shown: string, what: string): void {
  if (!isFile(file)) {
    throw new ExtensionError(
      `The extension "${shown}" names ${what} as ${escapeControls(file)}, which is not a file`
    );
  }
}

/** Reads and parses the manifest of a directory that is to be an extension. */
function readManifest(dir: string, shown: string): Manifest {
  const file = join(dir, 'package.json');

  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (cause) {
    throw new ExtensionError(
      `The extension "${shown}" has no package.json, so it is neither a sigil app nor a package with a "bin"`,
      { cause }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new ExtensionError(
      `The extension "${shown}" has a package.json that is not JSON: ${escapeControls(errorMessage(cause))}`,
      { cause }
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ExtensionError(`The extension "${shown}" has a package.json that is not an object`);
  }

  return parsed as Manifest;
}

/**
 * Which program a manifest's `bin` names.
 *
 * A string is the program. A map is read the way npm names a package's own command:
 * the entry named for the package, scope off, and failing that the only one. A map of
 * several with none named for the package is ambiguous, and picking the first would
 * pick by key order.
 */
function binOf(manifest: Manifest, shown: string): string {
  const { bin } = manifest;

  if (typeof bin === 'string' && bin) {
    return bin;
  }

  if (bin && typeof bin === 'object' && !Array.isArray(bin)) {
    const map = bin as Record<string, unknown>;
    const named = typeof manifest.name === 'string' ? unscoped(manifest.name) : undefined;
    const entries = Object.entries(map).filter(([, file]) => typeof file === 'string' && file);

    const match = named === undefined ? undefined : entries.find(([key]) => key === named);
    if (match) {
      return match[1] as string;
    }
    if (entries.length === 1) {
      return entries[0]![1] as string;
    }
    if (entries.length > 1) {
      throw new ExtensionError(
        `The extension "${shown}" has ${entries.length} entries in its "bin" and none is named for the package, so which one to run is ambiguous`
      );
    }
  }

  throw new ExtensionError(
    `The extension "${shown}" has no "sigil.extension" and no "bin" in its package.json, so there is nothing to mount`
  );
}
