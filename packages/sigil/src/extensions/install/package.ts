/**
 * What an extension's directory says about it: its manifest and its kind.
 */

import { isInside } from '../../paths.js';
import type { ExtensionKind } from '../../types.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { inspectExtension } from '../manifest.js';
import { readFileSync } from 'node:fs';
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
