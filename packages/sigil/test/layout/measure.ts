import type { Box, LayoutNode, LayoutResult } from '../../src/layout/index.js';
import type { Pieces } from './tree.js';

/**
 * The measure a layout change is judged by (SIG-910).
 *
 * `scripts/layout-measure.mjs` lays the fuzzer's trees out with two checkouts and
 * compares them by `collisions()`; this is what it counts, and the entry in
 * `src/layout/AGENTS.md` says why that is the defect.
 *
 * It has no runtime imports so that node can read it as it is, which is what lets
 * a script run it without a build of the tests -- the engine arrives as an
 * argument, and it is whichever checkout's `dist/` the script was pointed at. The
 * same is true of `random.ts` and `tree.ts`, and must stay true: a runtime
 * `import './helpers.js'` here fails under node's type stripping, which does not
 * rewrite a `.js` specifier to the `.ts` file behind it.
 */

/** The engine a sweep lays trees out with: one checkout's, and nothing of this one's. */
export interface Engine extends Pieces {
  layoutTree(node: LayoutNode, options: { height: number; width: number }): LayoutResult;
  borderCells(style: LayoutNode['style']): number;
  resolveLength(length: unknown, available: number | undefined): number | undefined;
}

/** What one layout comes to. */
export interface Tally {
  /**
   * Cells that two or more leaves occupy at once, which is the measure: each one is
   * content the painter draws over other content, whatever was meant.
   */
  collisions: number;
  /**
   * The cells every leaf takes between them, collisions counted each time. Not a
   * measure of anything and not judged: it is here so that a change cannot lower
   * `collisions` by shrinking what is drawn without somebody seeing the content go.
   */
  content: number;
}

/** A leaf's border box, less what a box above it clips: what the painter fills. */
type Cover = Box;

/** The part of `a` inside `b`, which has no area where they do not meet. */
function intersect(a: Box, b: Box | undefined): Box {
  if (b === undefined) {
    return a;
  }
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    x,
    y,
  };
}

/**
 * Whether the flow is answerable for where a box is.
 *
 * Absolute and fixed boxes are placed against a containing block, and a relative
 * one the insets moved is off the place the flow reserved for it. All three are
 * drawn over what is under them on purpose, so they are not charged against it --
 * the same line `checkInvariants()` draws, re-derived here rather than imported
 * for the reason in this file's docblock.
 */
function unplaced(node: LayoutResult, content: Box, engine: Engine): boolean {
  const { style } = node.node;
  if (style.position === 'absolute' || style.position === 'fixed') {
    return true;
  }
  if (style.position !== 'relative') {
    return false;
  }

  const left = engine.resolveLength(style.left, content.width);
  const right = engine.resolveLength(style.right, content.width);
  const top = engine.resolveLength(style.top, content.height);
  const bottom = engine.resolveLength(style.bottom, content.height);

  return (
    (left ?? (right === undefined ? 0 : -right)) !== 0 ||
    (top ?? (bottom === undefined ? 0 : -bottom)) !== 0
  );
}

/** The cells in `covers` that more than one of them takes. */
function shared(covers: readonly Cover[]): number {
  if (covers.length < 2) {
    return 0;
  }

  // a cell is a number, because a string key per cell is the difference between
  // a sweep that takes half a minute and one that takes five. Offset so that a
  // box a negative inset put left of the origin still has a key of its own
  const cells = new Map<number, number>();
  for (const { height, width, x, y } of covers) {
    for (let row = y; row < y + height; row++) {
      for (let column = x; column < x + width; column++) {
        const key = (row + 0x10000) * 0x20000 + (column + 0x10000);
        cells.set(key, (cells.get(key) ?? 0) + 1);
      }
    }
  }

  let count = 0;
  for (const seen of cells.values()) {
    if (seen > 1) {
      count++;
    }
  }
  return count;
}

/**
 * What one laid-out tree comes to.
 *
 * A **leaf** is a node with no children, the thing the painter puts content in,
 * and a collision is a cell two of them share anywhere in the tree -- cousins and
 * a parent's sibling's children included, which is what distinguishes it from the
 * sibling check in `checkInvariants()`. A node that is out of flow starts a group
 * of its own: its leaves are checked against each other and not against the flow
 * it floats over. A box with no area holds no cell, so it collides with nothing.
 *
 * @param result - The laid-out tree.
 * @param engine - The engine that laid it out, for `resolveLength()`.
 * @returns The tally.
 */
export function tally(result: LayoutResult, engine: Engine): Tally {
  const groups: Cover[][] = [];
  let content = 0;

  const walk = (node: LayoutResult, group: Cover[], clip: Box | undefined): void => {
    if (node.children.length === 0) {
      const cover = intersect(node.box, clip);
      group.push(cover);
      content += cover.width * cover.height;
      return;
    }

    // what `overflow` clips is the padding box, which is the border box less the
    // border and never the border itself
    let inside = clip;
    if (node.node.style.overflow !== 'visible') {
      const border = engine.borderCells(node.node.style);
      inside = intersect(
        {
          height: node.box.height - 2 * border,
          width: node.box.width - 2 * border,
          x: node.box.x + border,
          y: node.box.y + border,
        },
        clip
      );
    }

    for (const child of node.children) {
      if (unplaced(child, node.content, engine)) {
        const own: Cover[] = [];
        groups.push(own);
        walk(child, own, inside);
      } else {
        walk(child, group, inside);
      }
    }
  };

  const root: Cover[] = [];
  groups.push(root);
  walk(result, root, undefined);

  let collisions = 0;
  for (const group of groups) {
    collisions += shared(group);
  }
  return { collisions, content };
}

/** How two sweeps of the same layouts compare, base to head. */
export interface Comparison {
  /** Layouts the head has fewer collisions in. */
  better: number;
  /** Cells of collision the better ones lost. */
  cellsBetter: number;
  /** Cells of collision the worse ones gained. */
  cellsWorse: number;
  /** Layouts either engine threw on, left out of everything else. */
  failed: number;
  /** Layouts compared. */
  layouts: number;
  /** Collisions across every layout, base and head. */
  totals: { base: number; head: number };
  /** Layouts the head has more collisions in. */
  worse: number;
}

/**
 * Compares two sweeps layout by layout.
 *
 * Better or worse is the sign of the change in one layout's collisions, and it
 * is counted by layout and by cell because they answer different questions: the
 * first how often, the second how much. A change that is better in a thousand
 * layouts by a cell and worse in ten by a hundred is not a good change.
 *
 * @param base - Collisions per layout in the checkout compared against, `-1` where it threw.
 * @param head - The same layouts in the checkout being judged.
 * @returns The comparison.
 */
export function compare(base: ArrayLike<number>, head: ArrayLike<number>): Comparison {
  const out: Comparison = {
    better: 0,
    cellsBetter: 0,
    cellsWorse: 0,
    failed: 0,
    layouts: 0,
    totals: { base: 0, head: 0 },
    worse: 0,
  };

  for (let index = 0; index < base.length; index++) {
    if (base[index] < 0 || head[index] < 0) {
      out.failed++;
      continue;
    }
    out.layouts++;
    out.totals.base += base[index];
    out.totals.head += head[index];

    const change = head[index] - base[index];
    if (change < 0) {
      out.better++;
      out.cellsBetter -= change;
    } else if (change > 0) {
      out.worse++;
      out.cellsWorse += change;
    }
  }

  return out;
}
