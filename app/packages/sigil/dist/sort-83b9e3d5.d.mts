import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { t as Choice } from "./prompt-choice-38fe980e.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
interface SortOptions<T> extends PromptOptions, AccessibleOptions {
  /**
   * What to put in order, in the order it starts in. A choice marked `disabled`
   * is pinned: it keeps its place in the list, cannot be picked up, and the rows
   * around it move past it.
   */
  choices: readonly (Choice<T> | string)[];
  /**
   * Which row starts highlighted, by index into `choices`. Defaults to 0. A
   * disabled choice is passed over for the next one that can be moved.
   */
  initial?: number;
  /**
   * Whether the highlight wraps from one end of the list to the other. Defaults
   * to `true`. A row being carried never wraps, whatever this says.
   */
  loop?: boolean;
  /**
   * How many rows the list may take. Defaults to what the terminal has left under
   * the question.
   */
  rows?: number;
  /**
   * An answer to start from: the order the list opens in. The rows it names come
   * first, in its order, and the rest after them in theirs; a pinned row keeps
   * its place either way, and a value no movable row holds is dropped.
   */
  value?: readonly T[];
}
/**
 * Asks for a list put in order.
 *
 * Up and Down move the highlight; **Space picks the highlighted row up**, and
 * while it is held Up and Down move the row itself, with the highlight going
 * along. Space puts it down again. Home and End send it to the top or bottom, and
 * Page Up and Page Down carry it a screen at a time. Enter answers either way: a
 * row still in hand stays where it was carried to. Alt or Shift with Up or Down
 * moves a row one place without picking it up.
 *
 * @param opts - What to ask, and what to put in order.
 * @returns The values, in the order the person left them.
 */
declare function sort<T = string>(opts: SortOptions<T>): Promise<T[]>;
export { sort as n, SortOptions as t };