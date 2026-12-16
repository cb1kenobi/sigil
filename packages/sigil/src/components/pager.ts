/**
 * A pager: a long document in a window, with line numbers, `/` search and the
 * keys `less` taught everybody.
 *
 * `ScrollBox` is the scrolling half -- the clip, the scrollbar, the wheel, the
 * windowing that makes ten thousand lines cost what twenty do -- and this is the
 * half a *document* adds on top of it: a keymap, a gutter, and a search whose
 * matches are drawn where they are.
 *
 * ```js
 * import { createPager, page } from '@ttylabs/sigil/components/pager';
 *
 * // the whole screen, until `q`
 * await page(readFileSync('CHANGELOG.md', 'utf8'), { lineNumbers: true });
 *
 * // or an element, in a tree an app already has
 * const pager = createPager({ content: text, props: { height: 20 } });
 * pager.describe(input); // so a key-help footer can list its keys
 * ```
 *
 * ## Its own component, over a scroll box
 *
 * Not props on `ScrollBox`, because the two hold different things. A scroll box
 * holds **no state** -- that is its first recorded decision -- and holds any
 * element at all; a pager holds a query, its matches, which one is current and
 * whether a search is being typed, and what it holds is **text**, which is the
 * only thing a search can be run over. Putting a search on `ScrollBox` would make
 * it a text component with a state, and putting `space`, `b`, `d` and `u` on it
 * would make every scroll box with a text field inside it eat the letters the
 * field was waiting for. So this is a component that builds one, the way
 * `selectRow()` builds on `table()`'s pieces.
 *
 * ## Soft wrap by default, at the column rather than the word
 *
 * A line wider than the window is folded onto the rows under it, which is what
 * `less` does unless asked not to -- and the fold is at the **column**, not at a
 * space. `wrap()` breaks prose at words and drops the whitespace it breaks at,
 * which is right for a help screen and wrong here: a pager shows every character
 * of the file, in order, and a match maps to a row by arithmetic only when no
 * character was moved or dropped. `wrap: false` is the other answer -- one row per
 * line, cut at the window's edge, with Left and Right shifting the view by half a
 * window -- for a log or a table where a folded row breaks the columns.
 *
 * ## A document that grows
 *
 * `append()` adds lines, `tail` follows the newest, `&` shows only the lines that
 * match, `lineClass` draws a line in a role, and `maxLines` drops the oldest -- a
 * log, held as a pager rather than as a list:
 *
 * ```js
 * const log = createPager({
 *   content: [],
 *   lineClass: (line) => (/\bERROR\b/.test(line) ? 'sigil-error' : undefined),
 *   maxLines: 100_000,
 *   tail: true,
 *   wrap: false,
 * });
 * stream.on('line', (line) => log.append(line));
 * ```
 *
 * A stream that hands over chunks is `write()`'s: the part of a line that has arrived
 * is drawn as the last line and replaced as the rest comes, so nothing has to hold
 * it until the newline.
 *
 * Every one of them does its work for the lines that arrived rather than for the
 * ones already held -- the fold, the filter and an active search are each extended,
 * not redone -- which is what makes a pager over a million-line log answer in the
 * time one over a hundred does.
 */

import { strip } from '../ansi/index.js';
import { createFullscreenCanvas } from '../canvas/index.js';
import {
  box,
  type Element,
  type ElementPropsWithout,
  text,
  toDisplayText,
} from '../element/index.js';
import { __ } from '../i18n/index.js';
import {
  canReadKeys,
  createInput,
  hiddenBySheet,
  type InputRouter,
  type InputStream,
  isAbort,
  type KeyEvent,
} from '../input/index.js';
import { writeTo } from '../output.js';
import { createEffect, render, type Renderer } from '../renderer/index.js';
import { State, untrack } from '../signals/index.js';
import { type Terminal, terminal as defaultTerminal } from '../terminal/index.js';
import { type StyledOptions, themedCascade } from '../theme/index.js';
import { errorMessage } from '../util/error-message.js';
import { escapeRegExp } from '../util/escape-regexp.js';
import { graphemes, graphemeWidth, stringWidth } from '../width/index.js';
import { colorLevelOf } from './color-level.js';
import { refuseOwnedHooks } from './owned-hooks.js';
import { ScrollBox, scrollControl, type ScrollControl } from './scroll-box.js';

/** How a query is read. */
export type PagerSearchMode = 'literal' | 'regex';

export interface PagerOptions {
  /**
   * A line that may be shown: `false` hides it, wherever the `&` filter would have
   * kept it. Asked once for every line, when it arrives and again whenever
   * `pager.accept()` changes the test, so it is a function of the line and not of
   * anything that moves.
   *
   * What a view's own filter -- a level, a source -- is, as opposed to the one the
   * reader types with `&`, which is a query. Both apply. `index` is the line's
   * place in the document: counted from the first line **ever** added, so it does
   * not move when `maxLines` drops the oldest, and it is the number the gutter
   * shows.
   */
  accept?: (line: string, index: number) => boolean;
  /**
   * The document: one string, split on its newlines, or the lines themselves.
   *
   * Escape sequences are **stripped**, so coloured output can be paged without its
   * SGR showing as `[31m` -- and without its colour, which is the cost: carrying
   * an input's own styling through means turning SGR into styled runs, which is a
   * second renderer for one component. A line's colour is {@link lineClass}'s.
   * A tab goes to the next stop of eight, as a terminal draws it, and every other
   * control character is dropped, as a `text` element drops it.
   *
   * What the document starts as. `pager.append()` adds to it, and an empty array
   * is a document with no line in it yet.
   */
  content: string | readonly string[];
  /**
   * A cursor: one line the reader has chosen, drawn reversed, which the arrows and `j` and
   * `k` move and the app can read -- for an app that opens, copies or inspects the line
   * under it. Off by default, and a pager without one is the pager it always was.
   *
   * `true` makes the pager's own `State`; a `State` you pass is that one, written as
   * the reader moves it and heard when you write it, the way `tail` is. Its value is
   * the line's place in the document, counted from the first line **ever** added -- the
   * `index` that `lineClass` and `accept` are given, and the gutter's number less one
   * -- so it does not move when `maxLines` drops the oldest, and `undefined` is a
   * document with no line shown. `pager.lineAt()` reads the text.
   *
   * With a cursor the arrows, `j` and `k` move it a line and the window follows it, and
   * Enter is **not** claimed, so it is the app's to act on the line. `g`, `G`, Home and End
   * put it on the first and the last line shown; the paging keys and the wheel move the
   * window, and the cursor stays on screen. A search and a mark put it on the line they
   * land on. A cursor is a line of the document, so an append, a filter and a refold
   * leave it where it was, a line a filter hides hands it to the next one shown, and a
   * line `maxLines` dropped hands it to the oldest one held.
   *
   * **While the pager is following, the cursor is the newest line shown**, and a cursor
   * moved off the newest line pauses the follow, as scrolling up does; `j` back onto it
   * and `G` resume it. The status line says `line 40 of 500`.
   */
  cursor?: boolean | State<number | undefined>;
  /**
   * A class for a whole line, which is how a line is drawn in a colour: a role
   * such as `sigil-error`, so a theme recolours it, rather than the colour the
   * input carried -- that is what {@link PagerOptions.content} says is stripped.
   *
   * Asked **once**, when the line arrives, with the line as drawn (escape sequences
   * already gone) and its index in the document; a class that has to change is a
   * new line. It goes on the row's box, so every piece of the row inherits it, the
   * gutter excepted, which is always muted. A folded line carries it on every row.
   */
  lineClass?: (line: string, index: number) => string | undefined;
  /** Number each line in a gutter on the left. Defaults to `false`. */
  lineNumbers?: boolean;
  /**
   * The most lines held. Past it the **oldest** go, as `append()` adds, which is
   * what a log that runs for a week needs and what makes it a window over the
   * newest rather than a leak.
   *
   * The gutter goes on counting from the first line ever added, a search keeps the
   * matches that are still held, and a reader who has scrolled back stays on the
   * text they were reading rather than on a row number. Unset, nothing is dropped.
   */
  maxLines?: number;
  /**
   * Called on `q`. Without one, `q` is not claimed and reaches whatever is
   * around the pager, which is what an element in a bigger app wants.
   */
  onQuit?: () => void;
  /** The host's own props: the height it is given, a border, a class. */
  props?: ElementPropsWithout<'onKey'>;
  /** Whether to draw a scrollbar. Defaults to `true`. */
  scrollbar?: boolean;
  /**
   * How a query is read, by `/` and by `&`. Defaults to `'literal'`.
   *
   * `'regex'` reads it as a JavaScript regular expression with the `u` flag. A
   * pattern that does not compile is reported on the status line rather than
   * thrown, and a zero-length match counts **once per line** and only on a line
   * with no other match -- so `^$` steps through the blank lines, the way it does
   * in `less`, and `a*` does not step through every column of every line.
   */
  search?: PagerSearchMode;
  /**
   * Stay on the newest line, the way `tail -f` does: `true` follows from the start,
   * and a `State` is whether the pager is following now.
   *
   * It is `ScrollBox`'s `tail`, with the same rules: while the view is at the end,
   * lines that `append()` adds keep the end in view; scrolling up -- a key, the
   * wheel, the thumb -- stops following, and reaching the end again resumes. `F`
   * toggles it, and the status line says `following` or `paused`. A `State` is
   * written as the reader scrolls, so an app that shows its own label hands one
   * over; writing `true` goes to the end and follows.
   */
  tail?: boolean | State<boolean>;
  /**
   * Fold a line wider than the window onto the rows below it. Defaults to `true`.
   *
   * `false` gives one row per line, cut at the window's edge, and Left and Right
   * move the view sideways by half a window.
   */
  wrap?: boolean;
}

/** One match: a line and the code-unit range on it. */
export interface PagerMatch {
  /** End of the match, exclusive. Equal to `start` for a zero-length match. */
  readonly end: number;
  /** Zero-based line. */
  readonly line: number;
  readonly start: number;
}

/** What a search found, or why it could not run. */
export interface PagerSearchResult {
  /** The pattern's own complaint, for a regular expression that did not compile. */
  readonly error?: string;
  /** In document order. */
  readonly matches: readonly PagerMatch[];
  /** Whether the search stopped at `MAX_MATCHES` rather than at the end. */
  readonly truncated: boolean;
}

/** What `createPager()` returns. */
export interface Pager {
  /**
   * Changes which lines may be shown, which is the `accept` option said again.
   *
   * @param test - What a line must pass, or `undefined` to show every line.
   * @returns How many lines are shown.
   */
  accept(test: ((line: string, index: number) => boolean) | undefined): number;
  /**
   * Adds lines to the end of the document.
   *
   * What a log is: the pager is a view over lines that go on arriving. The new
   * lines are folded, filtered and searched without touching the old ones, so what
   * an append costs is the lines it adds -- plus, past `maxLines`, a pass over the
   * rows to drop the oldest. While `tail` says the pager is following, the end
   * stays in view; otherwise the reader's place does not move, which is the whole
   * of what pausing is.
   *
   * @param lines - Whole lines, in the form `content` takes: one string split on
   *   its newlines, or the lines themselves. An empty string adds nothing. A string
   *   with no newline at its end is a whole line, not the start of one: text that
   *   arrives in chunks is {@link Pager.write}'s. Where a line from `write()` is
   *   still open, the first line added closes it as it stands.
   */
  append(lines: string | readonly string[]): void;
  /**
   * The line the cursor is on, as its place in the document: counted from the first line
   * **ever** added, so it is what `lineClass` and `accept` were given for it and the
   * gutter's number less one, and it does not move when `maxLines` drops the oldest.
   * `undefined` without the `cursor` option, and while no line is shown.
   */
  readonly cursor: number | undefined;
  /** Which match is current, zero-based, or `undefined` before a search lands on one. */
  readonly current: number | undefined;
  /**
   * Lists the pager's keys on a router, for a key-help footer.
   *
   * Scoped to the pager, so they are listed while it or something inside it holds
   * the focus, which is when they work. `q` is listed only where there is an
   * `onQuit` for it to call.
   *
   * @param router - The router whose `bindings()` the footer reads.
   * @param help - A group to list them under, for an expanded footer.
   * @returns A disposer that takes them back off.
   */
  describe(router: InputRouter, help?: { group?: string }): () => void;
  /** The element, which is the thing to put in a tree. */
  readonly element: Element;
  /** The pattern's complaint, where the last query did not compile. */
  readonly error: string | undefined;
  /**
   * Shows only the lines that match, which is `&` in `less`.
   *
   * A view over the document and not an edit of it: the gutter keeps the lines'
   * own numbers, a search looks only at the lines shown, and clearing the filter
   * brings every line back. Read the way a search query is, so literal and smart
   * case unless `search` says `'regex'`. A pattern that does not compile is
   * reported in {@link Pager.filterError} and leaves the filter that was in force
   * where it was.
   *
   * A leading `!` hides the lines that match instead, which is `&!pattern` in `less`;
   * a pattern that begins with one is written `\!`. A `!` alone clears the filter.
   *
   * @param query - What a line must contain, or must not with a leading `!`. An empty
   *   one clears the filter.
   * @returns How many lines are shown.
   */
  filter(query: string): number;
  /** The complaint of the last filter that did not compile, until one does. */
  readonly filterError: string | undefined;
  /** The query lines are being filtered by, or `undefined` for no filter. */
  readonly filterQuery: string | undefined;
  /** Whether the pager is following the newest line. Always `false` without `tail`. */
  readonly following: boolean;
  /**
   * The text of a line, as it is drawn: escape sequences stripped and tabs expanded.
   *
   * What an app acts on once `cursor` says which line: `pager.lineAt(pager.cursor)`.
   *
   * @param index - The line's place in the document, as `cursor` counts it.
   * @returns The line, or `undefined` for one `maxLines` dropped or that was never added.
   */
  lineAt(index: number): string | undefined;
  /** How many lines the pager holds, shown or not. */
  readonly lineCount: number;
  /** How many matches the last search found. */
  readonly matchCount: number;
  /**
   * Moves to the next match and scrolls it into view.
   *
   * The match after the current one while the current one is on screen, and
   * otherwise the first one below the top of the window -- so `n` after paging
   * away finds the next match from where the reader *is*, which is what `less`
   * does, rather than dragging them back to where they last searched.
   *
   * @returns Whether there was a match to move to.
   */
  next(): boolean;
  /**
   * Moves to the previous match: the one before the current one while it is on
   * screen, otherwise the last one above the top of the window.
   *
   * @returns Whether there was a match to move to.
   */
  previous(): boolean;
  /** The query the matches are for, or `undefined` before a search or after `clear()`. */
  readonly query: string | undefined;
  /**
   * Searches, highlights every match, and moves to the first one at or below the
   * top of the window.
   *
   * @param query - What to look for. An empty one clears the search.
   * @returns How many matches there are.
   */
  search(query: string): number;
  /** How many lines are shown: `lineCount`, less what a filter hides. */
  readonly shownCount: number;
  /** Clears the search and its highlights. */
  clear(): void;
  /**
   * Adds text as it arrives, which may end in the middle of a line.
   *
   * What a stream hands over: a chunk is split on its newlines, every line a newline
   * ended is whole, and what follows the last one is **open** -- drawn as the last
   * line now, and replaced as more of it arrives, until a newline closes it. So a
   * writer caught half way through a line is shown as far as it got, and the line is
   * one line the whole way: the same index in `lineClass`, `accept` and the gutter, the
   * same place in a mark, one line in the count.
   *
   * Only the open line is read again. It is folded, run through `accept` and the `&`
   * filter, asked of `lineClass` and searched afresh each time it changes, since what
   * a filter, a class or a search says of `ERR` is not what it says of `ERROR`; the
   * lines before it are not touched, which is what `append()` already promises. What that
   * costs is the open line's length, once per chunk, so a single line of megabytes written
   * in small chunks is quadratic: a stream with no newlines is better written whole. An
   * escape sequence cut between two chunks is stripped as far as it got, as `strip()` does
   * for one that never ends, so it is never on the screen as `[3`.
   * Where a search has stopped at `MAX_MATCHES` the open line is part of what was
   * counted only if it fell before the stop.
   *
   * `append()` adds whole lines and closes an open one first, so the two mix: a
   * writer that sends chunks and one that sends lines can share a pager.
   *
   * @param chunk - Raw text: any number of lines and a part of one. An empty string
   *   changes nothing. `\r\n` is one break, and a `\r` at the very end of a chunk is
   *   not text: it is the first half of a break the next chunk may finish.
   */
  write(chunk: string): void;
}

/**
 * The most matches one search collects.
 *
 * A bound on memory rather than on time: `.` against a large file is a match per
 * character, and a pager that stopped responding to build a list nobody will step
 * through to the end of has answered the wrong question. The status line says the
 * count is a floor.
 */
export const MAX_MATCHES = 100_000;

/** The indexes from `start` to the end of a list of them, without copying the list. */
function* listFrom(list: readonly number[], start: number): Generator<number> {
  for (let i = start; i < list.length; i++) {
    yield list[i] as number;
  }
}

/** The numbers from `start` up to, not including, `end`. */
function* upFrom(start: number, end: number): Generator<number> {
  for (let i = start; i < end; i++) {
    yield i;
  }
}

/** What a row of the cursor's line carries, beside what `lineClass` gave it. */
const CURSOR = ['sigil-pager-cursor', 'is-current', 'sigil-focus'];

/** A tab stop, which is what a terminal draws a tab to. */
const TAB = 8;

/** Lines that need no grapheme segmentation: printable ASCII and nothing else. */
const PLAIN = /^[\u0020-\u007e]*$/;

/**
 * Turns a document into the lines a pager draws.
 *
 * One trailing newline is a terminator rather than an empty last line, which is
 * how a file ends and how `less` reads one. `\r\n` is one break. What is left of
 * each line is drawable: escape sequences stripped, tabs expanded to the next
 * stop of eight, and every other control character dropped by the same rule a
 * `text` element applies.
 *
 * @param content - The document.
 * @returns One string per line.
 */
export function pagerLines(content: string | readonly string[]): string[] {
  let lines: readonly string[];
  if (typeof content === 'string') {
    const split = content.split(/\r?\n/);
    if (split.length > 1 && split.at(-1) === '') {
      split.pop();
    }
    lines = split;
  } else {
    lines = content;
  }
  return lines.map((line) => toDisplayText(expandTabs(strip(String(line)))));
}

/**
 * Expands each tab to the next multiple of eight columns.
 *
 * Measured in columns rather than characters, so a tab after a wide character
 * lands where a terminal would put it.
 *
 * @param line - One line, with no escape sequences left in it.
 * @returns The line with spaces where the tabs were.
 */
function expandTabs(line: string): string {
  if (!line.includes('\t')) {
    return line;
  }
  let out = '';
  let column = 0;
  for (const cluster of graphemes(line)) {
    if (cluster === '\t') {
      const pad = TAB - (column % TAB);
      out += ' '.repeat(pad);
      column += pad;
    } else {
      out += cluster;
      column += graphemeWidth(cluster);
    }
  }
  return out;
}

/**
 * Where a line folds at a width, as code-unit ranges.
 *
 * At the **column**, by grapheme cluster, so every character of the line is on
 * some row and in order -- which is what lets a match find its row by offset. A
 * wide character that would straddle the edge goes to the next row whole, and
 * one wider than the whole width has a row to itself and is clipped there, which
 * is what a terminal does with it too.
 *
 * @param line - One drawable line.
 * @param width - Columns per row. Anything below one is no fold at all.
 * @returns At least one range, and exactly one for an empty line.
 */
export function softWrap(line: string, width: number): Array<[number, number]> {
  const cols = Math.trunc(width);
  if (line === '' || !(cols >= 1)) {
    return [[0, line.length]];
  }
  const rows: Array<[number, number]> = [];
  if (PLAIN.test(line)) {
    for (let at = 0; at < line.length; at += cols) {
      rows.push([at, Math.min(line.length, at + cols)]);
    }
    return rows;
  }

  let start = 0;
  let offset = 0;
  let used = 0;
  for (const cluster of graphemes(line)) {
    const w = graphemeWidth(cluster);
    if (used > 0 && used + w > cols) {
      rows.push([start, offset]);
      start = offset;
      used = 0;
    }
    used += w;
    offset += cluster.length;
  }
  rows.push([start, offset]);
  return rows;
}

/**
 * The regular expression a query is read as, which is the whole of the pager's
 * reading of one: literal unless `mode` is `'regex'`, and smart case -- a query
 * with no capital letter matches either case, and an escape such as `\S` in a
 * regular expression is not a capital somebody typed. {@link searchLines} says why
 * each of those is the rule.
 *
 * Published for a view that searches or filters lines the pager does not hold --
 * a log that is still growing, a list of them -- so that it reads a query exactly
 * as the pager does rather than by a second rule that could drift from this one.
 * The flags are `gu`, and `i` where the query has no capital: `String.search()`
 * and `matchAll()` are the readers that ignore the global flag's `lastIndex`,
 * which `test()` does not. An empty query matches everywhere, at no width; the
 * pager treats one as no search at all, which is the caller's to decide.
 *
 * @param query - What was typed.
 * @param mode - `'literal'` or `'regex'`. Defaults to `'literal'`.
 * @returns The pattern.
 * @throws {SyntaxError} For a `'regex'` query that does not compile, with the
 *   engine's own complaint as the message.
 */
export function searchPattern(query: string, mode: PagerSearchMode = 'literal'): RegExp {
  const regex = mode === 'regex';
  const asked = regex ? query.replaceAll(/\\./gu, '') : query;
  const flags = `gu${asked === asked.toLowerCase() ? 'i' : ''}`;
  const source = regex ? query : escapeRegExp(query);
  return new RegExp(source, flags);
}

/**
 * Searches every line, and never throws.
 *
 * **Smart case**: a query with no capital letter in it matches either case, and
 * one with a capital matches exactly -- what `rg -S` and Vim's `smartcase` do, and
 * the reading that makes the common query (lower case, typed fast) find what the
 * reader meant. In a regular expression an escape such as `\S` or `\W` is not a
 * capital letter somebody typed, so escapes are skipped when asking.
 *
 * Literal by default, because what a reader types into a pager is usually text --
 * a function name, a path, a version -- and `.`, `(` and `[` are in all three. A
 * regular expression is an option the app turns on, and it is the app's to turn
 * on because the hazard it brings is real: a pattern that backtracks
 * catastrophically runs on this thread, and no JavaScript engine can interrupt a
 * match once it has started. What is bounded here is everything else -- a pattern
 * that does not compile is reported rather than thrown, an engine error mid-match
 * (a pattern that recurses past the stack) is caught and reported the same way, a
 * zero-length match cannot loop because `matchAll()` advances past one itself, and
 * the number of matches stops at `MAX_MATCHES`.
 *
 * @param lines - What `pagerLines()` produced.
 * @param query - What to look for.
 * @param mode - `'literal'` or `'regex'`.
 * @returns The matches in document order, or the error.
 */
export function searchLines(
  lines: readonly string[],
  query: string,
  mode: PagerSearchMode = 'literal'
): PagerSearchResult {
  if (query === '') {
    return { matches: [], truncated: false };
  }

  let pattern: RegExp;
  try {
    pattern = searchPattern(query, mode);
  } catch (error) {
    return { error: (error as Error).message, matches: [], truncated: false };
  }

  const matches: PagerMatch[] = [];
  try {
    const truncated = scanLines(pattern, lines, lines.keys(), matches);
    return { matches, truncated };
  } catch (error) {
    // an engine error mid-match -- a pattern nested deeply enough to recurse
    // past the stack -- is the pattern's failure, so it is reported the way one
    // that did not compile is, rather than taking the pager down with it
    return { error: (error as Error).message, matches: [], truncated: false };
  }
}

/**
 * Collects a pattern's matches over some of the lines, onto the end of a list.
 *
 * What `searchLines()` runs over every line and a pager runs over the lines it
 * shows, and over the ones an `append()` brought, so that a search is extended
 * rather than done again: one reading of the zero-length rule and one of the cap
 * for all three. Throws what the engine throws, which is the caller's to report.
 *
 * @param pattern - What `searchPattern()` made.
 * @param lines - The document.
 * @param which - The indexes to look at, in order.
 * @param matches - Where they are added. Its length counts against `MAX_MATCHES`.
 * @param after - The last match already collected, where this continues a search that
 *   stopped at `MAX_MATCHES`: what is on its line at or before it is read and not added
 *   again, so a line the cap fell in the middle of is neither lost from nor doubled in
 *   the count.
 * @returns Whether it stopped at `MAX_MATCHES` rather than at the end.
 */
function scanLines(
  pattern: RegExp,
  lines: readonly string[],
  which: Iterable<number>,
  matches: PagerMatch[],
  after?: PagerMatch
): boolean {
  for (const line of which) {
    if (matches.length >= MAX_MATCHES) {
      return true;
    }
    // what was collected of this line on the pass before, which is nothing for every
    // line but the one the last pass stopped on
    const floor = after?.line === line ? after.start : -1;
    let empty: number | undefined;
    let found = false;
    for (const match of (lines[line] ?? '').matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (end === start) {
        empty ??= start;
        continue;
      }
      found = true;
      if (start <= floor) {
        continue;
      }
      matches.push({ end, line, start });
      if (matches.length >= MAX_MATCHES) {
        return true;
      }
    }
    if (!found && empty !== undefined && empty > floor) {
      matches.push({ end: empty, line, start: empty });
      if (matches.length >= MAX_MATCHES) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Widens a range so that neither end falls inside a grapheme cluster.
 *
 * A match of `e` in a decomposed `é` ends between the base and its accent, and a
 * `text` element holding a lone combining mark measures zero columns and is not
 * drawn -- so the highlight would eat the accent. The rule `highlightRuns()`
 * already keeps for a fuzzy match.
 *
 * @param line - The line.
 * @param start - The range's start.
 * @param end - The range's end.
 * @returns The range, on cluster boundaries.
 */
function snapToClusters(line: string, start: number, end: number): [number, number] {
  if (PLAIN.test(line)) {
    return [start, end];
  }
  let a = start;
  let b = end;
  let offset = 0;
  for (const cluster of graphemes(line)) {
    const next = offset + cluster.length;
    if (offset < start && start < next) {
      a = offset;
    }
    if (offset < end && end < next) {
      b = next;
    }
    offset = next;
  }
  return [a, b];
}

/**
 * The code-unit range of a line that falls between two columns.
 *
 * For `wrap: false`, where the view starts some columns in. A wide character cut
 * by the left edge is replaced by the blanks it would have covered, so everything
 * after it stays in its column.
 *
 * @param line - The line.
 * @param from - The first column shown.
 * @param width - How many columns are shown.
 * @returns The range, and how many blanks to draw before it.
 */
function columnRange(
  line: string,
  from: number,
  width: number
): { end: number; pad: number; start: number } {
  const limit = width > 0 ? from + width : Number.POSITIVE_INFINITY;
  if (PLAIN.test(line)) {
    return {
      end: Math.min(line.length, limit),
      pad: 0,
      start: Math.min(line.length, from),
    };
  }
  let column = 0;
  let offset = 0;
  let start: number | undefined;
  let pad = 0;
  let end = line.length;
  for (const cluster of graphemes(line)) {
    const w = graphemeWidth(cluster);
    if (start === undefined) {
      if (column >= from) {
        start = offset;
      } else if (column + w > from) {
        // straddles the left edge: the part that would show is blanks
        pad = column + w - from;
      }
    }
    if (start !== undefined && column + w > limit) {
      end = offset;
      break;
    }
    column += w;
    offset += cluster.length;
  }
  return { end: Math.max(end, start ?? line.length), pad, start: start ?? line.length };
}

/** What `onKey` and the status line read: what is being typed, and which prompt it is. */
interface Typing {
  draft: string;
  /** `/` searches and `&` filters, which differ in what an empty Enter means. */
  kind: 'filter' | 'search';
}

/** One row of the window: a line, and the part of it the row shows. */
interface Row {
  end: number;
  line: number;
  start: number;
}

/**
 * The first index of a sorted list whose value is at least `value`.
 *
 * @param list - Sorted ascending.
 * @param value - What to find the place of.
 * @param by - Reads the number out of an entry.
 * @returns The index, which is `list.length` where every entry is smaller.
 */
function lowerBound<T>(list: readonly T[], value: number, by: (entry: T) => number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (by(list[mid] as T) < value) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

/**
 * Builds a pager.
 *
 * The element is a column: the scroll box, which takes the room there is, and a
 * one-row status line under it. Give the element a height -- in props, or from
 * the box it sits in -- because a window is what it is.
 *
 * @param opts - The document and how to show it.
 * @returns The pager.
 */
export function createPager(opts: PagerOptions): Pager {
  refuseOwnedHooks('createPager', opts.props, ['onKey']);
  const cap = opts.maxLines;
  if (cap !== undefined && !(Number.isInteger(cap) && cap >= 1)) {
    throw new TypeError('Expected pager maxLines to be a positive integer');
  }
  const { lineClass } = opts;
  if (lineClass !== undefined && typeof lineClass !== 'function') {
    throw new TypeError('Expected pager lineClass to be a function');
  }
  if (opts.accept !== undefined && typeof opts.accept !== 'function') {
    throw new TypeError('Expected pager accept to be a function');
  }
  const wrap = opts.wrap ?? true;
  const mode = opts.search ?? 'literal';
  const numbers = opts.lineNumbers ?? false;
  const tailState =
    opts.tail === true ? new State(true) : opts.tail instanceof State ? opts.tail : undefined;
  /** Whether the pager is following, read without making the reader a dependency. */
  const following = (): boolean => tailState !== undefined && untrack(() => tailState.get());
  if (
    opts.cursor !== undefined &&
    typeof opts.cursor !== 'boolean' &&
    !(opts.cursor instanceof State)
  ) {
    throw new TypeError('Expected pager cursor to be a boolean or a State');
  }
  const cursorState =
    opts.cursor === true
      ? new State<number | undefined>(undefined)
      : opts.cursor instanceof State
        ? opts.cursor
        : undefined;
  /**
   * The cursor's line, as its place in the document: counted from the first line ever
   * added, like a mark and `lineClass`'s index, so a trim that leaves the line leaves it.
   * Always what `cursorState` holds, which is written only through `publish()`.
   */
  let cursorDoc: number | undefined;

  // -- the document -----------------------------------------------------------
  /** Every line held, oldest first. Indexes here are relative to what is held. */
  const lines = pagerLines(opts.content);
  /** What `lineClass` said of each line, parallel to `lines`. Empty without one. */
  const classes: Array<string | undefined> = [];
  /** How many lines came off the front, so a line's number in the document is `dropped + i`. */
  let dropped = 0;
  if (lineClass) {
    for (const [index, line] of lines.entries()) {
      classes.push(lineClass(line, index));
    }
  }
  if (cap !== undefined && lines.length > cap) {
    dropped = lines.length - cap;
    lines.splice(0, dropped);
    classes.splice(0, dropped);
  }

  /** What `accept` and the `&` filter let through. */
  let accepts = opts.accept;
  let filterQuery: string | undefined;
  let filterPattern: RegExp | undefined;
  /** Whether `filterQuery` began with a `!`, which hides the lines that match. */
  let filterHides = false;
  let filterFailure: { error: string; query: string } | undefined;
  /**
   * The lines shown, as indexes, or `undefined` where nothing is hidden -- which is
   * the case that costs nothing for a log with no filter, and the one worth not
   * holding a number per line for.
   */
  let visible: number[] | undefined;

  /** What `&` says of a line: it matches, and `&!` wants it not to. */
  const filterAllows = (line: string, pattern: RegExp): boolean =>
    line.search(pattern) >= 0 !== filterHides;

  const passes = (i: number): boolean =>
    (accepts === undefined || accepts(lines[i] as string, dropped + i)) &&
    (filterPattern === undefined || filterAllows(lines[i] as string, filterPattern));

  const rebuildVisible = (): void => {
    if (accepts === undefined && filterPattern === undefined) {
      visible = undefined;
      return;
    }
    const next: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (passes(i)) {
        next.push(i);
      }
    }
    visible = next;
  };
  rebuildVisible();
  const shown = (): number => visible?.length ?? lines.length;

  // -- the gutter -------------------------------------------------------------
  /** The gutter's digits, sized from the last line's number, and only ever widened. */
  let digits = String(Math.max(1, dropped + lines.length)).length;
  let gutter = numbers ? digits + 1 : 0;

  // -- the rows ---------------------------------------------------------------
  /** The rows of the window, which only a fold or a filter make differ from the lines. */
  let rows: Row[] = [];
  /** The first row of each line, or `-1` for a line a filter hides. */
  let firstRow: number[] = [];
  /** The columns the text was last laid out in, or `undefined` before a layout. */
  let textWidth: number | undefined;
  /** The viewport's width, from which the text's is the gutter less. */
  let viewWidth: number | undefined;
  /** The window's height at the last resize, which the next one compares against. */
  let laidHeight = 0;
  /** How far the view is shifted right, for `wrap: false`. */
  let column = 0;

  /** Folds one line onto the end of the rows. */
  const foldInto = (line: number): void => {
    firstRow[line] = rows.length;
    const value = lines[line] as string;
    if (wrap && textWidth !== undefined) {
      for (const [start, end] of softWrap(value, textWidth)) {
        rows.push({ end, line, start });
      }
    } else {
      rows.push({ end: value.length, line, start: 0 });
    }
  };

  const layoutRows = (): void => {
    rows = [];
    firstRow = Array.from<number>({ length: lines.length }).fill(-1);
    if (visible) {
      for (const line of visible) {
        foldInto(line);
      }
    } else {
      for (let line = 0; line < lines.length; line++) {
        foldInto(line);
      }
    }
  };
  layoutRows();

  // -- the search -------------------------------------------------------------
  let query: string | undefined;
  /** What `query` compiled to, or `undefined` where it did not -- an append extends with it. */
  let queryPattern: RegExp | undefined;
  let found: PagerSearchResult = { matches: [], truncated: false };
  /** The matches on each line, for drawing a row. */
  let byLine = new Map<number, number[]>();
  let current: number | undefined;
  /** Set while a query is being typed. */
  let typing: Typing | undefined;
  /** Set between `m` or `'` and the letter that names the mark. */
  let marking: 'jump' | 'set' | undefined;
  /** What the status line says in place of its usual message, until the next key. */
  let notice: string | undefined;
  /**
   * The marks, by letter: a place in the document and not on the screen. `line` counts
   * from the first line ever added, as `lineClass` and the gutter do, so an append, a
   * filter, a refold and a trim that leaves the line all leave the mark where it was;
   * `start` is the offset into the line, so a folded line is returned to at the row
   * the reader was on.
   */
  const marks = new Map<string, { line: number; start: number }>();

  const indexMatches = (from = 0): void => {
    if (from === 0) {
      byLine = new Map();
    }
    for (let index = from; index < found.matches.length; index++) {
      const line = (found.matches[index] as PagerMatch).line;
      const list = byLine.get(line);
      if (list) {
        list.push(index);
      } else {
        byLine.set(line, [index]);
      }
    }
  };

  /** Runs the search over the lines that are shown, and says nothing about where it lands. */
  const collect = (value: string): void => {
    query = value;
    queryPattern = undefined;
    const failed = (error: unknown): void => {
      found = { error: (error as Error).message, matches: [], truncated: false };
      indexMatches();
    };
    let pattern: RegExp;
    try {
      pattern = searchPattern(value, mode);
    } catch (error) {
      failed(error);
      return;
    }
    const matches: PagerMatch[] = [];
    try {
      const truncated = scanLines(pattern, lines, visible ?? lines.keys(), matches);
      found = { matches, truncated };
      queryPattern = pattern;
    } catch (error) {
      // an engine error mid-match is the pattern's failure, as one that did not compile is
      failed(error);
      return;
    }
    indexMatches();
  };

  /**
   * The same search over a changed set of lines, keeping the current match where
   * it is still one. Not `run()`: that moves the window to the first match, which
   * a filter that changed under a reader who is following must not do.
   */
  const recollect = (): void => {
    if (query === undefined) {
      return;
    }
    const was = current === undefined ? undefined : found.matches[current];
    collect(query);
    const again =
      was === undefined
        ? -1
        : found.matches.findIndex((m) => m.line === was.line && m.start === was.start);
    current = again === -1 ? undefined : again;
  };

  /**
   * Carries a search that stopped at `MAX_MATCHES` on from where it stopped.
   *
   * What a trim does when it has taken matches out from under a count that was a
   * floor: the lines after the last match held were never read, so they are read
   * now, up to the cap again or the end -- and the count is the true one in the
   * second case and a floor in the first, as it was. Not `recollect()`, which reads
   * every line held again: a log that stays over the cap would pay for that on every
   * append, and this pays for the lines that were not reached. Where the trim took
   * every match there is no place to go on from, and every line is read.
   */
  const resume = (): void => {
    if (queryPattern === undefined) {
      return;
    }
    const last = found.matches.at(-1);
    const before = found.matches.length;
    const from = last?.line ?? 0;
    const which = visible
      ? listFrom(
          visible,
          lowerBound(visible, from, (v) => v)
        )
      : upFrom(from, lines.length);
    try {
      const truncated = scanLines(queryPattern, lines, which, found.matches as PagerMatch[], last);
      found = { ...found, truncated };
      indexMatches(before);
    } catch (error) {
      queryPattern = undefined;
      found = { error: (error as Error).message, matches: [], truncated: false };
      current = undefined;
      indexMatches();
    }
  };

  /**
   * The rows on screen, by index, so a search or a resize can redraw them.
   *
   * Filled by the scroll box's `row()` and pruned of the ones whose slot it has
   * since taken out -- a slot that has left the content box has no parent. Pruned
   * after every scroll as well as before a redraw, because paging through a long
   * document without searching would otherwise keep every row it ever built.
   */
  const live = new Map<number, Element>();
  /** The classes `lineClass` put on each row, so a redraw takes the old line's off. */
  const dressed = new WeakMap<Element, string[]>();

  const prune = (): void => {
    for (const [index, row] of live) {
      if (!row.parent?.parent) {
        live.delete(index);
      }
    }
  };

  /** Puts the line's own classes on a row, and takes off those of the line it held. */
  const dress = (row: Element, index: number): void => {
    const line = rows[index]?.line;
    const named = line === undefined ? undefined : classes[line];
    const want = named === undefined ? [] : named.split(/\s+/u).filter(Boolean);
    if (line !== undefined && cursorDoc !== undefined && line === cursorDoc - dropped) {
      // the focus role, as a list's current row is: a reversal a theme restyles with the focus
      want.push(...CURSOR);
    }
    const had = dressed.get(row) ?? [];
    if (want.length === had.length && want.every((name, i) => name === had[i])) {
      return;
    }
    for (const name of had) {
      if (!want.includes(name)) {
        row.removeClass(name);
      }
    }
    for (const name of want) {
      row.addClass(name);
    }
    dressed.set(row, want);
  };

  /** Draws one row's cells: the gutter, then the text cut at the matches. */
  const rowContent = (index: number): Element[] => {
    const row = rows[index];
    if (!row) {
      return [];
    }
    const line = lines[row.line] ?? '';
    const out: Element[] = [];

    if (numbers) {
      // the line's number in the document, which a filter does not renumber and a
      // `maxLines` that dropped the oldest does not either
      const label =
        row.start === 0 && firstRow[row.line] === index ? String(dropped + row.line + 1) : '';
      out.push(
        text(`${label.padStart(digits)} `, {
          class: 'sigil-pager-number sigil-muted',
          'flex-shrink': 0,
          'white-space': 'nowrap',
        })
      );
    }

    let { end, start } = row;
    let pad = 0;
    if (!wrap) {
      ({ end, pad, start } = columnRange(line, column, textWidth ?? 0));
    }
    if (pad > 0) {
      out.push(piece(' '.repeat(pad), 'sigil-pager-text'));
    }

    let at = start;
    for (const which of byLine.get(row.line) ?? []) {
      const match = found.matches[which];
      if (!match || match.end <= start || match.start >= end || match.end === match.start) {
        continue;
      }
      const [from, to] = snapToClusters(
        line,
        Math.max(start, match.start),
        Math.min(end, match.end)
      );
      if (from < at) {
        continue;
      }
      if (from > at) {
        out.push(piece(line.slice(at, from), 'sigil-pager-text'));
      }
      out.push(
        piece(
          line.slice(from, to),
          which === current ? 'sigil-pager-match is-current sigil-accent' : 'sigil-pager-match'
        )
      );
      at = to;
    }
    if (at < end) {
      out.push(piece(line.slice(at, end), 'sigil-pager-text'));
    }
    return out;
  };

  const refresh = (): void => {
    prune();
    for (const [index, row] of live) {
      empty(row);
      row.append(...rowContent(index));
      dress(row, index);
    }
  };

  const scroll = ScrollBox({
    // both after the scroll box has re-windowed, and both called only once
    // something has laid the tree out -- so the closures they name, declared
    // below, exist by then
    onResize: (control) => resized(control),
    onScroll: () => scrolled(),
    props: {
      // the pager's host is the focus stop; two of them for one widget would be
      // a Tab that seems to do nothing
      focusable: false,
      'flex-basis': 0,
      'flex-grow': 1,
      'min-height': 0,
    },
    rows: {
      // read on every window, which is the line `ScrollRows.count` draws: a fold
      // at a new width is a new count, and the next sync picks it up
      get count() {
        return rows.length;
      },
      height: 1,
      row: (index: number) => {
        const row = box(
          { class: 'sigil-pager-line', 'flex-direction': 'row' },
          ...rowContent(index)
        );
        dress(row, index);
        live.set(index, row);
        return row;
      },
    },
    scrollbar: opts.scrollbar ?? true,
    ...(tailState === undefined ? {} : { tail: tailState }),
  });
  const control = scrollControl(scroll)!;
  const { viewport } = control;

  // the message gives way to the position rather than the other way round: a
  // long query is cut at the edge, and where the reader is stays readable
  const left = box({
    class: 'sigil-pager-message',
    'flex-direction': 'row',
    'flex-grow': 1,
    'min-width': 0,
    overflow: 'hidden',
  });
  const right = text('', {
    class: 'sigil-pager-position sigil-muted',
    'flex-shrink': 0,
    'white-space': 'nowrap',
  });
  const status = box(
    {
      class: 'sigil-pager-status',
      'column-gap': 1,
      'flex-direction': 'row',
      'flex-shrink': 0,
      height: 1,
    },
    left,
    right
  );

  const host = box({
    focusable: true,
    ...opts.props,
    // after the spread, for the reason `ScrollBox` gives: the status line is
    // placed against it
    'flex-direction': 'column',
  });
  host.addClass('sigil-pager');
  host.append(scroll, status);

  /** The viewport's height in rows, or zero before anything laid it out. */
  const view = (): number => (viewport.content ?? viewport.box)?.height ?? 0;
  const top = (): number => viewport.scroll?.y ?? 0;
  /** The furthest the window can go, which is nowhere before a layout. */
  const maxTop = (): number => {
    const height = view();
    return height > 0 ? Math.max(0, rows.length - height) : 0;
  };
  const goTo = (y: number, carried = false): void => {
    viewport.scrollTo(0, Math.max(0, Math.min(maxTop(), Math.trunc(y))), { carried });
  };

  /** The row the window starts on, as a line and an offset into it. */
  const place = (): { line: number; start: number } | undefined => {
    const row = rows[Math.min(top(), rows.length - 1)];
    return row === undefined ? undefined : { line: row.line, start: row.start };
  };

  /** The row a line's text at an offset is on, for a line that is shown. */
  const rowAt = (line: number, start: number): number => {
    let row = Math.max(0, firstRow[line] ?? 0);
    while (rows[row + 1]?.line === line && (rows[row + 1]?.start ?? 0) <= start) {
      row++;
    }
    return row;
  };

  /** The row a reader's place is now on: its own, or the next line that is shown. */
  const rowNear = (anchor: { line: number; start: number }): number => {
    if ((firstRow[anchor.line] ?? -1) >= 0) {
      return rowAt(anchor.line, anchor.start);
    }
    const next = visible?.[lowerBound(visible, anchor.line, (v) => v)];
    return next === undefined ? Math.max(0, rows.length - 1) : (firstRow[next] ?? 0);
  };

  // -- the cursor ------------------------------------------------------------
  /** The line shown at a place in the list of lines shown. */
  const shownAt = (at: number): number => (visible ? (visible[at] as number) : at);

  /** The place in the list of lines shown of the first line at or after `line`. */
  const shownFrom = (line: number): number =>
    visible ? lowerBound(visible, line, (v) => v) : line;

  /** Redraws the rows on screen for where the cursor is: a class each, and no text. */
  const paintCursor = (): void => {
    for (const [index, row] of live) {
      dress(row, index);
    }
  };

  /** Says where the cursor is: the mirror and the `State`, which are never allowed to differ. */
  const publish = (line: number | undefined): void => {
    cursorDoc = line;
    if (cursorState !== undefined && untrack(() => cursorState.get()) !== line) {
      cursorState.set(line);
    }
  };

  /**
   * Puts the cursor on a line that is shown.
   *
   * Where it was already on one it stays, and where its line is hidden or was dropped it
   * is the next line shown (the last one if none follows), which is where a reader whose
   * place a filter took is put. While the pager is following it is the newest line shown:
   * the pager's follow and the cursor are one thing, so an append moves the cursor and a
   * reader who wants it to stay moves it off the end, which pauses the follow.
   */
  const settleCursor = (): void => {
    if (cursorState === undefined) {
      return;
    }
    const count = shown();
    if (count === 0) {
      publish(undefined);
    } else if (following()) {
      publish(dropped + shownAt(count - 1));
    } else {
      const at = Math.min(shownFrom(Math.max(0, (cursorDoc ?? 0) - dropped)), count - 1);
      publish(dropped + shownAt(at));
    }
  };

  /**
   * Brings a cursor the window has left back into it, on the nearest line that starts
   * in the window.
   *
   * What the paging keys, the wheel and the thumb do: they move the window and not the
   * cursor, and a cursor out of sight is one the next key would move from nowhere. A line
   * counts as in the window when its first row is; a window with no line start in it, which
   * is one line folded across more rows than the window has, leaves the cursor where it is.
   */
  const clampCursor = (): void => {
    const height = view();
    if (cursorDoc === undefined || height === 0) {
      return;
    }
    const first = firstRow[cursorDoc - dropped] ?? -1;
    const from = top();
    const to = Math.min(rows.length, from + height);
    if (first < 0 || (first >= from && first < to)) {
      return;
    }
    const starts = (at: number): boolean => firstRow[(rows[at] as Row).line] === at;
    if (first < from) {
      for (let at = from; at < to; at++) {
        if (starts(at)) {
          publish(dropped + (rows[at] as Row).line);
          return;
        }
      }
    } else {
      for (let at = to - 1; at >= from; at--) {
        if (starts(at)) {
          publish(dropped + (rows[at] as Row).line);
          return;
        }
      }
    }
  };

  /** Every change to what the cursor can be on or where the window is ends here. */
  const syncCursor = (): void => {
    if (cursorState === undefined) {
      return;
    }
    settleCursor();
    if (!following()) {
      clampCursor();
    }
    paintCursor();
  };

  /**
   * What to keep the reader on while the rows are laid out again: the cursor's line, and how far
   * down the window it was, or the line the window starts on where there is no cursor to keep.
   *
   * With a cursor the reader's place is the line they chose and not the one at the top of the
   * window -- a filter cleared or widened, or a fold at a new width, puts rows above the cursor,
   * and anchoring on the top would leave the cursor to be clamped onto some other line.
   *
   * Only while the cursor's line starts in the window. A window inside a line taller than it has
   * no line start to clamp the cursor onto, so the cursor stays where it was, out of sight -- on
   * that line, or on one the reader paged away from -- and holding it would take the reader back.
   *
   * The first layout is the exception: there is no window yet for the reader to have a place
   * in, and a cursor the app put on a line before it is the line to open on.
   *
   * @param height - The window's height, which a resize reads from before it changed.
   * @param opening - Whether this is the first layout, which holds the cursor wherever it is.
   */
  const holdPlace = (
    height = view(),
    opening = false
  ): { anchor: { line: number; start: number }; lead: number } | undefined => {
    const line = cursorDoc === undefined ? -1 : cursorDoc - dropped;
    const first = firstRow[line] ?? -1;
    if (first >= 0 && height > 0 && (opening || cursorInWindow(height))) {
      return { anchor: { line, start: 0 }, lead: Math.max(0, Math.min(height - 1, first - top())) };
    }
    const at = place();
    return at === undefined ? undefined : { anchor: at, lead: 0 };
  };

  /** Whether the cursor's line starts in a window of `height` rows from where the window is. */
  const cursorInWindow = (height: number): boolean => {
    const first = cursorDoc === undefined ? -1 : (firstRow[cursorDoc - dropped] ?? -1);
    return first >= 0 && first >= top() && first < top() + height;
  };

  /** Scrolls the window the least that shows the cursor's line, and its rows if they fit. */
  const revealCursor = (go: (y: number) => void = goTo): void => {
    const height = view();
    const line = cursorDoc === undefined ? -1 : cursorDoc - dropped;
    const first = firstRow[line] ?? -1;
    if (height === 0 || first < 0) {
      return;
    }
    let size = 1;
    while (rows[first + size]?.line === line) {
      size++;
    }
    const from = top();
    if (first < from) {
      go(first);
    } else if (first + size > from + height) {
      go(Math.min(first, first + size - height));
    }
  };

  /**
   * The reader's own move of the cursor, to a place in the list of lines shown.
   *
   * Moving off the newest line pauses a follow, and arriving on it by a key resumes one
   * (`resume`): a search or a mark that lands there does not, because those are not the
   * reader asking to follow. The follow is written before the window moves, so the box hears
   * a move that agrees with it.
   */
  const moveCursor = (at: number, resume: boolean): void => {
    const count = shown();
    if (count === 0) {
      return;
    }
    const was = following();
    const target = Math.max(0, Math.min(count - 1, at));
    const line = shownAt(target);
    const onNewest = target === count - 1;
    if (tailState !== undefined) {
      if (!onNewest) {
        tailState.set(false);
      } else if (resume && cursorDoc !== dropped + line) {
        tailState.set(true);
      }
    }
    publish(dropped + line);
    revealCursor();
    if (tailState !== undefined && !onNewest && following()) {
      // the box judges the end against the last layout's range, which does not know what was
      // appended since, so a reveal that lands on that stale end resumes the follow and has the
      // cursor put on the newest line. The reader asked for this line: put it and the pause back
      tailState.set(false);
    } else if (tailState !== undefined && onNewest && !resume && !was && following()) {
      // landing on the newest line by a search, a mark or the app's write is not asking to follow
      tailState.set(false);
    }
    publish(dropped + line);
    paintCursor();
    drawStatus();
  };

  /** A search or a mark landed on a line: the cursor goes there. */
  const cursorToLine = (line: number): void => {
    if (cursorState !== undefined && (firstRow[line] ?? -1) >= 0) {
      moveCursor(shownFrom(line), false);
    }
  };

  const drawStatus = (): void => {
    empty(left);
    const say = (value: string, cls: string): void => {
      left.append(text(value, { class: cls, 'flex-shrink': 0, 'white-space': 'nowrap' }));
    };

    if (typing) {
      say(`${typing.kind === 'filter' ? '&' : '/'}${typing.draft}`, 'sigil-pager-query');
      say(' ', 'sigil-caret');
    } else if (marking) {
      say(marking === 'set' ? __`mark:` : __`go to mark:`, 'sigil-pager-query');
      say(' ', 'sigil-caret');
    } else if (notice !== undefined) {
      say(notice, 'sigil-pager-error sigil-error');
    } else {
      let gap = '';
      if (filterQuery !== undefined) {
        say(`&${filterQuery}  `, 'sigil-pager-query sigil-muted');
        if (shown() === 0) {
          say(
            filterHides ? __`Nothing left after ${filterQuery}` : __`No matches for ${filterQuery}`,
            'sigil-pager-error sigil-error'
          );
        } else {
          say(__`showing ${shown()} of ${lines.length}`, 'sigil-pager-count');
        }
        gap = '  ';
      }
      if (filterFailure !== undefined) {
        // after the filter still in force, so the reader is told both that it is
        // and that what they typed over it did not compile
        say(gap, 'sigil-pager-count');
        say(__`Invalid pattern: ${filterFailure.query}`, 'sigil-pager-error sigil-error');
        gap = '  ';
      }
      if (query !== undefined) {
        if (gap !== '') {
          say(gap, 'sigil-pager-count');
        }
        if (found.error !== undefined) {
          say(__`Invalid pattern: ${query}`, 'sigil-pager-error sigil-error');
        } else if (found.matches.length === 0) {
          say(__`No matches for ${query}`, 'sigil-pager-error sigil-error');
        } else {
          const total = found.truncated ? `${found.matches.length}+` : String(found.matches.length);
          say(`/${query}  `, 'sigil-pager-query sigil-muted');
          say(__`match ${(current ?? 0) + 1} of ${total}`, 'sigil-pager-count');
        }
      }
    }

    const height = view();
    const percent =
      rows.length === 0 || height === 0
        ? 100
        : Math.min(100, Math.round(((top() + height) / rows.length) * 100));
    const label = tailState === undefined ? '' : `${following() ? __`following` : __`paused`}  `;
    const at =
      cursorDoc === undefined ? '' : `${__`line ${cursorDoc + 1} of ${dropped + lines.length}`}  `;
    right.setText(height === 0 ? '' : `${at}${label}${percent}%`);
  };

  /** Puts a match on screen, moving only where it is not already. */
  const reveal = (which: number): void => {
    const match = found.matches[which];
    if (!match) {
      return;
    }
    const row = rowOf(match);
    const height = view();
    if (height === 0 || row < top() || row >= top() + height) {
      // to the top of the window, which is where `less` puts it: what follows a
      // match is what the reader went looking for. A folded line is shown from
      // its first row where that still leaves the match on screen, so a match
      // on a line's third row does not arrive with the start of its sentence
      // scrolled off above it
      const first = firstRow[match.line] ?? row;
      const to = height > 0 && row - first < height ? first : row;
      // a paused reader stays paused: this is the pager's own destination, and the
      // box would judge it against a layout that has not met the lines just appended.
      // One that is following is being taken away from the end on purpose, which is
      // a pause the box must hear
      if (following()) {
        goTo(to);
      } else {
        reanchor(to);
      }
    }
    if (!wrap && textWidth !== undefined && textWidth > 0) {
      const line = lines[match.line] ?? '';
      const from = stringWidth(line.slice(0, match.start));
      const to = from + Math.max(1, stringWidth(line.slice(match.start, match.end)));
      if (from < column || to > column + textWidth) {
        const next = Math.max(0, from - Math.floor(textWidth / 2));
        if (next !== column) {
          column = next;
          viewport.moved();
        }
      }
    }
  };

  const rowOf = (match: PagerMatch): number => rowAt(match.line, match.start);

  /** Whether a match's row is inside the window. */
  const onScreen = (which: number | undefined): boolean => {
    const match = which === undefined ? undefined : found.matches[which];
    if (!match) {
      return false;
    }
    const row = rowOf(match);
    return row >= top() && row < top() + Math.max(1, view());
  };

  const step = (forward: boolean): boolean => {
    const count = found.matches.length;
    if (count === 0) {
      return false;
    }
    let next: number;
    if (current !== undefined && onScreen(current)) {
      next = (current + (forward ? 1 : count - 1)) % count;
    } else {
      const at = top();
      const index = forward
        ? found.matches.findIndex((m) => rowOf(m) >= at)
        : found.matches.findLastIndex((m) => rowOf(m) < at);
      next = index === -1 ? (forward ? 0 : count - 1) : index;
    }
    current = next;
    reveal(next);
    cursorToLine((found.matches[next] as PagerMatch).line);
    refresh();
    drawStatus();
    return true;
  };

  const run = (value: string): number => {
    // a search is the pager's own say about the status line, and it would be hidden
    notice = undefined;
    if (value === '') {
      clear();
      return 0;
    }
    collect(value);
    current = undefined;
    if (found.matches.length > 0) {
      const at = top();
      const first = found.matches.findIndex((m) => rowOf(m) >= at);
      current = first === -1 ? 0 : first;
      reveal(current);
      cursorToLine((found.matches[current] as PagerMatch).line);
    }
    refresh();
    drawStatus();
    return found.matches.length;
  };

  const clear = (): void => {
    query = undefined;
    queryPattern = undefined;
    found = { matches: [], truncated: false };
    byLine = new Map();
    current = undefined;
    refresh();
    drawStatus();
  };

  /**
   * Puts a reader who is not following back on their place, and leaves them not
   * following.
   *
   * The box hears every write of the offset and judges "at the end" against the
   * **last** layout's range, which does not know the rows just added: a place
   * that the old range calls the end would resume following, and the next layout
   * would carry the reader off it. A re-anchor is the pager's own move and says
   * nothing about the reader, so what it must not do is change that.
   */
  const reanchor = (to: number): void => {
    const was = following();
    const at = cursorDoc;
    goTo(to);
    if (tailState !== undefined && following() !== was) {
      tailState.set(was);
      // the box heard the end and called `scrolled()`, which put a cursor on the newest line
      // for a follow that has just been taken back: the reader's line is where it was
      if (cursorState !== undefined) {
        publish(at);
      }
    }
  };

  /**
   * Refolds at a width, keeping the reader on the text they were reading rather
   * than on a row number that now means something else.
   *
   * Not while following: the box carries a pager that is following to its new end
   * once it has laid the new count out, and writing the old end's place in the
   * meantime is a scroll the box would hear as the reader leaving it.
   */
  const reflow = (width: number, height = view(), opening = false): void => {
    const held = holdPlace(height, opening);
    const stay = following();
    textWidth = width;
    if (wrap) {
      layoutRows();
    }
    refresh();
    if (held && !stay) {
      reanchor(rowNear(held.anchor) - held.lead);
    }
  };

  /** What changed which lines are shown: the rows are laid out again, and the reader stays put. */
  const refilter = (): void => {
    const held = holdPlace();
    const stay = following();
    rebuildVisible();
    layoutRows();
    recollect();
    refresh();
    if (held && !stay) {
      reanchor(rowNear(held.anchor) - held.lead);
    }
    control.resync();
    prune();
    syncCursor();
    drawStatus();
  };

  /** The scroll box moved the offset and has re-windowed for it. */
  const scrolled = (): void => {
    // so what it took out is known, which is the one moment the map can be pruned
    // without being told which rows went
    prune();
    // the window moved under the cursor, or the box carried a follow to the end
    syncCursor();
    drawStatus();
  };

  /**
   * The viewport has a new size, and the scroll box has re-windowed for it.
   *
   * For the **old** count, where the width moved and the lines fold differently:
   * the box cannot know a fold is a new count, so it is told, with `resync()`,
   * once the refold has happened. That call is the whole of the ordering -- the
   * refold, the redraw and the re-anchor first, then the resync, because it reads
   * the count the refold produced.
   */
  const resized = (scrollBox: ScrollControl): boolean => {
    const size = viewport.content ?? viewport.box;
    viewWidth = size?.width ?? 0;
    const width = Math.max(0, viewWidth - gutter);
    // what the reader was looking at is judged by the window they were looking at
    const opening = laidHeight === 0;
    const was = opening ? view() : laidHeight;
    laidHeight = view();
    let changed = false;
    if (width !== textWidth) {
      reflow(width, was, opening);
      changed = true;
    } else {
      const seen = opening || cursorInWindow(was);
      if (top() > maxTop()) {
        goTo(maxTop());
      }
      if (cursorState !== undefined && !following() && seen) {
        // a window made shorter is under the reader's feet: the least scroll that keeps their
        // line. Not a cursor that was already out of sight, which a line taller than the window
        // leaves behind and which would take the reader back to it
        revealCursor(reanchor);
      }
    }
    // asked even where the re-anchor scrolled, which re-windowed already: a
    // re-anchor that lands on the row the window was on writes no offset, and the
    // spacer below would go on measuring the old fold
    const synced = scrollBox.resync();
    prune();
    syncCursor();
    drawStatus();
    return changed || synced;
  };

  /**
   * Drops the oldest lines past `maxLines`, and moves everything that counted them.
   *
   * The rows, the first-row table, the shown list and the matches are each shifted
   * rather than rebuilt, so what a full log pays per append is passes over
   * numbers -- not folding every line again, and not searching them again. A search
   * that had stopped at `MAX_MATCHES` and is under it now is carried on from the
   * match it stopped at, so what it reads is the lines it had not reached and not
   * every one held. A reader who is not following is moved up by the rows that went, so the text
   * they were on stays where it is; a reader who is following is carried to the
   * end by the box, as for any append.
   */
  const trim = (): void => {
    if (cap === undefined || lines.length <= cap) {
      return;
    }
    const over = lines.length - cap;
    lines.splice(0, over);
    classes.splice(0, over);
    dropped += over;
    if (visible) {
      visible = visible.slice(lowerBound(visible, over, (v) => v)).map((v) => v - over);
    }
    const cut = lowerBound(rows, over, (r) => r.line);
    rows = rows.slice(cut);
    for (const row of rows) {
      row.line -= over;
    }
    firstRow = firstRow.slice(over).map((v) => (v < 0 ? -1 : v - cut));
    const kept = lowerBound(found.matches, over, (m) => m.line);
    if (found.matches.length > 0) {
      found = {
        ...found,
        matches: found.matches
          .slice(kept)
          .map((m) => ({ end: m.end, line: m.line - over, start: m.start })),
      };
      current = current === undefined || current < kept ? undefined : current - kept;
      indexMatches();
    }
    if (found.truncated && found.matches.length < MAX_MATCHES) {
      // the cap was reached, and what is held now is under it again: a search that
      // says it stopped must have, so it goes on from where it did
      resume();
    }
    if (cut > 0) {
      if (following()) {
        // dropped from the top as much as was appended to the bottom, so the offset may
        // not move at all and every row has: the box hears a following pager's scroll only
        // where the offset changed
        viewport.moved();
      } else {
        // below the old range by construction, so the box can never hear it as the end. The
        // rows went from above the window as the offset goes up by as many, so the text in
        // view is the text that was, and the move is carried -- unless the reader's own rows
        // were among those dropped, which moves the text whether or not the offset can
        if (top() >= cut) {
          goTo(top() - cut, true);
        } else {
          goTo(0);
          viewport.moved();
        }
      }
    }
  };

  /** Widens the gutter where the numbers outgrew it, and refolds for the room it took. */
  const widen = (): void => {
    if (!numbers) {
      return;
    }
    const needed = String(Math.max(1, dropped + lines.length)).length;
    if (needed > digits) {
      digits = needed;
      gutter = digits + 1;
      if (viewWidth !== undefined) {
        reflow(Math.max(0, viewWidth - gutter));
      }
    }
  };

  /**
   * The text of the last line while it is open, as it was written and not as it is
   * drawn: the line is drawn again from it every time more arrives, because stripping
   * and tab stops are properties of the whole line -- an escape sequence cut between
   * two chunks is only a sequence when the halves are read together. `undefined` where it is closed.
   */
  let openRaw: string | undefined;

  /**
   * Takes the last line back out of everything that counted it, to be put back as it
   * is now. The reverse of what `add()` does for a line, and the same shape: it is the
   * tail of every list, so each is a pop.
   *
   * @returns How many matches it had, which a search that had stopped at the cap needs
   *   to know to be carried on.
   */
  const retract = (): number => {
    const line = lines.length - 1;
    lines.pop();
    if (lineClass) {
      classes.pop();
    }
    firstRow.pop();
    if (visible?.at(-1) === line) {
      visible.pop();
    }
    while (rows.at(-1)?.line === line) {
      rows.pop();
    }
    let popped = 0;
    const matches = found.matches as PagerMatch[];
    while (matches.at(-1)?.line === line) {
      matches.pop();
      popped++;
    }
    byLine.delete(line);
    if (current !== undefined && current >= matches.length) {
      current = undefined;
    }
    return popped;
  };

  /**
   * Puts lines, already as they are drawn, on the end, and extends the fold, the
   * filter and the search over them and nothing else.
   *
   * @param added - The lines.
   * @param revised - Where the first of them is a line that was open and has been
   *   taken back out: the matches it had, and the one that was current if it was on
   *   that line, so a search that stopped at the cap is carried on and the reader's
   *   place in it is kept.
   */
  const add = (
    added: readonly string[],
    revised?: { popped: number; was: PagerMatch | undefined }
  ): void => {
    const was = lines.length;
    for (const line of added) {
      lines.push(line);
    }
    if (lineClass) {
      for (let i = was; i < lines.length; i++) {
        classes.push(lineClass(lines[i] as string, dropped + i));
      }
    }
    const fresh: number[] = [];
    for (let i = was; i < lines.length; i++) {
      if (visible === undefined || passes(i)) {
        visible?.push(i);
        fresh.push(i);
        foldInto(i);
      } else {
        firstRow[i] = -1;
      }
    }
    // the search is extended over what arrived; the matches already found, and
    // which of them is current, stay as they were
    if (queryPattern !== undefined && !found.truncated) {
      const before = found.matches.length;
      try {
        const truncated = scanLines(queryPattern, lines, fresh, found.matches as PagerMatch[]);
        found = { ...found, truncated };
        indexMatches(before);
      } catch (error) {
        queryPattern = undefined;
        found = { error: (error as Error).message, matches: [], truncated: false };
        current = undefined;
        indexMatches();
      }
    } else if (queryPattern !== undefined && revised && revised.popped > 0) {
      // the cap was reached, and the line that held some of what was counted has
      // changed: what it holds now is read from where the count stopped
      resume();
    }
    const place = revised?.was;
    if (place !== undefined && place.line === was) {
      const again = found.matches.findLastIndex((m) => m.line === was && m.start === place.start);
      current = again === -1 ? undefined : again;
    }
    trim();
    widen();
    refresh();
    control.resync();
    prune();
    syncCursor();
    drawStatus();
  };

  const append = (more: string | readonly string[]): void => {
    const added = more === '' ? [] : pagerLines(more);
    if (added.length === 0) {
      return;
    }
    // a line that was open is whole as it stands, which is what the next line
    // beginning means
    openRaw = undefined;
    add(added);
  };

  const write = (chunk: string): void => {
    if (typeof chunk !== 'string') {
      throw new TypeError('Expected pager write() to be given a string');
    }
    if (chunk === '') {
      return;
    }
    const parts = ((openRaw ?? '') + chunk).split(/\r?\n/);
    // a `\r` last of all is the first half of a `\r\n` until the next chunk says
    // otherwise, and is not text
    const rest = (parts.pop() as string).replace(/\r$/, '');
    if (parts.length === 0 && (rest === openRaw || (openRaw === undefined && rest === ''))) {
      return;
    }
    const added = pagerLines(parts);
    if (rest !== '') {
      added.push(pagerLines([rest])[0] as string);
    }
    if (openRaw === undefined) {
      openRaw = rest === '' ? undefined : rest;
      add(added);
      return;
    }
    const was = current === undefined ? undefined : found.matches[current];
    const popped = retract();
    openRaw = rest === '' ? undefined : rest;
    add(added, { popped, was });
    // a line that is shorter than the one it replaces -- one that a filter or `accept`
    // now hides, or a fold that came out in fewer rows -- must not leave a reader past the
    // end: the box would clamp them at the next layout and hear that as the end, resuming
    // a follow they had paused
    if (!following() && top() > maxTop()) {
      reanchor(maxTop());
    }
  };

  const setFilter = (value: string): number => {
    notice = undefined;
    // a leading `!` hides the lines that match, as in `less`, and `\!` is how a
    // pattern that really begins with one is written. A `!` and nothing after it
    // has no pattern to hide, so it clears like an empty one rather than hiding
    // every line, which is what an empty pattern would match
    const hides = value.startsWith('!');
    const text = hides ? value.slice(1) : value.startsWith('\\!') ? value.slice(1) : value;
    if (text === '') {
      filterQuery = undefined;
      filterPattern = undefined;
      filterHides = false;
    } else {
      let pattern: RegExp;
      try {
        pattern = searchPattern(text, mode);
      } catch (error) {
        // the filter that was in force stays in force: a half-typed pattern is not
        // a reason to show nothing
        filterFailure = { error: (error as Error).message, query: value };
        drawStatus();
        return shown();
      }
      filterPattern = pattern;
      filterHides = hides;
      filterQuery = value;
    }
    filterFailure = undefined;
    refilter();
    return shown();
  };

  const accept = (test: ((line: string, index: number) => boolean) | undefined): number => {
    if (test !== undefined && typeof test !== 'function') {
      throw new TypeError('Expected pager accept to be a function');
    }
    accepts = test;
    refilter();
    return shown();
  };

  /** `m` and a letter: saves the cursor's line, or the place the window starts on without one. */
  const setMark = (letter: string): void => {
    // with a cursor a mark is the line the reader chose and not the one the window starts
    // on, since that is what they are looking at; a folded line is returned to at its start
    const at =
      cursorDoc === undefined
        ? place()
        : (firstRow[cursorDoc - dropped] ?? -1) < 0
          ? undefined
          : { line: cursorDoc - dropped, start: 0 };
    if (at === undefined) {
      drawStatus();
      return;
    }
    marks.set(letter, { line: dropped + at.line, start: at.start });
    drawStatus();
  };

  /**
   * `'` and a letter: puts the window back on a saved place.
   *
   * A mark that names a line `maxLines` has dropped, one no key set, and one a
   * filter is hiding are each said on the status line and leave the view alone: a
   * jump to somewhere else would be a lie about where the mark was.
   */
  const jumpToMark = (letter: string): void => {
    const mark = marks.get(letter);
    if (mark === undefined) {
      notice = __`Mark ${letter} is not set`;
    } else if (mark.line < dropped) {
      notice = __`Mark ${letter} is gone: its line was dropped`;
    } else if ((firstRow[mark.line - dropped] ?? -1) < 0) {
      notice = __`Mark ${letter} is on a line the filter hides`;
    } else {
      const to = rowAt(mark.line - dropped, mark.start);
      // the same rule `reveal()` follows: a reader who is following is being taken
      // from the end on purpose, which is a pause the box must hear, and one who is
      // paused stays paused through a place the old range calls the end
      if (following()) {
        goTo(to);
      } else {
        reanchor(to);
      }
      cursorToLine(mark.line - dropped);
    }
    drawStatus();
  };

  const page = (): number => Math.max(1, view() - 1);
  const half = (): number => Math.max(1, Math.floor(view() / 2));

  host.onKey = (event: KeyEvent): void => {
    const { key } = event;
    const plain = !key.ctrl && !key.meta;

    if (typing) {
      if (key.name === 'escape') {
        typing = undefined;
      } else if (key.name === 'enter') {
        const { draft, kind } = typing;
        typing = undefined;
        if (kind === 'filter') {
          // an empty Enter clears, which is `less`'s `&` then Enter
          setFilter(draft);
        } else {
          // an empty Enter repeats the last search, which is `less`'s `/` then Enter
          run(draft === '' ? (query ?? '') : draft);
        }
      } else if (key.name === 'backspace') {
        if (typing.draft === '') {
          typing = undefined;
        } else {
          typing.draft = graphemes(typing.draft).slice(0, -1).join('');
        }
      } else if (plain && key.name === 'space') {
        typing.draft += ' ';
      } else if (plain && [...key.name].length === 1) {
        typing.draft += key.name;
      } else {
        // a key the field has no use for. Not claimed, so Tab still moves the
        // focus and an app's own keys still reach it
        return;
      }
      drawStatus();
      event.stop();
      return;
    }

    if (notice !== undefined) {
      notice = undefined;
      drawStatus();
    }

    if (marking) {
      const kind = marking;
      marking = undefined;
      if (plain && /^[a-zA-Z]$/u.test(key.name)) {
        if (kind === 'set') {
          setMark(key.name);
        } else {
          jumpToMark(key.name);
        }
        event.stop();
        return;
      }
      drawStatus();
      if (plain && key.name === 'escape') {
        event.stop();
      }
      // any other key is not a name for a mark, and is not this prompt's to claim
      return;
    }

    if (!plain) {
      return;
    }

    if (cursorState !== undefined) {
      // a cursor takes the keys that moved the window a line at a time, and Enter, which is
      // the app's to act on the line with. The paging keys, `d` and `u` still scroll
      const count = shown();
      const at = cursorDoc === undefined ? 0 : shownFrom(Math.max(0, cursorDoc - dropped));
      switch (key.name) {
        case 'enter': {
          return;
        }
        case 'down':
        case 'j':
        case 'up':
        case 'k': {
          if (count === 0) {
            return;
          }
          moveCursor(at + (key.name === 'down' || key.name === 'j' ? 1 : -1), true);
          event.stop();
          return;
        }
        case 'g':
        case 'home':
        case '<': {
          if (count === 0) {
            return;
          }
          moveCursor(0, true);
          goTo(0);
          event.stop();
          return;
        }
        case 'G':
        case 'end':
        case '>': {
          if (count === 0) {
            return;
          }
          tailState?.set(true);
          moveCursor(count - 1, true);
          goTo(maxTop());
          event.stop();
          return;
        }
        default: {
          break;
        }
      }
    }

    let by: number | undefined;
    switch (key.name) {
      case 'down':
      case 'j':
      case 'enter': {
        by = 1;
        break;
      }
      case 'up':
      case 'k': {
        by = -1;
        break;
      }
      case 'space':
      case 'f':
      case 'pagedown': {
        by = page();
        break;
      }
      case 'b':
      case 'pageup': {
        by = -page();
        break;
      }
      case 'd': {
        by = half();
        break;
      }
      case 'u': {
        by = -half();
        break;
      }
      case 'g':
      case 'home':
      case '<': {
        by = -top();
        break;
      }
      case 'G':
      case 'end':
      case '>': {
        // the end is where following resumes, and a reader already on it moves by
        // nothing and so writes no offset for the box to hear: say it directly, as `F` does
        tailState?.set(true);
        by = maxTop() - top();
        break;
      }
      case 'left':
      case 'right': {
        if (wrap) {
          return;
        }
        const shift = Math.max(1, Math.floor((textWidth ?? 2) / 2));
        const next = Math.max(0, column + (key.name === 'left' ? -shift : shift));
        if (next !== column) {
          column = next;
          refresh();
          // every row is drawn from another column, with no offset to say so
          viewport.moved();
        }
        event.stop();
        return;
      }
      case '/':
      case '&': {
        typing = { draft: '', kind: key.name === '&' ? 'filter' : 'search' };
        drawStatus();
        event.stop();
        return;
      }
      case 'm':
      case "'": {
        marking = key.name === 'm' ? 'set' : 'jump';
        drawStatus();
        event.stop();
        return;
      }
      case 'F': {
        // `less`'s `F`, which follows, here a switch: only where there is a tail to
        // follow, so an element without one lets the key reach the app
        if (tailState === undefined) {
          return;
        }
        tailState.set(!following());
        // a follow resumed puts the cursor on the newest line, though no offset moved to say so
        syncCursor();
        drawStatus();
        event.stop();
        return;
      }
      case 'n':
      case 'N': {
        if (query === undefined) {
          return;
        }
        step(key.name === 'n');
        event.stop();
        return;
      }
      case 'escape': {
        // the search first and then the filter, so one Escape undoes the last thing
        // typed: a reader who searched inside a filter is back in the filter
        if (query !== undefined) {
          clear();
        } else if (filterQuery !== undefined || filterFailure !== undefined) {
          setFilter('');
        } else {
          return;
        }
        event.stop();
        return;
      }
      case 'q': {
        if (!opts.onQuit) {
          return;
        }
        event.stop();
        opts.onQuit();
        return;
      }
      default: {
        return;
      }
    }

    // the scroll box's own rule: a key is claimed only where there is somewhere
    // to go, so a document that fits hands Space on to whatever is around it --
    // and is claimed even where the move is zero, so `g` at the top is still ours
    if (maxTop() <= 0) {
      return;
    }
    goTo(top() + by);
    event.stop();
  };

  // a `State` an app handed over is written by it too, and the label under the
  // pager has to follow. One the pager made is written here and by the box, which
  // are each followed by a redraw of their own
  if (opts.tail instanceof State) {
    createEffect(() => {
      (opts.tail as State<boolean>).get();
      untrack(() => {
        syncCursor();
        drawStatus();
      });
    });
  }

  if (cursorState !== undefined) {
    // a `State` an app handed over is the way it moves the cursor, and heard like `tail`: what it
    // writes is put on the nearest line shown, and the value is written back where that differs
    const wanted = untrack(() => cursorState.get());
    cursorDoc = Number.isInteger(wanted) ? wanted : undefined;
    settleCursor();
    if (opts.cursor instanceof State) {
      createEffect(() => {
        const want = cursorState.get();
        untrack(() => {
          if (want === cursorDoc) {
            return;
          }
          if (shown() === 0) {
            publish(undefined);
          } else if (want === undefined || !Number.isInteger(want)) {
            publish(cursorDoc);
          } else {
            moveCursor(shownFrom(Math.max(0, want - dropped)), false);
          }
        });
      });
    }
  }

  drawStatus();

  const pager: Pager = {
    accept,

    append,

    clear,

    get current() {
      return current;
    },

    get cursor() {
      return cursorDoc;
    },

    describe(router: InputRouter, help: { group?: string } = {}): () => void {
      const group = help.group;
      const list: Array<[string, string, number]> = [
        ['up', cursorState === undefined ? __`scroll` : __`previous line`, 0],
        ['down', cursorState === undefined ? __`scroll` : __`next line`, 0],
        ['space', __`page down`, 1],
        ['b', __`page up`, 1],
        ['d', __`half page down`, 0],
        ['u', __`half page up`, 0],
        ['g', __`top`, 0],
        ['G', __`bottom`, 0],
        ['/', __`search`, 2],
        ['&', __`filter`, 2],
        ['m', __`set mark`, 0],
        ["'", __`go to mark`, 0],
        ['n', __`next match`, 1],
        ['N', __`previous match`, 1],
      ];
      if (tailState !== undefined) {
        list.push(['F', __`follow`, 2]);
      }
      if (!wrap) {
        list.push(['left', __`scroll sideways`, 0], ['right', __`scroll sideways`, 0]);
      }
      if (opts.onQuit) {
        list.push(['q', __`quit`, 3]);
      }
      const off = list.map(([keys, description, priority]) =>
        router.describe(keys, { description, group, priority, scope: host })
      );
      return () => {
        for (const dispose of off) {
          dispose();
        }
      };
    },

    element: host,

    get error() {
      return found.error;
    },

    filter: setFilter,

    get filterError() {
      return filterFailure?.error;
    },

    get filterQuery() {
      return filterQuery;
    },

    get following() {
      return following();
    },

    lineAt(index: number): string | undefined {
      return Number.isInteger(index) ? lines[index - dropped] : undefined;
    },

    get lineCount() {
      return lines.length;
    },

    get matchCount() {
      return found.matches.length;
    },

    next: () => step(true),

    previous: () => step(false),

    get query() {
      return query;
    },

    search: run,

    get shownCount() {
      return shown();
    },

    write,
  };
  return pager;
}

/**
 * Takes every child off an element.
 *
 * Backwards, so that removing at `i` cannot move anything still to be looked at:
 * `children` is the live array, which is the reason the scroll box's own prune
 * loop runs backwards too.
 */
function empty(element: Element): void {
  for (let i = element.children.length - 1; i >= 0; i--) {
    element.removeChild(element.children[i]!);
  }
}

/** One run of a row's text, which never wraps: the row is already cut to fit. */
function piece(value: string, cls: string): Element {
  return text(value, { class: cls, 'flex-shrink': 0, 'white-space': 'nowrap' });
}

/** What `page()` takes beyond a pager's own options. */
export interface PageOptions extends Omit<PagerOptions, 'content' | 'onQuit'>, StyledOptions {
  /**
   * Track the mouse, so the wheel scrolls and the thumb drags. Defaults to `false`.
   *
   * Off because a terminal reporting the mouse stops doing its own selection, and
   * copying a line out of a document is one of the things a pager is for. `less`
   * makes the same call and asks for `--mouse`.
   */
  mouse?: boolean;
  /**
   * Milliseconds between frames. Defaults to the renderer's thirty a second.
   *
   * Worth naming in a test, for the reason `MountOptions.frameMs` gives.
   */
  frameMs?: number;
  /** Where keys come from. Defaults to the terminal's input. */
  stdin?: InputStream;
  /** The terminal to take over. Defaults to the process's. */
  terminal?: Terminal;
}

/**
 * Pages a document on the whole screen until `q`, the way `gum pager` does.
 *
 * The alternate screen, so the log the reader was looking at is exactly where it
 * was afterwards. `q` and Ctrl-C both resolve it, since leaving is the only thing
 * either can mean here.
 *
 * Where there is no terminal on both sides -- output piped, or a stdin nobody is
 * typing into -- the document is **written out as it was given** and the promise
 * resolves, which is what `less` does when its output is not a terminal: the
 * reader is somebody's `grep`, and what they want is the text.
 * A file that took only part of it rejects the promise (SIG-672), since
 * `page() > out.txt` is a document and exiting 0 over half of one is the defect.
 *
 * @param content - The document.
 * @param opts - How to show it, and where.
 * @returns Settled when the reader leaves.
 */
export function page(content: string | readonly string[], opts: PageOptions = {}): Promise<void> {
  const terminal = opts.terminal ?? defaultTerminal;
  const stdin = opts.stdin ?? terminal.stdin;

  if (!canReadKeys({ stdin, terminal })) {
    const body = typeof content === 'string' ? content : content.join('\n');
    if (body !== '') {
      // a document, and `mycli log > out.txt` is the case: through `writeTo()` so a
      // file that took only part of it is a rejection rather than an exit 0 over a
      // cut-off one (SIG-672). A rejection and not a throw, since this returns a promise
      try {
        writeTo(terminal.stdout, body.endsWith('\n') ? body : `${body}\n`);
      } catch (err) {
        return Promise.reject(err);
      }
    }
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    let done = false;
    let pager: Pager | undefined;
    // both unset while `render()` runs, and a handler that throws during the first
    // frame is reported from inside it: `finish()` is called before either exists
    let view: Renderer | undefined;
    let input: InputRouter | undefined;

    const backend = createFullscreenCanvas({ terminal });
    const cascade = themedCascade(opts);
    view = render(
      () => {
        pager = createPager({
          ...opts,
          content,
          onQuit: () => finish(),
          props: { ...opts.props, 'flex-grow': 1 },
        });
        return box({ 'flex-direction': 'column', height: '100%' }, pager.element);
      },
      {
        backend,
        cascade,
        colorLevel: colorLevelOf(opts, opts.terminal),
        colorScheme: opts.colorScheme,
        frameMs: opts.frameMs,
        onError: (error) => fail(error),
        reducedMotion: opts.reducedMotion,
        terminal,
      }
    );
    if (done) {
      view.dispose();
      return;
    }
    input = createInput({
      hiddenBySheet: hiddenBySheet(cascade),
      root: view.root,
      stdin,
      terminal,
      ...(opts.mouse ? { mouse: { surface: view.backend } } : {}),
    });

    /** Gives the screen and stdin back, once: `false` if that has already happened. */
    function giveBack(): boolean {
      if (done) {
        return false;
      }
      done = true;
      input?.stop();
      view?.dispose();
      return true;
    }

    function finish(): void {
      if (giveBack()) {
        resolve();
      }
    }

    // a function of its own rather than `finish(error)`, because a handler may
    // throw `undefined`, and that is a failure rather than the reader leaving
    function fail(error: unknown): void {
      if (giveBack()) {
        reject(error instanceof Error ? error : new Error(errorMessage(error), { cause: error }));
      }
    }

    input.bind((event) => {
      if (isAbort(event.key)) {
        event.stop();
        finish();
      }
    });
    input.onEnd((error) => (error === undefined ? finish() : fail(error)));
    // `onFocusChange` is the app's, and a throw out of the executor would reject
    // the promise without giving the screen or stdin back
    try {
      input.focus.focus(pager?.element);
    } catch (error) {
      fail(error);
    }
  });
}
