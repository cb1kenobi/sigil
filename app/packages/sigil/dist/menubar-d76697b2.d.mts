import { Z as InputRouter, n as ElementProps, t as Element } from "./index-3696d4eb.mjs";
import { a as MenuEntry, c as MenuInitial, l as MenuItem } from "./menu-d3f678a7.mjs";
/** One title of a menubar and the menu it opens. */
interface MenubarMenu<T = unknown> {
  /** Whether it can be opened. A disabled title is drawn muted and is skipped. */
  disabled?: boolean;
  /**
   * Which entry is highlighted when the menu opens, by position, or a function
   * asked for one each time it opens -- `openMenu()`'s option, read as
   * {@link MenuInitial} says. A bar's menus are built once, so a function is how
   * one opens on what is current now. Without one, a menu opened from the keys
   * highlights its first entry on offer and one opened by the pointer nothing.
   */
  initial?: MenuInitial;
  /** What its menu offers. */
  items: readonly MenuEntry<T>[];
  /** What the title says. An `&` marks the letter Alt opens it with. */
  label: string;
}
interface MenubarProps<T = unknown> {
  /** Draw the menus with ASCII only. Defaults to what `unicodeSupported()` says. */
  ascii?: boolean;
  /** The router the keys come from. */
  input: InputRouter;
  /**
   * Whether F10 and the Alt-letters open the menus. Defaults to `true`.
   *
   * `false` leaves the bar to the pointer and to `menubarControl()`, for an app
   * that has its own use for those keys.
   */
  keys?: boolean;
  /**
   * Classes put on every menu its titles open, submenus included -- the bar's own
   * class is `props.class`. A menu is drawn on the root rather than inside the bar,
   * so `.mybar .sigil-menu` cannot reach it and this is how to style the two
   * together. Space-separated for several.
   */
  menuClass?: string;
  /** The titles, in order. */
  menus: readonly MenubarMenu<T>[];
  /** Called with the item chosen, after the menu has closed. */
  onSelect?: (item: MenuItem<T>) => void;
  /** The bar's own props: a class, a margin. Geometry only, never a colour. */
  props?: ElementProps;
}
/** What `menubarControl()` hands back. */
interface MenubarControl {
  /** Closes the open menu, if one is. */
  close(): void;
  /** Takes the bar's keys off the router and closes its menu. Called for you on unmount. */
  dispose(): void;
  /**
   * Opens a title's menu, with its `initial` or else its first item highlighted,
   * the way F10 does.
   *
   * @param index - Which title. Defaults to the first one on offer.
   */
  open(index?: number): void;
  /** Which title's menu is open, or `undefined`. */
  readonly openIndex: number | undefined;
}
/**
 * The control of a bar `Menubar()` built.
 *
 * @param host - What `Menubar()` returned.
 * @returns The control, or `undefined` for an element no menubar built.
 */
declare function menubarControl(host: Element): MenubarControl | undefined;
/**
 * Builds a menubar.
 *
 * @param props - The router, the titles and their menus, and what to do with a choice.
 * @returns The bar, a row to put at the top of the app.
 */
declare function Menubar<T = unknown>(props: MenubarProps<T>): Element;
export { menubarControl as a, MenubarProps as i, MenubarControl as n, MenubarMenu as r, Menubar as t };