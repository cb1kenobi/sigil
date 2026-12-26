/**
 * What the build has to say about an app, in one shape.
 *
 * Several passes produce these and they are reported together: the static
 * `desc` lift, the type check, and whatever the bundling stage turns up. One
 * shape rather than one per pass, so there is one reporter and one rule about
 * what stops a build -- a second vocabulary is how two halves of one build come
 * to disagree about whether something was fatal.
 */

import { CLIError } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { byCodeUnit } from '@ttylabs/sigil/reference';

/** How much a diagnostic means. */
export type Severity = 'error' | 'warning';

/** Something the build found in a file and has to say out loud. */
export interface Diagnostic {
  /** One-based column, when whatever produced it knew one. */
  readonly column?: number;
  /** The file it is about. */
  readonly file: string;
  /** One-based line, when whatever produced it knew one. */
  readonly line?: number;
  /** What to tell the author, written as the thing to do about it. */
  readonly message: string;
  /** Whether the build can carry on. */
  readonly severity: Severity;
  /**
   * Whether only `sigil check` says it, because an app that is only ever run
   * built is right to do it and would be told at every build.
   */
  readonly checkOnly?: boolean;
}

/**
 * A refusal that arrived as diagnostics rather than as a sentence.
 *
 * What a pass deep inside the bundle throws when what it found is located in
 * the app's source -- a template that cannot be compiled -- so the command that
 * called it can hand the diagnostics to the same writer `sigil check` uses,
 * rather than letting `main()` print one long message. The message is the
 * one-line form of each, so a caller that does not know about this class still
 * says something true, and still says it without a stack.
 */
export class DiagnosticError extends CLIError {
  /** What was found, every one of them fatal. */
  readonly diagnostics: readonly Diagnostic[];

  constructor(diagnostics: readonly Diagnostic[]) {
    super(diagnostics.map((diagnostic) => formatDiagnostic(diagnostic)).join('\n'));
    this.name = 'DiagnosticError';
    this.diagnostics = diagnostics;
  }
}

/**
 * A path as the report spells it, which is with forward slashes everywhere.
 *
 * `relative()` and `join()` answer with the platform's separator, so a report
 * built from either says `commands\\build.ts` on Windows and
 * `commands/build.ts` on everything else -- the same app described two ways
 * depending on who ran the build. That costs more than it looks: a CI log from
 * one runner cannot be diffed against another's, a snapshot cannot be shared,
 * and a path copied out of a Windows log into an issue is read by nobody's
 * tooling.
 *
 * So the report picks one spelling, and it is the one the build already picked
 * for the specifiers it emits: forward slashes are what every resolver takes,
 * Windows included, and `D:/app/commands/build.ts` is a path Node, a terminal
 * and an editor all still open.
 *
 * Applied where a path becomes *text a person reads*, never to a path still
 * being used to reach a file -- `join()` and `readFile()` get the platform's
 * own spelling, as they always did.
 *
 * @param path - A path, in whatever the platform writes.
 * @returns The same path with forward slashes.
 */
export function displayPath(path: string): string {
  return path.replaceAll('\\', '/');
}

/**
 * Whether a set of diagnostics should stop the build.
 *
 * Asked in one place because "what is fatal" is one decision. A warning is
 * something the author should know and the build can live without -- a `desc`
 * nobody could read leaves a command described exactly where an unbundled one
 * is -- while an error is a thing that would produce a broken app.
 *
 * @param diagnostics - Everything found so far.
 * @returns Whether any of it is fatal.
 */
export function isFatal(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((diagnostic) => diagnostic.severity === 'error');
}

/**
 * Where a diagnostic is, as `file`, `file:line`, or `file:line:column`.
 *
 * Its own function because two things print it: the one-line form below, which
 * is what a pipe gets, and the laid-out form in `report.ts`, which is what a
 * terminal gets. Those are two renderings of one diagnostic and they must agree
 * about the location exactly -- it is what an editor jumps to and what a CI log
 * is grepped for -- so there is one implementation of it rather than two that
 * agree for now.
 *
 * `displayPath()` is applied here, which makes this the one place the
 * forward-slash rule has to hold for every diagnostic however it is printed.
 * `escapeControls()` is applied here for the same reason: a file name is
 * whatever the file system holds, and one called `c<ESC>]0;T<BEL>d` is a
 * sequence that retitles the reader's window when a pipe prints it as it stands
 * (SIG-443). Escaped after `displayPath()` rather than before, because
 * the escape is spelled with a backslash and `displayPath()` would turn every
 * one of them into a slash.
 *
 * @param diagnostic - The diagnostic.
 * @returns The location, with no trailing colon, escaped by `escapeControls()`.
 */
export function diagnosticLocation(diagnostic: Diagnostic): string {
  const { column, file, line } = diagnostic;
  const shown = escapeControls(displayPath(file));

  return line === undefined ? shown : `${shown}:${line}${column === undefined ? '' : `:${column}`}`;
}

/**
 * Orders two diagnostics by where they are: file, then line, then column.
 *
 * For a pass whose findings arrive in an order nobody chose -- rolldown
 * transforms modules concurrently -- so that two runs over one app print the
 * same report. Files compare by code unit rather than by locale, for the reason
 * `byCodeUnit()` exists: an order that moves with the machine's language is not
 * an order.
 *
 * @param one - A diagnostic.
 * @param other - Another.
 * @returns Negative, zero or positive, as `sort()` wants.
 */
export function byLocation(
  one: Pick<Diagnostic, 'column' | 'file' | 'line'>,
  other: Pick<Diagnostic, 'column' | 'file' | 'line'>
): number {
  return (
    byCodeUnit(one.file, other.file) ||
    (one.line ?? 0) - (other.line ?? 0) ||
    (one.column ?? 0) - (other.column ?? 0)
  );
}

/**
 * What a diagnostic says, with nothing in it a terminal would act on.
 *
 * The other half of `diagnosticLocation()`, for the same reason it is shared:
 * the pipe form and the laid-out form print one message and must not disagree
 * about it. What `escapeControls()` escapes is escaped, except `\n` and `\t`.
 *
 * A newline is how a message carries lines -- a type checker's whole output
 * travels as one -- and a tab is its own formatting: it moves the cursor along
 * the line and acts on nothing, which is why the build's own escape pass spares
 * it (`FORMATTING` in `bundle.ts`). It is not hypothetical: TypeScript 7's
 * compiler is a native binary, and a Go panic it prints indents every stack
 * frame with one, which would otherwise read `\x09/src/checker.go:42` on each
 * line. `\r` is escaped, because it can overwrite what a line has already said.
 * A file name in the location keeps no such allowance: it has no business
 * holding a tab.
 *
 * Applied here, at the output, rather than at each of the producers: there are
 * dozens, a message embeds names the app's own source chose (a command called
 * `'\x1b]0;T\x07'` is a perfectly good string literal) as readily as ones the
 * file system did, and a producer that forgets is a hole nobody reads a build
 * for. That is the opposite of the rule for a framework error, which is escaped
 * where it is thrown because the handler may be printing an app's own SGR --
 * and nothing here is: a diagnostic is the toolchain's own text, never styled by
 * its author. A producer that already escaped what it echoed is safe to leave as
 * it is, because `escapeControls()` writes the four characters `\x1B` and no
 * control character, so a second pass finds nothing to change.
 *
 * **The sink is not the whole answer, and a newline is the reason.** It cannot
 * tell a message's own line break from one inside a value the message quotes, and
 * a quoted `a\nsrc/forged.ts:1:1: error: ...` is a second line that an editor's
 * problem matcher or a CI log parser reads as a real diagnostic. So a producer
 * that echoes a value from the app's source or the file system escapes it with
 * `escapeControls()` itself, which handles `\n` too. Those that do, after SIG-443:
 * `discover.ts`, `i18n.ts`, `extract.ts`, `tree.ts`, `compile-templates.ts` (a
 * template error quotes the source of an interpolation), `main-settings.ts` (the
 * keys of a `main()` call's settings), `parse-module.ts` (a parse failure) and,
 * after SIG-447, `bundle.ts` (an unresolved import's specifier), plus the route
 * rules in `routes.ts`, which escape where they throw because the
 * runtime prints the same message. The sink is what stands behind them for every
 * other character, and a producer not on that list has not been audited for it.
 *
 * @param diagnostic - The diagnostic.
 * @returns The message, escaped by `escapeControls()` but for a newline and a tab.
 */
export function diagnosticMessage(diagnostic: Diagnostic): string {
  return escapeMessage(diagnostic.message);
}

/**
 * Text the toolchain prints, escaped by `escapeControls()` but for a newline and
 * a tab.
 *
 * `diagnosticMessage()`'s rule, given a name of its own for the one caller that
 * has text and no diagnostic: an error rolldown raised without saying where, which
 * `bundleApp()` cannot locate and so throws as a sentence (SIG-447). One function
 * rather than the same `replaceAll()` written twice, because the ticket that
 * found it said in as many words not to grow a second escaper -- and two copies of
 * one rule are how the two come to disagree about the tab.
 *
 * @param message - The text.
 * @returns The text, escaped by `escapeControls()` but for a newline and a tab.
 */
export function escapeMessage(message: string): string {
  return message.replaceAll(/[^\n\t]+/g, (run) => escapeControls(run));
}

/**
 * A diagnostic as one line, the way every compiler writes one.
 *
 * `file:line:column: severity: message` is what an editor, a terminal and a CI
 * log all already know how to read, so there is nothing to invent. This is the
 * form a **pipe** gets, and `report.ts` is what lays the same diagnostic out for
 * a terminal -- the split is `tsc --pretty`'s, for the reason that flag exists.
 *
 * @param diagnostic - The diagnostic.
 * @returns The line, without a trailing newline.
 */
export function formatDiagnostic(diagnostic: Diagnostic): string {
  return `${diagnosticLocation(diagnostic)}: ${diagnostic.severity}: ${diagnosticMessage(diagnostic)}`;
}
