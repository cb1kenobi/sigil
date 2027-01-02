import { t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
import { n as Highlighter } from "./token-abc79e87.mjs";
/** What one step of an edit script does. */
type DiffOp = "add" | "equal" | "remove";
/** One step of an edit script: an item both sides have, or one only a side has. */
interface DiffChange {
  op: DiffOp;
  value: string;
}
/** Whether a line of a hunk is on both sides, or only on one. */
type DiffLineKind = "add" | "context" | "remove";
/** A line of a hunk, and where it sits in the files it came from. */
interface DiffLine {
  kind: DiffLineKind;
  /** The line number in the new file. Absent for a removed line. */
  newNumber?: number;
  /** The line number in the old file. Absent for an added line. */
  oldNumber?: number;
  /**
   * Whether the line ends its side of the file with no newline after it, which a
   * patch says with `\ No newline at end of file` under it. A context line that
   * has it is the last line of both sides. Set only where a patch said so.
   */
  noNewline?: boolean;
  /** The line, with no line ending. */
  text: string;
}
/** A run of changed lines and the context around them, as a patch writes it. */
interface DiffHunk {
  /** What follows the closing `@@`, which a patch uses for the enclosing function. */
  heading?: string;
  lines: DiffLine[];
  newLines: number;
  newStart: number;
  oldLines: number;
  oldStart: number;
  /**
   * The hunk as its patch wrote it, the `@@` line first: each line without its
   * `\n` and exactly as it was otherwise, a `\r` and `\ No newline at end of
   * file` included. Set by `parsePatch()`, and what `hunkPatch()` writes back.
   */
  source?: string[];
}
/** The hunks of one file, and the names its patch gave the two sides. */
interface DiffFile {
  /**
   * Whether git said the file is binary (`Binary files ... differ`, or a `GIT
   * binary patch`), which leaves it no hunks to show or apply.
   */
  binary?: boolean;
  /**
   * The lines before the file's first hunk, as its patch wrote them: from
   * `diff --git` where git began the file, through `index`, the mode, rename and
   * binary lines, to `---` and `+++` where there are any -- a binary file and a
   * pure rename have none. Set by `parsePatch()`, and what
   * `hunkPatch()` puts above a hunk -- `new file mode` and `--- /dev/null` are what
   * tell `git apply` to create the path rather than look for it.
   */
  header?: string[];
  hunks: DiffHunk[];
  newName?: string;
  oldName?: string;
}
/**
 * What `diffView()` is asked to show: two texts, a unified patch, or the files of
 * one that `parsePatch()` has already read.
 */
type DiffInput = {
  new: string;
  newName?: string;
  old: string;
  oldName?: string;
} | {
  patch: string;
} | {
  files: readonly DiffFile[];
};
/** How the two sides are set out. */
type DiffLayout = "side-by-side" | "unified";
/**
 * What a line too long for its room becomes.
 *
 * - `columns` folds it onto more rows at exactly the room's width, mid-word,
 *   every space kept: what `git diff` looks like through `less`.
 * - `words` folds it at a space where it has one, and drops the run of spaces a
 *   fold lands in, so a line padded out with spaces -- a Markdown table's row --
 *   does not fold into rows of nothing. A word longer than a row is folded by
 *   columns.
 * - `none` keeps it on one row, cut at the edge with `…` where it goes on, from
 *   `offset` columns in: a diff scrolled sideways.
 */
type DiffWrap = "columns" | "none" | "words";
interface DiffOptions extends StyledOptions {
  /**
   * Lines of context kept around a change when the input is two texts. A patch
   * brings the context it was written with. Defaults to 3.
   */
  context?: number;
  /** The environment to read the terminal from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /**
   * Says which stretches of a text are which tokens, for syntax highlighting --
   * the same hook, with the same spans, as `multiline()`'s.
   *
   * Called with a whole side of the diff, line endings made `\n`: the old text
   * and the new text when the input is two texts, and the old and the new side of
   * each hunk when it is a patch, since a patch holds nothing between its hunks.
   * Its second argument is `lang`, or else the extension of the file's name where
   * the input gives one -- so `highlightCode()` from
   * `@ttylabs/sigil/components/highlight` colours each file of a `git diff` in its
   * own language. A token is drawn in its role on an added or removed line and
   * left muted on a context one.
   */
  highlight?: Highlighter;
  /**
   * Whether the changed stretch of a line that was edited is set apart from the
   * rest of it. Defaults to true.
   */
  intraline?: boolean;
  /**
   * The language the texts are in, handed to `highlight` as its second argument.
   * Defaults to the extension of each file's name, where the input names one:
   * `ts` for `src/diff.ts`.
   */
  lang?: string;
  /** Which arrangement to draw. Defaults to `unified`. */
  layout?: DiffLayout;
  /** Whether each line is numbered. Defaults to true. */
  lineNumbers?: boolean;
  /**
   * With `wrap: 'none'`, how many columns of every line's text are left out
   * before the first one drawn: how far the diff is scrolled sideways. The gutter
   * and the marker are not scrolled. Defaults to 0; a negative or fractional
   * value is brought to the whole number at or above zero below it.
   */
  offset?: number;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /** How many columns the diff spans. Defaults to `terminalWidth()`. */
  width?: number;
  /** What a line too long for its room becomes. Defaults to `columns`. */
  wrap?: DiffWrap;
}
/**
 * The narrowest a diff may be and still be drawn side by side.
 *
 * Each half then has about 28 columns, of which a gutter takes six, the marker one
 * and the separator three between them -- twenty columns of code a side, which is
 * the least that shows a line well enough for two of them to be compared. Under it
 * the view is drawn unified, which is a layout that has the whole width for the
 * one line.
 */
declare const DIFF_SIDE_BY_SIDE_MIN_WIDTH = 60;
/**
 * The shortest edit script from one list of strings to another.
 *
 * Myers' O(ND) algorithm, after trimming what the two share at either end -- the
 * overwhelmingly common case of a diff is a small change in the middle of a long
 * file, and the trim makes that cost nothing. Past `MAX_EDITS` the search is given
 * up on and the middle is a removal of the old followed by an addition of the new:
 * a correct script that is not the shortest, which is the right trade for two
 * files so different that the shortest one is not worth a quadratic table.
 *
 * @param a - The old items.
 * @param b - The new items.
 * @returns The script, in order, with `equal` for an item both have.
 */
declare function diffSequence(a: readonly string[], b: readonly string[]): DiffChange[];
/**
 * The line-by-line edit script from one text to another.
 *
 * @param oldText - The old text.
 * @param newText - The new text.
 * @returns The script, one step per line.
 */
declare function diffLines(oldText: string, newText: string): DiffChange[];
/**
 * The hunks that show a change, with some lines of context around each.
 *
 * Two changes whose context would meet are one hunk, which is what a patch does:
 * the lines between them are shown rather than skipped over with a header that
 * hides two lines.
 *
 * @param oldText - The old text.
 * @param newText - The new text.
 * @param opts - How many lines of context. Defaults to 3.
 * @returns The hunks, none where the texts are the same.
 */
declare function diffHunks(oldText: string, newText: string, opts?: {
  context?: number;
}): DiffHunk[];
/**
 * A unified patch, read.
 *
 * The narrowest reading that covers `diff -u` and `git diff`: `---` and `+++`
 * name a file, `@@` opens a hunk, and the hunk's own line counts say where it
 * ends -- which is what lets a removed line that starts `-- ` be told from a file
 * header. A `diff --git` line also begins a file, since that is git's own
 * boundary, and a file git began is kept with no hunks at all: a binary file, a
 * rename with no change of content, a mode change and an empty new file are each
 * a file git said something about. Its names are the two on that line until a
 * `---` and `+++` give them. `\ No newline at end of file` is the
 * {@link DiffLine.noNewline} of the line above it.
 *
 * Every file keeps the lines before its first hunk as {@link DiffFile.header} and
 * every hunk its own lines as {@link DiffHunk.source}, each exactly as written but
 * for the `\n`, which is what lets `hunkPatch()` write one hunk back for
 * `git apply`. Everything else outside a hunk (a commit message, a signature) is
 * skipped. Not read: what a rename or a mode line says, a binary patch's data,
 * combined diffs, and the context format.
 *
 * @param patch - The patch.
 * @returns The files in it: none where it holds no hunk and no `diff --git`.
 */
declare function parsePatch(patch: string): DiffFile[];
/**
 * One hunk as a patch of its own, under its file's header: what `git apply`
 * takes to apply that hunk and no other, which is how a hunk is staged
 * (`git apply --cached`) and unstaged (`--cached --reverse`), the way
 * `git add -p` does it.
 *
 * What `parsePatch()` kept is written back exactly: the file's
 * {@link DiffFile.header} -- a new file's `new file mode` and `--- /dev/null` are
 * what make git create the path rather than look for it -- and the hunk's
 * {@link DiffHunk.source}, its counts unchanged, since applying it alone is what
 * they describe, and its `\r` and `\ No newline at end of file` kept, since a
 * hunk without them is a different hunk. A file or a hunk that was not read from
 * a patch, such as one from `diffHunks()`, is written from what it holds: `---`
 * and `+++` from its names, and a line a sign and its text, with
 * {@link DiffLine.noNewline} written as the line git writes for it. So a hunk
 * whose `lines` an app has changed is written from them once its `source` is
 * deleted, and from the source while it is there.
 *
 * @param file - The file the hunk is in.
 * @param hunk - The hunk.
 * @returns The patch, ending in a newline as git's own do.
 */
declare function hunkPatch(file: DiffFile, hunk: DiffHunk): string;
/** What {@link hunkLinesPatch} is told beyond the lines. */
interface HunkLinesOptions {
  /**
   * Whether the patch is for `git apply --reverse`, which is how a staged change
   * is unstaged. Then the file the patch is applied to is the hunk's new side, so
   * the lines left out are the other kind: an unselected added line stays as it
   * is -- it is context -- and an unselected removed line is dropped.
   */
  reverse?: boolean;
}
/**
 * Some of one hunk's lines as a patch of their own: what `git apply --cached`
 * takes to stage those lines and leave the rest of the hunk where it is, which is
 * what `git add -p` does after `e`, and `--reverse` takes to unstage them.
 *
 * `selected` names lines of `hunk.lines` by their position. A selected added or
 * removed line is written as it is. A line that is not selected is left as the
 * file the patch is applied to has it -- the index, when staging: an added line
 * is not written at all, and a removed line is written as context, since it is
 * still there. With `reverse` it is the other way round, for the new side is the
 * one applied to. A selected context line changes nothing and is ignored.
 *
 * The hunk's counts are written again from the rows, and the position they are
 * anchored at is the side that is applied to. The file's {@link DiffFile.header}
 * and the hunk's {@link DiffHunk.source} are used as {@link hunkPatch} does, so a
 * `\r` and `\ No newline at end of file` survive.
 *
 * A patch cannot say everything a selection might ask for, and two are refused
 * with an `Error` rather than written as something else:
 *
 * - A line with no newline ends its side of the file, so nothing can follow it
 *   there. Selecting a line added after one that is not selected -- `-a`, `+a`
 *   and `+b` over a file that lacked its last newline, with only `+b` chosen --
 *   would write one, and the selection has to take the line that ends it too.
 * - A file the patch creates or deletes is staged whole or not at all where the
 *   header says so: a deleted file with some lines left in it is not a deletion,
 *   and the rewritten header it would need is not something to guess at. That is
 *   `deleted file mode` when staging, and `new file mode` with `reverse`.
 *
 * No context is added, so a hunk read with none (`-U0`) is written with none,
 * as `hunkPatch()` writes it, and what `git apply` makes of that is the same
 * either way.
 *
 * @param file - The file the hunk is in.
 * @param hunk - The hunk.
 * @param selected - The positions in `hunk.lines` of the lines to apply.
 * @param opts - Whether the patch is for unstaging.
 * @returns The patch, ending in a newline, or nothing where no added or removed
 *   line is selected.
 * @throws A `RangeError` for a position that is not one of the hunk's lines, and
 *   an `Error` for a selection the patch cannot write, as above.
 */
declare function hunkLinesPatch(file: DiffFile, hunk: DiffHunk, selected: Iterable<number>, opts?: HunkLinesOptions): string | undefined;
/**
 * The stretches of two lines that are not the same, found by words.
 *
 * Words rather than characters because a character diff of two edited lines
 * matches the letters the words happen to share, and the result is confetti. A
 * run of letters, a run of space and a single mark are each a token. Two lines
 * that share less than a third of their text are not edits of one another, and
 * nothing is marked: a whole line set apart is no emphasis at all. A gap of
 * nothing but whitespace between two changed stretches is part of the change.
 *
 * @param oldLine - The old line.
 * @param newLine - The new line.
 * @returns The `[start, end)` code unit ranges changed on each side.
 */
declare function diffInline(oldLine: string, newLine: string): {
  new: [number, number][];
  old: [number, number][];
};
/** Where one hunk was drawn in a {@link DiffTree}. */
interface DiffTreeHunk {
  /** Where its rows end in the tree's `element.children`: one past its last. */
  end: number;
  file: DiffFile;
  /** Its `@@` row, in the tree's `element.children`. */
  first: number;
  hunk: DiffHunk;
  /**
   * The rows of each of the hunk's `lines`, in the same order and in the tree's
   * `element.children`: `first` is its first row and `end` one past its last, and
   * a line folded onto more rows has all of them. Side by side a removed line and
   * the added line it is paired with share their rows, so the ranges overlap there.
   */
  lines: {
    end: number;
    first: number;
  }[];
}
/** The tree for a diff, the room it was built for, and the arrangement it ended up with. */
interface DiffTree {
  element: Element;
  /**
   * Each hunk drawn, in order, and which of the element's rows are its own -- the
   * `@@` row and every row of its lines -- so that a view built on the tree knows
   * where a hunk is without reading the rows' classes.
   */
  hunks: DiffTreeHunk[];
  /** What was drawn: `side-by-side` only if there was the width for it. */
  layout: DiffLayout;
  /**
   * With `wrap: 'none'`, how far the widest line runs past the room its side
   * gives it, in columns: the largest `offset` that still brings more of a line
   * into view. 0 where every line fits, and whenever lines are folded.
   */
  overflow: number;
  /**
   * `overflow` row by row, one for each of `element.children`: how far that
   * row's line runs past its room, the wider of the two halves side by side, and
   * 0 for a header. So a view scrolled sideways can stop at the widest line it is
   * showing rather than the widest in the whole diff.
   */
  rowOverflow: number[];
  /**
   * How wide each row's line is, in columns, whole, one for each of
   * `element.children`: the wider of the two halves side by side, every row of a
   * folded line its whole line's, and 0 for a header. Unlike `rowOverflow` it
   * does not depend on the room, so it is what to show a reader as a line's width.
   */
  rowWidth: number[];
  width: number;
}
/**
 * Builds the element tree for a diff.
 *
 * Each visual row is a row of fixed-width texts, the way a rule is: there is no
 * inline layout, so the pieces of one line -- the gutter, the marker, and a run for
 * each stretch of a different look -- are siblings that have already been fitted,
 * and a line too long for the width is folded into more rows before it is built --
 * by columns, by words or not at all, as `wrap` says. Fixed width and `white-space: pre`, so the indentation of a line of code
 * survives, which a `normal` text would not keep at the end of a run.
 *
 * @param input - Two texts, or a unified patch.
 * @param opts - The arrangement, the room, and the highlighter.
 * @returns The tree, the room it was built for, and the arrangement used.
 */
declare function diffView(input: DiffInput, opts?: DiffOptions): DiffTree;
/**
 * A diff, drawn: removed lines in the error role, added lines in the success role,
 * context muted, and the words that changed inside an edited line in bold.
 *
 * A facade over `diffView()`, the way `rule()` is over `ruleView()`: it returns a
 * string and the caller does the writing, which is also why it ignores `--quiet`.
 * At colour level 0 the colours and the bold are gone and the `+` and `-` markers
 * are what is left to say which side a line is on.
 *
 * @param input - Two texts, or a unified patch.
 * @param opts - The arrangement, the room, and the highlighter.
 * @returns The diff, with no trailing newline, and nothing where nothing changed.
 */
declare function diff(input: DiffInput, opts?: DiffOptions): string;
/**
 * One part of what a `DiffView` draws: a diff, or lines of prose -- a heading, a
 * commit message, a note that a file is binary -- between diffs.
 *
 * `data` is the app's, carried through to the {@link DiffStop} a block's hunks or
 * prose make, so the app learns which of its own things the cursor is on.
 */
type DiffBlock<T = unknown> = {
  readonly data?: T;
  readonly diff: DiffInput;
} | {
  /** The classes of each line: `sigil-muted`, `sigil-heading`, an app's own. */
  readonly class?: string;
  readonly data?: T;
  /** Whether the cursor stops on the lines, as it does on a hunk. Defaults to `false`. */
  readonly stop?: boolean;
  /** The prose, a line a row, each cut rather than wrapped. */
  readonly text: string;
};
/** What a `DiffView` draws: one diff, or a list of blocks. */
type DiffViewContent<T = unknown> = DiffInput | readonly DiffBlock<T>[];
/**
 * A place a `DiffView`'s cursor stops: a hunk, or a block of prose marked `stop`.
 *
 * A hunk's stop carries the file and the hunk, which is what `hunkPatch()` takes
 * to write it as a patch of its own -- so the hunk under the cursor is one call
 * from being staged.
 */
interface DiffStop<T = unknown> {
  /** The block the stop is in, as it was handed over. */
  readonly block: DiffBlock<T>;
  /** The file the hunk is in, for a hunk. */
  readonly file?: DiffFile;
  /** The hunk, for a hunk. */
  readonly hunk?: DiffHunk;
}
/**
 * The blocks of what a `DiffView` draws: a single diff is one block.
 *
 * @param content - One diff, or blocks.
 * @returns The blocks.
 */
declare function diffBlocks<T>(content: DiffViewContent<T>): readonly DiffBlock<T>[];
/**
 * Every place a `DiffView`'s cursor stops, in the order it draws them: each hunk
 * of each diff, and each block of prose marked `stop`.
 *
 * The view takes each diff's hunks from the same function this does, with nothing
 * else that could change them -- two texts are diffed with the default context in
 * both -- so an app that keeps the cursor as a position and asks what is at it
 * gets the stop the view marks: there is one count, not one per party. A file of
 * a patch with no hunk (binary, renamed, a mode changed) is not a stop, since the
 * view draws nothing for it; an app that wants the cursor there says so with a
 * block of prose.
 *
 * @param content - What the view draws.
 * @returns The stops.
 */
declare function diffStops<T>(content: DiffViewContent<T>): DiffStop<T>[];
export { diffStops as C, parsePatch as D, hunkPatch as E, diffSequence as S, hunkLinesPatch as T, diff as _, DiffHunk as a, diffInline as b, DiffLine as c, DiffOptions as d, DiffStop as f, HunkLinesOptions as g, DiffViewContent as h, DiffFile as i, DiffLineKind as l, DiffTreeHunk as m, DiffBlock as n, DiffInput as o, DiffTree as p, DiffChange as r, DiffLayout as s, DIFF_SIDE_BY_SIDE_MIN_WIDTH as t, DiffOp as u, diffBlocks as v, diffView as w, diffLines as x, diffHunks as y };