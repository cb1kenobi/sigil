/**
 * The three passes that put an element tree on screen: style, arrange, paint.
 *
 * Settling styles resolves the cascade over the tree and writes each element's
 * resolved style back onto it. Arrange runs the layout engine and writes each box
 * back onto the element that earned it. Paint walks the result in document order
 * and draws backgrounds, borders, text, and whatever a `raw` element draws for
 * itself. They live together because they are one sequence and because each is
 * the precondition of the next.
 *
 * Paint order is `z-index` then document order, and a box whose `overflow` is not
 * `visible` clips what its descendants draw to its padding box.
 */

import { intersect } from '../canvas/buffer.js';
import { ATTR, DEFAULT_COLOR, type Painter, type Style as CellStyle } from '../canvas/index.js';
import { layoutTreeInto, measureSubtreeIn, type Reuse } from '../layout/flex.js';
import { LayoutState, relayoutTree } from '../layout/incremental.js';
import {
  borderCells,
  type Box,
  type LayoutOptions,
  type LayoutResult,
  layoutTree,
  type Measurement,
} from '../layout/index.js';
import type { Style, Update } from '../style/index.js';
import { Cascade, Restyler } from '../style/index.js';
import { stringWidth } from '../width/index.js';
import { truncate } from '../wrap/index.js';
// paint order lives in `hit.js` rather than here, though this is its primary
// reader: the hit test walks the same list backwards, and that module is the one
// that has to stay clear of the drawing stack, since the input router imports it
import { handlerEpoch } from './handler-epoch.js';
import { paintOrder } from './hit.js';
import type { Element } from './index.js';
// the clip predicate and the overlap test live in `scroll.js`, which imports
// nothing but types: the input router reads the same two, and reaching them
// through this module would put the drawing stack behind the key router
import { clipsContent, overlaps } from './scroll.js';

/**
 * The characters each border style is drawn with.
 *
 * Top-left, top, top-right, right, bottom-right, bottom, bottom-left, left. The
 * property is named for a character set rather than for a rendering mode --
 * `solid` and `dashed` mean nothing to a terminal -- so this table is the whole
 * of what `border-style` means.
 */
const BORDERS: Record<string, readonly string[]> = {
  ascii: ['+', '-', '+', '|', '+', '-', '+', '|'],
  bold: ['┏', '━', '┓', '┃', '┛', '━', '┗', '┃'],
  double: ['╔', '═', '╗', '║', '╝', '═', '╚', '║'],
  round: ['╭', '─', '╮', '│', '╯', '─', '╰', '│'],
  single: ['┌', '─', '┐', '│', '┘', '─', '└', '│'],
};

/**
 * The cell style a resolved style paints with.
 *
 * One `Color` type is shared with the canvas already, so this is the attributes
 * and nothing else -- the resolved style carries them as booleans because that
 * is what a stylesheet writes, and a cell carries them as bits because that is
 * what a diff compares.
 *
 * @param style - The resolved style.
 * @returns The cell style.
 */
export function cellStyle(style: Style): CellStyle {
  let attrs = ATTR.none;
  if (style.bold) {
    attrs |= ATTR.bold;
  }
  if (style.dim) {
    attrs |= ATTR.dim;
  }
  if (style.italic) {
    attrs |= ATTR.italic;
  }
  if (style.underline) {
    attrs |= ATTR.underline;
  }
  if (style.strikethrough) {
    attrs |= ATTR.strikethrough;
  }
  if (style.overline) {
    attrs |= ATTR.overline;
  }
  if (style.inverse) {
    attrs |= ATTR.inverse;
  }

  return { attrs, bg: style.backgroundColor, fg: style.color, link: '' };
}

/**
 * The rectangle a box clips its descendants to.
 *
 * The padding box, which is the border box with the border taken off: what a box
 * clips is what its descendants draw and never its own border, because the border
 * *is* the edge and a box that clipped itself would erase the frame it is drawing.
 *
 * @param area - The element's border box.
 * @param style - Its resolved style.
 * @returns The padding box.
 */
function paddingBox(area: Box, style: Style): Box {
  const border = borderCells(style);
  return {
    height: Math.max(0, area.height - border * 2),
    width: Math.max(0, area.width - border * 2),
    x: area.x + border,
    y: area.y + border,
  };
}

/**
 * The smallest rectangle holding both, or `a` where it already holds `b`.
 *
 * The early return is not tidiness: a child inside its parent is the common case
 * by an enormous margin, so a tree of ten thousand rows allocates one rectangle
 * per level that actually overflows rather than one per element.
 *
 * @param a - One rectangle.
 * @param b - The other.
 * @returns Their union.
 */
function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.width, b.x + b.width);
  const bottom = Math.max(a.y + a.height, b.y + b.height);

  if (x === a.x && y === a.y && right === a.x + a.width && bottom === a.y + a.height) {
    return a;
  }
  return { height: bottom - y, width: right - x, x, y };
}

/**
 * What a clipping box's content reaches, with the scroll taken back out.
 *
 * The content box unioned with what its children came to, which is what bounds a
 * scroll offset -- and shifted back by the offset the placement used, so that the
 * answer does not move when somebody writes a new one. The content box is in
 * there as a floor, so a box whose content fits reports a region exactly its own
 * size and therefore no range at all.
 *
 * @param node - The laid-out node.
 * @param offset - The offset the placement shifted its children by.
 * @param reach - The union of its children's extents, as placed.
 * @returns The region, in the coordinates the children were placed in before
 *   anything scrolled them.
 */
function scrollableRegion(
  node: LayoutResult,
  offset: { x: number; y: number } | undefined,
  reach: Box | undefined
): Box {
  const base = node.content ?? node.box;
  if (!reach) {
    return base;
  }

  const unshifted =
    offset && (offset.x !== 0 || offset.y !== 0)
      ? { height: reach.height, width: reach.width, x: reach.x + offset.x, y: reach.y + offset.y }
      : reach;
  return union(base, unshifted);
}

/** Whether two clips are the same rectangle, where `undefined` is no clip. */
function sameBox(a: Box | undefined, b: Box | undefined): boolean {
  return (
    a === b ||
    (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
  );
}

/** Where a viewport was before a layout moved it. */
export interface Placed {
  readonly box: Box;
  readonly clip: Box | undefined;
}

/**
 * Lays a tree out and writes every box back onto the element it belongs to.
 *
 * Matched by index rather than by identity, which is what the layout engine
 * guarantees and says so: `result.children[i]` answers for `node.children[i]`
 * whatever `order`, `display: none`, or the same node appearing twice did to the
 * placement.
 *
 * Two things this walk decides rather than copies, and both are rectangles more
 * than one pass above needs.
 *
 * The **clip** is every ancestor's `overflow` intersected: what paint draws
 * inside, and what a hit test asks about.
 *
 * The **extent** is the union of a subtree's boxes, taken on the way back up and
 * bounded at a box that clips. It is what paint culls against and what the hit
 * test skips a subtree by, and it is sound where the element's own box is not: a
 * child with `overflow: visible` is drawn outside its parent, so a parent whose
 * box misses the clip can still hold a descendant that does not. `visibility:
 * hidden` contributes, because paint skips the element and not its children and a
 * descendant that sets `visible` is drawn; `display: none` contributes a zero box
 * at the content origin, which is already inside the parent and so moves nothing.
 *
 * @param root - The root element.
 * @param opts - The space available.
 * @param resized - Collects every element carrying an `onResize` handler that has
 *   not been told the size this layout gave it, and every element carrying an
 *   `onLayout` handler, which is owed a call by every layout. **Added to** rather than cleared,
 *   because a caller that lays out twice -- which `layoutInto()` does for an
 *   auto-height canvas -- would otherwise lose the first pass's answer to the
 *   second pass agreeing with it; a set rather than a list so that the two cannot
 *   dispatch one element twice. Clearing is the caller's, once, before the layout
 *   it is asking about.
 * @param shifted - Collects every **viewport** whose box moved on screen, keyed to the box and
 *   the clip it had before this frame's first layout that changed either -- the clip because a viewport
 *   that leaves from under a selection inside an ancestor that has since shrunk is judged by
 *   what was visible then, not now. A viewport is an element that clips, carries a
 *   scroll offset, or is a `raw` that draws its own window: the ones whose text a selection
 *   can be over and which a layout can move with nobody having scrolled them (SIG-897). The
 *   box kept is the **first** one seen, `set` only where there is none, because a caller
 *   that lays out twice in a frame would otherwise keep the first pass's answer as the
 *   place the second one started. **Added to** and never cleared here, for that reason; the
 *   reader empties it once it has judged. A box with no earlier box is new and moved from
 *   nowhere. Only the origin and the clip are compared: a size that changed moved no text on its own row.
 * @returns The laid-out tree, for anything that wants it directly.
 */
export function arrange(
  root: Element,
  opts: LayoutOptions,
  resized?: Set<Element>,
  shifted?: Map<Element, Placed>
): LayoutResult {
  const result = layoutTree(root, opts);
  walker(resized, shifted)(root, result, undefined);
  return result;
}

/**
 * The walk that writes a layout back onto the elements it is of.
 *
 * What `arrange()` does with the result, apart from asking for it, so that a layout that was
 * only of part of the tree can write that part back with the same code and not a second copy
 * of it (SIG-771).
 *
 * @param resized - As `arrange()` takes it.
 * @param shifted - As `arrange()` takes it.
 * @param found - Collects every element that carries `onLayout` or `onResize`, which is what
 *   an incremental layout remembers in place of finding them again.
 * @returns The walk: an element, what the layout made of it, and the clip it is under; it answers
 *   the element's extent.
 */
function walker(
  resized: Set<Element> | undefined,
  shifted: Map<Element, Placed> | undefined,
  found?: Set<Element>,
  skip?: Reuse
): (element: Element, node: LayoutResult, clip: Box | undefined) => Box {
  const walk = (element: Element, node: LayoutResult, clip: Box | undefined): Box => {
    // a subtree the layout handed back as it was, under the same clip, was written onto these
    // elements by the walk that last passed it: what is in it is what it was. The hooks in it are
    // the registry's to answer for, since the walk is what found them
    if (
      skip &&
      skip.reused.has(node) &&
      !skip.moved.has(node) &&
      element.box === node.box &&
      element.content === node.content &&
      element.extent !== undefined &&
      element.children.length === node.children.length &&
      (element.clip === clip || (element.clip && clip && sameBox(element.clip, clip)))
    ) {
      return element.extent;
    }
    if (found && (element.onLayout || element.onResize)) {
      found.add(element);
    }
    // an `onLayout` is asked after every layout, so it is collected whatever moved:
    // what it depends on is another element's box, which this walk cannot compare
    if (resized && element.onLayout) {
      resized.add(element);
    } else if (resized && element.onResize) {
      // the size the handler was last **told**, which is not the same question as
      // the size the last layout left and is the right one. They part on exactly
      // the paths where a dispatch did not happen: a handler that **threw**, and
      // the last pass of a loop that hit its bound. Measured as the first of
      // those -- a row builder that threw while a resize was rebuilding a window
      // left the viewport's box already at its new size, so no later layout
      // collected it and the stale window survived every resize back to the same
      // height. Which is the defect SIG-131 records one hook along, where "no
      // later scroll to that same window could repair it"
      //
      // `content ?? box` because that is the size a box holding children was
      // given to put them in, and is the same pair a component asks -- the
      // border box answers for a `text` or a `raw`, which has no content box.
      // Nothing told yet is a change: it is how a list bounded by its parent
      // learns its real height at all, and is the whole of the flex-sized first
      // frame
      if (untold(element, node.content ?? node.box)) {
        resized.add(element);
      }
    }

    // what this element clips *for* is the clip its children are subject to,
    // which is this one narrowed by its padding box where its `overflow` asks
    const clipping = clipsContent(element.style);

    const was = element.box;
    if (
      shifted &&
      was &&
      (clipping || element.scroll !== undefined || element.type === 'raw') &&
      !shifted.has(element) &&
      // the origin, or the clip that decides how much of it was visible: a pass that only
      // shrinks an ancestor's clip must leave the entry the next pass's move will be judged by
      (was.x !== node.box.x || was.y !== node.box.y || !sameBox(element.clip, clip))
    ) {
      shifted.set(element, { box: was, clip: element.clip });
    }
    element.box = node.box;
    element.content = node.content;
    element.clip = clip;

    const inner = clipping ? intersect(clip, paddingBox(node.box, element.style)) : clip;

    let extent = node.box;
    let reach: Box | undefined;

    for (const [i, child] of element.children.entries()) {
      const laid = node.children[i];
      if (!laid) {
        continue;
      }
      const reached = walk(child, laid, inner);
      // no `display: none` check, and one was written and then deleted for
      // failing its own sabotage: the engine gives such a child a zero box at
      // the content origin and lays nothing inside it out at all, so the union
      // cannot move and the check changed no answer. Were that ever to change,
      // the extent would merely grow -- which makes culling conservative rather
      // than wrong, so this is also the safe direction to be relying on
      reach = reach ? union(reach, reached) : reached;
      // a clipping box's extent is its own border box and nothing further: its
      // descendants cannot paint outside it however far they reach, which is
      // what keeps a nested scroll region from reporting its whole content to
      // the box around it
      if (!clipping) {
        extent = union(extent, reached);
      }
    }

    element.extent = extent;
    element.scrollable = clipping ? scrollableRegion(node, element.scroll, reach) : undefined;
    return extent;
  };

  return walk;
}

/**
 * What an arrange keeps between frames so that the next one can be a part of the tree (SIG-771).
 *
 * The layout engine's own state, and the elements carrying a layout hook that the last walk found,
 * because a walk of part of the tree finds only the hooks in that part.
 */
export class Arrangement {
  /** The elements with an `onLayout` or an `onResize`, as of the last walk of the part they are in. */
  handlers: Set<Element> = new Set<Element>();
  /** `handlerEpoch()` when `handlers` was last made whole: a hook assigned since is not in it. */
  seen = -1;
  readonly state: LayoutState = new LayoutState();
}

/**
 * Whether an arrangement describes this tree at this size, which is what a layout of only the
 * part of it that changed is valid against (SIG-1344).
 *
 * The same test `relayoutTree()` makes before it will lay out part of a tree, asked first by a
 * caller that would otherwise lay the tree out once at a size it was about to change.
 *
 * @param arrangement - What the last call kept.
 * @param root - The root element.
 * @param opts - The space available.
 * @returns Whether the last layout was of this root at exactly this size.
 */
export function arrangedAt(arrangement: Arrangement, root: Element, opts: LayoutOptions): boolean {
  const { state } = arrangement;
  return (
    state.root === root &&
    state.opts !== undefined &&
    state.opts.width === opts.width &&
    state.opts.height === opts.height
  );
}

/**
 * What the root would ask for, from the measurements the last arrange kept (SIG-1344).
 *
 * `measureSubtree()` from nothing, which is every node of the tree asked every question it has,
 * answered by what the layout that just ran already asked: a node a change did not reach has
 * the answer it gave, and one it did has been asked again by that layout. Only valid straight
 * after an `arrangeChanged()`, which is what leaves the cache true of the tree.
 *
 * @param arrangement - What `arrangeChanged()` just kept.
 * @param root - The root element.
 * @param width - The width to measure against.
 * @returns The intrinsic size.
 */
export function measureArranged(
  arrangement: Arrangement,
  root: Element,
  width: number
): Measurement {
  return measureSubtreeIn(root, width, arrangement.state.cache);
}

/**
 * The most changed elements an incremental layout is always attempted for, whatever the tree
 * (SIG-1253 raises it for a large one).
 *
 * Each costs a walk up the ancestors and a measure at every one of them it climbs, so many of
 * them together cost more than the whole layout they were meant to avoid, and a screen that
 * changed that much is not one a part of can serve.
 */
const MOST_CHANGES = 64;

/**
 * How many times fewer than the tree's nodes the changes have to be for an incremental layout
 * to be attempted, where that is more than `MOST_CHANGES` (SIG-1253). A count of changes is not
 * a cost, and `relayoutTree()` also gives up where they make a third of the tree dirty.
 *
 * A fixed bound is the wrong one for a large tree. A streamed reply is rebuilt as new elements
 * under one changed parent, each of them marked, so a bubble of seventy elements was a layout of
 * the whole of a tree of twenty-eight thousand -- 37 ms against 1.4 ms -- and so was every piece
 * after it. What a change costs is the walk up from it, about 6.8 microseconds for a text edited
 * among thousands, and what a layout from nothing costs is about 4.6 microseconds a node, so the
 * two cross near two changes in three of a tree's nodes in a flat tree. That is not a bound for a
 * deep one, where the changes reach far more than themselves, so this only decides whether a
 * layout is attempted and the dirty share decides whether it is kept. `records.nodes` is the
 * size of the tree at its last layout from nothing, so after a tree has shrunk through a layout
 * that was not one the dirty share is off until the next that is, and a deep tree can cost up to
 * the 1.2 to 1.7 times measured -- of the smaller tree.
 * `layout/AGENTS.md` has the numbers.
 */
const CHANGED_SHARE = 8;

/**
 * Lays a tree out, and lays out again only the part of it that a change reached (SIG-771).
 *
 * `arrange()` for a caller that keeps an `Arrangement` between frames. Given what changed since
 * the last call, it lays out the nodes that change can have reached and writes those back, which
 * is nearly always far less than the tree -- and what it answers is the layout of the whole tree
 * all the same, the one a layout from nothing would have made. Given nothing, or anything it
 * cannot answer for, it **is** `arrange()`: whole, and from nothing, so that what it is not sure
 * of costs time and never a wrong box.
 *
 * @param arrangement - What the last call kept.
 * @param root - The root element.
 * @param opts - The space available.
 * @param resized - As `arrange()` takes it.
 * @param shifted - As `arrange()` takes it.
 * @param changes - Each element whose layout changed since the last call, and whether it was its
 *   own style, as opposed to what is inside it. `undefined` says nothing is known.
 * @returns The laid-out tree, and whether only a part of it was laid out.
 */
export function arrangeChanged(
  arrangement: Arrangement,
  root: Element,
  opts: LayoutOptions,
  resized: Set<Element> | undefined,
  shifted: Map<Element, Placed> | undefined,
  changes: ReadonlyMap<Element, boolean> | undefined
): { partial: boolean; result: LayoutResult } {
  const { handlers, state } = arrangement;
  state.reuse = undefined;
  const relaid =
    changes &&
    changes.size <= Math.max(MOST_CHANGES, state.records.nodes / CHANGED_SHARE) &&
    arrangement.seen === handlerEpoch() &&
    relayoutTree(state, root, opts, changes, (node) => (node as Element).parent);

  if (!relaid || (relaid.starts.length === 1 && relaid.starts[0] === relaid.result)) {
    // the whole tree: from nothing where nothing is known, or from the root where that is what
    // the change reached -- the walk is the same either way, and so is what it finds
    const result = relaid ? relaid.result : layoutTreeInto(root, opts, state);
    // a walk that skips what was reused finds only the hooks in what it walked, so the registry
    // that was is kept and added to; a walk of all of it finds them all again
    const skip = relaid ? relaid.reuse : undefined;
    const found = skip ? handlers : new Set<Element>();
    walker(resized, shifted, found, skip)(root, result, undefined);
    arrangement.handlers = found;
    arrangement.seen = handlerEpoch();
    if (skip) {
      callHooks(root, found, resized);
    }
    return { partial: false, result };
  }

  const walk = walker(resized, shifted, handlers, relaid.reuse);
  for (const start of relaid.starts) {
    const element = start.node as Element;
    const was = element.extent;
    walk(element, start, element.clip);
    if (!sameBox(was, element.extent)) {
      reachUp(state, element);
    }
  }

  // what a part of the tree cannot be asked about is asked here: a hook was found by the walk
  // that last passed it, and an `onLayout` is owed a call by **every** layout, so each one
  // that is still there is collected whether or not this one reached it
  callHooks(root, handlers, resized);
  return { partial: true, result: relaid.result };
}

/**
 * Collects what the elements in the registry are owed a call for, and forgets the ones that no
 * longer have a hook or are no longer in the tree.
 *
 * @param root - The root element.
 * @param handlers - The registry.
 * @param resized - As `arrange()` takes it.
 */
function callHooks(root: Element, handlers: Set<Element>, resized: Set<Element> | undefined): void {
  for (const element of handlers) {
    if (!(element.onLayout || element.onResize) || !within(root, element)) {
      handlers.delete(element);
    } else if (hidden(element)) {
      // a whole layout does not go beneath a `display: none` box, so it calls nothing there and
      // its box is the one from before it was hidden. Kept, because showing it is a style change
      // and walks it
      continue;
    } else if (resized && element.box) {
      if (element.onLayout) {
        resized.add(element);
      } else if (untold(element, element.content ?? element.box)) {
        resized.add(element);
      }
    }
  }
}

/**
 * Whether a `display: none` element is above this one, which is where a layout does not go.
 *
 * Above it and not at it: a whole layout gives a hidden box a zero box and walks it, so its own
 * `onLayout` is called every layout, and only what is beneath it is skipped. Starting at the
 * element would make an incremental frame call less than a whole one does.
 */
function hidden(element: Element): boolean {
  for (let at = element.parent; at; at = at.parent) {
    if (at.style.display === 'none') {
      return true;
    }
  }
  return false;
}

/** Whether an element is in the tree under `root`. */
function within(root: Element, element: Element): boolean {
  for (let at: Element | undefined = element; at; at = at.parent) {
    if (at === root) {
      return true;
    }
  }
  return false;
}

/**
 * Takes the extent and the scrollable region of every ancestor of an element up to date, for as
 * far as the change in its extent goes.
 *
 * A walk of part of the tree writes the part, and what a box above it reaches is a union over its
 * children's, which only that box can say. Stops at the first ancestor whose extent came out as
 * it was: one that clips reports its own box whatever is inside, so a scroll box ends the climb,
 * after it has taken its scrollable region from what changed.
 *
 * @param state - The layout state, for the result each ancestor was placed as.
 * @param from - The element whose extent changed.
 */
function reachUp(state: LayoutState, from: Element): void {
  for (let element = from.parent; element; element = element.parent) {
    const node = state.resultOf(element);
    if (!node) {
      return;
    }
    const clipping = clipsContent(element.style);
    let extent = node.box;
    let reach: Box | undefined;
    for (const child of element.children) {
      const reached = child.extent ?? child.box;
      if (!reached) {
        continue;
      }
      reach = reach ? union(reach, reached) : reached;
      if (!clipping) {
        extent = union(extent, reached);
      }
    }
    const was = element.extent;
    element.extent = extent;
    element.scrollable = clipping ? scrollableRegion(node, element.scroll, reach) : undefined;
    if (sameBox(was, extent)) {
      return;
    }
  }
}

/**
 * The size each element's `onResize` was last told about.
 *
 * A `WeakMap` rather than a field, because the elements that carry the hook are a
 * handful and every element would otherwise pay a slot for it -- and `arrange()`
 * only ever asks about one it has already found a handler on. Keyed by element, so
 * two renderers cannot see each other's answers.
 */
const told = new WeakMap<Element, { height: number; width: number }>();

/**
 * Whether an element's `onResize` has not been told this size.
 *
 * @param element - The element.
 * @param now - The size the layout gave it: `content ?? box`.
 * @returns Whether its handler is owed a call.
 */
function untold(element: Element, now: { height: number; width: number }): boolean {
  const was = told.get(element);
  return !was || was.height !== now.height || was.width !== now.width;
}

/**
 * How many extra layouts a frame will spend settling what a resize changed.
 *
 * A **cycle breaker rather than a budget**: the loop exits the moment nothing
 * reports a change, so the ordinary case spends exactly one -- a windowed list
 * learns its viewport's height, rebuilds its window, and the layout after that
 * gives the viewport the same height again, because the two spacers keep the
 * content's total height at `count * height` whichever rows are built. What the
 * headroom is for is a windowed list **inside** one, which settles a level per
 * pass because the inner viewport does not exist until the outer window has been
 * built; four is more nesting than a terminal UI has, and a configuration that
 * genuinely does not converge is laid out at the last window it reached rather
 * than spinning, which is the status quo rather than a new failure.
 */
const RESIZE_PASSES = 4;

/**
 * Tells the elements that have not been told their current size, and every
 * `onLayout` that a layout happened, and lays out again where that changed the
 * tree.
 *
 * The second half of what `arrange()`'s `resized` collects, and it is here rather
 * than in `arrange()` for one structural reason: a handler that *builds* elements
 * leaves them with the shared frozen initial style, which carries none of their
 * props -- so a slot built below the cascade would be laid out with neither the
 * `height` nor the `flex-shrink: 0` that the whole windowing mechanism rests on.
 * `arrange()` is below the cascade and stays there, so the dispatch belongs to
 * whoever can restyle and lay out again, which is a frame.
 *
 * A handler on an element an **earlier** handler detached is still called. That is
 * `scrollIntoView()`'s own rule -- the list is taken up front and cannot be
 * shortened by what the handlers do -- and the cost of being wrong about it is a
 * window rebuilt on a subtree nobody looks at, which is wasted work rather than a
 * wrong answer. Guarding on `element.tree` would be worse than nothing, since
 * `renderToString()` has no tree at all and nothing would ever be dispatched.
 *
 * @param resized - What the last layout collected.
 * @param again - Restyles what the handlers built and lays out again, refilling
 *   `resized` from scratch -- clearing it is the layout's, which is where the
 *   collection begins.
 */
export function settleResized(resized: ReadonlySet<Element>, again: () => void): void {
  for (let pass = 0; pass < RESIZE_PASSES; pass++) {
    let changed = false;
    // every one of them, rather than stopping at the first that says yes: a
    // handler is being told its own box moved, and one that is not called is one
    // window left describing a viewport that is not there any more
    for (const element of resized) {
      const size = element.content ?? element.box;
      // asked again because an element carrying `onLayout` is collected whether
      // or not its size moved, and `onResize` is still only for one that did
      if (element.onResize && size && untold(element, size)) {
        if (element.onResize(element) === true) {
          changed = true;
        }
        // recorded **after** the handler returned, which is the whole of what
        // makes the question above "does it know?" rather than "did it move?": a
        // handler that threw records nothing, so the next layout asks it again
        told.set(element, { height: size.height, width: size.width });
      }
      if (element.onLayout?.(element) === true) {
        changed = true;
      }
    }
    if (!changed) {
      return;
    }
    again();
  }
}

/**
 * How far an arranged tree actually reached, in both directions.
 *
 * `measureSubtree()` answers what a tree would ask for, and it is a guess in two
 * ways. A row whose children flex is measured with each child offered the whole
 * content box while placement hands each one a share, so a description that
 * wraps to three lines in its share measures two lines tall in the room it was
 * offered. And a box with a declared width reports that width however far its
 * content overflows it, so a word wider than the column it is in is invisible to
 * the measure and is cut off by whatever the measure sized. The layout itself is
 * right -- `remeasureLine()` settles each item at the width flexing gave it, and
 * an overflowing word keeps its own box -- so this asks the arranged tree rather
 * than asking again for an estimate.
 *
 * Every descendant is walked rather than only the root's children, because a box
 * that fits can hold one that does not: **unclipped** overflow is legitimate
 * here, and the question is "how much room does the answer take" rather than
 * "did anything escape" -- which is what makes a flag name longer than the
 * terminal survive. The root itself is skipped unless it clips, since a root
 * with no declared size fills whatever it was given and would report that back.
 *
 * What it does *not* take room for is a box an ancestor's `overflow` clips away,
 * and the one rule that says so is **a box that clips is where this stops**: its
 * descendants are each clipped to its padding box, which is inside the border box
 * it has just contributed, so nothing below it can ask for more room than it has
 * already asked for. That is why no clip *rectangle* is read here -- the stop
 * means no box with a clipping ancestor is ever visited, so every box this does
 * see has none, and `box.x + box.width` is exactly right for it.
 *
 * It is the bound `Element.extent` takes, for the same structural reason and a
 * different question, and the two must not be merged: that one answers for a
 * whole subtree *including* the root's own box, which here is the space the call
 * was offered rather than the space the answer takes.
 *
 * @param result - What `arrange()` returned.
 * @returns The last row and the last column any box reaches, as counts.
 */
export function arrangedExtent(result: LayoutResult): { height: number; width: number } {
  // the root's own far edges, which is `y + height` and not `height`: `layoutTree()`
  // applies the root's relative offset itself, since every other node's is
  // applied by the parent that places it and the root has no parent -- so a
  // `position: relative` root with `top: 2` is drawn two rows down and reading
  // its size back reports a grid two rows short of it. Measured: a bordered
  // `overflow: hidden` pane at `top: 2, left: 2` came back as the top border row
  // alone, with the text and the bottom border past the end of the grid. Floored
  // at zero for the other direction, where a negative offset puts the whole box
  // above or left of the first cell and nothing of it is drawn
  const rootEdges = (): { height: number; width: number } => ({
    height: Math.max(0, result.box.y + result.box.height),
    width: Math.max(0, result.box.x + result.box.width),
  });

  // a clipping root is the one place the root's own box is the answer rather
  // than the space it was offered: it bounds everything below it to inside its
  // own border box, so there is nothing further to ask -- and its border is
  // drawn on that box while what it clips its children to is the padding box one
  // cell in, so clamping the children instead reports a grid a column short of
  // the frame it is about to draw. Measured: an eight-column bordered pane with
  // `overflow: hidden`, rendered at four, came back as `┌──────` with the right
  // edge gone
  if (clipsContent(result.node.style)) {
    return rootEdges();
  }

  let bottom = 0;
  let right = 0;

  const walk = (node: LayoutResult): void => {
    bottom = Math.max(bottom, node.box.y + node.box.height);
    right = Math.max(right, node.box.x + node.box.width);

    // where it stops, for the reason the doc comment gives. What walking instead
    // costs is the measurement, over a ten-thousand-row list inside a 24-row
    // clip and six interleaved rounds of twenty: **0.00027ms against
    // 0.15715ms** median, visiting 3 nodes rather than 30,003 to learn how big
    // a one-row window is
    if (clipsContent(node.node.style)) {
      return;
    }

    for (const child of node.children) {
      walk(child);
    }
  };

  for (const child of result.children) {
    walk(child);
  }

  // a tree with nothing in it is as big as it measured, which is the root's own
  // box and the one case where reading it back is the answer. Through the same
  // function as the clipping root above, because the offset was wrong here too
  // and had been on `main`: a childless `position: relative` root with `top: 2`
  // drew its one row at row two of a one-row grid, which is to say nowhere
  return result.children.length > 0 ? { height: bottom, width: right } : rootEdges();
}

/** Draws a border around a box, if its style asks for one. */
function paintBorder(painter: Painter, area: Box, style: Style, cell: CellStyle): void {
  const chars = BORDERS[style.borderStyle];
  if (!chars || area.width <= 0 || area.height <= 0) {
    return;
  }

  const [tl, top, tr, right, br, bottom, bl, left] = chars;
  const edge: CellStyle = { ...cell, fg: style.borderColor };
  const { height, width, x, y } = area;
  const last = y + height - 1;
  const end = x + width - 1;

  // a one-cell-wide or one-row-tall border is the corners overlapping, and the
  // corners win: a box that narrow has no edge to draw
  painter.text(x, y, tl, edge);
  painter.text(end, y, tr, edge);
  painter.text(x, last, bl, edge);
  painter.text(end, last, br, edge);

  for (let i = x + 1; i < end; i++) {
    painter.text(i, y, top, edge);
    painter.text(i, last, bottom, edge);
  }
  for (let i = y + 1; i < last; i++) {
    painter.text(x, i, left, edge);
    painter.text(end, i, right, edge);
  }
}

/** Draws a text element's content inside the box the layout gave it. */
function paintText(painter: Painter, element: Element, area: Box, cell: CellStyle): void {
  const { style } = element;
  // asked for rather than worked out again: the layout engine wrapped this very
  // text at this very width on its way to a height, and re-wrapping it here was
  // half of all the grapheme segmentation a help screen did
  const { lines, widths } = element.wrapped(area.width);

  for (const [i, raw] of lines.entries()) {
    if (i >= area.height) {
      // the rows past the bottom of the box are not this pass's to invent a
      // policy for: clipping is the box's `overflow`, and painting them would
      // draw over whatever the layout put underneath
      break;
    }

    // a line wider than the box it was given is cut here rather than left to
    // run off the edge, because `text-overflow` says how. It bites only where a
    // line overflows, which for wrapped text never happens -- so in practice it
    // is what `white-space: nowrap` costs, exactly as in CSS. Read off the text
    // element's own style: the property does not inherit, so a container
    // setting it does not silently truncate every descendant, and the box doing
    // the clipping is this one
    const width = widths[i] ?? stringWidth(raw);
    const line = width > area.width ? truncate(raw, area.width, style.textOverflow) : raw;

    // the width is already known where the line was not cut, and a cut line is
    // a new string that has to be measured
    const slack = Math.max(0, area.width - (line === raw ? width : stringWidth(line)));
    const offset =
      style.textAlign === 'right'
        ? slack
        : style.textAlign === 'center'
          ? Math.floor(slack / 2)
          : 0;

    painter.text(area.x + offset, area.y + i, line, cell);
  }
}

/**
 * Walks a laid-out tree and draws it.
 *
 * `z-index` then document order, which is what `paintOrder()` decides and what
 * the hit test reads back: a later-painted child is the one on top, so the hit
 * test walks the same list backwards.
 *
 * Each element is drawn inside the clip `arrange()` wrote onto it, rather than
 * inside a clip this walk nests up for itself. That reads as though it needed
 * `Painter.clip()` to *replace* rather than intersect, and it does not: nothing
 * here leaves a clip in effect between elements, so the painter's ambient clip is
 * always empty when this asks -- and intersecting with nothing is what the
 * element's own already-intersected rectangle wants.
 *
 * @param root - The root element, already arranged.
 * @param painter - The painter to draw through.
 */
export function paint(root: Element, painter: Painter): void {
  const walk = (element: Element): void => {
    const area = element.box;
    if (!area || element.style.display === 'none') {
      return;
    }

    // culled: nothing this subtree draws can reach a cell its clip allows, so
    // neither the drawing nor the walk is worth doing. No API and no new
    // concept -- it is the rectangle `arrange()` already wrote for the hit test,
    // asked one question earlier. `extent` is bounded at a clipping box, which
    // is what makes this sound where the element's own box would not be: a child
    // with `overflow: visible` is drawn outside its parent, and a parent that
    // missed the clip would otherwise take that child with it
    if (element.clip && element.extent && !overlaps(element.extent, element.clip)) {
      return;
    }

    const { style } = element;

    // `hidden` hides this element and not its subtree: `visibility` inherits,
    // so a descendant is hidden because it inherited the value rather than
    // because this one was, and a descendant that sets `visible` is drawn. That
    // is CSS, and it is the only reason this is a skip rather than a return
    if (style.visibility !== 'hidden') {
      const cell = cellStyle(style);
      const draw = (into: Painter): void => {
        // the one place a background is painted. A text's own is `DEFAULT_COLOR`
        // unless it set one, and `Painter.text()` reads that as "keep what is in
        // the cell" -- so this colour shows through every glyph drawn over it,
        // by this element's border and text, by its descendants, and by anything
        // painted on top later. Paint order, not inheritance
        if (style.backgroundColor !== DEFAULT_COLOR) {
          into.fill(area.x, area.y, area.width, area.height, cell);
        }

        paintBorder(into, area, style, cell);

        const inner = element.content ?? area;
        if (element.type === 'text') {
          // the link is the text's own and goes on its glyphs alone, which is
          // why it is added here rather than in `cellStyle()`: a background or a
          // border is the box's, and a fill under a linked word is not a link
          paintText(into, element, inner, element.href ? { ...cell, link: element.href } : cell);
        } else if (element.type === 'raw') {
          element.rawPaint?.(into, inner, element);
        }
      };

      if (element.clip) {
        painter.clip(element.clip, draw);
      } else {
        draw(painter);
      }
    }

    for (const child of paintOrder(element)) {
      walk(child);
    }
  };

  walk(root);
}

/**
 * Resolves a tree's styles and writes each one onto the element it belongs to.
 *
 * The wiring between the cascade and the tree, in one place, because it is the
 * same three lines everywhere and getting them wrong is invisible: the walk has
 * to be in document order, since a child's inherited values come from its
 * parent's *resolved* style.
 *
 * With no cascade handed in it builds one over no stylesheets, which is not a
 * second way of resolving a style but the degenerate case of the only one: props
 * and inheritance, with nothing matched. That is what a tree with no stylesheet
 * means, and it is why `box({ padding: '1' })` lays out padded without anybody
 * having written a sheet.
 *
 * @param root - The root element.
 * @param restyler - The restyler holding the sheets, if there are any.
 * @returns The restyler, so a caller can keep it for the next frame.
 */
export function resolveStyles(root: Element, restyler?: Restyler): Restyler {
  const it = restyler ?? new Restyler(new Cascade([]));
  settleStyles(root, it);
  return it;
}

/**
 * The same settle, handing back what the restyler worked out rather than the
 * restyler.
 *
 * `resolveStyles()` is the spelling for a caller that resolves and draws; a
 * frame loop needs the other half of the answer -- which elements moved and
 * which merely need repainting -- and recovering that by diffing styles it has
 * just been handed would be the restyler's job done twice, to a worse answer.
 * One settle, two callers, so the two can never come to disagree about the order
 * it happens in.
 *
 * It writes back only what the restyler says it re-resolved, so a frame with
 * nothing dirty touches no element at all (SIG-392).
 *
 * @param root - The root element.
 * @param restyler - The restyler holding the sheets.
 * @returns What needs laying out and what needs painting.
 */
export function settleStyles(root: Element, restyler: Restyler): Update {
  const update = restyler.update(root);

  // an incremental restyler writes back what it touched and nothing else. This
  // used to walk the tree and ask `styleOf()` and `levelOf()` of every element on
  // every frame, which is two map lookups per element for an answer that had not
  // moved -- a frame with nothing dirty cost O(tree), and a spinner in a large app
  // paid it thirty times a second. `settled` is the elements whose answer may
  // differ, so the rest already hold it: an element's `style` is written only here
  // and by the animator, and the frame loop puts the animator's answer back where
  // it moved (see `animate()` there)
  //
  // Any other restyler keeps the walk, because `settled` belongs to the `update()`
  // that produced it and a caller that updated and then settled would write back
  // nothing; and because it is how an element nobody reported still gets a style
  for (const target of restyler.incremental ? update.settled : everything(root)) {
    const element = target as Element;
    const style = restyler.styleOf(element);
    if (style) {
      element.style = style;
      // and the depth it was degraded to, for a `raw` that paints colours of its
      // own: the two are one answer, so they are written together
      element.colorLevel = restyler.levelOf(element) ?? element.colorLevel;
    }
  }

  return update;
}

/** Every element under `root`, itself included. */
function everything(root: Element): Element[] {
  const out: Element[] = [];
  const stack = [root];
  for (let element = stack.pop(); element !== undefined; element = stack.pop()) {
    out.push(element);
    for (const child of element.children) {
      stack.push(child);
    }
  }
  return out;
}
