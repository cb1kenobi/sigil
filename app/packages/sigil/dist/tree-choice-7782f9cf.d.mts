/**
 * The lines a tree is drawn with. `plain` ends a list with `└──` and `rounded`
 * with `╰──`; everything else is the same. Where the terminal cannot be trusted
 * with box drawing, both are drawn as `|--` and `` `-- ``.
 */
type TreeGuide = "plain" | "rounded";
/**
 * The pieces a tree is drawn with: the four a guide is made of, each four columns
 * wide, and the three toggles an interactive tree draws in front of a node's text,
 * each two.
 */
interface TreeGlyphs {
  /** Under an ancestor that was the last of its list: nothing to continue. */
  readonly after: string;
  /** In front of an item with more after it. */
  readonly branch: string;
  /** In front of a branch that is closed. */
  readonly closed: string;
  /** In front of the last item of a list. */
  readonly last: string;
  /** In front of a leaf, where a branch's toggle would be: blank, so the text lines up. */
  readonly leaf: string;
  /** In front of a branch that is open. */
  readonly open: string;
  /** Under an ancestor with more after it: the line carries on down. */
  readonly through: string;
}
/**
 * The pieces a guide style draws.
 *
 * @param guide - The style. Defaults to `plain`.
 * @param opts - `ascii` keeps to ASCII, whatever the guide. Defaults to `false`.
 * @returns The glyphs.
 */
declare function treeGlyphs(guide?: TreeGuide, { ascii }?: {
  ascii?: boolean;
}): TreeGlyphs;
/**
 * A run of a line that is drawn at the width it has, never wrapped or squeezed:
 * a guide, a marker, a twisty. `tree()`, `selectTree()` and `TreeListView` all
 * draw their runs with it. Frozen, because it is exported and one object: a
 * caller that wrote to it would change every tree in the process.
 */
declare const TREE_FIXED: Readonly<{
  "flex-shrink": 0;
  "white-space": "nowrap";
}>;
/** What a branch's children are: a list, or a function that produces one when it opens. */
type TreeChildren<T = string> = readonly TreeChoiceItem<T>[] | (() => readonly TreeChoiceItem<T>[] | Promise<readonly TreeChoiceItem<T>[]>);
/** A node of an interactive tree. */
interface TreeChoice<T = string> {
  /** Whether it starts open. A function for `items` is called at once if so. */
  expanded?: boolean;
  /**
   * What is under it. A node with `items` is a branch, even an empty one; a
   * function is called the first time the branch opens, and what it returns is
   * kept for the rest of the prompt.
   */
  items?: TreeChildren<T>;
  /** What is drawn. Escape sequences are dropped and a line break is a space. */
  text: string;
  /** What the prompt answers with. Defaults to `text`. */
  value?: T;
}
/** A node: a string, which is a leaf whose value is itself, or a `TreeChoice`. */
type TreeChoiceItem<T = string> = string | TreeChoice<T>;
/** A node as an interactive tree reads it: what `treeChoiceOf()` returns. */
interface TreeChoiceParts<T = string> {
  /** Whether it is a branch: it has `items`, even an empty list or a function. */
  readonly branch: boolean;
  /** The node as an object: the item itself, or `{ text, value }` for a string. */
  readonly choice: TreeChoice<T>;
  /** What is drawn: the text on one line, with its escape sequences dropped. */
  readonly text: string;
  /** What identifies it and what it answers with: `value`, or `text` without one. */
  readonly value: T;
}
/**
 * Reads one node of a tree the way `selectTree()` and `TreeListView` both read it:
 * a string is a leaf whose value is itself, an object needs a `text` string, a
 * node with `items` is a branch, and the text is drawn on one line.
 *
 * @param item - The node.
 * @returns Its parts.
 * @throws TypeError for an item that is neither a string nor an object with text.
 */
declare function treeChoiceOf<T = string>(item: TreeChoiceItem<T>): TreeChoiceParts<T>;
export { TreeChoiceParts as a, treeChoiceOf as c, TreeChoiceItem as i, treeGlyphs as l, TreeChildren as n, TreeGlyphs as o, TreeChoice as r, TreeGuide as s, TREE_FIXED as t };