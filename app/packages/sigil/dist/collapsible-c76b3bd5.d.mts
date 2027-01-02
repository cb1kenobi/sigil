import { n as ElementProps, q as DescribeOptions, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
/**
 * An exclusive group: opening one member closes every other.
 *
 * Opaque, because the members are each collapsible's own `open` signal and the
 * group is only the rule between them -- there is no second record of which one
 * is open for the two to disagree about.
 */
interface CollapsibleGroup {
  /** Closes every member. */
  closeAll(): void;
}
interface CollapsibleProps {
  /**
   * Draw the marker with ASCII only, `>` and `v`. Defaults to what
   * `unicodeSupported()` says, which is the rule `outline()` and the charts keep.
   */
  ascii?: boolean;
  /** The body. Built once, whether the section starts open or not. */
  children?: () => Element;
  /**
   * An exclusive group to belong to.
   *
   * Opening a member closes the others, whether it was opened by a key, a click
   * or a `set(true)` on its signal. Closing the open one leaves none open.
   */
  group?: CollapsibleGroup;
  /**
   * Whether the section is open.
   *
   * A boolean is where it starts. A `State<boolean>` is the state itself: the
   * keys and the mouse write it, and an app that writes it opens or closes the
   * section, which is the shape `keyHelp()`'s `expanded` already has. Defaults to
   * closed.
   */
  open?: boolean | State<boolean>;
  /** The host box's own props: a class, a margin, a width. */
  props?: ElementProps;
  /** What the title says. */
  title: string;
}
/** Where a section's keys are described, which is the whole of what is asked of a router. */
interface CollapsibleDescriber {
  describe(keys: string, opts: DescribeOptions): () => void;
}
/**
 * Makes an exclusive group, which is what an accordion is.
 *
 * @returns The group, to pass as `group` to each member.
 */
declare function collapsibleGroup(): CollapsibleGroup;
/**
 * Builds a collapsible section.
 *
 * @param props - The title, whether it is open, the body, and the host's props.
 * @returns The host element.
 */
declare function Collapsible(props: CollapsibleProps): Element;
/**
 * Describes a section's keys to a router, for a key-help footer.
 *
 * Scoped to the title, which is the one element whose focus makes the keys
 * apply. A helper rather than an option because a router is built from the tree
 * the section is in, so it does not exist yet while the section is being built.
 *
 * @param router - What to describe the keys to.
 * @param sections - Hosts that `Collapsible()` returned.
 * @returns Takes every description back off.
 */
declare function describeCollapsible(router: CollapsibleDescriber, ...sections: readonly Element[]): () => void;
export { collapsibleGroup as a, CollapsibleProps as i, CollapsibleDescriber as n, describeCollapsible as o, CollapsibleGroup as r, Collapsible as t };