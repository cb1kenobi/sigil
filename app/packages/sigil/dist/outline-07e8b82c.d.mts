import { t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
import { t as MountOptions } from "./mount-072c793e.mjs";
/** One entry: a string, or a string with the entries nested under it. */
type OutlineItem = string | {
  items?: readonly OutlineItem[];
  text: string;
};
/**
 * The markers a name stands for.
 *
 * `arabic`, `alpha`, `ALPHA`, `roman` and `ROMAN` count, and end in a full stop.
 * `bullet`, `dash` and `asterisk` are one character each, and `none` is nothing at
 * all: an item with no marker, which still nests.
 */
type OutlineStyle = "alpha" | "ALPHA" | "arabic" | "asterisk" | "bullet" | "dash" | "none" | "roman" | "ROMAN";
/** What an enumerator function is told about the item it is numbering. */
interface OutlineMarkerInfo {
  /** How many items are in this item's list, so a marker can be `3/7`. */
  count: number;
  /** How deep the item is, 0 for the top. */
  depth: number;
  /** The item's position in its list, from 0. `start` does not move it. */
  index: number;
  /** The item's text. */
  item: string;
}
/** A name from `OutlineStyle`, or a function that returns the marker to draw. */
type OutlineEnumerator = OutlineStyle | ((info: OutlineMarkerInfo) => string);
interface OutlineOptions extends StyledOptions {
  /**
   * Draw the bullets with ASCII only. Defaults to what `unicodeSupported()` says
   * of `env` and `platform`.
   */
  ascii?: boolean;
  /**
   * The marker for each item. One value is used at every depth; an array is read
   * by depth and cycles, so `['arabic', 'alpha', 'roman']` is the outline of a
   * legal document and `['bullet', 'dash']` is the default.
   *
   * A function is handed `{ index, depth, count, item }` and returns the marker
   * as text. Escape sequences are dropped from it, and a line break is read as a
   * space (`\n` and `\r`, and the blanks around them). Any other control character, a
   * tab included, is refused with a `TypeError`.
   */
  enumerator?: OutlineEnumerator | readonly OutlineEnumerator[];
  /** The environment to read the terminal from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** How far the whole block is indented. Defaults to 0. */
  indent?: number;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /**
   * The number the first item of a counting list has. Defaults to 1. Only the
   * counting styles read it, and a function is told `index` from 0 regardless.
   */
  start?: number;
  /** The widest the block may be. Defaults to `terminalWidth()`. */
  width?: number;
}
/**
 * One item, read: its text with escape sequences dropped, and what is nested under
 * it. What `outlineEntries()` produces, and what `outlineMarkers()` numbers --
 * `tree()` reads its items through the same two, so a list and a tree agree about
 * what an item is and how one is numbered.
 */
interface OutlineEntry {
  items: readonly OutlineEntry[];
  text: string;
}
/**
 * Reads the items a caller wrote into the shape the rest of this uses.
 *
 * Done once and up front, so a malformed entry throws before anything is laid out
 * and with the same words however deep it was. Exported because `tree()` takes the
 * same items and must refuse the same malformed ones with the same words.
 *
 * @param items - What the caller passed.
 * @returns The entries.
 */
declare function outlineEntries(items: readonly OutlineItem[]): OutlineEntry[];
/** The part of the options a marker is drawn from, which `tree()` shares. */
type OutlineMarkerOptions = Pick<OutlineOptions, "enumerator" | "start"> & {
  /**
   * Draw the bullets with ASCII only. Defaults to `false`: unlike `outline()`, the
   * markers do not look at the terminal, so a caller that did passes its answer.
   */
  ascii?: boolean;
};
/**
 * The markers of one list, drawn on one line each and as wide as the widest.
 *
 * Padded on the left so that a counting list lines up on its full stops:
 * `9.` over `10.` would otherwise start its text a column apart. Exported for
 * `tree()`, whose `enumerator` is this one: the same names, the same function, the
 * same cycling by depth.
 *
 * @param entries - The list.
 * @param depth - How deep it is.
 * @param opts - The enumerator, the start and `ascii`.
 * @returns The markers, and the width of the column they make.
 */
declare function outlineMarkers(entries: readonly OutlineEntry[], depth: number, opts: OutlineMarkerOptions): {
  column: number;
  drawn: string[];
};
/**
 * Builds the element tree for an outline.
 *
 * The tree is what an app puts inside its own renderer, and what `createOutline()`
 * rebuilds when its items change. Colour is a theme role: the markers are
 * `.sigil-muted`, and `.sigil-outline-text` is the item.
 *
 * @param items - The items. Escape sequences in a string are dropped.
 * @param opts - The enumerators, and the room.
 * @returns The tree, and the room it was built for.
 */
declare function outlineView(items: readonly OutlineItem[], opts?: OutlineOptions): {
  element: Element;
  width: number;
};
/**
 * Lays items out as bulleted, numbered or nested lists.
 *
 * A facade over `outlineView()`, the way `note()` is over `noteView()`: it
 * returns a string and the caller does the writing, which is also why it ignores
 * `--quiet` -- a list is a result, on `table()`'s side of that line.
 *
 * A counting list is aligned on its full stops, an item that wraps hangs under
 * its own text, and a list nested under an item starts at the column that item's
 * text does. Escape sequences are dropped from the items and the markers: colour
 * is the theme's, and `.sigil-muted` is what the markers take.
 *
 * @param items - The items. A string is an item, and an object carries the items
 *   nested under it.
 * @param opts - The enumerators, and the room.
 * @returns The block, with no trailing newline.
 */
declare function outline(items: readonly OutlineItem[], opts?: OutlineOptions): string;
/** A list in a live region, whose items can be replaced. */
interface Outline {
  /**
   * Ends the outline, leaving it as it stands. Where there is no terminal, writes it.
   *
   * @throws Where the list is written and a file took only part of it (SIG-680):
   *   it is a document then, the way `page()`'s is. A live outline never throws.
   */
  done(): void;
  /** Ends the outline and erases it, leaving nothing behind. */
  stop(): void;
  /** Replaces the items and redraws. */
  update(items: readonly OutlineItem[]): void;
}
/**
 * An outline in a live region, for a list that changes while it is on screen.
 *
 * A checklist whose items appear as they are found, or a plan whose steps are
 * reworded as it runs. The items are replaced whole -- `update()` takes the new
 * list, and the rows that did not change are redrawn identically.
 *
 * Where there is no terminal there is no frame to repaint, so nothing is written
 * until `done()`, which writes the list once, as `outline()` would. A quiet run
 * writes nothing. A list written to a file is a document, so `done()` throws if
 * the file took only part of it, where `mycli plan > out.txt` would otherwise
 * exit 0 over a cut-off one.
 *
 * @param items - The items to start with.
 * @param opts - The enumerators, the room, and where to draw.
 * @returns The handle.
 */
declare function createOutline(items: readonly OutlineItem[], opts?: OutlineOptions & MountOptions): Outline;
export { OutlineMarkerInfo as a, OutlineStyle as c, outlineEntries as d, outlineMarkers as f, OutlineItem as i, createOutline as l, OutlineEntry as n, OutlineMarkerOptions as o, outlineView as p, OutlineEnumerator as r, OutlineOptions as s, Outline as t, outline as u };