import { Q as InputStream, Z as InputRouter, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
/** How a query is read. */
type PagerSearchMode = "literal" | "regex";
interface PagerOptions {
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
  props?: ElementPropsWithout<"onKey">;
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
interface PagerMatch {
  /** End of the match, exclusive. Equal to `start` for a zero-length match. */
  readonly end: number;
  /** Zero-based line. */
  readonly line: number;
  readonly start: number;
}
/** What a search found, or why it could not run. */
interface PagerSearchResult {
  /** The pattern's own complaint, for a regular expression that did not compile. */
  readonly error?: string;
  /** In document order. */
  readonly matches: readonly PagerMatch[];
  /** Whether the search stopped at `MAX_MATCHES` rather than at the end. */
  readonly truncated: boolean;
}
/** What `createPager()` returns. */
interface Pager {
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
  describe(router: InputRouter, help?: {
    group?: string;
  }): () => void;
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
 * Builds a pager.
 *
 * The element is a column: the scroll box, which takes the room there is, and a
 * one-row status line under it. Give the element a height -- in props, or from
 * the box it sits in -- because a window is what it is.
 *
 * @param opts - The document and how to show it.
 * @returns The pager.
 */
declare function createPager(opts: PagerOptions): Pager;
/** What `page()` takes beyond a pager's own options. */
interface PageOptions extends Omit<PagerOptions, "content" | "onQuit">, StyledOptions {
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
declare function page(content: string | readonly string[], opts?: PageOptions): Promise<void>;
export { PagerSearchMode as a, page as c, PagerOptions as i, Pager as n, PagerSearchResult as o, PagerMatch as r, createPager as s, PageOptions as t };