import { t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
type Align = "left" | "right" | "center";
interface Column {
  /** How the cell is lined up. Defaults to `left`. */
  align?: Align;
  /** The heading. */
  header?: string;
  /** The widest the column may get before its cells are truncated. */
  maxWidth?: number;
  /** Which property of a row object this column shows. */
  key?: string;
}
interface TableOptions extends StyledOptions {
  /** The columns. Inferred from the first row's keys when not given. */
  columns?: (Column | string)[];
  /** The columns between one column and the next. Defaults to 2. */
  gap?: number;
  /** How far the whole table is indented. Defaults to 0. */
  indent?: number;
  /** Whether to print the header row. Defaults to true when any column has one. */
  head?: boolean;
}
/**
 * A cell that is already a tree, such as what `badgeView()` returns.
 *
 * A string cell is text: its escape sequences are removed whole by `formatLine()`
 * before the cell is measured and drawn (SIG-705), so a styled string put in one
 * draws as its plain words and the column is sized for them -- not for
 * `[31mx[39m`, which is what a `text` draws of one whose `ESC` byte alone was
 * dropped. A view is the one cell form that keeps its own styling, and its
 * `width` is what the column is measured with -- the table cannot ask a tree how wide it is without laying it out, which is the
 * work the declared widths exist to avoid.
 *
 * `selectRow()` takes one in a cell as well, since its cells are these. It is
 * built at whatever colour level it was asked for: neither passes its own down,
 * because a built tree cannot be rebuilt at another level without the function
 * that made it. A badge does not mind, since it holds both of its forms and the
 * renderer's level decides which is drawn.
 */
interface TableCellView {
  /** The cell's tree. */
  element: Element;
  /** How many columns it takes. */
  width: number;
}
/** A row, however it was given. */
type TableRow = readonly unknown[] | Record<string, unknown>;
/** A cell as the table holds it: what it draws, and how wide that is. */
interface TableCell {
  text: string;
  view?: TableCellView;
  width: number;
}
/**
 * What one cell holds, as the row gave it.
 *
 * Asked by anything that has to work with the value rather than with how it is
 * drawn -- a sort compares a number as a number, which its text cannot say.
 *
 * @param row - The row.
 * @param column - The column.
 * @param index - The column's place among the others, for a row given as an array.
 * @returns The value, which is `undefined` where the row has none.
 */
declare function tableValue(row: TableRow, column: Column, index: number): unknown;
/**
 * The columns a set of rows has, and the cells under them.
 *
 * @param rows - The rows.
 * @param opts - The declared columns, if there are any.
 * @returns The columns, their cells, and their headings.
 */
declare function tableCells(rows: readonly TableRow[], opts: TableOptions): {
  cells: TableCell[][];
  columns: Column[];
  headers: string[];
};
/**
 * One cell, from what it holds: a view is drawn as itself and measured by its
 * `width`, and anything else as one line of plain text -- `undefined` and `null` as
 * nothing at all, and an escape sequence in a string removed, since a cell that
 * should be coloured is a `TableCellView`.
 *
 * What `tableCells()` does to every value it reads, given a name so that the data
 * table, which reads its values one row at a time, builds a cell the same way.
 *
 * @param value - What the cell holds.
 * @returns The cell.
 */
declare function tableCell(value: unknown): TableCell;
/**
 * How many columns a digit key can reach to sort by: `1` to `9`.
 *
 * Beside `compareCells()` for the reason that is: `selectRow()` and `DataTable`
 * sort the same columns by the same keys, and the data table should not load a
 * prompt to know how many there are.
 */
declare const DIGIT_COLUMNS = 9;
/**
 * Orders two cell values, the way a column sorts when it does not say.
 *
 * Numbers, bigints, dates and booleans order by what they are, so `9` comes
 * before `10`. Anything else orders as the text it is, folded to lower case first
 * so `alpha` sorts before `Zeta`, and by code unit after that -- not by
 * `localeCompare()`, which needs ICU and is the lever a column's own `compare` is
 * for. A number comes before a text where a column holds both, and a value that
 * is empty comes after everything.
 *
 * Here rather than in `select-row.ts`, where it was written, because the data
 * table sorts the same columns and a table element should not load a prompt to
 * order its rows.
 *
 * @param a - One value.
 * @param b - The other.
 * @returns Negative where `a` comes first, positive where `b` does, and `0` where
 *   neither does.
 */
declare function compareCells(a: unknown, b: unknown): number;
/**
 * The order a sorted column runs in, as a comparator over the values its cells
 * hold: the column's own `compare` or `compareCells()`, flipped for descending.
 *
 * Two rules sit around the comparison, and they are why this is one function
 * that `selectRow()` and the data table both sort with rather than a line each.
 * **An empty value goes last whichever way the column runs**, because "no value"
 * has no place in an ascending order that reversing it would improve -- so a
 * column's own `compare` is never handed one. And **a view has no order of its
 * own**, so the default puts it with the empty values, where `String()` would
 * have filed every one under `[object Object]`; a column's own `compare` is
 * handed it, since whoever built the view knows what it stands for. Descending
 * flips the comparison and not the list, so with a stable sort rows that tie keep
 * the order they came in both ways.
 *
 * @param compare - The column's own order, if it has one.
 * @param descending - Whether the column runs from the largest down.
 * @returns A comparator for `Array.prototype.sort()`.
 */
declare function cellOrder(compare?: (a: unknown, b: unknown) => number, descending?: boolean): (a: unknown, b: unknown) => number;
/**
 * How wide each column comes out.
 *
 * The widest cell, the heading included, cut down to the column's `maxWidth`.
 * Measured in display columns rather than characters, so a CJK cell and an emoji
 * line up with everything else -- which is the same measurement the layout engine
 * takes, asked here because a *shared* column width is the one thing flexbox
 * cannot work out for itself: each row would size its own cells and no two rows
 * would agree.
 *
 * @param headers - The headings.
 * @param cells - The rows.
 * @param opts - `columns` is the declarations, and `head` is whether the heading row is shown.
 * @returns One width per column.
 */
declare function tableWidths(headers: string[], cells: TableCell[][], { columns, head }: {
  columns: Column[];
  head: boolean;
}): number[];
/**
 * One row of cells.
 *
 * Each cell is a `text` as wide as its column, which is what used to be
 * `padCell()`: a box the width of the column with the text aligned inside it is
 * the box model doing the padding, and the trailing blanks a left-aligned cell
 * leaves are dropped when the grid is read back as lines. `text-overflow` is what
 * used to be `truncateCell()`, and `white-space: nowrap` is what makes either
 * reachable -- a cell that wrapped would be a row two lines tall.
 *
 * @param values - The cells.
 * @param widths - The column widths.
 * @param columns - The declarations, for the alignment.
 * @param gap - The columns between one column and the next.
 * @param classes - What to put on each cell, for the heading row.
 * @returns The row.
 */
declare function tableRowView(values: TableCell[], widths: number[], columns: Column[], gap: number, classes: string): Element;
/**
 * Builds the element tree for a table.
 *
 * @param rows - The rows, as objects or as arrays of cells.
 * @param opts - The columns and the spacing.
 * @returns The tree, and how wide it wants to be.
 */
declare function tableView(rows: readonly TableRow[], opts?: TableOptions): {
  element: Element;
  width: number;
};
/**
 * Lays a list of rows out in aligned columns.
 *
 * No borders: a build tool's table sits in a log next to everything else it
 * printed, and rules around it are noise. Columns are sized to their widest
 * cell, measured in display columns so that CJK text and emoji line up.
 *
 * A facade over `tableView()`: the tree is laid out by the layout engine and
 * painted onto a grid of its own, and what comes back is the grid read as lines.
 * The column arithmetic that used to live here is the box model now -- the width
 * of a cell is a declared width, its alignment is `text-align`, and a cell too
 * wide for its column is cut by `text-overflow`.
 *
 * @param rows - The rows, as objects or as arrays of cells.
 * @param opts - The columns and the spacing.
 * @returns The table, with no trailing newline.
 */
declare function table(rows: readonly TableRow[], opts?: TableOptions): string;
export { TableCellView as a, cellOrder as c, tableCell as d, tableCells as f, tableWidths as g, tableView as h, TableCell as i, compareCells as l, tableValue as m, Column as n, TableOptions as o, tableRowView as p, DIGIT_COLUMNS as r, TableRow as s, Align as t, table as u };