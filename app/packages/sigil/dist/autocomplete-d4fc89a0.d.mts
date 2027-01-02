import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { t as Choice } from "./prompt-choice-38fe980e.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
/**
 * Asks for the choices a term leads to.
 *
 * `signal` is aborted when the term changes, or when the prompt ends, so a lookup
 * that can be cancelled -- `fetch()` takes the signal directly -- stops costing
 * anything the moment its answer could not be used. A call that is aborted has
 * its result thrown away whether or not it honoured the signal, so a source that
 * ignores it is merely wasteful, never wrong.
 *
 * It is called with `''` before anything is typed, so the prompt opens with
 * whatever the source offers for no term at all.
 */
type AutocompleteSource<T> = (term: string, signal: AbortSignal) => Promise<readonly (Choice<T> | string)[]> | readonly (Choice<T> | string)[];
/**
 * What a source answers when the term is a place in a line rather than the line.
 *
 * `AutocompleteSource` is asked for the choices a whole field leads to, and a REPL
 * completes one word of a longer line -- so the answer also says which part of the
 * line the choice replaces. `from` and `to` are offsets into the line the source
 * was given, `from <= to`, and a chosen item's text goes where `line.slice(from, to)`
 * was. The items are the same `Choice` or string the prompt takes: the label is
 * what is listed, the value (the label, if it has none) is what is inserted, and
 * the hint is the dimmed word after it.
 */
interface AutocompleteRange<T = string> {
  /** Where the replaced part of the line starts. */
  from: number;
  /** What is on offer, best first. */
  items: readonly (Choice<T> | string)[];
  /** Where the replaced part of the line ends. */
  to: number;
}
/**
 * Asks for the choices a place in a line leads to (`Repl`'s completion provider).
 *
 * The same contract as `AutocompleteSource` -- `signal` is aborted when the line
 * changes, so a lookup that can be cancelled stops costing anything and a result
 * that arrives after it is thrown away whether or not it honoured the signal --
 * with the line and the caret in place of the term, and a range in place of a
 * bare list. An answer of nothing is no completions.
 */
type AutocompleteRangeSource<T = string> = (line: string, cursor: number, signal: AbortSignal) => Promise<AutocompleteRange<T> | undefined> | AutocompleteRange<T> | undefined;
interface AutocompleteOptions<T> extends PromptOptions, AccessibleOptions {
  /**
   * What to offer, filtered by what is typed. Give this or `source`, not both.
   * A choice marked `disabled` is left out, and a list of nothing else is refused
   * the way an empty one is.
   */
  choices?: readonly (Choice<T> | string)[];
  /** The text the field starts with. Defaults to nothing. */
  initial?: string;
  /** Shown dimmed when nothing has been typed. */
  placeholder?: string;
  /**
   * How many rows the list may take. Defaults to what the terminal has left under
   * the question.
   */
  rows?: number;
  /**
   * Looks the choices up instead of filtering a list. The result is shown as it
   * is: the source is the filter, so nothing is re-ranked here.
   *
   * There is no debounce. Calling a server per keystroke is the caller's trade
   * to make, and the signal is what makes the cheap answer -- wait a moment, then
   * look -- possible to write; see the README for the recipe. A choice it returns
   * marked `disabled` is left out of what is shown.
   */
  source?: AutocompleteSource<T>;
  /**
   * Checks the chosen value. Return a string to refuse it with that message,
   * or anything falsy to accept.
   */
  validate?: (value: T) => string | undefined | false | Promise<string | undefined | false>;
  /**
   * An answer to start from: the choice whose `value` this is starts highlighted
   * in the first list on offer -- the one `choices` gives for `initial`, or what
   * the source answers first. Compared the way a `Map` compares keys, and dropped
   * when that list does not hold it or a key is pressed before it arrives.
   */
  value?: T;
}
interface AutocompleteMultiselectOptions<T> extends Omit<AutocompleteOptions<T>, "validate" | "value"> {
  /** Refuse more than this many. Unlimited if omitted. */
  max?: number;
  /** Refuse fewer than this many. Defaults to 0, or 1 when `required`. */
  min?: number;
  /** Refuse an empty selection. Defaults to `false`. Same as `min: 1`. */
  required?: boolean;
  /**
   * Checks the chosen values, in the order they will be returned. Return a string
   * to refuse them with that message, or anything falsy to accept.
   */
  validate?: (values: T[]) => string | undefined | false | Promise<string | undefined | false>;
  /**
   * An answer to start from: these values start ticked, and every `selected` is
   * ignored. From `choices`, a value no choice holds is dropped. From a source,
   * which has no list to check against until it is asked, each is ticked as it is
   * -- shown by its own `String()` until the source hands back the choice that
   * holds it, which then takes its place.
   */
  value?: readonly T[];
}
/**
 * Asks for one of a list, narrowed as the answer is typed.
 *
 * Up and Down move through what is left, wrapping, and Enter answers with the
 * highlighted choice's value -- its label, if it has none. Tab copies the
 * highlighted label into the field, which is how a long name is finished without
 * typing the rest of it. A term that leaves nothing shows a message and Enter
 * does nothing until something is on offer, rather than answering with a row that
 * is not there.
 *
 * A source that rejects shows its message under the field and the prompt carries
 * on: the next keystroke asks again, which is the recovery from a lookup that
 * failed for a reason that may not last.
 *
 * @param opts - What to ask, and where the choices come from.
 * @returns The chosen value.
 */
declare function autocomplete<T = string>(opts: AutocompleteOptions<T>): Promise<T>;
/**
 * Asks for any number of a list, narrowed as the answer is typed.
 *
 * Everything `autocomplete()` does, with a tick box on each row. **Space ticks or
 * unticks the highlighted choice** -- which is why a space cannot be typed into the
 * field, though one can be pasted -- and **Enter confirms what is ticked** rather
 * than taking the highlighted row. The ticks belong to the choices and not to the
 * list on screen, so a choice the term has since filtered out stays ticked, and the
 * line under the list counts the ones that are out of sight.
 *
 * A choice is ticked by its `value`, compared the way a `Map` compares keys: two
 * rows with one value are one choice, and a source that hands back a fresh object
 * for what is the same thing each time is not recognised as having done so. A
 * `selected` choice starts ticked, in `choices` only -- a source is asked again on
 * every keystroke and would otherwise tick it again after it was unticked.
 *
 * @param opts - What to ask, and where the choices come from.
 * @returns The chosen values, in the order they are listed -- or, for a source,
 *   the order they were ticked in, since it has no list order to speak of.
 */
declare function autocompleteMultiselect<T = string>(opts: AutocompleteMultiselectOptions<T>): Promise<T[]>;
export { AutocompleteSource as a, AutocompleteRangeSource as i, AutocompleteOptions as n, autocomplete as o, AutocompleteRange as r, autocompleteMultiselect as s, AutocompleteMultiselectOptions as t };