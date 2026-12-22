/**
 * The toolchain's own output, as element trees.
 *
 * `@ttylabs/cli` is the acceptance test for the framework, and the half of that
 * which was still outstanding is this one: it routed its own commands and was
 * built by itself, and then it printed its reports with `process.stderr.write()`
 * and a template string. A framework whose own toolchain assembles text by hand
 * has not been tested by anyone who had to live with its renderer.
 *
 * So a diagnostic is a flex row, a summary is a paragraph of styled runs, and
 * both go through `renderToString()` -- the same layout engine, painter and cell
 * grid a canvas uses, read back as lines. `table()` was already doing this for
 * the command tree and the chunk sizes; this is the rest of what the toolchain
 * says.
 *
 * ## There is no live display here, and that is measured rather than assumed
 *
 * SIG-78 asked whether "a scrolling log with progress underneath" works on the
 * inline canvas, which is the case the canvas ticket was parked over. The
 * toolchain turns out not to be that case, and every candidate was measured
 * before anything was written:
 *
 * - **`sigil build`** is 286ms for five hundred commands, and the read passes
 *   plus the type check are 140ms on this package. A progress display over a
 *   sub-second build is theater.
 * - **The type check** is the one step that spawns a compiler, and TypeScript
 *   7's native port answers in 97ms here and 364ms on a fresh scaffold, most of
 *   that being process startup. Still not animation territory.
 * - **`sigil new`'s install** looked like the best candidate and is the most
 *   instructive refusal. Piped, a package manager detects no TTY and says
 *   *nothing at all* until it is finished: npm's four lines of output all
 *   arrived at 3907ms of a 3928ms run. There is no log to scroll and no
 *   progress to report, so a bar there would be inventing one. Given a TTY it
 *   is worse than useless -- pnpm drives the cursor itself, writing `ESC[1A`
 *   and an erase-display to repaint its own progress, which is precisely the
 *   "write above the region" that makes an inline canvas throw its anchor away.
 *   The manager already owns a live region; a canvas underneath it would be
 *   painting into rows something else is moving.
 *
 * Which leaves `stdio: 'inherit'` as the right answer for an install -- the
 * manager's own progress, unmediated -- and leaves this module rendering text.
 * That is a finding rather than a gap: the question the ticket asked has an
 * answer, and the answer is that this toolchain is not where a live region
 * earns its keep.
 *
 * ## A terminal gets the laid-out form; a pipe gets one line per diagnostic
 *
 * This is `tsc --pretty`'s split and it exists for the reason that flag does. A
 * wrapped diagnostic is easier for a person to read and **worse** for everything
 * else: `grep "a string literal"` stops matching the moment the wrap falls
 * between "string" and "literal", and that is the one output people really do
 * pipe into tooling. So whether there is a terminal decides *what is drawn*
 * rather than only how -- which is the rule the spinner and the progress bar
 * already follow, down to the promise that comes with it: **the piped output is
 * byte for byte what it was** before any of this was rendered -- bar one change
 * since (SIG-443), which is that a control character in a file name or a message
 * is escaped by `escapeControls()` (`\x1B`, say) rather than written as itself, on a pipe and a terminal alike.
 *
 * The two cannot drift apart in the part that matters, because the location is
 * `diagnosticLocation()`'s and both forms print it. What differs is the wrapping
 * and the colour, which is what the destination was asked about.
 *
 * ## The report asks the stream it is going to
 *
 * Diagnostics and summaries go to stderr; `--tree` and the chunk sizes go to
 * stdout, so that a tree can be piped without losing the problems. Those are two
 * destinations and they are not interchangeable: `sigil check 2>log.txt` with a
 * terminal on stdout is a stderr that takes no colour and a stdout that does,
 * and `supportsColor()` defaults to `process.stdout` -- so a report that reached
 * for the process's own styler would put escape sequences in that file and be
 * right about the wrong stream. Nothing was wrong before this module, because
 * the diagnostics carried no colour to put anywhere; colouring them is what
 * makes the rule load-bearing, so it is written down rather than left to the
 * default. The width is the same question and gets the same answer.
 */

import {
  type Diagnostic,
  diagnosticLocation,
  diagnosticMessage,
  formatDiagnostic,
  type Severity,
} from './build/index.ts';
import { type ColorLevel, supportsColor } from '@ttylabs/sigil/ansi';
import {
  box,
  type Element,
  renderToString,
  text as textNode,
  type TextRun,
  toDisplayLine,
  toDisplayText,
} from '@ttylabs/sigil/element';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { getQuiet } from '@ttylabs/sigil/internal/toolchain';
import { writeTo } from '@ttylabs/sigil/output';
import { schemeFromEnv } from '@ttylabs/sigil/style';
import { themedCascade } from '@ttylabs/sigil/theme';
import { stringWidth } from '@ttylabs/sigil/width';
import { terminalWidth } from '@ttylabs/sigil/wrap';

/**
 * The toolchain has no stylesheet of its own, and that is the finding rather than
 * an omission.
 *
 * It had one: seven declarations under a `cli-` prefix, at origin `app`, on the
 * argument that the toolchain is an app and has no business in the `sigil-*`
 * vocabulary `FRAMEWORK_CSS` documents. Four of the seven were a framework role
 * said again under another name -- red, yellow, green, and `dim` three times over
 * -- and the fourth repetition is where it cost something: the framework's
 * de-emphasis carries a light half and these did not, so a report's location
 * prefixes, entries and notes were `dim` in *both* schemes, which is grey on
 * white. Measured rather than reasoned: `sigil check` over a broken fixture was
 * byte for byte identical under `SIGIL_COLOR_SCHEME=light` and `=dark`, in the
 * framework's own acceptance test, while the framework sheet beside it switched
 * `ESC[2m` to `ESC[90m`.
 *
 * So a report draws itself with the framework's roles -- `.sigil-error`,
 * `.sigil-warn`, `.sigil-success`, `.sigil-heading`, `.sigil-muted` -- and keeps
 * its own `cli-*` classes as the narrower hooks they always were, with no
 * declaration behind them. An app that says nothing about colour and comes out
 * right in both schemes is a better statement about the role layer than a sheet
 * that proves an app can beat it, and that second claim did not need a sheet to
 * stand up: it has a test of its own now, which is what an incidental proof
 * should have had all along.
 */

/**
 * The narrowest a message column may be before a diagnostic gives up on two
 * columns, which is the number help's own list uses.
 *
 * Below it, wrapping is a word per line -- and a `file:line:column:` prefix is
 * long enough that a narrow terminal reaches this often rather than as an edge
 * case.
 */
const MIN_MESSAGE = 20;

/**
 * Whitespace a message's author meant, which makes it output rather than prose.
 *
 * A newline, a run of two whitespace characters, or whitespace at the start.
 * Those are what a paragraph destroys, because it splits on `/\s+/` and drops
 * the empty pieces -- so `foo\t\tbar` was drawn `foo bar` and a leading tab
 * vanished, which is the two-space disagreement on the other whitespace
 * character.
 *
 * A *single* tab between two words deliberately does not match: a paragraph
 * renders it as one space and so would the grid, since `toDisplayText()` draws a
 * tab as a space either way. Matching it would make one ordinary tab stop a long
 * message wrapping, which trades a real cost for no gain -- what is being caught
 * is whitespace that carries information, not every tab.
 */
const VERBATIM = /\n|\s\s|^\s/;

/** A stream a report can be written to, and asked about. */
export interface ReportStream {
  readonly columns?: number;
  readonly isTTY?: boolean;
}

/** Where a report is going, and what can be read about it. */
export interface Destination {
  /**
   * The environment to detect from. Defaults to `process.env`.
   *
   * Threaded rather than left to the default because the stream is only half of
   * the answer: `FORCE_COLOR`, `NO_COLOR`, `TERM` and `COLUMNS` all outrank what
   * the stream says, which is what makes `FORCE_COLOR=3 sigil check | cat` work
   * -- and it is the only way a test can ask about a terminal, since a vitest
   * worker's stderr is a pipe with no `TERM` behind it.
   */
  readonly env?: Record<string, string | undefined>;
  /** The stream it is written to. */
  readonly stream: ReportStream;
}

/**
 * Lays a report out for the stream it is bound for.
 *
 * Both halves of "what does this look like" are asked of that destination rather
 * than of the process: see the note above about `sigil check 2>log.txt`.
 *
 * It takes a **builder** rather than a tree, because the width is the one thing
 * a report's caller and its renderer both have to know and must never disagree
 * about. A diagnostic's message column is a *declared* width -- it has to be,
 * for the reason `diagnosticRow()` records -- so the caller subtracts from the
 * width it thinks the report is being laid out in, while `renderToString()` lays
 * it out in the width this function works out. Handing the tree in meant those
 * were two computations of one number: `terminalWidth()` caps at `MAX_WIDTH`, so
 * a caller that took `stream.columns` for the width instead declared a message
 * column for a 200-column terminal inside a grid laid out for 100 -- and the
 * grid grows to its content, so what came out was a 200-column line that the
 * terminal then wrapped raggedly, with nothing truncated and nothing to say so.
 * Passing the width *to* the builder is what makes that unrepresentable rather
 * than a rule to remember.
 *
 * @param build - What to draw, given the width it will be drawn in.
 * @param to - Where it is going.
 * @returns The lines, with no trailing newline.
 */
export function render(build: (width: number) => Element, to: Destination | ReportStream): string {
  const dest = destination(to);
  // normalized the way `renderToString()` normalizes it, so that the number the
  // builder is given is the number it is laid out in rather than one rounding
  // away from it
  const width = Math.max(1, Math.floor(terminalWidth({ env: dest.env, stream: dest.stream })));

  return renderToString(build(width), {
    // the scheme comes off the destination's own environment, like the width and
    // the colour level above it rather than unlike them. `themedCascade()` falls
    // back to the process when this is undefined, which is what it always read --
    // so this changes nothing for the CLI, where they are the same object, and is
    // what makes a report's light half reachable from a test at all
    cascade: themedCascade({ colorScheme: schemeFromEnv(dest.env) }),
    colorLevel: reportLevel(dest),
    width,
  });
}

/**
 * How much colour a destination takes.
 *
 * @param to - The destination.
 * @returns Its colour level.
 */
export function reportLevel(to: Destination | ReportStream): ColorLevel {
  const dest = destination(to);

  return supportsColor({ env: dest.env, stream: dest.stream });
}

/**
 * A destination, from either spelling.
 *
 * A bare stream is the ordinary call and reads the process's environment, which
 * is what every caller in this package wants; the long form is for a caller that
 * has an environment of its own to ask about.
 *
 * @param to - What the caller passed.
 * @returns It as a destination.
 */
function destination(to: Destination | ReportStream): Destination {
  return 'stream' in to ? to : { stream: to };
}

/**
 * Every diagnostic, as a block of rows.
 *
 * One tree for the whole report rather than one per diagnostic: a report is one
 * thing, and it is one cascade and one layout pass instead of a pair per line.
 *
 * @param diagnostics - What the build found.
 * @param opts - What to write paths relative to, and how wide.
 * @returns The rows.
 */
export function diagnosticsView(
  diagnostics: readonly Diagnostic[],
  opts: { width: number }
): Element {
  return box(
    { 'flex-direction': 'column' },
    ...diagnostics.map((diagnostic) => diagnosticRow(diagnostic, opts))
  );
}

/**
 * The framework role each severity is drawn in.
 *
 * A map rather than `sigil-${severity}`, because the two vocabularies do not line
 * up: a `Severity` is `warning` and the role is `.sigil-warn`, so interpolating
 * would ask for a class no sheet defines and the label would come out unstyled
 * with nothing to say so. Which is not hypothetical -- it is how this line was
 * broken when the toolchain's own sheet went away, since every other `cli-*`
 * emission names its role as a literal and only this one was computed.
 *
 * Keyed by the union rather than by `string`, so a severity added without a role
 * is a type error here rather than an uncoloured label on somebody's screen.
 *
 * Exported for the reason `rawJsxIn()` is: this is the one `cli-*` emission whose
 * role is *computed*, so the invariant that every one of them names a role the
 * framework sheet really sets cannot be read off the source the way the other
 * eight can. Nothing outside this package can see it -- the toolchain publishes a
 * bin and nothing else -- so it costs no API to make the claim checkable.
 */
export const SEVERITY_ROLE: Record<Severity, string> = {
  error: 'sigil-error',
  warning: 'sigil-warn',
};

/**
 * One diagnostic: where it is, how much it means, and what to do about it.
 *
 * `file:line:column: severity: message` is what an editor, a terminal and a CI
 * log all already know how to read, so the shape is `formatDiagnostic()`'s and
 * only the drawing is new. What the drawing adds is the two things a string
 * cannot: the severity is coloured, and a message too long for the line wraps
 * in the column it started in rather than back at the margin -- which is the
 * hanging indent help gets from a flex row with a declared width.
 *
 * Declared, not grown into -- and *not* for the reason this used to give. A row's
 * intrinsic height was taken with every child offered the whole content box while
 * placement hands each one a share, so a message that wrapped to three lines in
 * its share measured two in the room it was offered and the row after it was
 * painted over the third. SIG-125 closed that in the engine, so no app has to write
 * this subtraction to get a correct layout any more.
 *
 * This one stays, because the declaration is doing a second job that the fix does
 * not touch: the message is built out of `nowrap` words, on purpose, so the row's
 * automatic minimum is its **widest word** -- and a report's words are mostly
 * paths. Asked for as a share it grows to that minimum, so one long path widens
 * the whole column and every other line rewraps with it. Measured, at 60 columns
 * with a 37-column path in the message: the column went from 29 to 37 and every
 * line moved. Help's own description column was tried the same way and hit the same
 * wall -- a word wider than the column grew the row past the terminal -- which is
 * what says this is a property of a row of unbreakable words rather than of either
 * consumer. A `min-width: 0` on the container gets the old output back exactly, and
 * it is a worse trade than the subtraction -- three properties for one, and the
 * property `wordsView()` exists to *not* set on its words, meaning something else
 * on their container. `room` is needed for the threshold below in any case, so
 * nothing is saved by spending it differently.
 *
 * @param diagnostic - The diagnostic.
 * @param opts - What to write paths relative to, and how wide.
 * @returns The row.
 */
function diagnosticRow(diagnostic: Diagnostic, opts: { width: number }): Element {
  const { severity } = diagnostic;
  // from `diagnosticMessage()` for the reason the location is from
  // `diagnosticLocation()`: the two forms say one thing, and neither hands a
  // terminal a control character the build was only quoting
  const message = diagnosticMessage(diagnostic);

  // the location and the severity are one unwrappable prefix, because breaking
  // inside `file:12:3` gives a location nothing can jump to. It comes from
  // `diagnosticLocation()` rather than being rebuilt here, which is what makes
  // the claim that both forms print the same location true rather than merely
  // intended -- the first version of this rebuilt it, and a tab in the path was
  // then a different location on a terminal than in a pipe
  const location = toDisplayLine(`${diagnosticLocation(diagnostic)}: `);
  const label = toDisplayLine(`${severity}: `);
  const prefix: Element[] = [
    textNode(location, { class: 'cli-location sigil-muted', 'white-space': 'nowrap' }),
    textNode(label, {
      class: `cli-${severity} ${SEVERITY_ROLE[severity]}`,
      'white-space': 'nowrap',
    }),
  ];

  // measured as it will be *drawn*, which is the rule a table cell already
  // follows: a tab measures nothing and draws a space, so measuring the raw
  // string would leave the message column a column out per tab. The location
  // cannot hold one any more -- `diagnosticLocation()` writes it as `\x09` --
  // so what this keeps is the measure-what-is-drawn habit for the prefix as a
  // whole, with `toDisplayLine()` as the other half, since a prefix two lines
  // tall would put the message beside the wrong one
  const room = opts.width - stringWidth(location) - stringWidth(label);

  // a message whose whitespace is structure is output somebody captured rather
  // than prose -- `typecheck.ts` puts a compiler's whole stdout in one when it
  // exited without saying anything parseable -- so it keeps its own spacing.
  // `nowrap` is what that takes and `normal` is not enough: `normal` honours the
  // author's newlines and then *reflows* each line, so a code line wrapped and
  // the caret under it no longer sat beneath what it pointed at -- which is the
  // opposite of printing it as it stands. Overflowing instead is the rule the
  // location prefix already follows, and the grid grows to its content, so
  // nothing is lost.
  //
  // A run of two spaces counts as well as a newline, because a paragraph splits
  // on `/\s+/`: `expected '  ' here` came out as `expected ' ' here`, so the
  // terminal disagreed with the pipe about what the message said. One rule --
  // whitespace the author put there is structure -- rather than two.
  const body = (props: { 'padding-left'?: number; width: number }): Element => {
    if (!VERBATIM.test(message)) {
      // never breaks a word, because a message embeds a path as readily as a
      // summary does -- see `wordsView()`
      return wordsView([message], { 'flex-shrink': 0, ...props });
    }

    // The width is the whole mechanism, and it is worth saying which property is
    // doing the work: a `text` at `white-space: normal` keeps the author's
    // newlines and the spaces inside each line, and the only thing it does wrong
    // is *reflow* a line too long for its box. Give the box the content's own
    // width and there is no such line, so nothing reflows -- which is help's rule
    // for a label too wide for its column, reached from the other side. A
    // `white-space: nowrap` here would be a property that does nothing, since
    // nothing can exceed its box; it was in the first version of this, and
    // removing it changed no output at any width, which is how it was found.
    //
    // Getting the width wrong is the trap rather than the wrapping:
    // `text-overflow` bites on a line wider than the box it was given, so a
    // declared column narrower than the content silently *cut* the dump -- a code
    // line came out as `const x = "hello h` with the rest gone. Overflowing costs
    // nothing, because the grid grows to its content. Measured as it will be
    // drawn, for the reason the prefix is
    const natural = Math.max(
      ...toDisplayText(message)
        .split('\n')
        .map((line) => stringWidth(line))
    );

    // the padding is *inside* the width, because `box-sizing` starts at
    // `border-box` -- so a width of exactly `natural` leaves the content two
    // columns short in the stacked case and cuts the end off each line. That is
    // the border-box rule this repo already records for a themed table cell, met
    // from the other side
    const pad = props['padding-left'] ?? 0;

    return textNode(message, {
      'flex-shrink': 0,
      ...props,
      width: Math.max(props.width, natural + pad),
    });
  };

  // not enough room left to read as prose: the location takes the line and the
  // message is indented under it, which is what help's list does at the same
  // threshold and for the same reason
  if (room < MIN_MESSAGE) {
    return box(
      { 'align-items': 'flex-start', 'flex-direction': 'column' },
      box({ 'flex-direction': 'row' }, ...prefix),
      body({ 'padding-left': 2, width: Math.max(3, opts.width) })
    );
  }

  return box(
    { 'align-items': 'flex-start', 'flex-direction': 'row' },
    ...prefix,
    body({ width: room })
  );
}

/**
 * The line that says what was read and how it went.
 *
 * Runs rather than a string carrying its own escapes, which is the rule help's
 * parentheticals already follow: a cell grid has nowhere to put a sequence that
 * arrived inside a string, and the painter strips them. So the app is bold, the
 * entry it was read from is dim, and the verdict is coloured by what it says.
 *
 * A wrapping row of `nowrap` words rather than `paragraph()`, and the difference
 * is one property with one consequence. `paragraph()` gives each word
 * `min-width: 0` **on purpose**, so that a word too long for the line is broken
 * rather than left to run off the edge -- that is what `wrap()` does with one, and
 * a paragraph disagreeing with the wrapper is a help screen wider than the
 * terminal. It is the wrong answer for a summary, because every summary here ends
 * in a path: at 80 columns a long one came out as
 * `.../packages/cli/t` / `est/fixtures/app,`, broken mid-token. AGENTS.md already
 * says a path is not prose and that wrapping one breaks the thing somebody copies
 * -- that sentence was written for `sigil add`'s file list and covers this.
 *
 * So each word keeps its automatic minimum, which for a one-word text is the
 * whole of it: the row wraps *between* words and never inside one, and a word
 * longer than the terminal overflows the way the location prefix and help's own
 * labels do. The grid grows to its content, so nothing is lost either way -- what
 * changes is whether the path on screen is still one token.
 *
 * @param runs - The runs, in order.
 * @param width - How wide to wrap at.
 * @returns The line.
 */
export function summaryView(runs: readonly (TextRun | string)[], width: number): Element {
  return wordsView(runs, { width });
}

/**
 * Prose that wraps between its words and never inside one.
 *
 * Every prose path in a report goes through this rather than through
 * `paragraph()`, and the difference is one property with one consequence.
 * `paragraph()` gives each word `min-width: 0` **on purpose**, so a word too long
 * for the line is broken rather than left to run off the edge -- that is what
 * `wrap()` does, and a paragraph disagreeing with the wrapper is a help screen
 * wider than the terminal.
 *
 * It is the wrong answer for everything here, because a report's words are mostly
 * paths. A summary ends in one; a *message* embeds one -- the `baseDir` warning
 * names the directory each side would resolve against, and at 80 columns that came
 * out as `.../test/fixture` then `s/typecheck/broken`, broken mid-token in the one
 * sentence whose whole job is to tell somebody which directory. This file already
 * says a path is not prose and that wrapping one breaks the thing somebody copies.
 * Fixing it for the summary and not for the message was half a fix, and the half
 * that was left is the one a user reads first.
 *
 * So each word keeps its automatic minimum, which for a one-word text is the whole
 * of it: the row wraps between words, never inside one, and a word longer than the
 * terminal overflows the way the location prefix and help's own labels do. The grid
 * grows to its content, so nothing is lost either way -- what changes is whether
 * the path on screen is still one token.
 *
 * @param runs - The runs, in order.
 * @param props - The width, and any indent.
 * @returns The row.
 */
function wordsView(
  runs: readonly (TextRun | string)[],
  props: { 'flex-shrink'?: number; 'padding-left'?: number; width: number }
): Element {
  const words: Element[] = [];

  for (const run of runs) {
    const { class: classes, text } =
      typeof run === 'string' ? { class: undefined, text: run } : run;

    // split on whitespace for the reason `paragraph()` did: a run is prose, and
    // the gap between two words on a line is the row's own `column-gap`
    for (const word of text.split(/\s+/)) {
      if (word !== '') {
        words.push(textNode(word, { class: classes, 'white-space': 'nowrap' }));
      }
    }
  }

  return box({ 'column-gap': 1, 'flex-direction': 'row', 'flex-wrap': 'wrap', ...props }, ...words);
}

/**
 * Whether a destination is a terminal to lay a report out for.
 *
 * The one question behind the two forms. Not the colour level, which answers
 * something else: `NO_COLOR` on a real terminal means "no colour", not "no
 * layout", and a report that unwrapped itself over it would be reading one
 * setting as though it were another.
 *
 * @param to - The destination.
 * @returns Whether it is a terminal.
 */
function isTerminal(to: Destination | ReportStream): boolean {
  return destination(to).stream.isTTY === true;
}

/**
 * Whether this run was asked to say nothing while it works.
 *
 * The toolchain is the acceptance test for the line this axis is drawn along:
 * **a result is not a progress report.** `sigil check`'s diagnostics are the
 * answer to the question it was asked, so they survive quiet; its summary line
 * is a report about work done, so it does not.
 *
 * The **request** rather than `resolveOutput()`, and that is a correction rather
 * than a shortcut: a report is text whichever of `live` and `reduce` it is, so
 * the only one of the three answers that means anything here is `quiet` -- and
 * the only source that produces `quiet` for a caller with no mount of its own is
 * the request. Passing a destination made the fold's other two sources look as
 * though they could matter, and `should answer quiet only where something asked`
 * pins that **the motion sources** cannot: it walks every screen, preference and
 * `SIGIL_REDUCED_MOTION` the fold reads and never answers `quiet`. A source added
 * above the request that read some *other* variable would pass that loop
 * untouched, so it would need a pin of its own -- which is the honest statement
 * rather than the one this sentence made. Either way, in one process either every
 * report stream is quiet or none is. There is no `MountOptions.quiet` equivalent here, which is right --
 * a report is nobody's progress but the command's.
 *
 * Exported because two of the toolchain's own commands draw without going
 * through either writer -- `sigil build` prints two tables of what it produced,
 * which is the summary's own subject at greater length -- and a second reader of
 * the axis inside one package is the drift this whole ticket is about. This is
 * the toolchain's one reader.
 *
 * @returns Whether to write nothing.
 */
export function isQuiet(): boolean {
  return getQuiet() === true;
}

/**
 * Writes every diagnostic to a stream, in the form that stream wants.
 *
 * @param diagnostics - What the build found.
 * @param opts - What to write paths relative to, and where to write.
 */
export function writeDiagnostics(
  diagnostics: readonly Diagnostic[],
  opts: { relativeTo?: (file: string) => string; stream: ReportStream & { write(s: string): void } }
): void {
  if (!diagnostics.length) {
    // nothing at all rather than a blank line: `renderToString()` is never less
    // than one row, so rendering an empty report writes one empty line
    return;
  }

  const { relativeTo, stream } = opts;
  // applied here and nowhere else, so both forms are handed the same diagnostic
  // and `diagnosticLocation()` is the only thing that formats a location
  const shown = relativeTo
    ? diagnostics.map((d) => ({ ...d, file: relativeTo(d.file) }))
    : diagnostics;

  if (!isTerminal(stream)) {
    writeTo(stream, `${shown.map((d) => formatDiagnostic(d)).join('\n')}\n`);
    return;
  }

  writeTo(stream, `${render((width) => diagnosticsView(shown, { width }), stream)}\n`);
}

/**
 * Writes a summary to a stream, in the form that stream wants.
 *
 * The plain form is the runs joined by a space, which is what they read as with
 * the styling taken off -- so a summary is the same words either way and only a
 * pipe is spared the wrap.
 *
 * Every run is escaped here, which makes this the sink for a summary the way
 * `diagnosticLocation()` and `diagnosticMessage()` are for a diagnostic
 * (SIG-457). A summary leads with the app's name and entry and ends in a path
 * the app chose, and the plain form printed them as they stood: a manifest
 * named `n<ESC>]0;PWN<BEL>d` retitled the reader's window from every successful
 * piped `sigil build`, `check`, `package` and `reference`, and one holding a
 * newline printed a line of its own. `escapeControls()` rather than
 * `escapeMessage()`, because a run is a word of one line and has no line break
 * of its own to keep. Both forms are handed the escaped runs, so a terminal
 * shows `\x1B` where the canvas would otherwise have dropped the character, and
 * the two still say one thing. A run a producer already escaped -- the
 * `Not type-checked` note -- passes through unchanged.
 *
 * @param runs - What the line says.
 * @param stream - Where to write it.
 */
export function writeSummary(
  runs: readonly (TextRun | string)[],
  stream: ReportStream & { write(s: string): void }
): void {
  if (isQuiet()) {
    // a summary is a report about work done, which is what quiet is for
    return;
  }

  const shown = runs.map((run) =>
    typeof run === 'string' ? escapeControls(run) : { ...run, text: escapeControls(run.text) }
  );

  writeTo(
    stream,
    `\n${isTerminal(stream) ? render((width) => summaryView(shown, width), stream) : plainText(shown)}\n`
  );
}

/**
 * What runs say with the styling taken off: the words, joined by a space.
 *
 * The plain form of a summary and a note, and what a report puts in its `notes`
 * (SIG-1286) -- so the two say the same words and a format carries what a
 * terminal draws. Not escaped: `writeSummary()` escapes before it asks, and a
 * JSON string escapes a control character itself.
 *
 * @param runs - What the line says.
 * @returns The words.
 */
export function plainText(runs: readonly (TextRun | string)[]): string {
  return runs.map((run) => (typeof run === 'string' ? run : run.text)).join(' ');
}

/**
 * Writes a block of prose, wrapped to the destination.
 *
 * Prose, unlike a diagnostic or a summary, is wrapped **whatever** the
 * destination is, and the difference is what the text is *for*. A diagnostic is
 * a record: something greps it, something jumps to it, and a wrap through the
 * middle of a message breaks both -- so off a terminal it stays on one line. A
 * note is a paragraph somebody reads, and `sigil add | less` is still somebody
 * reading it, so the answer there is the fallback width rather than one endless
 * line. This is what the hand-wrapped strings it replaced were reaching for and
 * could not have: they were broken at about seventy columns once, by hand, which
 * is ragged at forty and needlessly narrow at two hundred.
 *
 * @param runs - The prose, as runs.
 * @param stream - Where to write it.
 */
export function writeNote(
  runs: readonly (TextRun | string)[],
  stream: ReportStream & { write(s: string): void }
): void {
  if (isQuiet()) {
    // prose about what happened, which is the clearest case of all: a script
    // that asked for no progress did not ask for an essay either
    return;
  }

  writeTo(stream, `${render((width) => summaryView(runs, width), stream)}\n`);
}
