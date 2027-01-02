import { a as Style, n as Color, o as StyleTable } from "./style-54b198e0.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { n as RgbaImage } from "./image-8f427ffc.mjs";
/**
 * A rectangle of cells, which is all a clip is.
 *
 * Four numbers of its own rather than the layout engine's `Box`: the canvas sits
 * below layout and does not know what a laid-out box is, and a type-only import
 * would still be this module pointing at that one. The shapes are identical and
 * that is a coincidence of arithmetic rather than a relationship.
 */
interface Clip {
  height: number;
  width: number;
  x: number;
  y: number;
}
/**
 * Where the hardware cursor should be, and what it should look like.
 *
 * A frame's request, held on the grid it was painted into: `clear()` takes it off,
 * so a frame that does not ask has no cursor and one that does has exactly one. A
 * backend reads it after the frame and puts the terminal's own cursor there.
 */
interface CursorPlacement {
  /** Whether it blinks. */
  blink: boolean;
  /** Its shape. */
  shape: "bar" | "block" | "underline";
  /** The column, in this grid's cells. */
  x: number;
  /** The row, in this grid's cells. */
  y: number;
}
/**
 * A grid of cells, addressed by row and column.
 *
 * A cell holds one grapheme cluster and a style index. A cluster two columns
 * wide -- most CJK, most emoji -- occupies its own cell and leaves a
 * **continuation** in the next one, so the grid stays addressable by column
 * even where the text is not. Without that marker there is no way to answer
 * "what is in column 40" for a screen containing a single wide character, and
 * every clip, overwrite, and diff would be off by one from there rightwards.
 *
 * Two parallel arrays rather than an array of cell objects: the diff compares a
 * style per cell, and an integer out of a typed array is the cheapest form that
 * comparison takes.
 *
 * Named `CellBuffer` rather than `Buffer` because the shorter name is Node's,
 * and a file that forgets the import gets a byte buffer and a deprecation
 * warning instead of a type error.
 */
/** What a cell holds when nothing has been painted into it. */
declare const BLANK = " ";
/**
 * How many cells a cluster occupies, which is one or two and never more.
 *
 * `graphemeWidth()` sums the widths of what a cluster contains, and a cluster
 * can contain more than two columns' worth -- a CJK character followed by a
 * spacing mark, two leading Hangul jamo. A cell grid has no third cell to put
 * that in: the cluster went into one cell, the cursor advanced by three, and the
 * cells in between were never drawn while still holding content nothing would
 * paint over. Two is the most a grid can represent, so two is what it gets.
 *
 * @param cluster - One grapheme cluster.
 * @returns Zero, one, or two.
 */
declare function cellWidth(cluster: string): number;
/** The right-hand half of a wide cluster. Never painted, never drawn. */
declare const CONTINUATION = "";
/**
 * A grid of cells holding a grapheme cluster and a style for each, with a clip that limits what
 * may be painted.
 */
declare class CellBuffer {
  #private;
  /** Where the hardware cursor was asked to be for this frame, if anything asked. */
  cursor: CursorPlacement | undefined;
  constructor(width: number, height: number);
  get width(): number;
  get height(): number;
  /**
   * Resizes, discarding what was there.
   *
   * Nothing is preserved on purpose. A resize means the layout is about to run
   * again at the new size and paint everything, and keeping stale cells would
   * only give the diff something wrong to compare against -- the frame that was
   * on screen described a terminal that no longer exists.
   *
   * @param width - The new width.
   * @param height - The new height.
   */
  resize(width: number, height: number): void;
  /**
   * Puts every cell back to a blank in the default style, and back to holding
   * nothing.
   *
   * The occupancy goes with the contents, which is the whole of what makes it
   * mean anything: a grid `paint()` has just cleared is one nothing has painted,
   * and a composite over it must let every layer through.
   */
  clear(): void;
  /**
   * Whether a coordinate is on the grid, and inside the clip if there is one.
   *
   * The clip is the grid's rather than the painter's because this is where a
   * wide cluster is refused its second cell: the rule that half a glyph is
   * worse than none was already written here for the grid's own right edge, and
   * a clip edge is the same edge one column in. Asking it anywhere else would be
   * the same rule said twice, and the two would come to disagree.
   *
   * A coordinate that is not a whole number is not on the grid, which is the
   * same answer and for the same reason as one past the edge: it names no cell.
   * Asked here because this is where the index arithmetic happens, and it was a
   * crash rather than a wrong answer -- `y * width + 0.5` is a fractional index,
   * `#chars[0.5]` is `undefined`, and `cellWidth(undefined)` throws out of
   * `graphemeWidth()` from three frames inside `put()`. `NaN` reached it the
   * same way, by failing every comparison below rather than by passing one, and
   * both ends of `Infinity` with it. Found by a `Layer` origin, which is the
   * first coordinate here a caller fills in as a plain field rather than getting
   * from a loop -- and the fix is one line for every caller rather than a
   * truncation in the one that found it, which is the rule the clip itself
   * already follows.
   *
   * @param x - The column.
   * @param y - The row.
   * @returns Whether it can be addressed.
   */
  inside(x: number, y: number): boolean;
  /**
   * Restricts what can be painted to a rectangle, and says what it was before.
   *
   * Nothing outside is written -- not refused loudly, simply not painted, which
   * is what `overflow: hidden` means and what every caller already handles,
   * since a cell off the grid has always answered the same way.
   *
   * @param box - The rectangle, or `undefined` for the whole grid.
   * @returns The clip that was in effect, so a caller can put it back.
   */
  clipTo(box: Clip | undefined): Clip | undefined;
  /**
   * The grapheme in a cell. An empty string means the cell is the right-hand
   * half of a wide cluster.
   *
   * @param x - The column.
   * @param y - The row.
   * @returns The grapheme, or a blank when off the grid.
   */
  charAt(x: number, y: number): string;
  /**
   * The style index of a cell.
   *
   * @param x - The column.
   * @param y - The row.
   * @returns The index, or the default style when off the grid.
   */
  styleAt(x: number, y: number): number;
  /**
   * Whether anything has been painted into a cell.
   *
   * A blank painted deliberately answers `true` and a blank nothing touched
   * answers `false`, which is the distinction a composite is built on and the
   * one `charAt()` cannot make. A cell off the grid or outside the clip holds
   * nothing by definition.
   *
   * @param x - The column.
   * @param y - The row.
   * @returns Whether a cell was painted.
   */
  occupiedAt(x: number, y: number): boolean;
  /**
   * The style a cell is drawn in, when the grid knows what its indices mean.
   *
   * A grid knows when it was bound to a table's view, which `canvas.snapshot()`
   * does. One that was not answers for the default style alone, since index `0`
   * is the default in every table there is, and `undefined` for anything else:
   * guessing would be reading another table's entry under this one's number.
   *
   * @param x - The column.
   * @param y - The row.
   * @returns The style, or `undefined` when the grid cannot say.
   */
  cellStyle(x: number, y: number): Style | undefined;
  /**
   * Says what this grid's style indices mean, from a `StyleTable.view()`.
   *
   * @param view - The table's view, or `undefined` to forget it.
   */
  bindStyles(view: readonly Style[] | undefined): void;
  /**
   * Paints one grapheme cluster.
   *
   * A zero-width cluster -- a lone combining mark, a variation selector -- is
   * refused rather than given a cell of its own. It has no column to occupy,
   * and `graphemes()` has already attached it to the cluster it modifies.
   *
   * @param x - The column.
   * @param y - The row.
   * @param cluster - One grapheme cluster.
   * @param styleIndex - The interned style.
   * @returns How many columns were consumed, which is `0` when nothing was
   * painted.
   */
  put(x: number, y: number, cluster: string, styleIndex: number): number;
  /**
   * Re-styles the cluster occupying a cell, leaving what it holds alone.
   *
   * The **cluster** rather than the cell, and that is the whole of why this is
   * the grid's rather than a caller's: `put()` writes one style index to both
   * halves of a wide cluster, and the diff draws the lead and skips the
   * continuation -- so a style written to one half alone is a style the terminal
   * is never told about, and the glyph comes out in the other half's. Reading it
   * from either half gives the same answer for the same reason, so a caller may
   * ask about whichever one it reached.
   *
   * What this is for is transient state over a frame somebody else painted: a
   * selection highlight is a reverse-video pass over cells the tree drew, and it
   * must not be able to change *what* they hold.
   *
   * Which is why it leaves the occupancy exactly as it found it. Whether a cell
   * holds anything is part of what it holds, so a re-style cannot create
   * content: highlighting a region nothing painted leaves it transparent, and in
   * a layer those cells go on letting what is underneath through. That is the
   * line that keeps the sentence above true.
   *
   * It is not reached over a layer either, and the reason is the opposite of
   * what this comment used to claim: a selection is painted *inside*
   * `canvas.paint()`'s callback, so it lands on the canvas's own grid **before**
   * the layers composite over it rather than after. A layer therefore overwrites
   * the highlight wherever it lands, which is the recorded decision -- a
   * selection belongs to the live tree and a layer is a photograph -- and
   * `restyle()` is never asked about a layer's cells at all. Found by a review
   * round reading this sentence against the frame.
   *
   * @param x - The column.
   * @param y - The row.
   * @param styleIndex - The interned style to leave the cluster in.
   */
  restyle(x: number, y: number, styleIndex: number): void;
  /**
   * Paints a string, cluster by cluster, stopping at the right edge.
   *
   * @param x - The starting column.
   * @param y - The row.
   * @param text - The text. Split into clusters, so combining marks and emoji
   * sequences stay whole.
   * @param styleIndex - The interned style.
   * @param over - The style to paint each cluster with, given the one already in
   * the cell it lands on. What `Painter.text()` passes to let a background show
   * through a glyph that has none of its own; `styleIndex` for every cluster if
   * omitted, which is what the grid itself means by a write.
   * @returns How far the cursor advanced from `x`, which is not the same as how
   * many cells were painted: a run starting left of the grid advances over the
   * columns it could not land in, so `x + returned` is where the next run goes
   * whichever edge clipped this one. It stops at the right edge, because nothing
   * can be painted past it.
   */
  write(x: number, y: number, text: string, styleIndex: number, over?: (below: number) => number): number;
  /**
   * Fills a rectangle with a grapheme, clipped to the grid.
   *
   * @param x - The left column.
   * @param y - The top row.
   * @param width - How many columns.
   * @param height - How many rows.
   * @param cluster - What to fill with. A wide cluster is laid two columns at
   * a time and the rectangle is left short rather than overrun when its width is
   * odd.
   * @param styleIndex - The interned style.
   */
  fill(x: number, y: number, width: number, height: number, cluster: string, styleIndex: number): void;
  /**
   * Copies another buffer's contents over this one, which is how a presented
   * frame becomes the thing the next frame is compared against.
   *
   * The occupancy travels with the contents, which is what makes a snapshot of
   * the presented frame usable as a layer: a copy that kept the characters and
   * lost which of them were painted would composite as a grid of transparent
   * blanks wherever the frame had nothing on it, and the whole point of taking
   * one is that it occludes exactly where the frame did.
   *
   * @param other - The buffer to copy from. A different size is taken on rather
   * than refused: this grid is rebuilt at the other's and holds its contents,
   * which is what `resize()` plus a copy would have come to. Said plainly
   * because the sentence here used to read "must be the same size" over a body
   * that reallocates -- true of both callers in the library, `present()` and
   * `snapshot()`, and not a constraint the method has.
   */
  copyFrom(other: CellBuffer): void;
  /**
   * The grid as lines of plain text, with no styling.
   *
   * For tests, and for anything that wants to know what a frame says rather
   * than how it looks. A continuation contributes nothing, so a wide cluster
   * appears once and the line reads the way it renders.
   *
   * @returns One string per row.
   */
  toLines(): string[];
  /**
   * The grid as one string, rows joined by newlines and trailing blanks
   * trimmed -- which is what a snapshot wants to read.
   *
   * @returns The text.
   */
  toString(): string;
}
/**
 * A painter over a buffer that takes styles as objects and interns them.
 *
 * The buffer deals in style indices because that is what makes it fast; a
 * caller deals in styles because that is what makes it writable. This is the
 * one place that converts.
 */
declare class Painter {
  #private;
  constructor(buffer: CellBuffer, styles: StyleTable);
  /**
   * Paints text.
   *
   * A glyph whose background is `DEFAULT_COLOR` keeps the background already in
   * the cell it lands on, which is what lets a box's colour show through the text
   * inside it: the box filled first, so the colour is in the grid by the time the
   * text arrives, and the grid is the one place that knows what is underneath.
   * Only the background is taken; the glyph's own foreground, attributes and link
   * stand. That is "the terminal's own" read as what it already means for a box,
   * where a default background paints nothing -- not a transparent colour, which
   * there is none of. `fill()` does not do this, because a fill *is* a background,
   * and painting one in the terminal's own colours is how a dialog hides what is
   * under it.
   *
   * @param x - The starting column.
   * @param y - The row.
   * @param text - What to paint.
   * @param style - How it looks. The terminal's own, if omitted.
   * @returns How many columns were consumed.
   */
  text(x: number, y: number, text: string, style?: Partial<Style>): number;
  /**
   * The background already in a cell, which is what something blending over it
   * has to know.
   *
   * The question `text()` asks of the grid for a glyph, asked out loud: an image
   * whose pixels are partly transparent has to mix each one with what is under
   * it, and the grid is the one place that knows -- a box filled first, a sibling
   * painted earlier, an absolutely placed panel, all without the element walk
   * having to agree with it. Read through the clip, so a cell nothing may paint
   * answers the terminal's own, which is also what a cell off the grid answers.
   *
   * @param x - The column.
   * @param y - The row.
   * @returns The background, or `DEFAULT_COLOR` where there is none to read.
   */
  backgroundAt(x: number, y: number): Color;
  /**
   * Whether a cell can be painted: on the grid, and inside the clip.
   *
   * What a caller painting one cell at a time asks *before* it builds a style,
   * because `text()` interns the style it is handed whether or not anything
   * lands. For a run of text that is one entry, and harmless. For `Pixels` it is
   * one per cell, and a picture taller than the screen or scrolled half out of a
   * pane interned a style for every cell nobody could see -- a new set each frame
   * after a sweep had dropped the last one, so the table grew past its trigger
   * and was swept on **every** frame, which is the cost the trigger exists to
   * keep off a frame that has nothing to reclaim.
   *
   * @param x - The column.
   * @param y - The row.
   * @returns Whether a write there would land.
   */
  inside(x: number, y: number): boolean;
  /**
   * Fills a rectangle.
   *
   * @param x - The left column.
   * @param y - The top row.
   * @param width - How many columns.
   * @param height - How many rows.
   * @param style - How it looks.
   * @param cluster - What to fill with. A blank, if omitted.
   */
  fill(x: number, y: number, width: number, height: number, style?: Partial<Style>, cluster?: string): void;
  /**
   * Re-styles a run of cells that have already been painted.
   *
   * A **style override at paint time**, which is what a selection highlight has
   * to be. The alternative is to write the highlight into the cells as though
   * something had painted it there, and then it survives into the next frame's
   * diff: a selection is transient state nobody drew, so it is recomputed from
   * the live selection every frame and `paint()`'s own `clear()` is what removes
   * the last one. Nothing here can change what a cell *holds*.
   *
   * A **run** rather than a rectangle, because the one rule this needs is about
   * a row. A wide cluster's two cells share a style index and `restyle()`
   * carries the change to both, so visiting the continuation after its lead
   * would apply the transform twice -- and a transform that inverts is not
   * idempotent, so a selected wide cluster came out *not* highlighted. A
   * continuation is therefore skipped unless it is the run's first cell, where
   * its lead sits outside the run and `restyle()` is what reaches it: a cluster
   * is highlighted as a whole from whichever half the selection touched.
   *
   * Which is why the transform is asked **once per cluster, at its lead**: a run
   * starting on a continuation is asked about the column one to the left, since
   * that is where the character is and is what every other reader of those cells
   * keys on.
   *
   * @param x - The first column.
   * @param y - The row.
   * @param length - How many columns.
   * @param transform - The style to leave a cell in, or `undefined` to leave it
   *   exactly as it is -- which is how a caller excludes a cell rather than
   *   having to split the run around it. Its `x` is the cluster's lead.
   */
  overlay(x: number, y: number, length: number, transform: (style: Style, x: number, y: number) => Partial<Style> | undefined): void;
  /**
   * Asks for the terminal's own cursor to be at a cell once this frame is on screen.
   *
   * One request holds per frame and the last one wins, which is what a focused
   * element asking is: there is one focus. A cell off the grid or outside the clip
   * is not asked for, so a view scrolled out of a panel does not leave a cursor
   * showing through the panel's edge. Nothing is painted, so a frame that asks and
   * one that does not draw the same cells.
   *
   * @param x - The column.
   * @param y - The row.
   * @param opts - The shape, a block by default, and whether it blinks, which it does not by default.
   */
  cursor(x: number, y: number, opts?: {
    blink?: boolean;
    shape?: "bar" | "block" | "underline";
  }): void;
  /**
   * Draws with everything outside a rectangle left alone.
   *
   * Intersected with whatever clip is already in effect rather than replacing
   * it, because a clipping box inside another one cannot paint where its parent
   * could not: nesting is what `overflow: hidden` on a panel inside a scrolling
   * pane means, and a clip that replaced would let the inner one paint back out
   * over the outer one's edge.
   *
   * @param box - The rectangle to draw inside.
   * @param draw - What to draw.
   */
  clip(box: Clip, draw: (painter: Painter) => void): void;
}
/**
 * What the canvas diff takes: the style table both grids were painted with, and whether to repaint
 * every cell.
 */
interface DiffOptions {
  /**
   * Ignore the previous frame and repaint every cell.
   *
   * What a resize needs: the grid that was on screen described a terminal that
   * no longer exists, so there is nothing to diff against and pretending
   * otherwise leaves fragments of the old layout behind.
   */
  full?: boolean;
  /** The styles both grids were painted with. */
  styles: StyleTable;
}
/** Where the cursor is left, so the caller can put it somewhere sensible. */
interface DiffResult {
  /**
   * The column, relative to the canvas's left edge, and never past the last
   * one. A terminal writing the final column does not advance the cursor past
   * it -- it sets a pending-wrap flag instead and stays put -- so reporting
   * `width` would name a column that does not exist and put any backend
   * computing a relative move one out.
   */
  /**
   * How many cells were drawn, which is the honest measure of a frame's cost.
   *
   * `output.length` is bytes and counts the cursor moves and the SGR
   * transitions along with the glyphs; this counts the cells a terminal was
   * asked to repaint. Here rather than worked out by a caller because this is
   * the loop that already walks them -- a second count over the same grid would
   * be a second answer to one question, and a count derived from the output
   * would have to parse it back.
   *
   * A wide cluster is **one** cell, because one glyph was written. The
   * continuation beside it is drawn by its lead and is never written on its own.
   */
  cells: number;
  column: number;
  /** The row, relative to the canvas's top edge. */
  row: number;
  /** The sequence that reconciles the two grids. Empty when nothing changed. */
  output: string;
  /**
   * Whether the last thing written was the final column of a row, leaving the
   * terminal's deferred wrap armed.
   *
   * It is cleared by any cursor movement, so a backend that repositions before
   * writing anything can ignore this. One that writes straight after -- a
   * newline, or the app's own output -- cannot: on a terminal that wraps
   * immediately rather than deferring, that write lands on the next row.
   */
  wrapPending: boolean;
}
/**
 * The sequence that turns `previous` into `next`.
 *
 * The cursor is assumed to start at the canvas's top-left, and is left wherever
 * the last run ended -- `DiffResult` says where that is.
 *
 * @param previous - What is on screen.
 * @param next - What should be.
 * @param opts - The style table, and whether to ignore the previous frame.
 * @returns The sequence and the final cursor position.
 */
declare function diffCells(previous: CellBuffer, next: CellBuffer, opts: DiffOptions): DiffResult;
/**
 * A source of randomness, in `[0, 1)`, and a seeded one to inject.
 *
 * Here rather than beside either of its callers because there are two of them
 * now and the rule `seeded()` was written under is that there is "one algorithm
 * in this repository rather than two". The decrypt component needs one so a run
 * reproduces; a mask generator needs one for the same reason and may not import
 * it from `src/components/`, since that is the direction the dependency already
 * runs -- a component imports the canvas. Shipping a second xorshift32 in
 * `src/canvas/` would be the thing that comment refuses.
 *
 * Both barrels re-export it, so `@ttylabs/sigil/components` and
 * `@ttylabs/sigil/canvas` each answer for the generator their own documentation
 * says is injectable, and a caller that wants a mask does not drag the component
 * stack in to get a seed.
 */
/**
 * A source of randomness, in `[0, 1)`.
 *
 * Injectable because it is what makes a run reproducible, and "run it and look"
 * is not a test. What a reader does with a value outside the range is the
 * reader's: this type promises a fraction and every caller here clamps rather
 * than trusting one.
 */
type Random = () => number;
/**
 * A seeded generator, so that a run reproduces.
 *
 * xorshift32, which is the generator the layout fuzzer and the signals stress
 * tests already use. It is shipped because a module whose documentation says the
 * randomness is injectable should carry the thing to inject: a demo that
 * reproduces and a test that asserts both want one, and reaching for a package
 * would break the rule that this runtime has no dependencies.
 *
 * **It cold-starts small, and that is worth knowing before seeding per
 * iteration.** The first draw is very nearly linear in the seed: measured,
 * `seeded(1)()` is 6.30e-5, `seeded(2)()` is 1.26e-4 and `seeded(240)()` is
 * 1.51e-2 -- so a loop that builds a fresh generator per round and reads a size
 * out of the first draw gets the same smallest size every round, for every seed
 * up to a couple of thousand. A fuzzer doing exactly that chose its grid width as
 * `1 + floor(random() * 7)` and got **1 for all 240 of its seeds**, which is a
 * grid too narrow to hold a wide cluster at all -- so the corpus contained none,
 * and it passed with the code it was checking deleted. One generator across the
 * loop is the shape to copy, which is what `test/layout/random.ts`'s caller
 * already does -- only its first tree is cold -- and a per-iteration seed wants a
 * handful of discarded draws.
 *
 * @param seed - Any integer. Zero is read as a fixed non-zero seed, because
 *   xorshift32 has no way out of it.
 * @returns The generator.
 */
declare function seeded(seed: number): Random;
/**
 * The largest value a field holds, and the threshold at which everything shows.
 *
 * 256 buckets rather than one value per cell, which is the whole reason the
 * field is a `Uint8Array`: a permutation of 1,920 distinct ranks does not fit in
 * a byte, and nothing wants 1,920 steps of a reveal. What a generator produces
 * is a cell's *position in the ramp*, scaled to the same 0-255 whatever the
 * rectangle's size -- so a caller ramping over thirty frames does the same
 * arithmetic for an 80x24 canvas and for a three-cell one.
 */
declare const MASK_MAX = 255;
/**
 * Which cells of a rectangle show, and how far through.
 *
 * The field is `readonly` and the threshold is not, because that is the split
 * the whole design rests on: generated once, ramped every frame.
 */
interface Mask {
  /** Rows. */
  readonly height: number;
  /**
   * How far through the reveal. A cell shows when its value is at most this, so
   * `-1` is nothing and `MASK_MAX` is everything.
   *
   * Mutable, and the one thing a frame loop writes. `maskThreshold()` is the
   * arithmetic that turns a fraction into one without the off-by-one at either
   * end.
   */
  threshold: number;
  /** One value per cell, in row order. */
  readonly values: Uint8Array;
  /** Columns. */
  readonly width: number;
}
/**
 * Whether a cell of a mask shows.
 *
 * A coordinate outside the field does not: a mask is a statement about its own
 * rectangle, and a cell it says nothing about is one the mask is not revealing.
 * That is the direction that cannot surprise anybody -- the other reading would
 * make a mask narrower than its layer silently reveal the whole right-hand side.
 *
 * @param mask - The field.
 * @param x - The column, relative to the mask's own top-left.
 * @param y - The row.
 * @returns Whether the cell is in.
 */
declare function masked(mask: Mask, x: number, y: number): boolean;
/**
 * The threshold that reveals a given fraction of a mask.
 *
 * Three lines, and it exists because both ends are off by one in a way every
 * caller gets wrong once. A cell shows at `<=`, so the threshold that reveals
 * *nothing* is `-1` rather than `0` -- a field always has cells at zero -- and
 * the one that reveals everything is `MASK_MAX`. `progress` is clamped rather
 * than trusted, which is the rule `unit()` already keeps for a generator's
 * answer: a `NaN` threshold compares false against every value, so a reveal
 * driven by one would show nothing for ever with nothing to say so.
 *
 * @param progress - How far through, `0` for nothing and `1` for all of it.
 * @returns The threshold.
 */
declare function maskThreshold(progress: number): number;
/**
 * A field every cell of which shows at once, which is what no mask means.
 *
 * Useful as the thing a caller reaches for when a layer should be whole: a
 * `Layer` with no mask composites entirely, so this is for the case where the
 * mask has to exist -- a slot in an array of them, a ramp that starts at the end
 * -- and it is cheaper to say than to generate.
 *
 * It is also the hook for a generator of a caller's own, which is why `values`
 * is `readonly` as a *field* rather than as a buffer: the array cannot be
 * swapped, and writing into it is how a field gets filled. Take one of these and
 * `values.set()` whatever a wipe, a spiral or a Bayer matrix comes to -- there is
 * nothing privileged about the four here beyond being the ones with callers.
 *
 * @param width - Columns.
 * @param height - Rows.
 * @returns The mask, at `threshold: MASK_MAX`.
 */
declare function openMask(width: number, height: number): Mask;
/**
 * A dissolve: every cell at its own moment, in a shuffled order.
 *
 * An even permutation of the ramp, shuffled -- so each step of the threshold
 * takes roughly the same number of cells and no region finishes before another.
 * Fisher-Yates over the ranks rather than a random value per cell, which is the
 * difference between a dissolve and a cloud: independent values clump, so a
 * random field at `threshold` 128 has visible patches still fully hidden while
 * others are gone.
 *
 * What it does *not* have is spatial evenness within a step. The cells revealed
 * between two thresholds are drawn from the whole rectangle uniformly, so at
 * terminal sizes -- where a step is a handful of cells out of two thousand --
 * they land in a visibly random scatter. `blueNoiseMask()` is what fixes that,
 * and costs a generation pass to do it.
 *
 * @param width - Columns.
 * @param height - Rows.
 * @param random - Randomness in `[0, 1)`. Defaults to `Math.random`.
 * @returns The mask, at `threshold: -1`.
 */
declare function dissolveMask(width: number, height: number, random?: Random): Mask;
/** Which edge a wipe starts from. */
type WipeDirection = "down" | "left" | "right" | "up";
/**
 * A wipe: a hard edge travelling across the rectangle.
 *
 * The same field with the position along one axis in place of a shuffle, which
 * is the thing that makes masks worth having as their own module rather than as
 * a dissolve helper on a layer. Every cell of a column (or a row) shares a value,
 * so the edge is a straight line and the reveal is a sweep.
 *
 * @param width - Columns.
 * @param height - Rows.
 * @param direction - Which edge it starts from. `'right'` means it travels
 *   rightwards, so the left-hand column goes first.
 * @returns The mask, at `threshold: -1`.
 */
declare function wipeMask(width: number, height: number, direction?: WipeDirection): Mask;
/** What `irisMask()` takes: where the iris opens from, and how many rows a column is worth. */
interface IrisOptions {
  /**
   * How many rows a column is worth, for the distance that decides the shape.
   *
   * A terminal cell is about twice as tall as it is wide, so a field built on
   * raw cell distance draws an ellipse twice as tall as it is round. Two is the
   * usual ratio and is what makes a circle look like one; a caller whose font
   * says otherwise says so.
   */
  aspect?: number;
  /** The column it opens from. The middle, if omitted. */
  x?: number;
  /** The row it opens from. The middle, if omitted. */
  y?: number;
}
/**
 * An iris: a circle opening out from a point.
 *
 * Distance from the center, scaled so the farthest corner lands on `MASK_MAX` --
 * which is what makes the reveal finish exactly when the threshold does, for a
 * center anywhere in the rectangle rather than only the middle.
 *
 * @param width - Columns.
 * @param height - Rows.
 * @param opts - The center and the cell aspect.
 * @returns The mask, at `threshold: -1`.
 */
declare function irisMask(width: number, height: number, opts?: IrisOptions): Mask;
/**
 * A dissolve whose every step is spatially even: blue noise.
 *
 * Void-and-cluster (Ulichney 1993). The field is built by repeatedly asking
 * which set cell is in the tightest cluster and which unset cell sits in the
 * largest void, and ranking them from the outside in -- so any prefix of the
 * ranking is a set of cells spread as evenly over the rectangle as that many
 * cells can be. Which is the whole difference from `dissolveMask()`: there a
 * step's cells are uniform over the rectangle *independently*, so they clump by
 * chance; here they cannot, because a cell that would clump is exactly the one
 * the algorithm ranks last.
 *
 * **It is generated once, on a tile, and every size is a window onto it.** The
 * algorithm is `O(cells^2)` -- every rank scans the whole energy field -- which
 * was measured at 5ms for 80x24, 97ms for 160x48, 475ms for 240x70 and 4.0s for
 * 400x120, so a full-screen dissolve on a large terminal froze for the length of
 * a second. The tile is 64x32 cells and **toroidal**, as the generator already
 * is, so it is seamless: a cell on its right edge has the same neighbours it
 * would have across the seam, and repeating it across any rectangle is the same
 * pattern as the tile had inside. Building it is about 7ms, once per process, on
 * the first call; after that a mask costs `O(cells)` whatever the size and
 * whatever its shape, because the ordering is a radix sort and not a
 * comparison sort.
 *
 * What the repeat costs is that the field is periodic: the same order recurs
 * every 64 columns and 32 rows. That is the accepted price, and it is a mild
 * one -- within one period the order is blue noise, so no step of the reveal
 * clumps, and the period is far enough apart that it reads as texture and not as
 * a grid.
 *
 * A mask is still an even ramp of 256 buckets, which is what a threshold
 * ramps over. Repeating tile ranks would leave several cells with one rank, so
 * the cells are ordered by tile rank and then by a hash of which copy of the
 * tile they sit in, and *that* order is what is scaled to `0`-`MASK_MAX`. So
 * each bucket takes the same number of cells, to within one, and at any threshold
 * two copies of the tile differ by at most one cell.
 *
 * @param width - Columns.
 * @param height - Rows.
 * @param random - Randomness in `[0, 1)`. It picks where the tile starts and how
 *   its copies are ordered among themselves. At or below the tile's size no rank
 *   repeats, so only the start matters and there are **2,048 distinct fields**:
 *   two seeds give the same one about one time in 2,048. Beyond it the order of
 *   the copies is a further 32 bits. Defaults to `Math.random`.
 * @returns The mask, at `threshold: -1`.
 */
declare function blueNoiseMask(width: number, height: number, random?: Random): Mask;
/**
 * A grid composited over the frame.
 *
 * Screen-sized or a sub-rect is the same object with a different buffer and a
 * different origin; there is no second shape for "a small layer".
 */
interface Layer {
  /** The grid. Its own size is the layer's size. */
  cells: CellBuffer;
  /**
   * Which of its cells show, or every occupied one when there is none.
   *
   * The mask's coordinates are the layer's own, not the canvas's: a mask is
   * generated for a rectangle and the layer is what says where that rectangle
   * went, so moving a layer does not invalidate its mask.
   */
  mask?: Mask;
  /** Where its left edge sits, relative to the canvas's. */
  x: number;
  /** Where its top edge sits. */
  y: number;
}
/** What a backend is asked to draw: the same callback `Canvas.paint()` takes. */
type Draw = (painter: Painter, canvas: Canvas) => void;
/**
 * Asks the terminal where the cursor is.
 *
 * Taken as an argument rather than done here, because one thing owns stdin: a
 * reply arrives interleaved with what the user is typing, so the asking is the
 * input router's and only the arithmetic is the backend's.
 *
 * @returns The one-based cursor position, or `undefined` from a terminal that did
 *   not answer.
 */
type CursorProbe = () => Promise<{
  column: number;
  row: number;
} | undefined>;
/** A canvas bound to a terminal, which owns how a frame reaches the screen. */
interface CanvasBackend {
  /** Whether this backend still holds the screen. */
  readonly active: boolean;
  /** The canvas being drawn. Paint it directly and call `present()`, or use `render()`. */
  readonly canvas: Canvas;
  /**
   * Leaves the last frame on screen and gives the screen back.
   *
   * Inline, that means the frame stays in the log with the cursor below it.
   * Full screen, there is nowhere for a frame to stay -- the alternate buffer
   * goes away with everything on it -- so this is `stop()` with the queued
   * writes flushed.
   */
  done(): void;
  readonly height: number;
  /**
   * Whether frames can be repainted at all.
   *
   * `false` for a pipe, a file, a CI log: there is no cursor to move and
   * nothing to repaint, so each frame that differs is written once as plain
   * text rather than animated in place.
   */
  readonly isLive: boolean;
  /**
   * Learns where the canvas sits on the screen, so a mouse report can be read.
   *
   * A mouse report is in **screen** coordinates and a canvas is a rect that does
   * not know where it sits, so somebody has to close the gap, and the two
   * backends answer differently. Full screen is free -- the canvas is the
   * alternate buffer, which starts at the origin. Inline knows how many rows it
   * reserved and not which screen rows those are, because the log above it moves,
   * so it asks: the probe's answer minus where the backend knows it left the
   * cursor is the origin.
   *
   * Called again whenever `origin` has gone back to `undefined`, which is the
   * same invalidation list the anchor already has -- a resize, a write above the
   * region, an eviction.
   *
   * @param probe - Asks the terminal for the cursor position.
   * @returns Whether the origin is now known. `false` from a terminal that did
   *   not answer, and from a canvas whose rows are not on screen yet.
   */
  locate(probe: CursorProbe): Promise<boolean>;
  /**
   * Where the canvas's top-left sits on screen, zero-based, if that is known.
   *
   * `undefined` until `locate()` has succeeded, and again after anything that
   * threw the anchor away.
   */
  readonly origin: {
    x: number;
    y: number;
  } | undefined;
  /**
   * Reconciles the screen with what is painted.
   *
   * @param opts - `full` repaints every cell rather than diffing.
   */
  present(opts?: {
    full?: boolean;
  }): void;
  /**
   * Paints a frame and puts it on screen.
   *
   * @param draw - Called with a painter over the canvas.
   */
  render(draw: Draw): void;
  /**
   * Resizes the canvas.
   *
   * Inline only, and it is the app's to call: how many rows the region needs is
   * a question about the content. A full-screen canvas is the size of the
   * screen and follows it by itself.
   *
   * @param width - The new width.
   * @param height - The new height.
   */
  resize(width: number, height: number): void;
  /** Erases what was drawn and gives the screen back, leaving nothing behind. */
  stop(): void;
  /** The terminal being drawn through, for anything that sizes itself to it. */
  readonly terminal: Terminal;
  /**
   * Translates a screen coordinate into a canvas one.
   *
   * Takes what a mouse report carries -- one-based, from the top-left of the
   * screen -- and answers in the canvas's own zero-based cells. It does **not**
   * ask whether the point is inside the canvas: a point outside it is a real
   * answer, which is what lets a drag that wandered off the region still be
   * reported to whatever the press landed on, and whether that matters is the
   * router's to decide rather than an arithmetic function's.
   *
   * @param column - The screen column, one-based.
   * @param row - The screen row, one-based.
   * @returns The canvas coordinate, or `undefined` while `origin` is unknown.
   */
  toCanvas(column: number, row: number): {
    x: number;
    y: number;
  } | undefined;
  readonly width: number;
  /**
   * Writes output that stays, rather than through the canvas.
   *
   * A `console.log()` while something is repainting lands wherever the cursor
   * happens to be, which is inside the frame. Inline, this clears the region,
   * writes above it, and repaints underneath. Full screen, there is no "above"
   * -- the alternate buffer has no scrollback -- so the line is held and
   * written to the main screen on the way out, which is where its reader is.
   *
   * @param text - The line to write. A trailing newline is added if missing.
   * @param to - Where it goes. Defaults to stdout; `'stderr'` is how `log` puts a
   *   status line above the frame without putting it in the output.
   */
  write(text: string, to?: "stderr"): void;
}
/**
 * What `createInlineCanvas()` takes: the terminal, and how many rows and columns the canvas
 * occupies.
 */
interface InlineCanvasOptions {
  /** How many rows the canvas occupies. Defaults to one. */
  height?: number;
  /** The terminal to draw through. Defaults to the process's. */
  terminal?: Terminal;
  /**
   * How many columns. Defaults to the terminal's width, and follows it.
   *
   * A canvas wider than the screen is one whose rows the terminal wraps, and a
   * wrapped row is an extra row the cursor arithmetic does not know about --
   * every erase and every move after it is off by as many rows as wrapped.
   */
  width?: number;
}
/** What `createFullscreenCanvas()` takes: the terminal to draw through. */
interface FullscreenCanvasOptions {
  /** The terminal to draw through. Defaults to the process's. */
  terminal?: Terminal;
}
/**
 * A canvas anchored to the last rows of the screen.
 *
 * @param opts - The size and the terminal.
 * @returns The backend.
 */
declare function createInlineCanvas(opts?: InlineCanvasOptions): CanvasBackend;
/**
 * Returns a backend that draws on the alternate screen, taking it at the first frame and giving it
 * back when it stops.
 */
declare function createFullscreenCanvas(opts?: FullscreenCanvasOptions): CanvasBackend;
/**
 * A backend that draws nowhere, for a run that was asked to be quiet.
 *
 * `mountLive()`'s one decision about whether anything may draw, made where bytes
 * are decided rather than in each component: what writes to a terminal is a
 * backend, so a quiet run is a backend that writes nothing. Nothing a component
 * draws can leak a byte past this, whatever it draws, which is a guarantee by
 * construction rather than by every built-in remembering to check.
 *
 * The *tree* is still built and its effects still run, and that is not waste --
 * it is what makes a quiet run work at all. `await decrypt(text)` is settled by
 * an effect created inside the build, so a mount that skipped the build would
 * never resolve it: measured, the promise hangs. What a component needs in order
 * to finish is to be told the level, which `resolveOutput()` answers as `quiet`
 * and every built-in already reads as "do not move" -- so a quiet component
 * takes the same path a piped one takes, and ends at once.
 *
 * What is load bearing here is that **no method writes through the terminal**,
 * and `render()` doing nothing is a cost saving on top of that rather than the
 * guarantee: a sabotage that made it paint into the 1x1 canvas changed no answer
 * at all, because nothing downstream of it writes either. So a quiet frame costs
 * a layout against one cell and no paint, and what stops the bytes is the
 * absence of a `terminal.write()` anywhere below. A real canvas is kept rather
 * than faked because the renderer reads `canvas.cells` and `canvas.stats`, and a
 * `Canvas` that lies about its own size is a worse thing to hand it than one row
 * of nothing.
 *
 * @param opts - The terminal, which is reported and never written to.
 * @returns The backend.
 */
declare function createSinkCanvas(opts?: {
  terminal?: Terminal;
}): CanvasBackend;
/** A cell, in the canvas's own zero-based coordinates. */
interface Cell {
  readonly x: number;
  readonly y: number;
}
/**
 * How the two cells are read.
 *
 * `linear` is a terminal's ordinary selection: from the anchor to the end of its
 * row, every row between, and the start of the focus's row up to it. `block` is
 * the rectangle they span, which is what copies one column of a two-pane layout
 * without the other -- the reason selection is not scoped to a clipping box.
 */
type SelectionMode = "block" | "linear";
/**
 * A selection over a canvas: where it was anchored, where it has been dragged to, and whether it
 * runs in lines or as a block.
 */
interface Selection {
  readonly anchor: Cell;
  readonly focus: Cell;
  readonly mode: SelectionMode;
}
/**
 * A selection over two cells.
 *
 * Inclusive of both ends, like a terminal's: an anchor and a focus on the same
 * cell is one cell selected rather than none. Which is why a plain click does
 * not make one -- a driver clears on the press and sets this on the first drag
 * report, so a click with no drag leaves nothing selected, exactly as a terminal
 * does.
 *
 * @param anchor - Where the selection started.
 * @param focus - Where it has got to. The anchor, if omitted.
 * @param mode - Linear, by default.
 * @returns The selection.
 */
declare function createSelection(anchor: Cell, focus?: Cell, mode?: SelectionMode): Selection;
/**
 * The style a selected cell is shown in.
 *
 * Reverse video, and **toggled rather than set**: a cell an app already drew
 * inverse comes out un-inverted when it is selected, which is what a terminal's
 * own selection does to one and is the only reading under which the highlight is
 * visible on every cell. Setting the bit would make a selection over an inverse
 * run invisible, which is the one case the highlight exists for.
 *
 * @param style - What the cell is painted in.
 * @returns What it should look like while selected.
 */
declare function selectedStyle(style: Style): Partial<Style>;
/** A rectangle of a picture, in its pixels. It may be fractional. */
interface ImageRect {
  height: number;
  width: number;
  x: number;
  y: number;
}
/**
 * Resamples a picture, or a rectangle of one, to a size, with a box filter.
 *
 * Every destination pixel is the average of the source pixels under it, each
 * weighted by how much of it is under it -- which at a large downscale is the
 * correct filter rather than merely a cheap one, and at an upscale degenerates
 * into the nearest pixel blended with its neighbour across a seam. Done in two
 * passes, across and then down, so a 1920x1080 photograph costs one read of
 * each source pixel rather than one per destination pixel it touches.
 *
 * **Averaged premultiplied.** A transparent pixel still has a colour in its
 * three bytes, usually black, and averaging those straight drags every edge of
 * a cut-out towards it -- the dark fringe round a resized logo. Weighting each
 * colour by its own alpha is what makes a pixel that is not there contribute
 * nothing but its transparency. What comes back is straight alpha again, which
 * is the shape that went in.
 *
 * @param image - The picture.
 * @param width - The width to resample to, in pixels.
 * @param height - The height to resample to, in pixels.
 * @param from - The rectangle of the picture to resample. All of it, if omitted;
 *   clamped to the picture where it reaches past an edge.
 * @returns A new picture of exactly `width` by `height`.
 * @throws A `TypeError` for a picture that is not an `RgbaImage`, which is
 *   `assertRgbaImage()`'s, and a `RangeError` for a size to resample to that is
 *   not a whole number of pixels.
 */
declare function resampleImage(image: RgbaImage, width: number, height: number, from?: ImageRect): RgbaImage;
/**
 * A grid of dots, two across and four down per cell, drawn in braille.
 *
 * Monochrome by construction: a braille cell is one character, so it carries one
 * foreground. That is the trade -- eight times the resolution for one colour per
 * cell -- and it is the right one for a plot, where the shape is the data.
 */
declare class Dots {
  #private;
  /**
   * @param width - Width in **cells**, not dots.
   * @param height - Height in **cells**, not dots.
   */
  constructor(width: number, height: number);
  /** Width in cells. */
  get width(): number;
  /** Height in cells. */
  get height(): number;
  /** Width in dots. */
  get dotWidth(): number;
  /** Height in dots. */
  get dotHeight(): number;
  /** Turns every dot off. */
  clear(): void;
  /**
   * Turns a dot on.
   *
   * Out of range is ignored rather than refused: a plot clips at its box, and
   * making every caller bounds-check before every point is how a plot ends up
   * with the check in the wrong place.
   *
   * @param x - Dot column.
   * @param y - Dot row.
   */
  set(x: number, y: number): void;
  /**
   * Turns a dot off.
   *
   * @param x - Dot column.
   * @param y - Dot row.
   */
  unset(x: number, y: number): void;
  /**
   * Whether a dot is on.
   *
   * @param x - Dot column.
   * @param y - Dot row.
   * @returns Whether it is set. Out of range is `false`.
   */
  get(x: number, y: number): boolean;
  /**
   * Draws a straight line of dots between two points.
   *
   * Bresenham, in integers, because a plot is mostly lines between samples and
   * the alternative is every caller writing this loop again.
   *
   * @param x0 - Start dot column.
   * @param y0 - Start dot row.
   * @param x1 - End dot column.
   * @param y1 - End dot row.
   */
  line(x0: number, y0: number, x1: number, y1: number): void;
  /**
   * The braille character for one cell.
   *
   * @param x - Cell column.
   * @param y - Cell row.
   * @returns The character, or `undefined` when no dot in it is set.
   */
  charAt(x: number, y: number): string | undefined;
  /**
   * Paints onto a canvas.
   *
   * A cell with no dots set is left alone rather than painted blank. The braille
   * blank is a real character that some fonts draw the dot frame for, and
   * leaving it out is what lets a plot sit on top of a background someone else
   * drew.
   *
   * @param painter - Where to paint.
   * @param x - The canvas column of this grid's left edge.
   * @param y - The canvas row of its top edge.
   * @param style - How the dots look.
   */
  blit(painter: Painter, x: number, y: number, style?: Partial<Style>): void;
}
/** How {@link Pixels.blit} draws. */
interface PixelsBlitOptions {
  /**
   * The colour level the picture is drawn at. Only `0` (or below) changes
   * anything: there is no colour to write, so the picture is drawn as **shapes**
   * with no colour of its own -- a pixel that is not `DEFAULT_COLOR` is on, one
   * that is is off, and a cell is `█`, `▀` or `▄` by which of its halves are on.
   * A shape keeps the background already under it, as any glyph `text()` writes
   * does. At every other level, `NaN` included, and when this is left out, each
   * half keeps its own colour as it always has. `Pixels` never quantizes: a caller at 256 or 16
   * colours sets colours it has already quantized, as `imageView()` does.
   */
  readonly colorLevel?: number;
}
/**
 * A grid of coloured pixels, one across and two down per cell.
 *
 * Each cell becomes an upper half block whose foreground is the top pixel and
 * whose background is the bottom one, so both halves keep their own colour. That
 * is half the vertical resolution braille gives and all of the colour, which is
 * the trade a picture wants. At colour level 0 there is no colour to keep, and
 * `blit()` draws which pixels are on instead -- see {@link PixelsBlitOptions}.
 */
declare class Pixels {
  #private;
  /**
   * @param width - Width in **cells**, which is also the width in pixels.
   * @param height - Height in **cells**, not pixels.
   */
  constructor(width: number, height: number);
  /** Width in cells, which is also the width in pixels. */
  get width(): number;
  /** Height in cells. */
  get height(): number;
  /** Height in pixels. */
  get pixelHeight(): number;
  /** Puts every pixel back to the terminal's own colour. */
  clear(): void;
  /**
   * Colours a pixel. Out of range is ignored, as it is for `Dots`.
   *
   * @param x - Pixel column.
   * @param y - Pixel row.
   * @param color - What colour.
   */
  set(x: number, y: number, color: Color): void;
  /**
   * A pixel's colour.
   *
   * @param x - Pixel column.
   * @param y - Pixel row.
   * @returns The colour, or the default when out of range.
   */
  get(x: number, y: number): Color;
  /**
   * Paints onto a canvas.
   *
   * A cell whose halves are both the terminal's own colour is skipped, for the
   * reason `Dots.blit` skips an empty cell: nothing was drawn there. That holds
   * at colour level 0 too, where a pixel that is off is the terminal's own
   * background beside a half block, and a cell with neither half on is left to
   * whatever is under it.
   *
   * @param painter - Where to paint.
   * @param x - The canvas column of this grid's left edge.
   * @param y - The canvas row of its top edge.
   * @param opts - The colour level, where `0` or below draws shapes rather than
   *   colours.
   */
  blit(painter: Painter, x: number, y: number, opts?: PixelsBlitOptions): void;
}
/** The size of a canvas, in cells. */
interface CanvasOptions {
  height: number;
  width: number;
}
/**
 * What the last frame cost, for anything reporting on the frame loop.
 *
 * Every number here is one the canvas already had: `present()` is handed the
 * diff's own count of the cells it drew and the sequence it built, and the style
 * table knows how big it is and how often it has been swept. So this is a read
 * rather than a measurement -- which is the whole reason a debug overlay can
 * have it for nothing.
 *
 * **It is the canvas's and not a subtree's.** A cell count cannot be attributed
 * to part of an element tree: the diff is over a grid, and by the time it runs
 * there is no tree left to ask which element painted a cell. So an overlay
 * reporting these is reporting on itself along with everything else, and the
 * exclusion a `FrameStats` makes is a claim about the tree-shaped numbers only.
 */
interface CanvasStats {
  /** How many bytes the last `present()` wrote. Zero when nothing changed. */
  bytes: number;
  /** How many cells it drew. */
  cells: number;
  /** How many styles are interned right now. */
  styles: number;
  /** How many times the table has been swept since the canvas was built. */
  sweeps: number;
}
/** A grid of cells that frames are painted into, and diffed against the one before. */
interface Canvas {
  /**
   * The grid the last frame was painted into, for reading.
   *
   * Exposed because a selection is text read back off the painted frame, and
   * `toString()` is the wrong shape for that: it trims and joins, where
   * extracting a region has to ask cell by cell and know which half of a wide
   * cluster it is looking at. It is the **back** buffer, which `paint()` clears,
   * fills and composites the layers over, so between frames it is what is on
   * screen -- the composite included, which is what a selection over a frame
   * mid-transition has to read.
   *
   * For reading rather than for painting. Nothing stops a caller writing to it
   * -- the grid is a class with public methods -- and what that costs is a frame
   * the next `paint()` wipes without the diff ever having been told, which is
   * the trap `present()` copying forward rather than swapping already records.
   * `paint()` is where drawing goes.
   */
  readonly cells: CellBuffer;
  /** Drops what was painted, leaving a grid of blanks to paint onto. */
  clear(): void;
  readonly height: number;
  /**
   * The grids composited over each frame, bottom first.
   *
   * Mutable, and the array `paint()` reads at the end of every frame: push a
   * layer and it is in front of what was drawn, splice it out and it is gone.
   * The last entry is on top, which is the reading document order already has
   * everywhere else here.
   *
   * **A layer is live for exactly as long as it is in this array**, and that is
   * not a style note -- it is what keeps its style indices meaning anything. The
   * sweep reads the live set off `front` *and* off every layer here, so a grid
   * that is not in it when a sweep runs is a grid whose indices moved underneath
   * it. Two shapes reach that, and both are a window of exactly one
   * `present()`: a layer taken out and put back, and a buffer painted or
   * snapshotted *before* the `present()` that pushes it. Push in the same breath
   * as the snapshot, which is what every transition does anyway, and park a
   * layer by leaving it in with its mask's threshold at `-1` -- which composites
   * nothing, because the mask already means "which cells show", so there is no
   * second mechanism for hiding one.
   */
  readonly layers: Layer[];
  /**
   * Paints a frame. The buffer is cleared first, because a frame describes the
   * whole canvas rather than a change to it -- leaving the last frame underneath
   * would make anything that shrank leave a tail behind.
   *
   * The layers are composited at the end, so `cells` and `toString()` report the
   * frame as it will be presented rather than the base somebody drew. A
   * threshold moved without a `paint()` therefore changes nothing: a frame is a
   * `paint()`, and the composite is a pass inside one.
   *
   * @param draw - Called with a painter over the back buffer.
   */
  paint(draw: (painter: Painter, canvas: Canvas) => void): void;
  /**
   * A painter over any grid, interning into this canvas's styles.
   *
   * Which is the one thing a caller building a layer cannot get from outside,
   * and the reason it is a method rather than a note. A cell holds a style
   * *index*, so a grid painted through a table of its own holds indices that
   * mean something else here: `{ fg: palette(1) }` interned as 1 in one table
   * and as 7 in another composites as whatever this canvas's 7 happens to be.
   * `snapshot()` is already correct because the canvas painted it; anything else
   * has to be painted through this.
   *
   * The table itself is deliberately not handed out. Only something that owns
   * both the table and every grid painted with it can say when a `compact()` is
   * safe, which is why nothing in `style.ts` calls one -- and a caller holding
   * the table could.
   *
   * @param cells - The grid, whose own size is the layer's size.
   * @returns A painter over it.
   */
  painter(cells: CellBuffer): Painter;
  /**
   * Reconciles the terminal with what was last painted.
   *
   * The cursor is assumed to be at the canvas's top-left when the returned
   * sequence is written, and the result says where it ends up.
   *
   * @param opts - `full` repaints every cell rather than diffing.
   * @returns The sequence to write, and the final cursor position.
   */
  present(opts?: {
    full?: boolean;
  }): DiffResult;
  /**
   * Resizes, discarding both frames.
   *
   * The next `present()` is a full repaint whatever it is asked for: the grid
   * that was on screen described a terminal that no longer exists, so there is
   * nothing meaningful to diff against.
   *
   * @param width - The new width.
   * @param height - The new height.
   */
  resize(width: number, height: number): void;
  /**
   * A copy of the frame that is on screen, to composite back over a later one.
   *
   * This is what makes layers worth having, and the only thing here that cannot
   * be done from outside. A dissolve can be faked inside the `paint()` callback
   * by painting conditionally -- but a transition needs the *previous* screen's
   * content, and by the time anybody wants one the state that produced it is
   * gone. `front` is exactly that snapshot and nothing else can reach it.
   *
   * The cheapest useful transition is three lines over this: snapshot, push it
   * as a layer with a mask, ramp the threshold down to `-1` across the frames
   * and then drop the layer. What the new frame paints shows through as the
   * snapshot gives way.
   *
   * ```js
   * const over = { cells: canvas.snapshot(), mask, x: 0, y: 0 };
   * canvas.layers.push(over);
   * // per frame
   * over.mask.threshold = maskThreshold(1 - progress);
   * canvas.paint(drawTheNewState);
   * ```
   *
   * A copy rather than the buffer itself, because `present()` writes into
   * `front` on every frame: handing the live one over would give a layer that
   * tracked the screen it is supposed to be a snapshot of, which composites as
   * a no-op.
   *
   * **Nothing presented is nothing on screen**, and that is what makes a
   * transition do the right thing into a pipe for free. A backend with no
   * terminal writes text and deliberately returns before `canvas.present()` --
   * `render()` does call `backend.present()`, and that is the method which skips
   * the diff rather than one nobody called -- there is
   * nothing to repaint -- so `front` stays blank, a layer over the snapshot has
   * no occupied cell to composite, and every frame of the ramp is the new state.
   * One line of log and the end state, from the same code that dissolves on a
   * terminal. That is the reduced-motion rule said one layer down: an animation
   * with no screen to play on is one that has already finished.
   *
   * The copy is bound to the style table's `view()`, so `cellStyle()` on it says
   * what each cell looks like without the table being handed out -- which is what
   * `@ttylabs/screenshot` reads. A copy kept off `layers` keeps a view that goes
   * on answering for the indices it holds, since a compaction builds a new list
   * rather than rewriting the old one; a copy pushed onto `layers` is remapped by
   * a sweep and rebound with it.
   *
   * @returns A new grid holding what was last presented.
   */
  snapshot(): CellBuffer;
  /**
   * What the last `present()` cost, and what the style table holds.
   *
   * A fresh object per read rather than a live one, so a caller that keeps a
   * snapshot keeps the numbers it read rather than a view of the next frame's.
   */
  readonly stats: CanvasStats;
  /** What the last painted frame says, as plain text. For tests. */
  toString(): string;
  readonly width: number;
}
/**
 * Builds a canvas.
 *
 * @param opts - The size.
 * @returns The canvas.
 */
declare function createCanvas(opts: CanvasOptions): Canvas;
export { irisMask as A, BLANK as B, Layer as C, WipeDirection as D, Mask as E, Random as F, Painter as G, CellBuffer as H, seeded as I, cellWidth as K, DiffOptions as L, masked as M, openMask as N, blueNoiseMask as O, wipeMask as P, DiffResult as R, createSinkCanvas as S, MASK_MAX as T, Clip as U, CONTINUATION as V, CursorPlacement as W, Draw as _, Dots as a, createFullscreenCanvas as b, ImageRect as c, Selection as d, SelectionMode as f, CursorProbe as g, CanvasBackend as h, createCanvas as i, maskThreshold as j, dissolveMask as k, resampleImage as l, selectedStyle as m, CanvasOptions as n, Pixels as o, createSelection as p, CanvasStats as r, PixelsBlitOptions as s, Canvas as t, Cell as u, FullscreenCanvasOptions as v, IrisOptions as w, createInlineCanvas as x, InlineCanvasOptions as y, diffCells as z };