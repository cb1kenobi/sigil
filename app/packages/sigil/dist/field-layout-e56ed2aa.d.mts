/**
 * The field layout, in a module that imports no prompt (SIG-615).
 *
 * `layoutField()` and `offsetIn()` were written in `prompt.ts`, so the text area
 * -- which wraps and places its lines with exactly these two -- imported the whole
 * prompt stack to call them: `components/text-area` was 283,108 B over 45 modules
 * and `prompt` was 264,315 B over 41 when this was measured. `prompt.ts` re-exports every name it moved,
 * so none changed, and `number()`, `multiline()` and the text area all import the
 * module they actually want.
 *
 * `promptWindow()` and `PromptWindow` joined them with SIG-399: the single-line
 * field's window of a long value, which `text-field` drew through `prompt.ts` and
 * so loaded the prompt stack for. It is the same kind of thing -- a function of a
 * string, a caret and a width -- and `prompt.ts` still publishes both names.
 */
/**
 * What a multiline field claims is a coordinate -- a caret derived from an
 * offset, a goal column that survives a short row and a wide cluster -- and
 * those are functions of a string, an offset and a width. The screen model a
 * component test reads holds characters rather than styling, so asserting them
 * through it is asserting them through a keyhole: the cell under the caret holds
 * the same character whether or not a caret was drawn there. So the arithmetic
 * is asserted directly and the field is asserted through the screen, which is
 * the split `rowWindow()` and `thumbExtent()` already keep for the scroll box.
 *
 * `layoutField()`, `offsetIn()` and the shapes they trade in are in the barrel,
 * and each has this module's subpath: `number()` and the text area are registry
 * entries, an ejected copy imports only what is published, and both lay their
 * field out with exactly these two. That makes `FieldLayout` a promise to the app
 * that ejected it -- narrow, and made on purpose; see "Ejecting `number`, `date`
 * and the palette" in this directory's `AGENTS.md`.
 */
/** One cluster of a field's value, and where it was drawn. */
interface FieldCell {
  /** The cluster's offset in the value. */
  at: number;
  /** What is drawn for it, which is what a `text` would draw for it. */
  text: string;
  /** How many columns it takes. */
  width: number;
  /** The column it starts at. */
  x: number;
}
/** One row of a field, which is a row on screen rather than a line of the value. */
interface FieldRow {
  cells: FieldCell[];
  /** The offset the row begins at, which is where an empty row's caret goes. */
  start: number;
  /** The columns its cells take. */
  width: number;
}
/** A value laid out at a width, with the caret placed in it. */
interface FieldLayout {
  /** Where the caret is drawn, and the cluster it marks. */
  caret: {
    row: number;
    text: string;
    x: number;
  };
  rows: FieldRow[];
  /** The columns the field asks for: its widest row, plus the caret's own. */
  width: number;
}
/** What the two layers of a field read: the rows, the window, and the caret. */
interface FieldFrame {
  layout: FieldLayout;
  /**
   * The token each offset of the value was highlighted as, where it was. A cell
   * whose cluster starts at a highlighted offset is left to the layer for that
   * token rather than painted by the field, so whoever sets this draws those cells.
   */
  tokens?: readonly (string | undefined)[];
  /** The first row on screen, when the value is taller than the field. */
  top: number;
  /** How many of its rows are on screen. */
  visible: number;
}
/**
 * A value laid out as rows of cells, with the caret placed among them.
 *
 * **This is what the `raw` node buys and why the field is one.** A wrapping
 * field is the problem the single-line prompt scrolls sideways to avoid: there
 * is no inline layout, so the three pieces the caret splits a value into are
 * three flex items, and a wrapped first item leaves the other two beside its
 * *box* rather than after its last line. A `raw` is one node that measures like
 * a text and paints its own cells, so the value is wrapped once here and the
 * caret is a cell coordinate derived from the offset.
 *
 * **Soft wrap only.** The value keeps exactly the breaks the person typed, and a
 * row is where the field *drew* a break rather than anything in the value.
 *
 * **The caret marks the cluster at the cursor**, which is the single-line
 * field's own rule -- reverse video over a whole grapheme cluster -- and it is
 * what answers the end-of-a-row-versus-start-of-the-next question with no second
 * rule to remember: a cursor at a soft break is drawn at the start of the next
 * row, because that is where the cluster it names was placed. Past the last
 * cluster there is nothing to mark, so the caret is a column of its own.
 *
 * **Every cluster is placed, including the whitespace a break throws away.**
 * `wrap()` drops the trailing whitespace of a line and is right to -- a terminal
 * draws nothing for it. A field cannot: a space is an offset the caret has to be
 * able to sit on, so the gap stays on the row it ended. What that costs is one
 * declared divergence: whitespace that would land past the wrap column is placed
 * *at* it, so a run of several spaces at a break shares one column. They are all
 * blanks, so nothing on screen says so; what it buys is that the caret is always
 * inside the box, with no phantom row for an invisible character.
 *
 * **It wraps at one column less than the room**, which is the single-line
 * field's own rule said again: the caret always takes a column, whether it is on
 * a character or past the last one. The alternative is a caret at column
 * `width`, drawn on a row below the one it belongs to -- and then pressing End
 * on a full row makes the field a row taller, so a key that moved nothing
 * reflows everything under it.
 *
 * @param value - What has been typed, or the placeholder standing in for it.
 * @param cursor - Where the caret is, as an offset into it.
 * @param room - The columns the field has.
 * @returns The rows, the caret, and the width the field asks for.
 */
declare function layoutField(value: string, cursor: number, room: number): FieldLayout;
/**
 * The offset a vertical move lands on, given the column it is aiming for.
 *
 * **The goal is a display column rather than an offset**, which is the thing a
 * from-scratch textarea gets wrong: a remembered offset drifts left through a
 * short row, and an offset and a column stop being the same number the moment a
 * row holds a wide character. So Up-Up-Down comes back to the column it started
 * in, through a short row and through a row of CJK.
 *
 * The last cluster whose column is at or before the goal, which is where a caret
 * can be: aiming past the end of a row lands on its last position, and aiming at
 * the far half of a wide cluster lands on that cluster rather than between its
 * halves.
 *
 * @param layout - The value as it is drawn.
 * @param length - The value's length, for the one position no cluster owns.
 * @param row - The row to land on.
 * @param column - The column to aim for.
 * @returns The offset.
 */
declare function offsetIn(layout: FieldLayout, length: number, row: number, column: number): number;
/** What a field shows when what was typed is wider than the room for it. */
interface PromptWindow {
  /** The part before the caret. */
  before: string;
  /** The cluster the caret is on, empty past the end of the value. */
  under: string;
  /** The part after the caret. */
  after: string;
}
/**
 * The part of a value that is on screen, with the caret always in it.
 *
 * A canvas is a fixed number of columns and a field that runs past the edge is
 * clipped there, so a long answer scrolls sideways rather than being cut off --
 * which is what readline does and is the deliberate divergence from what this
 * used to do, where the string was written whole and the terminal wrapped it. A
 * wrapped field cannot work here for a reason worth writing down: there is no
 * inline layout, so the three pieces the caret splits the value into are three
 * flex items, and a wrapped first item leaves the other two beside its *box*
 * rather than after its last line.
 *
 * **The value is segmented once and walked outward from the caret (SIG-368).**
 * This used to drop one cluster at a time and measure what was left with
 * `stringWidth()` each time, so a draw was quadratic in the value's length and a
 * draw is every key: one 4,000-character CJK paste made each later keystroke
 * take a second and a half. Walking out from the caret and adding up each
 * cluster's width keeps the same clusters for the same reason -- the caret's
 * side first, then whatever room the before left for the after -- and a
 * differential test holds it to the old loop over random strings.
 *
 * @param value - What has been typed.
 * @param cursor - Where the caret is, as an offset into it.
 * @param width - How many columns there are.
 * @returns The three pieces, together no wider than `width`.
 */
declare function promptWindow(value: string, cursor: number, width: number): PromptWindow;
export { PromptWindow as a, promptWindow as c, FieldRow as i, FieldFrame as n, layoutField as o, FieldLayout as r, offsetIn as s, FieldCell as t };