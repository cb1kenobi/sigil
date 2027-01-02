import { K as BindingInfo, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
/**
 * Where a footer reads its keys from.
 *
 * A type and not the router's module, so that importing the footer does not put
 * the key router behind it: `InputRouter.bindings()` is the whole of what it
 * asks.
 */
interface KeyHelpSource {
  bindings(): readonly BindingInfo[];
}
interface KeyHelpOptions {
  /**
   * Whether to list every binding under its group, one to a line.
   *
   * A signal reads on every render, so an app wires `?` to `.set()` and the footer
   * follows. A plain boolean is a footer that never changes shape.
   */
  expanded?: boolean | State<boolean>;
  /**
   * The terminal whose width the short form is fitted to before the layout has
   * said how wide its box is. A frame tells the footer after its layout and before
   * it paints, so this is a guess no frame draws.
   */
  terminal?: {
    readonly width: number;
  };
  /**
   * How many columns the short form may use, where the app would rather say than
   * let the layout decide.
   *
   * Left out, the footer is fitted to the box the layout gives it and fitted again
   * whenever that box changes size, which is a terminal resize as much as anything.
   * Given, the layout is not asked: a number is that many columns for good, and a
   * function is asked again whenever the bindings or the focus change -- and not
   * on a resize unless it reads a signal the resize writes.
   */
  width?: number | (() => number);
}
/**
 * Prints a binding's keys, which may be a sequence.
 *
 * @param keys - The canonical spelling of one key or several, space separated.
 * @returns The printed keys, a space between each of a sequence.
 */
declare function keyLabel(keys: string): string;
/**
 * A footer listing the keys that are live, read from the bindings themselves.
 *
 * `↑/↓ move · enter select · q quit` cannot drift from what the keys do because
 * it is not written anywhere else: it is `InputRouter.bindings()`, read inside
 * an effect, so it follows the focus -- the focused element's `describe()`d keys
 * and its ancestors', after the app-wide ones -- and follows `bind()` and its
 * disposer. A binding with no description is not shown.
 *
 * The short form is one row and never wraps: what does not fit goes, lowest
 * priority first, and the row ends in `…`. The long form lists every binding
 * under its group.
 *
 * The room the short form fits into is the width the layout gives the footer,
 * learned through `onResize` the way `TextField` and the tabs row learn theirs, so
 * a resize refits it. It asks the layout for the width of every line rather than
 * of the ones it kept -- with a `max-width` of its container and no minimum -- so
 * the box it is given never depends on what it last chose to show: a footer in a
 * row is squeezed by what is beside it and offered the room back when there is
 * some, and one in a column is never wider than the column.
 *
 * @param router - Where the bindings come from.
 * @param opts - Which form, and how wide.
 * @returns The footer.
 */
declare function keyHelp(router: KeyHelpSource, opts?: KeyHelpOptions): Element;
/**
 * How `describeListView()`, `describeTreeListView()`, `describeDataTable()` and
 * `describeTreemap()` word the keys they describe, given after the hosts as a plain
 * object: a class instance is not read as options, for the reason `describedHosts()`
 * gives.
 */
interface DescribeListViewOptions {
  /**
   * What Enter does, for a list with an `onActivate` -- `show`, `map it`, `edit`.
   * Defaults to `open`, which is translated; a word given here is shown as it was
   * given, since what the app calls its own action is the app's to translate. A list
   * with no `onActivate` claims no Enter, and this does not make it describe one.
   */
  activate?: string;
}
/**
 * The hosts a describer was handed and the options after them, the options checked.
 *
 * Only the last argument may be options, and only a plain object is -- one whose
 * prototype is `null` or a realm's `Object.prototype`, so a literal from a `vm`
 * context counts. Anything else is left among the hosts for the describer to refuse
 * by its own name: an array of hosts, or an element from a second copy of the
 * package, which is not an `Element` here and would otherwise be taken for options
 * with no word and dropped. A class instance is refused the same way, which is the
 * price of telling a foreign element from options without guessing at its shape.
 * Shared by every describer that takes
 * {@link DescribeListViewOptions}, so the four cannot come to read it differently.
 * Here beside the footer rather than in the list view's module, which re-exports it,
 * so that a describer with no list in it -- the treemap's -- does not load one.
 *
 * @param args - What followed the router.
 * @returns The hosts, and the options, checked.
 */
declare function describedHosts(args: readonly (Element | DescribeListViewOptions)[]): {
  hosts: readonly Element[];
  options: DescribeListViewOptions;
};
export { keyHelp as a, describedHosts as i, KeyHelpOptions as n, keyLabel as o, KeyHelpSource as r, DescribeListViewOptions as t };