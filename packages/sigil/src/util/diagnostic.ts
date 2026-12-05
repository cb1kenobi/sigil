import type { DiagnosticCode } from './diagnostic-codes.js';

/**
 * Where the guide for a code is, as a reader of an installed app finds it.
 *
 * A path into `node_modules` and not a URL: the guide is a file in the package
 * the app installed, so it is the one for the version that raised the error.
 * The anchor is the GitHub slug of the section's heading, which is the code
 * lower-cased -- `_` is kept by that rule, and `test/diagnostics.test.ts` checks
 * it against the guide.
 */
const GUIDE = 'node_modules/@ttylabs/sigil/docs/errors.md';

/**
 * Builds the error for a misuse of sigil's own model: the class the site threw
 * before, with a `code` and a line saying where the guide is.
 *
 * The code and the line go in `message` rather than anywhere that renders it,
 * because the reader is often a test runner or a stack trace, where no renderer
 * runs. The sentence the site wrote is kept whole after the code.
 *
 * The class is the caller's and is not new: a `TypeError` stays one, which is
 * Node's own convention (`ERR_INVALID_ARG_TYPE` on a `TypeError`). It may not be
 * a `CLIError` or a `UsageError`, which are for the person running the program
 * and have a `code` of their own: their `code` is not `undefined`, so the type
 * refuses them.
 *
 * @param Class - The error class to build.
 * @param code - A key of the table, so a mistyped one fails the type check.
 * @param message - What went wrong, as the site would have written it alone.
 * @param options - Passed to the class, for a `cause`.
 * @returns The error, to throw.
 */
export function diagnostic<E extends Error & { code?: undefined }>(
  Class: new (message: string, options?: ErrorOptions) => E,
  code: DiagnosticCode,
  message: string,
  options?: ErrorOptions
): E & { code: DiagnosticCode } {
  const error = new Class(`[${code}] ${message}\nSee ${GUIDE}#${code.toLowerCase()}`, options);
  return Object.assign(error, { code });
}
