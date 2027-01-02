import { q as DescribeOptions, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { h as DiffViewContent, s as DiffLayout } from "./diff-858ef589.mjs";
import { n as Highlighter } from "./token-abc79e87.mjs";
interface DiffViewProps<T = unknown> {
  /** Whether the hunk mark is drawn in ASCII. Defaults to what the terminal can show. */
  ascii?: boolean;
  /**
   * What to draw: one diff -- two texts, a patch, or files `parsePatch()` read --
   * or a list of blocks, diffs and prose between them.
   *
   * Anything with a `get()` -- a `State`, a `Computed` -- or a function is read
   * inside an effect, so the view is drawn again when it changes.
   */
  content: DiffViewContent<T> | {
    get(): DiffViewContent<T>;
  } | (() => DiffViewContent<T>);
  /**
   * The current stop, as its position among `diffStops(content)`.
   *
   * A number is where the cursor starts; a `State` is the state itself, which `]`
   * and `[` write and an app writes to move the cursor. A position that is not
   * one of the stops -- past the last, negative, between two -- is brought to the
   * nearest that is, whether the content changed or the app wrote it, and `]` or
   * `[` from one goes there before it steps.
   *
   * Two texts are diffed with the default context, 3, as `diffStops()` diffs
   * them, so the two count the same hunks; hunks of another context are handed
   * over as `{ files: [{ hunks: diffHunks(old, new, { context }) }] }`.
   */
  current?: number | State<number>;
  /** `diffView()`'s `highlight`. */
  highlight?: Highlighter;
  /** `diffView()`'s `intraline`. */
  intraline?: boolean;
  /** `diffView()`'s `lang`. */
  lang?: string;
  /**
   * `diffView()`'s `layout`: side by side where the width allows it. A view with
   * `lines` is always drawn unified, since a removed line and the added line beside
   * it share a row side by side, and a cursor is on one line.
   */
  layout?: DiffLayout;
  /** `diffView()`'s `lineNumbers`. */
  lineNumbers?: boolean;
  /**
   * A line cursor inside the current hunk, and the lines picked with it, for an
   * app that acts on part of a hunk -- staging some of its lines. Without it there
   * is only the cursor on hunks, and the keys below are left alone.
   *
   * Enter puts the cursor on the first added or removed line of the current hunk,
   * which is then marked in a second column beside the hunk's own: `▶` on the
   * line, `●` on a line picked, `◉` on both, and `>`, `*` and `@` in ASCII. Up and
   * down step the cursor over the added and removed lines and scroll to keep it in
   * view, `x` picks the line, `a` all of the hunk's, `v` begins a range -- up and
   * down then pick every added or removed line from where it began to the cursor,
   * as well as what was picked before -- and `v` again ends it, keeping the picks.
   * Enter or Escape leaves the lines and drops the picks. `]` and `[` leave them too, as any move to
   * another hunk does. A click on a line of the current hunk moves the cursor to
   * it while it is on the lines, and pressing on a line and dragging to another
   * picks the range `v` would, over what was picked before: a pointer past the
   * view's edge or the hunk's is read as the last row in view or the hunk's last
   * line, and releasing keeps what was picked.
   *
   * A context line is never a stop of the cursor: it has nothing to pick.
   */
  lines?: DiffViewLines;
  /**
   * A `State` the view writes where it is scrolled to, for a status line or a
   * border to show. Written when it changes, never read.
   */
  position?: State<DiffViewPosition>;
  /** The host box's own props: a size, a border, a class. */
  props?: ElementPropsWithout<"onKey">;
  /** Whether to draw a scrollbar. Defaults to `true`. */
  scrollbar?: boolean;
  /**
   * Whether a line too long for the view is wrapped onto more rows, at words --
   * `diffView()`'s `wrap: 'words'` -- or kept on one row, cut at the edge, with
   * the left and right arrows scrolling every line sideways together, the line
   * numbers and the markers staying put. `w` switches between the two.
   *
   * A boolean is how the view starts, and defaults to `true`; a `State` is the
   * state itself, which `w` writes and an app writes to switch it.
   */
  wrap?: boolean | State<boolean>;
}
/**
 * The states a diff view keeps a line cursor and a selection of lines in, which it
 * writes and an app reads: what to stage is `hunkLinesPatch()` over the stop at
 * `current` and these.
 */
interface DiffViewLines {
  /**
   * The line the cursor is on, as its position in the current hunk's `lines`, or
   * `undefined` while the cursor is on the hunk as a whole. Enter writes the first
   * added or removed line and Escape or Enter writes `undefined` again; up and
   * down step over the added and removed lines; an app writes it to move the
   * cursor. A position that is not an added or removed line of the current hunk
   * is brought to the nearest that is, or to `undefined` where it has none.
   */
  readonly cursor: State<number | undefined>;
  /**
   * The lines picked, as positions in the current hunk's `lines`: `x` picks or
   * unpicks the one under the cursor and `a` picks all of them, or none where all
   * are. Emptied whenever the current hunk changes, the content changes or the
   * cursor leaves the lines, since a position means nothing in another hunk.
   */
  readonly selected: State<ReadonlySet<number>>;
}
/** Where a diff view is scrolled to, which it writes to its `position`. */
interface DiffViewPosition {
  /**
   * How far right of the edge the widest line that has been in view ends: as far
   * as `x` goes. The line's width less the room the view gives it, so a wider
   * terminal makes it smaller; `width` is the line's own.
   */
  readonly maxX: number;
  /**
   * How wide the widest line that has been in view is, in columns, whole. It does
   * not depend on the terminal.
   */
  readonly width: number;
  /** How many columns every line is scrolled sideways: always 0 while lines are wrapped. */
  readonly x: number;
  /** The row at the top of the view, counting every row the view draws from 0. */
  readonly y: number;
}
/** Where a diff view's keys are described, which is the whole of what is asked of a router. */
interface DiffViewDescriber {
  describe(keys: string, opts: DescribeOptions): () => void;
}
/**
 * Builds a diff view.
 *
 * Every row of the diff sits behind a one-cell mark, blank unless its stop is the
 * current one, where it is `▌` in the accent role -- `>` in ASCII -- so the
 * current hunk is told apart at colour level 0 as well. `]` and `[` move the
 * cursor and scroll it into view; the arrows, Page Up and Down, Home and End
 * scroll, as a scroll box's do. A long line is wrapped at words, and `w` keeps
 * each line on one row instead, which the left and right arrows then scroll. A
 * left click on any row of a stop -- a hunk's `@@` row, a line of it, either half
 * side by side -- makes that stop current where it is, without scrolling.
 *
 * @param props - What to draw, the cursor, and the host's props.
 * @returns The host element, which is the one that takes the focus.
 */
declare function DiffView<T = unknown>(props: DiffViewProps<T>): Element;
/**
 * Describes a diff view's keys to a router, for a key-help footer: `]` and `[`
 * for the hunks, `w` for wrapping, and the arrows for scrolling.
 *
 * @param router - What to describe the keys to.
 * @param views - Hosts that `DiffView()` returned.
 * @returns Takes every description back off.
 */
declare function describeDiffView(router: DiffViewDescriber, ...views: readonly Element[]): () => void;
export { DiffViewProps as a, DiffViewPosition as i, DiffViewDescriber as n, describeDiffView as o, DiffViewLines as r, DiffView as t };