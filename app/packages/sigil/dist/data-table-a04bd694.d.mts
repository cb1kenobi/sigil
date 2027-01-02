import { q as DescribeOptions, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { a as Written } from "./control-08ac1fd1.mjs";
import { t as DescribeListViewOptions } from "./key-help-617fe9bd.mjs";
import { n as ListItems, t as ListControl } from "./list-view-e3b5a12a.mjs";
import { r as Paginator } from "./paginator-e0cc8544.mjs";
import { t as SelectRowColumn } from "./select-row-dc8b8c2d.mjs";
import { a as TableCellView, s as TableRow } from "./table-2c6c8b2a.mjs";
/**
 * A column: `selectRow()`'s, which is `table()`'s with a sort, and what an element
 * that is laid out again whenever the terminal changes needs to know about width.
 *
 * A column is named by its `key`, which is also the property of a row object it
 * reads, or by its place among the columns -- `'0'`, `'1'` -- where it has none.
 * That name is what a {@link DataTableSort} says it sorts by.
 */
interface DataTableColumn<T = TableRow> extends SelectRowColumn {
  /**
   * Whether the first sort by this column runs from the largest down, for a column
   * whose interesting end is the top: CPU, memory, a date. A second sort runs the
   * other way and a third clears it, as for every column. Defaults to `false`.
   */
  descendingFirst?: boolean;
  /**
   * What the cell draws, from the value it holds: a string, or a `TableCellView`
   * such as `badgeView()` returns. Defaults to the value itself -- a view drawn as
   * one, anything else as text. A string's escape sequences are removed whole, so
   * a style in it is dropped and it is drawn, and sized for, as plain text; a cell
   * that should be coloured returns a `TableCellView`. The sort reads the value
   * and never this, so a column can draw `1.2 GB` and order by the bytes.
   */
  format?: (value: unknown, row: T) => string | TableCellView;
  /**
   * How much of the room left over this column takes, against the other columns'
   * `grow`, once every column shown has its width. Defaults to `0`. A name or a
   * command line is the usual one: the column that has more to say the wider it is.
   */
  grow?: number;
  /**
   * The narrowest this column gives way to before any column is hidden. Defaults
   * to its width, so a column does not narrow unless it says it may.
   */
  minWidth?: number;
  /**
   * Which columns are hidden first when the table is too narrow for them all: the
   * lowest `priority`, and among equals the one furthest right. Defaults to `0`.
   * The first column kept is never hidden.
   */
  priority?: number;
  /**
   * What the cell holds, for a row the column cannot read by `key` -- a computed
   * value, a nested one. The sort orders by this. Defaults to the row's `key`
   * property, or its place in an array row.
   */
  value?: (row: T) => unknown;
  /**
   * The column's width, declared rather than measured. Left out, the column is as
   * wide as its heading and the widest cell it has held, up to `maxWidth`.
   * Declaring it is what a large or a fast-changing table wants: a measured column
   * formats every row whose `key` it has not met, and the rows in view.
   */
  width?: number;
}
/** What a table is sorted by: a column's name, and which way. */
interface DataTableSort {
  /** The column's `key`, or its place among the columns for one with no `key`. */
  column: string;
  /** From the largest down. Defaults to `false`. */
  descending?: boolean;
}
/** What a table reads its columns from: an array, or a `State` or a `Computed` of one. */
type DataTableColumns<T> = readonly (DataTableColumn<T> | string)[] | ListItems<DataTableColumn<T> | string>;
interface DataTableProps<T, K = T> {
  /** Draw the pointer, the marks and the sort arrow with ASCII only. */
  ascii?: boolean;
  /**
   * The columns, in the order they are drawn. A string is a column whose heading
   * and `key` are that string. A `State` or a `Computed` of them is followed, which
   * is how an app hides a column, adds one or changes a width: replace the array.
   */
  columns: DataTableColumns<T>;
  /**
   * The current row, as its key, or the state that holds it, never a `Computed`:
   * `ListView`'s `current`.
   */
  current?: Written<K> | State<K | undefined>;
  /** Whether a row is disabled: drawn muted and passed over, as in a list. */
  disabled?: (row: T) => boolean;
  /** What to show under the heading when there are no rows. Defaults to "Nothing to show". */
  empty?: string | (() => Element);
  /**
   * Whether the cursor follows its row when the rows re-sort or update. Defaults to
   * `false`: the cursor stays where it is on screen and takes whichever row is
   * there now, which is htop's default -- a table sorted by a live column re-sorts
   * every tick, and a highlight that moved with its row would jump each second.
   * `true` keeps it on the row's key wherever that row goes, `ListView`'s default,
   * and `'first'` puts it on the first row, for rows ranked as the user types.
   * A `State` can be toggled while the table is up, as htop's `F` does.
   */
  follow?: boolean | "first" | State<boolean> | State<boolean | "first">;
  /** The columns between one column and the next. Defaults to 2, as for `table()`. */
  gap?: number;
  /** Whether to draw the heading. Defaults to `true` when any column has one. */
  head?: boolean;
  /**
   * What identifies a row, which the cursor and the selection hold. Defaults to
   * the row itself, which is right for rows that are never replaced; rows fetched
   * again every second -- a process list -- want their own id here, or the cursor
   * loses its row on every update, and the table measures every one of them again.
   */
  key?: (row: T) => K;
  /** Whether more than one row can be selected, as in a list. */
  multiple?: boolean;
  /** Called with the current row's key and the row on Enter or a double-click. */
  onActivate?: (key: K, row: T) => void;
  /**
   * Called with the new sort after a click on a heading, a digit or the control's
   * `sortBy()` moved it -- including the click that clears it, which passes
   * `undefined`. It runs as the sort is written, before the next frame. Not called
   * for the sort the table started with, nor for a write the app made to a
   * `State` it passed as `sort`.
   */
  onSortChange?: (sort: DataTableSort | undefined) => void;
  /**
   * Shows the rows a page at a time, through what `createPaginator()` returned.
   * Every row is sorted and then the paginator's page of them is shown, so page two
   * carries on from page one; the app turns the page with the paginator's `next()`
   * and `previous()`, and `paginatorView(paginator.state)` draws where it is. The
   * table writes the paginator's `total`, as the rows come and go, and an app does
   * not. The selection is by key and outlives a page turn, so a row ticked on one
   * page is still ticked on the next; Ctrl-A ticks the rows on the page shown, and
   * unticks them where they all are, leaving the other pages' ticks alone. Column
   * widths are measured over every row the table meets, so a page turn moves no
   * column; a row it already holds that is replaced by a wider one is measured
   * once it is drawn, which is at most a flush late.
   */
  paginator?: Paginator;
  /** The host box's own props: a height, a border, a class. */
  props?: ElementPropsWithout<"onKey" | "onResize">;
  /**
   * The rows. An array is fixed; a `State` or a `Computed` is followed, keeping the
   * cursor and the selection on their keys and writing a replaced row's text into the
   * cells on screen (a row with a `TableCellView` is built again). Replace the array
   * to change it, and replace a row to change that row.
   */
  rows: readonly T[] | ListItems<T>;
  /**
   * Classes for a row's box, beside `is-current` and `is-selected`: `ListView`'s
   * `rowClass`. A role class colours the row across every column -- k9s's red for
   * a crashing pod is `(pod) => pod.status === 'CrashLoopBackOff' ? 'sigil-error' :
   * undefined` -- and an app's own class is reached as `.sigil-list-row.crashing`.
   * Read when the row is built or updated: again when its row object is replaced,
   * which is how a live table changes a row, and not when a signal it read changes.
   */
  rowClass?: (row: T) => string | readonly string[] | undefined;
  /** Whether to draw a scrollbar. Defaults to `true`. */
  scrollbar?: boolean;
  /** The selected rows, as keys, or the state that holds them: `ListView`'s `selected`. */
  selected?: Iterable<K> | State<ReadonlySet<K>>;
  /**
   * What the rows are sorted by, or the state that holds it: a value is where it
   * starts, a `State` is the state itself, which a click on a heading and a digit
   * write and an app may write. A `Computed` is refused, since a click could not
   * write it. Left out, the rows are in the order they came.
   */
  sort?: DataTableSort | State<DataTableSort | undefined>;
  /**
   * Follow the last row as rows are added, as `tail -f` does: `ListView`'s `tail`,
   * passed to the list the rows are drawn in. The last row is the last in the
   * sorted order, so a table of events sorted by time follows the newest. With a
   * `paginator`, it is the last row of the page shown.
   */
  tail?: boolean | State<boolean>;
  /** `j`, `k`, `g` and `G`, as in a list. */
  vim?: boolean;
}
/** What a component built on a table holds it by: the list's control, and the sort. */
interface DataTableControl<K> extends ListControl<K> {
  /** The list the rows are in, which is the element that takes the focus. */
  readonly list: Element;
  /**
   * Measures the columns again from every row and builds the rows in view again,
   * for rows changed in place. Rows replaced by new objects need no call.
   */
  refresh(): void;
  /** The names of the columns on screen, in order: what a narrow table kept. */
  shown(): readonly string[];
  /** What the rows are sorted by. */
  readonly sort: State<DataTableSort | undefined>;
  /**
   * Sorts by a column as a click on its heading does: the first time in its first
   * direction, the second the other way, and the third back to the order the rows
   * came in.
   *
   * @returns Whether the column sorts -- `false` for one that is `sortable: false`
   *   or is not a column.
   */
  sortBy(column: string): boolean;
}
/** Where a table's keys are described, which is the whole of what is asked of a router. */
interface DataTableDescriber {
  describe(keys: string, opts: DescribeOptions): () => void;
}
/**
 * Builds a data table.
 *
 * @param props - The rows, the columns, the sort, the selection, and the host's props.
 * @returns The host element. The list inside it takes the focus, and Tab reaches it.
 */
declare function DataTable<T, K = T>(props: DataTableProps<T, K>): Element;
/**
 * The control of a table: the list's -- `selection`, `scroll`, `reveal()`,
 * `rowElement()`, `activate()` -- and `list`, `sort`, `sortBy()`, `shown()` and `refresh()`.
 *
 * @param host - What `DataTable()` returned.
 * @returns The control, or `undefined` for an element no table built.
 */
declare function dataTableControl<K = unknown>(host: Element): DataTableControl<K> | undefined;
/**
 * Describes a table's keys to a router, for a key-help footer.
 *
 * The list's keys, as `describeListView()` describes them, and a digit for each
 * column on screen that sorts -- which a footer folds into one line, `1/2/3
 * sort`. The digits follow the columns: a column a narrow terminal hid has its
 * digit taken off, and put back when it returns, so the footer never names a
 * digit that does nothing. Options after the hosts say what Enter does, as
 * `describeListView()` takes them: `describeDataTable(input, table, { activate:
 * 'inspect' })`.
 *
 * @param router - What to describe the keys to.
 * @param tables - Hosts that `DataTable()` returned, optionally followed by
 *   `DescribeListViewOptions`, which apply to every one of them.
 * @returns Takes every description back off.
 */
declare function describeDataTable(router: DataTableDescriber, ...tables: readonly Element[] | readonly [...tables: Element[], options: DescribeListViewOptions]): () => void;
export { DataTableDescriber as a, dataTableControl as c, DataTableControl as i, describeDataTable as l, DataTableColumn as n, DataTableProps as o, DataTableColumns as r, DataTableSort as s, DataTable as t };