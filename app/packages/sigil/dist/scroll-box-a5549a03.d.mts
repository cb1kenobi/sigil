import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { a as WheelDirection } from "./mouse-9af8819e.mjs";
import { C as State } from "./index-309d18b2.mjs";
/** Which axes a scroll box scrolls, and therefore which bars it draws. */
type ScrollAxis = "both" | "horizontal" | "vertical";
interface ScrollRows {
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
interface RowWindow {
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
interface ScrollControl {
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
interface ScrollBoxProps {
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
  /** The host box's own props: the height it is given, a border, a class. */
  props?: ElementPropsWithout<"onKey" | "onMouse">;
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
declare function wheelStep(): (direction: WheelDirection) => number;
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
declare function rowWindow(count: number, height: number, offset: number, view: number): RowWindow;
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
declare function scrollControl(host: Element): ScrollControl | undefined;
/**
 * Builds a scroll box.
 *
 * @param props - The content, the axes, and the host's own props.
 * @returns The host element.
 */
declare function ScrollBox(props: ScrollBoxProps): Element;
export { ScrollControl as a, scrollControl as c, ScrollBoxProps as i, wheelStep as l, ScrollAxis as n, ScrollRows as o, ScrollBox as r, rowWindow as s, RowWindow as t };