/**
 * What an extension's directory says about it: its manifest, its kind, whether
 * it is complete.
 */

import { isInside } from '../../paths.js';
import type { ExtensionKind } from '../../types.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { inspectExtension } from '../manifest.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

/**
 * Which kind an extension is: the mount's own answer.
 *
 * The record says it, and an installer that recorded one kind while the host
 * mounted another would be telling `list` something false -- so this asks
 * `inspectExtension()`, which is what the host mounts by, rather than deciding
 * it a second time. What is added here is the one thing an install has to know
 * that a mount does not: the module or the `bin` has to be **inside** the
 * package, since a store directory that runs a file outside itself is not one
 * complete directory. The file has to be there too, which the mount already
 * refuses, so a package built wrong is found out at install rather than when
 * argv names it.
 *
 * @param dir - The package directory.
 * @returns The kind.
 * @throws A `CLIError` for a package that is none of the three, names a file it
 *   does not hold, or names one outside itself.
 */
export function kindOf(dir: string): ExtensionKind {
  const found = inspectExtension(dir);
  const file = found.module ?? found.program;

  if (file === undefined || !isInside(dir, file)) {
    throw new CLIError(
      `${escapeControls(dir)} names ${escapeControls(file ?? '')} to run, which is not inside the package.`
    );
  }

  return found.kind;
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
