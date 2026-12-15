/**
 * What a tree is made of, in a module that imports no prompt: the guide a tree is
 * drawn with, the node an interactive tree reads, and the one object every tree
 * draws a fixed run with.
 *
 * They were written in `tree.ts` and reached from there by `TreeListView`, so a
 * tree list that draws loaded the prompt stack -- `run()`, the key reader and the
 * terminal -- to read a node and to pick a glyph (SIG-774). `tree.ts` re-exports
 * every name, so `selectTree()` and the `tree` subpath still publish them and each
 * is one binding from either path.
 */

import { strip } from '../ansi/index.js';

/**
 * The lines a tree is drawn with. `plain` ends a list with `└──` and `rounded`
 * with `╰──`; everything else is the same. Where the terminal cannot be trusted
 * with box drawing, both are drawn as `|--` and `` `-- ``.
 */
export type TreeGuide = 'plain' | 'rounded';

/**
 * The pieces a tree is drawn with: the four a guide is made of, each four columns
 * wide, and the three toggles an interactive tree draws in front of a node's text,
 * each two.
 */
export interface TreeGlyphs {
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

/** The toggles, which no guide style changes. */
const TOGGLES = {
  ascii: { closed: '+ ', leaf: '  ', open: '- ' },
  unicode: { closed: '▸ ', leaf: '  ', open: '▾ ' },
} as const;

const GLYPHS: Readonly<Record<TreeGuide | 'ascii', TreeGlyphs>> = {
  ascii: { ...TOGGLES.ascii, after: '    ', branch: '|-- ', last: '`-- ', through: '|   ' },
  plain: { ...TOGGLES.unicode, after: '    ', branch: '├── ', last: '└── ', through: '│   ' },
  rounded: { ...TOGGLES.unicode, after: '    ', branch: '├── ', last: '╰── ', through: '│   ' },
};

/**
 * The pieces a guide style draws.
 *
 * @param guide - The style. Defaults to `plain`.
 * @param opts - `ascii` keeps to ASCII, whatever the guide. Defaults to `false`.
 * @returns The glyphs.
 */
export function treeGlyphs(
  guide: TreeGuide = 'plain',
  { ascii = false }: { ascii?: boolean } = {}
): TreeGlyphs {
  if (guide !== 'plain' && guide !== 'rounded') {
    throw new TypeError(`Unknown tree guide ${String(guide)}`);
  }
  return ascii ? GLYPHS.ascii : GLYPHS[guide];
}

/**
 * A run of a line that is drawn at the width it has, never wrapped or squeezed:
 * a guide, a marker, a twisty. `tree()`, `selectTree()` and `TreeListView` all
 * draw their runs with it. Frozen, because it is exported and one object: a
 * caller that wrote to it would change every tree in the process.
 */
export const TREE_FIXED: Readonly<{ 'flex-shrink': 0; 'white-space': 'nowrap' }> = Object.freeze({
  'flex-shrink': 0,
  'white-space': 'nowrap',
});

/** What a branch's children are: a list, or a function that produces one when it opens. */
export type TreeChildren<T = string> =
  | readonly TreeChoiceItem<T>[]
  | (() => readonly TreeChoiceItem<T>[] | Promise<readonly TreeChoiceItem<T>[]>);

/** A node of an interactive tree. */
export interface TreeChoice<T = string> {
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
export type TreeChoiceItem<T = string> = string | TreeChoice<T>;

/** A node's text on one line, with its escape sequences dropped. */
function flat(text: string): string {
  const bare = strip(text);
  // almost every node is one line, and a regex over each of 200,000 is a good part
  // of what reading them costs (SIG-520)
  return bare.includes('\n') || bare.includes('\r') ? bare.replaceAll(/\s*[\n\r]+\s*/g, ' ') : bare;
}

/** A node as an interactive tree reads it: what `treeChoiceOf()` returns. */
export interface TreeChoiceParts<T = string> {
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
export function treeChoiceOf<T = string>(item: TreeChoiceItem<T>): TreeChoiceParts<T> {
  if (typeof item === 'string') {
    return {
      branch: false,
      choice: { text: item, value: item as unknown as T },
      text: flat(item),
      value: item as unknown as T,
    };
  }
  if (item === null || typeof item !== 'object' || typeof item.text !== 'string') {
    throw new TypeError(`Expected each item to be a string or an object with a text string`);
  }
  return {
    branch: item.items !== undefined,
    choice: item,
    text: flat(item.text),
    value: item.value === undefined ? (item.text as T) : item.value,
  };
}
