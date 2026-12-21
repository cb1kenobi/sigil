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

import { Internal, type ParseState, type SkippedExtension } from '../types.js';

export { installedExtensions } from './installed.js';
export { ExtensionError } from './error.js';
export { extensionPackageName, inspectExtension, programKind } from './manifest.js';
export type { ExtensionProgram } from './manifest.js';
export type { ExtensionRecord, ExtensionSource } from './record.js';
export type { ExtensionDeclaration, ExtensionKind, SkippedExtension } from '../types.js';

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
export function skippedExtensions(state: Pick<ParseState, 'contexts'>): SkippedExtension[] {
  return [...state.contexts].reverse().flatMap((cmd) => cmd[Internal].skippedExtensions ?? []);
}
