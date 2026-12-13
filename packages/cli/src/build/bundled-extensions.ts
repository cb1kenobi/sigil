/**
 * Which of a schema's `extensions`, and a command's, the build bundles into the app
 * (SIG-1012, SIG-1033).
 *
 * A sigil extension an app's author wrote into the schema with a literal path is known
 * when the app is built: the path, the manifest and the module it names are all on the
 * machine that builds. So the build reads them there -- statically, the way it reads
 * `commands`, and with the one reader SIG-1015 wrote -- and the module goes into the
 * bundle as a lazy chunk, imported when argv names the extension. A packaged binary then
 * has nothing outside itself to import, and a relative path means what it meant from
 * source, because it was resolved here and not where the app runs.
 *
 * What is bundled is the built, self-contained `extension.mjs`, which carries its own copy
 * of the runtime. Two runtimes in one binary is what the two-copies design is for.
 *
 * ## The shared form (SIG-1013)
 *
 * An extension whose manifest names `sigil.shared` ships a second module with
 * `@ttylabs/sigil` left as an import. When the host's own runtime satisfies the extension's
 * `peerDependencies["@ttylabs/sigil"]` that is the module bundled, and the bundler
 * resolves its `@ttylabs/sigil` imports to the host's copy, so the app holds **one** runtime
 * where `extension.mjs` would have made two. Anything else -- no shared form, no range, a
 * range the host does not satisfy, a runtime whose version cannot be read -- bundles
 * `extension.mjs` as before: a mismatch costs a second runtime and is never an error, which is
 * why none of those is reported.
 *
 * ## What is bundled, and what stays a mount
 *
 * An entry is bundled when **all** of these hold, and anything else is left as it is, a
 * mount made when the app runs:
 *
 * - it is a literal (SIG-1015's reader): a string or `{ path: '<string>' }`;
 * - the path is absolute, or **unambiguously** relative (`./x`, `../x`), or it is a package
 *   name (SIG-1042, below);
 * - a relative path, and a package name, have a base the source states, `baseDir:
 *   import.meta.dirname` or an absolute string. With none, they mean the working directory
 *   of whoever runs the app, and bundling the directory the *build* happened to be run from
 *   would be a different answer from the one source gives;
 * - what it points at is there and is a sigil extension (a manifest with `sigil.extension`).
 *   A Node program or an executable is spawned from disk and is never bundled.
 *
 * An entry that is bundled is not warned about. One that is a mount left to the runtime
 * and relative is -- `checkRelativeExtensions()`, which is asked about the rest -- and
 * one this tried to bundle and could not read is said so here.
 *
 * ## A package name (SIG-1042)
 *
 * A bare package name -- `'@acme/cli-auth'` -- is what SIG-999 reads as one and finds in the
 * `node_modules` of `baseDir` and every directory above it. The build does exactly that,
 * and does not decide it again: whether a value is a package name is
 * `extensionPackageName()`, which asks the installer's `parseSource()` as the runtime's
 * `locate()` does, and where it is and what it is, is `inspectExtension(name, baseDir)`,
 * the runtime's own resolution. A package that names a sigil extension is bundled like a
 * path; one that is a Node program, or not installed, is left to the app. Every other
 * spelling that is not an absolute or an unambiguously relative path (`~/x`, a `file:`
 * URL, a `.tgz`, a URL, a git source) is left as it was.
 *
 * ## A command's own `extensions` (SIG-1033)
 *
 * The same rules, for the `extensions` a command module declares and the inline commands
 * in it, with one difference that settles the third: a command module is loaded from its
 * file, so its relative paths are relative to the directory it is in and that is always
 * a base the source states. `BundledCommand` says which module and where in it, and the
 * generated tree's `load` for that module writes the baked entries over what it exports
 * as the entry does for the schema's.
 */

import type { Diagnostic } from './diagnostic.ts';
import type { DiscoveredApp } from './discover.ts';
import {
  isFullyQualified,
  isRelativeExtensionPath,
  readCommandExtensions,
  readSchemaExtensions,
  settledKey,
  type SchemaExtension,
  type SchemaExtensions,
} from './schema-extensions.ts';
import type { ResolvedCommand } from './tree.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { extensionPackageName, inspectExtension } from '@ttylabs/sigil/extensions';
import { satisfies } from '@ttylabs/sigil/extensions/install';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

/** A sigil extension the build bundles. */
export interface BundledExtension {
  /**
   * The path exactly as the schema wrote it. The built app matches it against the
   * schema's own value when it runs, so an entry that changed since the build is left a
   * mount rather than replaced by what the source said once.
   */
  readonly declared: string;
  /** What the manifest says the extension is for, which help lists before it is imported. */
  readonly desc?: string;
  /**
   * A name for this extension that says nothing about where it was: a digest of its module's
   * path on the machine that built. The built app tells two bundled extensions apart by it
   * (the cycle guard), and carries no path of the builder's.
   */
  readonly id: string;
  /** The mount name: the key. */
  readonly key: string;
  /**
   * The module the build imports, absolute, on the machine that built: the manifest's
   * `sigil.extension`, or its `sigil.shared` when {@link scope} is set. **It is not written
   * into the app.**
   */
  readonly module: string;
  /**
   * Set when {@link module} is the shared form: the extension's package directory, whose
   * modules' `@ttylabs/sigil` imports resolve to the host's own copy of the runtime.
   * Absolute, and not the real path, which the bundler asks about separately.
   */
  readonly scope?: string;
}

/** The sigil extensions the build bundles into one command module. */
export interface BundledCommand {
  /** The command module, absolute: what the generated tree's `load` imports. */
  readonly module: string;
  /**
   * Where in the module each map is, and what is bundled of it: `at` is the names from the
   * module's own declaration (`[]`) down through its inline commands. Only a map with
   * something bundled is listed.
   */
  readonly sites: readonly {
    readonly at: readonly string[];
    readonly bundled: readonly BundledExtension[];
  }[];
}

/** What the build decided about the `extensions` of a schema and its commands. */
export interface ExtensionPlan {
  /** The schema's extensions to bundle, in the order the schema lists them. */
  readonly bundled: readonly BundledExtension[];
  /** The command modules that have extensions to bundle, in the order the tree names them. */
  readonly commands: readonly BundledCommand[];
  /** What was said about entries this tried and could not bundle. */
  readonly diagnostics: readonly Diagnostic[];
  /**
   * The entries that are settled -- bundled, or reported on in `diagnostics` -- by
   * `settledKey()`, which the warning about a relative path leaves alone: one warning per
   * entry, and the more specific one.
   */
  readonly settled: ReadonlySet<string>;
}

/**
 * The version of `@ttylabs/sigil` the app's own bundle inlines.
 *
 * Found the way the bundler finds it: the nearest `node_modules` above the app's **real**
 * path that holds the package, and its manifest. The root is resolved through symlinks first,
 * because the bundler and node resolve from where a file is and not from how it was reached:
 * `sigil check link-to-app` has the runtime hoisted above the target, not above the link
 * (SIG-1114). `require.resolve()` is not that -- it also reads
 * `NODE_PATH`, which pnpm sets to its own store, so it could name a copy the bundler
 * never looks at.
 *
 * @param app - The app.
 * @returns The version, or `undefined` when the runtime or its version cannot be read.
 */
export function runtimeVersion(app: DiscoveredApp): string | undefined {
  for (const dir of ancestorsOf(app)) {
    try {
      const file = join(dir, 'node_modules', '@ttylabs', 'sigil', 'package.json');
      const { version } = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown };
      return typeof version === 'string' ? version : undefined;
    } catch {
      // not here, or not readable: the next directory up is where the bundler looks
    }
  }

  return undefined;
}

/**
 * The app's root and every directory above it, nearest first, from the **real** path of the
 * root: the walk the bundler and node make, to the file system root. The runtime's version is
 * read over all of it; the package manager that installed it and a Plug'n'Play file are read over
 * the part of it a repository or a workspace bounds (SIG-1120, SIG-1150: `package-manager.ts`).
 *
 * @param app - The app.
 * @returns The directories, ending at the file system root.
 */
export function* ancestorsOf(app: DiscoveredApp): Generator<string> {
  let start = resolve(app.root);
  try {
    start = realpathSync(start);
  } catch {
    // not there, which every walk reports as nothing found
  }

  for (let dir = start; ; dir = dirname(dir)) {
    yield dir;

    if (dirname(dir) === dir) {
      return;
    }
  }
}

/**
 * Decides which of an app's extensions the build bundles.
 *
 * @param app - The app.
 * @param commands - The commands of its tree, whose modules' `extensions` are read too.
 * @param runtime - The version of the runtime the app inlines, which decides whether an
 *   extension's shared form is usable. Read from the app when not given, and only when an
 *   extension names a shared form.
 * @returns The plan. Empty for an app that lists no literal entry.
 */
export function planExtensions(
  app: DiscoveredApp,
  commands: readonly ResolvedCommand[],
  runtime?: string | undefined
): ExtensionPlan {
  const diagnostics: Diagnostic[] = [];
  const settled = new Set<string>();

  // read once, and only when an extension names a shared form
  let host: string | undefined | null = runtime ?? null;
  const shares = (peer: string): boolean => {
    host = host === null ? runtimeVersion(app) : host;
    return host !== undefined && satisfies(host, peer);
  };

  const schema = readSchemaExtensions(app);
  const bundled = schema ? bundledIn(schema, diagnostics, settled, shares) : [];

  // each module once, with a site for every map it has something bundled in
  const modules = new Map<string, BundledCommand['sites'][number][]>();
  for (const map of readCommandExtensions(commands)) {
    const here = bundledIn(map, diagnostics, settled, shares);
    if (here.length) {
      const sites = modules.get(map.file) ?? [];
      sites.push({ at: map.command ?? [], bundled: here });
      modules.set(map.file, sites);
    }
  }

  return {
    bundled,
    commands: [...modules].map(([module, sites]) => ({ module, sites })),
    diagnostics,
    settled,
  };
}

/**
 * Decides which entries of one map the build bundles.
 *
 * @param map - The schema's `extensions`, or a command's.
 * @param diagnostics - Where to say what could not be read.
 * @param settled - Where to record the entries that are bundled or reported on.
 * @param shares - Whether the runtime this build inlines satisfies an extension's peer range.
 * @returns The ones to bundle, in the order the map lists them.
 */
function bundledIn(
  map: SchemaExtensions,
  diagnostics: Diagnostic[],
  settled: Set<string>,
  shares: (peer: string) => boolean
): BundledExtension[] {
  const bundled: BundledExtension[] = [];

  for (const entry of map.entries) {
    const declared = typeof entry.value === 'string' ? entry.value : entry.value?.path;
    if (declared === undefined) {
      continue;
    }

    // a key the language gives a prototype to cannot be set by assignment, and nobody
    // means it
    const where = entry.key === '__proto__' ? undefined : resolution(declared, map.baseDir);
    if (where === undefined) {
      continue;
    }

    let program;
    try {
      program = inspectExtension(where.value, where.from);
    } catch (cause) {
      settled.add(settledKey(map, entry));
      diagnostics.push(
        at(
          entry,
          map.file,
          `the "${escapeControls(entry.key)}" extension is not bundled, because it cannot be read here: ${escapeControls(cause instanceof Error ? cause.message : String(cause))}. It is mounted from \`${escapeControls(declared)}\` when the app runs, and skipped if it is not there`
        )
      );
      continue;
    }

    // a Node program or an executable is run from disk
    if (program.kind !== 'sigil' || program.module === undefined) {
      continue;
    }

    // the shared form, when this build's runtime is one the extension says it can use
    const shared =
      program.shared !== undefined && program.peer !== undefined && shares(program.peer);

    settled.add(settledKey(map, entry));
    bundled.push({
      declared,
      ...(program.desc !== undefined && { desc: program.desc }),
      // of the self-contained module whichever form is bundled, so that the id says which
      // extension this is and does not move with the runtime that happens to be installed
      id: createHash('sha256').update(real(program.module)).digest('hex').slice(0, 16),
      key: entry.key,
      module: shared ? program.shared! : program.module,
      ...(shared && { scope: program.path }),
    });
  }

  return bundled;
}

/** What `inspectExtension()` is asked, for a declared value the build can resolve. */
export interface ExtensionTarget {
  /**
   * What a package name is looked for from, which is a directory the source states. Absent
   * for a path, which is absolute.
   */
  readonly from?: string;
  /** An absolute path, or a package name as it was written. */
  readonly value: string;
}

/**
 * Where a declared value is on this machine, when that can be said.
 *
 * @param declared - The value as written.
 * @param baseDir - What the source says a relative path, and the search for a package, is
 *   relative to.
 * @param windows - Whether to apply the Windows rule for a path with no drive; this platform's by default.
 * @returns An absolute path, or a package name with the directory to look from, or
 *   `undefined` for one that is not to be bundled: another spelling of a source, and a
 *   relative path or a package name with no base the source states.
 */
export function resolution(
  declared: string,
  baseDir: string | undefined,
  windows: boolean = process.platform === 'win32'
): ExtensionTarget | undefined {
  // what the runtime does: `resolve(baseDir, path)`, where an absolute path wins
  if (isFullyQualified(declared, windows)) {
    return { value: resolve(declared) };
  }

  // a path rooted with no drive (Windows) is the base's drive's, so it needs one
  if (isRelativeExtensionPath(declared) || isAbsolute(declared)) {
    return baseDir === undefined ? undefined : { value: resolve(baseDir, declared) };
  }

  // a package name is found from `baseDir`, and with none that is the working directory
  // of whoever runs the app; the runtime's rule says which values are one
  return baseDir !== undefined && extensionPackageName(declared) !== undefined
    ? { from: baseDir, value: declared }
    : undefined;
}

/** A warning at an entry. */
function at(entry: SchemaExtension, file: string, message: string): Diagnostic {
  return { column: entry.column, file, line: entry.line, message, severity: 'warning' };
}

/**
 * A path with its symbolic links followed, so that two spellings of one module name one id.
 *
 * The id is what the runtime's cycle guard compares once the directory is gone, where
 * `realpath()` cannot be asked at run time, so it is asked here.
 *
 * @param path - A file that was just read, so it exists.
 * @returns The path the file system resolves it to, or the path if it cannot say.
 */
function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
