import { n as ElementProps, q as DescribeOptions, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
/**
 * Something read live: anything with a `get()` -- a `State`, a `Computed` -- or a
 * function, read inside an effect so the row follows it.
 */
type TabsLive<T> = {
  get(): T;
} | (() => T);
/** One tab: its label, and the panel it shows. */
interface Tab {
  /**
   * The panel, built once, when the tab first appears, whether it is the active tab
   * or not, and disposed when the tab is taken out of a live list. A tab with no
   * panel is a label only, which is what {@link tabRowView} takes.
   */
  children?: () => Element;
  /**
   * What the tab says. One line: escape sequences and line breaks are taken out.
   * A `State`, a `Computed` or a function is read live, so the label can change --
   * a mark coming and going -- without the tabs being built again.
   */
  label: string | TabsLive<string>;
}
/** What a row reads its labels from: an array, or a live one, which may be empty. */
type TabLabels = readonly string[] | TabsLive<readonly string[]>;
interface TabsProps {
  /**
   * Which tab is active, as a zero-based index.
   *
   * A number is where it starts. A `State<number>` is the state itself: the keys
   * and the mouse write it, and an app that writes it switches the tab -- the shape
   * `Collapsible`'s `open` has. An index past either end is read as the nearest
   * tab rather than refused, since an app writes it. Defaults to the first.
   */
  active?: number | State<number>;
  /**
   * Draw the row with ASCII only. Defaults to what `unicodeSupported()` says, which
   * is the rule `Collapsible` and the charts keep.
   */
  ascii?: boolean;
  /** The host box's own props: a class, a margin, a width, a height. */
  props?: ElementProps;
  /**
   * The tabs, in order. An array is at least one, and fixed.
   *
   * A `State`, a `Computed` or a function is read live, and may be empty: a tab
   * that appears has its panel built, one that goes has it removed and disposed,
   * and one kept -- the same object, wherever it moved -- keeps its panel and what
   * is in it. `active` is a position, so an app taking out a tab before the active
   * one writes `active` too, as it would to keep any other position.
   */
  tabs: readonly Tab[] | TabsLive<readonly Tab[]>;
}
interface TabRowProps {
  /** As {@link TabsProps.active}. */
  active?: number | State<number>;
  /** As {@link TabsProps.ascii}. */
  ascii?: boolean;
  /**
   * The labels, in order. An array is at least one, and fixed; a `State`, a
   * `Computed` or a function is read live and may be empty, and an empty row draws
   * nothing and leaves the focus ring until it has a tab again.
   */
  labels: TabLabels;
  /** The row's own props. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey" | "onResize">;
}
/** Where a row's keys are described, which is the whole of what is asked of a router. */
interface TabsDescriber {
  describe(keys: string, opts: DescribeOptions): () => void;
}
/**
 * Builds the row of tabs on its own.
 *
 * The labels, one line, and under them a rule with the active tab's stretch of it
 * drawn heavy and in the accent. The width is the one the layout gives the row
 * rather than one passed in, learned through `onResize`, so a row that is too
 * narrow for its labels scrolls to keep the active one in view and shows `‹` or
 * `›` on the side that is clipped. A row in a layout that sizes it to its content
 * -- a child of a flex row with no width -- is never too narrow, and shows all of
 * it.
 *
 * @param props - The labels, which is active, and the host's props.
 * @returns The row, which is the focusable element and carries the keys.
 */
declare function tabRowView(props: TabRowProps): Element;
/**
 * Builds tabs: the row, and the panels it switches.
 *
 * @param props - The tabs, which is active, and the host's props.
 * @returns The host element, a column of the row over the panels.
 */
declare function Tabs(props: TabsProps): Element;
/**
 * The active tab of a row or of tabs, as the state that holds it.
 *
 * For an app that passed a number, which starts the tabs somewhere and hands the
 * state to nobody: read it with `.get()`, switch tabs with `.set()`.
 *
 * @param host - What `Tabs()` or `tabRowView()` returned.
 * @returns The state.
 */
declare function tabsActive(host: Element): State<number>;
/**
 * Describes a row's keys to a router, for a key-help footer.
 *
 * Scoped to the row, which is the one element whose focus makes the keys apply.
 * The digits are not described: nine more entries in a footer to say what "1 to 9"
 * says in a README.
 *
 * @param router - What to describe the keys to.
 * @param tabs - Hosts or rows that `Tabs()` or `tabRowView()` returned.
 * @returns Takes every description back off.
 */
declare function describeTabs(router: TabsDescriber, ...tabs: readonly Element[]): () => void;
export { TabsDescriber as a, describeTabs as c, Tabs as i, tabRowView as l, TabLabels as n, TabsLive as o, TabRowProps as r, TabsProps as s, Tab as t, tabsActive as u };