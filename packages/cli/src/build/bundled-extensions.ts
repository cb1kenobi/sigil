/**
 * Which of a schema's `extensions` the build bundles into the app (SIG-1012).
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
 * - the path is absolute, or **unambiguously** relative (`./x`, `../x`) -- a bare word is
 *   a package name under SIG-999's rule, which is not this ticket's to resolve;
 * - a relative path has a base the source states, `baseDir: import.meta.dirname` or an
 *   absolute string. With none, a relative path means the working directory of whoever
 *   runs the app, and bundling the directory the *build* happened to be run from would be
 *   a different answer from the one source gives;
 * - what it points at is there and is a sigil extension (a manifest with `sigil.extension`).
 *   A Node program or an executable is spawned from disk and is never bundled.
 *
 * An entry that is bundled is not warned about. One that is a mount left to the runtime
 * and relative is -- `checkRelativeExtensions()`, which is asked about the rest -- and
 * one this tried to bundle and could not read is said so here.
 */

import type { Diagnostic } from './diagnostic.ts';
import type { DiscoveredApp } from './discover.ts';
import {
  isFullyQualified,
  isRelativeExtensionPath,
  readSchemaExtensions,
  type SchemaExtension,
} from './schema-extensions.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { inspectExtension } from '@ttylabs/sigil/extensions';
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

/** What the build decided about a schema's `extensions`. */
export interface ExtensionPlan {
  /** The extensions to bundle, in the order the schema lists them. */
  readonly bundled: readonly BundledExtension[];
  /** What was said about entries this tried and could not bundle. */
  readonly diagnostics: readonly Diagnostic[];
  /**
   * The keys that are settled -- bundled, or reported on in `diagnostics` -- which the
   * warning about a relative path leaves alone: one warning per entry, and the more
   * specific one.
   */
  readonly settled: ReadonlySet<string>;
}

/**
 * The version of `@ttylabs/sigil` the app's own bundle inlines.
 *
 * Found the way the bundler finds it: the nearest `node_modules` above the app that holds
 * the package, and its manifest. `require.resolve()` is not that -- it also reads
 * `NODE_PATH`, which pnpm sets to its own store, so it could name a copy the bundler
 * never looks at.
 *
 * @param app - The app.
 * @returns The version, or `undefined` when the runtime or its version cannot be read.
 */
export function runtimeVersion(app: DiscoveredApp): string | undefined {
  for (let dir = resolve(app.root); ; dir = dirname(dir)) {
    try {
      const file = join(dir, 'node_modules', '@ttylabs', 'sigil', 'package.json');
      const { version } = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown };
      return typeof version === 'string' ? version : undefined;
    } catch {
      // not here, or not readable: the next directory up is where the bundler looks
    }

    if (dirname(dir) === dir) {
      return undefined;
    }
  }
}

/**
 * Decides which of an app's extensions the build bundles.
 *
 * @param app - The app.
 * @param runtime - The version of the runtime the app inlines, which decides whether an
 *   extension's shared form is usable. Read from the app when not given, and only when an
 *   extension names a shared form.
 * @returns The plan. Empty for an app whose schema lists no literal entry.
 */
export function planExtensions(app: DiscoveredApp, runtime?: string | undefined): ExtensionPlan {
  const found = readSchemaExtensions(app);
  const bundled: BundledExtension[] = [];
  const diagnostics: Diagnostic[] = [];
  const settled = new Set<string>();
  let host: string | undefined | null = runtime ?? null;

  if (!found) {
    return { bundled, diagnostics, settled };
  }

  for (const entry of found.entries) {
    const declared = typeof entry.value === 'string' ? entry.value : entry.value?.path;
    if (declared === undefined) {
      continue;
    }

    // a key the language gives a prototype to cannot be set by assignment, and nobody
    // means it
    const where = entry.key === '__proto__' ? undefined : resolution(declared, found.baseDir);
    if (where === undefined) {
      continue;
    }

    let program;
    try {
      program = inspectExtension(where);
    } catch (cause) {
      settled.add(entry.key);
      diagnostics.push(
        at(
          entry,
          found.file,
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
    let shares = false;
    if (program.shared !== undefined && program.peer !== undefined) {
      host = host === null ? runtimeVersion(app) : host;
      shares = host !== undefined && satisfies(host, program.peer);
    }

    settled.add(entry.key);
    bundled.push({
      declared,
      ...(program.desc !== undefined && { desc: program.desc }),
      // of the self-contained module whichever form is bundled, so that the id says which
      // extension this is and does not move with the runtime that happens to be installed
      id: createHash('sha256').update(real(program.module)).digest('hex').slice(0, 16),
      key: entry.key,
      module: shares ? program.shared! : program.module,
      ...(shares && { scope: program.path }),
    });
  }

  return { bundled, diagnostics, settled };
}

/**
 * Where a declared path is on this machine, when that can be said.
 *
 * @param declared - The path as written.
 * @param baseDir - What the source says a relative path is relative to.
 * @param windows - Whether to apply the Windows rule for a path with no drive; this platform's by default.
 * @returns An absolute path, or `undefined` for one that is not to be bundled: a bare word,
 *   and a relative path with no base the source states.
 */
export function resolution(
  declared: string,
  baseDir: string | undefined,
  windows: boolean = process.platform === 'win32'
): string | undefined {
  // what the runtime does: `resolve(baseDir, path)`, where an absolute path wins
  if (isFullyQualified(declared, windows)) {
    return resolve(declared);
  }

  // a path rooted with no drive (Windows) is the base's drive's, so it needs one
  const known = isRelativeExtensionPath(declared) || isAbsolute(declared);
  return known && baseDir !== undefined ? resolve(baseDir, declared) : undefined;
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
