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
 * Says where in the component tree the code that is running sits, as the line
 * `in <App> > <Item> > effect`, or `undefined` where it has nothing to say.
 * Filled in by the renderer's owner tree when that module loads (SIG-902).
 */
let ownerPath: (() => string | undefined) | undefined;

/**
 * Hands the helper the one thing it cannot import: the owner tree.
 *
 * The tree lives in `renderer/owner.ts`, which imports the signals layer, and
 * the signals layer raises coded errors through this module -- so the helper
 * cannot reach the tree by import without `@ttylabs/sigil/signals` dragging the
 * renderer in behind it. The renderer registers itself instead, which is the
 * direction the dependency runs: an error raised where the owner tree is loaded
 * carries the path, and one raised where it is not (a bare `@ttylabs/sigil/signals`
 * app) has no tree to describe. Internal: not re-exported from any entry.
 *
 * @param describe - Builds the line for the owner whose body is running, called
 *   only when an error is built. Pass `undefined` to take it away.
 */
export function setOwnerPath(describe: (() => string | undefined) | undefined): void {
  ownerPath = describe;
}

/**
 * Builds the error for a misuse of sigil's own model: the class the site threw
 * before, with a `code` and a line saying where the guide is.
 *
 * The code and the line go in `message` rather than anywhere that renders it,
 * because the reader is often a test runner or a stack trace, where no renderer
 * runs. The sentence the site wrote is kept whole after the code.
 *
 * Raised while a component's owner is current, the message has a line between
 * the sentence and the link, `in <App> > <Item> > effect`: the components the code
 * is running under, outermost first, and `effect` where an effect body is on the
 * stack. Nothing is added where there is no owner. See `setOwnerPath()`.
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
  let where: string | undefined;
  try {
    where = ownerPath?.();
  } catch {
    // a name that cannot be read is no reason to raise a different error than
    // the one that was asked for
  }
  // the layout `splitDiagnostic()` below reads: a change to one is a change to the other
  const error = new Class(
    `[${code}] ${message}\n${where === undefined ? '' : `${where}\n`}See ${GUIDE}#${code.toLowerCase()}`,
    options
  );
  return Object.assign(error, { code });
}

/** The parts of a coded error's message, as `diagnostic()` wrote them. */
export interface DiagnosticParts {
  /** The code, without its brackets: `SIGIL_ASYNC_EFFECT`. */
  readonly code: string;
  /** What the site wrote, which may be several lines. */
  readonly sentence: string;
  /** The `in <App> > <Item> > effect` line, where the error was raised under a component. */
  readonly owner: string | undefined;
  /** The guide's path and anchor, without `See `. */
  readonly guide: string;
}

/**
 * The one reader of the layout `diagnostic()` writes: `[CODE] sentence`, then an
 * optional owner path line, then `See <guide>#<anchor>` (SIG-913).
 *
 * Every place that takes a coded message apart again asks this and not a pattern
 * of its own -- `sigil check` and `sigil build` folding a message into a sentence
 * of theirs, the tests that compare the sentence alone -- so a change to the
 * layout is a change to this function and the writer above it, and a reader that
 * knew only the guide line cannot be left behind (SIG-902 added the owner line
 * and had four to find).
 *
 * Read from the end and by shape: the guide is a path and an anchor with nothing
 * in them a terminal runs, and the owner line begins `in <`, `in effect` or
 * `in ... >` and **ends in `>` or `effect`**, which is every shape the owner tree
 * writes -- so a sentence whose own last line begins `in ` is left whole (`in the
 * directory`, `in <box> at line 3`). The limit is a last line that is itself
 * `in <...>` or `in effect` and nothing more, which is read as the owner path; no
 * sentence is written that way. A message that has been through `escapeControls()`
 * has no newline left to find, so ask before.
 *
 * @param message - An error's `message`.
 * @returns The parts, or `undefined` for a message that is not a coded one.
 */
export function splitDiagnostic(message: string): DiagnosticParts | undefined {
  const match = LAYOUT.exec(message);
  return match
    ? { code: match[1]!, guide: match[4]!, owner: match[3], sentence: match[2]! }
    : undefined;
}

const LAYOUT =
  /^\[(SIGIL_[A-Z]+(?:_[A-Z]+)*)\] (.*?)(?:\n(in (?:\.\.\. > )?(?:<[^\n]*>(?: > effect)?|effect)))?\nSee ([\w@./-]+#[\w-]+)$/su;
