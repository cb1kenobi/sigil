import { Ct as Style, Mt as Length } from "./index-bff6fc29.mjs";
/**
 * What the layout engine needs from a node, and nothing more.
 *
 * Deliberately not the element tree (M2-66). Layout is the one layer in the
 * whole stack that can be tested with no terminal, no renderer, and no
 * reactivity -- lay out a tree, render it to a grid of characters, and read the
 * result as a picture -- and it keeps that property only if it does not know
 * what an element is. The element tree will satisfy this interface; so will a
 * literal in a test.
 */
interface LayoutNode {
  /**
   * Read-only, because nothing here writes them and an implementation whose
   * children are its own -- the element tree's are -- cannot hand out an array
   * anything may splice.
   */
  children?: readonly LayoutNode[];
  /**
   * How far this node's content is scrolled, for a box that clips.
   *
   * Read here rather than applied by whoever draws, because a scrolled child's
   * box has to *be* where it is drawn: everything above matches a box to an
   * element -- paint, and the hit testing input will want -- and a second offset
   * applied later would make `box` a position nothing is at. Only read on a box
   * whose `overflow` clips, since scrolling what is not clipped moves content
   * out from under nothing.
   */
  scroll?: {
    x: number;
    y: number;
  };
  /**
   * Measures content that is not laid out from children -- text, almost always.
   *
   * Called with the width available, because wrapping makes height a function
   * of width. Called at most a handful of times per node per pass, and the
   * caller is expected to cache: measuring is the most repeated expensive
   * operation in the stack.
   */
  measure?: (availableWidth: number) => Measurement;
  style: Style;
}
/** How much room a node's content wants: its width and height, and the least it can shrink to. */
interface Measurement {
  height: number;
  /** The widest the content can be, wrapping only where it must. */
  width: number;
  /**
   * The narrowest the content can be without overflowing -- the longest word,
   * for text. Flexbox needs both: `min-content` is the floor a shrinking item
   * cannot go below, and `max-content` is what it asks for.
   */
  minWidth?: number;
  /**
   * The shortest the content can be without losing any of itself.
   *
   * The column-axis twin of `minWidth`, and it has to exist for the same reason:
   * CSS's automatic minimum size applies to whichever axis is the main one, so a
   * column of text with no room was being crushed to a single row while the same
   * text in a row was correctly protected from shrinking past its longest word.
   */
  minHeight?: number;
}
/** Where a node ended up, in cells, relative to the canvas origin. */
interface Box {
  height: number;
  width: number;
  x: number;
  y: number;
}
/** A laid-out node: the box, the content area inside it, and its children. */
interface LayoutResult {
  /** The area inside padding and border, which is where children were placed. */
  content: Box;
  /** The border box, which is what `overflow` clips and what paint fills. */
  box: Box;
  children: LayoutResult[];
  node: LayoutNode;
}
/** How many cells a border takes on each edge. Always one, or none. */
declare function borderCells(style: Style): number;
/**
 * Resolves a length against what is available.
 *
 * A percentage of an unknown size is `auto`, which is what CSS does and what
 * keeps a column layout from resolving heights against nothing.
 *
 * @param length - The length to resolve.
 * @param available - The containing size, or `undefined` when it is not known.
 * @returns The number of cells, or `undefined` for `auto`.
 */
declare function resolveLength(length: Length, available: number | undefined): number | undefined;
/**
 * Clamps a size to its min and max, min winning where they conflict -- which is
 * the CSS rule and the one that keeps a box from collapsing below its content.
 *
 * @param value - The size to clamp.
 * @param min - The minimum, if any.
 * @param max - The maximum, if any.
 * @returns The clamped size, never negative.
 */
declare function clampSize(value: number, min: number | undefined, max: number | undefined): number;
/**
 * Distributes `total` cells across `weights` so that the parts are whole
 * numbers and add up to exactly `total`.
 *
 * The reason this is its own function: a layout that reshuffles its rounding
 * between frames shimmers, and one whose parts do not add up leaves a gap that
 * moves. Fractional remainders are carried forward left to right, so the same
 * weights always produce the same integers and the last part absorbs whatever
 * is left.
 *
 * @param total - The cells to hand out.
 * @param weights - How much each part asks for. Zero gets nothing.
 * @returns One whole number per weight, summing to `total`.
 */
declare function distributeCells(total: number, weights: number[]): number[];
/** What `layoutTree()` takes: the width available, and the height where there is a limit. */
interface LayoutOptions {
  /** The height available. `undefined` lets the tree be as tall as it needs. */
  height?: number;
  /** The width available. */
  width: number;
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
declare function layoutTree(root: LayoutNode, opts: LayoutOptions): LayoutResult;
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
declare function measureSubtree(node: LayoutNode, availableWidth: number, availableHeight?: number): Measurement;
export { LayoutNode as a, borderCells as c, resolveLength as d, Box as i, clampSize as l, layoutTree as n, LayoutResult as o, measureSubtree as r, Measurement as s, LayoutOptions as t, distributeCells as u };