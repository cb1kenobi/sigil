import { Z as InputRouter, t as Element } from "./index-3696d4eb.mjs";
import { i as ModalHost } from "./modal-4eba5cfb.mjs";
import { a as Separator } from "./prompt-choice-38fe980e.mjs";
import { i as TooltipSide } from "./tooltip-771955fb.mjs";
/** One thing a menu offers. */
interface MenuItem<T = unknown> {
  /**
   * Makes it a check item: a thing that is on or off, drawn with a mark at the
   * left of its label while it is on. A boolean, a `State` or anything else with a
   * `get()`, or a function, read each time the menu opens -- so the mark follows
   * what the app holds without the app rewriting the label. The menu never writes
   * it: choosing the item hands it to `onSelect()` like any other, and flipping
   * the state is the app's. An item with `items` cannot have one, and an item has
   * one of `check` and `radio`, not both.
   */
  check?: MenuMark;
  /**
   * Whether it is on offer. A string is the reason, shown where the hint would be.
   *
   * A disabled item is drawn muted, the highlight steps over it, and neither a
   * click nor its mnemonic chooses it -- but it stays in the list, so a reader can
   * see that the thing exists and why it is not available now.
   */
  disabled?: boolean | string;
  /** Shown at the right of the row, muted: the key that does the same, usually. */
  hint?: string;
  /**
   * Which entry of its submenu is highlighted when the submenu opens: the current
   * choice of a submenu that offers a choice, such as a theme. `openMenu()`'s
   * option of the same name, read the same way -- see {@link MenuInitial}. Only an
   * item with `items` may have one.
   *
   * Without one, a submenu opened from the keys highlights its first entry on offer
   * and one the pointer opened highlights nothing until the pointer is over a row.
   * With one, it highlights that entry however it was opened, as a dropdown shows
   * its value -- so Enter after the pointer opened it chooses that entry, since the
   * keys are the deepest open menu's.
   */
  initial?: MenuInitial;
  /**
   * A submenu. An item with one opens it rather than being chosen, and draws an
   * arrow at its right.
   */
  items?: readonly MenuEntry<T>[];
  /**
   * Makes it a radio item: one of a group, of which the one that is on is current.
   * It takes what `check` takes and is drawn with a mark of its own. The group is
   * the run of radio items in one menu -- the menu does not turn the others off,
   * since the app holds the choice and `radio: () => sort.get() === 'size'` is
   * on for exactly one of them by construction.
   *
   * A menu whose entries are all radio items, with separators between, opens with
   * the current one highlighted unless it has an `initial` of its own, so the
   * choice is stated once. See {@link menuInitial}. An item with `items` cannot
   * have one, and an item has one of `check` and `radio`, not both.
   */
  radio?: MenuMark;
  /**
   * What it says. An `&` marks the next character as its mnemonic -- `Save &As`
   * is chosen with `a` -- and `&&` is an ampersand. Without one, the first
   * character is the mnemonic.
   */
  label: string;
  /** What the app reads back when it is chosen. A function is a fine value. */
  value?: T;
}
/**
 * A row of a menu: an item, or a separator.
 *
 * The separator is the prompts' own -- `separator()` from the prompt module (its home is `prompt-choice`), or
 * `{ separator: '' }` -- drawn as a line across the menu, with its label set into
 * the line when it has one that is not itself a line.
 */
type MenuEntry<T = unknown> = MenuItem<T> | Separator;
/**
 * Which entry a menu highlights when it opens: a position, or a function asked for
 * one each time that menu opens.
 *
 * A function is what a menu built once and opened many times wants -- a menubar's,
 * or a submenu in one -- since the choice that is current can change between two
 * openings: `() => THEMES.indexOf(theme.get())`. It is asked untracked, so an
 * effect that opens a menu does not come to depend on what it reads. What it
 * answers is not checked where the menu was built, which is the only place a
 * position can be, so an answer that is not the position of an entry -- `-1`, or
 * `undefined` for "none" -- counts as no `initial` at all rather than a throw from
 * the key that opened it. A position that is a separator or disabled highlights
 * nothing, whichever way it was given.
 */
type MenuInitial = number | (() => number | undefined);
/**
 * Whether a check or radio item is on: the value, anything with a `get()` -- a
 * `State` or a `Computed`, which is enough because a menu only reads it -- or a
 * function, read each time the menu opens and not tracked.
 */
type MenuMark = boolean | {
  get(): boolean;
} | (() => boolean);
/** Where a menu is put: the renderer, or any element that is the router's root. */
type MenuHost = ModalHost;
/**
 * What a menu is anchored to: an element it opens beside, or a cell it opens at.
 *
 * A cell is a context menu at the pointer -- the `x` and `y` of a mouse event,
 * which are the canvas's own cells and so the coordinates every box is in.
 */
type MenuAnchor = Element | {
  readonly x: number;
  readonly y: number;
};
interface MenuOptions<T = unknown> {
  /**
   * Draw the border, the pointer, the arrows and the marks with ASCII only. Defaults to what
   * `unicodeSupported()` says, the rule the modal and the tooltip keep.
   */
  ascii?: boolean;
  /** What it opens beside, or the cell it opens at. */
  at: MenuAnchor;
  /**
   * Which entry is highlighted when it opens: a position, or a function asked for
   * one as it opens, whose answer counts as none when it is not a position (see
   * {@link MenuInitial}). Defaults to the first one on offer. A position that is a
   * separator or disabled highlights nothing. A submenu takes its own `initial` on
   * the item that opens it.
   */
  initial?: MenuInitial;
  /** The router the keys come from. */
  input: InputRouter;
  /** What it offers. */
  items: readonly MenuEntry<T>[];
  /**
   * Classes put on the menu and on every submenu it opens, beside `sigil-menu`, so
   * a theme can style these menus apart from every other: `.files-menu
   * { background-color: blue }`. A menu is drawn on the root rather than inside
   * whatever opened it, so a rule written under that element cannot reach it.
   * Space-separated for several.
   */
  menuClass?: string;
  /**
   * The narrowest the menu is, border included, in cells. A dropdown passes the
   * width of its field, so the list is never narrower than what it opened from.
   */
  minWidth?: number;
  /** Called with the item that was chosen, after the menu has closed. */
  onSelect?: (item: MenuItem<T>) => void;
  /**
   * The side of an element anchor it opens on when there is room. Defaults to
   * `bottom`. Flipped to the other side when there is not, by `placeTooltip()`.
   */
  side?: TooltipSide;
}
interface MenuHandle<T = unknown> {
  /** Closes it with nothing chosen. Does nothing the second time. */
  close(): void;
  /** The same as `close()`, by the name every other handle uses. */
  dispose(): void;
  /** The box over the screen that holds the menu and its submenus. */
  readonly element: Element;
  /** Whether it is still open. */
  readonly open: boolean;
  /**
   * The item chosen, or `undefined` for a dismissal: Escape, a click outside,
   * Tab, `close()`, a resize, or the renderer it was opened over going.
   */
  readonly result: Promise<MenuItem<T> | undefined>;
}
/**
 * A label's text and its mnemonic, read out of the `&`.
 *
 * `&&` is an ampersand and never a mnemonic, and an `&` at the end marks nothing.
 * Without a marked character the first character is the mnemonic, with `at` left
 * `undefined` because nothing is drawn differently for it.
 *
 * @param label - The label as written.
 * @returns The text to draw, where the marked character is in it, and the letter.
 */
declare function parseMnemonic(label: string): {
  at: number | undefined;
  mnemonic: string | undefined;
  text: string;
};
/**
 * Throws unless a list is entries a menu can draw, all the way down.
 *
 * Asked where a list is handed over rather than where it is opened, by whatever
 * can: a menubar's menus open from a key handler, where a throw would be a key
 * that took the dispatch down with it.
 *
 * @param items - What was passed.
 */
declare function checkMenuEntries(items: unknown): void;
/**
 * Throws unless an `initial` is the position of one of a menu's entries, or a
 * function. Asked where the menu is built, with its entries, for the reason
 * `checkMenuEntries()` is.
 *
 * @param initial - What was passed.
 * @param count - How many entries the menu has.
 */
declare function checkMenuInitial(initial: unknown, count: number): void;
/**
 * The position an `initial` names now: a function asked, untracked, and an answer
 * that is not the position of one of `count` entries read as none.
 *
 * With no `initial` at all and the menu's `entries` passed, a menu that is a radio
 * group -- every entry a radio item or a separator, and at least one radio item --
 * names the first radio item that is on and on offer, so the app states its choice
 * once. An `initial` that was given always wins, and so does its answer of none: a
 * function that says nothing is current is not overruled by a radio item.
 *
 * @param initial - The option, already checked by `checkMenuInitial()`.
 * @param count - How many entries the menu has.
 * @param entries - The menu's entries, for the radio group's default.
 * @returns The position, or `undefined` for the menu's own default.
 */
declare function menuInitial(initial: MenuInitial | undefined, count: number, entries?: readonly MenuEntry[]): number | undefined;
/**
 * The classes a `menuClass` option names, refused where the component is built.
 *
 * Every entry point calls it when it is built, not when a menu opens, for the
 * reason `checkMenuEntries()` is called there: a menubar's or a dropdown's menu
 * opens from a key handler, after the session already holds the keys.
 *
 * @param value - What was passed.
 * @returns The class names, none if nothing was passed.
 */
declare function menuClasses(value: unknown): string[];
/**
 * The label drawn as three pieces, so the mnemonic can carry a class of its own.
 *
 * @param label - The label as written.
 * @param className - The class of the pieces.
 * @returns The pieces, in order, and the width they take.
 */
declare function labelParts(label: string, className: string): {
  parts: Element[];
  width: number;
};
/** What a menubar lends a session, so its titles answer while a menu is open. */
interface MenuBar {
  /** The title under a cell, or `-1`. */
  at(x: number, y: number): number;
  /** Which title's menu is open. */
  current(): number;
  /** Opens a title's menu in place of the one that is open. */
  show(index: number, how: "keys" | "pointer"): void;
  /** Opens the next title along that is on offer, wrapping. */
  step(by: 1 | -1): void;
  /** The title an Alt-letter names, or `-1`. */
  title(letter: string): number;
}
interface MenuSessionOptions<T> {
  ascii?: boolean;
  /** The menubar the session is for, if it is for one. */
  bar?: MenuBar;
  input: InputRouter;
  /** Classes put on every menu panel the session opens, submenus included. */
  menuClass?: string;
  /** Called once, when it closes, with what was chosen. */
  onClose(item: MenuItem<T> | undefined): void;
  /** Where it is drawn, and whose disposal closes it. */
  host: MenuHost;
}
/**
 * Open menus: a root one, its submenus, and who has the input while they are up.
 *
 * One per opening rather than one per menu, because a submenu, the menu it came
 * from and -- for a menubar -- the next title's menu are one thing to the reader:
 * Escape walks back through them, a click outside closes all of them, and they
 * hold the input as one layer.
 */
interface MenuSession<T> {
  /** The box over the screen that holds every open menu. */
  readonly element: Element;
  /** Closes everything, with `item` chosen or nothing. */
  finish(item?: MenuItem<T>): void;
  /** Whether it is open. */
  readonly open: boolean;
  /** Moves the highlight to what is under a cell, which a captured drag reports. */
  pointAt(x: number, y: number): void;
  /**
   * Opens a menu at the root, in place of whatever was open.
   *
   * @param items - What it offers.
   * @param at - What it is anchored to.
   * @param opts - Its side, its narrowest width, and what is highlighted.
   */
  root(items: readonly MenuEntry<T>[], at: MenuAnchor, opts?: {
    initial?: number;
    minWidth?: number;
    side?: TooltipSide;
  }): void;
  /** Chooses what is under a cell, if it is an item on offer, which is a drag released. */
  releaseAt(x: number, y: number): void;
}
/**
 * Opens a menu session over a host. The plumbing under `openMenu()`, the menubar
 * and the dropdown, exported so an ejected one of them can still build on it.
 *
 * @param opts - The host, the router, and what to call when it closes.
 * @returns The session, with nothing open in it until `root()` is called.
 */
declare function openMenuSession<T>(opts: MenuSessionOptions<T>): MenuSession<T>;
/**
 * Opens a menu beside an element or at a cell.
 *
 * @param host - The renderer, or the element the router was built over.
 * @param opts - The router, the items, and where it goes.
 * @returns The handle.
 */
declare function openMenu<T = unknown>(host: MenuHost, opts: MenuOptions<T>): MenuHandle<T>;
interface ContextMenuOptions<T = unknown> {
  /** Draw it with ASCII only. Defaults to what `unicodeSupported()` says. */
  ascii?: boolean;
  /** The router the right click and the keys come from. */
  input: InputRouter;
  /**
   * What it offers. A function is asked at each opening, with the element the
   * click landed on or the focus is on, so the menu can be about that.
   */
  items: readonly MenuEntry<T>[] | ((target: Element) => readonly MenuEntry<T>[]);
  /** Classes put on every menu it opens, submenus included; `openMenu()`'s option. */
  menuClass?: string;
  /** Called with the item chosen. */
  onSelect?: (item: MenuItem<T>, target: Element) => void;
}
interface ContextMenuHandle<T = unknown> {
  /** Takes it off the element, closing a menu it has open. */
  dispose(): void;
  /** The menu while one is open. */
  readonly menu: MenuHandle<T> | undefined;
}
/**
 * Gives an element a context menu: a right click inside it opens one at the
 * pointer, and Shift-F10 or the Menu key with the focus inside it opens one at the
 * focused element.
 *
 * The element's own hooks are left alone. The right click is heard through the
 * router's `onMouse()`, which sees what the tree did not stop -- so a control that
 * stops its own right click keeps it -- and also what the tree stopped with
 * `stop({ router: true })`, which opens the menu all the same. The keys are heard
 * through a binding.
 *
 * @param target - The element the menu is about.
 * @param opts - The router, the items, and what to do with a choice.
 * @returns The handle.
 */
declare function attachContextMenu<T = unknown>(target: Element, opts: ContextMenuOptions<T>): ContextMenuHandle<T>;
export { parseMnemonic as S, labelParts as _, MenuEntry as a, openMenu as b, MenuInitial as c, MenuOptions as d, MenuSession as f, checkMenuInitial as g, checkMenuEntries as h, MenuBar as i, MenuItem as l, attachContextMenu as m, ContextMenuOptions as n, MenuHandle as o, MenuSessionOptions as p, MenuAnchor as r, MenuHost as s, ContextMenuHandle as t, MenuMark as u, menuClasses as v, openMenuSession as x, menuInitial as y };