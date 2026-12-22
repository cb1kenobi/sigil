import {
  deepTreeError,
  holdsWrappingColumn,
  layoutNode,
  type LayoutOptions,
  measure,
  type MeasureCache,
  type Measured,
  newCache,
  type NodeRecord,
  placeTree,
  readsHeight,
  readsPercentHeight,
  type Reached,
  type Records,
  type Reuse,
  shift,
} from './flex.js';
import { attachCount, type LayoutNode, type LayoutResult } from './node.js';

// -- incremental layout (SIG-771) -------------------------------------------------------------

/** Records that describe no layout yet. */
function newRecords(): Records {
  return { ambiguous: false, cold: false, most: 0, nodes: 0, pass: 0, table: new WeakMap() };
}

/**
 * What a layout keeps for the next one: the measurements, and where every node was placed.
 *
 * A layout that is asked again about a tree that changed in one place has nearly all of its
 * answers already -- a node's measure and placement are functions of its own subtree and of what
 * its parent handed it, so what a change can reach is the nodes **above** it until one whose
 * parent cannot tell, and everything else is what the last layout said. `relayoutTree()` finds
 * that node and lays out only beneath it. This is where it remembers.
 *
 * Opaque, and not part of the package's surface: the renderer owns one and the engine's public
 * entries do not take it (SIG-771).
 */
export class LayoutState {
  /** The measurements, which outlive the layout that took them for as long as nothing they read changed. */
  cache: MeasureCache;
  /** The tree and the size of the last whole layout, which a partial one is only valid against. */
  opts: LayoutOptions | undefined;
  records: Records;
  /** What the last `relayoutTree()` handed back as it was, which the walk that follows may skip. */
  reuse: Reuse | undefined;
  /** The root's result, which is what the placements' parents lead up to. */
  result: LayoutResult | undefined;
  root: LayoutNode | undefined;

  constructor() {
    this.records = newRecords();
    this.cache = newCache(this.records);
  }

  /** Forgets everything: the next layout is the whole tree, from nothing. */
  reset(): void {
    this.records = newRecords();
    this.cache = newCache(this.records);
    this.opts = undefined;
    this.result = undefined;
    this.reuse = undefined;
    this.root = undefined;
  }

  /** Records that a whole layout finished, and what it was of. */
  settle(root: LayoutNode, opts: LayoutOptions, result: LayoutResult): void {
    this.root = root;
    this.opts = { height: opts.height, width: opts.width };
    this.result = result;
  }

  /**
   * What the last layout placed for a node, if that is still where it is.
   *
   * @param node - The node.
   * @returns Its laid-out subtree, or `undefined` for a node that was not placed or was placed
   *   somewhere a later layout has since replaced.
   */
  resultOf(node: LayoutNode): LayoutResult | undefined {
    return currentRecord(this, node)?.result;
  }
}

/**
 * A change set is given up on where it makes more than one node in this many dirty, when it is
 * also more than `MOST_DIRTY` of them (SIG-1253): a layout from nothing is the cheaper one.
 *
 * What an incremental layout costs is not how many changes there are but how much of the tree
 * they reach, which is every node on the way up from each. Changes spread one to a row of a deep
 * tree reach nearly all of it with a count far under any share of it, and measured at 1.2 to
 * 1.7 times a layout from nothing. A flat tree of 27,000 nodes with 3,375 changes has 24% dirty
 * and was about twice as fast as one, and a deep one at 32% dirty was still a little faster
 * (43.9 ms against 53.3), so a third leaves both incremental.
 */
const DIRTY_SHARE = 3;

/** The dirty nodes below which a tree is never judged too dirty, whatever its size. */
const MOST_DIRTY = 64;

/** What a measure had answered for a node before a change, and the flags beside it. */
interface Snapshot {
  holds: boolean | undefined;
  measured: Measured[] | undefined;
  percents: boolean | undefined;
  reads: boolean | undefined;
}

/** What `relayoutTree()` laid out again. */
export interface Relayout {
  /** The root's result: the one it was, with the re-laid subtrees spliced in, or a new one. */
  result: LayoutResult;
  /**
   * The subtrees that are new, outermost only. The whole tree when the change reached the root;
   * everything outside them is the object it was.
   */
  starts: LayoutResult[];
  /** What was handed back, moved or not, for the walk to skip what was not moved. */
  reuse: Reuse;
}

/**
 * The node's record, if every one above it still leads to the root's current result.
 *
 * A record is a claim that a node sits at an index of its parent's result, and a layout that
 * placed the parent again, or left the node out, makes the claim false without touching it.
 * Asking up to the root is what says whether it is still true.
 *
 * @param state - The state.
 * @param node - The node.
 * @returns Its record, or `undefined`.
 */
function currentRecord(state: LayoutState, node: LayoutNode): NodeRecord | undefined {
  const own = state.records.table.get(node);
  for (let at = own; at; at = at.parent) {
    const { parent } = at;
    if (!parent) {
      return at.result === state.result ? own : undefined;
    }
    if (parent.result.children[at.index] !== at.result) {
      return undefined;
    }
  }
  return undefined;
}

/** Whether two measurements say the same thing, every field of them. */
function sameReached(a: Reached, b: Reached): boolean {
  return (
    a === b ||
    (a.width === b.width &&
      a.height === b.height &&
      a.minWidth === b.minWidth &&
      a.minHeight === b.minHeight &&
      a.escape === b.escape &&
      a.narrower === b.narrower)
  );
}

/** Forgets what a node measured, and the questions asked about what is beneath it. */
function drop(cache: MeasureCache, node: LayoutNode): void {
  cache.measured.delete(node);
  cache.reads.delete(node);
  cache.holds.delete(node);
  cache.percents.delete(node);
}

/** Forgets everything measured or placed of a subtree. */
function forget(cache: MeasureCache, node: LayoutNode): void {
  drop(cache, node);
  cache.records?.table.delete(node);
  for (const child of node.children ?? []) {
    forget(cache, child);
  }
}

/** Puts back what `drop()` took, for whatever has not been measured again since. */
function restore(cache: MeasureCache, node: LayoutNode, was: Snapshot): void {
  if (was.measured && !cache.measured.has(node)) {
    cache.measured.set(node, was.measured);
  }
  if (was.reads !== undefined && !cache.reads.has(node)) {
    cache.reads.set(node, was.reads);
  }
  if (was.holds !== undefined && !cache.holds.has(node)) {
    cache.holds.set(node, was.holds);
  }
  if (was.percents !== undefined && !cache.percents.has(node)) {
    cache.percents.set(node, was.percents);
  }
}

/**
 * Whether a node, measured again, tells its parent what it told it before.
 *
 * Everything a parent reads of a child is here: the measurement at each question it asked, the
 * three flags about what is beneath the child that decide how it is asked, and whether it has
 * children at all -- and the child's own style, which a caller that changed it does not ask
 * this about. Equal on all of them, the parent's placement is the one it already has.
 *
 * @param cache - The measurements, already dropped for this node and every one above it.
 * @param node - The node.
 * @param was - What it had answered.
 * @param record - Where it was placed, for whether it held children then.
 * @returns Whether its parent cannot tell.
 */
function tellsTheSame(
  cache: MeasureCache,
  node: LayoutNode,
  was: Snapshot | undefined,
  record: NodeRecord | undefined
): boolean {
  if (!was || !record) {
    return false;
  }
  if (record.result.children.length > 0 !== (node.children?.length ?? 0) > 0) {
    return false;
  }
  // a flag that was never asked had nothing built on it, so only the ones that were are held to
  if (was.reads !== undefined && readsHeight(node, cache) !== was.reads) {
    return false;
  }
  if (was.holds !== undefined && holdsWrappingColumn(node, cache) !== was.holds) {
    return false;
  }
  if (was.percents !== undefined && readsPercentHeight(node, cache) !== was.percents) {
    return false;
  }
  for (const entry of was.measured ?? []) {
    if (!sameReached(measure(node, entry.at, cache), entry.result)) {
      return false;
    }
  }
  return true;
}

/**
 * Lays out again only what a change can have reached, and says what that was (SIG-771).
 *
 * A change to a node is one of two kinds. **Its own style** changed, which its parent reads
 * directly -- a margin, a `flex-grow`, `display` -- so the parent is laid out again whatever the
 * node measures to. Or **what is inside it** changed: text, a child added, a scroll offset. The
 * parent reads that only through what the node measures to, so the node is measured again at
 * every question the parent asked it, and where the answers are the ones it gave, the parent's
 * placement stands and the node's own subtree is laid out again at the box it already had. Where
 * they differ, the parent is the node that changed, and the question is asked of it.
 *
 * Which is why a text edited to another of the same width, and a box with a declared size that
 * holds it, stop at the node itself: nothing above it can tell. Nothing about the box has to be
 * declared for that, and a declared size is not enough on its own -- an automatic minimum
 * is content-based, and a box that is `height: 5` around two rows reports `minHeight: 2`.
 *
 * Returns `undefined` where it cannot be trusted and the caller has to lay out the whole tree:
 * the state does not describe this tree at this size, or one node was placed twice in the
 * layout it holds (a record per node cannot say where), or a changed node has no way up.
 *
 * @param state - What the last layout kept.
 * @param root - The tree, which has to be the one the state was made from.
 * @param opts - The space available, which has to be the one the state was made at.
 * @param changes - Each changed node, and whether it is its own style that changed.
 * @param parentOf - A node's parent in the tree **now**, which a node does not know itself.
 * @returns What was laid out again, or `undefined`.
 */
export function relayoutTree(
  state: LayoutState,
  root: LayoutNode,
  opts: LayoutOptions,
  changes: ReadonlyMap<LayoutNode, boolean>,
  parentOf: (node: LayoutNode) => LayoutNode | undefined
): Relayout | undefined {
  state.reuse = undefined;
  if (
    state.root !== root ||
    !state.result ||
    !state.opts ||
    state.opts.width !== opts.width ||
    state.opts.height !== opts.height ||
    state.records.ambiguous ||
    currentRecord(state, root) === undefined
  ) {
    return undefined;
  }

  try {
    const done = relayout(state, root, opts, changes, parentOf);
    if (!done) {
      // what was half-dropped cannot be trusted by the next one
      state.reset();
    }
    return done;
  } catch (error) {
    state.reset();
    throw deepTreeError(error);
  }
}

function relayout(
  state: LayoutState,
  root: LayoutNode,
  opts: LayoutOptions,
  changes: ReadonlyMap<LayoutNode, boolean>,
  parentOf: (node: LayoutNode) => LayoutNode | undefined
): Relayout | undefined {
  const { cache, records } = state;
  const dirty = new Set<LayoutNode>();

  // 1. every node a change can reach forgets what it measured -- **all** of them before any is
  //    asked about, because measuring one above a change in another branch would otherwise be
  //    answered from the stale entries of a node that has not been dropped yet. What is dropped
  //    above the node the change stops at is put back at the end: it did not change, which is
  //    what stopping there says
  const snapshots = new Map<LayoutNode, Snapshot>();
  const loose = new Set<LayoutNode>();
  for (const node of changes.keys()) {
    const chain: LayoutNode[] = [];
    let top: LayoutNode | undefined = node;
    for (let at: LayoutNode | undefined = node; at; at = parentOf(at)) {
      chain.push(at);
      top = at;
    }
    for (const at of chain) {
      dirty.add(at);
      if (
        dirty.size > MOST_DIRTY &&
        dirty.size * DIRTY_SHARE > records.nodes &&
        records.nodes > 0
      ) {
        // too much of the tree for a part of it to be the cheaper layout: the caller lays it
        // out from nothing, which is what a state that has been half-dropped is given anyway
        return undefined;
      }
      // what was placed for a node that is not where it was placed is not a record of anything:
      // one left behind would be handed back the day the node was put back, whatever had been
      // done to it in between
      if (top !== root || currentRecord(state, at) === undefined) {
        records.table.delete(at);
      }
    }
    if (top !== root) {
      // taken out of the tree since it was marked: its parent was marked for that, and it is
      // laid out again if it is back, but what it measured is not to be believed either way
      drop(cache, node);
      loose.add(node);
      continue;
    }
    for (const at of chain) {
      if (!snapshots.has(at)) {
        snapshots.set(at, {
          holds: cache.holds.get(at),
          measured: cache.measured.get(at),
          percents: cache.percents.get(at),
          reads: cache.reads.get(at),
        });
        drop(cache, at);
      }
    }
  }

  // and what was put under a node that did not hold it before is forgotten with everything in it.
  // An element is not marked for what is done to it while it is out of a tree, so what was
  // measured or placed of it when it was last in one says nothing about it now
  for (const node of changes.keys()) {
    if (loose.has(node)) {
      continue;
    }
    const holder = records.table.get(node);
    for (const child of node.children ?? []) {
      const was = records.table.get(child);
      // not where it was placed: new, moved in, or put back after it was out of the tree --
      // when what was done to it is not marked anywhere, so what it measured is not to be believed.
      // Put back at the very index it left, before the parent was laid out again, is only told
      // apart by the attach count
      if (
        !was ||
        !holder ||
        was.parent !== holder ||
        holder.result.children[was.index] !== was.result ||
        was.attached !== attachCount(child)
      ) {
        forget(cache, child);
      }
    }
  }

  // 2. each change climbs to the first node its parent cannot tell has changed
  const processed = new Set<LayoutNode>();
  const starts = new Map<LayoutNode, NodeRecord>();
  let whole = false;
  for (const [node, styled] of changes) {
    if (loose.has(node)) {
      continue;
    }
    let at: LayoutNode = node;
    let forced = styled;
    for (;;) {
      if (at === root) {
        whole = true;
        break;
      }
      processed.add(at);
      const placed = currentRecord(state, at);
      if (!forced && placed && tellsTheSame(cache, at, snapshots.get(at), placed)) {
        starts.set(at, placed);
        break;
      }
      const next = parentOf(at);
      if (!next) {
        return undefined;
      }
      at = next;
      forced = false;
    }
    if (whole) {
      break;
    }
  }

  const put = (): void => {
    for (const [node, was] of snapshots) {
      if (!processed.has(node)) {
        restore(cache, node, was);
      }
    }
  };

  const reuse: Reuse = {
    count: 0,
    dirty,
    dx: 0,
    dy: 0,
    moved: new WeakSet(),
    reused: new WeakSet(),
  };
  cache.reuse = reuse;
  state.reuse = reuse;
  try {
    if (whole) {
      // nothing is put back: the climbs stopped when the first reached the root, so what the
      // others dropped is stale, and everything dropped is measured again where it is asked
      const result = placeTree(root, opts, state);
      return { result, reuse, starts: [result] };
    }
    return laidAgain(state, starts, parentOf, put, reuse);
  } finally {
    cache.reuse = undefined;
  }
}

/** Lays out again beneath each start, and splices what it made into what the others hold. */
function laidAgain(
  state: LayoutState,
  starts: ReadonlyMap<LayoutNode, NodeRecord>,
  parentOf: (node: LayoutNode) => LayoutNode | undefined,
  put: () => void,
  reuse: Reuse
): Relayout {
  const { cache, records } = state;
  // 3. and what is left is laid out again beneath each, at the box it had: the outermost only,
  //    since one that is inside another is laid out with it
  records.pass++;
  const out: LayoutResult[] = [];
  for (const [node, at] of starts) {
    let inside = false;
    for (let up = parentOf(node); up; up = parentOf(up)) {
      if (starts.has(up)) {
        inside = true;
        break;
      }
    }
    const { parent } = at;
    if (inside || !parent) {
      continue;
    }

    // the position it was **asked** for, which is not where it is: every ancestor that scrolled
    // moved the result after the fact, and putting it back where the scrolls leave it is what
    // laying out the whole tree would have done
    const dx = at.result.box.x - at.x;
    const dy = at.result.box.y - at.y;
    // read before the layout, which writes over this record
    const { index } = at;
    // and what is beneath it that was handed back stands where those scrolls put it already, so
    // the layout is told how far that is: a result is handed back where it stands there, and is
    // then not moved again (SIG-1253)
    reuse.dx = dx;
    reuse.dy = dy;
    const next = layoutNode(node, at.width, at.height, at.x, at.y, cache, at.frames, at.limit);
    reuse.dx = 0;
    reuse.dy = 0;
    if (dx !== 0 || dy !== 0) {
      shift(next, dx, dy, true, reuse.reused);
      reuse.moved.add(next);
    }
    const fresh = records.table.get(node);
    if (fresh) {
      fresh.parent = parent;
      fresh.index = index;
    }
    parent.result.children[index] = next;
    out.push(next);
  }
  put();
  return { result: state.result as LayoutResult, reuse, starts: out };
}
