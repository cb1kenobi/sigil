import { n as ElementProps, t as Element } from "./index-3696d4eb.mjs";
/** Which border row a label sits in. */
type BorderEdge = "bottom" | "top";
/** Where along a border a label sits. */
type BorderAlign = "center" | "left" | "right";
/**
 * A label as it is drawn: a space, the text cut to what fits, and a closing space.
 *
 * The text is cut with an ellipsis rather than clipped, so a reader can tell it
 * was.
 *
 * @param label - The label, already one line of plain text.
 * @param run - The cells it may take, spaces included.
 * @returns The label to draw, or `''` for a blank one or one with no room.
 */
declare function borderLabelText(label: string, run: number): string;
/** Where a label sits: one of the three alignments, or a cell offset along the border. */
interface BorderPlace {
  align?: BorderAlign;
  /** Cells from the first label cell (the third of the border), when `align` is not used. */
  offset?: number;
}
/**
 * The props that put a text on a border row.
 *
 * Both are the same declarations in the one place they are written. The three
 * alignments are insets -- `left`, `right`, or both with `text-align: center` --
 * and an `offset` is a `left` of one cell more, since the first label cell is the
 * one after the rule cell.
 *
 * @param edge - The row.
 * @param place - The alignment, or the offset.
 * @returns The props, with the ones this placement does not use set to `undefined`
 *   so that applying them to an element already placed elsewhere clears them.
 */
declare function borderLabelProps(edge: BorderEdge, place: BorderPlace): ElementProps;
/**
 * A label on a border, as an element.
 *
 * @param label - What to draw, already formatted by {@link borderLabelText}.
 * @param edge - The row.
 * @param place - Where along it.
 * @param className - The element's classes.
 * @returns The out-of-flow text.
 */
declare function borderLabel(label: string, edge: BorderEdge, place: BorderPlace, className: string): Element;
/** One label of a border, ready to draw. */
interface PlacedLabel {
  /** The cells from the first label cell, which {@link borderLabelProps} takes as `offset`. */
  offset: number;
  /** What to draw, or `''` for none. */
  text: string;
}
/** Both labels of one border row. */
interface BorderFit {
  /** The label at the right end. */
  end: PlacedLabel;
  /** The main label, which `align` places. */
  start: PlacedLabel;
}
/**
 * Lays one border row's labels out for a width.
 *
 * Each border is on its own: the top row's labels never affect the bottom row's.
 * Where there is not room, the right-hand label -- the annotation -- is dropped
 * first, then the main label is cut with an ellipsis, and at the extreme the
 * border is plain. The annotation sits at the right end. A right-aligned main
 * label packs against it rather than under it, and a centered one stays centered
 * and costs the annotation its place if the two would touch. One rule cell at
 * least separates them.
 *
 * An annotation with no main label is the only label there is and is cut rather
 * than dropped.
 *
 * @param width - The border box's width.
 * @param start - The main label, as `labelLine()` leaves it.
 * @param end - The annotation, likewise.
 * @param align - Where the main label sits.
 * @returns What to draw, and where.
 */
declare function fitBorder(width: number, start: string, end: string, align: BorderAlign): BorderFit;
export { PlacedLabel as a, borderLabelText as c, BorderPlace as i, fitBorder as l, BorderEdge as n, borderLabel as o, BorderFit as r, borderLabelProps as s, BorderAlign as t };