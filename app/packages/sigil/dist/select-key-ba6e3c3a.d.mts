import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { a as Separator, t as Choice } from "./prompt-choice-38fe980e.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
/** A choice offered by `selectKey()`. */
interface KeyChoice<T = unknown> extends Omit<Choice<T>, "description" | "selected"> {
  /**
   * The one character that answers with this choice. Case does not matter: `y`
   * and `Y` are one key, so two choices may not use both. Required unless the
   * prompt is `numbered`, which numbers the choices that have none.
   */
  key?: string;
}
/** What `selectKey()`'s list is made of: a choice, a heading, or a label to number. */
type KeyChoiceEntry<T = unknown> = KeyChoice<T> | Separator | string;
interface SelectKeyOptions<T> extends PromptOptions, AccessibleOptions {
  /**
   * What to offer. A string is a choice with that label, which has no key and so
   * needs `numbered`. A heading is drawn when the list is, and is not in the
   * `expand` line.
   */
  choices: readonly KeyChoiceEntry<T>[];
  /**
   * Show `(y/n/a/d/h)` instead of the list, and the list only once `h` or `?` is
   * pressed. Both are kept for that, so a choice may not use either.
   */
  expand?: boolean;
  /**
   * The key Enter answers with, which is marked in the list and capitalised in
   * the `expand` line. Without one Enter does nothing, as there is nothing
   * highlighted for it to take.
   */
  initial?: string;
  /**
   * Give each choice that has no `key` its place in the list as one, from `1`.
   * A choice past the ninth has no single digit to be and needs a key of its own.
   */
  numbered?: boolean;
  /**
   * An answer to start from: the choice whose `value` this is becomes the one
   * Enter answers with, and beats `initial`. Compared the way a `Map` compares
   * keys, and dropped -- leaving `initial` to decide -- when no choice on offer
   * holds it.
   */
  value?: T;
}
/**
 * Asks for one of a short list by pressing its key.
 *
 * @param opts - What to ask and what to offer.
 * @returns The chosen value.
 */
declare function selectKey<T = string>(opts: SelectKeyOptions<T>): Promise<T>;
export { selectKey as i, KeyChoiceEntry as n, SelectKeyOptions as r, KeyChoice as t };