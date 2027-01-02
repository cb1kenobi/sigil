import { t as Element } from "./index-3696d4eb.mjs";
import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
import { i as OutlineItem, r as OutlineEnumerator } from "./outline-07e8b82c.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
import { i as TreeChoiceItem, r as TreeChoice, s as TreeGuide } from "./tree-choice-7782f9cf.mjs";
/** A tree with a label at the top: an item whose children hang from the left margin. */
type TreeRoot = Exclude<OutlineItem, string>;
interface TreeOptions extends StyledOptions {
  /**
   * Draw with ASCII only. Defaults to what `unicodeSupported()` says of `env` and
   * `platform`.
   */
  ascii?: boolean;
  /**
   * A marker drawn after the guide, as `outline()` draws one: a style name, a
   * function of `{ index, depth, count, item }`, or an array of either read by
   * depth. Defaults to `'none'`, which is a tree with no numbering.
   */
  enumerator?: OutlineEnumerator | readonly OutlineEnumerator[];
  /** The environment to read the terminal from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** The lines between items. Defaults to `plain`. */
  guide?: TreeGuide;
  /** How far the whole block is indented. Defaults to 0. */
  indent?: number;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /** The number a counting enumerator starts from. Defaults to 1. */
  start?: number;
  /** The widest the block may be. Defaults to `terminalWidth()`. */
  width?: number;
}
/**
 * Builds the element tree for a tree.
 *
 * Colour is a theme role: the guides and markers are `.sigil-muted`, and
 * `.sigil-tree-label` is the item.
 *
 * @param items - A list, drawn from the left margin, or a root `{ text, items }`
 *   whose label sits on a line of its own with its children hung from it. Escape
 *   sequences in the text are dropped.
 * @param opts - The guide, the enumerator, and the room.
 * @returns The tree, and the room it was built for.
 */
declare function treeView(items: readonly OutlineItem[] | TreeRoot, opts?: TreeOptions): {
  element: Element;
  width: number;
};
/**
 * Draws nested data as a tree, with `├──` and `└──` between the items.
 *
 * A facade over `treeView()`: it returns a string and the caller does the writing,
 * which is also why it ignores `--quiet` -- a tree is a result, as `outline()` and
 * `table()` are.
 *
 * An item is a string, or `{ text, items }` with the items nested under it --
 * exactly `outline()`'s, so the same value prints as either. Handed a list, the
 * tree starts at the left margin; handed one object, its text is a root on a line
 * of its own. An item that wraps carries its guide down beside the lines it wraps
 * onto.
 *
 * @param items - A list, or a root.
 * @param opts - The guide, the enumerator, and the room.
 * @returns The block, with no trailing newline.
 */
declare function tree(items: readonly OutlineItem[] | TreeRoot, opts?: TreeOptions): string;
interface SelectTreeOptions<T = string> extends PromptOptions, AccessibleOptions {
  /** Draw with ASCII only. Defaults to what `unicodeSupported()` says. */
  ascii?: boolean;
  /** As `tree()`'s: a marker after the guide. Defaults to `'none'`. */
  enumerator?: OutlineEnumerator | readonly OutlineEnumerator[];
  /** The environment to read the terminal from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** The lines between nodes. Defaults to `plain`. */
  guide?: TreeGuide;
  /**
   * What to pick from: a list, drawn from the left margin, or one root node whose
   * children hang from it -- as `tree()` reads them.
   */
  items: readonly TreeChoiceItem<T>[] | TreeChoice<T>;
  /**
   * Only a leaf can be the answer, and Enter on a branch opens or closes it.
   * Defaults to `false`, where Enter answers with whatever is highlighted.
   */
  leaves?: boolean;
  /** Whether the highlight wraps from one end to the other. Defaults to `true`. */
  loop?: boolean;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /** How many rows the tree may take. Defaults to what the terminal has left. */
  rows?: number;
  /** What is shown once answered. Defaults to the node's text. */
  short?: (value: T) => string;
  /** The number a counting enumerator starts from. Defaults to 1. */
  start?: number;
  /**
   * Checks the answer. Return a string to reject it with that message, or
   * anything falsy to accept.
   */
  validate?: (value: T) => string | undefined | false | Promise<string | undefined | false>;
  /**
   * An answer to start from: the node holding it starts highlighted, with every
   * branch above it opened. Compared the way a `Map` compares keys.
   *
   * Looked for among the nodes there are, and no branch is read to look further:
   * one under a branch whose `items` is a function is found once something opens
   * that branch -- its own `expanded`, say -- and not before. Given up at the
   * first key, and simply never found if nothing holds it.
   */
  value?: T;
}
/**
 * Asks for a node of a tree.
 *
 * Up and Down move the highlight and wrap; Home, End, Page Up and Page Down go
 * further. **Right opens a branch**, and on one already open moves to its first
 * child; **Left closes** an open branch and otherwise moves to the parent. Space
 * opens or closes. **Enter answers** with the highlighted node's value -- or, with
 * `leaves`, opens and closes a branch and answers only on a leaf.
 *
 * A branch whose `items` is a function is read when it first opens and the result
 * kept. Keys that move or answer wait for a read in flight, so a Right and a Down
 * typed together land on the first child; Left does not wait, so a branch that is
 * slow to read can always be closed. A function that throws closes the branch
 * again and says why under the question, and the next Right asks again.
 *
 * @param opts - What to ask, and the tree to pick from.
 * @returns The chosen node's value.
 */
declare function selectTree<T = string>(opts: SelectTreeOptions<T>): Promise<T>;
/** Which directories and files a directory tree offers, and where it starts. */
interface DirectoryRootOptions {
  /** List directories only, and no files. Defaults to `false`. */
  directory?: boolean;
  /**
   * Which files are offered, by extension, with or without the dot. Directories
   * are always offered. The rule `path()` and `filePicker()` have.
   */
  extensions?: readonly string[];
  /** List dotfiles. Defaults to `false`. */
  hidden?: boolean;
  /** The directory at the top of the tree. Defaults to the working directory. A `~` is expanded. */
  root?: string;
  /**
   * A path under `root` to open the way down to: every directory between the two
   * starts open. Nothing is opened for a path that is not under `root`.
   */
  value?: string;
}
/**
 * A directory as the root node of a tree: open, with each directory under it a
 * branch whose `items` is a function that reads it.
 *
 * What `directoryTree()` asks over and what a `TreeListView` browses, so the two
 * offer the same entries: each read goes through `path()`'s reader and its filter,
 * so `directory`, `extensions` and `hidden` mean what they mean there, directories
 * come first, and a directory that cannot be read has nothing in it. A directory
 * is read each time its function is called, which both trees do once and then
 * keep -- so a tree that is asked to read one again reads the disk again. Every
 * `value` is an absolute path.
 *
 * @param opts - Where to start, and what to offer.
 * @returns The root node.
 */
declare function directoryRoot(opts?: DirectoryRootOptions): TreeChoice<string>;
interface DirectoryTreeOptions extends Omit<SelectTreeOptions<string>, "items" | "leaves" | "short" | "enumerator" | "start"> {
  /**
   * Pick a directory rather than a file. Defaults to `false`.
   *
   * Files are not listed, and Enter answers with the highlighted directory --
   * the root included -- while Right and Left open and close.
   */
  directory?: boolean;
  /**
   * Which files are offered, by extension, with or without the dot. Directories
   * are always offered. The rule `path()` and `filePicker()` have.
   */
  extensions?: readonly string[];
  /** List dotfiles. Defaults to `false`. */
  hidden?: boolean;
  /** The directory at the top of the tree. Defaults to the working directory. A `~` is expanded. */
  root?: string;
  /**
   * An answer to start from: a path, which starts highlighted with every
   * directory between it and `root` opened. Dropped when it is not under `root`
   * or is not there any more.
   */
  value?: string;
}
/**
 * Asks for a file, or a directory, out of a tree of them.
 *
 * `selectTree()` over `directoryRoot()`: the root is the top node, open, and each
 * directory under it is a branch read the first time it opens -- through the same
 * read and the same filter `path()` and `filePicker()` use, so the three agree
 * about what is offered. Enter on a directory opens and closes it and on a file
 * answers; with `directory`, files are not listed and Enter answers with a
 * directory. The answer is an absolute path.
 *
 * @param opts - What to ask, where to start, and what to offer.
 * @returns The path.
 */
declare function directoryTree(opts: DirectoryTreeOptions): Promise<string>;
export { TreeRoot as a, selectTree as c, TreeOptions as i, tree as l, DirectoryTreeOptions as n, directoryRoot as o, SelectTreeOptions as r, directoryTree as s, DirectoryRootOptions as t, treeView as u };