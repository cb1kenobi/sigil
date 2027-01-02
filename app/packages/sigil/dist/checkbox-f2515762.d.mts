import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { n as ControlDescriber, t as ControlCondition } from "./control-08ac1fd1.mjs";
interface CheckboxProps {
  /**
   * Whether it is ticked.
   *
   * A boolean is where it starts. A `State<boolean>` is the value itself: Space
   * and a click write it, and an app that writes it ticks or unticks the box.
   * Defaults to unticked.
   */
  checked?: boolean | State<boolean>;
  /**
   * Whether it refuses to change.
   *
   * A disabled checkbox is out of the focus ring, ignores keys and clicks, and is
   * drawn in the muted role. A `State`, a `Computed` or a function is read live,
   * so the app can derive it. Defaults to `false`.
   */
  disabled?: ControlCondition;
  /**
   * What it says, beside the box. One line of plain text, which wraps under itself
   * where it is too long. Empty is allowed, for a checkbox labelled by something
   * around it, and then the box carries the focus role.
   */
  label: string;
  /** Called with the new value after Space or a click changed it. Not called for a write the app made. */
  onChange?: (checked: boolean) => void;
  /** The host box's own props: a class, a margin. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey" | "onMouse">;
}
/**
 * Builds a checkbox.
 *
 * @param props - The label, whether it is ticked, and the host's props.
 * @returns The host element, which is the focusable one.
 */
declare function Checkbox(props: CheckboxProps): Element;
/**
 * Describes a checkbox's key to a router, for a key-help footer.
 *
 * Scoped to the checkbox, which is the one element whose focus makes it apply.
 *
 * @param router - What to describe the keys to.
 * @param checkboxes - Hosts that `Checkbox()` returned.
 * @returns Takes every description back off.
 */
declare function describeCheckbox(router: ControlDescriber, ...checkboxes: readonly Element[]): () => void;
export { CheckboxProps as n, describeCheckbox as r, Checkbox as t };