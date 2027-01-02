import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { n as ControlDescriber, t as ControlCondition } from "./control-08ac1fd1.mjs";
interface ButtonProps {
  /**
   * Whether the button refuses to be pressed.
   *
   * A disabled button is out of the focus ring, ignores keys and clicks, and is
   * drawn in the muted role. A `State`, a `Computed` or a function is read live,
   * so the app can derive it. Defaults to `false`.
   */
  disabled?: ControlCondition;
  /** What the button says. One line: escape sequences and line breaks are taken out. */
  label: string;
  /** Called when it is pressed: Enter or Space while it has the focus, or a left click. */
  onPress?: () => void;
  /** The host box's own props: a class, a margin. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey" | "onMouse">;
}
/**
 * Builds a button.
 *
 * @param props - The label, what pressing it does, and the host's props.
 * @returns The host element, which is the focusable one.
 */
declare function Button(props: ButtonProps): Element;
/**
 * Describes a button's keys to a router, for a key-help footer.
 *
 * Scoped to the button, which is the one element whose focus makes the keys
 * apply. A helper rather than an option because a router is built from the tree
 * the button is in, so it does not exist yet while the button is being built.
 *
 * @param router - What to describe the keys to.
 * @param buttons - Hosts that `Button()` returned.
 * @returns Takes every description back off.
 */
declare function describeButton(router: ControlDescriber, ...buttons: readonly Element[]): () => void;
export { ButtonProps as n, describeButton as r, Button as t };