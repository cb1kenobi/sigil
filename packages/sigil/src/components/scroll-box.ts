/**
 * A scroll box: a clipping viewport, a scrollbar, and the three ways to move it.
 *
 * The layout engine has scrolled since SIG-64 and deliberately stopped there --
 * "a scrollbar is a component, not a layout feature. The layout knows how far a
 * box is scrolled and how tall its content came out; what to draw about that has
 * a dozen answers and none of them belong to the engine." This is one of the
 * dozen, written as a component so that an app that wants a different one writes
 * a different component rather than a different engine.
 *
 * ```js
 * import { ScrollBox } from '@ttylabs/sigil/components/scroll-box';
 * import { box, text } from '@ttylabs/sigil/element';
 *
 * const view = ScrollBox({
 *   props: { height: 10, width: 40 },
 *   children: () => box({ 'flex-direction': 'column' }, ...rows.map((r) => text(r))),
 * });
 * ```
 *
 * ## It holds no state of its own
 *
 * There are no signals here, and that is the design rather than an omission. The
 * scroll offset already lives somewhere -- `viewport.scroll`, which the layout
 * engine reads and `scrollTo()` writes, marking layout and asking for a frame --
 * so a signal beside it would be a second copy of one number for the two to
 * disagree about. Every handler writes that offset directly and the next frame
 * follows. Which means `ScrollBox` works with no renderer mounted at all: a
 * `renderToString()` of one scrolled to row forty prints row forty.
 *
 * ## And the thumb is drawn rather than placed
 *
 * The thumb's size and position are a question about the laid-out content, and
 * nothing knows how tall the content came out until layout has run. Reading it
 * back into a signal would put the thumb one frame behind the content it
 * describes -- visible as a lag on every wheel notch. So the bar is two `raw`
 * elements stacked over one rectangle, each painting from the boxes of the frame
 * it is in: the track underneath and the thumb over it, in document order, each
 * carrying its own class and therefore its own resolved style. That is what `raw`
 * is for, and it is the one shape where the thumb cannot be out of date.
 *
 * ## A long list is windowed, and two spacers are the whole mechanism
 *
 * `rows` in place of `children` builds only the rows the viewport can see, with a
 * spacer above and below standing in for the rest:
 *
 * ```js
 * const log = ScrollBox({
 *   props: { height: 24, width: 80 },
 *   rows: { count: 10_000, height: 1, row: (i) => text(`event ${i}`) },
 * });
 * ```
 *
 * What makes that cheap is that it is *only* a component: nothing in the layout
 * engine, the cascade, the paint walk or `scrollRange()` knows a window is in
 * play. A spacer is an ordinary box with a declared height, so the content box's
 * extent spans the whole list and `Element.scrollable` -- and therefore the range,
 * the clamp and the thumb -- is the same answer it would be over every row.
 * Measured on ten thousand two-text rows at 80x24 by
 * `packages/sigil/scripts/benchmark-virtual-list.mjs`: 40,008 elements become 105, a
 * first frame goes from 214ms to 0.65ms and a wheel notch from 86.8ms to 0.54ms, and
 * the painted frame is byte for byte the one the whole list produces. The windowed
 * cost is **flat** -- 0.63ms at a thousand rows and 0.65ms at ten thousand -- which
 * is what `O(visible)` comes to and is the thing paint culling could not deliver.
 *
 * SIG-131 recorded 40,010 and 190.6ms there, against a side built from this component
 * with its declared height removed; SIG-132 made that mean "no rows" rather than
 * "every row", so the baseline is the same rows assembled by hand instead -- which is
 * the same tree to within the two spacers and really is every row at every offset.
 * A list that declares no height is now the *flex-sized* section's subject and is
 * **186ms to 0.605ms**, within 1.1x of one that declared it.
 */

import {
  box,
  cellStyle,
  type Element,
  type ElementProps,
  type ElementPropsWithout,
  noSize,
  raw,
  type RawPaint,
  scrollBy,
  scrollRange,
} from '../element/index.js';
import type { KeyEvent, MouseEvent, WheelDirection } from '../input/index.js';
import {
  createBranch,
  createEffect,
  getOwner,
  type Owner,
  runWithOwner,
} from '../renderer/index.js';
import { State, untrack } from '../signals/index.js';
import { refuseOwnedHooks } from './owned-hooks.js';

/** Which axes a scroll box scrolls, and therefore which bars it draws. */
export type ScrollAxis = 'both' | 'horizontal' | 'vertical';

export interface ScrollRows {
  /**
   * How many rows there are.
   *
   * The whole of what the range is computed from, which is why it is a count
   * rather than a list: a windowed list never holds its own data, so handing it
   * ten thousand rows' worth of anything would be the cost it exists to avoid.
   *
   * Read **on every window** rather than captured, unlike the three below, which
   * is the line a command's own declaration draws: `choices` and `default` are
   * read on every parse while `name` and `format` built the registry lookups. So
   * a list that grows picks the new count up the next time the window is
   * computed: the next time the offset moves, the next time a layout gives the
   * viewport a new height, or the moment somebody calls
   * {@link ScrollControl.resync} -- which is the one to use for a log that grows
   * while nobody is scrolling, since nothing else is going to ask.
   */
  count: number;
  /**
   * Every row's height in cells, and it is **fixed** rather than estimated.
   *
   * The decision, and it is the one a variable-height list gets wrong: the range
   * is `count * height - viewport`, so a height that disagrees with how the rows
   * actually lay out is a scrollbar that moves while you read and a clamp that
   * stops short of the end. An estimate cannot be corrected without measuring
   * rows nobody built, which is the cost being avoided -- so this says the height
   * and the component holds each row to it, rather than guessing and apologising.
   *
   * Held by giving each row a slot of exactly this height that cannot shrink, so
   * the arithmetic is true of the tree rather than true of the intention. A row
   * that draws more than its slot overflows it, which is what the engine does
   * with any overflow and is visible rather than silently out by one. The slot
   * is a **column**, so what it stretches is the row's width -- a `:focus`
   * background fills the line rather than stopping at the text, which is the
   * content box's own recorded rule passed on.
   */
  height: number;
  /**
   * What the row at an index **is**, so that a row is kept by identity rather than
   * by position. Read for the rows in the window on every window, like `count`.
   *
   * Left out, a row is its index, which is right for a list whose rows never move
   * -- a log, a document -- and was the only answer before SIG-280. A list whose
   * data is re-sorted, filtered or replaced under it wants this: a built row is
   * kept while its key is anywhere in the window, at whatever index it has moved
   * to, and built again when a key it has not seen arrives. So a re-sort keeps the
   * rows that stayed on screen, and a row whose data changed is rebuilt by handing
   * back a different key for it -- a list view keys its rows on the row's own key
   * and the item object together, which is the whole of how an update reaches the
   * screen.
   *
   * Compared as a `Map` compares, so a key is a string, a number or an object
   * kept for the purpose. A key that appears twice in one window is built twice
   * and the second is never kept, since one element cannot be in two places; a
   * caller that cares refuses duplicates itself, which `ListView` does.
   *
   * Because the content is no longer a function of the index alone, the window's
   * keys are part of what decides whether it moved: a `resync()` after the data
   * changed rebuilds the rows whose keys changed even where the count and the
   * offset did not.
   */
  key?: (index: number) => unknown;
  /**
   * Builds the row at an index, called for the rows in the window.
   *
   * Called again when a row enters the window and not while it stays in one: a
   * row that merely moved is the same row, which is the rule `For` keeps and the
   * reason it matters here is the focus. A list rebuilt wholesale on every notch
   * would hand the focus on by position on every notch, because the element
   * holding it would have been unmounted.
   *
   * Called under an owner of its own, a branch of the one `ScrollBox()` was built
   * in, and that owner is disposed when the row leaves the window -- `For`'s rule
   * again (SIG-280). So a row may hold an effect, a component, an `onCleanup()`,
   * and they live exactly as long as the row is built. Before that a row built by
   * a wheel notch ran inside `scrollTo()`, with no owner at all, so an effect
   * created there was never disposed.
   */
  row: (index: number) => Element;
  /**
   * Every row's width in cells, which only a **horizontal** axis needs.
   *
   * The same decision as `height` on the axis that is not windowed, and the hole
   * it closes is one windowing opens: a vertically windowed list's horizontal
   * extent is the widest row that was **built**, so `scrollRange().x` describes
   * the window rather than the content and moves as you scroll down. Measured:
   * scroll a `both`-axis list right by 20, scroll down into shorter rows, and the
   * range collapses to zero -- so the next horizontal scroll clamps the offset
   * back and the view jumps left.
   *
   * Declaring it makes the horizontal extent constant whichever rows are in the
   * window, exactly as `height` makes the vertical one exact. Left out, the
   * behaviour above is what you get, which is harmless on the default `vertical`
   * axis because nothing reads that range.
   *
   * Like `height`, read once: it builds the slots.
   */
  width?: number;
}

/** Which rows a windowed list is holding. */
export interface RowWindow {
  /** The first row in the window. */
  first: number;
  /**
   * How many rows it holds.
   *
   * Zero for a list with no rows, and zero for a viewport of no height -- which
   * is a viewport nothing has arranged as well as one a border left no room in,
   * and the two are deliberately not told apart.
   */
  length: number;
}

/**
 * What a component built **on** a scroll box holds it by: the viewport, and a way
 * to ask a windowed list to re-window.
 *
 * Reached with {@link scrollControl} from the host `ScrollBox()` returned, and
 * handed to `onScroll` and `onResize` as well, so a hook needs no lookup and one
 * hook can answer for several boxes without a closure per box -- the reason
 * `Element`'s own hooks are handed the element.
 */
export interface ScrollControl {
  /**
   * Re-windows a windowed list against what it holds **now**: its `count`, the
   * offset, and the viewport's height.
   *
   * The one thing the scroll box cannot learn by itself. The offset has
   * `scrollTo()` to say it moved and the height has a frame's resize dispatch,
   * but `count` is the caller's number, read rather than written -- so a list
   * that grew while nobody scrolled went on describing the old one, with the
   * spacer below at its old height, until something scrolled. Call it after the
   * count moved; a mark and a frame follow from the elements it changed, the way
   * they follow from any other edit to the tree.
   *
   * A method rather than an effect over `count`, and deliberately: `sync()` is
   * arithmetic over four numbers, it runs inside `scrollTo()` and inside a frame's
   * resize pass, and a signal dependency in it would make the window re-run on a
   * schedule that is neither -- and would only ever notice a count somebody kept
   * in a signal, which neither caller here does. An app whose count *is* a signal
   * writes the effect itself, in one line, in a graph it owns.
   *
   * Cheap where nothing moved: the window's unchanged-window guard answers, so a
   * call per appended line costs a `rowWindow()` until the line lands in view.
   * And it is a no-op, answering `false`, on a box built from `children`, which
   * has no window to recompute.
   *
   * @returns Whether the window changed -- what an `onResize` that called it says
   *   about the tree.
   */
  resync(): boolean;
  /**
   * The clipping box: the element that owns the offset.
   *
   * The offset lives here rather than on the host (see "It holds no state of its
   * own"), so `scrollTo()`, `scrollBy()` and reading `scroll` and `content` back
   * all want this element, and the host is the only one `ScrollBox()` hands out.
   * Its `onScroll` and `onResize` are the scroll box's own and are **not** for
   * wrapping -- the props of the same names are the public half.
   */
  readonly viewport: Element;
}

export interface ScrollBoxProps {
  /**
   * Which axes scroll. Defaults to `vertical`.
   *
   * It decides three things together, because they are one decision: which
   * scrollbar is drawn, which keys are claimed, and whether the content keeps
   * its own width or is stretched to the viewport's.
   */
  axis?: ScrollAxis;
  /**
   * The content. Built once, like any component's children.
   *
   * Its one element is given `min-width: 0`, so a word longer than the viewport is
   * broken or clipped rather than making the element wider than the box and pushing
   * everything it right-aligns off the screen. Only that element: a wrapper around the
   * column that holds the long word needs the `min-width: 0` itself. To keep a floor,
   * write a `min-width` prop on the element -- a stylesheet's does not survive it,
   * since a prop beats a sheet.
   *
   * What is in it is as tall as it wants to be, and the box scrolls. So a windowed list
   * -- `ListView`, `DataTable`, `DiffView`, `Pager` -- put in here has the whole of
   * itself for a viewport and builds every row, where a 5,000-row list is 25,000
   * elements and a few hundred milliseconds a frame. Give the list a `height` of its
   * own, as you would in CSS, or use `rows` for the box's own window (SIG-894).
   */
  children?: () => Element;
  /**
   * Called when a layout gave the viewport a size it had not been told about,
   * **after** a windowed list has re-windowed for it.
   *
   * The resize half of `onScroll`, and what a component that lays its own content
   * out against the viewport -- a pager folding text at its width -- needs to hear.
   * Dispatched by a frame after its layout, exactly as `Element.onResize` is, so
   * a bare `arrange()` calls nothing.
   *
   * After rather than before, for the reason `onScroll` is: what the handler reads
   * is the window on screen. A handler that changes `count` in answer -- a new
   * fold is a new count -- calls `control.resync()` once it has, which is the
   * whole of the ordering a second party needs to know: the window is recomputed
   * when the caller says the count moved, not at a point inside somebody else's
   * hook.
   *
   * It **returns whether it changed the tree**, which is `ResizeHandler`'s own
   * rule: a frame lays out again before it paints only where something said so,
   * and the handler is the only thing that knows. A `resync()` it made is part of
   * that answer.
   *
   * One function, like every hook here, and read once.
   */
  onResize?: (control: ScrollControl) => boolean;
  /**
   * Called when the offset moved, **after** a windowed list has re-windowed for
   * it.
   *
   * Every writer of the offset arrives here, because they all arrive at
   * `scrollTo()` first: the keys, the wheel, a dragged thumb or a clicked track,
   * `scrollIntoView()` from the focus ring, and an app's own `scrollTo()` or
   * `scrollBy()` on the viewport. Fired on a box built from `children` as well as
   * from `rows`, and not fired by a write that moved nothing.
   *
   * After the window, so that what the handler reads -- which rows are built,
   * the spacers, the offset -- is the state that will be laid out. And
   * synchronously, inside `scrollTo()`, which is `Element.onScroll`'s rule passed
   * on: a scroll **of this same box** from inside the handler is written and not
   * dispatched again, so a handler that moves its own box calls
   * `control.resync()` after it.
   *
   * An option rather than a subscription on {@link ScrollControl}, and that is the
   * house rule rather than a default: one function, declared by whoever built the
   * box. A component that takes a caller's `ScrollBoxProps` and builds the box
   * composes the caller's `onScroll` with its own before building, which is
   * composing a function it was handed rather than wrapping a hook it found on an
   * element. Hearing a box somebody else built and declared is the one thing that
   * gives up, and it has no caller.
   *
   * One function, and read once.
   */
  onScroll?: (control: ScrollControl) => void;
  /**
   * A windowed list in place of `children`: only the visible rows are built.
   *
   * Exactly one of the two, refused where the component is built rather than
   * resolved by preferring one -- the rule a command declaring both a `path` and
   * a `run` already follows, and for its reason: two answers to "what is the
   * content" with no defensible way to pick between them.
   */
  rows?: ScrollRows;
  /*
   * There is deliberately no `margin`, and one was here and read by nothing.
   *
   * It is `scrollIntoView()`'s option and means something there -- how much to
   * keep visible past a row being revealed -- and it means nothing to a relative
   * move: a key scrolls by a line or a page, a notch by its own three lines, and
   * there is no edge for a margin to be measured against. The prop doc claimed
   * the keyboard and the wheel read it, which they never did, so it was a
   * property that parses and does nothing: the thing this repo records as worse
   * than one that does not exist, found by review.
   *
   * Reaching the option is still the caller's: `scrollIntoView(row, { margin: 1 })`.
   * What the focus ring passes is nothing, and giving a scroll box a margin the
   * ring honours means the ring reading one off the element -- a `scroll-margin`
   * property rather than a component prop, and a decision for whoever needs it.
   */
  /** The host box's own props: the height it is given, a border, a class. */
  props?: ElementPropsWithout<'onKey' | 'onMouse'>;
  /**
   * Whether to draw a scrollbar at all. Defaults to `true`.
   *
   * `false` keeps every other half of the component -- the clip, the keys, the
   * wheel, the gutter it would have reserved is not reserved -- which is what a
   * list that draws its own indicator wants.
   */
  scrollbar?: boolean;
  /**
   * Stay on the newest end of the content, the way `tail -f` does.
   *
   * What a transcript, a log or a chat wants: while the box is at the bottom, content
   * that grows keeps the bottom in view, whether it is built from `children` or from
   * `rows`. Scrolling up -- the wheel, a key, a dragged thumb, `scrollTo()` -- stops
   * following, so what the reader is looking at stays where it is while lines arrive
   * below it, and reaching the bottom again resumes. Content that shrinks leaves the
   * box at its new end, which is the bottom, so it follows again.
   *
   * `true` follows from the start. A `State` is whether the box is following now: it
   * is written as the reader scrolls, so an app that shows a `following` or `paused`
   * label hands one over, and writing `true` goes to the end and follows while
   * writing `false` stops. Left out, or `false`, the box never moves on its own.
   *
   * It follows a **vertical** end, so it is refused on `axis: 'horizontal'`. The move is
   * made by the frame, after the layout that grew the content and before the paint,
   * so no frame draws the old end. A bare `arrange()` dispatches nothing and does not
   * follow -- `renderToString()` does.
   */
  tail?: boolean | State<boolean>;
}

/** The glyph a track cell draws. One cell, so no width arithmetic. */
const TRACK_CELL = '│';

/** The glyph a horizontal track cell draws. */
const TRACK_CELL_H = '─';

/** The glyph a thumb cell draws, on both axes. */
const THUMB_CELL = '█';

/**
 * A wheel notch is three lines, which is the convention every toolkit follows.
 *
 * Three rather than one because one notch of a real wheel is one *detent* and a
 * terminal reports one event per detent, so a notch has to be worth more than a
 * keystroke or the mouse is slower than the keyboard.
 */
const WHEEL_LINES = 3;

/**
 * How long a notch counts as part of the same flick.
 *
 * A quarter of a second would accelerate a slow, deliberate scroll; fifty
 * milliseconds would need a faster wheel than a hand produces. 120ms is about
 * eight notches a second, which is a flick rather than a walk.
 */
const WHEEL_WINDOW = 120;

/** The most a flick is multiplied by, so a long log is crossed and not jumped. */
const WHEEL_MAX = 4;

/**
 * How many lines each wheel notch is worth, as a function that remembers the
 * flick it is part of.
 *
 * Three lines a notch, multiplied by how fast the notches are arriving: a flick
 * crosses a ten-thousand-row log and a deliberate turn still moves three lines.
 * The streak resets when the **direction** changes as well as when the window
 * lapses, because reversing mid-flick otherwise launches the content the other
 * way at full speed -- a scroll that overshoots in the direction you were trying
 * to get back from.
 *
 * One per thing that scrolls, because the streak is that thing's. Exported for
 * the text area (SIG-283), which scrolls a fifty-thousand-line buffer by the same
 * wheel rather than by a second curve that would come to disagree with this one.
 *
 * @returns Called once per notch with the direction it turned, answering lines.
 */
export function wheelStep(): (direction: WheelDirection) => number {
  let lastAt = 0;
  let lastDir: WheelDirection | undefined;
  let streak = 0;

  return (direction) => {
    const now = Date.now();
    streak = now - lastAt <= WHEEL_WINDOW && direction === lastDir ? streak + 1 : 0;
    lastAt = now;
    lastDir = direction;
    return WHEEL_LINES * Math.min(WHEEL_MAX, 1 + Math.floor(streak / 2));
  };
}

/** What a bar draws: where the thumb starts along the track, and how long it is. */
interface Thumb {
  size: number;
  start: number;
}

/**
 * Where the thumb sits on a track, given what is above and below it.
 *
 * Three properties hold it together and each is the kind of thing that reads as a
 * rendering bug when it is missing.
 *
 * The thumb is **at least one cell**, because a thumb rounded away is a scrollbar
 * with nothing in it -- which is exactly what a long log would produce, since the
 * ratio there is the one that rounds to zero.
 *
 * It touches an end **only at that end**. A thumb drawn at the top while one row
 * is still above it says the list is at its start when it is not, and a reader
 * believes the scrollbar over their own memory of pressing Down. So offset zero is
 * the only thing that draws at the start, the maximum offset the only thing that
 * draws at the end, and everything between is interpolated across the cells in
 * the middle -- which is what the `span - 2` is.
 *
 * Content that **fits** fills the track. Hiding the bar instead is the other
 * option and it costs a reflow the moment the content grows, which is the whole
 * reason the gutter is reserved in the first place; a full thumb says "this
 * scrolls, and you are seeing all of it", which is true and is one fewer thing
 * moving on screen.
 *
 * @param track - The track's length in cells.
 * @param viewport - How much of the content is visible.
 * @param content - How much there is.
 * @param offset - How far it is scrolled.
 * @returns The thumb's extent along the track.
 */
export function thumbExtent(
  track: number,
  viewport: number,
  content: number,
  offset: number
): Thumb {
  if (track <= 0) {
    return { size: 0, start: 0 };
  }
  if (viewport <= 0 || content <= viewport) {
    return { size: track, start: 0 };
  }

  const size = Math.max(1, Math.min(track, Math.round((viewport / content) * track)));
  const span = track - size;
  const range = content - viewport;

  if (span <= 0 || offset <= 0) {
    return { size, start: 0 };
  }
  if (offset >= range) {
    return { size, start: span };
  }
  if (span === 1) {
    // one spare cell and two ends that have claimed it: either answer is a lie
    // about one of them, so the start is the one that is also the honest answer
    // for a track too short to say anything
    return { size, start: 0 };
  }

  return {
    size,
    start: Math.min(span - 1, Math.max(1, 1 + Math.round((offset / range) * (span - 2)))),
  };
}

/**
 * Which rows a viewport of a given height can see at a given offset.
 *
 * Pure arithmetic over four numbers, exported for the reason `thumbExtent()` is:
 * it is where every off-by-one a windowed list can have lives, and a function
 * that takes numbers and answers numbers is one a test can walk exhaustively.
 *
 * The rows the window holds are the ones that intersect `offset..offset + view`,
 * which is one more than `view / height` whenever the first row is partly
 * scrolled off -- the row at the bottom edge is half on screen and has to be
 * built, and a window short by that one row is a blank line at the bottom of the
 * list that only appears at some offsets.
 *
 * A viewport of **no height** holds **no rows**, which is the arithmetic said
 * plainly: a viewport with no cells in it can see nothing. SIG-131 answered the
 * whole list there instead, and the reason it gave was sound at the time --
 * "over-building is a slow frame and under-building is a row that is not on
 * screen, so the unknown case resolves towards the one that is merely expensive"
 * -- because nothing recomputed a window after the layout, so a window built
 * before one was the only window there would ever be. `Element.onResize` is what
 * moved that premise (SIG-132): a frame lays out, tells the viewport its height,
 * rebuilds the window and lays out again **before it paints**, so under-building
 * here is a row built one layout later rather than a row nobody sees -- while
 * over-building is the whole list cascaded and arranged, which is the 190ms the
 * windowing exists to avoid. So the hedge is gone and the honest answer stands.
 *
 * What it costs is the **first** layout of the one path that lays out without a
 * frame: a bare `arrange()` and `paint()` of a list that declared no height in cells
 * draws an empty viewport, because nothing dispatched `onResize`. Only the first,
 * because the two spacers get the range right while the window is empty -- so the
 * first `scrollTo()`, key or wheel notch goes through `onScroll` and fills it, and
 * what is left is a list nobody has touched yet painted by something that is not a
 * frame. `ScrollBox` narrows even that with the host's own declared height, which it
 * takes as a **floor** rather than a ceiling -- a host that can grow makes a declared
 * height no bound at all. The two frames there are, `renderToString()` and the
 * renderer, both re-window.
 *
 * No overscan, which is one number this does not have: a window rebuild is
 * measured at a fraction of a frame -- 0.26ms of cascade for eighty elements --
 * and rows that stay in the window are kept rather than rebuilt, so what a notch
 * costs is the rows that newly entered.
 *
 * @param count - How many rows there are.
 * @param height - Every row's height in cells.
 * @param offset - How far the viewport is scrolled.
 * @param view - The viewport's height in cells, or zero if nothing has arranged it.
 * @returns The rows to build.
 */
export function rowWindow(count: number, height: number, offset: number, view: number): RowWindow {
  const rows = Math.max(0, Math.trunc(count));
  if (rows === 0) {
    return { first: 0, length: 0 };
  }

  const step = Math.max(1, Math.trunc(height));
  if (view <= 0) {
    // a viewport with no cells in it can see no rows. What makes that affordable
    // rather than a blank list is that a frame re-windows after the layout that
    // gave the viewport its height, before it paints anything -- see the note above
    return { first: 0, length: 0 };
  }

  const at = Math.max(0, Math.trunc(offset));
  const first = Math.min(rows - 1, Math.floor(at / step));
  const last = Math.min(rows - 1, Math.ceil((at + view) / step) - 1);
  // no floor under the length, and a `Math.max(1, ...)` was written here and
  // deleted for being dead: for any `view` above zero
  // `ceil((at + view) / step)` is at least `floor(at / step) + 1`, so `last` is
  // never below `first`, and clamping both to the same ceiling keeps that order.
  // Brute-forced over 1.8 million combinations of the four, fractional views
  // included, and reached zero times. What has to stay true if this expression
  // changes is that a viewport shorter than one row still holds the row it is
  // looking at, which `should hold every row a viewport can see, at every
  // offset` is what asks
  return { first, length: last - first + 1 };
}

/**
 * The height the host declared, which `sync()` uses as a **floor**.
 *
 * Not a ceiling, and an earlier version of this doc called it "a sound upper
 * bound" on the ground that the viewport sits inside the host. That is true only
 * while the host really is the height it declared: `height: 10` with
 * `flex-grow: 1` in a forty-row parent is a viewport of forty, and capping the
 * window at ten left thirty rows blank. So `sync()` takes `Math.max` of this and
 * whatever the last arrange gave the viewport, and the arranged height wins
 * wherever they disagree -- do not put a `??` back to match the older wording.
 *
 * A number, or a string of digits, which are the two spellings of a length in
 * cells. Anything else -- a percentage, `auto`, a height a stylesheet sets -- is
 * no bound, so the first window holds **no rows** and the first layout is what says
 * how many there should be: `onResize` fires on it, because the viewport had no
 * size and now it has one. So a missing declaration costs a list its rows for
 * exactly one layout where a frame is laying out -- and costs them altogether
 * where nothing dispatches, which is a bare `arrange()`. Declaring it in props is
 * what makes every path right and is what the demo does.
 * Matched rather than read through `Number()`, and the trap is **`NaN`** rather
 * than the `Number('')` one the parser's data types record: `Number('50%')` is
 * `NaN`, `NaN <= 0` is false, so it would walk straight past `rowWindow()`'s
 * unknown-viewport branch and make the window's own length `NaN` -- which builds no
 * rows, and builds none **for ever**: `Math.max(anything, NaN)` is `NaN`, so no
 * layout can put it right, and the unchanged-window guard compares `NaN === NaN`
 * as false, so every sync rebuilds the same nothing. That is the one failure the
 * floor being a number rather than a guess exists to avoid, and it is sharper than
 * the old wording made it -- an empty first window is a layout away from being
 * filled in, and a `NaN` one is not. The empty string is the harmless half, because
 * `Number('')` is `0` and zero is already what "no bound" is spelled as.
 *
 * @param props - The host's props, as the caller wrote them.
 * @returns The floor in cells, or zero where the props do not give one.
 */
function declaredHeight(props: ElementProps | undefined): number {
  const value = props?.height;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  }
  return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0;
}

/**
 * Each scroll box's control, keyed by the host `ScrollBox()` returned.
 *
 * A `WeakMap` rather than a walk for a class, because the class is a theme's hook
 * and an app may add to it -- a lookup that found the viewport by what it was
 * called would be a lookup a stylesheet could break. Weak, so a box nobody holds
 * any more takes its entry with it.
 */
const controls = new WeakMap<Element, ScrollControl>();

/**
 * The control of a scroll box: its viewport, and the window's `resync()`.
 *
 * What a component built **on** a scroll box holds it by, and the reason it is
 * exported rather than left a detail: the offset lives on the viewport rather than
 * on the host (see "It holds no state of its own"), and the host is the only
 * element the caller was handed. `createPager()` is the first such component -- it
 * moves the offset from keys the scroll box does not claim, hears the box through
 * `onScroll` and `onResize`, and calls `resync()` after a fold at a new width
 * changed its count.
 *
 * It replaced `scrollViewport()`, which handed back the viewport alone and never
 * reached a release: two lookups over one map is two answers to "what does a
 * component built on a scroll box hold", and the viewport is `control.viewport`.
 *
 * @param host - What `ScrollBox()` returned.
 * @returns The control, or `undefined` for an element no scroll box built.
 */
export function scrollControl(host: Element): ScrollControl | undefined {
  return controls.get(host);
}

/**
 * Builds a scroll box.
 *
 * @param props - The content, the axes, and the host's own props.
 * @returns The host element.
 */
export function ScrollBox(props: ScrollBoxProps): Element {
  refuseOwnedHooks('ScrollBox', props.props, ['onKey', 'onMouse']);
  const axis = props.axis ?? 'vertical';
  const vertical = axis === 'both' || axis === 'vertical';
  const horizontal = axis === 'both' || axis === 'horizontal';
  const bars = props.scrollbar ?? true;

  if ((props.children === undefined) === (props.rows === undefined)) {
    throw new Error('A scroll box takes either children or rows, and not both');
  }
  // refused here rather than at the first scroll, which is deep inside somebody's
  // `scrollTo()` and names nothing the caller wrote
  for (const name of ['onResize', 'onScroll'] as const) {
    if (props[name] !== undefined && typeof props[name] !== 'function') {
      throw new TypeError(`Expected scroll box ${name} to be a function`);
    }
  }
  const { tail } = props;
  if (tail !== undefined && typeof tail !== 'boolean' && !(tail instanceof State)) {
    throw new TypeError('Expected scroll box tail to be a boolean or a State');
  }
  if (tail !== undefined && tail !== false && !vertical) {
    throw new TypeError(`A scroll box follows the end of a vertical axis, not axis '${axis}'`);
  }
  // read once, like everything else here but `rows.count`
  const { onResize, onScroll } = props;

  const content = box({
    class: 'sigil-scroll-content',
    // held at the height of what is inside it, so that a viewport shorter than the
    // content clips it rather than squeezing it. It was left to shrink for as long as
    // a column reported its children's content as the least it could be, which kept
    // what was inside from going under it; a column of boxes that say
    // `min-height: 0` (every `Panel`, a scroll box inside this one) reports nothing now,
    // and the wrapper and then the column were crushed to the viewport -- nothing
    // scrolled and every panel was one row (SIG-891). The scroll is bounded by the
    // extent of what is inside, which this leaves as it was -- a windowed scroller put in
    // `children` is the exception, and takes its full height (SIG-894, components/AGENTS.md)
    'flex-shrink': 0,
    // its cross size is its own only where the cross axis scrolls too: stretched
    // is what rows want, so that a highlight fills the width
    ...(horizontal ? { 'align-self': 'flex-start' } : {}),
    // a windowed list stacks, and the direction is the component's because the
    // spacers are placed against it. With `children` it stays the default and
    // the caller's own box says which way its content goes -- which is why this
    // is conditional rather than unconditional: writing it always would turn
    // every `children` whose box is a row into a column
    ...(props.rows ? { 'flex-direction': 'column' } : {}),
  });
  if (props.children) {
    const child = props.children();
    // the content is a row, so its one child is a flex item and its width is at
    // least its longest word unless it says it may be narrower -- which is how one
    // URL in a transcript made the column wider than the viewport and pushed every
    // right-aligned bubble off the edge of the screen (SIG-853). CSS has no such
    // trap in block flow, which is what a scroll container's content usually is,
    // so the default is the one it has: the viewport's width, and a word too long
    // for it breaks or is clipped. A box that scrolls sideways has a content
    // wrapper that is already as wide as its child wants, so this changes nothing
    // there and is not conditional on the axis. A `min-width` the child writes
    // itself is kept, in either spelling, and one a stylesheet writes is not
    // (props beat a sheet)
    if (child.props['min-width'] === undefined && child.props.minWidth === undefined) {
      child.setProp('min-width', 0);
    }
    content.append(child);
  }

  const viewport = box(
    {
      class: 'sigil-scroll-viewport',
      // the one box that clips, and therefore the one box that scrolls
      overflow: 'hidden',
      'flex-direction': 'column',
      // basis zero and grow one: take the room there is rather than the room
      // the content wants, which is the difference between a viewport and a box
      // that grew until nothing overflowed it
      'flex-basis': 0,
      'flex-grow': 1,
      'min-height': 0,
      'min-width': 0,
    },
    content
  );

  const row = box(
    {
      class: 'sigil-scroll-row',
      'flex-direction': 'row',
      'flex-basis': 0,
      'flex-grow': 1,
      'min-height': 0,
    },
    viewport
  );

  const host = box({
    // focusable, so that a box holding nothing focusable can still be scrolled
    // from the keyboard. A descendant that takes the focus reaches these keys
    // anyway, since a key walks from the focused element up through its
    // ancestors -- and it is before the spread, so an app may opt out
    focusable: true,
    ...props.props,
    // after the spread: the bars are placed against it, so an app that set it
    // would be rearranging a layout it cannot see the rest of
    'flex-direction': 'column',
  });
  // added rather than written into the props, so that an app's own `class` is
  // kept: `class` replaces rather than merges, and a component that let a caller
  // silently take its class away would be a component a theme cannot reach
  host.addClass('sigil-scroll');
  host.append(row);

  if (bars && vertical) {
    row.append(scrollbar('vertical', viewport, false));
  }
  if (bars && horizontal) {
    // a column short where a vertical bar takes the last one, which leaves the
    // corner empty rather than drawing a track under a track -- and makes the
    // horizontal track exactly as long as the viewport is wide, which is what
    // its arithmetic is about
    host.append(scrollbar('horizontal', viewport, bars && vertical));
  }

  wireKeys(host, viewport, { horizontal, vertical });
  wireWheel(host, viewport, { horizontal, vertical });
  const sync = props.rows
    ? wireRows(viewport, content, props.rows, declaredHeight(props.props), getOwner())
    : undefined;

  const control: ScrollControl = Object.freeze({
    resync: (): boolean => sync?.() ?? false,
    viewport,
  });
  controls.set(host, control);

  // following the end is a line in the viewport's `onScroll`, and its one piece of
  // state is whether it is, held in the caller's `State` when it was given one. A
  // plain `false` is nothing to follow with, so it installs nothing
  const follow = tail === undefined || tail === false ? undefined : wireTail(viewport, tail);
  // the clamp and the follow are both answers to a layout, which is the only thing
  // that knows how far the content reaches: see `keepInRange()`
  // the follow asked first: a clamp of the other axis in the same frame as growth
  // writes through `onScroll`, which would read the offset against the grown range
  // and record a pause nobody asked for
  const keep = keepInRange(viewport, !(props.rows && props.rows.width === undefined));
  viewport.onLayout = (): boolean => follow?.layout() === true || keep();

  // the viewport's two hooks are the scroll box's, and each runs the window first
  // and the caller's hook after it. That order is the contract the two props
  // document, and it is here -- in one place, owned by the box -- so that a
  // component built on one never has to know which element hook carries it, what
  // order things run in inside it, or that it is one function to wrap: what the
  // pager had to know before this existed, and what a third component would have
  // had to learn again.
  //
  // Installed only where something listens, so a plain `children` box carries
  // neither of these two hooks. It does carry `onLayout`, for the clamp, which costs a
  // `scrollRange()` per box per layout
  if (sync || onScroll || follow) {
    viewport.onScroll = (): void => {
      sync?.();
      follow?.scrolled();
      onScroll?.(control);
    };
  }
  if (sync || onResize) {
    viewport.onResize = (): boolean => {
      // both asked, whatever the first says: a handler is being told its box
      // moved, and one that is skipped is a component describing a size that is
      // not there any more -- `settleResized()`'s own rule, one level down
      const synced = sync?.() ?? false;
      const theirs = onResize?.(control) === true;
      return synced || theirs;
    };
  }

  return host;
}

/**
 * Makes a viewport follow the end of its content, until the reader scrolls away.
 *
 * Two halves, and each is the one place that can answer. **Hearing the content
 * grow** is `onLayout`: a frame dispatches it after every layout, and a box built
 * from `children` has nothing smaller to hear -- the wrapper inside the viewport
 * was squeezed to the room there is, so its own size never moved (it is held at its
 * content's height now, and `onLayout` still hears it), and the caller's child is the
 * caller's to hook. It answers `true` where it scrolled, which lays out
 * again before anything is drawn. **Hearing the reader** is `onScroll`, because every
 * writer of the offset arrives there: whether the offset is at the end is the whole
 * of whether the box is following, so a move that leaves it short pauses and one that
 * lands on it -- which includes the box's own move to the end -- resumes.
 *
 * The end is read from the last layout, which `scrollRange()` is exact about and
 * which a write does not move. Where the content grew since, a reader who scrolls
 * to the old end is counted as following and is carried to the new one, which is
 * what following means.
 *
 * @param viewport - The clipping box.
 * @param tail - Whether to follow from the start, or the `State` that says.
 * @returns What `onScroll` calls to record where the reader left the offset.
 */
function wireTail(
  viewport: Element,
  tail: boolean | State<boolean>
): { layout: () => boolean; scrolled: () => void } {
  let on = tail === true;
  const state = tail instanceof State ? tail : undefined;
  const following = (): boolean => (state ? untrack(() => state.get()) === true : on);
  const atEnd = (): boolean => (viewport.scroll?.y ?? 0) >= scrollRange(viewport).y;

  if (state) {
    // an app writing `true` has no layout coming, and the box is where the reader
    // left it: a mark is what gets a frame to ask `onLayout` again
    createEffect(() => {
      if (state.get() === true) {
        untrack(() => viewport.invalidateMeasure());
      }
    });
  }

  return {
    layout: (): boolean => {
      // not an offset the clamp has not met yet: its range is `NaN`, and a follow
      // that wrote it would read as a pause
      const at = viewport.scroll;
      if (!following() || (at && !(Number.isFinite(at.x) && Number.isFinite(at.y))) || atEnd()) {
        return false;
      }
      viewport.scrollTo(viewport.scroll?.x ?? 0, scrollRange(viewport).y);
      return true;
    },
    scrolled: (): void => {
      // a range of `NaN` is a layout of an offset nothing could place: no answer
      if (Number.isNaN(scrollRange(viewport).y)) {
        return;
      }
      const now = atEnd();
      if (state) {
        if (untrack(() => state.get()) !== now) {
          state.set(now);
        }
      } else {
        on = now;
      }
    },
  };
}

/**
 * Brings a viewport scrolled past the end of its content back to the end.
 *
 * What stops a box drawing nothing. `scrollTo()` takes any number because it is on
 * the element, which does not know how far its content reaches, and a layout
 * applies the offset as written -- so a large constant, or content that shrank under
 * a valid one, moves every row out of the clip. The range is only known once the
 * content has been arranged, so this is asked **after a layout**, by a frame, which
 * puts the correction before the paint: no frame draws the empty box.
 *
 * Here rather than in `scrollTo()`, because `scrollTo()` would clamp against the
 * *last* layout's content -- an app that appends a line and scrolls to a large
 * number to mean "the end" would be held one line short -- and a write is not the
 * only way past the end, since shrinking content has no writer to ask. And here
 * rather than in the layout engine, because the offset past the end is a thing the
 * engine's other clipping boxes use on purpose: the text field scrolls by the whole
 * clusters its window drops, which can leave the offset a column past the range so
 * that no wide character is cut in half.
 *
 * It needs the same answer **twice**. A frame dispatches every handler against one
 * layout, and an earlier handler may have changed the tree since -- a diff view's
 * `onResize` rebuilds its rows and scrolls to a hunk, which is past the end of the
 * content the layout *had*. So the first sighting of an offset past a range asks for
 * another layout and clamps only if the next one says the same, which costs one
 * layout in the case that is already a defect and nothing in any other.
 *
 * Through `scrollTo()`, the one writer, so a windowed list is re-windowed for the
 * new offset and `onScroll` hears it. Not a box that is `display: none`, whose
 * content laid out at nothing: its range is zero, and clamping would forget where
 * the reader was every time it was hidden.
 *
 * @param viewport - The clipping box.
 * @param across - Whether the x offset is clamped too.
 * @returns What `onLayout` calls: whether the offset moved or a second look is
 *   wanted, which are both a layout to ask for.
 */
function keepInRange(viewport: Element, across: boolean): () => boolean {
  /** The offset and range a layout last found out of range, so a second can agree. */
  let seen: string | undefined;
  return (): boolean => {
    const at = viewport.scroll;
    if (!at || viewport.style.display === 'none') {
      seen = undefined;
      return false;
    }
    // an offset of `Infinity` lays out as a range of `NaN`, which nothing can be
    // compared against: bring it to a number first, and the next layout has a range
    if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) {
      seen = undefined;
      // `NaN` is no end and goes to the start; `Infinity` is the end. An x that is
      // not clamped (see `across`) has no end to go to either
      const bring = (value: number, end: number): number =>
        Number.isFinite(value) ? value : value > 0 ? end : 0;
      viewport.scrollTo(
        bring(at.x, across ? Number.MAX_SAFE_INTEGER : 0),
        bring(at.y, Number.MAX_SAFE_INTEGER)
      );
      return true;
    }
    const max = scrollRange(viewport);
    // the x range of a windowed list with no declared `rows.width` is the widest row
    // that happens to be built, so it moves with the window and is not one to clamp to
    const maxX = across ? max.x : Number.POSITIVE_INFINITY;
    if (at.x <= maxX && at.y <= max.y) {
      seen = undefined;
      return false;
    }
    const now = `${at.x},${at.y},${max.x},${max.y}`;
    if (seen !== now) {
      seen = now;
      return true;
    }
    seen = undefined;
    viewport.scrollTo(Math.min(at.x, maxX), Math.min(at.y, max.y));
    return true;
  };
}

/**
 * Keeps the content box holding exactly the rows the viewport can see.
 *
 * A window is `rowWindow()` of four numbers, and **three** of them move: the
 * offset, the viewport's height and the count. So there are two hooks, one method
 * and one handler, because there is one question -- `scrollTo()` is the only
 * writer of `scroll` and `arrange()` is the only writer of `content`, so each of
 * those has exactly one place that can say it moved, while `count` is the caller's
 * own number, read rather than written, and only the caller can say it moved:
 * that is `ScrollControl.resync()`. `sync()` recomputes from all three whenever
 * any of them calls it.
 *
 * `onScroll` is the offset's. It is the only hook that half needs because
 * `scrollTo()` is the only writer: the keys, the wheel, a dragged thumb and
 * `scrollIntoView()` all arrive there, so one handler answers for all four. Doing
 * it from the handlers above instead would have left the fourth out, and the focus
 * ring calls that one unconditionally. Synchronously, before the frame that lays
 * the new offset out, which is what keeps the two in step: the window the frame
 * arranges is the window the offset asked for.
 *
 * `onResize` is the height's, and it is dispatched *after* a layout by whoever ran
 * one rather than by `arrange()` -- because a window builds elements and
 * `arrange()` sits below the cascade, so a slot built there would be laid out with
 * neither the `height` nor the `flex-shrink: 0` this whole mechanism rests on. What
 * that closes was two symptoms of one cause (SIG-132): a resize, which writes no
 * offset, left a list bounded by its parent holding ten rows where forty-one were
 * needed, and a list whose height is not knowable before layout built every row of
 * itself for its first frame.
 *
 * The two spacers are the mechanism and they need `flex-shrink: 0`. Without it
 * they are shrunk to nothing -- a box with no children has no content-based
 * automatic minimum, which the layout engine records as a decision -- so a 10,000
 * row list reported a range of **1** and painted an empty viewport. Measured in
 * both directions before anything else was written, and it is the single
 * declaration the whole feature rests on.
 *
 * Rows that stay in the window are **kept**, not rebuilt. What that buys is the
 * focus: an element that leaves the tree hands the focus on by position, so a
 * list rebuilt wholesale would move the focus on every wheel notch. It also keeps
 * each row's resolved style and its text measurement, which are both keyed on
 * things a fresh element does not have.
 *
 * @param viewport - The clipping box, which is what owns the offset.
 * @param content - The box the rows go in.
 * @param rows - The count, the row height and the row builder.
 * @param bound - A floor under the viewport's height: the host's declared one.
 * @param owner - What the scroll box was built under, which each row's own owner
 *   is a branch of.
 * @returns The sync, which is what the viewport's two hooks and
 *   `ScrollControl.resync()` all call, and which says whether the window moved.
 */
function wireRows(
  viewport: Element,
  content: Element,
  rows: ScrollRows,
  bound: number,
  owner: Owner | undefined
): () => boolean {
  // keyed by what each row *is* -- its index, or what `rows.key` says -- with the
  // owner it was built under, so that pruning a row disposes what it started
  const built = new Map<unknown, { dispose: () => void; slot: Element }>();
  const keyOf = rows.key;
  // the spacers stand in for the rows that are not built: ordinary boxes with a
  // declared height, which is what makes the content box's extent -- and so the
  // range, the clamp and the thumb -- span the whole list
  const above = spacer();
  const below = spacer();
  // the count is part of what the last window was computed from, or a `count`
  // that grew while the offset stayed put would be skipped by the guard below
  let at: (RowWindow & { count: number; keys: readonly unknown[] }) | undefined;
  // the offset the last settled window was for, which is what a failed one is
  // rolled back to. It cannot be read off the viewport inside the handler --
  // `scrollTo()` writes the new offset before it dispatches -- so it is kept
  let seen = { x: 0, y: 0 };

  // `height`, `width` and `row` built the slots and are read once; `count` is
  // read on every window, which is the line a command's own declaration draws --
  // `choices` and `default` are read on every parse while `name` and `format`
  // built the registry lookups. It is also the one of the four that plausibly
  // moves: a log grows, and what it means is "how much is there", which is the
  // whole of what the range is computed from
  const step = Math.max(1, Math.trunc(rows.height));
  const span = rows.width === undefined ? undefined : Math.max(0, Math.trunc(rows.width));

  /**
   * Puts a window's slots on a list, building the ones that are new.
   *
   * Separated from `sync()` so that the one thing in there which can throw --
   * `rows.row()`, which is the caller's code -- is a call rather than a loop in
   * the middle of the commit.
   */
  const buildWindow = (
    first: number,
    end: number,
    keys: readonly unknown[],
    want: Element[]
  ): void => {
    // which keys this window has placed, so a duplicate is built rather than
    // handed the slot its twin already holds
    const placed = new Set<unknown>();
    for (let i = first; i < end; i++) {
      const wanted = keys[i - first];
      // a duplicate is built under a key nothing else can match, so it is never
      // kept and is pruned by the next sync like any row that left
      const key = placed.has(wanted) ? {} : wanted;
      placed.add(key);
      let slot = built.get(key)?.slot;
      if (!slot) {
        // a row's own owner, so what it starts ends when it leaves the window.
        // Untracked as well as owned, because a sync can run inside an effect --
        // an app's `resync()` from one -- and a signal a row reads while it is
        // built must not become that effect's dependency; `For` does the same
        const branch = runWithOwner(owner, createBranch);
        let row: Element;
        try {
          row = runWithOwner(branch.owner, () => untrack(() => rows.row(i)));
        } catch (error) {
          branch.dispose();
          throw error;
        }
        // a slot of exactly the declared height that cannot shrink, so that
        // "every row is `height` cells" is true of the tree rather than of the
        // caller's intention -- which is what makes the range exact
        slot = box(
          {
            class: 'sigil-scroll-slot',
            // a column, so the row's *width* is the stretched axis: "stretched
            // is what rows want, so that a highlight fills the width" is the
            // content box's own recorded rule, and a slot in between has to
            // pass it on or a `:focus` background stops at the text
            'flex-direction': 'column',
            'flex-shrink': 0,
            height: step,
            // only where the caller said: without it the cross extent is the
            // widest row that happens to be built, which is the entry on
            // `ScrollRows.width`
            ...(span === undefined ? {} : { width: span }),
          },
          row
        );
        // cached even though nothing is committed yet, which costs nothing: a
        // slot for a window that was never committed is pruned by the next
        // sync's own prune loop, and a `made` list to defer it was written here
        // and deleted for changing no answer
        built.set(key, { dispose: branch.dispose, slot });
      }
      want.push(slot);
    }
  };

  const sync = (): boolean => {
    const now = viewport.scroll ?? { x: 0, y: 0 };
    // the **larger** of what the last arrange gave the viewport and what the host
    // declared, and `Math.max` rather than `??` for two reasons measured
    // separately. A height of **0** is a measurement rather than "not arranged
    // yet" -- a bordered host of height 2 has a content box of zero, and `??`
    // read that as unknown and built all five hundred rows. And a host that can
    // **grow** makes its declared height no bound at all: `height: 10` with
    // `flex-grow: 1` in a forty-row parent is a viewport of forty, where `??`
    // kept the ten and left thirty rows blank for as long as nobody scrolled.
    // Over-building by the difference is the safe direction and is two rows for a
    // border
    const view = Math.max(viewportOf(viewport)?.height ?? 0, bound);
    const count = Math.max(0, Math.trunc(rows.count));
    const next = rowWindow(count, step, viewport.scroll?.y ?? 0, view);
    // the window's keys, which are its indices unless the caller said otherwise.
    // Read on every sync, because a key is what the data says the row is and the
    // data is the caller's to change between two of them
    const keys: unknown[] = [];
    for (let i = next.first; i < next.first + next.length; i++) {
      keys.push(keyOf ? keyOf(i) : i);
    }
    if (
      at &&
      at.first === next.first &&
      at.length === next.length &&
      at.count === count &&
      sameKeys(at.keys, keys)
    ) {
      // a fast path rather than a claim, and it says so because it survived its
      // sabotage: the window's inputs are these four numbers and no others, so
      // the work below is a `setProp()` to the value it already holds and a
      // reconcile that finds everything in place -- no mark, no answer changed,
      // which is why nothing can be written that fails when it goes. What it
      // buys is every scroll *inside* one row, which for a row taller than a
      // cell is most of them
      seen = now;
      return false;
    }
    const end = next.first + next.length;

    // what the content box should hold, in order -- built **before** anything is
    // committed, which is `Show`'s own order. `rows.row()` is the caller's code
    // and may throw: committing first left `at` claiming a window the content box
    // did not hold, with the spacers measuring it.
    //
    // The **offset** is the rest of that commit, and `scrollTo()` has already
    // written it by the time this runs -- so a throw puts it back, or the
    // viewport shows the spacer over a window built for somewhere else and
    // `scrollTo()` of the same coordinates is a no-op, which leaves nothing short
    // of scrolling elsewhere to repair it. Writing it back from in here is what
    // the latch makes safe: a `scrollTo()` reached from inside this element's own
    // handler writes and marks without dispatching again, so this is a use for
    // that rule rather than only a guard
    const want: Element[] = [above];
    try {
      buildWindow(next.first, end, keys, want);
    } catch (error) {
      if (seen.x !== now.x || seen.y !== now.y) {
        viewport.scrollTo(seen.x, seen.y);
      }
      throw error;
    }
    want.push(below);

    // past the last thing that can throw, so everything below is bookkeeping
    at = { ...next, count, keys };
    seen = now;
    above.setProp('height', next.first * step);
    below.setProp('height', Math.max(0, count - end) * step);

    const keep = new Set(want);
    // backwards, so that removing at `i` cannot move anything still to be
    // looked at -- `children` is the live array
    for (let i = content.children.length - 1; i >= 0; i--) {
      const child = content.children[i];
      if (child && !keep.has(child)) {
        content.removeChild(child);
      }
    }
    // a row that is not in this window is let go of, and what it built goes with
    // it. After the commit, so a row's cleanup sees the tree it is leaving; and
    // every one is disposed even if one throws, since a cleanup's throw is
    // reported by its branch rather than raised here
    for (const [key, { dispose, slot }] of built) {
      if (!keep.has(slot)) {
        built.delete(key);
        dispose();
      }
    }
    // only what is out of place is moved, so a scroll of one row is one insert
    // rather than a reshuffle of the whole window -- and a move is a removal and
    // an insertion, which is what would take the focus off a row that stayed
    for (const [i, want_] of want.entries()) {
      if (content.children[i] !== want_) {
        content.insertBefore(want_, content.children[i]);
      }
    }
    return true;
  };

  // the same function behind both hooks and behind `resync()`, because the window
  // is one answer to one question and the three are the three numbers it is
  // computed from that can move: the offset, which `scrollTo()` writes, the
  // viewport's height, which `arrange()` writes, and the count, which only the
  // caller knows it changed. `sync()` already recomputes from all of them every
  // time it is called, so there is nothing to add beyond somebody calling it --
  // and its own unchanged-window guard is what makes a call that moved no row free.
  // `ScrollBox()` installs it on the viewport, ahead of the caller's own hooks
  sync();
  return sync;
}

/**
 * Whether two windows hold the same keys, in the same order.
 *
 * Compared the way the `Map` of built rows compares them, SameValueZero, so a
 * window this calls unchanged is one whose rows that map would hand back.
 */
function sameKeys(a: readonly unknown[], b: readonly unknown[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (key, i) =>
        key === b[i] ||
        (typeof key === 'number' &&
          typeof b[i] === 'number' &&
          Number.isNaN(key) &&
          Number.isNaN(b[i]))
    )
  );
}

/**
 * A box standing in for the rows that are not built.
 *
 * `flex-shrink: 0` is load bearing and is the entry in `wireRows()`'s own note.
 * The height is written by the sync rather than declared here, because it is what
 * changes on every window.
 *
 * Exported for the markdown viewer, which windows by pieces of unequal height and
 * so cannot use `rows` -- and which needs the same two boxes, with the same
 * declaration, rather than a copy of a line a measurement says everything rests
 * on. Not in the subpath: it is a part, not a component.
 */
export function spacer(): Element {
  return box({ class: 'sigil-scroll-spacer', 'flex-shrink': 0, height: 0 });
}

/** The viewport's content box, or nothing before anything has arranged it. */
function viewportOf(viewport: Element): { height: number; width: number } | undefined {
  return viewport.content ?? viewport.box;
}

/**
 * One scrollbar: a track and a thumb over the same rectangle.
 *
 * Both children are `position: absolute` with all four insets, so each fills the
 * bar's padding box and neither takes any space -- which is what lets them share
 * one rectangle. Document order is paint order, so the thumb is drawn over the
 * track, and each carries its own class so that a theme can colour the two
 * separately through the ordinary cascade.
 *
 * @param axis - Which bar this is.
 * @param viewport - The clipping box it describes.
 * @param corner - Whether to stop a column short for a vertical bar.
 * @returns The bar element.
 */
function scrollbar(axis: 'horizontal' | 'vertical', viewport: Element, corner: boolean): Element {
  const down = axis === 'vertical';

  const geometry = (area: { height: number; width: number }): Thumb => {
    const inner = viewportOf(viewport);
    const range = scrollRange(viewport);
    const offset = viewport.scroll ?? { x: 0, y: 0 };

    return down
      ? thumbExtent(area.height, inner?.height ?? 0, (inner?.height ?? 0) + range.y, offset.y)
      : thumbExtent(area.width, inner?.width ?? 0, (inner?.width ?? 0) + range.x, offset.x);
  };

  const cells = (name: string, paint: RawPaint): Element =>
    raw(
      { measure: noSize, paint },
      {
        bottom: 0,
        class: name,
        left: 0,
        position: 'absolute',
        right: corner ? 1 : 0,
        top: 0,
      }
    );

  const track = cells('sigil-scroll-track', (painter, area, element) => {
    // a bar squeezed to nothing has no cell to draw in, and the run below is its other
    // side's length: a horizontal track at no rows drew a full row of itself over
    // whatever the layout put at that row (SIG-893)
    if (area.height <= 0 || area.width <= 0) {
      return;
    }
    const style = cellStyle(element.style);
    const glyph = down ? TRACK_CELL : TRACK_CELL_H;
    const run = down ? area.height : area.width;
    for (let i = 0; i < run; i++) {
      painter.text(down ? area.x : area.x + i, down ? area.y + i : area.y, glyph, style);
    }
  });

  const thumb = cells('sigil-scroll-thumb sigil-accent', (painter, area, element) => {
    if (area.height <= 0 || area.width <= 0) {
      return;
    }
    const style = cellStyle(element.style);
    const { size, start } = geometry(area);
    for (let i = 0; i < size; i++) {
      painter.text(
        down ? area.x : area.x + start + i,
        down ? area.y + start + i : area.y,
        THUMB_CELL,
        style
      );
    }
  });

  const bar = box(
    {
      class: `sigil-scroll-bar is-${axis}`,
      // the insets on the two children resolve against this box's padding box,
      // which only a positioned ancestor provides
      position: 'relative',
      // a reserved gutter rather than an overlay, and reserved whether or not
      // anything can scroll: see the module note on why a terminal cannot
      // overlay one. A `flex-shrink: 0` beside it was deleted for the reason
      // the content's was -- nothing squeezes this cell, because the viewport
      // beside it has a basis of zero and takes only the remainder
      ...(down ? { width: 1 } : { height: 1 }),
    },
    track,
    thumb
  );

  wireDrag(bar, viewport, axis, () => {
    const area = thumb.box;
    return area ? { area, thumb: geometry(area) } : undefined;
  });

  return bar;
}

/** Which axes a box owns, which is what the keys and the wheel are gated on. */
interface Axes {
  horizontal: boolean;
  vertical: boolean;
}

/**
 * Arrows, PageUp/PageDown and Home/End, on the axes this box owns.
 *
 * Claimed only where the axis **has somewhere to go**, which is what gives scroll
 * chaining for free: an inner box whose content fits swallows nothing, so the key
 * bubbles to whatever is outside it. Claiming unconditionally was the other
 * option and it is the annoying one -- a one-row list that happens to be a scroll
 * box would eat every Down in the app.
 *
 * A box **at its end** is a different thing and still claims the key: it has a
 * range, so the guard lets it through, and `by` clamping to zero is what makes
 * the press do nothing. That is deliberate -- Home in a list already at its top
 * is still that list's key, and letting it bubble would scroll the pane around it
 * instead -- so do not read the guard as "chains when it runs out". Chaining
 * there needs "which end" and a definition of partial consumption, and is
 * refused under "A scroll box" in AGENTS.md.
 *
 * A page is the viewport less a row, so that one line of what you were reading
 * survives the jump. That is what every pager does and it is the reason a page is
 * not simply the viewport.
 */
function wireKeys(host: Element, viewport: Element, axes: Axes): void {
  host.onKey = (event: KeyEvent): void => {
    const inner = viewportOf(viewport);
    const range = scrollRange(viewport);
    const at = viewport.scroll ?? { x: 0, y: 0 };
    const page = Math.max(1, (inner?.height ?? 1) - 1);

    /** Which axis the key is about, and how far along it. */
    let sideways = false;
    let by = 0;

    switch (event.key.name) {
      case 'up': {
        by = -1;
        break;
      }
      case 'down': {
        by = 1;
        break;
      }
      case 'pageup': {
        by = -page;
        break;
      }
      case 'pagedown': {
        by = page;
        break;
      }
      case 'left': {
        sideways = true;
        by = -1;
        break;
      }
      case 'right': {
        sideways = true;
        by = 1;
        break;
      }
      // Home and End answer for whichever axis this box has, vertical first,
      // because a list is the common case
      case 'home': {
        sideways = !axes.vertical;
        by = sideways ? -at.x : -at.y;
        break;
      }
      case 'end': {
        sideways = !axes.vertical;
        by = sideways ? range.x - at.x : range.y - at.y;
        break;
      }
      default: {
        return;
      }
    }

    if (sideways ? !axes.horizontal || range.x <= 0 : !axes.vertical || range.y <= 0) {
      return;
    }

    // claimed even where `by` is zero -- Home in a list already at its top is
    // still this box's key, and letting it bubble would scroll the pane around
    // it instead, which is the one answer nobody meant
    scrollBy(viewport, sideways ? by : 0, sideways ? 0 : by);
    event.stop();
  };
}

/**
 * The wheel, with an acceleration curve: `wheelStep()`'s. Without it a long log
 * is unusable, which is the only reason the curve is here rather than a constant.
 *
 * Shift makes a vertical wheel scroll horizontally where there is a horizontal
 * axis, which is what a terminal's own reader and every browser do.
 */
function wireWheel(host: Element, viewport: Element, axes: Axes): void {
  const step = wheelStep();

  host.onMouse = (event: MouseEvent): void => {
    if (event.kind !== 'wheel' || !event.wheel) {
      return;
    }

    const sideways =
      event.wheel === 'left' || event.wheel === 'right' || (event.shift && axes.horizontal);
    const back = event.wheel === 'up' || event.wheel === 'left';
    const range = scrollRange(viewport);

    if (sideways ? !axes.horizontal || range.x <= 0 : !axes.vertical || range.y <= 0) {
      // an axis with nothing to scroll gives the report up, so a box whose
      // content fits hands the wheel to the pane around it. A box already at
      // its *end* still has a range and still claims the turn -- chaining
      // there would need "which end" and a definition of partial consumption,
      // and is deliberately not done
      return;
    }

    const lines = step(event.wheel);
    const by = back ? -lines : lines;

    scrollBy(viewport, sideways ? by : 0, sideways ? 0 : by);
    event.stop();
  };
}

/**
 * Dragging the thumb, and clicking the track to page.
 *
 * The press capture SIG-106 landed is what makes this possible: while a button is
 * held, every motion and the release go to whatever the press landed on wherever
 * the pointer got to -- so a drag that wanders off the bar, or off the canvas
 * entirely, still reaches the thumb and still ends.
 *
 * Every offset is computed from the press rather than accumulated from the last
 * move, so a drag across a long track does not drift by a cell per frame of
 * rounding.
 *
 * It stops the release **and** the click, which is the trap AGENTS.md records:
 * stopping an event stops it bubbling and does not cancel a different one, so a
 * component that owns a drag and does not want the derived click has to say both.
 */
function wireDrag(
  bar: Element,
  viewport: Element,
  axis: 'horizontal' | 'vertical',
  read: () =>
    | { area: { height: number; width: number; x: number; y: number }; thumb: Thumb }
    | undefined
): void {
  const down = axis === 'vertical';
  let drag: { from: number; offset: number } | undefined;

  bar.onMouse = (event: MouseEvent): void => {
    if (event.kind === 'mouseup') {
      drag = undefined;
      event.stop();
      return;
    }
    if (event.kind === 'click') {
      // not a second answer to the press that produced it
      event.stop();
      return;
    }
    if (event.kind !== 'mousedown' && event.kind !== 'mousemove') {
      // a wheel over the bar, and the enter and leave either side of it: left
      // to bubble, so the wheel reaches the box this bar belongs to
      return;
    }

    const state = read();
    if (!state) {
      return;
    }

    const { area, thumb } = state;
    const whole = scrollRange(viewport);
    const track = down ? area.height : area.width;
    const pointer = down ? event.y : event.x;
    const origin = down ? area.y : area.x;
    const inner = viewportOf(viewport);
    const range = down ? whole.y : whole.x;
    const at = viewport.scroll ?? { x: 0, y: 0 };
    const offset = down ? at.y : at.x;

    if (event.kind === 'mousedown') {
      const local = pointer - origin;
      if (local >= thumb.start && local < thumb.start + thumb.size) {
        drag = { from: pointer, offset };
      } else {
        // the track above or below the thumb pages towards the click, which is
        // what a terminal pager and every scrollbar do
        const page = Math.max(1, (down ? (inner?.height ?? 1) : (inner?.width ?? 1)) - 1);
        const by = local < thumb.start ? -page : page;
        scrollBy(viewport, down ? 0 : by, down ? by : 0);
      }
      event.stop();
      return;
    }

    if (drag) {
      const span = track - thumb.size;
      if (span > 0) {
        const moved = ((pointer - drag.from) * range) / span;
        const next = Math.round(drag.offset + moved);
        scrollBy(viewport, down ? 0 : next - at.x, down ? next - at.y : 0);
      }
      event.stop();
    }
  };
}
