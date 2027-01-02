import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
import { n as Column, s as TableRow } from "./table-2c6c8b2a.mjs";
/** What a column may say about being sorted, on top of what `table()` reads. */
interface SelectRowColumn extends Column {
  /**
   * How two values of this column are ordered, for a column whose values are not
   * ordered the way `compareCells()` would order them: a version, a size with a
   * unit, a name in some locale. It is handed the values the rows hold rather than
   * the text drawn, and is never handed an empty one. A `TableCellView` is a
   * value here, handed over as the row holds it, so a view that carries what it
   * stands for -- `{ ...badgeView('FAIL'), rank: 2 }` -- can be ordered by that.
   */
  compare?: (a: unknown, b: unknown) => number;
  /**
   * Whether a digit sorts by this column. Defaults to `true`, except for a column
   * whose every cell is a `TableCellView` and which gives no `compare`: the default
   * order cannot read a view, so its digit would move nothing.
   */
  sortable?: boolean;
}
interface SelectRowOptions<R extends object = TableRow> extends PromptOptions, AccessibleOptions {
  /**
   * The columns, as for `table()`. Inferred from the first row's keys when not
   * given.
   */
  columns?: (SelectRowColumn | string)[];
  /** The columns between one column and the next. Defaults to 2. */
  gap?: number;
  /** Whether to draw the heading row. Defaults to `true` when any column has one. */
  head?: boolean;
  /**
   * How many body rows the table may take. Defaults to what the terminal has left
   * under the question and the heading. Named for the height rather than `rows`,
   * which is what the other list prompts call it, because here `rows` is the data
   * -- as it is for `table()`.
   */
  height?: number;
  /**
   * Which row starts under the cursor, by index into `rows`. Defaults to 0.
   */
  initial?: number;
  /**
   * Whether the cursor wraps from one end of the table to the other. Defaults to
   * `true`.
   */
  loop?: boolean;
  /** What to pick from, as objects or as arrays of cells. Never changed. */
  rows: readonly R[];
  /**
   * What is shown once answered, for a row whose cells joined with commas are too
   * long a line to leave behind. A `TableCellView` cell has no text to join, so
   * the default leaves it out; a row whose view is the point of it says so here.
   */
  short?: (row: R) => string;
  /**
   * An answer to start from: the row that is this one starts under the cursor,
   * and beats `initial`. The row itself, compared the way a `Map` compares keys --
   * so it is found when `rows` is the same objects it was answered from, and
   * dropped, leaving `initial` to decide, when it is not.
   */
  value?: R;
}
/**
 * Asks for a row of a table.
 *
 * Up and Down move the cursor, wrapping unless `loop: false`; Home and End go to
 * the first and last row and Page Up and Page Down a screen at a time. **Enter
 * answers** with the row exactly as it was passed in. **A digit sorts** by that
 * column, and pressing it again reverses the order, and a third time puts the rows
 * back as they came; the cursor stays on the row it was on, wherever that goes.
 * The heading stays on screen however far the rows scroll.
 *
 * @param opts - What to ask and what to pick from.
 * @returns The row the person chose.
 */
declare function selectRow<R extends object = TableRow>(opts: SelectRowOptions<R>): Promise<R>;
export { SelectRowOptions as n, selectRow as r, SelectRowColumn as t };