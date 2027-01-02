import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { t as Choice } from "./prompt-choice-38fe980e.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
interface GroupMultiselectOptions<T> extends PromptOptions, AccessibleOptions {
  /**
   * What to offer, as group name to the choices under it. Groups are listed in
   * the order the object holds them. A choice is what `multiselect()` takes:
   * `disabled` and `selected` mean the same, and a `description` is shown while it
   * is highlighted. A separator is not allowed -- the groups are the headings.
   */
  choices: Readonly<Record<string, readonly (Choice<T> | string)[]>>;
  /**
   * Whether the cursor wraps from one end of the list to the other. Defaults to
   * `true`; `false` stops it at the first and last row on offer.
   */
  loop?: boolean;
  /** Refuse more than this many choices. Unlimited if omitted. Groups are not counted. */
  max?: number;
  /** Refuse fewer than this many. Defaults to 0, or 1 when `required`. */
  min?: number;
  /** Refuse an empty selection. Defaults to `false`. Same as `min: 1`. */
  required?: boolean;
  /**
   * Whether a group's heading can be ticked. Defaults to `true`. `false` makes a
   * heading a heading: the cursor steps over it and only the choices under it can
   * be ticked.
   */
  selectableGroups?: boolean;
  /**
   * An answer to start from: exactly the choices on offer whose `value` is in it
   * start ticked, and every `selected` is ignored -- what `multiselect()` does with
   * one. A value no choice on offer holds is dropped.
   */
  value?: readonly T[];
}
/**
 * Asks for any number of a list that has groups.
 *
 * @param opts - What to ask and what to offer.
 * @returns The chosen values, in the order they are listed.
 */
declare function groupMultiselect<T = string>(opts: GroupMultiselectOptions<T>): Promise<T[]>;
export { groupMultiselect as n, GroupMultiselectOptions as t };