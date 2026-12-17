/**
 * A data table: a list view whose rows have columns, a heading that sorts them,
 * and rows that can change every second without the selection moving.
 *
 * htop's process list, k9s's resource view and a database client's result grid.
 * `table()` prints, `tableView()` is static and `selectRow()` is a prompt; this is
 * the element.
 *
 * ```js
 * import { DataTable } from '@ttylabs/sigil/components/data-table';
 *
 * const procs = DataTable({
 *   rows: processes, // a State or a Computed is followed
 *   key: (p) => p.pid,
 *   columns: [
 *     { key: 'pid', header: 'PID', align: 'right' },
 *     { key: 'cpu', header: 'CPU%', align: 'right', descendingFirst: true },
 *     { key: 'name', header: 'NAME', grow: 1, minWidth: 8 },
 *   ],
 *   sort: { column: 'cpu', descending: true },
 *   props: { height: 20 },
 * });
 * ```
 *
 * It is built **on** `ListView` rather than beside it: the rows are a list's rows,
 * so the windowing, the cursor and the selection by key, and what happens to them
 * when the data changes, are the list's answers and not a second copy of them.
 * What the table adds is the heading, the order the rows are handed to the list
 * in, and the column widths. `AGENTS.md` has the reasons under "A data table".
 *
 * Handed a `paginator`, it shows the rows a page at a time: every row is sorted,
 * and then one page of them is handed to the list, so the order runs on from one
 * page to the next and a page is never sorted on its own.
 *
 * ```js
 * const pages = createPaginator({ perPage: 10 });
 * const projects = DataTable({ rows, columns, key: (p) => p.id, paginator: pages });
 * const where = paginatorView(pages.state, { style: 'numeric' });
 * ```
 */

import { box, type Element, type ElementPropsWithout } from '../element/index.js';
import { __ } from '../i18n/index.js';
import type { DescribeOptions, KeyEvent, MouseEvent } from '../input/index.js';
import { createEffect, onCleanup } from '../renderer/index.js';
import { Computed, State, untrack } from '../signals/index.js';
import { stringWidth } from '../width/index.js';
import { truncate } from '../wrap/index.js';
import { controlState, type Written } from './control.js';
import { type DescribeListViewOptions, describedHosts } from './key-help.js';
import {
  describeListView,
  type ListControl,
  listControl,
  type ListItems,
  listRowInset,
  ListView,
} from './list-view.js';
import { formatLine, unicodeSupported } from './note.js';
import { refuseOwnedHooks } from './owned-hooks.js';
import { pageBounds, type Paginator } from './paginator.js';
import { rowWindow } from './scroll-box.js';
import type { SelectRowColumn } from './select-row.js';
import {
  cellOrder,
  DIGIT_COLUMNS,
  type TableCell,
  tableCell,
  type TableCellView,
  type TableRow,
  tableRowView,
  tableValue,
  tableWidths,
} from './table.js';

/**
 * A column: `selectRow()`'s, which is `table()`'s with a sort, and what an element
 * that is laid out again whenever the terminal changes needs to know about width.
 *
 * A column is named by its `key`, which is also the property of a row object it
 * reads, or by its place among the columns -- `'0'`, `'1'` -- where it has none.
 * That name is what a {@link DataTableSort} says it sorts by.
 */
export interface DataTableColumn<T = TableRow> extends SelectRowColumn {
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
export interface DataTableSort {
  /** The column's `key`, or its place among the columns for one with no `key`. */
  column: string;
  /** From the largest down. Defaults to `false`. */
  descending?: boolean;
}

/** What a table reads its columns from: an array, or a `State` or a `Computed` of one. */
export type DataTableColumns<T> =
  | readonly (DataTableColumn<T> | string)[]
  | ListItems<DataTableColumn<T> | string>;

export interface DataTableProps<T, K = T> {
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
  follow?: boolean | 'first' | State<boolean> | State<boolean | 'first'>;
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
  props?: ElementPropsWithout<'onKey' | 'onResize'>;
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
export interface DataTableControl<K> extends ListControl<K> {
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
export interface DataTableDescriber {
  describe(keys: string, opts: DescribeOptions): () => void;
}

/** One column to fit: its width, how far it may narrow, its share of the rest, its rank. */
export interface FitColumn {
  /** Its share of the room left over. Defaults to 0. */
  grow?: number;
  /** The narrowest it gives way to before a column is hidden. */
  min: number;
  /** Lower is hidden first. Defaults to 0. */
  priority?: number;
  /** The width it wants. */
  width: number;
}

/** The marks on a sorted heading. */
const ARROWS = {
  ascii: { ascending: '^', descending: 'v' },
  unicode: { ascending: '▲', descending: '▼' },
} as const;

/**
 * Fits columns into a width: which are shown, and how wide each is.
 *
 * Three steps, in an order that is the decision. **Hide** first, but only while
 * even the columns' minimums do not fit: the lowest `priority` goes, and among
 * equals the one furthest right, and the last column standing is never hidden.
 * **Narrow** next, toward each column's `min`, one cell at a time from whichever
 * column has the most to give -- so two columns that may narrow give way evenly,
 * and the rightmost first where they tie. **Grow** last, handing what is left over
 * to the columns with a `grow`, in proportion, the remainder from the left.
 *
 * Exported because the arithmetic is worth asserting on its own, which is the
 * reason `rowWindow()` and `fitKeyHelp()` are.
 *
 * @param columns - The columns, in order.
 * @param room - The columns there are, or `Infinity` where nothing has said yet.
 * @param gap - The columns between one column and the next.
 * @returns Each column's width, or `undefined` for a column that is hidden.
 */
export function fitColumns(
  columns: readonly FitColumn[],
  room: number,
  gap: number
): (number | undefined)[] {
  const shown = columns.map((_, i) => i);
  const width = columns.map((column) => Math.max(0, Math.floor(column.width)));
  const min = columns.map((column, i) =>
    Math.min(width[i] as number, Math.max(0, Math.floor(column.min)))
  );
  const total = (of: readonly number[]): number =>
    shown.reduce((sum, i) => sum + (of[i] as number), 0) + gap * Math.max(0, shown.length - 1);

  if (!Number.isFinite(room)) {
    return width;
  }
  const space = Math.max(0, Math.floor(room));

  while (shown.length > 1 && total(min) > space) {
    // the lowest priority, and the one furthest right among equals
    let drop = 0;
    for (let at = 1; at < shown.length; at++) {
      const rank = columns[shown[at] as number]?.priority ?? 0;
      if (rank <= (columns[shown[drop] as number]?.priority ?? 0)) {
        drop = at;
      }
    }
    shown.splice(drop, 1);
  }

  let over = total(width) - space;
  while (over > 0) {
    let give = -1;
    for (const i of shown) {
      const slack = (width[i] as number) - (min[i] as number);
      if (slack > 0 && (give < 0 || slack >= (width[give] as number) - (min[give] as number))) {
        give = i;
      }
    }
    if (give < 0) {
      break;
    }
    width[give] = (width[give] as number) - 1;
    over--;
  }

  const spare = space - total(width);
  const growing = shown.filter((i) => (columns[i]?.grow ?? 0) > 0);
  const weight = growing.reduce((sum, i) => sum + (columns[i]?.grow ?? 0), 0);
  if (spare > 0 && weight > 0) {
    let left = spare;
    for (const i of growing) {
      const share = Math.floor((spare * (columns[i]?.grow ?? 0)) / weight);
      width[i] = (width[i] as number) + share;
      left -= share;
    }
    for (let n = 0; left > 0; n++, left--) {
      const i = growing[n % growing.length] as number;
      width[i] = (width[i] as number) + 1;
    }
  }

  return columns.map((_, i) => (shown.includes(i) ? width[i] : undefined));
}

/** A column as the table holds it. */
interface Spec<T> {
  column: DataTableColumn<T>;
  /** The heading as drawn, before an arrow. */
  heading: string;
  id: string;
  index: number;
  sortable: boolean;
}

/** Which columns are on screen, and how wide each is. */
interface Layout {
  shown: readonly number[];
  widths: readonly number[];
}

interface Model {
  control: DataTableControl<unknown>;
  /** Which digits sort, for the describer: one per sortable column on screen. */
  digits: State<readonly number[]>;
  list: Element;
}

/** Each table's control, keyed by the host `DataTable()` returned. */
const MODELS = new WeakMap<Element, Model>();

/**
 * Builds a data table.
 *
 * @param props - The rows, the columns, the sort, the selection, and the host's props.
 * @returns The host element. The list inside it takes the focus, and Tab reaches it.
 */
export function DataTable<T, K = T>(props: DataTableProps<T, K>): Element {
  refuseOwnedHooks('DataTable', props.props, ['onKey', 'onResize']);
  const isSource = (value: unknown): boolean =>
    Array.isArray(value) || typeof (value as { get?: unknown } | undefined)?.get === 'function';
  if (!isSource(props.rows)) {
    throw new TypeError(`Expected data table rows to be an array, a State or a Computed`);
  }
  if (!isSource(props.columns)) {
    throw new TypeError(`Expected data table columns to be an array, a State or a Computed`);
  }
  for (const name of ['disabled', 'key', 'onActivate', 'onSortChange', 'rowClass'] as const) {
    if (props[name] !== undefined && typeof props[name] !== 'function') {
      throw new TypeError(`Expected data table ${name} to be a function`);
    }
  }
  const pager = props.paginator;
  if (
    pager !== undefined &&
    !(['page', 'perPage', 'total'] as const).every(
      (name) => typeof (pager as Partial<Paginator> | null)?.state?.[name]?.get === 'function'
    )
  ) {
    throw new TypeError(`Expected data table paginator to be what createPaginator() returns`);
  }

  const readRows = (): readonly T[] =>
    Array.isArray(props.rows) ? props.rows : (props.rows as ListItems<T>).get();
  const readColumns = (): readonly (DataTableColumn<T> | string)[] =>
    Array.isArray(props.columns)
      ? props.columns
      : (props.columns as ListItems<DataTableColumn<T> | string>).get();
  const gap = props.gap === undefined ? 2 : Math.max(0, Math.floor(props.gap));
  const ascii = props.ascii ?? !unicodeSupported();
  const arrows = ascii ? ARROWS.ascii : ARROWS.unicode;
  const multiple = props.multiple === true;
  const inset = listRowInset({ ascii, multiple });
  const gutter = props.scrollbar === false ? 0 : 1;

  const specs = new Computed<readonly Spec<T>[]>(() => {
    const seen = new Set<string>();
    return readColumns().map((given, index) => {
      const column: DataTableColumn<T> =
        typeof given === 'string' ? { header: given, key: given } : given;
      for (const name of ['compare', 'format', 'value'] as const) {
        if (column[name] !== undefined && typeof column[name] !== 'function') {
          throw new TypeError(`Expected data table column ${name} to be a function`);
        }
      }
      const id = column.key ?? String(index);
      if (seen.has(id)) {
        throw new TypeError(
          `Expected every data table column to have a name of its own: ${id} is used twice`
        );
      }
      seen.add(id);
      return {
        column,
        heading: formatLine(String, column.header ?? ''),
        id,
        index,
        sortable: column.sortable ?? true,
      };
    });
  });
  // a source holds every sink that read it until the sink lets go, so a table that
  // did not would stay reachable, with its element tree, from a long-lived State of
  // rows or columns for as long as that State lived. A release rather than a
  // destruction: reading a Computed again links it again, which is why what asks
  // after the table is gone -- a key, a call on the control -- is handed what it
  // last read instead (SIG-530)
  let disposed = false;
  let lastSpecs: readonly Spec<T>[] = [];
  const readSpecs = (): readonly Spec<T>[] => (disposed ? lastSpecs : (lastSpecs = specs.get()));

  const headOf = (list: readonly Spec<T>[]): boolean =>
    props.head ?? list.some((spec) => spec.column.header !== undefined);

  const sort = controlState<DataTableSort | undefined>(
    props.sort,
    `Expected data table sort to be a sort or a State, not a Computed, since the table writes it`
  );
  const initial = untrack(() => sort.get());
  if (
    initial !== undefined &&
    !untrack(() => readSpecs()).some((spec) => spec.id === initial.column)
  ) {
    throw new TypeError(
      `Expected data table sort to name a column: ${String(initial.column)} is not one`
    );
  }

  const valueOf = (row: T, spec: Spec<T>): unknown =>
    spec.column.value
      ? spec.column.value(row)
      : tableValue(row as unknown as TableRow, spec.column, spec.index);
  const cellOf = (row: T, spec: Spec<T>): TableCell => {
    const value = valueOf(row, spec);
    return tableCell(spec.column.format ? spec.column.format(value, row) : value);
  };

  // -- the order the rows are handed to the list in ------------------------------

  const sorted = new Computed<readonly T[]>(() => {
    const all = readRows();
    const by = sort.get();
    const spec = by === undefined ? undefined : readSpecs().find((s) => s.id === by.column);
    if (spec === undefined || !spec.sortable) {
      return all;
    }
    const order = cellOrder(spec.column.compare, by?.descending === true);
    // each value read once rather than once per comparison, and the sort is
    // stable, so rows that tie keep the order the app handed them in -- which is
    // what stops two processes at 0.0% trading places every second
    return all
      .map((row) => ({ row, value: valueOf(row, spec) }))
      .sort((a, b) => order(a.value, b.value))
      .map((entry) => entry.row);
  });

  // -- the page of them the list is handed -----------------------------------------

  // every row is sorted first and the page cut from that, so the order runs on from
  // one page to the next. The bounds are worked out over the rows as they are now
  // rather than over the paginator's `total`, which the effect below writes a step
  // later: a shorter list must not show a page cut by the length it used to have
  const paged =
    pager === undefined
      ? sorted
      : new Computed<readonly T[]>(() => {
          const all = sorted.get();
          const { end, start } = pageBounds(
            pager.state.page.get(),
            pager.state.perPage.get(),
            all.length
          );
          return start === 0 && end === all.length ? all : all.slice(start, end);
        });
  if (pager !== undefined) {
    // the table knows how many rows there are and the app does not, so the table
    // writes it -- which keeps the indicator, `onLastPage` and a stored page past
    // the end in step with the rows, through the paginator's own clamping
    createEffect(() => {
      const total = readRows().length;
      untrack(() => {
        pager.total = total;
      });
    });
  }
  let lastShown: readonly T[] = [];
  /** What the list reads its items through, so a key after the table is gone relinks nothing. */
  const shownRows: ListItems<T> = {
    get: () => (disposed ? lastShown : (lastShown = paged.get())),
  };
  onCleanup(() => {
    disposed = true;
    specs.dispose();
    sorted.dispose();
    if (paged !== sorted) {
      paged.dispose();
    }
  });

  // -- the widths ------------------------------------------------------------------

  /** The columns the widths were measured for; a new set starts again. */
  let measuredFor: readonly Spec<T>[] | undefined;
  /** Each column's widest, heading included: only ever grows. */
  let widest: number[] = [];
  /**
   * The keys of the rows the last update held, so an update measures a row it has
   * not met before and a row in view, and no other: a live table replaces every
   * row object on every reading, and the row's key is what says it is the same row.
   */
  let known = new Set<unknown>();
  const keyOf = props.key ?? ((row: T) => row as unknown as K);
  /** The columns the layout last had room for, in cells; `Infinity` before one. */
  let room = Number.POSITIVE_INFINITY;
  let layout: Layout = { shown: [], widths: [] };
  /** The list, once it is built: the first layout is worked out before it is. */
  let built: ListControl<K> | undefined;
  const digits = new State<readonly number[]>([]);

  /**
   * Written when a row is drawn wider than its column was measured for, which is
   * what `measure()` could not know: it reads the view before the list has moved it.
   */
  const grew = new State(0);
  /**
   * Holds what a drawn row says about the widths: a measured column's cell wider
   * than the widest it has held is the new widest, and the next flush lays out again.
   * The one measurement that is of what is drawn, so it is right after any scroll,
   * re-sort or page turn, and it costs no formatting because the row has just been
   * asked for its cells.
   */
  const noteWidths = (columns: readonly Spec<T>[], cells: readonly TableCell[]): void => {
    for (const [n, spec] of columns.entries()) {
      const at = layout.shown[n] as number;
      if (spec.column.width !== undefined) {
        continue;
      }
      // held capped, as `measure()` holds it: a cell past `maxWidth` changes nothing,
      // and writing for it would lay out again for no width at all
      const { maxWidth } = spec.column;
      const width = (cells[n] as TableCell).width;
      const held = maxWidth !== undefined && maxWidth > 0 ? Math.min(width, maxWidth) : width;
      if (held > (widest[at] as number)) {
        widest[at] = held;
        untrack(() => grew.set(grew.get() + 1));
      }
    }
  };

  /** The rows the viewport shows now, in the order the list has them; none before a layout. */
  const inView = (): readonly T[] => {
    const viewport = built?.scroll.viewport;
    const size = viewport?.content ?? viewport?.box;
    if (viewport === undefined || size === undefined) {
      return [];
    }
    const all = untrack(() => paged.get());
    const { first, length } = rowWindow(all.length, 1, viewport.scroll?.y ?? 0, size.height);
    return all.slice(first, first + length);
  };

  /**
   * Measures the rows with no measurement to stand on -- a key not held at the last
   * update -- and the rows in view, and keeps the widest each column has held.
   * `tableWidths()` does the measuring, over those rows and the heading.
   */
  const measure = (list: readonly Spec<T>[], rows: readonly T[]): void => {
    if (list !== measuredFor) {
      measuredFor = list;
      widest = list.map(() => 0);
      known = new Set();
      // a new column set is a new layout even where it fits to the same columns at
      // the same widths: swapped columns, a new format or align, a column that stopped
      // sorting -- so `relayout()` has nothing to call the same, and rebuilds the rows
      // in view and the digits rather than leaving them drawn with the old columns
      layout = { shown: [], widths: [] };
    }
    const head = headOf(list);
    // a row whose key was held is a reading of a row already measured, and what its
    // cells say now is measured only where it is drawn: a process that is not on
    // screen costs nothing however often it is replaced
    const held = known;
    known = new Set();
    const fresh: T[] = [];
    for (const row of rows) {
      const key = keyOf(row);
      known.add(key);
      if (!held.has(key)) {
        fresh.push(row);
      }
    }
    const taken = new Set<T>(fresh);
    for (const row of inView()) {
      if (!taken.has(row)) {
        fresh.push(row);
      }
    }
    // a column with a declared width is never measured, so its cells are not
    // even formatted: a column of badges builds no badge to be measured
    const blank: TableCell = { text: '', width: 0 };
    const cells = fresh.map((row) =>
      list.map((spec) => (spec.column.width === undefined ? cellOf(row, spec) : blank))
    );
    const measured = tableWidths(
      // a sortable heading keeps two columns back for its arrow, so turning a sort
      // on does not move every column to its right -- `selectRow()`'s rule
      list.map((spec) => (head && spec.sortable ? `${spec.heading}  ` : spec.heading)),
      cells,
      { columns: list.map((spec) => ({ maxWidth: spec.column.maxWidth })), head }
    );
    widest = widest.map((was, i) => Math.max(was, measured[i] as number));
  };

  /** Fits the columns into the room, and redraws whatever that changed. */
  const relayout = (): boolean => {
    const list = untrack(() => readSpecs());
    const fitted = fitColumns(
      list.map((spec, i) => {
        const { grow, maxWidth, minWidth, priority, width: declared } = spec.column;
        let width = declared ?? (widest[i] as number);
        if (declared === undefined && maxWidth !== undefined && maxWidth > 0) {
          width = Math.min(width, maxWidth);
        }
        width = Math.max(width, minWidth ?? 0);
        return { grow, min: minWidth ?? width, priority, width };
      }),
      room,
      gap
    );
    const shown: number[] = [];
    const widths: number[] = [];
    for (const [i, width] of fitted.entries()) {
      if (width !== undefined) {
        shown.push(i);
        widths.push(width);
      }
    }
    const same =
      shown.length === layout.shown.length &&
      shown.every((at, n) => at === layout.shown[n] && widths[n] === layout.widths[n]);
    if (same) {
      return false;
    }
    layout = { shown, widths };
    digits.set(shown.filter((i) => i < DIGIT_COLUMNS && (list[i] as Spec<T>).sortable));
    drawHead();
    built?.refresh();
    return true;
  };

  // -- the heading -------------------------------------------------------------

  const header = box({
    class: 'sigil-data-table-head',
    'flex-direction': 'row',
    'flex-shrink': 0,
  });

  function sortBy(id: string): boolean {
    // a table that is gone writes nothing to a sort the app still holds
    if (disposed) {
      return false;
    }
    const spec = untrack(() => readSpecs()).find((s) => s.id === id);
    if (spec === undefined || !spec.sortable) {
      return false;
    }
    const now = untrack(() => sort.get());
    const first = spec.column.descendingFirst === true;
    // the three states a column can be in, `selectRow()`'s: its first direction,
    // the other one, and back to the order the rows came in
    const next =
      now?.column !== id
        ? { column: id, descending: first }
        : (now.descending === true) === first
          ? { column: id, descending: !first }
          : undefined;
    sort.set(next);
    props.onSortChange?.(next);
    return true;
  }

  function drawHead(): void {
    const list = untrack(() => readSpecs());
    const by = untrack(() => sort.get());
    while (header.children.length > 0) {
      header.removeChild(header.children[0] as Element);
    }
    const head = headOf(list);
    header.setProps({ display: head ? 'flex' : 'none' });
    if (!head) {
      return;
    }
    const columns = layout.shown.map((i) => (list[i] as Spec<T>).column);
    const headings = layout.shown.map((i, n): TableCell => {
      const spec = list[i] as Spec<T>;
      const width = layout.widths[n] as number;
      const shown =
        by?.column === spec.id && spec.sortable
          ? `${truncate(spec.heading, Math.max(0, width - 2))} ${
              by.descending === true ? arrows.descending : arrows.ascending
            }`
          : spec.heading;
      return { text: shown, width: stringWidth(shown) };
    });
    const row = tableRowView(
      headings,
      layout.widths as number[],
      columns,
      gap,
      'sigil-table-head sigil-heading'
    );
    for (const [n, cell] of row.children.entries()) {
      const spec = list[layout.shown[n] as number] as Spec<T>;
      cell.toggleClass('is-sorted', by?.column === spec.id);
      if (!spec.sortable) {
        continue;
      }
      cell.addClass('is-sortable');
      // the click and not the press, as a list row takes it
      cell.onMouse = (event: MouseEvent): void => {
        if (event.kind === 'click' && event.button === 'left') {
          event.stop();
          sortBy(spec.id);
        }
      };
    }
    header.append(box({ class: 'sigil-data-table-inset', 'flex-shrink': 0, width: inset }), row);
  }

  // -- the rows ------------------------------------------------------------------

  // measured and laid out before the list is built, so its first rows are built
  // at the widths they will keep
  createEffect(() => {
    const list = readSpecs();
    const rows = readRows();
    // read for the order and the page, so a re-sort or a page turn measures what it
    // brings into view
    paged.get();
    untrack(() => {
      measure(list, rows);
      relayout();
    });
  });

  const list_ = ListView<T, K>({
    ascii,
    current: props.current,
    disabled: props.disabled,
    empty: props.empty,
    follow: props.follow ?? false,
    items: shownRows,
    key: props.key,
    multiple,
    onActivate: props.onActivate,
    props: {
      class: 'sigil-data-table-body',
      'flex-basis': 0,
      'flex-grow': 1,
      'min-height': 0,
    },
    row: (row) => {
      const list = untrack(() => readSpecs());
      const columns = layout.shown.map((i) => list[i] as Spec<T>);
      const cells = columns.map((spec) => cellOf(row, spec));
      noteWidths(columns, cells);
      return tableRowView(
        cells,
        layout.widths as number[],
        columns.map((spec) => spec.column),
        gap,
        'sigil-table-cell'
      );
    },
    rowClass: props.rowClass,
    scrollbar: props.scrollbar,
    selected: props.selected,
    tail: props.tail,
    // a replaced row object writes its cells' text and builds nothing (SIG-378)
    updateRow: (row, _key, content) => {
      const list = untrack(() => readSpecs());
      const columns = layout.shown.map((i) => list[i] as Spec<T>);
      const cells = content.children;
      // a row of another layout is built again, and so is one with a view in it,
      // whose element a new reading would have to replace under no owner: both
      // are asked before anything is written, so a `format` that throws, or a
      // refusal, leaves the row as it was
      if (cells.length !== columns.length || cells.some((cell) => cell.type !== 'text')) {
        return false;
      }
      const next = columns.map((spec) => cellOf(row, spec));
      noteWidths(columns, next);
      if (next.some((cell) => cell.view)) {
        return false;
      }
      for (const [i, cell] of next.entries()) {
        (cells[i] as Element).setText(cell.text);
      }
      return true;
    },
    vim: props.vim,
  });
  const control = listControl<K>(list_) as ListControl<K>;
  built = control;

  // what a drawn row said about the widths, which is the one thing a draw cannot
  // act on itself: laying out again from inside the list's own update would build
  // the rows it is in the middle of writing
  createEffect(() => {
    grew.get();
    untrack(relayout);
  });

  createEffect(() => {
    sort.get();
    readSpecs();
    untrack(drawHead);
  });

  const host = box({ ...props.props, 'flex-direction': 'column' });
  host.addClass('sigil-data-table');
  host.append(header, list_);

  host.onResize = (element): boolean => {
    const size = element.content ?? element.box;
    room = size === undefined ? Number.POSITIVE_INFINITY : Math.max(0, size.width - inset - gutter);
    return relayout();
  };

  // a digit sorts by the column it numbers, as `selectRow()`'s do; it reaches here
  // from the list, which claims no digit, and a column that is hidden or does not
  // sort leaves its digit to whatever is around the table
  host.onKey = (event: KeyEvent): void => {
    const k = event.key;
    if (event.paste || k.ctrl || k.meta || !/^[1-9]$/.test(k.name)) {
      return;
    }
    const index = Number(k.name) - 1;
    const spec = untrack(() => readSpecs())[index];
    if (spec === undefined || !layout.shown.includes(index) || !sortBy(spec.id)) {
      return;
    }
    event.stop();
  };

  MODELS.set(host, {
    control: {
      activate: () => control.activate(),
      list: list_,
      refresh(): void {
        // forgetting the measurement forgets the layout too, so this always
        // rebuilds the rows in view, whether or not a width moved
        measuredFor = undefined;
        measure(
          untrack(() => readSpecs()),
          untrack(readRows)
        );
        relayout();
      },
      reveal: (key) => control.reveal(key as K | undefined),
      rowElement: (key) => control.rowElement(key as K | undefined),
      scroll: control.scroll,
      selection: control.selection as ListControl<unknown>['selection'],
      shown: () => layout.shown.map((i) => (untrack(() => readSpecs())[i] as Spec<T>).id),
      sort,
      sortBy,
    },
    digits,
    list: list_,
  });

  return host;
}

/**
 * The control of a table: the list's -- `selection`, `scroll`, `reveal()`,
 * `rowElement()`, `activate()` -- and `list`, `sort`, `sortBy()`, `shown()` and `refresh()`.
 *
 * @param host - What `DataTable()` returned.
 * @returns The control, or `undefined` for an element no table built.
 */
export function dataTableControl<K = unknown>(host: Element): DataTableControl<K> | undefined {
  return MODELS.get(host)?.control as DataTableControl<K> | undefined;
}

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
export function describeDataTable(
  router: DataTableDescriber,
  ...tables: readonly Element[] | readonly [...tables: Element[], options: DescribeListViewOptions]
): () => void {
  const { hosts, options } = describedHosts(tables);
  const found = hosts.map((host) => {
    const model = MODELS.get(host);
    if (model === undefined) {
      throw new TypeError(`Expected an element that DataTable() returned`);
    }
    return model;
  });

  const off: Array<() => void> = [];
  for (const model of found) {
    off.push(describeListView(router, model.list, options));
    // an effect, so a column a resize hid or brought back takes its digit with it
    off.push(
      createEffect(() => {
        const digits = model.digits.get();
        const described = untrack(() =>
          digits.map((i) =>
            router.describe(String(i + 1), {
              description: __`sort`,
              priority: 1,
              scope: model.list,
            })
          )
        );
        return () => {
          for (const fn of described) {
            fn();
          }
        };
      })
    );
  }

  return () => {
    for (const fn of off) {
      fn();
    }
  };
}
