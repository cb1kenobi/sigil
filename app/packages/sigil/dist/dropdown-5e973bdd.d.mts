import { Z as InputRouter, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { a as Written, t as ControlCondition } from "./control-08ac1fd1.mjs";
import { n as ChoiceEntry } from "./prompt-choice-38fe980e.mjs";
interface DropdownProps<T = unknown> {
  /** Draw the arrow and the list with ASCII only. Defaults to what `unicodeSupported()` says. */
  ascii?: boolean;
  /**
   * Whether it refuses input. A disabled dropdown is out of the focus ring, opens
   * nothing and is drawn muted. A `State`, a `Computed` or a function is read live,
   * so the app can derive it. Defaults to `false`.
   */
  disabled?: ControlCondition;
  /** The router the keys come from, which the list needs to hold them while it is open. */
  input: InputRouter;
  /**
   * Classes put on the list it opens, beside `sigil-menu` -- the field's own class
   * is `props.class`. The list is drawn on the root rather than inside the field,
   * so a rule under the field cannot reach it. Space-separated for several.
   */
  menuClass?: string;
  /** Called with the value after a pick that changed it. Not called for a write the app made. */
  onChange?: (value: T) => void;
  /** The choices: strings, `Choice`s, and separators, as `select()` takes them. */
  options: readonly ChoiceEntry<T>[];
  /** Shown, muted, while nothing is chosen. */
  placeholder?: string;
  /** The field's own props: a class, a margin. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey" | "onMouse">;
  /**
   * The value.
   *
   * A value is where it starts; a `State` is the value itself, written by a pick
   * and read live, so an app that writes it changes what the field shows. A value
   * no choice has shows the placeholder. A `Computed` is refused, since a pick
   * writes the value and a `Computed` cannot be written. Defaults to nothing chosen.
   */
  value?: State<T | undefined> | Written<T>;
  /**
   * How many columns the field takes, brackets and arrow included. Defaults to
   * what the widest choice needs, so the field does not change width as the
   * value does.
   */
  width?: number;
}
/**
 * Builds a dropdown select.
 *
 * @param props - The router, the choices and the value.
 * @returns The field, which is the focusable element.
 */
declare function Dropdown<T = unknown>(props: DropdownProps<T>): Element;
export { DropdownProps as n, Dropdown as t };