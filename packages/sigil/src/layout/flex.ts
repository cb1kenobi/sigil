import type { Style } from '../style/index.js';
import { diagnostic } from '../util/diagnostic.js';
import { maxOf } from '../util/extent.js';
import type { LayoutState } from './incremental.js';
import {
  attachCount,
  type Box,
  borderCells,
  clampSize,
  distributeCells,
  type LayoutNode,
  type LayoutResult,
  type Measurement,
  resolveLength,
} from './node.js';

/**
 * A flexbox subset over whole cells.
 *
 * Ours rather than borrowed: ink uses Yoga, which is a native/WASM dependency,
 * and zero dependencies rules that out. That is the price of the constraint and
 * this file is most of it.
 *
 * The integer part is the hard part, not the easy part. Distributing seven
 * leftover columns across three children means somebody gets three and somebody
 * gets two, and the rule for who has to be stable -- a layout that reshuffles
 * its rounding between frames shimmers -- which is why every division goes
 * through `distributeCells()` rather than being rounded where it is written.
 */

/** Which way round the axes are for a given direction. */
interface Axis {
  /** Whether the main axis runs down the screen rather than across it. */
  column: boolean;
  /** Whether the cross axis runs backwards, which is what `wrap-reverse` means. */
  crossReverse: boolean;
  /** Whether items are placed from the far end back. */
  reverse: boolean;
}

function axisOf(style: Style): Axis {
  return {
    column: style.flexDirection === 'column' || style.flexDirection === 'column-reverse',
    crossReverse: style.flexWrap === 'wrap-reverse',
    reverse: style.flexDirection === 'row-reverse' || style.flexDirection === 'column-reverse',
  };
}

/** The space padding and border take on the main and cross axes. */
function insets(style: Style, axis: Axis) {
  const border = borderCells(style);
  const horizontal = style.paddingLeft + style.paddingRight + border * 2;
  const vertical = style.paddingTop + style.paddingBottom + border * 2;
  return {
    border,
    cross: axis.column ? horizontal : vertical,
    main: axis.column ? vertical : horizontal,
  };
}

/**
 * The border-box size a declared length asks for.
 *
 * `box-sizing: border-box` -- the default here, because in a terminal
 * `width: 20` meaning twenty columns on screen is what everybody means -- takes
 * the declaration as the outer size. `content-box`, which is CSS's default,
 * takes it as the space inside, so the padding and border are added on.
 *
 * @param style - The node's style.
 * @param declared - The resolved declaration, if there is one.
 * @param inset - The padding and border on that axis, both edges.
 * @returns The border-box size, or `undefined` when nothing was declared.
 */
function outerSize(style: Style, declared: number | undefined, inset: number): number | undefined {
  if (declared === undefined) {
    return undefined;
  }
  return style.boxSizing === 'content-box' ? declared + inset : declared;
}

/** A box's margins in cells, and which of them are `auto`. */
interface Margins {
  readonly auto: {
    readonly bottom: boolean;
    readonly left: boolean;
    readonly right: boolean;
    readonly top: boolean;
  };
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

/** Float slack for the sum of flex factors: `0.1 + 0.2 + 0.7` is not `1`. */
const FACTOR_EPSILON = 1e-9;

/**
 * The margins of a box that has none, which is nearly every box.
 *
 * Shared, because an item's margins are read and never written, and two objects
 * built per item per pass to say "nothing" were 4% of what a busy frame
 * allocated (SIG-381). Frozen, so that the day something does write one it
 * throws rather than moving every box.
 */
const NO_MARGINS: Margins = Object.freeze({
  auto: Object.freeze({ bottom: false, left: false, right: false, top: false }),
  bottom: 0,
  left: 0,
  right: 0,
  top: 0,
});

/** Whether a margin is a plain zero: `Object.is`, so that `-0` keeps its sign. */
const isZero = (length: Style['marginTop']): boolean =>
  length.type === 'cells' && Object.is(length.value, 0);

/**
 * The largest of one measure over some items, and zero for none: exactly
 * `maxOf(items.map(...), 0)` without the array, which was one per line per pass
 * (SIG-381).
 */
/**
 * The largest cross minimum on a line, where an item held at its own cross counts as that
 * (SIG-911, and every item but a percentage of one of several lines, SIG-944). A loop over the line and not a closure over `largest()`, which is one more
 * allocation per line per measure (SIG-921).
 */
function largestMinCross(
  items: readonly Item[],
  axis: Axis,
  containerAlign: Style['alignItems'],
  severalLines: boolean
): number {
  let max = 0;
  for (let at = 0; at < items.length; at++) {
    const item = items[at] as Item;
    max = Math.max(
      max,
      heldAtOwnCross(item, axis, containerAlign, severalLines)
        ? outerCross(item, axis)
        : outerMinCross(item, axis)
    );
  }
  return max;
}

function largest(items: readonly Item[], axis: Axis, size: (item: Item, axis: Axis) => number) {
  let max = 0;
  for (let at = 0; at < items.length; at++) {
    max = Math.max(max, size(items[at] as Item, axis));
  }
  return max;
}

/**
 * The items in the order they are placed in: by `order`, stably, so children that
 * share one keep the sequence they were written in.
 *
 * Handed back as they are when they are in that order already, which is every
 * container where nobody wrote an `order` -- a stable sort of a sequence already
 * in order is that sequence, and the copy and the sort's own scratch were paid
 * per container per pass for it (SIG-381). Nothing writes to the array either
 * way: the lines are built from it and flexing writes to the items.
 */
function placementOrder(items: Item[]): Item[] {
  const byOrder = (a: Item, b: Item): number => a.style.order - b.style.order;
  for (let at = 1; at < items.length; at++) {
    // asked with the comparator itself, so "in order" means what the sort means
    // by it whatever `order` holds
    if (byOrder(items[at - 1] as Item, items[at] as Item) > 0) {
      return [...items].sort(byOrder);
    }
  }
  return items;
}

/** A margin resolved to cells. `auto` is zero for sizing and absorbs space later. */
function margins(style: Style, available: number | undefined): Margins {
  const { marginBottom, marginLeft, marginRight, marginTop } = style;
  if (isZero(marginTop) && isZero(marginRight) && isZero(marginBottom) && isZero(marginLeft)) {
    return NO_MARGINS;
  }
  return {
    auto: {
      bottom: marginBottom.type === 'auto',
      left: marginLeft.type === 'auto',
      right: marginRight.type === 'auto',
      top: marginTop.type === 'auto',
    },
    bottom: resolveLength(marginBottom, available) ?? 0,
    left: resolveLength(marginLeft, available) ?? 0,
    right: resolveLength(marginRight, available) ?? 0,
    top: resolveLength(marginTop, available) ?? 0,
  };
}

/**
 * How far `position: relative` moves a box from where the flow put it.
 *
 * The offset is applied where the box is placed and nowhere else, which is what
 * CSS's relative positioning is: the space stays reserved at the un-offset
 * position, siblings are laid out as though nothing moved, and the box's own
 * children move with it because they are placed inside it. That is also why a
 * relative box may overlap a sibling or leave its parent's content box -- it is
 * the point of the property rather than a failure of the engine, which is why
 * `checkInvariants()` excuses it.
 *
 * `static` reads no inset at all. Over-constrained is resolved the way CSS
 * resolves it in a left-to-right, top-to-bottom flow: `top` beats `bottom` and
 * `left` beats `right`, rather than being averaged into a compromise neither
 * declaration asked for.
 *
 * Percentages resolve per axis -- `top` against the containing block's height --
 * which is CSS and is *not* what the margins do. Margins resolve against the
 * width on both axes there and here; that is CSS's own oddity and copying it
 * over to the insets would be inventing a second one.
 *
 * @param style - The node's style.
 * @param width - The containing block's content width.
 * @param height - The containing block's content height, if it has one.
 * @returns The cells to move by, positive being right and down.
 */
function relativeOffset(
  style: Style,
  width: number | undefined,
  height: number | undefined
): { x: number; y: number } {
  if (style.position !== 'relative') {
    return { x: 0, y: 0 };
  }

  const left = resolveLength(style.left, width);
  const right = resolveLength(style.right, width);
  const top = resolveLength(style.top, height);
  const bottom = resolveLength(style.bottom, height);

  return {
    x: left ?? (right === undefined ? 0 : -right),
    y: top ?? (bottom === undefined ? 0 : -bottom),
  };
}

/**
 * A measurement, and how far what is beneath it reaches past the width it reports
 * (SIG-946).
 *
 * A box that declares a width reports it whatever its content is, which is right for
 * the box and hides the content from anything that asks how wide a subtree gets: a
 * column of eight lines inside a `width: 4` is sixteen wide and the box says four.
 * `escape` is the difference, and is left out where there is none, which is nearly
 * everywhere -- a field every measurement carried is memory a frame (SIG-921). It
 * is an estimate and not a sum: a parent takes the largest of its children's, which
 * can be more than the content reaches, and it reads content as starting at the
 * start edge, so a box that aligns its content to the end can reach further than it
 * says.
 */
export interface Reached extends Measurement {
  escape?: number;
  /**
   * That an item of this box is a text wider than the least it can be given at the width it
   * measured at, and so is taller for being given less, or a box that says the same (SIG-986),
   * or that this box is a row that wraps into more than one line and breaks into more for being
   * given less (SIG-990). Set on a box's measurement and never on a text's, which says it by its
   * two widths (`isNarrower()`), and left out where false, for the reason `escape` is.
   */
  narrower?: true;
}

/** An item during layout: everything resolved, nothing placed yet. */
interface Item {
  basis: number;
  crossSize: number;
  frozen: boolean;
  /** Where this child sits in the tree, which is not where it is placed. */
  index: number;
  /**
   * The most width a row said this item may be placed at, where it said one (SIG-946,
   * and held to by what is inside it since SIG-969):
   * the placement hands it to the item so that what is inside it holds to the same limit
   * the measure did. Left out where there is none (SIG-921).
   */
  limit?: number;
  mainSize: number;
  margin: Margins;
  maxCross: number | undefined;
  maxMain: number | undefined;
  minCross: number | undefined;
  minMain: number | undefined;
  /**
   * What the child measured at the room it was given, before anything flexed.
   *
   * Kept on the item so that a parent sizing itself around these children can
   * read it rather than measuring each one again -- which is what
   * `measureUncached()` used to do, at a width that differed from this one by the
   * child's own margins. Stale after `remeasureLine()`, which is why nothing
   * reads it past the flex resolution.
   */
  measured: Reached;
  /**
   * The shortest this item can be on the cross axis at the width it will be placed
   * at, clamped to its own limits.
   *
   * `crossSize` and this are the same question asked twice -- how tall, and how
   * short -- so they are taken together and re-taken together. A parent sizing
   * itself needs the second as much as the first: it reports it as its own
   * `minHeight`, and a grandparent clamps its basis *up* to that, so a minimum
   * read at the pre-flex width squeezed a row below the height its own placement
   * produces.
   */
  minCrossSize: number;
  node: LayoutNode;
  style: Style;
}

/**
 * The containing block a child is sized against.
 *
 * Four numbers rather than a `Box`, because `makeItem()` is now reached from two
 * places that know different amounts about it. The placement knows all of it: the
 * content box is settled, so a percentage on a child resolves against it and the
 * width handed in is the width the child will be placed at. The measure knows
 * less -- it may be sizing a node whose own width is still a guess -- and a `Box`
 * cannot say so, because `height` there is a number and the measure has none.
 *
 * `width` and `containing` are the same number for the placement and part company
 * in the measure, for the reason `MeasureAt` already carries at length: the room
 * to lay content out in and the base a percentage is *of* are two questions.
 */
interface Block {
  /**
   * The height a child that wraps against one may wrap at: the content height
   * where this block's height is settled, or the room the block was offered where it
   * has none of its own (SIG-900), and `undefined` where neither is known.
   *
   * Not `height`, though they are the same number in a placement, because
   * `height` is also the base a percentage resolves against and the measure has
   * always left that `undefined` -- it is where the two part, which is a box being
   * measured: a definite room for a wrapping column inside it, and no change to what
   * a `50%` inside it means.
   */
  availableHeight: number | undefined;
  /**
   * What a percentage on the child resolves against, or `undefined` when the
   * containing block is not settled -- which makes every percentage on the child
   * `auto`, as in CSS.
   */
  containing: number | undefined;
  /** Whether `width` is the width this block will actually have. */
  definite: boolean;
  /** The content height, or `undefined` when there is not one yet. */
  height: number | undefined;
  /**
   * The most width this block's content can have where its parent knows it is less
   * than `width` (SIG-946), which is a row beside siblings that cannot give up
   * theirs. Left out where there is none.
   */
  limit?: number;
  /** The content width, which is the room a child has across. */
  width: number;
}

/** What `layoutTree()` takes: the width available, and the height where there is a limit. */
export interface LayoutOptions {
  /** The height available. `undefined` lets the tree be as tall as it needs. */
  height?: number;
  /** The width available. */
  width: number;
}

/**
 * Measurements already taken during one `layoutTree()` call.
 *
 * Without it a node's whole subtree is re-measured once per ancestor level:
 * `makeItem()` measures every child from scratch and `layoutChildren()` runs
 * once per container, so the work is the node count times the depth rather than
 * the node count. Measured at eight levels deep that was a 5.3x multiplier, and
 * measuring is the most expensive thing in the stack.
 *
 * Per call rather than persistent: a node's content can change between frames,
 * and a cache that outlives the pass needs invalidating, which is the renderer's
 * job and not this module's.
 *
 * Keyed by every field of `MeasureAt`, because every one of them changes what the
 * measure does. A node's entries are a list searched in order rather than a map
 * from a key string, because there are one to three of them on an ordinary
 * screen and building the string was the allocation, every lookup (SIG-381).
 */
export interface MeasureCache {
  /** What each node has been asked this pass, and what it answered. */
  measured: WeakMap<LayoutNode, Measured[]>;
  /** Whether each node's answer depends on the height it is asked in; see `readsHeight()`. */
  reads: WeakMap<LayoutNode, boolean>;
  /** The same for whether a wrapping column is beneath a node; see `holdsWrappingColumn()`. */
  holds: WeakMap<LayoutNode, boolean>;
  /** The same for a percentage height the room moves; see `readsPercentHeight()`. */
  percents: WeakMap<LayoutNode, boolean>;
  /**
   * Where each node was placed, kept for a later `relayoutTree()` (SIG-771). Absent for a layout
   * nothing will come back to, which is every one but a `LayoutState`'s and costs nothing there.
   */
  records?: Records;
  /** What a layout of part of the tree may take from the last one; see `Reuse`. */
  reuse?: Reuse;
}

/**
 * What a layout that is of a tree it has laid out before may keep of that (SIG-771).
 *
 * A node's placement is a function of its subtree and of the arguments its parent gave it, so a
 * node that nothing beneath it changed and that is asked for again **at the same box, the same
 * containing blocks and the same limit** is the answer it already gave -- the same objects,
 * which is also how the walk that writes a layout back finds a subtree it has nothing to do for.
 * `dirty` is every node a change can have reached, which is what is not asked about.
 */
export interface Reuse {
  dirty: ReadonlySet<LayoutNode>;
  /** The results handed back, as they were or moved by the scrolls above them (SIG-1352). */
  reused: WeakSet<LayoutResult>;
  /** The results something moved after they were placed, a scroll above them among it. */
  moved: WeakSet<LayoutResult>;
  /** How many were handed back, for a test to say a layout reached what it means to. */
  count: number;
  /**
   * How far the scrolls above the node being placed will move it once its parent has finished,
   * which is where a result that was handed back stands (SIG-1253). A result is placed at the
   * position it was **asked** for and is moved by every scroll above it afterwards, so one that
   * has been moved sits at its asked position plus this, and a result that sits anywhere else
   * is moved by the difference when it is handed back (SIG-1352). `0` where nothing above scrolls.
   */
  dx: number;
  dy: number;
}

export function newCache(records?: Records): MeasureCache {
  const cache: MeasureCache = {
    holds: new WeakMap(),
    measured: new WeakMap(),
    percents: new WeakMap(),
    reads: new WeakMap(),
  };
  if (records) {
    cache.records = records;
  }
  return cache;
}

/**
 * What `layoutNode()` was called with for a node, and what it came back with (SIG-771).
 *
 * The arguments are what a later layout of just this subtree needs to give the same answer a
 * layout of the whole tree would: a node's placement is a function of its subtree, the box its
 * parent gave it, the containing blocks an out-of-flow descendant is placed against, and the
 * width limit a row handed it -- and the parent's own placement is what those four come from.
 * `x` and `y` are the position the node was **asked** for, before any ancestor's scroll moved
 * it, which is why they are kept apart from `result.box`: the difference is the shift to put back.
 */
export interface NodeRecord {
  /** The node's attach count when it was placed, which a re-attach since then has moved. */
  attached: number | undefined;
  frames: Frames;
  height: number;
  /** Where this node's result sits in its parent's `children`, which is the matching index. */
  index: number;
  limit: number | undefined;
  /** The layout it was written in, which is how a node placed twice in one is found. */
  pass: number;
  /** The parent's record, which is how a change climbs; `undefined` for the root. */
  parent: NodeRecord | undefined;
  result: LayoutResult;
  width: number;
  x: number;
  y: number;
}

/** The records of one `LayoutState`, and what is known about whether they can be trusted. */
export interface Records {
  /**
   * Set when what was kept cannot be relied on for the next layout: one node was placed twice in
   * one, which a record per node cannot describe, or one was asked more questions than a layout
   * has any use for, which is a sign the answers are piling up.
   */
  ambiguous: boolean;
  /** Whether the layout running is one from nothing, which is what `most` is taken over. */
  cold: boolean;
  /** The most questions one node was asked in the last layout from nothing. */
  most: number;
  /**
   * How many nodes the last layout from nothing placed, which is the size of the tree a change
   * set is judged against (SIG-1253). Counted only by a layout from nothing, so it is what the
   * tree was when the records began and not a running figure.
   */
  nodes: number;
  pass: number;
  table: WeakMap<LayoutNode, NodeRecord>;
}

/**
 * Remembers where a node was placed, and tells its children whose they are.
 *
 * @param records - The state's records.
 * @param node - The node that was placed.
 * @param result - Where it ended up.
 * @param args - What `layoutNode()` was asked.
 */
function record(
  records: Records,
  node: LayoutNode,
  result: LayoutResult,
  width: number,
  height: number,
  x: number,
  y: number,
  frames: Frames,
  limit: number | undefined
): void {
  // written over the node's own record where it has one rather than made again: a layout of the
  // whole tree places every node, and a record per node per layout was most of what remembering
  // cost. The children's `parent` is this object, so it has to stay the one object
  let own = records.table.get(node);
  if (own) {
    if (own.pass === records.pass) {
      // one node in two places of one tree: its record could say only one of them, and a change
      // to it would be applied to whichever it said
      records.ambiguous = true;
    }
    own.attached = attachCount(node);
    own.frames = frames;
    own.height = height;
    own.index = 0;
    own.limit = limit;
    own.parent = undefined;
    own.pass = records.pass;
    own.result = result;
    own.width = width;
    own.x = x;
    own.y = y;
  } else {
    own = {
      attached: attachCount(node),
      frames,
      height,
      index: 0,
      limit,
      parent: undefined,
      pass: records.pass,
      result,
      width,
      x,
      y,
    };
    records.table.set(node, own);
    if (records.cold) {
      records.nodes++;
    }
  }

  const children = node.children;
  if (!children) {
    return;
  }
  for (let i = 0; i < result.children.length; i++) {
    const child = children[i];
    const at = child && records.table.get(child);
    // only one placed in this pass, by this result: a hidden child has no record of its own, and
    // one left from an earlier layout is not this node's to claim
    if (at && at.result === result.children[i]) {
      at.parent = own;
      at.index = i;
    }
  }
}

/**
 * The fewest different questions one node may have been asked before a persistent layout starts
 * again (SIG-771). The bound is twice what a layout from nothing asked of its busiest node, and
 * not less than this: a node asked one question for each level of row nesting above it needs a
 * dozen of them in a deep tree before anything has changed.
 */
const MOST_QUESTIONS = 12;

/** One measurement a node has had this pass, and what it was asked. */
export interface Measured {
  readonly at: MeasureAt;
  readonly result: Reached;
}

/**
 * Whether two widths are the same question: `===`, and `NaN` is `NaN`.
 *
 * Exactly the equality the key string this replaced had, since `String()` is
 * what put a width into it -- so `-0` and `0` are one width, as they were.
 */
const sameWidth = (a: number | undefined, b: number | undefined): boolean =>
  a === b || (a !== a && b !== b);

/**
 * Says so when a tree is nested deeper than the call stack can follow.
 *
 * Layout recurses once per level of nesting, so a tree about a thousand deep
 * (SIG-393) ran the stack out and surfaced as a bare `Maximum call stack size
 * exceeded` from somewhere inside the engine, with nothing to say whose tree it
 * was. A `RangeError` still, so a caller that catches one keeps catching it, with
 * the original as its `cause`. Anything else is the caller's own and goes through
 * as it was.
 *
 * @param error - What a layout threw.
 * @returns What to throw instead.
 */
export function deepTreeError(error: unknown): unknown {
  if (error instanceof RangeError && /call stack/i.test(error.message)) {
    return new RangeError(
      'The tree is nested too deeply to lay out: layout recurses once per level and ran out of ' +
        'stack. Real interfaces nest a few dozen levels; about a thousand is the limit. ' +
        'A measure callback that recurses without end ends here too.',
      { cause: error }
    );
  }
  return error;
}

/**
 * Refuses a size that is not a number of whole cells (SIG-981).
 *
 * A layout is in cells, so a size is a whole number of them, `0` or more -- a screen
 * that is no cells wide is a size, which `components/pane.ts` asks about, and what is
 * laid out in it is nothing. Everything else has no meaning in one: `-1` and `NaN` are
 * no room at all, `10.5` is half a cell that cannot be drawn, and `Infinity` is
 * `no limit`, which a missing height already says and a width says by being large. They
 * used to be accepted and the arithmetic answered, so a layout given `NaN` came back as
 * `NaN`s that nothing downstream could place, and one given a fraction was wrapped at a
 * width it did not have.
 *
 * Asked once, by each entry point, and never by the measure beneath it: those are the
 * numbers the engine makes itself, from whole ones. A caller that passes on a size it
 * measured rounds it first, since a `raw` element's `measure` is the app's own.
 *
 * @param entry - The function that was called, for the message.
 * @param name - The argument that was wrong, for the message.
 * @param size - The size.
 * @throws A coded `RangeError` naming the argument.
 */
function checkSize(entry: string, name: string, size: unknown): void {
  if (typeof size === 'number' && Number.isInteger(size) && size >= 0) {
    return;
  }
  // a value from plain JavaScript can be anything, so only a number is echoed
  const said = typeof size === 'number' ? String(size) : `type ${typeof size}`;
  throw diagnostic(
    RangeError,
    'SIGIL_LAYOUT_SIZE',
    `${entry} was given ${name} of ${said}: a size is a whole number of cells, 0 or more`
  );
}

/**
 * Lays out a tree.
 *
 * @param root - The node to lay out.
 * @param opts - The space available. `width` is a whole number of cells, `0` or more, and so is
 *   `height` where there is one (SIG-981); leave `height` out for none rather than passing
 *   `Infinity`.
 * @returns The laid-out tree.
 * @throws A `RangeError` coded `SIGIL_LAYOUT_SIZE` where `opts.width` or `opts.height` is not a whole
 *   number of cells, 0 or more, and one where the tree is nested too deeply for the call stack.
 */
export function layoutTree(root: LayoutNode, opts: LayoutOptions): LayoutResult {
  return layoutTreeInto(root, opts);
}

/**
 * `layoutTree()`, remembering where everything went in a `LayoutState` (SIG-771).
 *
 * Not exported from the package: a state is what `relayoutTree()` is handed a change against, and
 * both are the renderer's. Cold, which is to say it forgets whatever the state held, because a
 * caller asking for a whole layout is not telling it what changed.
 *
 * @param root - The node to lay out.
 * @param opts - The space available, as `layoutTree()` takes it.
 * @param state - Where to keep the measurements and the placements.
 * @returns The laid-out tree.
 */
export function layoutTreeInto(
  root: LayoutNode,
  opts: LayoutOptions,
  state?: LayoutState
): LayoutResult {
  checkSize('layoutTree()', 'opts.width', opts.width);
  if (opts.height !== undefined) {
    checkSize('layoutTree()', 'opts.height', opts.height);
  }
  try {
    state?.reset();
    if (state) {
      state.records.cold = true;
    }
    try {
      return placeTree(root, opts, state);
    } finally {
      if (state) {
        state.records.cold = false;
      }
    }
  } catch (error) {
    throw deepTreeError(error);
  }
}

export function placeTree(
  root: LayoutNode,
  opts: LayoutOptions,
  state?: LayoutState
): LayoutResult {
  const cache = state ? state.cache : newCache();
  if (state) {
    state.records.pass++;
  }
  const { style } = root;
  const axis = axisOf(style);
  const inset = insets(style, axis);
  const horizontal = axis.column ? inset.cross : inset.main;
  const vertical = axis.column ? inset.main : inset.cross;

  // the root's own declared size is honoured, the way every other node's is.
  // Nothing read it before, because a child's size is resolved by its parent
  // before `layoutNode()` is reached -- and the root has no parent to do that,
  // so `layoutTree(panel, { width: 80 })` gave the panel eighty columns however wide
  // it said it was
  const declaredWidth = outerSize(style, resolveLength(style.width, opts.width), horizontal);
  const declaredHeight = outerSize(style, resolveLength(style.height, opts.height), vertical);

  // and its limits for the same reason, and in the same place: sizing a node is
  // its parent's job and `layoutNode()` does none of it, so the root's limits are
  // applied here or nowhere. They resolve against `opts`, which is the root's
  // containing block -- what a percentage is *of* is never the size the node
  // ended up with
  const width = clampSize(
    declaredWidth ?? opts.width,
    outerSize(style, resolveLength(style.minWidth, opts.width), horizontal),
    outerSize(style, resolveLength(style.maxWidth, opts.width), horizontal)
  );
  // measured at the width the root actually has, against the containing block it
  // actually has. Those are the two arguments `measure()` now takes and they are
  // both needed here: a root `width: 50%` under a `max-width` of eight, in forty
  // columns, means half of forty asked for and eight received -- so the `50%`
  // resolves against forty while the text wraps at eight. One argument doing both
  // jobs could only be wrong about one of them, and every candidate for it was:
  // the clamped width wrapped the text at four, and the unclamped one wrapped it
  // at twenty and reported a height for a box eight columns wide
  const height = clampSize(
    declaredHeight ??
      opts.height ??
      measure(
        root,
        {
          available: width,
          containing: opts.width,
          crossWidth: false,
          definite: true,
          // this is only reached where `opts.height` is undefined, so there is no
          // height to say
          height: undefined,
        },
        cache
      ).height,
    outerSize(style, resolveLength(style.minHeight, opts.height), vertical),
    outerSize(style, resolveLength(style.maxHeight, opts.height), vertical)
  );

  // the root's own relative offset is applied here for the same reason its
  // declared size and its limits are: every other node's is applied by the
  // parent that places it, and the root has no parent. It resolves against
  // `opts` for the same reason those do -- the root's containing block is the
  // space it was handed, never the size it ended up at
  const offset = relativeOffset(style, opts.width, opts.height);

  // the root is the containing block for both until something positioned
  // intervenes: `fixed` means the canvas, and the canvas is what the root is
  const frame: Box = { height, width, x: offset.x, y: offset.y };
  const result = layoutNode(root, width, height, offset.x, offset.y, cache, {
    absolute: frame,
    fixed: frame,
  });
  if (state) {
    state.settle(root, opts, result);
  }
  return result;
}

/**
 * Measures a node's content without placing anything: what it would ask for if
 * it could have whatever it wanted.
 *
 * @param node - The node to measure.
 * @param availableWidth - The width to measure against, for wrapping: a whole number of cells,
 *   `0` or more (SIG-981). Pass a large one for `as wide as it likes`, and not `Infinity`.
 * @param availableHeight - The height of the room the node is offered, which a
 *   wrapping column wraps against, as it does when `layoutTree()` is given a
 *   `height`. It is the room and not a size the node is placed at: the height reported
 *   is still what the node asks for -- except where the node declares its `height` as a
 *   percentage, which is a share of this room, as it is of the `height` `layoutTree()` is
 *   given (SIG-980). Left out, there is none: the node is measured as it is when its
 *   parent has no height to say, which is how every call without it has always measured.
 *   Where given it is a whole number of cells, `0` or more, like the width (SIG-981).
 * @returns The intrinsic size.
 * @throws A `RangeError` coded `SIGIL_LAYOUT_SIZE`, naming the argument, where either size is not
 *   a whole number of cells, 0 or more; and one where the tree is nested too deeply for the
 *   call stack.
 */
export function measureSubtree(
  node: LayoutNode,
  availableWidth: number,
  availableHeight?: number
): Measurement {
  checkSize('measureSubtree()', 'availableWidth', availableWidth);
  if (availableHeight !== undefined) {
    checkSize('measureSubtree()', 'availableHeight', availableHeight);
  }
  try {
    const measured = measure(
      node,
      {
        available: availableWidth,
        containing: availableWidth,
        crossWidth: false,
        definite: true,
        height: availableHeight,
      },
      newCache()
    );
    return roomHeight(node, measured, availableHeight);
  } catch (error) {
    throw deepTreeError(error);
  }
}

/**
 * `measureSubtree()` against the measurements a persistent layout kept, with no height named
 * (SIG-1344).
 *
 * Not exported from the package, and not `measureSubtree()` with a fourth argument, for the
 * reason `layoutTreeInto()` is not `layoutTree()` with one: a cache is what the renderer's
 * layout state is and a caller of the public entry has none. What it answers is what a measure
 * from nothing would, provided every node a change reached has forgotten what it measured --
 * which is what a `relayoutTree()` that has just run leaves true of the cache it was given.
 *
 * @param node - The node to measure.
 * @param availableWidth - The width to measure against, as `measureSubtree()` takes it.
 * @param cache - The measurements a layout state kept, which this adds the answer to.
 * @returns The intrinsic size.
 */
export function measureSubtreeIn(
  node: LayoutNode,
  availableWidth: number,
  cache: MeasureCache
): Measurement {
  checkSize('measureSubtree()', 'availableWidth', availableWidth);
  try {
    return measure(
      node,
      {
        available: availableWidth,
        containing: availableWidth,
        crossWidth: false,
        definite: true,
        height: undefined,
      },
      cache
    );
  } catch (error) {
    throw deepTreeError(error);
  }
}

/**
 * The height of the measured node itself where it declares one as a share of the room
 * (SIG-980).
 *
 * `layoutTree()` resolves the root's percentage `height` against the height it is given,
 * and `measure()` reads it as `auto`: a node's own percentage is its parent's to resolve,
 * and a child's measure reports what its content asks for while the parent's `makeItem()`
 * reads the declaration. The root of `measureSubtree()` has no parent, and the height it
 * was given **is** the block its percentage is of, so it is resolved here, where that is
 * known -- every node beneath it is measured as it always was. The content has already
 * wrapped against the share, since `measureUncached()` reads it for that (SIG-895); what
 * was missing is the number reported beside it.
 *
 * The declaration and nothing more, as a height in cells is reported: the limits are the
 * parent's to apply, so a `max-height` does not clamp it here either.
 *
 * @param node - The node that was measured.
 * @param measured - What `measure()` reported for it.
 * @param room - The height `measureSubtree()` was given.
 * @returns The measurement, with the share where there is one.
 */
function roomHeight(node: LayoutNode, measured: Reached, room: number | undefined): Reached {
  const { style } = node;
  if (room === undefined || style.height.type !== 'percent' || style.display === 'none') {
    return measured;
  }
  const axis = axisOf(style);
  const inset = insets(style, axis);
  const declared = outerSize(
    style,
    resolveLength(style.height, room),
    axis.column ? inset.main : inset.cross
  );
  if (declared === undefined) {
    return measured;
  }
  // the minimum is `min(content-based, specified)`, as every other branch writes it
  return {
    ...measured,
    height: declared,
    minHeight: Math.min(measured.minHeight ?? measured.height, declared),
  };
}

/**
 * What a measure is being asked for: a width to lay content out in, a block to
 * resolve percentages against, and whether either of those is settled.
 *
 * One argument used to do the first two jobs, which is the defect this type
 * exists to close. They are the same number for an ordinary child and they part
 * the moment a limit binds: a node whose `max-width` narrowed it wraps at the
 * narrowed width, while its `width: 50%` still means half of the block that
 * contains it. The root is where it showed -- `width: 50%` under a `max-width`
 * of eight, in forty columns, resolved the `50%` against the eight and wrapped
 * its text at four.
 */
interface MeasureAt {
  /**
   * The room to lay the content out in, before this node's own declaration and
   * limits narrow it. Those are applied inside, because that is where they are
   * resolved -- clamping at the call site as well resolves a percentage limit
   * against the width that limit has already produced.
   */
  available: number;
  /**
   * The containing block's width, which every percentage on this node resolves
   * against, or `undefined` when the containing block is not settled yet.
   *
   * `undefined` is not a missing number, it is the answer: a percentage of an
   * indefinite size is `auto`, which is CSS and is what keeps one node from
   * being measured twice to two different answers. An ancestor that is still
   * sizing itself measures its subtree at a width it may not keep -- so a
   * `max-width: 50%` honoured against that width wrapped a text at ten for the
   * ancestor's measure and at five for its placement, and the ancestor was
   * drawn three rows around a child six rows tall. The old spelling of this
   * rule was "only a limit in cells is honoured while measuring", which is the
   * same answer reached by noticing that a cell limit is the one that cannot
   * move.
   */
  containing: number | undefined;
  /** Whether the width is the container's cross axis, which does not flex. */
  crossWidth: boolean;
  /**
   * The containing block's content height where it is settled -- from an
   * out-of-flow box, its positioned ancestor's padding box, or the height `top`
   * and `bottom` stretch it to -- or `undefined`
   * where it is not -- the height a wrapping column with none of its own wraps
   * against (SIG-895). The twin of `containing`, and the same kind of answer:
   * `undefined` is "not known yet", which is overflow rather than a guess.
   *
   * Only a node that reads it is asked with it. `measure()` drops it for every
   * other, so a node whose answer does not depend on a height is not measured
   * once per height its ancestors tried.
   */
  height: number | undefined;
  /**
   * Whether `available` is the width this node will actually be placed at.
   *
   * True from `layoutTree()`, from `makeItem()` for a column's child, and from the
   * re-measure a row takes once flexing has settled its items. False while an
   * ancestor is sizing itself, and false for a row's child, whose main size is
   * not known until `resolveFlexible()` has run. It is what decides whether this
   * node's content box is a definite containing block for its own children.
   */
  definite: boolean;
  /**
   * Whether `height` is this node's own border-box height, as it is placed, rather
   * than the containing block's (SIG-900).
   *
   * What a column asks about an item once flexing has settled its main size: the item
   * is placed at that height whatever it declared, so a wrapping column in it wraps
   * against that and not against a `height: 3` it was then grown past, and its width
   * is the lines it makes there. Absent where it is false, which is nearly everywhere,
   * and `height` is then the room the node's parent offers. Left out of the object
   * rather than written `false`: the measure makes one of these for most nodes, and
   * a field each of them carried was part of 0.8 MB a frame (SIG-921).
   */
  placed?: boolean;
  /**
   * The room this node wraps against where it is not `height`: an out-of-flow box
   * whose insets take part of its containing block (SIG-900), or a child of a column
   * whose siblings take part of the container's height (SIG-914).
   *
   * `height` is the containing block's, and is what a percentage resolves against;
   * the room is what is left of it once `top`, `bottom` and the margins on that axis have been taken off (SIG-912). They
   * are the same number for every other node, and two numbers here so that a
   * percentage `min-height` means the same measured as it does placed.
   */
  room?: number;
  /**
   * The most width this node can be placed at, where its parent knows that is less
   * than `available` (SIG-946): a row hands it to an item that holds a wrapping column
   * and would push a sibling that cannot give up room past the row's edge. It is what
   * a column's second measure is held to, beside the container's own width, so the
   * column cannot be wider than the row has room for. Left out where there is none.
   *
   * A box with one child hands it on (SIG-965), and a box with several does not.
   */
  limit?: number;
}

/**
 * The cached measure.
 *
 * @param node - The node to measure.
 * @param at - The widths to measure against, and what is settled about them.
 * @param cache - What this pass has measured already.
 * @returns The intrinsic size.
 */
export function measure(node: LayoutNode, asked: MeasureAt, cache: MeasureCache): Reached {
  // a height is part of the question only for a node that reads one, and handing
  // every node the height its ancestors happened to be in would key each of them
  // by it: the cache that keeps this from being the node count times the depth
  // would be a list per height instead
  const at =
    asked.height === undefined ||
    readsHeight(node, cache) ||
    (asked.placed && holdsWrappingColumn(node, cache))
      ? asked
      : // the two fields are written only where there is one to clear: a spread that
        // adds both to every object cost 0.15 MB a frame on the stress screen (SIG-921)
        asked.placed || asked.room !== undefined
        ? { ...asked, height: undefined, placed: false, room: undefined }
        : { ...asked, height: undefined };
  let taken = cache.measured.get(node);
  if (!taken) {
    taken = [];
    cache.measured.set(node, taken);
  }

  // every input is compared, because every one of them changes the answer.
  // Keying on the available width alone handed a node measured against one
  // containing block the answer it gave for another
  for (let i = 0; i < taken.length; i++) {
    const entry = taken[i] as Measured;
    const earlier = entry.at;
    if (
      earlier.crossWidth === at.crossWidth &&
      earlier.definite === at.definite &&
      !earlier.placed === !at.placed &&
      sameWidth(earlier.room, at.room) &&
      sameWidth(earlier.limit, at.limit) &&
      sameWidth(earlier.available, at.available) &&
      sameWidth(earlier.containing, at.containing) &&
      sameWidth(earlier.height, at.height)
    ) {
      return entry.result;
    }
  }

  const result = measureUncached(node, at, cache);
  taken.push({ at, result });
  const records = cache.records;
  if (records?.cold) {
    records.most = Math.max(records.most, taken.length);
  } else if (records && taken.length > Math.max(MOST_QUESTIONS, 2 * records.most)) {
    // a measure that outlives its layout is asked a new question every time a sibling's size
    // moves, and a node nothing dropped keeps every answer it ever gave. Pruning the old ones
    // is not sound -- an ancestor's answer that was derived from one stays, and `tellsTheSame()`
    // would no longer check it -- so what is done is to stop trusting all of it: the next layout
    // is a whole one, from nothing, which is what a layout without a state always was
    records.ambiguous = true;
  }
  return result;
}

/**
 * Whether a node's measure depends on the height of the block it sits in.
 *
 * A wrapping column does, because it wraps against it (SIG-895), and so does
 * anything that declares a height, or a limit on one, as a percentage. So does a box
 * with no height of its own that holds either, because the room it was offered is
 * what its column wraps against (SIG-900): a box sized around its content has no
 * height to hand down, and a box that hands nothing down measured its column as one
 * line and was then wider than that in its own placement. A box that declares a
 * height in cells answers the same whatever its ancestors were in, and so does one
 * with nothing beneath it that reads, and both say so by not being asked.
 *
 * @param node - The node.
 * @param cache - What this pass has settled, so the walk below is taken once per node.
 * @returns Whether the height is part of the question.
 */
export function readsHeight(node: LayoutNode, cache: MeasureCache): boolean {
  const { style } = node;
  const own =
    (style.flexWrap !== 'nowrap' &&
      (style.flexDirection === 'column' || style.flexDirection === 'column-reverse')) ||
    style.height.type === 'percent' ||
    style.minHeight.type === 'percent' ||
    style.maxHeight.type === 'percent';
  const children = node.children;
  // nothing beneath it to ask, so there is nothing to remember: most nodes are text and
  // boxes around nothing, and a table entry for each was most of what this cost
  if (own || style.height.type === 'cells' || node.measure || !children || children.length === 0) {
    return own;
  }

  const known = cache.reads.get(node);
  if (known !== undefined) {
    return known;
  }

  let reads = false;
  for (let i = 0; i < children.length && !reads; i++) {
    const child = children[i] as LayoutNode;
    reads =
      child.style.display !== 'none' &&
      !isOutOfFlow(child.style) &&
      (readsHeight(child, cache) || holdsWrappingColumn(child, cache));
  }

  cache.reads.set(node, reads);
  return reads;
}

/**
 * Whether a node is a wrapping column or has one beneath it, through boxes in flow.
 *
 * The height a node is *placed* at only changes what a wrapping column makes of its
 * lines, so an item that is asked again at it (SIG-900) has to hold one to be worth
 * asking. A percentage height does not: it is read against the containing block, and
 * the width of what holds it does not depend on it.
 *
 * @param node - The node.
 * @param cache - What this pass has settled.
 * @returns Whether a column that wraps is in the subtree.
 */
export function holdsWrappingColumn(node: LayoutNode, cache: MeasureCache): boolean {
  if (node.measure) {
    return false;
  }

  const { style } = node;
  if (
    style.flexWrap !== 'nowrap' &&
    (style.flexDirection === 'column' || style.flexDirection === 'column-reverse')
  ) {
    return true;
  }
  const children = node.children;
  if (!children || children.length === 0) {
    return false;
  }

  const known = cache.holds.get(node);
  if (known !== undefined) {
    return known;
  }

  let holds = false;
  for (let i = 0; i < children.length && !holds; i++) {
    const child = children[i] as LayoutNode;
    holds =
      child.style.display !== 'none' &&
      !isOutOfFlow(child.style) &&
      holdsWrappingColumn(child, cache);
  }

  cache.holds.set(node, holds);
  return holds;
}

/**
 * Whether a percentage height beneath a node is a share of the room it was offered
 * (SIG-947).
 *
 * A box with no height of its own hands what it was offered down as the base its
 * children's percentages resolve against, so `50%` beneath it is half of one room in
 * one measure and half of another in the next, and a column that fits the room it was
 * measured in can break differently in a smaller one. That is what `makeItems()` skips
 * a column it does not need to ask again for, and the skip is not exact here. The walk
 * stops at a height in cells, which is a base that does not move with the room.
 *
 * @param node - The node.
 * @param cache - What this pass has settled, so the walk below is taken once per node.
 * @returns Whether a percentage height beneath the node, or on it, moves with the room.
 */
export function readsPercentHeight(node: LayoutNode, cache: MeasureCache): boolean {
  const { style } = node;
  const own =
    style.height.type === 'percent' ||
    style.minHeight.type === 'percent' ||
    style.maxHeight.type === 'percent';
  const children = node.children;
  if (own || style.height.type === 'cells' || node.measure || !children || children.length === 0) {
    return own;
  }

  const known = cache.percents.get(node);
  if (known !== undefined) {
    return known;
  }

  let reads = false;
  for (let i = 0; i < children.length && !reads; i++) {
    const child = children[i] as LayoutNode;
    reads =
      child.style.display !== 'none' &&
      !isOutOfFlow(child.style) &&
      readsPercentHeight(child, cache);
  }

  cache.percents.set(node, reads);
  return reads;
}

/** Whether any of a container's items is, or holds, a column that wraps. */
function anyHoldsWrappingColumn(items: readonly Item[], cache: MeasureCache): boolean {
  for (const item of items) {
    if (holdsWrappingColumn(item.node, cache)) {
      return true;
    }
  }
  return false;
}

function measureUncached(node: LayoutNode, at: MeasureAt, cache: MeasureCache): Reached {
  const { available, containing, crossWidth, definite } = at;
  const { style } = node;

  if (style.display === 'none') {
    return { height: 0, minHeight: 0, minWidth: 0, width: 0 };
  }

  const axis = axisOf(style);
  const inset = insets(style, axis);
  const horizontal = axis.column ? inset.cross : inset.main;
  const vertical = axis.column ? inset.main : inset.cross;

  // every percentage on this node resolves against the containing block, and
  // the width the content is then laid out at is that declaration, else the
  // room, with this node's own limits over either. Two numbers rather than one,
  // which is the whole of this function's signature change: the base a
  // percentage is *of* and the width the box ends up with are different
  // questions, and a node whose limit binds is the node where answering them
  // with one number has to be wrong about one of them.
  //
  // The limits are resolved and applied here rather than by a caller, because
  // this is where the base they resolve against is: clamping at the call site as
  // well resolved a `max-width: 50%` against the width it had just produced, so
  // the text wrapped at five and was placed at ten.
  //
  // What is clamped is the width the content is laid out at, and never the
  // width this reports as its basis. Those are also two questions: on the main
  // axis the basis has to stay the content's own size, or the flex algorithm is
  // handed a number already raised to the item's minimum and pays for it twice
  // -- two `flex: 1` columns whose content minimums differ then come out
  // unequal. Laying the content out at a width the node will not have is the
  // thing this ticket exists to stop; reporting a basis it will not flex from
  // is a different mistake, and the fix for one must not be the other
  const declaredWidth = outerSize(style, resolveLength(style.width, containing), horizontal);
  const widthMin = outerSize(style, resolveLength(style.minWidth, containing), horizontal);
  const widthMax = outerSize(style, resolveLength(style.maxWidth, containing), horizontal);
  const used = clampSize(declaredWidth ?? available, widthMin, widthMax);
  const inner = Math.max(0, used - horizontal);

  // whether this node's content box is a definite containing block for its own
  // children: it is if the width handed in is the one it will be placed at, and
  // it is if the node declared a width of its own, since a declaration does not
  // depend on what the caller was still guessing at
  const settled = definite || declaredWidth !== undefined;
  const childContaining = settled ? inner : undefined;

  if (node.measure) {
    // laid out at the width it will have, and asked separately what it would
    // ask for at the room it was offered. The height belongs to the first and
    // the basis to the second: a `max-width: 6` text in a wide row is six wide
    // and wraps at six, and reporting the five its content happens to wrap to
    // hands the flex algorithm a basis nobody declared. On the cross axis there
    // is no second question, because that axis does not flex and the width is
    // already settled
    const offered = Math.max(0, available - horizontal);
    const placed = node.measure(inner);
    const measured = crossWidth || offered === inner ? placed : node.measure(offered);
    // a declaration is reported the way the branches below report it, rather
    // than the content's own size: what an ancestor sizing itself around this
    // node needs to know is the width and height it will be *placed* at, and
    // `makeItem()` places it at its declaration. A `width: 10` text whose
    // content wraps to five reported five, so an auto-width column measured
    // itself five wide and drew the child outside it
    const declaredHeight = outerSize(style, resolveLength(style.height, undefined), vertical);
    const contentHeight = placed.height + vertical;
    const contentMinHeight = (placed.minHeight ?? placed.height) + vertical;
    const contentMinWidth = (measured.minWidth ?? measured.width) + horizontal;
    return {
      height: declaredHeight ?? contentHeight,
      minHeight:
        declaredHeight === undefined
          ? contentMinHeight
          : Math.min(contentMinHeight, declaredHeight),
      minWidth:
        declaredWidth === undefined ? contentMinWidth : Math.min(contentMinWidth, declaredWidth),
      width: declaredWidth ?? measured.width + horizontal,
    };
  }

  // an out-of-flow child is not measured into its parent: it is placed against a
  // containing block rather than among these, so what it would take here is a
  // number about a layout that never happens. CSS says the same, and a dropdown
  // that made its panel wider would be a dropdown nobody could position
  const children = (node.children ?? []).filter(
    (c) => c.style.display !== 'none' && !isOutOfFlow(c.style)
  );
  if (children.length === 0) {
    // `declaredWidth` is already the border box, so adding the insets again
    // counted them twice -- a bordered `width: 17` measured nineteen wide and
    // escaped a seventeen-column parent. The height goes through `outerSize()`
    // for the same reason rather than being read raw
    const declaredHeight = outerSize(style, resolveLength(style.height, undefined), vertical);
    // the automatic minimum is content-based, and a box with no children has no
    // content -- so it is the insets and nothing more
    return {
      height: declaredHeight ?? vertical,
      minHeight: vertical,
      minWidth: horizontal,
      width: declaredWidth ?? horizontal,
    };
  }

  const gapMain = axis.column ? style.rowGap : style.columnGap;
  const crossGap = axis.column ? style.columnGap : style.rowGap;
  let mainTotal = 0;
  let crossMax = 0;
  let minMainTotal = 0;
  let minCrossMax = 0;
  /**
   * Whether this container's children break into more than one line, by a row's
   * rule: a row wraps against the width it was handed, which is always known here.
   *
   * A column's main axis is its height, which is only sometimes known, so it is
   * `wrapsColumn` below and takes its own branch.
   */
  const wrapping = style.flexWrap !== 'nowrap' && !axis.column && children.length > 1;
  const wrapsColumn = style.flexWrap !== 'nowrap' && axis.column && children.length > 1;

  // the height this node has where one is settled, for what it asks a child to wrap
  // against and for what it wraps against itself (SIG-895). A declaration is
  // settled -- `height: 10` is ten whatever the parent says, and a percentage is
  // a share of a containing block that is settled or is `auto` -- and so is the
  // room it is offered when it declares none, which is the parent's, less its own
  // margins (SIG-900: for a box around a wrapping column as much as for the column,
  // since a box that sizes itself around its content has no height of its own and
  // the room is the only one there is). Where there is none at all the column is one
  // line, which is the overflow CSS gives and the one this does
  let wrapHeight: number | undefined;
  const declaredOuterHeight = outerSize(style, resolveLength(style.height, at.height), vertical);
  if (at.placed && at.height !== undefined) {
    // this node's own height, as flexing settled it: a declaration it was then grown
    // or shrunk past is not what its content wraps against
    wrapHeight = at.height;
  } else if (declaredOuterHeight !== undefined || at.height !== undefined) {
    const heightMin = outerSize(style, resolveLength(style.minHeight, at.height), vertical);
    const heightMax = outerSize(style, resolveLength(style.maxHeight, at.height), vertical);
    if (declaredOuterHeight !== undefined) {
      wrapHeight = clampSize(declaredOuterHeight, heightMin, heightMax);
    } else if (at.height !== undefined) {
      // the room is the containing block's, less this node's own margins, which
      // are what `makeItem()` takes off the width for the same reason. An out-of-flow
      // box has none to take off here: `layoutOutOfFlow()` took them off the room it
      // passes, and taking them off twice would wrap against too little
      const margin = isOutOfFlow(style) ? undefined : margins(style, containing);
      wrapHeight = clampSize(
        (at.room ?? at.height) - (margin ? margin.top + margin.bottom : 0),
        heightMin,
        heightMax
      );
    }
  }

  // this node's content box, with what is settled about it said out loud: it is the
  // room every child has and, when this node's own width is settled, the base their
  // percentages resolve against
  const block: Block = {
    availableHeight: wrapHeight === undefined ? undefined : Math.max(0, wrapHeight - vertical),
    containing: childContaining,
    definite: settled,
    height: undefined,
    width: inner,
  };
  // only an item of a row that has no width of its own is handed one, so there is no
  // declaration for it to disagree with
  if (at.limit !== undefined) {
    block.limit = Math.max(0, at.limit - horizontal);
  }

  // one `makeItem()` per child, and one measure with it. This loop used to take a
  // measure of its own at `inner` while `makeItem()` takes one at `inner - margins`,
  // which is the room the child actually has -- so a margined child was measured
  // twice, to two answers, and the parent sized itself by the one the placement never
  // asks for. Neither is the *placed* width of a row's child, which nothing knows
  // until `resolveFlexible()` has run; what matters is that the measure and the
  // placement now ask the same question, and the cross pass below is where the placed
  // width gets asked
  const items = makeItems(
    children,
    axis,
    style.alignItems,
    block,
    gapMain,
    wrapping || wrapsColumn,
    cache
  );

  // what the loop below found for each item across, kept so that an item that is not
  // asked again after flexing (SIG-900) is still counted the way it always was. Only
  // where that count is taken, which is a column with a height and a wrapping column
  // beneath it: every other node would build two lists to throw them away
  const recount = axis.column && wrapHeight !== undefined && anyHoldsWrappingColumn(items, cache);
  const loopCross: number[] | undefined = recount ? [] : undefined;
  const loopMinCross: number[] | undefined = recount ? [] : undefined;
  for (const item of items) {
    const child = item.node;
    const childMargin = item.margin;
    const extraH = childMargin.left + childMargin.right;
    const extraV = childMargin.top + childMargin.bottom;

    // a child's *declared* minimum counts towards what its parent needs, not
    // only its content's. Without this a container with no declared size
    // computed itself smaller than its own child's `min-width` would force at
    // placement time, and the child ended up outside its parent's box
    const childInset = insets(child.style, axis);
    const widthInset = axis.column ? childInset.cross : childInset.main;
    const declaredMinW =
      outerSize(child.style, resolveLength(child.style.minWidth, childContaining), widthInset) ?? 0;
    const declaredMinH =
      outerSize(
        child.style,
        resolveLength(child.style.minHeight, undefined),
        axis.column ? childInset.main : childInset.cross
      ) ?? 0;

    // taken at the room the child has, and told whether the width is this
    // container's cross axis so that a child's own `max-width` decides what its
    // content wraps at. Measured at the container's width regardless, the
    // intrinsic height was the height of a wrap that never happens, and a column
    // sized from it came out shorter than the child it was measuring
    const { measured } = item;

    const mainSize = axis.column ? measured.height + extraV : measured.width + extraH;
    const minMain = axis.column
      ? Math.max(measured.minHeight ?? measured.height, declaredMinH) + extraV
      : Math.max(measured.minWidth ?? 0, declaredMinW) + extraH;
    const crossSize = axis.column ? measured.width + extraH : measured.height + extraV;
    const minCross = axis.column
      ? Math.max(measured.minWidth ?? 0, declaredMinW) + extraH
      : Math.max(measured.minHeight ?? measured.height, declaredMinH) + extraV;

    // the main pair is read here for both axes. A row replaces both below, and a column
    // replaces both as well (SIG-891), out of the same items the placement will
    // flex, for the reason the cross pair is replaced:
    // this reads each child at the room it was *offered* rather than at what it
    // asked for, and on the main axis that misses a `flex-basis` entirely. They
    // are still computed here because one loop for both axes is cheaper than a
    // branch inside it
    mainTotal += Math.max(mainSize, minMain);
    minMainTotal += minMain;
    crossMax = Math.max(crossMax, crossSize, minCross);
    minCrossMax = Math.max(minCrossMax, minCross);
    loopCross?.push(Math.max(crossSize, minCross));
    loopMinCross?.push(minCross);
  }

  const gaps = gapMain * Math.max(0, children.length - 1);
  mainTotal += gaps;
  minMainTotal += gaps;

  // a row's height is a question about the widths its children end up with, and
  // flexing is what decides those -- so this runs the placement's own three
  // functions rather than guessing at their answer. `wrapIntoLines()` breaks the
  // items into the lines the placement will break them into, `resolveFlexible()`
  // hands out the room, and `remeasureLine()` asks each item how tall it is at
  // the width it was given.
  //
  // Before this the cross size was the height each child reported at the *whole*
  // content box, which is a width only one child can have: a description beside a
  // label measured two lines in the room it was offered, was placed in the column
  // flexing gave it where it needs three, and the block after the row was drawn
  // over the third. The placement was never wrong -- `remeasureLine()` has always
  // settled each item at its used width -- so what was lost was the row a
  // neighbour was promised, and the three consumers that knew about it paid for it
  // by declaring the column's width by hand. What the fix buys is that nobody has to:
  // an ordinary row lays out correctly now. All three of those declarations were then
  // examined and all three stay, each for a reason that turned out to have nothing to
  // do with this defect and each written down where it is.
  //
  // One round, not a fixed point. The items are flexed against `inner`, which is
  // this measure's own width, so the answer is exact wherever `inner` is settled
  // -- which is every row that is a child of a column, since a column's cross axis
  // does not flex. Where it is not, flexing a guess produces a height for a width
  // this node may not get, which is the overflow `MeasureAt.containing` already
  // documents as the better of the two answers available and the one CSS gives.
  // Iterating would not close that: the width does not converge, it is simply not
  // known yet.
  //
  // A row only: a column's main axis is its height, which is only sometimes known,
  // so a column wraps in its own branch below, and flexes where it has a height to
  // flex against (SIG-900), after those.
  if (!axis.column) {
    // sorted stably, so children that share an `order` keep the sequence they
    // were written in -- which is what the placement walk does, and `order` is
    // what decides who shares a line
    const ordered = placementOrder(items);
    const lines = wrapping ? wrapIntoLines(ordered, inner, gapMain, axis) : [ordered];

    /** What one line asks for along the main axis, gaps included. */
    const lineTotal = (line: Item[], size: (item: Item, axis: Axis) => number): number =>
      line.reduce((sum, item) => sum + size(item, axis), 0) +
      gapMain * Math.max(0, line.length - 1);

    // both of these are read before anything flexes, because `resolveFlexible()` is
    // about to hand out room these items have not been given: what is wanted here
    // is what they *ask* for.
    mainTotal = wrapping
      ? // the longest line, taken from the same `hypotheticalMain()` that decided
        // which line each item landed on -- so the box cannot be measured for a
        // packing it was not packed by
        maxOf(
          lines.map((line) => lineTotal(line, hypotheticalMain)),
          0
        )
      : // and a nowrap row is one line, so what it asks for is that line's total,
        // which is SIG-126. It used to keep the loop's own sum instead, each
        // child's measured *content* width, and a `flex-basis` is exactly what
        // that misses, since `measureUncached()` already reports a declared
        // `width`. So a `flex-basis: 40` box measured zero and was then shrunk to
        // the zero its row had been given, which is content simply not on screen;
        // with `flex-shrink: 0` it could give nothing up and was drawn forty
        // columns outside a parent zero wide.
        //
        // Through `maxContentMain()` and deliberately not `hypotheticalMain()`,
        // which is the distinction this took a round to see: the hypothetical size
        // is the basis flexing starts *from*, which is right for deciding who
        // shares a line and wrong for how wide a row wants to be. A
        // `flex-basis: 0; flex-grow: 1` description has a hypothetical size of
        // zero, so summing these reported a row's own min-content width -- a
        // label-and-description row came out eleven columns instead of
        // twenty-two, and the description was then placed in five and wrapped to
        // seven rows inside a box drawn for three
        lineTotal(ordered, maxContentMain);
    minMainTotal = wrapping
      ? // the smallest a wrapping container can be on its main axis is its widest
        // single item rather than the sum of them, because everything else can be
        // pushed onto a line of its own
        largest(items, axis, minimumMain)
      : // and a nowrap row's is the sum of how short each item can be made, because
        // they all stay on the one line. Through `minimumMain()` rather than the
        // loop's `Math.max(automatic, declared)`, which is the second half of
        // SIG-126 and the same rule the line above already keeps: the minimum is
        // the placement's `declared ?? automatic`, so a `min-width: 0` on a long
        // word is a declaration the automatic minimum does not get a say in. It
        // reported the word's own width, and a parent narrower than that placed
        // the row at the width its child had said it need not keep. The line's
        // own sum rather than a per-item one where the factors are fractions,
        // for the reason `minimumTotal()` gives
        minimumTotal(ordered, gapMain, axis);

    let cross = crossGap * Math.max(0, lines.length - 1);
    let crossMin = crossGap * Math.max(0, lines.length - 1);
    for (const line of lines) {
      resolveFlexible(line, inner, gapMain, axis);
      remeasureLine(
        line,
        axis,
        inner,
        childContaining,
        block.availableHeight,
        settled,
        cache,
        style.alignItems
      );
      // exactly what `layoutChildren()` puts in `lineCrossSizes`, which is what
      // the next line starts after
      const lineCross = largest(line, axis, outerCross);
      cross += lineCross;
      // and the same sum over how short each line can be made, which is this
      // container's own minimum. Per line rather than over every item, because a
      // line cannot be shorter than its own shortest-possible tallest item and the
      // lines stack: three one-row items on three lines cannot be one row. An item
      // the line does not stretch is as short as it is placed, which is the size its
      // content gave it and not how short it could be made (SIG-911)
      //
      // Where there are several lines, a line is as tall as it is and no shorter
      // (SIG-944): the placement hands a single line the whole cross space, which is
      // what squeezes its items, and hands several only what is left over after
      // each took its own height -- so what a line's items could be squeezed to is
      // never asked of them, and a minimum read from it promised a row a squeeze the
      // placement then did not carry out, drawing the lines out of the row. Every item
      // is held at its own cross there, but a percentage, which follows the row down
      // as it does on one line (`heldAtOwnCross()`)
      crossMin += largestMinCross(line, axis, style.alignItems, lines.length > 1);
    }

    // replaced rather than taken as a floor, which is the whole of the fix: the loop
    // above answered a different question -- every child at the room it was offered,
    // before anything flexed -- and a `Math.max` of the two keeps whichever is
    // larger, so a `max-height` that the placement honours would go on being
    // measured around as though it did not. What the loop found for a row is
    // therefore discarded; it is still computed because the loop is a column's as
    // well, and one loop for both axes is cheaper than a branch inside it.
    crossMax = cross;

    // and the minimum is replaced from the same pass, for the same reason the size
    // is: the loop's is a per-*child* maximum read at the pre-flex width, and both
    // halves of that are wrong. Read at the pre-flex width it can come out
    // *smaller* than the height beside it -- two nineteen-column texts in twenty
    // columns are one line each before flexing and two rows each after, so the row
    // reported `height: 2` and `minHeight: 1`, and a column parent clamps a child's
    // basis *up* to that minimum and squeezed the row to one row around two rows of
    // text. And read as a per-child maximum it is too small for a container whose
    // lines stack. Asking each item how short it can be *at the width it was
    // given*, and summing that per line, answers both at once (for a row of one line,
    // and a row of several is held at its lines, SIG-944): it is `crossSize`'s
    // own question with `minHeight` in place of `height`.
    //
    // Two narrower spellings were tried and each was wrong in one direction. A
    // `Math.max` of this and the loop's kept a `max-height: 1` over a six-row text
    // reporting `minHeight: 6` beside `height: 1`, so a column placed it six rows
    // tall by the very number this pass had just corrected. A `Math.min` of them
    // kept the nineteen-column case above. The special case they were reached
    // through -- clamp on one line, replace on several -- is gone with them.
    minCrossMax = crossMin;
  }

  // and a column asks for the same thing along its own main axis, which is its
  // height. The loop above sums each child's measured *content* height, and a
  // `flex-basis` is what that misses -- `measureUncached()` reports a declared
  // `height` and never a basis, so a `flex-basis: 3` child holding one row measured
  // one and the column around it was drawn a row short of the three its child was
  // then placed at. SIG-126 closed this for a nowrap row; a column is the same
  // sentence with the other axis, through the same two functions, because the
  // placement's `resolveFlexible()` is the same function for both. Here only the two
  // sums are taken, because the height to flex against is only sometimes there. A
  // column's cross size is its width, and how its main axis flexes decides it only for
  // an item that wraps, which is counted again after the branch below (SIG-900).
  if (axis.column) {
    mainTotal =
      items.reduce((sum, item) => sum + maxContentMain(item, axis), 0) +
      gapMain * Math.max(0, items.length - 1);
    // and its minimum is the placement's, through the function a nowrap row's is: the
    // loop's `max(automatic, declared)` reads a child's declared `min-height: 0` as no
    // say at all, so a scroll box under a `max-height` reported the whole of its
    // content and the column around it ran off the screen, and it reads a
    // `flex-shrink: 0` box with nothing in it as zero rows where the placement
    // keeps it at its size (SIG-891)
    minMainTotal = minimumTotal(items, gapMain, axis);
  }

  // a wrapping column asks for the lines it wraps into, against the height it has
  // (SIG-895): what the sums above answer is a column that never wraps, which is
  // right while there is no height to wrap against and wrong for the placement's
  // own wrap once there is -- it reported a width of one line and a minimum of the
  // whole sum, and was then placed at a squeezed height in lines it never asked
  // for. The row's measure does the same thing against its width, with the same
  // function the placement breaks lines with, so the box cannot be measured for a
  // packing it was not packed by. One line is what the sums above already are, and
  // it is left alone: this is a column that does not fit
  let wrapped = false;
  if (wrapsColumn && wrapHeight !== undefined) {
    const ordered = placementOrder(items);
    const room = Math.max(0, wrapHeight - vertical);
    const lines = wrapIntoLines(ordered, room, gapMain, axis);
    if (lines.length > 1) {
      wrapped = true;
      // what each line asks for, taken from the number that packed it; it is held to the
      // room below, once the rows its texts gain at their share are added (SIG-975)
      const asked: number[] = [];
      for (const line of lines) {
        asked.push(
          line.reduce((sum, item) => sum + hypotheticalMain(item, axis), 0) +
            gapMain * (line.length - 1)
        );
      }

      // and the smallest it can be is its least squeezable item, because every
      // other can be pushed onto a line of its own and a line of one is as short as
      // that item goes. Not the item's hypothetical size, which is what a row's
      // widest item is read at: that is the size it asks for and not the size it
      // can be squeezed to, and a column that held an item at the size it wanted
      // would take back from SIG-891 what it gave. A column that fits keeps the sum
      // unless its basis is its content, below
      //
      // and it is asked before anything below flexes these items, which it would leave narrowed.
      // Held to the height of the column's one line, which `mainTotal` still is here: that is
      // as tall as it is wherever nothing squeezes it, and a minimum above it is a height a
      // parent that cannot shrink the column places it at over content that needs less (SIG-985).
      // Only under a column parent (`crossWidth`): a row's child is measured
      // at a width flexing has not settled, and a text that fits one line there can need two at
      // the width it is given, so the sum is short of the real one line and capping at it placed
      // the column shorter than its content
      const grown = squeezedMinimum(
        ordered,
        axis,
        gapMain,
        crossGap,
        style.alignItems,
        inner,
        childContaining,
        settled,
        cache
      );
      minMainTotal = Math.max(
        largest(items, axis, minimumMain),
        crossWidth ? Math.min(mainTotal, grown) : grown
      );

      // each line is as wide as its widest item, and the lines sit side by side
      crossMax = crossGap * (lines.length - 1);
      minCrossMax = crossMax;
      const sizes: number[] = [];
      const flexed: number[] = [];
      for (const line of lines) {
        // each line is a flex of its own, as it is in the placement, and what an item
        // on it is as wide as depends on the height that gave it
        resolveFlexible(line, room, gapMain, axis);
        remeasureLine(
          line,
          axis,
          inner,
          childContaining,
          block.availableHeight,
          settled,
          cache,
          style.alignItems
        );
        const widest = largest(line, axis, outerCross);
        crossMax += widest;
        sizes.push(widest);
        flexed.push(line.reduce((sum, item) => sum + item.mainSize, 0));
        // held at the width it takes where it is squeezed as far as it goes, which is
        // how a wrapping row's several lines are held at their heights (SIG-959)
        minCrossMax += narrowestLine(
          line,
          axis,
          style.alignItems,
          childContaining,
          block.availableHeight,
          settled,
          cache
        );
      }

      // lines that do not fit the width are each given a share of it in the placement, so
      // a text on one wraps narrower there and needs the rows it gains: the column is as
      // tall as the lines it will draw, where it was as tall as the lines at the room it
      // was offered (SIG-975). What it reports as a width is the room it asked for and
      // stays, as the lines' own minimum is counted at their narrowest above
      shareCross(
        lines,
        sizes,
        crossGap * (lines.length - 1),
        axis,
        style.alignItems,
        { height: room, width: inner, x: 0, y: 0 },
        cache
      );
      // the longest line. A line that is one item taller than the room is not that tall once
      // placed, because flexing takes it back to the room as far as it can give -- so a line
      // is what it asks for, held to the room, and no lower than its own floor
      mainTotal = 0;
      for (const [index, line] of lines.entries()) {
        const grown =
          line.reduce((sum, item) => sum + item.mainSize, 0) - (flexed[index] as number);
        mainTotal = Math.max(
          mainTotal,
          Math.max(
            minimumTotal(line, gapMain, axis),
            Math.min((asked[index] as number) + grown, room)
          )
        );
      }
    } else if (style.flexBasis.type === 'auto' || style.flexBasis.type === 'none') {
      // a column that fits keeps the sum where it is held open on purpose, which is a
      // basis it declared below its content, and is squeezable where its basis is its
      // content (SIG-900): flexing only takes room back from it when there is none to
      // spare, which is a sibling that needs its own. Its width is counted again below
      // at the height it ends up at, so the lines it wraps into are measured
      minMainTotal = largest(items, axis, minimumMain);
      // and a parent can squeeze it below the room it was measured at, where it breaks into
      // the lines the minimum above leaves out (SIG-983). Asked only where an item of its own
      // could be narrower (a text, or a row that wraps), which is the item that gains rows: asking every column that fits
      // one line cost the system monitor 0.5 MB a frame, for cores that are boxes (SIG-921).
      // Held to the height of its one line: that is as tall as it is wherever nothing squeezes
      // it, and a minimum above it drew a blank row under a column that needed none.
      // A text in a box is asked too, off a flag the box's measurement carries (SIG-986), and
      // not of a column in a column that declares its own `min-height` in cells: that is what a
      // column parent reads as its floor, whatever this reports, which is how the monitor's cores
      // opt in to giving their lines up, and asking it was +564 KB a frame for them. A row parent
      // reads the reported height as well as the declared one, so it is asked there
      if (!(crossWidth && style.minHeight.type === 'cells') && hasNarrowerText(items, axis)) {
        minMainTotal = Math.max(
          minMainTotal,
          Math.min(
            mainTotal,
            squeezedMinimum(
              ordered,
              axis,
              gapMain,
              crossGap,
              style.alignItems,
              inner,
              childContaining,
              settled,
              cache
            )
          )
        );
      }
    }
  }

  // what a column is as wide as can depend on how tall flexing makes its items
  // (SIG-900), which is a question about a height this node only sometimes has. Where
  // it has one, and the items sit on one line, the placement's own functions answer
  // it -- as a row's do for its heights, and with the same caveat: the height is the
  // room this node was offered, which is the one it is placed at where it is stretched
  // or declares one, and is otherwise the overflow there is no height to avoid
  if (recount && !wrapped && wrapHeight !== undefined && loopCross && loopMinCross) {
    const ordered = placementOrder(items);
    resolveFlexible(ordered, Math.max(0, wrapHeight - vertical), gapMain, axis);
    remeasureLine(
      ordered,
      axis,
      inner,
      childContaining,
      block.availableHeight,
      settled,
      cache,
      style.alignItems
    );
    // an item that was asked again is as wide as it answered, clamped to its limits as
    // the placement clamps it; every other is as wide as the loop found it, which counts
    // what a box's content overflows it by and the clamp does not
    crossMax = 0;
    minCrossMax = 0;
    for (const [index, item] of items.entries()) {
      const asked = holdsWrappingColumn(item.node, cache) && !crossIsDeclared(item, axis);
      crossMax = Math.max(crossMax, asked ? outerCross(item, axis) : (loopCross[index] as number));
      minCrossMax = Math.max(
        minCrossMax,
        asked ? outerMinCross(item, axis) : (loopMinCross[index] as number)
      );
    }
  }

  const width = axis.column ? crossMax + inset.cross : mainTotal + inset.main;
  const height = axis.column ? mainTotal + inset.main : crossMax + inset.cross;
  const minWidth = axis.column ? minCrossMax + inset.cross : minMainTotal + inset.main;
  const minHeight = axis.column ? minMainTotal + inset.main : minCrossMax + inset.cross;

  const declaredHeight = outerSize(style, resolveLength(style.height, undefined), vertical);

  // CSS's automatic minimum is `min(content-based, specified)`. Reporting the
  // declared size flat meant a box with any children could not shrink at all --
  // two `width: 8` panels in ten columns stayed eight wide and the second one
  // left the container. The empty case was fixed last time; this is the same bug
  // in the branch that has children, which is every real panel
  const result: Reached = {
    height: declaredHeight ?? height,
    minHeight: declaredHeight === undefined ? minHeight : Math.min(minHeight, declaredHeight),
    minWidth: declaredWidth === undefined ? minWidth : Math.min(minWidth, declaredWidth),
    width: declaredWidth ?? width,
  };

  // how far the content reaches past what this reports (SIG-946): what the width it
  // declared hides, and whatever a child's own declaration hid from it. The largest
  // of the children's is added to the width they made, which is where the furthest
  // of them can be where they start at the start edge
  let reach = 0;
  let narrower = false;
  for (const item of items) {
    reach = Math.max(reach, item.measured.escape ?? 0);
    narrower ||= isNarrower(item, axis);
  }
  const escape = width + reach - result.width;
  if (escape > 0) {
    result.escape = escape;
  }
  // and a row that wraps is taller for being given less width wherever it holds more than its
  // widest item, which is the lines it breaks into, whatever is in it (SIG-990): the longest of
  // its lines is what it asks for and the widest item is the least it can be. Said by the two
  // numbers it is about to report, so it costs nothing, and a box that holds one carries it up
  if (narrower || (wrapping && result.width > (result.minWidth ?? result.width))) {
    result.narrower = true;
  }
  return result;
}

/**
 * The two boxes an out-of-flow child can be placed against.
 *
 * `absolute` is the padding box of the nearest positioned ancestor, which is
 * CSS's containing-block rule and worth keeping because everybody already knows
 * it -- a dropdown anchors to the panel it was written inside rather than to
 * whatever happened to be laying it out. `fixed` is the root's box, which here
 * is the canvas: a status line pinned to the bottom of a full-screen app is what
 * it is for, and a canvas is the only thing a terminal app has that answers to
 * "the screen".
 */
interface Frames {
  absolute: Box;
  fixed: Box;
}

/** Whether a node is taken out of its parent's flow. */
function isOutOfFlow(style: Style): boolean {
  return style.position === 'absolute' || style.position === 'fixed';
}

/** Whether a node is a containing block for an `absolute` descendant. */
function isPositioned(style: Style): boolean {
  return style.position !== 'static';
}

/** Whether a node clips what its children draw, and so may be scrolled. */
export function clips(style: Style): boolean {
  return style.overflow !== 'visible';
}

/**
 * The two margins of one axis of an out-of-flow box, once the box is sized.
 *
 * A margin that is not `auto` is what it resolved to. The `auto` ones share `free`,
 * the room between the two insets that the box and its other margin leave, and
 * take none of it when there is none: a negative `free` is a box too big for its
 * block, which `auto` does not make room for. Two share it through
 * `distributeCells()`, as the flow's do, so the odd cell is the trailing one's.
 *
 * @param free - The room left, or zero where the axis has fewer than two insets.
 * @param start - The leading margin, with `auto` as zero.
 * @param end - The trailing margin, with `auto` as zero.
 * @param autoStart - Whether the leading margin is `auto`.
 * @param autoEnd - Whether the trailing margin is `auto`.
 * @returns The leading and trailing margins.
 */
function autoShare(
  free: number,
  start: number,
  end: number,
  autoStart: boolean,
  autoEnd: boolean
): [number, number] {
  const room = Math.max(0, free);
  if (autoStart && autoEnd) {
    const [before = 0, after = 0] = distributeCells(room, [1, 1]);
    return [before, after];
  }
  return [autoStart ? room : start, autoEnd ? room : end];
}

/**
 * Where an out-of-flow box starts inside its parent's content box, were it the
 * parent's only item (SIG-920).
 *
 * That is CSS's static position for the child of a flex container: the box is
 * placed as though it were the sole flex item, so `justify-content` decides the
 * main axis, `align-self` (else the container's `align-items`) the cross axis, and
 * the reversed directions swap the ends as `placeLine()` does for an item in
 * flow. The main axis is that function's own `mainGaps()` and `flipJustify()`, so
 * the two cannot come to disagree about what `flex-end` in a `row-reverse` means;
 * the cross axis is the same three lines written again, because `placeLine()`
 * has them inline. `stretch` is the start, which is where `placeLine()` leaves a
 * box whose cross size is declared, and `wrap-reverse` does not swap it there
 * either. A box bigger than the room starts at the start on the main axis and
 * overflows on the cross axis, each as an item in flow does.
 *
 * @param parent - The parent's style.
 * @param style - The out-of-flow box's own style.
 * @param origin - The parent's content box.
 * @param outerWidth - The box's width with its horizontal margins.
 * @param outerHeight - The box's height with its vertical margins.
 * @returns How far from the content box's origin the box's margin box starts.
 */
function staticOffset(
  parent: Style,
  style: Style,
  origin: Box,
  outerWidth: number,
  outerHeight: number
): { x: number; y: number } {
  const axis = axisOf(parent);
  const freeX = origin.width - outerWidth;
  const freeY = origin.height - outerHeight;

  // the main axis has no negative free space, as in `placeLine()`; the cross axis does,
  // and a box too big for it is centered or end-aligned out of the parent as an item in
  // flow is
  const justify = axis.reverse ? flipJustify(parent.justifyContent) : parent.justifyContent;
  const main = mainGaps(1, Math.max(0, axis.column ? freeY : freeX), 0, justify)[0];

  const align = style.alignSelf === 'auto' ? parent.alignItems : style.alignSelf;
  const free = axis.column ? freeX : freeY;
  const atEnd = axis.crossReverse ? align === 'flex-start' : align === 'flex-end';
  const cross = atEnd ? free : align === 'center' ? Math.floor(free / 2) : 0;

  return axis.column ? { x: cross, y: main } : { x: main, y: cross };
}

/**
 * Places one out-of-flow child against its containing block.
 *
 * The size comes from the declaration, else from both insets -- `left` and
 * `right` together say how wide the box is, which is the idiom `inset-0` is for
 * -- else from what it measures, which is CSS's shrink-to-fit. Its margins offset
 * it from the insets and come off what it measures against (SIG-912). Where neither
 * inset is given on an axis the box is at its static position there, which for a
 * flex container is where the box would sit as the only item in it (SIG-920):
 * `justify-content` along the main axis and `align-self` or the container's
 * `align-items` across it, against the parent's content box -- not after its
 * siblings, which CSS's flexbox does not do either.
 *
 * @param node - The out-of-flow child.
 * @param frames - The boxes it may be placed against.
 * @param origin - The parent's content box, which its static position is in.
 * @param parent - The parent's style, which says where the box would be as its only item.
 * @param cache - Measurements taken so far this pass.
 * @returns The laid-out subtree.
 */
function layoutOutOfFlow(
  node: LayoutNode,
  frames: Frames,
  origin: Box,
  parent: Style,
  cache: MeasureCache
): LayoutResult {
  const { style } = node;
  const block = style.position === 'fixed' ? frames.fixed : frames.absolute;
  const axis = axisOf(style);
  const inset = insets(style, axis);
  const horizontal = axis.column ? inset.cross : inset.main;
  const vertical = axis.column ? inset.main : inset.cross;

  const left = resolveLength(style.left, block.width);
  const right = resolveLength(style.right, block.width);
  const top = resolveLength(style.top, block.height);
  const bottom = resolveLength(style.bottom, block.height);

  // its margins are offsets from the insets (SIG-912), which is CSS's rule for an
  // absolutely positioned box: the box is placed that far inside what `left` and
  // `top` say, and a stretch between two insets is that much shorter. A percentage
  // resolves against the containing block's width on both axes, as it does for a
  // box in flow. An `auto` margin is nothing until the box is placed, where it
  // takes the room between two insets that the box leaves
  const margin = margins(style, block.width);
  const marginX = margin.left + margin.right;
  const marginY = margin.top + margin.bottom;

  const declaredWidth = outerSize(style, resolveLength(style.width, block.width), horizontal);
  const declaredHeight = outerSize(style, resolveLength(style.height, block.height), vertical);

  const stretchedHeight =
    top !== undefined && bottom !== undefined ? block.height - top - bottom - marginY : undefined;

  // the height it is placed at, where nothing about its content decides it: a
  // declaration, or what `top` and `bottom` stretch it to, with its limits over either.
  // Said before the measure so that the measure is told the number the placement uses
  const settledHeight = declaredHeight ?? stretchedHeight;
  const limitedHeight =
    settledHeight === undefined
      ? undefined
      : clampSize(
          settledHeight,
          outerSize(style, resolveLength(style.minHeight, block.height), vertical),
          outerSize(style, resolveLength(style.maxHeight, block.height), vertical)
        );

  const stretchedWidth =
    left !== undefined && right !== undefined ? block.width - left - right - marginX : undefined;

  const asked: MeasureAt = {
    available: Math.max(0, block.width - (left ?? 0) - (right ?? 0) - marginX),
    containing: block.width,
    crossWidth: true,
    definite: true,
    // what a wrapping column wraps against (SIG-895, SIG-900). Where the height is
    // settled it is that height, exactly, and a percentage limit is not read again
    // against it; where it is not, it is the block less what `top` and `bottom`
    // take off, while a percentage still resolves against the block, which is what
    // the placement below resolves it against
    height: limitedHeight ?? block.height,
    placed: limitedHeight !== undefined,
    room:
      limitedHeight === undefined
        ? Math.max(0, block.height - (top ?? 0) - (bottom ?? 0) - marginY)
        : undefined,
  };
  let measured = measure(node, asked, cache);
  // a box that sizes itself to its content is placed at the width it reported, which is
  // wider than the room where one thing in it is, so it is laid out at that width and
  // not the room it was measured at (SIG-970). A declaration or two insets settle the
  // width, and the measure has already used it
  if (
    declaredWidth === undefined &&
    stretchedWidth === undefined &&
    measured.width > asked.available
  ) {
    measured = widerLayout(node, asked, measured, cache);
  }

  const width = clampSize(
    declaredWidth ?? stretchedWidth ?? measured.width,
    outerSize(style, resolveLength(style.minWidth, block.width), horizontal),
    outerSize(style, resolveLength(style.maxWidth, block.width), horizontal)
  );
  const height =
    limitedHeight ??
    clampSize(
      measured.height,
      outerSize(style, resolveLength(style.minHeight, block.height), vertical),
      outerSize(style, resolveLength(style.maxHeight, block.height), vertical)
    );

  // between two insets, whatever the box leaves of the room is shared by its `auto`
  // margins, which is how `left: 0; right: 0; margin: auto` centers a box. A box that
  // fills the room leaves none, so an `auto` margin is then zero, as in CSS
  const [marginLeft, marginRight] = autoShare(
    left !== undefined && right !== undefined ? block.width - left - right - marginX - width : 0,
    margin.left,
    margin.right,
    margin.auto.left,
    margin.auto.right
  );
  const [marginTop, marginBottom] = autoShare(
    top !== undefined && bottom !== undefined ? block.height - top - bottom - marginY - height : 0,
    margin.top,
    margin.bottom,
    margin.auto.top,
    margin.auto.bottom
  );

  // an axis with neither inset is placed where it would be as the only item in its
  // parent (SIG-920), which is read only for such an axis
  const stationary =
    (left === undefined && right === undefined) || (top === undefined && bottom === undefined)
      ? staticOffset(
          parent,
          style,
          origin,
          width + marginLeft + marginRight,
          height + marginTop + marginBottom
        )
      : { x: 0, y: 0 };

  // `left` wins over `right` where both are given and a width was declared too,
  // which is the over-constrained rule the relative offsets already follow
  const x =
    left === undefined
      ? right === undefined
        ? origin.x + stationary.x + marginLeft
        : block.x + block.width - right - marginRight - width
      : block.x + left + marginLeft;
  const y =
    top === undefined
      ? bottom === undefined
        ? origin.y + stationary.y + marginTop
        : block.y + block.height - bottom - marginBottom - height
      : block.y + top + marginTop;

  return layoutNode(node, width, height, x, y, cache, {
    absolute: isPositioned(style) ? block : frames.absolute,
    fixed: frames.fixed,
  });
}

/**
 * Lays a node out at the position and size its parent decided.
 *
 * It decides neither. A node's size is settled by whoever placed it -- by
 * `makeItem()` and `resolveFlexible()` for a child, by `layoutTree()` for the root --
 * and clamping it again here read the same declarations a second time with less
 * to go on: a percentage resolved against the size just handed out rather than
 * against the containing block, so `max-width: 50%` on a growing item in a
 * ten-wide row clamped it to five and then read the five as the base and clamped
 * it to three; and an `auto` minimum resolved to nothing at all, because the
 * content-based minimum lives in the measurement that only `makeItem()` has. Both
 * ways the box came back smaller than the hole its siblings' positions had
 * already reserved for it.
 *
 * @param node - The node.
 * @param width - The border-box width its parent gave it.
 * @param height - The border-box height its parent gave it.
 * @param x - Where the border box starts.
 * @param y - Where the border box starts.
 * @param cache - Measurements taken so far this pass.
 * @param frames - What an out-of-flow descendant is placed against.
 * @returns The laid-out subtree.
 */
export function layoutNode(
  node: LayoutNode,
  width: number,
  height: number,
  x: number,
  y: number,
  cache: MeasureCache,
  frames: Frames,
  limit?: number
): LayoutResult {
  const { records, reuse } = cache;
  if (reuse && records && !reuse.dirty.has(node)) {
    const before = records.table.get(node);
    if (
      before &&
      before.pass !== records.pass &&
      before.width === width &&
      before.height === height &&
      before.x === x &&
      before.y === y &&
      before.limit === limit &&
      sameFrames(before.frames, frames)
    ) {
      // a result stands at the position it was asked for plus every scroll above it, and the
      // scrolls above it now are `reuse.dx` and `dy`. Where they are not the ones it was
      // moved by, it is the same result moved on by the difference (SIG-1352): everything in
      // it was placed against the same box, so it is every box in it that moves, by the one
      // amount, and it is handed back where the scrolls leave it, which is what the scroll
      // loop in `placeNode()` needs of a result it does not move itself
      const { result } = before;
      const moveX = x + reuse.dx - result.box.x;
      const moveY = y + reuse.dy - result.box.y;
      if (moveX !== 0 || moveY !== 0) {
        shift(result, moveX, moveY, true);
        reuse.moved.add(result);
      }
      before.pass = records.pass;
      reuse.reused.add(result);
      reuse.count++;
      return result;
    }
  }
  const result = placeNode(node, width, height, x, y, cache, frames, limit);
  if (records) {
    record(records, node, result, width, height, x, y, frames, limit);
  }
  return result;
}

/** Whether two sets of containing blocks are the same rectangles. */
function sameFrames(a: Frames, b: Frames): boolean {
  return a === b || (sameBox(a.absolute, b.absolute) && sameBox(a.fixed, b.fixed));
}

/** Whether two boxes are the same rectangle. */
function sameBox(a: Box, b: Box): boolean {
  return a === b || (a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
}

/** What `layoutNode()` does, apart from remembering that it did (SIG-771). */
function placeNode(
  node: LayoutNode,
  width: number,
  height: number,
  x: number,
  y: number,
  cache: MeasureCache,
  frames: Frames,
  limit?: number
): LayoutResult {
  const { style } = node;

  if (style.display === 'none') {
    const empty: Box = { height: 0, width: 0, x, y };
    return { box: empty, children: [], content: { ...empty }, node };
  }

  const axis = axisOf(style);
  const inset = insets(style, axis);
  const horizontal = axis.column ? inset.cross : inset.main;
  const vertical = axis.column ? inset.main : inset.cross;

  const innerWidth = Math.max(0, width - horizontal);
  const innerHeight = Math.max(0, height - vertical);

  const box: Box = { height, width, x, y };
  const content: Box = {
    height: innerHeight,
    width: innerWidth,
    x: x + inset.border + style.paddingLeft,
    y: y + inset.border + style.paddingTop,
  };

  const all = node.children ?? [];
  if (all.length === 0) {
    return { box, children: [], content, node };
  }

  // what this box scrolls by, which moves every result placed beneath it after it is placed. A
  // result that an earlier layout placed and then moved is already where this will put it, and
  // `reuse` is told how far that is for as long as the children are being placed (SIG-1253)
  const scroll = clips(style) ? node.scroll : undefined;
  const scrolled = scroll !== undefined && (scroll.x !== 0 || scroll.y !== 0);
  const { reuse } = cache;
  if (scrolled && reuse) {
    reuse.dx -= scroll.x;
    reuse.dy -= scroll.y;
  }

  // an out-of-flow child is placed against a containing block rather than among
  // its siblings, so the flow never sees it: it takes no space, it moves nothing,
  // and the line it would have been on is the line it would have been on without
  // it. That is CSS, and it is the useful answer -- an overlay that reflowed the
  // panel underneath it would be an overlay nobody could use
  const inFlow = all.filter((child) => child.style.display !== 'none' && !isOutOfFlow(child.style));

  // this node's padding box is what its own positioned descendants resolve
  // against, and only if it is positioned itself. Settled before the children
  // are laid out rather than after, because laying them out is what reaches
  // their own positioned descendants
  const inner: Frames = {
    absolute: isPositioned(style)
      ? {
          height: Math.max(0, height - inset.border * 2),
          width: Math.max(0, width - inset.border * 2),
          x: x + inset.border,
          y: y + inset.border,
        }
      : frames.absolute,
    fixed: frames.fixed,
  };

  const placed =
    inFlow.length > 0
      ? layoutChildren(
          node,
          inFlow,
          content,
          axis,
          cache,
          inner,
          limit === undefined ? undefined : Math.max(0, limit - horizontal)
        )
      : [];

  // a hidden child still gets a result, so `result.children[i]` answers for
  // `node.children[i]` without a caveat -- which is what everything above this
  // needs to match a box back to its element, and what AGENTS.md promises.
  // Walked in step rather than keyed by node: the same node can appear twice in
  // one `children` list, and identity collapses the two
  let taken = 0;
  const children = all.map((child) => {
    if (child.style.display === 'none') {
      const nothing: Box = { height: 0, width: 0, x: content.x, y: content.y };
      return { box: nothing, children: [], content: { ...nothing }, node: child };
    }
    if (isOutOfFlow(child.style)) {
      return layoutOutOfFlow(child, inner, content, style, cache);
    }
    return placed[taken++];
  });

  // scrolling moves what this box contains, which is every descendant of it and
  // nothing else -- the box itself stays where its own parent put it. Applied
  // after placement rather than by shifting the content box before it, because
  // the content box is what a percentage resolves against and what the flow
  // divides: scrolling must move the result, not the arithmetic
  if (scrolled && reuse) {
    reuse.dx += scroll.x;
    reuse.dy += scroll.y;
  }
  if (scrolled) {
    for (const child of children) {
      // one that was handed back stands where the scroll puts it already, which is what
      // handing it back required (SIG-1253), and so does everything inside it
      if (reuse?.reused.has(child)) {
        continue;
      }
      shift(child, -scroll.x, -scroll.y, reuse !== undefined, reuse?.reused);
      reuse?.moved.add(child);
    }
  }

  return { box, children, content, node };
}

/**
 * Moves a laid-out subtree, which is what scrolling one is.
 *
 * @param result - The subtree.
 * @param dx - Cells to move right.
 * @param dy - Cells to move down.
 * @param copy - Whether to give each result new boxes rather than move the ones it has.
 * @param kept - Results that are where they should be already, which are left alone and so is
 *   everything inside them (SIG-1253).
 */
export function shift(
  result: LayoutResult,
  dx: number,
  dy: number,
  copy = false,
  kept?: WeakSet<LayoutResult>
): void {
  if (kept?.has(result)) {
    return;
  }
  if (copy) {
    // new boxes rather than the same ones moved: a layout that keeps results from the last one
    // hands the elements the objects they already hold, and a box moved under them is a box
    // nothing can compare against where it was (SIG-771)
    result.box = { ...result.box, x: result.box.x + dx, y: result.box.y + dy };
    result.content = { ...result.content, x: result.content.x + dx, y: result.content.y + dy };
  } else {
    result.box.x += dx;
    result.box.y += dy;
    result.content.x += dx;
    result.content.y += dy;
  }
  for (const child of result.children) {
    shift(child, dx, dy, copy, kept);
  }
}

/**
 * Places a node's children inside its content box.
 *
 * @param parent - The containing node.
 * @param children - Its visible children.
 * @param content - The area to place them in.
 * @param axis - Which way the main axis runs.
 * @param cache - Measurements taken so far this pass.
 * @returns The laid-out children, in tree order.
 */
function layoutChildren(
  parent: LayoutNode,
  children: LayoutNode[],
  content: Box,
  axis: Axis,
  cache: MeasureCache,
  frames: Frames,
  limit?: number
): LayoutResult[] {
  const { style } = parent;
  const mainSpace = axis.column ? content.height : content.width;
  const crossSpace = axis.column ? content.width : content.height;
  const gap = axis.column ? style.rowGap : style.columnGap;

  // `order` changes where a child is *placed*, not where it lives. The results
  // go back into tree order at the end so `result.children[i]` still answers for
  // `node.children[i]`; only the placement walk is sorted, and stably, so equal
  // orders keep their source sequence
  // the placement's containing block is settled in every respect: the content box
  // is the one these children will be placed in, so a percentage on one of them
  // resolves against it and the widths handed out are the widths they get
  const block: Block = {
    availableHeight: content.height,
    containing: content.width,
    definite: true,
    height: content.height,
    width: content.width,
  };
  if (limit !== undefined) {
    block.limit = limit;
  }
  const items = makeItems(
    children,
    axis,
    style.alignItems,
    block,
    gap,
    style.flexWrap !== 'nowrap',
    cache
  );
  const ordered = placementOrder(items);
  const lines =
    style.flexWrap === 'nowrap' ? [ordered] : wrapIntoLines(ordered, mainSpace, gap, axis);

  const placed: { index: number; result: LayoutResult }[] = [];
  const lineCrossSizes: number[] = [];

  for (const line of lines) {
    resolveFlexible(line, mainSpace, gap, axis);
    remeasureLine(
      line,
      axis,
      content.width,
      content.width,
      content.height,
      true,
      cache,
      style.alignItems
    );
    lineCrossSizes.push(largest(line, axis, outerCross));
  }

  const crossGap = axis.column ? style.columnGap : style.rowGap;
  const crossGaps = crossGap * Math.max(0, lines.length - 1);

  // lines that do not fit the width are each given a share of it, so that a text on
  // one wraps to the width the measure counted it at (SIG-971)
  if (axis.column && lines.length > 1) {
    shareCross(lines, lineCrossSizes, crossGaps, axis, style.alignItems, content, cache);
  }

  if (style.flexWrap === 'wrap-reverse') {
    lines.reverse();
    lineCrossSizes.reverse();
  }

  // a single line takes the whole cross space; several share it out according
  // to `align-content`
  if (lines.length === 1) {
    lineCrossSizes[0] = crossSpace;
  }

  const free = Math.max(0, crossSpace - lineCrossSizes.reduce((a, b) => a + b, 0) - crossGaps);

  // `stretch` grows the lines themselves; everything else spaces them, through
  // the same function `justify-content` uses. Dividing by hand here was the
  // remainder bug the main axis had already been fixed for -- `space-around`
  // gave a trailing gap three times the others, in a file whose own rule is that
  // every division goes through `distributeCells()`
  if (lines.length > 1 && style.alignContent === 'stretch') {
    const shares = distributeCells(
      free,
      lineCrossSizes.map(() => 1)
    );
    for (const [index, share] of shares.entries()) {
      lineCrossSizes[index] += share;
    }
  }

  const lineGaps =
    lines.length > 1 && style.alignContent !== 'stretch'
      ? mainGaps(lines.length, free, crossGap, alignToJustify(style.alignContent, axis))
      : Array.from({ length: lines.length + 1 }, (_, i) =>
          i === 0 || i === lines.length ? 0 : crossGap
        );

  let crossCursor = lineGaps[0];

  for (const [index, line] of lines.entries()) {
    const lineCross = lineCrossSizes[index];
    placeLine(line, {
      axis,
      cache,
      content,
      crossOffset: crossCursor,
      crossSize: lineCross,
      frames,
      gap,
      mainSpace,
      results: placed,
      style,
    });
    crossCursor += lineCross + lineGaps[index + 1];
  }

  // tree order, not placement order -- by index rather than by node, because the
  // same node can legitimately appear twice in one `children` list and keying on
  // identity collapsed the two into one result
  const byIndex = new Map(placed.map((entry) => [entry.index, entry.result]));
  return items.map((item) => byIndex.get(item.index)).filter((r): r is LayoutResult => !!r);
}

/** The main-axis size an item occupies including its margins. */
function outerMain(item: Item, axis: Axis): number {
  const { margin } = item;
  return item.mainSize + (axis.column ? margin.top + margin.bottom : margin.left + margin.right);
}

/** The cross-axis size an item occupies including its margins. */
/**
 * Re-measures a row's items at the main size flexing settled on.
 *
 * A text's height depends on its width and the first measure was taken at the
 * whole content box, before there was any question of flexing -- so an item that
 * ended up narrower than that is taller than it was measured, and a line's cross
 * size is the largest item on it.
 *
 * Which is why this runs here rather than where the item is placed, where it
 * used to: the line's cross size is what the next line starts after, so a height
 * that grows after that size is fixed puts the next line on top of this one. Two
 * texts in a wrapping row is all it takes -- the first wrapped to two rows at the
 * width it got, the line stayed one row tall, and the second was placed over the
 * first one's second row.
 *
 * That is a row's question. A column's width does not flex, so `makeItem()` has
 * already measured it at the width its own limits settle on, for the reason
 * `placeLine()` gives at length -- and what it has instead is the other way about, below.
 *
 * Reached from `layoutChildren()`, where the container's content box is real, and
 * from `measureUncached()`, where it may still be a guess -- which is the whole of
 * what `definite` is for. The alternative was a second copy of this loop inside
 * the measure, and two readings of "how tall is this item at the width it got" is
 * how the measure came to disagree with the placement in the first place.
 *
 * A column's item is measured again at the height flexing gave it, as placed
 * (SIG-900), when it reads a height: a column that wraps is as wide as its lines, and
 * how many there are depends on that height.
 *
 * @param line - The items on one line, already flexed.
 * @param axis - Which way the container runs.
 * @param width - The container's content width, which is the room a column's item has
 * across before its own margins.
 * @param containing - The container's content width, which is what a percentage
 * on one of these items resolves against, or `undefined` when the container's own
 * width is not settled. Not the item's own used width, which is the other
 * argument and a different question.
 * @param availableHeight - The container's content height where it is settled, for
 * an item that wraps against one (SIG-895): a row's item is measured again at its
 * used width, and a wrapping column in it answers for a height as well.
 * @param definite - Whether the main size an item ended up with is the width it
 * will really be placed at. True from the placement; the measure's own
 * settledness when it is the caller, since a share of a guess is a guess.
 * @param cache - The measurements taken so far, so this costs a lookup.
 * @param containerAlign - The container's `align-items`, for whether a column stretches an
 * item to its own width (SIG-982).
 */
function remeasureLine(
  line: Item[],
  axis: Axis,
  width: number,
  containing: number | undefined,
  availableHeight: number | undefined,
  definite: boolean,
  cache: MeasureCache,
  containerAlign: Style['alignItems']
): void {
  if (axis.column) {
    // a column's cross size is its width, which does not flex -- but what an item
    // is as wide as can depend on the height flexing gave it (SIG-900): a column
    // that wraps is as wide as its lines, and squeezed or grown it makes others
    for (const item of line) {
      if (!holdsWrappingColumn(item.node, cache) || crossIsDeclared(item, axis)) {
        continue;
      }
      const at: MeasureAt = {
        available: Math.max(0, width - item.margin.left - item.margin.right),
        containing,
        crossWidth: true,
        definite,
        height: item.mainSize,
        placed: true,
      };
      // the limit a box above handed it, which the placement holds it to (SIG-969): asked
      // without it the column was counted squeezed and wide and then placed held open
      if (item.limit !== undefined) {
        at.limit = item.limit;
      }
      let measured = measure(item.node, at, cache);
      // how narrow it can be is the answer at the room, whatever it is placed at: a parent
      // that squeezes it places it no narrower than that, and the wider answer below says
      // nothing about it (SIG-982)
      const minWidth = measured.minWidth ?? measured.width;
      // a column that does not stretch an item places it at the width it asked for, and
      // where that is wider than the room its lines are packed again at it: a text that
      // is shorter there lets another item onto a line, and the placement shares out the
      // lines it was given, not the ones counted at the room (SIG-982). Taken only where
      // the width it answers is one it answers again at, because a column whose width
      // keeps moving with the room it is offered has no lines to count at the wider one
      if (measured.width > at.available && !stretchesCross(item, axis, containerAlign)) {
        const wider = measure(item.node, { ...at, available: measured.width }, cache);
        const settled = measure(item.node, { ...at, available: wider.width }, cache);
        if (settled.width === wider.width) {
          measured = settled;
        }
      }
      item.crossSize = clampSize(measured.width, item.minCross, item.maxCross);
      item.minCrossSize = clampSize(minWidth, item.minCross, item.maxCross);
    }
    return;
  }

  for (const item of line) {
    // a box whose children wrap has the same dependency a text does: its height
    // is a question about its width, and the width is not known until flexing
    // has settled. A paragraph -- a wrapping row of words -- came out one line
    // tall for that reason, measured at the `flex-basis: 0` it starts from
    // rather than at the remainder it was given. A childless box has a height
    // that cannot move, which is why it is the one case skipped
    const dependsOnWidth = item.node.measure !== undefined || (item.node.children?.length ?? 0) > 0;
    if (dependsOnWidth && !crossIsDeclared(item, axis)) {
      const at: MeasureAt = {
        available: item.mainSize,
        containing,
        crossWidth: false,
        // the main size flexing settled on is the width this item is
        // placed at, which is the one thing this pass exists to say
        definite,
        height: availableHeight,
      };
      // the limit its row handed it, which the placement holds it to as well (SIG-969):
      // measured without it the row was sized around a column that flexing could squeeze,
      // and the column was placed held open. Written only where there is one, which a
      // spread of a conditional literal is not (SIG-921)
      if (item.limit !== undefined) {
        at.limit = item.limit;
      }
      const measured = measure(item.node, at, cache);
      item.crossSize = clampSize(measured.height, item.minCross, item.maxCross);
      // and how *short* it can be at that same width, because a parent reports
      // that as its own minimum and reading it at the pre-flex width made the
      // minimum smaller than the height beside it
      item.minCrossSize = clampSize(
        measured.minHeight ?? measured.height,
        item.minCross,
        item.maxCross
      );
    }
  }
}

/**
 * How narrow a line of a wrapping column can be, where its lines are not squeezed
 * (SIG-959).
 *
 * A column of several lines is placed with each line as wide as its widest item and
 * the lines side by side, and nothing squeezes a line to the room the column was given:
 * what is left over is never less than nothing. So an item's own minimum, which is how
 * narrow it could be made, is a squeeze the placement does not carry out -- a stretched
 * strip of three boxes that could each be made no wider is placed three wide, and a
 * column squeezed to the sum of its minimums drew its second line over the box beside it.
 *
 * But a column's widths are not a row's heights. What an item is as wide as answers to
 * the room it is offered -- a text wraps to it -- so the width it was measured at is
 * the width of one room, and holding every line at that kept a text at its unwrapped
 * width in a column that was never going to give it that much. The width that is held
 * is what the item takes at the room it has least of, which is its own minimum: a text
 * is as wide as its longest word there and is not held, and a strip is as wide as it
 * was and is. A percentage is left to follow the column down, as it does on one line
 * (`heldAtOwnCross()`).
 *
 * @param items - The items on one line, already flexed.
 * @param axis - Which way the container runs.
 * @param containerAlign - The container's `align-items`.
 * @param containing - The container's content width, which a percentage is of.
 * @param availableHeight - The room the items wrap against, where there is one.
 * @param definite - Whether the width is the one the container will be placed at.
 * @param cache - The measurements taken so far; one more is taken for each held item.
 * @returns The widest of the items, each as narrow as it goes on a line that holds it.
 */
function narrowestLine(
  items: readonly Item[],
  axis: Axis,
  containerAlign: Style['alignItems'],
  containing: number | undefined,
  availableHeight: number | undefined,
  definite: boolean,
  cache: MeasureCache
): number {
  let max = 0;
  for (let at = 0; at < items.length; at++) {
    const item = items[at] as Item;
    let value = outerMinCross(item, axis);
    const own = outerCross(item, axis);
    // two answers that are known without asking (SIG-973). An item that cannot be
    // narrower than it is already is its own minimum, and what is taken below is never
    // wider than it is. And a width declared in cells is the width a node reports
    // whatever the room, so the item takes it narrow as it takes it wide and is held
    // at the whole of it -- as for a percentage, which is not held at all, there is
    // nothing to ask. Between them they are five held items in six on the fuzzer's trees
    if (value < own && heldAtOwnCross(item, axis, containerAlign, true)) {
      if (crossIsDeclared(item, axis)) {
        value = own;
      } else {
        const narrow = measure(
          item.node,
          {
            available: item.minCrossSize,
            containing,
            crossWidth: true,
            definite,
            height: availableHeight,
          },
          cache
        );
        const width =
          clampSize(narrow.width, item.minCross, item.maxCross) +
          item.margin.left +
          item.margin.right;
        value = Math.max(value, Math.min(own, width));
      }
    }
    max = Math.max(max, value);
  }
  return max;
}

/**
 * Gives each line of a wrapping column a share of the width, where they do not fit it
 * (SIG-971).
 *
 * The lines of a column are as wide as the widest item on each, measured at the whole
 * room, and a text wraps to what it is offered: two of them were three wide each in a
 * room of four whose minimum had counted each at two, and the second line was drawn
 * over the box beside the column. `narrowestLine()` is what the minimum counts a line
 * at, so it is what a line can be squeezed to here -- the same function, so the two
 * cannot come to disagree about a line -- and what the lines are over the room is taken
 * back from them in proportion to what each could give, never below that.
 *
 * Each item that is wider than its line's new share is measured again at it, as a text
 * is wrapped to the room it is given. A text taller for being narrower is as tall as it
 * now is: the rows past the bottom of its box are lost, where the column overflowing is
 * not. The lines are the ones packed at the room the column was given, which is
 * `MeasureAt.containing`'s limit and stays (SIG-961).
 *
 * @param lines - The lines, already flexed and re-measured.
 * @param sizes - Each line's cross size, which is taken in where a line gives some up.
 * @param gaps - The gaps between the lines, which are not shared.
 * @param axis - Which way the container runs: a column.
 * @param containerAlign - The container's `align-items`.
 * @param content - The container's content box.
 * @param cache - The measurements taken so far.
 */
function shareCross(
  lines: Item[][],
  sizes: number[],
  gaps: number,
  axis: Axis,
  containerAlign: Style['alignItems'],
  content: Box,
  cache: MeasureCache
): void {
  let used = gaps;
  for (const size of sizes) {
    used += size;
  }
  const over = used - content.width;
  if (over <= 0) {
    return;
  }

  const slack: number[] = [];
  let capacity = 0;
  for (const [index, line] of lines.entries()) {
    let least = narrowestLine(
      line,
      axis,
      containerAlign,
      content.width,
      content.height,
      true,
      cache
    );
    // a declared width is placed at what it resolves to against the column's width as
    // it is placed, and the minimum leaves a percentage to follow the column down: here
    // the column is not going down, so the line is as wide as the item is
    for (const item of line) {
      if (crossIsDeclared(item, axis)) {
        least = Math.max(least, outerCross(item, axis));
      }
    }
    slack.push(Math.max(0, sizes[index] - least));
    capacity += slack[index];
  }
  if (capacity === 0) {
    return;
  }

  const taken = distributeCells(Math.min(over, capacity), slack);
  for (const [index, line] of lines.entries()) {
    if (taken[index] === 0) {
      continue;
    }
    sizes[index] -= taken[index];
    for (const item of line) {
      if (outerCross(item, axis) <= sizes[index] || crossIsDeclared(item, axis)) {
        continue;
      }
      const measured = measure(
        item.node,
        {
          available: Math.max(0, sizes[index] - item.margin.left - item.margin.right),
          containing: content.width,
          crossWidth: true,
          definite: true,
          height: content.height,
        },
        cache
      );
      // a width is not always smaller for being offered less room, so an item that comes
      // out wider keeps the answer it had
      const width = clampSize(measured.width, item.minCross, item.maxCross);
      if (width >= item.crossSize) {
        continue;
      }
      item.crossSize = width;
      // what a column holds is as tall as it was flexed to. A text that is taller for being
      // narrower is as tall as the rows it needs, no less than it was flexed to (a grown
      // item or a basis can already hold them) and no more than its own maximum
      if (!holdsWrappingColumn(item.node, cache) && measured.height > item.measured.height) {
        item.mainSize = Math.max(
          item.mainSize,
          clampSize(measured.height, undefined, item.maxMain)
        );
      }
    }
    // and a line is as wide as its widest item, which is more than its share where one
    // would not go narrower
    sizes[index] = Math.max(sizes[index], largest(line, axis, outerCross));
  }
}

/**
 * How tall a wrapping column has to be for its texts to fit once its lines are squeezed to
 * share the width (SIG-978).
 *
 * A column's minimum is its least squeezable item, because at that height every other can
 * be pushed onto a line of its own. Those lines side by side are wider than the room
 * where they do not fit it, the placement gives each a share, and a text wrapped to its
 * share has more rows than it had at the width it was first measured at -- so a parent
 * that squeezes the column to that minimum draws the text past the bottom of it, over
 * what follows (SIG-975's defect again, on the minimum). The minimum is what the
 * placement would draw at that height, less what flexing could not squeeze: the lines it
 * packs, flexed and shared, and the tallest of them as the rows its texts gain at the share
 * add to what flexing left, held to the height.
 *
 * It is asked of copies of the items, since flexing and sharing write to them and the
 * caller goes on to use the originals; and only where it can matter, which is where the
 * items are over the width between them. The caller asks it of a column that already
 * breaks into lines at the room it was offered, and of one that fits a line there only where
 * an item of its own, or one in a box, could be narrower (`hasNarrowerText()`, SIG-983, SIG-986,
 * SIG-990),
 * and not of one that declares its own `min-height` in cells under a column: the whole of this
 * for every wrapping column measured cost the system monitor 0.5 MB a frame (SIG-921).
 *
 * @param items - The column's items, in the order they are placed.
 * @param axis - Which way the container runs: a column.
 * @param gap - The gap along the column.
 * @param crossGap - The gap between lines.
 * @param align - The column's `align-items`.
 * @param inner - The column's content width.
 * @param containing - What a percentage on an item resolves against.
 * @param definite - Whether `inner` is the width the column will have.
 * @param cache - The measurements taken so far.
 * @returns The height of its content, or 0 where the least it can be squeezed to is enough.
 */
function squeezedMinimum(
  items: Item[],
  axis: Axis,
  gap: number,
  crossGap: number,
  align: Style['alignItems'],
  inner: number,
  containing: number | undefined,
  definite: boolean,
  cache: MeasureCache
): number {
  // nothing is shared where every item beside every other fits the width, whichever lines
  // they are on: a sum, and no line is built to find that out
  let across = crossGap * (items.length - 1);
  for (const item of items) {
    across += outerCross(item, axis);
  }
  if (across <= inner) {
    return 0;
  }
  const floor = largest(items, axis, minimumMain);
  // a height that does not hold what is drawn at it is asked again at the height that does,
  // which packs fewer lines and so shares less: each round is taller than the last, and the
  // first that holds what it draws is the answer. A round that changes anything changes
  // where a line breaks, and there are fewer breaks than items
  let height = floor;
  for (let round = 0; round < items.length; round++) {
    const lines = wrapIntoLines(items, height, gap, axis);
    if (lines.length < 2) {
      break;
    }
    let widths = crossGap * (lines.length - 1);
    for (const line of lines) {
      widths += largest(line, axis, outerCross);
    }
    if (widths <= inner) {
      break;
    }

    const copies = lines.map((line) => line.map((item) => ({ ...item })));
    const sizes: number[] = [];
    // what each line is once flexed, taken before the share gives its texts rows: the part of
    // what a line draws that sharing did not add, and is not the minimum's to answer for
    const flexed: number[] = [];
    for (const line of copies) {
      resolveFlexible(line, height, gap, axis);
      remeasureLine(line, axis, inner, containing, height, definite, cache, align);
      sizes.push(largest(line, axis, outerCross));
      flexed.push(
        line.reduce((sum, item) => sum + outerMain(item, axis), 0) + gap * (line.length - 1)
      );
    }
    shareCross(
      copies,
      sizes,
      crossGap * (lines.length - 1),
      axis,
      align,
      { height, width: inner, x: 0, y: 0 },
      cache
    );
    // what the placement draws is what flexing left, held to this height, and the rows the share
    // added to it. A line flexing could not squeeze to the height -- an item whose `flex-shrink`
    // is a fraction takes back only part of what it is over by, or one with a floor of its own --
    // is over the height whatever the share does, which no minimum takes back and is not a row a
    // text gained: counting it raised the minimum to the height flexing stopped at,
    // and a column that needed no more than its floor was kept that tall over what followed
    let needed = 0;
    for (const [index, line] of copies.entries()) {
      const grown =
        line.reduce((sum, item) => sum + outerMain(item, axis), 0) +
        gap * (line.length - 1) -
        (flexed[index] as number);
      needed = Math.max(needed, Math.min(flexed[index] as number, height) + grown);
    }
    if (needed <= height) {
      break;
    }
    height = needed;
  }
  // not held to the room: a column that is offered less than its texts need is drawn past it
  // where it was drawn over what follows, which is the overflow a minimum is for
  return height === floor ? 0 : height;
}

/**
 * Whether an item is a text that could be given less width than it has, or a row that wraps into
 * more lines for it, or holds one: the kinds of item that are taller for it (SIG-983, SIG-986,
 * SIG-990).
 *
 * A text is read off the two numbers the item already carries. A box that holds one is read off
 * the flag its measurement carries (`Reached.narrower`), which every box takes from its own items
 * as it is measured: asking what a box holds by measuring it again is the cost this is there to
 * avoid, and the flag is a field on an object the measure already makes. The check allocates
 * nothing.
 *
 * @param items - The column's items.
 * @param axis - Which way the container runs: a column.
 * @returns Whether a text among them or beneath one is wider than the least it can be given, or a
 * wrapping row is.
 */
function hasNarrowerText(items: readonly Item[], axis: Axis): boolean {
  for (const item of items) {
    if (
      item.node.measure
        ? outerCross(item, axis) > outerMinCross(item, axis)
        : isNarrower(item, axis)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Whether an item is a text wider than the least it can be given, as it measured, or a wrapping
 * row, or holds one (SIG-986, SIG-990).
 *
 * A text says so by the two widths it measured with, and a box by the flag its own measurement
 * carries, which it took from its items the same way: so a box is answered by what it was
 * already asked, and no text is asked again.
 *
 * @param item - The item.
 * @param axis - Which way the box that holds it runs.
 * @returns Whether it is, or holds, a text that is taller for being given less width.
 */
function isNarrower(item: Item, axis: Axis): boolean {
  const { measured } = item;
  if (!item.node.measure) {
    return measured.narrower === true;
  }
  // a text in a row is squeezed along its width by the flexing, and is held there by its
  // `min-width` where it declares one rather than by its longest word: a declared minimum
  // below the longest word is a text that is taller for being given less than it measured, and
  // the measured minimum does not say so (SIG-990). Across a column the declaration can only
  // raise what it is given, so it is the measured one there
  const least = axis.column ? measured.minWidth : (item.minMain ?? measured.minWidth);
  return measured.width > (least ?? measured.width);
}

function outerCross(item: Item, axis: Axis): number {
  const { margin } = item;
  return item.crossSize + (axis.column ? margin.left + margin.right : margin.top + margin.bottom);
}

/** The smallest cross-axis size an item can take, margins included. */
function outerMinCross(item: Item, axis: Axis): number {
  const { margin } = item;
  return (
    item.minCrossSize + (axis.column ? margin.left + margin.right : margin.top + margin.bottom)
  );
}

/**
 * Resolves every child of a container, and hands a wrapping column the room its
 * siblings leave (SIG-914).
 *
 * A child that holds a wrapping column and has no height of its own is measured at
 * the room its container offers, which is the whole of the container's height -- and
 * in a column the siblings beside it take some of that, so it wrapped its column
 * against more than the box would be placed at, and the placement then wrapped it
 * again. Where there is more than one child, such a child is measured a second time
 * against what is left once every other child has been counted.
 *
 * What a sibling is counted at is `minimumMain()`: a sibling that cannot shrink takes
 * the whole of what it asks for and one that can takes only its floor, which is the
 * room it could be made to give up. A sibling that is itself such a child is not a
 * size to subtract, because its size is what is being worked out: counting it at the
 * size it measured against the whole room offered each of two boxes the container
 * less the other's whole height, and both were drawn one row tall and as wide as
 * their items. Such children share what the others leave instead, through
 * `shareRoom()` (SIG-967), so the ones that do not fit are not offered more than there is between them.
 *
 * Three cases keep the first measure. The child already fits: measured as lines no
 * taller than the room it would get, wrapping against less room breaks it where it
 * already broke -- unless something beneath it has a percentage height, which is a
 * share of the room and moves with it (SIG-947) -- so there is nothing to ask again,
 * and that is most children of most trees: the second measure is paid for only where
 * the siblings really do squeeze it. The answer is wider than the container and than
 * the first was: a room the siblings have used up, or nearly, wraps a column into one
 * line per item and draws it across and out of its parent, where the first measure
 * overflowed downwards and a scroll box scrolls that -- counted through every box
 * that declares a width on the way down, which report that width and not their
 * content's (SIG-946). And the column escapes a box that declared a width by more than
 * the first answer did, which the container being wide enough does not excuse.
 *
 * One round, from the first measure, so the answer does not depend on the order the
 * children are in.
 *
 * @param children - The children to resolve, in tree order.
 * @param axis - Which way the container runs.
 * @param containerAlign - The container's `align-items`, which says whether a column
 * stretches a child to its own width (SIG-970).
 * @param block - The containing block, and what is settled about it.
 * @param gap - The container's gap along its main axis.
 * @param wraps - Whether the container breaks into lines, which the siblings then do
 * not share.
 * @param cache - Measurements taken so far this pass.
 * @returns The items, in the order of `children`.
 */
function makeItems(
  children: LayoutNode[],
  axis: Axis,
  containerAlign: Style['alignItems'],
  block: Block,
  gap: number,
  wraps: boolean,
  cache: MeasureCache
): Item[] {
  // a box with one child hands on the limit it was given (SIG-965), so that the box
  // between a row and a container does not lose it. Only through one child: a box with
  // several would ask each of them, and every level of a chain asking its own at
  // every limit above it is what made the first version cost x13 at depth thirty
  const through = children.length === 1 ? block.limit : undefined;
  const items = children.map((child, index) =>
    makeItem(
      child,
      axis,
      containerAlign,
      block,
      index,
      cache,
      undefined,
      through !== undefined && !ownWidth(child.style, axis) && holdsWrappingColumn(child, cache)
        ? through
        : undefined
    )
  );
  if (wraps) {
    return items;
  }
  if (!axis.column) {
    return limitRowItems(items, axis, containerAlign, block, gap, cache);
  }
  const { availableHeight } = block;
  if (items.length < 2 || availableHeight === undefined) {
    return items;
  }

  // the children whose size is the room's to decide: a wrapping column somewhere
  // beneath them, and no height of their own to say otherwise
  const asks = items.map((item) => {
    const { height } = item.style;
    return (
      holdsWrappingColumn(item.node, cache) && (height.type === 'auto' || height.type === 'none')
    );
  });
  if (!asks.includes(true)) {
    return items;
  }

  let taken = gap * (items.length - 1);
  let holders = 0;
  for (const [i, item] of items.entries()) {
    if (asks[i]) {
      holders++;
    } else {
      taken += minimumMain(item, axis);
    }
  }
  const room = Math.max(0, availableHeight - taken);
  // two holders share what is left, and are counted against one another (SIG-967)
  if (room >= availableHeight && holders < 2) {
    return items;
  }
  const offers =
    holders < 2
      ? undefined
      : shareRoom(
          items,
          asks,
          (item) => item.measured.height + item.margin.top + item.margin.bottom,
          room
        );

  const bound = widest(block);
  for (const [i, item] of items.entries()) {
    const { margin } = item;
    const offer = offers === undefined ? room : (offers[i] as number);
    if (
      !asks[i] ||
      (item.measured.height + margin.top + margin.bottom <= offer &&
        !readsPercentHeight(item.node, cache))
    ) {
      continue;
    }
    const narrower = makeItem(item.node, axis, containerAlign, block, i, cache, offer);
    // how wide each reaches, which is not how wide it says where a box beneath it
    // declares a width (SIG-946)
    const wide = reach(narrower.measured);
    if (
      (wide + margin.left + margin.right > bound && wide > reach(item.measured)) ||
      // and a box that declared its width is not escaped by more than it was: the
      // container is wide enough for the column and the box around it is not
      (narrower.measured.escape ?? 0) > (item.measured.escape ?? 0)
    ) {
      if (block.limit !== undefined) {
        holdOpen(item);
      }
      continue;
    }
    items[i] = narrower;
  }
  return items;
}

/**
 * A node measured again at the width it reported, where that agrees with itself
 * (SIG-970).
 *
 * A node nothing stretches is placed at the width it reported, which is wider than the
 * room it was measured at where one thing in it is, and what it holds is then laid out
 * at that width. This asks the measure the same question, and takes the answer only if
 * it reports that width again: a node whose width answers to the room it is given -- a
 * percentage of it -- reports a wider one the wider the room, so no room settles it and
 * the first measure stands, which is the answer it had before.
 *
 * @param node - The node.
 * @param asked - What it was measured at.
 * @param measured - What that reported, wider than `asked.available`.
 * @param cache - Measurements taken so far this pass.
 * @returns The measure at its own width where it holds there, else `measured`.
 */
function widerLayout(
  node: LayoutNode,
  asked: MeasureAt,
  measured: Reached,
  cache: MeasureCache
): Reached {
  // a box with nothing in it is as tall at any width, which is the one case skipped
  if (node.measure === undefined && (node.children?.length ?? 0) === 0) {
    return measured;
  }
  const wider = measure(node, { ...asked, available: measured.width }, cache);
  return wider.width === measured.width ? wider : measured;
}

/**
 * Keeps a column at the height it was measured at, which is what keeping the lines it
 * had comes to (SIG-969).
 *
 * The narrower wrap was refused because its lines are wider than a row has room for,
 * and flexing is what would bring it back: a column that can shrink is squeezed to the
 * room its siblings leave and is then wrapped at that height, in the lines that were
 * refused. So the refusal holds only if flexing cannot take the height away, which is a
 * minimum at its basis. Not where the box declares a `min-height`, which is the opt-in
 * to being squeezed it has always been. And only under a limit, which is the caller's
 * to ask: holding every refusal open measured worse.
 *
 * @param item - The item whose first measure is kept.
 */
function holdOpen(item: Item): void {
  if (item.style.minHeight.type === 'auto') {
    item.minMain = Math.max(item.minMain ?? 0, item.basis);
  }
}

/**
 * What each of several holders is offered when they share a room (SIG-967).
 *
 * Every holder is measured against the whole of the room before anything is asked of
 * it, so none of them knows what the others will take, and two of them were each
 * offered the room the other leaves -- together they could be taller than a column or
 * wider than a row. A holder that wants less than an equal share is counted at what it
 * wants and the rest is divided between the others, which is how a room is shared out
 * when nobody should be given more than they need: holders of one, six and six in a
 * room of twelve leave five each to the two that are big, and the small one is not
 * squeezed at all. The share is floored, so a cell that does not divide is left unused
 * and not given to both, and it does not depend on which side of a sibling a holder is
 * on.
 *
 * What a holder wants is what it measured against the whole room, which is the
 * circular figure SIG-914 recorded as the reason a sibling holder was not counted at
 * all: subtracting it took the whole of that size off the other, so two holders that
 * each wanted the screen were each given none of it. A share does not -- the holders
 * that do not fit are offered no more than their share between them -- and it is the
 * same whether a holder can shrink or not, because flexing decides what one that can
 * ends up at.
 *
 * @param items - The container's items.
 * @param asks - Which of them are holders.
 * @param size - What a holder measured against the whole room, margins included.
 * @param room - What the holders share, which is the container less what everything
 * else cannot give up.
 * @returns What each holder is offered, in the order of `items`: for one that does not
 * fit its share, the share; for one that does, the whole room, which is what it was
 * offered before and is not asked again except where a percentage height beneath it
 * moves with it.
 */
function shareRoom(
  items: Item[],
  asks: boolean[],
  size: (item: Item) => number,
  room: number
): number[] {
  const wanted: number[] = [];
  for (const [i, item] of items.entries()) {
    if (asks[i]) {
      wanted.push(size(item));
    }
  }
  wanted.sort((a, b) => a - b);

  let left = room;
  let level = Number.POSITIVE_INFINITY;
  for (const [position, each] of wanted.entries()) {
    const share = Math.floor(left / (wanted.length - position));
    if (each > share) {
      level = share;
      break;
    }
    left -= each;
  }
  return items.map((item, i) => {
    if (!asks[i]) {
      return 0;
    }
    const each = size(item);
    return each > level ? level : room;
  });
}

/** The widest a block's content can be: its width, and what its parent said it may be. */
function widest(block: Block): number {
  return block.limit === undefined ? block.width : Math.min(block.width, block.limit);
}

/**
 * Whether a style declares a width, which a limit is not handed to (SIG-946): its `width`,
 * and its `flex-basis` where the main axis is the width -- in a column the basis is a
 * height, which says nothing about how wide the box is.
 */
function ownWidth(style: Style, axis: Axis): boolean {
  const { flexBasis, width } = style;
  return !(
    (width.type === 'auto' || width.type === 'none') &&
    (axis.column || flexBasis.type === 'auto' || flexBasis.type === 'none')
  );
}

/** How wide a measurement is where what is beneath it is counted. */
function reach(measured: Reached): number {
  return measured.width + (measured.escape ?? 0);
}

/**
 * Hands an item that holds a wrapping column the width its siblings leave, in a row
 * (SIG-946).
 *
 * The other half of what `makeItems()` does for a column. A column container's
 * wrapping column is held to the width its container has, and a container that is an
 * item of a row has the whole of the row's width until flexing says otherwise -- so it
 * could come out wider than the row has room for once its siblings are counted, and a
 * sibling that cannot give up room was pushed past the row's edge where it had been
 * overflowed downwards before (SIG-914). An item that reaches wider than what its
 * siblings leave is measured again with that as its `limit`, and the column inside it
 * keeps the answer it had where the second one would be wider than that.
 *
 * What a sibling is counted at, which items are asked, and the one round are the
 * column's: its `minimumMain()`, a share of the room for an item that holds a wrapping
 * column (SIG-967), and no fixed point. A row that wraps is not asked, and needs no limit
 * (SIG-968): an item that does not fit beside its siblings goes to the next line, which
 * is where a row that does not wrap has nowhere to put it.
 *
 * @param items - The items, measured once.
 * @param axis - Which way the container runs, a row.
 * @param containerAlign - The container's `align-items`, passed on to `makeItem()`.
 * @param block - The containing block.
 * @param gap - The container's gap along its main axis.
 * @param cache - Measurements taken so far this pass.
 * @returns The items, in the order they came.
 */
function limitRowItems(
  items: Item[],
  axis: Axis,
  containerAlign: Style['alignItems'],
  block: Block,
  gap: number,
  cache: MeasureCache
): Item[] {
  if (items.length < 2) {
    return items;
  }
  const asks = items.map(
    (item) => holdsWrappingColumn(item.node, cache) && !ownWidth(item.style, axis)
  );
  if (!asks.includes(true)) {
    return items;
  }

  // the row's own width and not a limit it was handed: a row does not read the limit
  // above it, so a chain of rows is not asked at every level for every limit above it
  // (SIG-965)
  let taken = gap * (items.length - 1);
  let holders = 0;
  for (const [i, item] of items.entries()) {
    if (asks[i]) {
      holders++;
    } else {
      taken += minimumMain(item, axis);
    }
  }
  const room = Math.max(0, block.width - taken);
  if (room >= block.width && holders < 2) {
    return items;
  }
  const offers =
    holders < 2
      ? undefined
      : shareRoom(
          items,
          asks,
          (item) => reach(item.measured) + item.margin.left + item.margin.right,
          room
        );

  for (const [i, item] of items.entries()) {
    const { margin } = item;
    const across = margin.left + margin.right;
    const offer = offers === undefined ? room : (offers[i] as number);
    if (!asks[i] || reach(item.measured) + across <= offer) {
      continue;
    }
    items[i] = makeItem(item.node, axis, containerAlign, block, i, cache, undefined, offer);
  }
  return items;
}

/**
 * Resolves a child's sizes before any flexing.
 *
 * Reached from `layoutChildren()`, which is placing these children, and from
 * `measureUncached()`, which is sizing a row around them. One function for both,
 * because an item built two ways is two answers to "what does this child ask
 * for" -- and the row whose measure disagreed with its own placement is the
 * defect that brought the second caller here.
 *
 * @param node - The child.
 * @param axis - Which way the container runs.
 * @param containerAlign - The container's `align-items`, for whether a column stretches
 * this child (SIG-970).
 * @param block - The containing block, and what is settled about it.
 * @param index - Where the child sits in the tree.
 * @param cache - Measurements taken so far this pass.
 * @param room - The height a wrapping column inside it wraps against where that is
 * not the whole of `block.availableHeight` (SIG-914), which `makeItems()` works out.
 * @param limit - The most width it may be, its margins included, where that is less than
 * the room it was offered across (SIG-946): `limitRowItems()` works it out, and a box with
 * one child hands on the one it was given (SIG-965).
 * @returns The item, unplaced and unflexed.
 */
function makeItem(
  node: LayoutNode,
  axis: Axis,
  containerAlign: Style['alignItems'],
  block: Block,
  index: number,
  cache: MeasureCache,
  room?: number,
  limit?: number
): Item {
  const style = node.style;
  // against the width, whichever axis this is: that is what CSS does, and
  // resolving against the main axis made the same declaration mean one thing at
  // measure time and another at placement
  const margin = margins(style, block.containing);

  // `insets()` already answers for this axis, so these are its answers. Swapping
  // them again gave a row container the *vertical* inset as its main one, and a
  // `content-box` child with `padding-left` came out three rows tall
  const inset = insets(style, axis);
  const mainInset = inset.main;
  const crossInset = inset.cross;

  const minCross = axis.column
    ? outerSize(style, resolveLength(style.minWidth, block.containing), crossInset)
    : outerSize(style, resolveLength(style.minHeight, block.height), crossInset);
  const maxCross = axis.column
    ? outerSize(style, resolveLength(style.maxWidth, block.containing), crossInset)
    : outerSize(style, resolveLength(style.maxHeight, block.height), crossInset);

  // measured at the room there is, and told whether the width is this
  // container's cross axis. `measure()` applies the child's own width limits
  // itself, because it is the one that resolves them and the base they resolve
  // against is the width handed in -- clamping here as well would resolve a
  // percentage limit against a width that limit had already narrowed.
  //
  // The flag is what makes the answer the column's: a column's width is the
  // cross axis, which does not flex, so the limits settle it now. A row's is the
  // main axis, whose used width is not known until `resolveFlexible()` has run
  // and whose basis has to stay the *unclamped* content size for the flex
  // algorithm to do the clamping -- so a row measures wide here and is
  // re-measured by `remeasureLine()` at the width flexing gave it. Measured at the
  // container's width regardless, a `max-width: 6` text in a twenty-wide column
  // was two rows tall and placed six wide, where it needs six
  const roomAcross = Math.max(0, block.width - margin.left - margin.right);
  // the room is what is left after this child's own margins; the containing
  // block is the whole content box, which is what every other percentage in this
  // function resolves against. They used to be one argument, so a `width: 50%`
  // on a child with a margin meant one thing here and another four lines down
  const asked: MeasureAt = {
    available: roomAcross,
    containing: block.containing,
    crossWidth: axis.column,
    // a column's child is placed at the width handed in; a row's child gets a
    // share of it that `resolveFlexible()` has not decided yet. And neither is
    // placed at a width anything can rely on while the block itself is a guess,
    // which is the half only the measure's caller knows
    definite: axis.column && block.definite,
    height: block.availableHeight,
  };
  // written only where there is one: a field every item carries is 0.2 MB a frame (SIG-921)
  if (room !== undefined) {
    asked.room = room;
  }
  if (limit !== undefined) {
    asked.limit = Math.max(0, limit - margin.left - margin.right);
  }
  let measured = measure(node, asked, cache);
  // a column's child that is not stretched is placed at the width it reported, which
  // is wider than the room where one thing in it is, so what it holds is laid out at
  // that width and not the room it was measured at (SIG-970)
  if (
    axis.column &&
    measured.width > roomAcross &&
    !stretchedBy(style, axis, containerAlign) &&
    !declaresCross(style, axis)
  ) {
    measured = widerLayout(node, asked, measured, cache);
  }

  const declaredMain = outerSize(
    style,
    axis.column
      ? resolveLength(style.height, block.height)
      : resolveLength(style.width, block.containing),
    mainInset
  );
  const basisLength = style.flexBasis;
  const basisResolved =
    basisLength.type === 'auto' || basisLength.type === 'none'
      ? declaredMain
      : outerSize(
          style,
          resolveLength(basisLength, axis.column ? block.height : block.containing),
          mainInset
        );

  const contentMain = axis.column ? measured.height : measured.width;
  const basis = basisResolved ?? contentMain;

  // CSS's automatic minimum size, on whichever axis is the main one. Without the
  // column half, a column of text with no room was crushed to a single row while
  // the same text in a row was correctly held at its longest word
  const automaticMin = axis.column ? measured.minHeight : measured.minWidth;
  const minMain =
    (axis.column
      ? outerSize(style, resolveLength(style.minHeight, block.height), mainInset)
      : outerSize(style, resolveLength(style.minWidth, block.containing), mainInset)) ??
    automaticMin;

  const maxMain = axis.column
    ? outerSize(style, resolveLength(style.maxHeight, block.height), mainInset)
    : outerSize(style, resolveLength(style.maxWidth, block.containing), mainInset);

  const declaredCross = outerSize(
    style,
    axis.column
      ? resolveLength(style.width, block.containing)
      : resolveLength(style.height, block.height),
    crossInset
  );
  const contentCross = axis.column ? measured.width : measured.height;

  const item: Item = {
    basis,
    // the *hypothetical* cross size, clamped. A line's size is the largest of
    // these, and reading the unclamped value made a line too short for an item
    // with a `min-height` -- so the next line started on top of it
    crossSize: clampSize(declaredCross ?? contentCross, minCross, maxCross),
    frozen: false,
    index,
    mainSize: basis,
    margin,
    measured,
    // the content's own minimum rather than `declaredCross ?? ...`, because
    // `measureUncached()` has already taken the declaration into account: a box
    // with `height: 5` around two rows of content reports `minHeight: 2`, which is
    // exactly how short it can be made
    minCrossSize: clampSize(
      axis.column ? (measured.minWidth ?? measured.width) : (measured.minHeight ?? measured.height),
      minCross,
      maxCross
    ),
    maxCross,
    maxMain,
    minCross,
    minMain,
    node,
    style,
  };
  if (asked.limit !== undefined) {
    item.limit = asked.limit;
  }
  return item;
}

/**
 * An item's margins along the main axis.
 *
 * Written once because the three functions below all give them back *outside*
 * their clamp -- the basis and the limits are border-box sizes -- and three
 * copies of one conditional is three chances to take the cross axis's pair.
 *
 * @param item - The item.
 * @param axis - Which way the main axis runs.
 * @returns The cells its margins take on that axis.
 */
function mainMargins(item: Item, axis: Axis): number {
  return axis.column ? item.margin.top + item.margin.bottom : item.margin.left + item.margin.right;
}

/**
 * The main size an item would take if nothing flexed: its basis clamped to its
 * own limits, plus its margins.
 *
 * CSS's hypothetical main size, and the one number five readers need to agree
 * about. `wrapIntoLines()` decides which line an item lands on by it; the measure
 * sizes a wrapping row by the longest line it packs into, and by the widest single
 * item for its minimum; and it is what both functions below fall back to, since an
 * item that can neither grow nor shrink ends up here whatever room there is. Read
 * five ways it is five chances to disagree, and there used to be a second copy of
 * the arithmetic inside the measure where `packLines()` was handed the sizes it had
 * just taken.
 *
 * Margins are included because they take room on the line: a five-wide item with a
 * two-wide margin takes seven, and deciding on five put two of them on a ten-wide
 * line.
 *
 * @param item - The item.
 * @param axis - Which way the main axis runs.
 * @returns The cells it asks for along the main axis, margins included.
 */
function hypotheticalMain(item: Item, axis: Axis): number {
  return clampSize(item.basis, item.minMain, item.maxMain) + mainMargins(item, axis);
}

/**
 * The most main-axis room an item would use, given all of it.
 *
 * CSS's max-content contribution, as far as it is worth reading here, and the
 * distinction it turns on is between the basis an item flexes *from* and the size
 * it would end up at. An item that cannot grow ends at its hypothetical size
 * whatever room there is, so that is its contribution. One that can grow will take
 * its content's max-content size if it is offered, so that is the floor under its
 * basis -- without which a `flex-basis: 0; flex-grow: 1` description contributes
 * nothing and the row it is in reports its own min-content width.
 *
 * Only a nowrap row and a column sum it. A wrapping row is measured by the longest line it
 * packs into and has to be measured by the number that packed it, which is
 * `hypotheticalMain()`.
 *
 * A factor below one changes nothing here, deliberately. A grower whose factors sum
 * to less than one is handed only that fraction of the free space, so to be given
 * its content it would have to ask for the content over the factor -- unbounded as
 * the factor goes to zero, which is a row that jumps from its basis to the width of
 * the screen the moment `flex-grow` leaves zero. Every browser sums the contributions
 * without asking either, and the item is placed at what it was given, with its text
 * measured again at that width.
 *
 * @param item - The item.
 * @param axis - Which way the main axis runs.
 * @returns The cells it would use, margins included.
 */
function maxContentMain(item: Item, axis: Axis): number {
  if (item.style.flexGrow <= 0) {
    return hypotheticalMain(item, axis);
  }

  const content = axis.column ? item.measured.height : item.measured.width;
  return (
    clampSize(Math.max(content, item.basis), item.minMain, item.maxMain) + mainMargins(item, axis)
  );
}

/**
 * The smallest main size an item can be placed at.
 *
 * `resolveFlexible()`'s floor said as a function, and it has the same two halves
 * that has: an item that cannot shrink is frozen at its hypothetical size, so it
 * takes what it asked for however little room there is, and everything else is
 * shrunk towards its own clamped minimum and no further. Written as a `clampSize()`
 * from zero rather than as `item.minMain ?? 0` because that is what the placement
 * ends with, `min` beating `max` included.
 *
 * This is the item's floor, and it is a line's only where the line can be squeezed
 * to it: `minimumTotal()` is the sum, and takes the fraction a factor below one
 * hands back into account.
 *
 * A nowrap row sums it, and so does a column (SIG-891), and it is what keeps SIG-126 from being half fixed:
 * a minimum that took every item's clamped floor would report zero for a
 * `flex-shrink: 0` child, which squeezes the row back to nothing and draws that
 * child outside it -- the defect the width fix is for, arriving through the
 * minimum instead.
 *
 * @param item - The item.
 * @param axis - Which way the main axis runs.
 * @returns The fewest cells it can be placed in, margins included.
 */
function minimumMain(item: Item, axis: Axis): number {
  return item.style.flexShrink <= 0
    ? hypotheticalMain(item, axis)
    : clampSize(0, item.minMain, item.maxMain) + mainMargins(item, axis);
}

/**
 * The smallest main size a line of items can be squeezed to, which is the sum of
 * `minimumMain()` unless the line cannot give that much up.
 *
 * A line whose shrink factors sum to less than one is handed back only that
 * fraction of what it overflows by (CSS §9.7.4b, and `resolveFlexible()` does the
 * same), so a squeeze always leaves the rest hanging out: `flex-shrink: 0.5` on a
 * thirty-wide box in a twenty-wide row is twenty-five. A first pass can take back
 * only a fraction of the overflow, however far under its sum of floors the items
 * could go, so the answer for such a line is the size it already asks for, the same
 * one an item that cannot shrink at all gives. That is the case the sum of floors
 * had no answer to, and it is an approximation, not a proof: a pass that hands an
 * item more than it has to give freezes it at its floor, and the items left are then
 * capped by a fraction of the *initial* overflow, which can be more than they have
 * left to take back -- so a line can fit somewhat below this, and in whole cells a
 * share that rounds to nothing can take the last cell back.
 *
 * Which factors count is the `resolveFlexible()` question of which items are still
 * unfrozen. An item that has something to give does. One whose floor is its
 * hypothetical size is frozen at the first violation and takes no further part, so a
 * `flex-shrink: 1` item held at its `min-width` does not make a line of it and a
 * `flex-shrink: 0.5` one squeezable -- except an item with a basis of nothing, whose
 * weight is zero and which is therefore never violated and never frozen: it keeps
 * its factor in the sum for good, which is what lets a `flex: 1` spacer beside a
 * `flex-shrink: 0.5` box take the whole of an overflow back.
 *
 * An item whose basis is past its own maximum is counted like any other, and that is
 * a known over-report: the overflow the fraction is taken of is measured from the
 * *bases*, which are then larger than the hypothetical sizes this reports, so the
 * fraction of it can be more than the line asks for and more fits than this says.
 * Skipping the rule for such a line was tried and is worse -- it puts back the
 * sum of floors, which reports nothing for `flex-shrink: 0.5` on a box with a
 * `max-width` under its width.
 *
 * Where the factors sum to one or more but items freeze at their floors on the way
 * the factors left can sum to less than one again, and what is hung out then is
 * not counted here: a minimum that is exact for every line is a simulation of the
 * placement, and this one is a sum. It reports less than the placement needs there.
 *
 * @param line - The items on one line, in placement order.
 * @param gap - The gap between them.
 * @param axis - Which way the main axis runs.
 * @returns The fewest cells the line can be placed in, margins and gaps included.
 */
function minimumTotal(line: Item[], gap: number, axis: Axis): number {
  let squeezable = 0;
  let floor = 0;

  for (const item of line) {
    const least = minimumMain(item, axis);
    floor += least;
    // an item that cannot shrink at all is its own floor, and is skipped without
    // asking what it would ask for
    if (item.style.flexShrink <= 0) {
      continue;
    }

    const clamped = clampSize(item.basis, item.minMain, item.maxMain);
    if (least < clamped + mainMargins(item, axis) || (item.basis === 0 && clamped === 0)) {
      squeezable += item.style.flexShrink;
    }
  }

  const gaps = gap * Math.max(0, line.length - 1);
  if (squeezable === 0 || squeezable >= 1 - FACTOR_EPSILON) {
    return floor + gaps;
  }

  let hypothetical = 0;
  for (const item of line) {
    hypothetical += hypotheticalMain(item, axis);
  }
  return hypothetical + gaps;
}

/** Breaks items into lines that fit, for `flex-wrap`. */
function wrapIntoLines(items: Item[], mainSpace: number, gap: number, axis: Axis): Item[][] {
  const lines: Item[][] = [];
  let current: Item[] = [];
  let used = 0;

  for (const item of items) {
    const size = hypotheticalMain(item, axis);
    const withGap = current.length === 0 ? size : size + gap;

    if (current.length > 0 && used + withGap > mainSpace) {
      lines.push(current);
      current = [item];
      used = size;
      continue;
    }

    current.push(item);
    used += withGap;
  }

  if (current.length > 0) {
    lines.push(current);
  }

  return lines.length > 0 ? lines : [[]];
}

/**
 * The flexible-length resolution: hand out or take back the difference between
 * what the items asked for and what there is.
 *
 * CSS Flexbox §9.7, steps 1 to 5, written as it reads. Whether the line grows or
 * shrinks is decided once, from the items' *hypothetical* sizes -- their bases
 * clamped to their limits -- so a `min-width` that pushes the total past the room
 * turns a line that has room to spare by its bases into one that shrinks. An item
 * that cannot move in that direction is frozen at its hypothetical size. The rest
 * start at their **bases**, and every pass recomputes from there: the free space
 * is what the frozen items leave, split by the factors, then clamped, and the
 * freeze that follows is by the *sign of the total violation* -- a positive total
 * freezes the items a minimum held up, a negative one the items a maximum held
 * down, and zero freezes the rest. Nothing carries over from the pass before but
 * who is frozen and at what, which is the whole of why the result no longer
 * depends on the order the clamps were met in.
 *
 * Whole cells are the engine's, and CSS has none, so the two places a fraction
 * appears are where it is rounded. The fraction of the initial free space a line
 * whose factors sum to less than one may hand out (step 4b) is floored; and the
 * free space is shared (step 4c) through `distributeCells()`, which floors and
 * carries the remainder forward, so the parts are whole and add up to what was
 * handed out. The violations are then taken over those whole targets.
 *
 * @param line - The items on one line.
 * @param mainSpace - The space they share.
 * @param gap - The gap between them.
 * @param axis - Which way the main axis runs.
 */
function resolveFlexible(line: Item[], mainSpace: number, gap: number, axis: Axis): void {
  const count = line.length;
  if (count === 0) {
    return;
  }

  // what a line spends however the items flex: the gaps and the margins
  let fixed = gap * (count - 1);
  let hypotheticalTotal = 0;
  for (const item of line) {
    fixed += mainMargins(item, axis);
    hypotheticalTotal += clampSize(item.basis, item.minMain, item.maxMain);
  }

  // §9.7.1: grow if the hypothetical sizes leave room, shrink otherwise
  const growing = mainSpace > hypotheticalTotal + fixed;

  // §9.7.2: freeze an item that cannot move the way the line is going -- no
  // factor that way, or a basis already clamped *away* from it (a max pulling it
  // down while growing, a min pushing it up while shrinking) -- at its
  // hypothetical size. Everything else starts from its basis, not its clamped
  // size: starting from the clamped one pays the minimum twice, so two `flex: 1`
  // columns whose content minimums differ came out unequal
  let unfrozen = 0;
  for (const item of line) {
    const hypothetical = clampSize(item.basis, item.minMain, item.maxMain);
    const factor = growing ? item.style.flexGrow : item.style.flexShrink;
    const stuck = growing ? item.basis > hypothetical : item.basis < hypothetical;

    item.frozen = factor <= 0 || stuck;
    item.mainSize = item.frozen ? hypothetical : item.basis;
    if (!item.frozen) {
      unfrozen++;
    }
  }

  if (unfrozen === 0) {
    return;
  }

  // §9.7.3: the free space as it stands before anything is handed out
  let spent = fixed;
  for (const item of line) {
    spent += item.mainSize;
  }
  const initialFree = mainSpace - spent;

  // one array for every pass, every slot written each time round: a frozen item's
  // weight is zero, which `distributeCells()` already reads as "gets nothing"
  const weights: number[] = [];

  // §9.7.4. Each pass freezes at least one item -- a positive total violation has
  // a minimum behind it and a negative one a maximum, and zero freezes the lot --
  // so `count` passes are the most there can be, and the bound is what keeps a
  // size that is not a number from being a loop that does not end
  for (let pass = 0; pass < count && unfrozen > 0; pass++) {
    // 4b: what is left once the frozen items are at their targets and the
    // unfrozen ones at their bases
    let remaining = mainSpace - fixed;
    let factorSum = 0;
    for (let at = 0; at < count; at++) {
      const item = line[at] as Item;
      if (item.frozen) {
        remaining -= item.mainSize;
        weights[at] = 0;
        continue;
      }

      remaining -= item.basis;
      const factor = growing ? item.style.flexGrow : item.style.flexShrink;
      factorSum += factor;
      // shrinking is weighted by the base size, as in CSS: a big item gives up
      // more than a small one at the same shrink factor, and an item whose basis
      // is zero has nothing to give
      weights[at] = growing ? factor : factor * item.basis;
    }

    // where the unfrozen factors sum to less than one only that fraction of the
    // *initial* free space is handed out -- `flex-grow: 0.5` is half of what the
    // line started with, not all of what is left -- if that is less than what is
    // left. Floored, with room for the float error of a sum like 0.1 + 0.2 + 0.7:
    // a whole cell is never invented on the strength of a fraction
    if (factorSum < 1 - FACTOR_EPSILON) {
      const fraction = Math.floor(Math.abs(initialFree) * factorSum + FACTOR_EPSILON);
      if (fraction < Math.abs(remaining)) {
        remaining = initialFree < 0 ? -fraction : fraction;
      }
    }

    // 4c: base size plus a share of the remaining free space, and 4d: clamped,
    // the total violation being how far the clamps moved the whole line
    const shares = distributeCells(Math.abs(remaining), weights);
    const direction = remaining < 0 ? -1 : 1;
    let violation = 0;
    for (let at = 0; at < count; at++) {
      const item = line[at] as Item;
      if (item.frozen) {
        continue;
      }

      const wanted = item.basis + direction * (shares[at] as number);
      item.mainSize = clampSize(wanted, item.minMain, item.maxMain);
      violation += item.mainSize - wanted;
    }

    // 4e: freeze by the sign of the total violation
    let frozenNow = 0;
    for (let at = 0; at < count; at++) {
      const item = line[at] as Item;
      if (item.frozen) {
        continue;
      }

      const wanted = item.basis + direction * (shares[at] as number);
      const moved = item.mainSize - wanted;
      if (violation === 0 || (violation > 0 ? moved > 0 : moved < 0)) {
        item.frozen = true;
        frozenNow++;
      }
    }

    unfrozen -= frozenNow;
  }
}

interface PlaceOptions {
  axis: Axis;
  cache: MeasureCache;
  content: Box;
  crossOffset: number;
  crossSize: number;
  /** What an out-of-flow descendant of these children is placed against. */
  frames: Frames;
  gap: number;
  mainSpace: number;
  results: { index: number; result: LayoutResult }[];
  style: Style;
}

/**
 * The space before each item, and after the last one.
 *
 * One array rather than a leading offset and a constant between-size, because a
 * constant cannot hold a remainder: `space-evenly` over seven cells and four
 * slots gave three gaps of one and a trailing gap of four, and `space-between`
 * left the last item a cell short of the edge it is defined to touch. Every slot
 * goes through `distributeCells()`, which is the rule the rest of this file follows.
 *
 * @param count - How many items are on the line.
 * @param free - The space left over.
 * @param gap - The gap between items, which is not free space.
 * @param justify - What the container asked for.
 * @returns `count + 1` gaps: before each item, then after the last.
 */
function mainGaps(
  count: number,
  free: number,
  gap: number,
  justify: Style['justifyContent']
): number[] {
  const ones = (n: number) => Array.from({ length: n }, () => 1);
  const gaps = Array.from({ length: count + 1 }, (_, i) => (i === 0 || i === count ? 0 : gap));

  switch (justify) {
    case 'flex-end':
      gaps[0] = free;
      break;
    case 'center': {
      const halves = distributeCells(free, [1, 1]);
      gaps[0] = halves[0];
      gaps[count] = halves[1];
      break;
    }
    case 'space-between': {
      if (count > 1) {
        const shares = distributeCells(free, ones(count - 1));
        for (let i = 1; i < count; i++) {
          gaps[i] += shares[i - 1];
        }
      } else {
        gaps[count] = free;
      }
      break;
    }
    case 'space-around': {
      // half a share before each item and half after, so the outer gaps come
      // out half the inner ones -- which is what "around" means
      const halves = distributeCells(free, ones(count * 2));
      gaps[0] = halves[0];
      for (let i = 1; i < count; i++) {
        gaps[i] += halves[i * 2 - 1] + halves[i * 2];
      }
      gaps[count] = halves[count * 2 - 1];
      break;
    }
    case 'space-evenly': {
      const shares = distributeCells(free, ones(count + 1));
      for (let i = 0; i <= count; i++) {
        gaps[i] += shares[i];
      }
      break;
    }
    default:
      gaps[count] = free;
      break;
  }

  return gaps;
}

/** Places one line of items and recurses into each. */
function placeLine(line: Item[], opts: PlaceOptions): void {
  const { axis, cache, content, crossOffset, crossSize, frames, gap, mainSpace, results, style } =
    opts;

  if (line.length === 0) {
    return;
  }

  const used = line.reduce((sum, item) => sum + outerMain(item, axis), 0) + gap * (line.length - 1);
  const free = Math.max(0, mainSpace - used);

  const order = axis.reverse ? [...line].reverse() : line;

  // reversing the items moves main-start to the other edge, so the justification
  // has to move with it: `flex-start` on a `row-reverse` means the right, and
  // packing the reversed list from the left put it on the left
  const justify = axis.reverse ? flipJustify(style.justifyContent) : style.justifyContent;

  // every auto margin on the line shares the free space, wherever it sits. The
  // trailing half used to count towards the denominator and then contribute
  // nothing, so two adjacent items each pushing away from the other pushed once
  const autoSlots: { end: boolean; item: Item }[] = [];
  for (const item of order) {
    if (axis.column ? item.margin.auto.top : item.margin.auto.left) {
      autoSlots.push({ end: false, item });
    }
    if (axis.column ? item.margin.auto.bottom : item.margin.auto.right) {
      autoSlots.push({ end: true, item });
    }
  }

  const autoShares = distributeCells(
    free,
    autoSlots.map(() => 1)
  );
  const autoBefore = new Map<Item, number>();
  const autoAfter = new Map<Item, number>();
  for (const [index, slot] of autoSlots.entries()) {
    const target = slot.end ? autoAfter : autoBefore;
    target.set(slot.item, (target.get(slot.item) ?? 0) + autoShares[index]);
  }

  // auto margins take precedence over `justify-content`, as in CSS: once they
  // have eaten the free space there is none left to justify with
  const gaps =
    autoSlots.length > 0
      ? Array.from({ length: order.length + 1 }, (_, i) =>
          i === 0 || i === order.length ? 0 : gap
        )
      : mainGaps(order.length, free, gap, justify);

  let cursor = gaps[0];

  for (const [position, item] of order.entries()) {
    const marginMainStart = axis.column ? item.margin.top : item.margin.left;
    const marginMainEnd = axis.column ? item.margin.bottom : item.margin.right;

    const mainStart = cursor + marginMainStart + (autoBefore.get(item) ?? 0);

    const declared = item.style.alignSelf === 'auto' ? style.alignItems : item.style.alignSelf;
    // `wrap-reverse` runs the cross axis backwards, so an item asked to sit at
    // the start of its line sits at what is now the bottom of it
    const align =
      axis.crossReverse && (declared === 'flex-start' || declared === 'flex-end')
        ? declared === 'flex-start'
          ? 'flex-end'
          : 'flex-start'
        : declared;
    const marginCrossStart = axis.column ? item.margin.left : item.margin.top;
    const marginCrossEnd = axis.column ? item.margin.right : item.margin.bottom;
    const roomCross = Math.max(0, crossSize - marginCrossStart - marginCrossEnd);

    // a row item measuring text has already been re-measured at the main size
    // flexing settled on, by `remeasureLine()` -- which runs there rather than
    // here because the line's cross size is taken from `item.crossSize` and the
    // next line starts after it. Read back rather than measured again, so the
    // height a line was sized for and the height its item is placed at cannot
    // come to disagree
    let itemCross = item.crossSize;
    if (stretchesCross(item, axis, style.alignItems)) {
      // content that measures cannot be crushed below the height it wrapped
      // to, because the rows past the bottom of the box are simply lost. A
      // box can be, and its children overflow it instead. A column's cross
      // size is its width, which `makeItem()` settled (and `remeasureLine()` has counted
      // again) and stretching is entitled to widen, so this is the row's rule only
      itemCross =
        !axis.column && item.node.measure ? Math.max(roomCross, item.crossSize) : roomCross;
    }
    itemCross = clampSize(itemCross, item.minCross, item.maxCross);

    let crossStart = crossOffset + marginCrossStart;
    if (align === 'flex-end') {
      crossStart += roomCross - itemCross;
    } else if (align === 'center') {
      crossStart += Math.floor((roomCross - itemCross) / 2);
    }

    const childX = axis.column ? content.x + crossStart : content.x + mainStart;
    const childY = axis.column ? content.y + mainStart : content.y + crossStart;
    const childWidth = axis.column ? itemCross : item.mainSize;
    const childHeight = axis.column ? item.mainSize : itemCross;

    // `position: relative` moves the box after the flow has decided where it
    // goes, so it is added to the placement and to nothing else -- the cursor
    // below advances from `mainStart`, which is where the box would have been
    const offset = relativeOffset(item.style, content.width, content.height);

    results.push({
      index: item.index,
      result: layoutNode(
        item.node,
        childWidth,
        childHeight,
        childX + offset.x,
        childY + offset.y,
        cache,
        frames,
        item.limit
      ),
    });

    cursor = mainStart + item.mainSize + marginMainEnd + (autoAfter.get(item) ?? 0);
    cursor += gaps[position + 1];
  }
}

/**
 * The same justification against the other edge.
 *
 * @param justify - What the container asked for.
 * @returns Its mirror.
 */
function flipJustify(justify: Style['justifyContent']): Style['justifyContent'] {
  if (justify === 'flex-start') {
    return 'flex-end';
  }
  if (justify === 'flex-end') {
    return 'flex-start';
  }
  return justify;
}

/**
 * `align-content` read as a `justify-content`, so the two share one divider.
 *
 * `wrap-reverse` runs the cross axis the other way, so the ends swap -- packing
 * at the "start" of a reversed axis is packing at the bottom of the screen.
 *
 * @param align - What the container asked for.
 * @param axis - Which way the main axis runs.
 * @returns The equivalent justification.
 */
function alignToJustify(align: Style['alignContent'], axis: Axis): Style['justifyContent'] {
  const flipped = axis.crossReverse;
  if (align === 'flex-start') {
    return flipped ? 'flex-end' : 'flex-start';
  }
  if (align === 'flex-end') {
    return flipped ? 'flex-start' : 'flex-end';
  }
  if (align === 'stretch') {
    return 'flex-start';
  }
  return align;
}

/**
 * Whether the line stretches an item to its own cross size, which is the one
 * question the placement and the row's minimum have to answer the same way.
 *
 * An item is stretched where its `align-self` (or the container's `align-items`)
 * says `stretch` and it does not declare a cross size of its own. Every other item
 * is placed at the cross size its content gave it, so it is no shorter than that
 * whatever the line is squeezed to: the row's minimum height counts the child's
 * size and not how short it could be made (SIG-911).
 *
 * @param item - The item.
 * @param axis - Which way the main axis runs.
 * @param containerAlign - The container's `align-items`.
 * @returns Whether the item is stretched to the line.
 */
function stretchesCross(item: Item, axis: Axis, containerAlign: Style['alignItems']): boolean {
  return stretchedBy(item.style, axis, containerAlign);
}

/** `stretchesCross()`, asked of a style, for `makeItem()` where there is no item yet. */
function stretchedBy(style: Style, axis: Axis, containerAlign: Style['alignItems']): boolean {
  const align = style.alignSelf === 'auto' ? containerAlign : style.alignSelf;
  return align === 'stretch' && !declaresCross(style, axis);
}

/**
 * Whether an item is placed at a cross size of its own, however far its line is
 * squeezed, which is what a container's minimum has to count it at (SIG-911).
 *
 * That is every item the line does not stretch, except one whose cross size is a
 * percentage: that is read against the line's final size and so follows it down,
 * where the measure only ever sees it as `auto`. Where the container has several lines
 * the line is not squeezed to the container at all, so every item is held but that one
 * (SIG-944).
 *
 * @param item - The item.
 * @param axis - Which way the main axis runs.
 * @param containerAlign - The container's `align-items`.
 * @param severalLines - Whether the container wraps onto more than one line.
 * @returns Whether the item keeps its size when the line is squeezed.
 */
function heldAtOwnCross(
  item: Item,
  axis: Axis,
  containerAlign: Style['alignItems'],
  severalLines: boolean
): boolean {
  const length = axis.column ? item.style.width : item.style.height;
  return length.type !== 'percent' && (severalLines || !stretchesCross(item, axis, containerAlign));
}

/** Whether an item's cross size was asked for rather than derived. */
function crossIsDeclared(item: Item, axis: Axis): boolean {
  return declaresCross(item.style, axis);
}

/** `crossIsDeclared()`, asked of a style. */
function declaresCross(style: Style, axis: Axis): boolean {
  const length = axis.column ? style.width : style.height;
  return length.type !== 'auto' && length.type !== 'none';
}
