import { Internal, type InternalCommand } from '../types.js';
import { CLIError } from '../util/cli-error.js';
import { escapeControls } from '../util/escape-controls.js';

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
