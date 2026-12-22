/**
 * Scrolling a clipping box: how far it can go, and how to bring a box into view.
 *
 * The layout engine already scrolls -- `Element.scrollTo()` writes an offset and
 * the placement shifts the boxes by it, deliberately, so that a scrolled child's
 * box *is* where it is drawn. What that leaves out is everything a caller needs
 * to decide *what* to scroll to, and this is that: the range an offset may take,
 * a clamped relative move, and the walk that brings a focused row back on screen.
 *
 * It imports nothing but types, for the reason `hit.ts` does: the input router
 * reads this to keep the focus ring and the clip rect in agreement, and reaching
 * it through a module that touches the layout engine would put the whole drawing
 * stack behind `@ttylabs/sigil/input`.
 */

import { clips as clipsContent } from '../layout/flex.js';
import type { Box } from '../layout/index.js';
import type { Element, Tree } from './index.js';

/**
 * Whether a box clips what its descendants draw, and so may be scrolled.
 *
 * Asked in three places: the arrange pass, which needs it to narrow the clip and
 * to bound a subtree's extent, this module, and the hit test by way of the clip
 * the first one wrote. It is the layout engine's `clips()` under the element
 * tree's name rather than a copy of it. A copy was kept here on the reasoning
 * that the layout engine takes a `LayoutNode` and may not import the element
 * tree -- which is true, and is a rule about the other direction: the element
 * tree already imports the engine, so asking it costs no boundary at all.
 */
export { clips as clipsContent } from '../layout/flex.js';

/** Keeps an offset inside `0..max`, which is what a scroll offset may be. */
function clampOffset(value: number, max: number): number {
  return Math.max(0, Math.min(max, value));
}

/**
 * How far a clipping box can be scrolled on each axis.
 *
 * Read off the **arranged** tree rather than measured again, which is what makes
 * it exact: `Element.scrollable` is where the content reached as the placement
 * actually put it, so the size this compares against is the one on screen rather
 * than an estimate of it. A box nothing has arranged has no such region and
 * reports no range, which is the honest answer -- there is nothing to scroll
 * until something has been laid out.
 *
 * Both rectangles come from one arrange and neither moves when a new offset is
 * written, which is what makes it safe to ask twice before the next frame: two
 * wheel notches in one read of the stream each get the same range, where a
 * version that added the live offset back would hand the second one a list that
 * had grown by however far the first had scrolled.
 *
 * Compared against the **content** box rather than the padding box the clip uses.
 * A child scrolled under the padding is still drawn, as in CSS, so the padding is
 * room the content may reach into; what it may not do is end before the content
 * box does, which is what this bounds.
 *
 * @param viewport - The clipping box.
 * @returns The largest offset each axis may take, never negative.
 */
export function scrollRange(viewport: Element): { x: number; y: number } {
  const inner = viewport.content ?? viewport.box;
  const reach = viewport.scrollable;
  if (!inner || !reach) {
    return { x: 0, y: 0 };
  }

  return {
    x: Math.max(0, reach.x + reach.width - (inner.x + inner.width)),
    y: Math.max(0, reach.y + reach.height - (inner.y + inner.height)),
  };
}

/**
 * Scrolls a clipping box by a relative amount, clamped to what it has.
 *
 * `scrollTo()` floors at zero and deliberately does not know the top end -- it
 * is on the element, which has no idea how big its content came out. This does,
 * because `scrollRange()` reads the arranged tree.
 *
 * @param viewport - The clipping box.
 * @param dx - Cells to scroll right, negative for left.
 * @param dy - Cells to scroll down, negative for up.
 * @returns Whether the offset moved.
 */
export function scrollBy(viewport: Element, dx: number, dy: number): boolean {
  const at = viewport.scroll ?? { x: 0, y: 0 };
  const max = scrollRange(viewport);
  const next = { x: clampOffset(at.x + dx, max.x), y: clampOffset(at.y + dy, max.y) };

  if (next.x === at.x && next.y === at.y) {
    return false;
  }

  viewport.scrollTo(next.x, next.y);
  return true;
}

/** What `scrollIntoView()` takes: how many cells to keep visible past the element on every side. */
export interface ScrollIntoViewOptions {
  /**
   * Cells to keep visible past the element on every side.
   *
   * What a list wants so that tabbing to the last visible row still shows the
   * next one, which is the difference between knowing there is more and finding
   * out by pressing Tab again.
   */
  margin?: number;
}

/**
 * How far one axis has to move to bring `start..start + size` into the view.
 *
 * Zero where it already fits. Negative to scroll back towards the start, which is
 * what a box above the fold needs. An element **larger** than the view aligns its
 * start edge rather than its end, because showing the top of a row is the useful
 * half of a row that cannot fit -- that is the `nearest` scrolling CSS does, and
 * it falls out of taking the smaller of the two candidate moves.
 */
function offsetInto(
  start: number,
  size: number,
  viewStart: number,
  viewSize: number,
  margin: number
): number {
  const lead = start - margin;
  const tail = start + size + margin;
  const viewEnd = viewStart + viewSize;

  if (lead < viewStart) {
    return lead - viewStart;
  }
  if (tail > viewEnd) {
    return Math.min(tail - viewEnd, lead - viewStart);
  }
  return 0;
}

/**
 * Scrolls every clipping ancestor until an element is on screen, and asks the next
 * layout to check it.
 *
 * It reads where the element is from **the last arrange**, which is the part that
 * is not obvious. A handler that changes what a scroll box holds and moves the
 * focus in the same breath asks about a box the change has not yet moved: the row
 * is revealed at the position it had, the frame then lays the change out, and the
 * view is left looking at the wrong part of the list (SIG-1376). Neither
 * alternative was available -- this module imports nothing that could lay out, and
 * the frame is the one place that does -- so the call also leaves a request for the
 * frame to honour once it has arranged; see {@link takeReveal}. That second look
 * does nothing wherever the first was right, because an element already on screen
 * asks for no scroll.
 *
 * The scroll made here, now, stays: it is what a caller reading the offset straight
 * after the call sees, and what an `onScroll` handler has always heard in the
 * middle of a focus move.
 *
 * @param target - The element to reveal.
 * @param opts - How much room to leave around it.
 * @returns Whether anything scrolled **now**. The look after the next layout is not
 *   counted, because it has not happened.
 */
export function scrollIntoView(target: Element, opts: ScrollIntoViewOptions = {}): boolean {
  const margin = Math.max(0, Math.trunc(opts.margin ?? 0));
  const tree = target.tree;
  const before = tree && owed.get(tree);
  try {
    return reveal(target, margin);
  } finally {
    // in a `finally` because a handler that threw has still scrolled what it
    // scrolled, and the layout it was racing is still coming. And only if no call
    // inside this one left a request first: the scroll above runs `onScroll`, a handler
    // may move the focus there, and that move is the later one -- recording this one
    // over it would name an element the focus has already left
    if (!tree || owed.get(tree) === before) {
      defer(target, margin);
    }
  }
}

/**
 * What a call to `scrollIntoView()` owes the layout that follows it.
 *
 * The element and the margin, which is all a second look needs, and **what every
 * clipping ancestor's offset was when the call returned**. That last part is how a
 * later scroll wins: the request is honoured only if nobody has moved any of those
 * boxes since, so a wheel notch or a handler's own `scrollTo()` that came after the
 * focus move is left where it put the view. Browsers give the same answer for a
 * different reason -- their layout is never stale when `focus()` asks -- and an
 * explicit scroll after a focus is the author's last word there too.
 */
interface Reveal {
  margin: number;
  tree: Tree;
  seen: readonly { at: Element; x: number; y: number }[];
  target: Element;
}

/**
 * One request per tree, the latest, which is the one that names where the focus
 * is. Keyed by the tree because the frame that honours it is the tree's, and weak
 * so that a tree nothing lays out again holds nothing.
 */
const owed = new WeakMap<Tree, Reveal>();

/**
 * Records what a `scrollIntoView()` owes the next layout, when there is one coming.
 *
 * A layout is coming when the tree holds a change that implies one, and every such change
 * has already asked for the frame that lays it out -- which is the frame that pays the
 * request, so asking for a second one here would only add frames. It did: the debug
 * overlay follows with `scrollIntoView()` and an extra paint per call showed in its own
 * frame counter. Nothing pending means the boxes the call read are current, and a
 * request left anyway would be paid by whichever frame happens to lay out next, which
 * is how a view gets scrolled back to a focus nobody has looked at since. A signal
 * written and not yet flushed has marked nothing, so it is invisible here: that is the
 * limit, and the element tree's AGENTS.md records it.
 */
function defer(target: Element, margin: number): void {
  const tree = target.tree;
  const pending = tree?.marks;
  if (
    !tree ||
    !pending ||
    (pending.classes.size === 0 &&
      pending.children.size === 0 &&
      pending.layout.size === 0 &&
      pending.props.size === 0 &&
      pending.within.size === 0)
  ) {
    return;
  }
  const seen: { at: Element; x: number; y: number }[] = [];
  for (let at = target.parent; at; at = at.parent) {
    if (clipsContent(at.style)) {
      seen.push({ at, x: at.scroll?.x ?? 0, y: at.scroll?.y ?? 0 });
    }
  }
  owed.set(tree, { margin, seen, target, tree });
}

/**
 * Takes what `scrollIntoView()` left for this tree's next layout.
 *
 * The frame calls it where it drains the tree's marks, and **takes** rather than
 * peeks: a request is for one frame, and one that was not paid then is dropped,
 * because a frame that laid nothing out has boxes that were already current when
 * the call read them.
 *
 * @param tree - The tree the frame is about to settle.
 * @returns The request, to hand to {@link revealAfterLayout} once the layout has run.
 */
export function takeReveal(tree: Tree): Reveal | undefined {
  const request = owed.get(tree);
  if (request) {
    owed.delete(tree);
  }
  return request;
}

/**
 * Brings a request `scrollIntoView()` left on screen, against boxes that are now current.
 *
 * Dropped, without a look, when the element has left the tree or any box the first
 * call scrolled has been scrolled since -- the later write is the one that means it.
 *
 * @param request - What {@link takeReveal} returned.
 * @returns Whether anything scrolled, which is whether the frame has to lay out again.
 */
export function revealAfterLayout(request: Reveal): boolean {
  for (const { at, x, y } of request.seen) {
    if ((at.scroll?.x ?? 0) !== x || (at.scroll?.y ?? 0) !== y) {
      return false;
    }
  }
  // the tree it was asked of, and not any: an element moved to another tree since is that
  // tree's to reveal
  return request.target.tree === request.tree ? reveal(request.target, request.margin) : false;
}

/**
 * Scrolls every clipping ancestor until an element is on screen.
 *
 * This is what the focus ring calls, and the reason it has to exist: the ring is
 * rebuilt from the tree and already skips a `display: none` subtree, because
 * there is nothing on screen there to move the focus to. A row below the fold is
 * the analogous case with the opposite answer -- it *is* on screen, somewhere the
 * user cannot see, so the fix is to scroll rather than to skip. Without it,
 * tabbing into a long list moves a highlight nobody can find and the app looks
 * like it stopped responding.
 *
 * Walked innermost outward, carrying what the nearer ancestors have already
 * moved. That accumulation is the part that is easy to get wrong: scrolling an
 * inner box moves the target and leaves the inner box itself where it was, so the
 * next ancestor out has to be asked about where the target has *got to* rather
 * than about the box the last arrange gave it. Scrolling an **outer** box moves
 * the inner one and the target together, which is why the other order would need
 * no accumulation and would also be wrong -- it would scroll the outer box to a
 * position the inner one is about to leave.
 *
 * Every offset comes from one arranged tree, so nothing is re-laid-out in the
 * middle: `scrollTo()` marks layout, and the frame that follows is where the
 * boxes move.
 *
 * The chain is collected **before** anything scrolls, and that is not tidiness:
 * `scrollTo()` dispatches `onScroll`, a handler may mutate the tree -- rebuilding
 * a window is exactly what one is for -- and walking `.parent` as it went meant
 * an ancestor detached by a nearer one's handler ended the walk in silence.
 * Measured over three nested clipping boxes: with the innermost's handler
 * detaching the one above it, the outermost was never scrolled at all and
 * `scrollIntoView()` still answered `true`. A list of elements taken up front
 * cannot be shortened by what the scrolling does, and a detached ancestor is then
 * merely one more box the target is no longer inside.
 *
 * @param target - The element to reveal.
 * @param margin - Cells to keep visible past it on every side.
 * @returns Whether anything scrolled.
 */
function reveal(target: Element, margin: number): boolean {
  const area = target.box;
  if (!area) {
    // nothing has laid this out, so there is no position to reveal
    return false;
  }

  const chain: Element[] = [];
  for (let at = target.parent; at; at = at.parent) {
    chain.push(at);
  }

  let shiftX = 0;
  let shiftY = 0;
  let moved = false;

  for (const at of chain) {
    if (!clipsContent(at.style)) {
      continue;
    }
    const inner = at.content ?? at.box;
    if (!inner) {
      continue;
    }

    // where the target has reached, after everything nearer has scrolled. A
    // scroll of `d` moves the content up or left by `d`, so the target's own
    // position falls by exactly that
    const seenX = area.x - shiftX;
    const seenY = area.y - shiftY;

    const dx = offsetInto(seenX, area.width, inner.x, inner.width, margin);
    const dy = offsetInto(seenY, area.height, inner.y, inner.height, margin);
    if (dx === 0 && dy === 0) {
      continue;
    }

    const was = at.scroll ?? { x: 0, y: 0 };
    const max = scrollRange(at);
    const next = { x: clampOffset(was.x + dx, max.x), y: clampOffset(was.y + dy, max.y) };
    if (next.x === was.x && next.y === was.y) {
      continue;
    }

    at.scrollTo(next.x, next.y);
    // the clamped move rather than the asked-for one, or an ancestor that could
    // not go as far as it was told would hand the next one out a lie
    shiftX += next.x - was.x;
    shiftY += next.y - was.y;
    moved = true;
  }

  return moved;
}

/**
 * Whether two rectangles share a cell.
 *
 * Exported for the two walks that cull with it, and written here rather than in
 * each so that paint and the hit test cannot come to disagree about what "off
 * screen" means. A zero-area rectangle overlaps nothing, which is what makes an
 * empty clip cull a whole subtree rather than keeping it.
 *
 * @param a - One rectangle.
 * @param b - The other.
 * @returns Whether they intersect.
 */
export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
