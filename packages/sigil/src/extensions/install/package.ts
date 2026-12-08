/**
 * What an extension's directory says about it: its manifest, its kind, whether
 * it is complete.
 */

import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { isInside } from './extract.js';
import type { ExtensionKind } from './types.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

/** The parts of a `package.json` the installer reads. */
export interface Manifest {
  readonly bin?: unknown;
  readonly dependencies?: unknown;
  readonly description?: unknown;
  readonly name?: unknown;
  readonly sigil?: unknown;
  readonly version?: unknown;
}

/**
 * Reads a directory's `package.json`.
 *
 * @param dir - The directory.
 * @returns The manifest.
 * @throws A `CLIError` when there is none, or it is not JSON, or not an object.
 */
export function readManifest(dir: string): Manifest {
  let text: string;

  try {
    text = readFileSync(join(dir, 'package.json'), 'utf-8');
  } catch {
    throw new CLIError(
      `${escapeControls(dir)} has no package.json, which is what says what an extension is: its name, and either a "sigil" key or a "bin".`
    );
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CLIError(`The package.json in ${escapeControls(dir)} is not valid JSON.`);
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CLIError(`The package.json in ${escapeControls(dir)} is not an object.`);
  }

  return parsed as Manifest;
}

/** The scope taken off a package name: `@acme/deploy` is `deploy`. */
export function unscoped(name: string): string {
  return /^@[^/]+\//.test(name) ? name.slice(name.indexOf('/') + 1) : name;
}

/** The interpreter's files, which `sigil` spawns `node` for. */
const NODE_FILE = /\.(?:[cm]?js|[cm]?ts)$/i;

/**
 * Which kind an extension is, from what is on disk, and the file it runs.
 *
 * The rule is the mount's -- `@ttylabs/sigil/extensions` decides it the same
 * way when argv names the extension -- and is written down again here because
 * the record says it, and an installer that recorded one kind while the host
 * mounted another would be telling `list` something false:
 *
 * 1. `"sigil": { "extension": "<module>" }` is a **sigil** extension.
 * 2. Otherwise the `bin` -- a string, the entry named for the package, or the
 *    only one. A `.js`, `.mjs`, `.cjs`, `.ts`, `.mts` or `.cts` file is **node**
 *    and anything else is an **executable**.
 * 3. A `.cmd` or a `.bat` is refused: it cannot be spawned without a shell, and
 *    a shell is what "the rest of argv, verbatim" rules out.
 *
 * The file has to be there. A manifest that names a module the package does not
 * contain is a package that was built wrong, and finding out when argv names it
 * is finding out late.
 *
 * @param dir - The package directory.
 * @param manifest - Its manifest.
 * @returns The kind.
 * @throws A `CLIError` for a package that is none of the three, names a file it
 *   does not hold, or names one outside itself.
 */
export function kindOf(dir: string, manifest: Manifest): ExtensionKind {
  const shown = escapeControls(dir);
  const sigil = manifest.sigil;
  const module =
    sigil !== null && typeof sigil === 'object'
      ? (sigil as { extension?: unknown }).extension
      : undefined;

  if (typeof module === 'string' && module) {
    assertHeld(dir, module, '"sigil.extension"');

    return 'sigil';
  }

  const bin = binOf(manifest);

  if (bin === undefined && manifest.bin !== undefined && manifest.bin !== null) {
    throw new CLIError(
      `The "bin" of ${shown} does not say which program is the extension: it is neither a string, nor an entry named for the package, nor the only entry.`
    );
  }

  if (bin === undefined) {
    throw new CLIError(
      `${shown} is neither a sigil extension nor a program: its package.json has no "sigil.extension" and no "bin". A sigil app names its schema module under "sigil.extension"; anything else runs from its "bin".`
    );
  }

  assertHeld(dir, bin, '"bin"');

  if (/\.(?:cmd|bat)$/i.test(bin)) {
    throw new CLIError(
      `The "bin" of ${shown} is ${escapeControls(bin)}, a batch file. It cannot be run without a shell, and a shell is what would change the arguments it is handed.`
    );
  }

  return NODE_FILE.test(bin) ? 'node' : 'executable';
}

/** The one `bin` an extension runs, or `undefined`. */
function binOf(manifest: Manifest): string | undefined {
  const { bin, name } = manifest;

  if (typeof bin === 'string') {
    return bin;
  }

  if (bin === null || typeof bin !== 'object') {
    return undefined;
  }

  const entries = Object.entries(bin as Record<string, unknown>).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string'
  );
  const named =
    typeof name === 'string' ? entries.find(([key]) => key === unscoped(name)) : undefined;

  return (named ?? (entries.length === 1 ? entries[0] : undefined))?.[1];
}

/** Refuses a manifest path that leaves the package or names a file that is not there. */
function assertHeld(dir: string, relativePath: string, what: string): void {
  const target = resolve(dir, relativePath);

  if (isAbsolute(relativePath) || !isInside(dir, target)) {
    throw new CLIError(
      `The ${what} of ${escapeControls(dir)} names ${escapeControls(relativePath)}, which is not inside the package.`
    );
  }

  let isFile = false;

  try {
    isFile = statSync(target).isFile();
  } catch {
    // reported below
  }

  if (!isFile) {
    throw new CLIError(
      `The ${what} of ${escapeControls(dir)} names ${escapeControls(relativePath)}, which the package does not contain.`
    );
  }
}

/**
 * Refuses a package whose `dependencies` are not already inside it.
 *
 * v1 installs what needs no install step: an extension is one complete
 * directory, and a dependency that is not in it is one nothing here fetches.
 * `sigil build` bundles them in, which is why a built extension has none; an
 * unbundled one that carries its own `node_modules` -- as `npm pack` does for a
 * `bundleDependencies` -- passes. Install scripts are never run, so this is also
 * what makes that true of a package that would have wanted one.
 *
 * @param dir - The extracted package.
 * @param manifest - Its manifest.
 * @throws A `CLIError` naming the first dependency that is missing.
 */
export function assertComplete(dir: string, manifest: Manifest): void {
  const dependencies = manifest.dependencies;

  if (dependencies === null || typeof dependencies !== 'object') {
    return;
  }

  for (const name of Object.keys(dependencies)) {
    if (
      !/^(?:@[^/\\]+\/)?[^/\\.][^/\\]*$/.test(name) ||
      !existsSync(join(dir, 'node_modules', name, 'package.json'))
    ) {
      throw new CLIError(
        `The package depends on ${escapeControls(name)}, which is not inside it. Only an extension that needs no install step can be installed: bundle its dependencies in (\`sigil build\` does), or ship them in its node_modules.`
      );
    }
  }
}
