/**
 * Whether a cluster is where a line may break: U+0020 and a tab, and no other
 * blank.
 *
 * A non-breaking, figure, narrow no-break or ideographic space is an ordinary
 * character here, part of the word beside it -- which is the point of the ones
 * that say they do not break. It is asked in one place so that `wrap()` and
 * whatever wraps cells of its own, which a decrypt has to, cannot come to
 * disagree about which blanks those are.
 *
 * @param text - A cluster's text.
 * @returns Whether `wrap()` breaks at it.
 */
export declare function isBreakSpace(text: string): boolean;
/**
 * What a wrapped line has to put back.
 *
 * Wrapping styled text means breaking in the middle of it, and a style left
 * open across a break bleeds into the margin -- which for a background color is
 * visible, and for anything reading the output line by line is wrong. So each
 * line closes what it left open and the next one opens it again, and knowing
 * what to open again means knowing what was in effect at the break.
 *
 * That is not the same as replaying every sequence seen so far. `ESC[31m`
 * followed by `ESC[32m` leaves green in effect, not both, and `ESC[0m` leaves
 * nothing. Attributes replace each other within a slot, so the state is one
 * entry per slot rather than a list of sequences.
 */
interface SgrState {
  /** Whether anything at all is in effect. */
  readonly active: boolean;
  /** Reads the sequence that turns off everything in effect. */
  close(): string;
  /** Reads the sequence that puts back everything in effect. */
  open(): string;
  /** Applies one SGR sequence. Anything else is ignored. */
  apply(sequence: string): void;
  /** Forgets everything in effect. */
  reset(): void;
}
/**
 * Whether a sequence is one this state models.
 *
 * The wrapper has to be able to ask. A sequence `apply()` records survives a
 * break by being closed and opened again, so dropping the text it was written in
 * loses nothing; one it ignores survives only by being written out, and dropping
 * it deletes what it said. Asked here rather than re-read at the call site,
 * because two readings of "is this an SGR" are two readings that drift apart.
 *
 * @param sequence - The sequence to read.
 * @returns Whether `apply()` would do anything with it.
 */
export declare function isSgr(sequence: string): boolean;
/**
 * Tracks what a stream of SGR sequences leaves in effect.
 *
 * @returns The state, empty.
 */
export declare function createSgrState(): SgrState;
/**
 * One piece of styled text that nothing is allowed to break inside.
 *
 * There are two kinds and they are handled in opposite ways. A `sequence`
 * occupies no columns and must survive verbatim or in a form the state tracker
 * rebuilds. A `cluster` is one thing a terminal draws, of a known width, and is
 * the smallest thing a line can be broken between.
 */
interface Token {
  text: string;
  type: "cluster" | "sequence";
  width: number;
}
/**
 * Splits styled text into the pieces a wrapper may reorder and the pieces it may
 * not touch.
 *
 * This is what neither `graphemes()` nor `strip()` can do on its own.
 * Segmenting the raw text would make `[`, `3`, `1`, and `m` into characters to
 * be counted and wrapped; stripping first would lose the styling the output is
 * supposed to keep. So the sequences are found first and everything between them
 * is segmented.
 *
 * @param text - The text to split.
 * @returns The tokens, in order.
 */
export declare function tokenize(text: string): Token[];
/** What a terminal is assumed to be when there is no terminal to ask. */
export declare const DEFAULT_WIDTH = 80;
/**
 * How wide generated output is allowed to get.
 *
 * A line of prose is hard to read much past this, and a maximized window on a
 * wide display is three times it -- so a terminal's width is a ceiling on how
 * much room there is, not an instruction to use all of it.
 */
export declare const MAX_WIDTH = 100;
/**
 * What `terminalWidth()` reads to say how wide the terminal is: the stream, `COLUMNS`, a fallback,
 * and a cap.
 */
export interface TerminalWidthOptions {
  /** The environment to read `COLUMNS` from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** What to use when there is nothing to ask. Defaults to 80. */
  fallback?: number;
  /** The widest result. Defaults to 100; pass `Infinity` for no cap. */
  max?: number;
  /** The stream to measure. Defaults to `process.stdout`. */
  stream?: {
    columns?: number;
  };
  /**
   * Whether the stream's own width outranks `COLUMNS`, which is then what is used
   * when the stream reports none. Off by default. It is for a stream that is a
   * live terminal: its width is the screen and moves when the window does, while
   * an exported `COLUMNS` is whatever the shell last said.
   */
  streamFirst?: boolean;
}
/**
 * How many columns there are to write into.
 *
 * `process.stdout.columns` is the answer when there is a terminal. When there is
 * not -- a pipe, a file, a CI log -- there is no width to detect, and 80 is the
 * convention for what to assume.
 *
 * `COLUMNS` is read first, because it is how a caller says what to use when the
 * stream cannot be asked, and how a test says it without a pseudo-terminal.
 * `streamFirst` swaps the two for a caller that knows the stream is a terminal.
 *
 * @param opts - Where to read the width from.
 * @returns The number of columns.
 */
export declare function terminalWidth(opts?: TerminalWidthOptions): number;
/**
 * How `wrap()` breaks a text: the width, the indentation, and whether a word too long for a line
 * is broken.
 */
export interface WrapOptions {
  /**
   * Whether the text is what is left of a longer one after a row that ended where
   * `wrapRows()` said it did, rather than a text of its own. Off by default.
   *
   * Its first line is then the next row of that wrap and not the first line of
   * anything: it has the room and the hanging indent a row after the first has,
   * and the blanks in front of its first word are not indentation, since what
   * dropped the ones a break leaves behind was the break. Without it the same
   * text wraps as a new one would -- a row that starts with something that takes
   * no columns, and a blank run after it, is a line of indentation.
   *
   * It is for an end inside a paragraph. An end past a newline starts a new one,
   * whose blanks *are* indentation and which `continued` would drop: see
   * `WrappedRows.ends`.
   */
  continued?: boolean;
  /**
   * Whether to break a word too long for a line of its own. On by default: a
   * path or a URL longer than the terminal is wide is the case that makes this
   * matter, and letting it run past the edge is what wrapping was supposed to
   * prevent. Off, such a word overflows on a line of its own.
   */
  hard?: boolean;
  /**
   * Added to every line after the first, on top of `indent`. This is the
   * hanging indent a two-column list is made of: the first line carries the
   * term, and what wraps under it lines up with the definition.
   *
   * The first line means the first line of the output, not the first line of
   * each paragraph. The term it hangs from is printed once, so everything
   * under it lines up -- including what follows a newline already in the text.
   */
  hangingIndent?: number | string;
  /** Added to the front of every line. Counts against the width. */
  indent?: number | string;
  /** The column to wrap at. Defaults to `terminalWidth()`. */
  width?: number;
}
/**
 * Wraps text to a column count, keeping the styling and the characters intact.
 *
 * Three things make this more than splitting on spaces:
 *
 * - A break may not fall inside an escape sequence or inside a grapheme
 *   cluster. Both are found rather than assumed, so a flag emoji and a
 *   `ESC[38;2;...m` each come out whole.
 * - A style open at a break is closed at the end of that line and opened again
 *   on the next, so nothing bleeds into an indent or into whatever reads the
 *   output a line at a time.
 * - A column is not a character. `日本語` is three characters and
 *   six columns, and wrapping to the wrong one of those is how a table stops
 *   lining up.
 *
 * Newlines already in the text are kept, each line wrapped on its own, and the
 * styling carries across them. A tab is treated as one space: how wide a tab is
 * depends on the column it lands in, and wrapping is the thing that moves it.
 *
 * Trailing whitespace is dropped from every line, including a line that did not
 * need wrapping. A terminal draws nothing for it, it is what a break at a space
 * would leave behind anyway, and leaving it makes a measured line wider than
 * what anybody can see. Leading whitespace is kept: that is indentation. The
 * one exception is indentation that leaves no room for the line's first
 * character, which is dropped rather than written out as a line of nothing but
 * spaces, wider than the width.
 *
 * A width that is `NaN`, zero or negative holds nothing, so the answer is the
 * empty string, which is what `truncate()` answers too. `Infinity` wraps nothing.
 *
 * @param text - The text to wrap.
 * @param opts - The width to wrap at, or the options.
 * @returns The wrapped text.
 */
export declare function wrap(text: string, opts?: WrapOptions | number): string;
/** The rows of a wrap, and where in the text each one stopped. */
export interface WrappedRows {
  /**
   * For each row, the offset into the text where the next row's input begins:
   * just past everything the row took **and** the blanks the break after it
   * dropped, so `text.slice(ends[i])` is what is left to wrap and starts on the
   * first thing row `i + 1` takes. A row that ends where a newline was ends
   * past the newline, and the last row ends at `text.length`.
   *
   * A word too long for a line is broken between clusters, so a row can end
   * inside a word. The sequences a row passed -- among its own text, and in the
   * blanks dropped after it -- are all before its end, so applying every
   * sequence in `text.slice(0, ends[i])` to a `createSgrState()` gives the
   * styling row `i + 1` opens with.
   *
   * What follows an end wraps as the rest of this wrap when it is wrapped from the
   * styling that was in effect, with `continued: true` -- unless the end is past a
   * newline (`text[ends[i] - 1] === '\n'`). That is a paragraph of its own, whose
   * leading blanks are indentation, so it is wrapped with `continued` off, which is
   * exact when there is no `hangingIndent` (apart from a line that is nothing but
   * blanks while a style is open, which comes out as the style and not as an empty
   * row). With a `hangingIndent` neither is exact -- `continued` loses the
   * indentation and the other takes the first line's room and indent -- so wrap
   * the whole text, or cut inside a paragraph.
   */
  ends: number[];
  /** The rows, exactly as `wrap()` joins them: `rows.join('\n') === wrap(text, opts)`. */
  rows: string[];
}
/**
 * Wraps text like `wrap()` and says where in the text each row stopped.
 *
 * The same walk with its offsets kept rather than thrown away, so there is one
 * wrapper and the answer to "where did that row end" cannot disagree with where
 * it was broken. What it is for is text that arrives in pieces: a row that is not
 * the last can no longer change, so everything before its `end` can be dropped
 * and the rest wrapped on its own, in a time that does not grow with how much has
 * come before.
 *
 * Only `text.slice(ends[i])` wrapped afresh agrees with the rest of this wrap
 * when the blanks dropped at a break carried nothing but styling. A sequence
 * `wrap()` cannot reopen -- an OSC 8 hyperlink -- travels with the word after the
 * break, and resuming at the word leaves it behind. Nor can a row be started at a sequence
 * that follows a cluster wider than the room (`日` where one column is all there
 * is): the sequences are written on the row after it, in the word, and a text
 * that starts with them reads them as indentation.
 *
 * @param text - The text to wrap.
 * @param opts - The width to wrap at, or the options.
 * @returns The rows and the offset each one ends at.
 */
export declare function wrapRows(text: string, opts?: WrapOptions | number): WrappedRows;
/**
 * Where the ellipsis goes when a line does not fit.
 *
 * The same four `text-overflow` accepts, because this is what honours it: one
 * reader of the property and one implementation of what cutting a line means.
 */
export type TruncateMode = "clip" | "ellipsis" | "ellipsis-start" | "ellipsis-middle";
/** The character a cut line is marked with. One column, and drawn everywhere. */
export declare const ELLIPSIS = "…";
/**
 * What a cut line is marked with where only ASCII may be drawn: three columns,
 * for a terminal that `unicodeSupported()` says cannot be trusted with `…`.
 */
export declare const ASCII_ELLIPSIS = "...";
/** How a line is cut, beyond where the mark goes. */
export interface TruncateOptions {
  /**
   * Mark the cut with `...` rather than `…`, for a component drawing in ASCII
   * only. The three dots are kept back from the width as the one column of `…`
   * is, so a width of three is the dots alone and a narrower one is clipped.
   */
  ascii?: boolean;
}
/**
 * Cuts text down to a width, in columns, marking where it was cut.
 *
 * By grapheme cluster rather than by character: slicing in the middle of a
 * surrogate pair leaves half a code point, and slicing before a combining mark
 * leaves the mark to attach itself to whatever follows. A cluster that would
 * straddle the edge is dropped rather than half drawn, so the result is never
 * *wider* than asked for -- it may be one column narrower, which is what a wide
 * character costs.
 *
 * `clip` cuts and marks nothing, which is the CSS default and what a caller
 * wants when the edge itself says there is more. The other three keep one column
 * back for the ellipsis, so a width of one is the ellipsis alone -- or with
 * `ascii`, three columns for `...`.
 *
 * @param text - The text.
 * @param width - The most columns it may take.
 * @param mode - Where the mark goes. `ellipsis` by default.
 * @param opts - `ascii` to mark the cut with `...`.
 * @returns The text, no wider than `width`.
 */
export declare function truncate(text: string, width: number, mode?: TruncateMode, opts?: TruncateOptions): string;
/**
 * How the columns of a line too wide for its box are divided.
 *
 * The head keeps the first `head` columns and the tail the last `tail`, with
 * `marker` between them -- so `head + stringWidth(marker) + tail` is the whole
 * budget and a `tail` of zero is a cut at the end.
 */
export interface Cut {
  /** Columns kept from the start. */
  head: number;
  /** What marks the cut, or `''` where nothing does. */
  marker: string;
  /** Columns kept from the end. */
  tail: number;
}
/**
 * Where a line too wide for its box is cut, and what marks the cut.
 *
 * The whole of what `text-overflow` *means*, with no text in it -- and it is a
 * function of its own because two things honour that property and neither one's
 * walk is the other's. `truncate()` walks grapheme clusters, because slicing a
 * string in the middle of a surrogate pair leaves half a code point. The decrypt
 * component walks **cells**, because a cell is not a cluster -- `ASCII.wide` hides
 * one two-column character with two narrow glyphs -- so there is no
 * cluster-to-cell correspondence to map an answer about clusters back through.
 *
 * What the two must not disagree about is the arithmetic, and this is the
 * arithmetic: which columns survive and what goes between them. Written once for
 * the reason `readRoutes()` and `isSgr()` are -- two readers of one rule is how
 * the two come to answer differently, and here they would answer differently
 * about where `ellipsis-middle` puts its odd column, which nothing in a build
 * catches.
 *
 * `clip` cuts and marks nothing, which is CSS's default and what a caller wants
 * when the edge itself says there is more. The other three keep the marker's
 * columns back -- one for `…`, three for `ascii`'s `...` -- so a width of exactly
 * the marker is the marker alone, a narrower one has no room to mark the cut and
 * is clipped, and a width that is no width keeps nothing at all, which is what
 * makes this safe to ask before anything has checked.
 *
 * @param width - The most columns the line may take.
 * @param mode - Where the mark goes. `ellipsis` by default.
 * @param opts - `ascii` to mark the cut with `...`.
 * @returns How to divide the budget.
 */
export declare function cutAt(width: number, mode?: TruncateMode, opts?: TruncateOptions): Cut;
export type { SgrState, Token };