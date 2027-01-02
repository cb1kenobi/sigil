import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { t as ControlCondition } from "./control-08ac1fd1.mjs";
interface TextFieldProps {
  /**
   * Whether the field refuses input.
   *
   * A disabled field is out of the focus ring, takes no key and no paste, and is
   * drawn in the muted role. A `State`, a `Computed` or a function is read live,
   * so the app can derive it. Defaults to `false`.
   */
  disabled?: ControlCondition;
  /**
   * What is drawn in place of each column of the value, for a password.
   *
   * A column count rather than a substitution, which is the `password()` prompt's
   * rule: a two-column character is two of these. One holding a control character
   * throws a `TypeError`.
   */
  mask?: string;
  /** Called with the value after every edit that changed it. Not called for a write the app made. */
  onChange?: (value: string) => void;
  /**
   * Called with the value when Enter is pressed.
   *
   * Given, Enter is the field's and stops there. Absent, Enter is not claimed and
   * goes on to whatever is around the field -- a form, or a dialog's own key.
   */
  onSubmit?: (value: string) => void;
  /** Shown, muted, while the value is empty. */
  placeholder?: string;
  /** The host box's own props: a class, a margin, a `flex-grow`. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey" | "onPaste" | "onResize">;
  /**
   * The value.
   *
   * A string is where it starts. A `State<string>` is the value itself: the keys
   * write it, and an app that writes it changes what the field shows, with the
   * caret moved to the end. Defaults to empty.
   */
  value?: string | State<string>;
  /**
   * How many columns the field takes. Defaults to what the layout gives it --
   * the whole width in a column, and in a row its whole value and the caret, or
   * the placeholder while it is empty, shrinking to its share where the row is
   * short. A `flex-grow` gives it the rest of a row instead.
   */
  width?: number;
}
/**
 * Builds a single-line text field.
 *
 * @param props - The value, the callbacks, and the host's props.
 * @returns The host element, which is the focusable one.
 */
declare function TextField(props?: TextFieldProps): Element;
export { TextFieldProps as n, TextField as t };