import { q as DescribeOptions, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { a as Written } from "./control-08ac1fd1.mjs";
import { t as DescribeListViewOptions } from "./key-help-617fe9bd.mjs";
import { a as ScrollControl } from "./scroll-box-a5549a03.mjs";
interface ListSelectionOptions<K> {
  /**
   * The current row, as its key.
   *
   * A key is where the cursor starts. A `State` is the state itself: the moves
   * write it, and an app that writes it moves the cursor -- the shape `Tabs`'
   * `active` and `Collapsible`'s `open` have. A `Computed` is refused, since the
   * moves write it. Left out, or `undefined`, the cursor starts on the first row
   * that is not disabled.
   */
  current?: Written<K> | State<K | undefined>;
  /**
   * What the cursor stays with when the rows change under it. `true`, the default,
   * keeps it on its row's key wherever that row moves -- a re-sort carries the
   * cursor along. `false` keeps it at its position and makes whichever row is there
   * now the current one, which is htop's default and what a list re-sorted every
   * second needs to be readable. A `State` is read at each change, so an app can
   * bind a key to it, as htop binds `F`. Either way a disabled row is stepped over
   * and a list that got shorter brings the cursor back inside it.
   *
   * `'first'` keeps neither: every change of the rows puts the cursor on the first
   * row that is not disabled. That is a list ranked as the user types, where a new
   * query is a new list and the best match is the row Enter should pick -- which the
   * list does as it takes the rows, so an app has no cursor to move after the query
   * changes, and none to move late (SIG-469). The first rows that hold anything are
   * not a change, so the cursor starts on `current` where one was given; and a list
   * following its tail goes to the last row whatever this says.
   */
  follow?: boolean | "first" | State<boolean> | State<boolean | "first">;
  /**
   * Whether more than one row can be selected. Defaults to `false`, where the
   * current row is the selection and `selected` stays empty.
   */
  multiple?: boolean;
  /**
   * The selected rows, as a set of keys, for a `multiple` selection.
   *
   * Keys are where it starts; a `State` is the state itself. It is replaced
   * rather than mutated by every write here, and an app writing it does the same:
   * a `State` notifies on a new value, so a set changed in place is one nobody
   * hears about.
   */
  selected?: Iterable<K> | State<ReadonlySet<K>>;
}
/**
 * A current row and a set of selected rows, over rows identified by key.
 *
 * What `ListView` is built on, and published so that a table and a tree build on
 * the same answer rather than a second one: the rows are whatever was last handed
 * to {@link ListSelection.setRows} -- a list's items, a table's rows in the order
 * they are sorted into, a tree's visible nodes -- and every move is over those.
 *
 * Every method reads the states **untracked**, so calling one from inside an
 * effect makes it depend on nothing; an effect that wants to follow the cursor
 * reads `current` itself.
 */
interface ListSelection<K> {
  /**
   * The current row's key. Kept on a row that can be moved to whenever there is
   * one; with none -- no rows, or every row disabled -- it keeps the key it had, so
   * a filter that matched nothing and is then cleared finds the cursor where it
   * was.
   */
  readonly current: State<K | undefined>;
  /** Moves to the first row that is not disabled. @returns Whether the cursor moved. */
  first(): boolean;
  /** The current row's position in the rows, or `-1` where it is not one of them. */
  index(): number;
  /** The position of the row with a key, or `-1`. */
  indexOf(key: K): number;
  /** Whether the row at a position is disabled, which a move passes over. */
  isDisabled(index: number): boolean;
  /** Whether a key is in `selected`. */
  isSelected(key: K): boolean;
  /** The key of the row at a position, or `undefined` past either end. */
  keyAt(index: number): K | undefined;
  /** Moves to the last row that is not disabled. @returns Whether the cursor moved. */
  last(): boolean;
  /**
   * Moves the cursor by a number of rows -- one for an arrow, a page for Page Down
   * -- passing over disabled rows, and stopping at the ends rather than wrapping.
   *
   * @returns Whether the cursor moved.
   */
  move(by: number): boolean;
  /**
   * Moves the cursor to the row at a position, or to the nearest row that is not
   * disabled, looking the way `direction` says first.
   *
   * @returns Whether the cursor moved.
   */
  moveTo(index: number, direction?: 1 | -1): boolean;
  /** Whether more than one row can be selected. */
  readonly multiple: boolean;
  /** How many rows there are. */
  readonly rowCount: number;
  /** The selected rows' keys, for a `multiple` selection. Never pruned by `setRows()`. */
  readonly selected: State<ReadonlySet<K>>;
  /**
   * Hands over the rows, in the order they are shown, and settles the cursor on
   * them: it stays on its key wherever that key now is; a key that is gone puts it
   * on the row now at the position it had, or the nearest one that is not
   * disabled; and a row that became disabled under it moves it the same way.
   *
   * Each key must be unique, and a duplicate throws: a key is what the cursor and
   * the selection mean by a row, so two rows with one key are two rows nothing can
   * tell apart.
   *
   * Rows that are the last ones handed over, with some dropped off the front and
   * some added at the end, cost what was added and dropped rather than every row:
   * a log that grows, and one held to a cap. Any other change rebuilds.
   *
   * @param keys - The rows' keys, in order. Kept, not copied: hand over a new array
   *   rather than changing this one.
   * @param disabled - Whether the row at a position is disabled.
   */
  setRows(keys: readonly K[], disabled?: (index: number) => boolean): void;
  /**
   * Puts the cursor back on a row it can be on, after an app wrote a key that is
   * not one: the rule `setRows()` applies, without new rows.
   *
   * @returns Whether the cursor moved.
   */
  settle(): boolean;
  /**
   * Selects every row that is not disabled, or, where every one already is,
   * unselects them. Disabled rows and keys that are not among the rows are left as
   * they were. Does nothing for a single selection.
   *
   * @returns Whether the selection changed.
   */
  toggleAll(): boolean;
  /**
   * Selects a row or unselects it: the current row by default. Refused for a key
   * that is not among the rows, a disabled row, and a single selection.
   *
   * @returns Whether the selection changed.
   */
  toggle(key?: K): boolean;
}
/**
 * Builds a selection: a current row and, for a `multiple` one, a set of selected
 * rows, both by key.
 *
 * @param opts - Where the cursor and the selection start, or the states that hold
 *   them, and whether the selection is multiple.
 * @returns The selection, with no rows until `setRows()` is called.
 */
declare function createListSelection<K>(opts?: ListSelectionOptions<K>): ListSelection<K>;
/** What a list reads its items from: an array, or a `State` or a `Computed` of one. */
interface ListItems<T> {
  get(): readonly T[];
}
interface ListViewProps<T, K = T> {
  /**
   * Draw the pointer and the marks with ASCII only, `>` and `[x]`. Defaults to
   * what `unicodeSupported()` says, which is the rule `Tabs` keeps.
   */
  ascii?: boolean;
  /**
   * The current row, as its key, or the state that holds it, never a `Computed`:
   * see {@link ListSelectionOptions.current}.
   */
  current?: Written<K> | State<K | undefined>;
  /**
   * Whether an item's row is disabled: drawn muted, passed over by the cursor, not
   * clicked, and never selected by a key or a click.
   */
  disabled?: (item: T) => boolean;
  /**
   * What to show when there are no items. A string is drawn muted; a function
   * builds an element. Defaults to "Nothing to show".
   */
  empty?: string | (() => Element);
  /**
   * Type-to-find: a printable key moves the cursor to the next row whose `label`
   * starts with what was typed in the last second. Off by default, because a list
   * that takes every letter takes the app's own keys -- `q` among them -- while it
   * has the focus. Not with `vim`, which wants four of those letters.
   */
  find?: boolean;
  /**
   * What the cursor stays with when the items change: its row (`true`, the
   * default), its position (`false`), or the first row (`'first'`), which is a list
   * ranked as the user types. `createListSelection()`'s option, which says more; a
   * `State` can be toggled while the list is up.
   */
  follow?: boolean | "first" | State<boolean> | State<boolean | "first">;
  /**
   * The items, in the order they are shown.
   *
   * An array is fixed. A `State` or a `Computed` is followed: a new array re-keys
   * the rows, keeps the cursor (on its key, unless `follow` is off) and the
   * selection on their keys, and rebuilds the
   * rows on screen whose item is a different object than when they were built.
   * Where the new array is the old one with items dropped off the front and added
   * at the end, `key` is handed the added items and the first one, which is how
   * the list finds where the old ones start, and the other items it kept keep the
   * keys they had: give an item a new key by replacing it.
   * Replace the array to change it, since a `State` hears a new value and not a
   * mutated one; for items changed in place, `listControl(host).refresh()`.
   */
  items: readonly T[] | ListItems<T>;
  /**
   * What identifies an item's row, which the cursor and the selection hold.
   * Defaults to the item itself, which is right for strings and for objects that
   * are never replaced; data that is fetched again wants its own id here.
   */
  key?: (item: T) => K;
  /**
   * The text type-to-find matches against. Defaults to the item itself for a
   * string or a number, and nothing -- a row `find` never lands on -- otherwise.
   */
  label?: (item: T) => string;
  /**
   * Whether more than one row can be selected. Space selects the current row,
   * Ctrl-A every row, and a click the row clicked; each selected row carries a
   * mark. Defaults to `false`, where the current row is the selection.
   */
  multiple?: boolean;
  /**
   * Called with the current row's key and item on Enter or a double-click. A list
   * without one claims neither, so Enter reaches whatever is around it.
   */
  onActivate?: (key: K, item: T) => void;
  /** The host box's own props: a height, a border, a class. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey">;
  /**
   * Builds an item's row: an element, or a string drawn as one line.
   *
   * Called when the row comes into view and again when its item is replaced, not
   * when the cursor or the selection moves -- those are classes on the row around
   * it, `is-current` and `is-selected`, which a stylesheet reaches with
   * `.sigil-list-row.is-current .mine`. Called under an owner of its own, so the
   * row may hold effects; they are disposed when the row leaves the view.
   */
  row?: (item: T, key: K) => Element | string;
  /**
   * Classes for an item's row box, beside `is-current` and `is-selected`: a string
   * of them or an array, as a `class` prop takes. A stylesheet reaches the row as
   * `.sigil-list-row.crashing`, and a role class -- `sigil-error` -- colours the
   * whole row through what its cells inherit. Read when the row is built, as `row`
   * is: again when the item is replaced, and not when a signal it read changes.
   */
  rowClass?: (item: T) => string | readonly string[] | undefined;
  /** Every row's height in cells, fixed rather than measured. Defaults to 1. */
  rowHeight?: number;
  /** Whether to draw a scrollbar. Defaults to `true`. */
  scrollbar?: boolean;
  /**
   * Follow the last row as rows are added, the way `tail -f` and lnav do.
   *
   * While the list is following, every change of the items puts the cursor on the
   * last row and scrolls it into view, so an append moves the cursor to the newest
   * row. A move made in the same step as the items -- a key, or an app writing
   * `current` -- is kept, and decides following as any move does. A move off the last row stops following, and so does a scroll -- the wheel,
   * or an app's `scrollTo()` -- that takes the cursor's row out of view; End, `G`,
   * or a move back onto the last row starts it again.
   *
   * `true` follows from the start. A `State` is whether the list is following now,
   * which the list writes as the reader moves and scrolls and an app reads for a
   * `following` / `paused` label, so an app that shows it hands one over. An app
   * writing `true` puts the cursor on the last row and scrolls to it, which is an
   * `F` key; writing `false` stops. Left out, or `false`, the list never follows the
   * tail, and `follow` alone says what the cursor keeps when the items change.
   */
  tail?: boolean | State<boolean>;
  /**
   * The selected rows, as keys, or the state that holds them: see
   * {@link ListSelectionOptions.selected}.
   */
  selected?: Iterable<K> | State<ReadonlySet<K>>;
  /**
   * Brings a row that is on screen up to date with the item and key now at its place,
   * **in place**: the new item, its key and the element `row` returned. Returns
   * whether it did. `true` keeps the row's element and its owner and builds nothing;
   * `false` builds that place again, which is what a list with no `updateRow` does
   * for every row whose item was replaced.
   *
   * A list with an `updateRow` keeps its rows by **place** rather than by key: a
   * re-sort moves no row in the tree, it hands each the item and key that are at its
   * place now. That is the point of it -- a live table replaces every row object and
   * re-sorts on every reading, and building a row's elements again, or moving them,
   * is most of what a frame costs. It is called when the items change, for each row
   * in view whose place holds another item or another key, and only where `row`
   * returned an element (a string row is built again). So the hook must rewrite
   * **everything** the row shows, and a row's own effects must not close over its
   * first item. The list owns the cursor's and the selection's classes, `rowClass`
   * and `disabled` (asked again), and the click, which takes the key the row shows
   * now. A hook that throws builds the rows it did not reach again, and then the throw is
   * the frame's, as `row`'s is. `rowElement(key)` answers with whichever row shows
   * the key now, so it is not an element to hold.
   */
  updateRow?: (item: T, key: K, content: Element) => boolean;
  /**
   * `j` and `k` to move, and `g` and `G` to the ends, which is `less`'s spelling
   * and the pager's. Off by default for the reason `find` is.
   */
  vim?: boolean;
}
/**
 * What a component built **on** a list holds it by: the selection, the scroll
 * box, and the three things only the list can do.
 *
 * `activate()`, `reveal()`, `rowElement()`, `refresh()` and every method of the selection that reads
 * or moves over the rows take the items as they are now, not as the last frame keyed
 * them: a filter typed and a key forwarded in one read act on the filtered rows. So
 * such a call may move the cursor where the items changed under it, which writes
 * `current` -- and is why none is for a `Computed`, which may not write.
 */
interface ListControl<K> {
  /**
   * Calls `onActivate` for the current row, as Enter does.
   *
   * @returns Whether there was a handler and a current row to call it with.
   */
  activate(): boolean;
  /**
   * Builds the rows in view again from the items as they are now, for items
   * changed in place. Items replaced by new objects need no call.
   */
  refresh(): void;
  /**
   * Scrolls so that a row is in view, the current row by default -- what every
   * move does by itself.
   *
   * @returns Whether the view moved.
   */
  reveal(key?: K): boolean;
  /**
   * The element a row was built as, the current row's by default: what an app
   * anchors a menu, a tooltip or a popover to, instead of looking for it in the
   * tree by a class.
   *
   * Only a row the scroll box has built has one -- exactly the rows in view,
   * there being no overscan -- so a row that is scrolled away, or is windowed out of
   * a long list, answers `undefined`, as does a key that is not a row or a list with
   * no current row. `reveal(key)` first when the row has to be there, and that holds
   * for the current row too: a move in the same handler scrolls with the next
   * frame, so the row it moved to may not be built until then. The answer is
   * the row's `.sigil-list-row` box, and **it is the element of one build**: a row
   * is built again when its item is replaced by a different object, when it leaves
   * the window and comes back, and on `refresh()`, and each build is a new element
   * the old one is detached from. With an `updateRow` it is **one place's** instead,
   * and shows another key once the items change. So ask where it is needed rather than holding
   * the answer across a change of the items or a scroll.
   *
   * Takes the items as they are now, as `reveal()` does. It reads nothing
   * reactive, so call it from an event handler rather than relying on it to re-run.
   */
  rowElement(key?: K): Element | undefined;
  /** The scroll box the rows are windowed in. */
  readonly scroll: ScrollControl;
  /** The selection: the cursor, the selected rows, and the moves. */
  readonly selection: ListSelection<K>;
}
/** Where a list's keys are described, which is the whole of what is asked of a router. */
interface ListViewDescriber {
  describe(keys: string, opts: DescribeOptions): () => void;
}
/**
 * How many columns a row spends before its content: the pointer and the space
 * after it, and in a `multiple` list the mark and the space after that.
 *
 * Published for a component that draws something over the rows and has to line
 * it up with what is inside them -- a table's heading over its cells (SIG-281).
 * Asked here rather than worked out there, because the glyphs are this file's.
 *
 * @param opts - Whether the list draws in ASCII, which defaults as `ascii` does,
 *   and whether it is `multiple`.
 * @returns The columns, which is where a row's content starts.
 */
declare function listRowInset(opts?: {
  ascii?: boolean;
  multiple?: boolean;
}): number;
/**
 * Builds a list view.
 *
 * @param props - The items, how a row is drawn, the selection, and the host's props.
 * @returns The host element, which is the one that takes the focus.
 */
declare function ListView<T, K = T>(props: ListViewProps<T, K>): Element;
/**
 * The control of a list: its selection, its scroll box, and `reveal()`,
 * `refresh()` and `activate()`.
 *
 * @param host - What `ListView()` returned.
 * @returns The control, or `undefined` for an element no list built.
 */
declare function listControl<K = unknown>(host: Element): ListControl<K> | undefined;
/**
 * Describes a list's keys to a router, for a key-help footer.
 *
 * Scoped to the list, which is the element whose focus makes the keys apply, and
 * only the keys that list claims: Enter where it has an `onActivate`, Space and
 * Ctrl-A where it is `multiple`, `j`/`k`/`g`/`G` where it is `vim`. Type-to-find
 * is not described, for the reason `describeTabs()` leaves out the digits.
 *
 * Enter is `open` unless the options after the hosts say what it does:
 * `describeListView(input, list, { activate: 'show' })`. The options go last
 * because the hosts are a rest parameter, so every call written before them still
 * means what it did.
 *
 * @param router - What to describe the keys to.
 * @param lists - Hosts that `ListView()` returned, optionally followed by
 *   {@link DescribeListViewOptions}, which apply to every one of them.
 * @returns Takes every description back off.
 */
declare function describeListView(router: ListViewDescriber, ...lists: readonly Element[] | readonly [...lists: Element[], options: DescribeListViewOptions]): () => void;
export { ListView as a, createListSelection as c, listRowInset as d, ListSelectionOptions as i, describeListView as l, ListItems as n, ListViewDescriber as o, ListSelection as r, ListViewProps as s, ListControl as t, listControl as u };