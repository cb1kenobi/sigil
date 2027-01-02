import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { a as Written, n as ControlDescriber, t as ControlCondition } from "./control-08ac1fd1.mjs";
import { t as Choice } from "./prompt-choice-38fe980e.mjs";
/**
 * One option: the fields of a `select()` choice that a radio set draws, so one
 * list of choices can be handed to either.
 */
type RadioOption<T = unknown> = Pick<Choice<T>, "disabled" | "hint" | "label" | "value">;
interface RadioSetProps<T = unknown> {
  /** Whether the options are a column, one per line, or a row. Defaults to a column. */
  direction?: "column" | "row";
  /**
   * Whether the whole set refuses to change.
   *
   * A disabled set is out of the focus ring, ignores keys and clicks, and is drawn
   * in the muted role. A `State`, a `Computed` or a function is read live, so the
   * app can derive it. Defaults to `false`. A set whose every option is disabled is
   * disabled too, since nothing in it can be chosen.
   */
  disabled?: ControlCondition;
  /** Called with the option's value after a key or a click selected it. Not called for a write the app made. */
  onChange?: (value: T) => void;
  /**
   * The options, in order. A string is an option whose label is its value. A
   * `disabled` option is drawn muted with its reason beside it, the arrows step
   * over it and a click does nothing.
   */
  options: readonly (RadioOption<T> | string)[];
  /** The host box's own props: a class, a margin. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey">;
  /**
   * The value of the option that is selected.
   *
   * A value is where it starts. A `State` is the value itself: the keys and the
   * mouse write it, and an app that writes it selects the option holding that
   * value -- or none, for a value no option holds. A `Computed` is refused,
   * since the set writes the value and a `Computed` cannot be written. Compared
   * the way a `Map` compares keys. Defaults to none selected.
   */
  value?: State<T | undefined> | State<T> | Written<T>;
}
/**
 * Builds a radio set.
 *
 * @param props - The options, which is selected, and the host's props.
 * @returns The host element, which is the focusable one.
 */
declare function RadioSet<T = string>(props: RadioSetProps<T>): Element;
/**
 * Describes a radio set's keys to a router, for a key-help footer.
 *
 * The arrows along the set's own direction -- Up and Down for a column, Left and
 * Right for a row -- and Space. Home and End are not described: two more entries
 * in a footer for what the README says once. Scoped to the set.
 *
 * @param router - What to describe the keys to.
 * @param sets - Hosts that `RadioSet()` returned.
 * @returns Takes every description back off.
 */
declare function describeRadioSet(router: ControlDescriber, ...sets: readonly Element[]): () => void;
export { describeRadioSet as i, RadioSet as n, RadioSetProps as r, RadioOption as t };