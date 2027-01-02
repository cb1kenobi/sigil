import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { a as Written } from "./control-08ac1fd1.mjs";
import { t as DescribeListViewOptions } from "./key-help-617fe9bd.mjs";
import { o as ListViewDescriber, t as ListControl } from "./list-view-e3b5a12a.mjs";
import { i as TreeChoiceItem, r as TreeChoice, s as TreeGuide } from "./tree-choice-7782f9cf.mjs";
/** What a tree list view shows: a list drawn from the margin, or one root node. */
type TreeListItems<T = string> = readonly TreeChoiceItem<T>[] | TreeChoice<T>;
/** Where a branch whose `items` is a function stands. */
type TreeLoadStatus = "idle" | "loading" | "loaded" | "failed";
/** What a `row` function is told about the node it draws, beside the node itself. */
interface TreeRowInfo {
  /** Whether it is a branch: it has `items`. */
  readonly branch: boolean;
  /** How deep it is: 0 for a node at the margin, and for the root. */
  readonly depth: number;
  /** Whether it is an open branch. */
  readonly expanded: boolean;
  /**
   * Where its read stands, for a branch whose `items` is a function. `loading` with
   * the branch's children shown is a read again, after a `reload()`, over what the
   * last one found.
   */
  readonly status: TreeLoadStatus;
  /** Its text on one line, which is what is drawn without a `row`. */
  readonly text: string;
}
interface TreeListViewProps<T = string> {
  /** Draw with ASCII only. Defaults to what `unicodeSupported()` says. */
  ascii?: boolean;
  /**
   * The current node, as its value, or the state that holds it -- the shape
   * `ListView`'s `current` has, a `Computed` refused. Left out, the cursor starts
   * on the first row.
   */
  current?: Written<T> | State<T | undefined>;
  /**
   * Whether a node is disabled: drawn muted, passed over by the cursor, not
   * activated and never ticked. A disabled branch's twisty still opens and closes
   * it, because disabled says the node cannot be picked, not that what is under it
   * cannot be seen.
   */
  disabled?: (node: TreeChoice<T>) => boolean;
  /** What to show when there are no nodes. Defaults to `ListView`'s "Nothing to show". */
  empty?: string | (() => Element);
  /**
   * The open branches, as a set of values, or the state that holds them.
   *
   * Values are where it starts and a `State` is the state itself: Right, Left,
   * Space and a click on the twisty write it, and an app that writes it opens and
   * closes branches. A node's own `expanded: true` adds its value the first time
   * the node is seen, and again if it leaves the tree and comes back. Closing a
   * branch leaves the branches under it in the set, so they are open again when
   * it is. Replaced on every write, never mutated.
   */
  expanded?: Iterable<T> | State<ReadonlySet<T>>;
  /** Type-to-find over the nodes' text, as `ListView`'s. Off by default. */
  find?: boolean;
  /** The lines between nodes, `plain` or `rounded`. Defaults to `plain`. */
  guide?: TreeGuide;
  /**
   * The tree: a list, drawn from the left margin, or one root node whose children
   * hang from it -- as `selectTree()` reads them. A `State` or a `Computed` of
   * either is followed, as is any object with a `get()`. That `get()` is read inside
   * a `Computed`, so it may not write a signal while it is read -- a source that
   * marks itself loading on its first read does it before, or from an effect -- and
   * is read again when a signal it read changes, not on every key.
   *
   * A node is a string, or `{ text, value, items, expanded }`. `value` identifies
   * it -- the cursor, the selection and the open set hold values -- and defaults to
   * `text`, so two nodes with one text want a `value` each; two nodes with one
   * value throw. `items` is a list, or a function called the first time the
   * branch opens, whose result, or promise of one, is kept until
   * `treeListControl(tree).reload()` says it is out of date or the node leaves
   * the tree.
   */
  items: TreeListItems<T> | {
    get(): TreeListItems<T>;
  };
  /** Whether more than one node can be ticked, as `ListView`'s. Defaults to `false`. */
  multiple?: boolean;
  /** Called with the current node's value and the node on Enter or a double-click. */
  onActivate?: (value: T, node: TreeChoice<T>) => void;
  /** The host box's own props: a height, a border, a class. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey">;
  /**
   * Draws a node's text: an element, or a string drawn as one line. The guide and
   * the twisty are drawn in front of it either way. Called when the row comes into
   * view and again when the node, its depth, or whether it is open changes.
   */
  row?: (node: TreeChoice<T>, info: TreeRowInfo) => Element | string;
  /**
   * Brings a row that is on screen up to date when its node was **replaced** by
   * another with the same value -- a tree read again, as a live one is, hands over a
   * new object for every node. Handed the new node, what `row` is handed for it and
   * the element the row drew in its text's place (the text node, for a string
   * `row`), it rewrites that element and returns whether it did. `true` keeps the
   * row, its guide and its twisty, and builds nothing; `false` builds the row
   * again, which is what a tree with no `updateRow` does for every replaced node.
   *
   * It is asked only where the node is the same shape as the row built for it: the
   * same depth, open or closed, branch or leaf, read the same way, with a guide or
   * none, and disabled the same way. A row of another shape is built again without
   * asking, since the hook is for the text and a guide and a twisty are not its to
   * write. Order is not shape: siblings re-sorted, or a node under another parent at
   * the same depth, keep their rows and are asked, and the list moves them. A row that is not on screen has nothing to update and takes the
   * node. So the hook must rewrite **everything** the element shows, and a `row`
   * whose own effects close over its first node is the app's to avoid. A hook that
   * throws is the walk's throw, as `row`'s is.
   */
  updateRow?: (node: TreeChoice<T>, info: TreeRowInfo, content: Element) => boolean;
  /** Whether to draw a scrollbar. Defaults to `true`. */
  scrollbar?: boolean;
  /** The ticked nodes, for a `multiple` tree, as `ListView`'s `selected`. */
  selected?: Iterable<T> | State<ReadonlySet<T>>;
  /**
   * Follow the last row as rows are added, as `tail -f` does: `ListView`'s `tail`,
   * passed to the list the tree is drawn in. The last row is the last one shown,
   * which is the deepest last child of the last open branch -- never a loading or
   * an error line, which the cursor is never on.
   */
  tail?: boolean | State<boolean>;
  /** `ListView`'s `j`/`k`/`g`/`G`, and `h` and `l` for Left and Right. Off by default. */
  vim?: boolean;
}
/** What an app holds a tree list view by, from `treeListControl()`. */
interface TreeListControl<T> {
  /**
   * Closes a branch, the current node by default.
   *
   * @returns Whether it was open.
   */
  collapse(value?: T): boolean;
  /** The current node's value: the state the cursor is. */
  readonly current: State<T | undefined>;
  /**
   * Opens a branch, the current node by default, reading it if its `items` is a
   * function that has not been read or whose read failed.
   *
   * @returns Whether it was closed.
   */
  expand(value?: T): boolean;
  /** The open branches' values. */
  readonly expanded: State<ReadonlySet<T>>;
  /**
   * The list the tree is drawn in, for its scroll box, `reveal()` and `refresh()`.
   * Its rows include the loading and error lines, whose keys are not values -- they
   * are disabled, so the cursor is never on one.
   */
  readonly list: ListControl<unknown>;
  /**
   * Says what a branch's function returned is out of date, so the branch reads
   * again: at once if it is open, and the next time it opens otherwise. What it
   * showed stays on screen until the new read lands, so the cursor, the open
   * branches and the scroll stay where they are; a read in flight is dropped when
   * it lands. With `subtree`, every branch under it that has been read too, at any
   * depth, whether or not it is open.
   *
   * @returns Whether there was anything to forget.
   */
  reload(value: T, options?: {
    subtree?: boolean;
  }): boolean;
  /**
   * `reload()` for every branch that has been read: what an app calls when the
   * data behind the whole tree changed.
   *
   * @returns Whether there was anything to forget.
   */
  reloadAll(): boolean;
  /** Where the read of a branch whose `items` is a function stands. */
  status(value: T): TreeLoadStatus;
  /**
   * Opens a branch that is closed and closes one that is open, the current node
   * by default.
   *
   * @returns Whether anything changed.
   */
  toggle(value?: T): boolean;
}
/**
 * Builds a tree list view.
 *
 * Up, Down, Page Up, Page Down, Home and End move the cursor, as in a list. **Right
 * opens** a closed branch, steps onto the first child of an open one, and reads a
 * branch whose read failed again; **Left closes** an open branch and on anything
 * else steps to the parent. Space opens and closes a branch in a single tree and
 * ticks a node in a `multiple` one. **Enter activates**, as does a double-click; a
 * click moves the cursor, and a click on a branch's twisty opens or closes it.
 *
 * A branch whose `items` is a function is read when it first opens, with a
 * `Loading…` line under it while a promise is in flight. A read that rejects puts
 * its message there instead, is not kept, and is read again by Right, by closing
 * and opening the branch, or by `reload()`. A branch closed while it is read
 * keeps the read going, and opens again on what it found. What a read found is
 * kept until `reload()` or `reloadAll()` says it is out of date, and shown until
 * the read that replaces it lands; a node that leaves the tree takes its read
 * with it, so one that comes back is read again.
 *
 * @param props - The tree, how a node is drawn, the open set, the selection, and
 *   the host's props.
 * @returns The host element, which is the one that takes the focus.
 */
declare function TreeListView<T = string>(props: TreeListViewProps<T>): Element;
/**
 * The control of a tree list view: its open set, its cursor, and the moves.
 *
 * @param host - What `TreeListView()` returned.
 * @returns The control, or `undefined` for an element no tree built.
 */
declare function treeListControl<T = string>(host: Element): TreeListControl<T> | undefined;
/**
 * Describes a tree's keys to a router, for a key-help footer: the list's, which
 * `describeListView()` says, and Right, Left and -- in a single tree -- Space, scoped
 * to the tree. Options after the hosts say what Enter does, as `describeListView()`
 * takes them: `describeTreeListView(input, tree, { activate: 'show' })`.
 *
 * @param router - What to describe the keys to.
 * @param trees - Hosts that `TreeListView()` returned, optionally followed by
 *   `DescribeListViewOptions`, which apply to every one of them.
 * @returns Takes every description back off.
 */
declare function describeTreeListView(router: ListViewDescriber, ...trees: readonly Element[] | readonly [...trees: Element[], options: DescribeListViewOptions]): () => void;
export { TreeLoadStatus as a, treeListControl as c, TreeListViewProps as i, TreeListItems as n, TreeRowInfo as o, TreeListView as r, describeTreeListView as s, TreeListControl as t };