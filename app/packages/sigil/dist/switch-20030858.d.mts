import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { n as ControlDescriber, t as ControlCondition } from "./control-08ac1fd1.mjs";
interface SwitchProps {
  /** What the `true` state is called. Defaults to `on`, the `toggle()` prompt's word. */
  active?: string;
  /**
   * Whether it refuses to change.
   *
   * A disabled switch is out of the focus ring, ignores keys and clicks, and is
   * drawn in the muted role. A `State`, a `Computed` or a function is read live,
   * so the app can derive it. Defaults to `false`.
   */
  disabled?: ControlCondition;
  /** What the `false` state is called. Defaults to `off`. */
  inactive?: string;
  /**
   * What it says, before the two states. One line of plain text. Without one the
   * current state's name carries the focus role.
   */
  label?: string;
  /** Called with the new value after a key or a click changed it. Not called for a write the app made. */
  onChange?: (value: boolean) => void;
  /** The host box's own props: a class, a margin. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey" | "onMouse">;
  /**
   * Which state it is in: `true` for the active one.
   *
   * A boolean is where it starts. A `State<boolean>` is the value itself: the keys
   * and the mouse write it, and an app that writes it moves the switch. Defaults
   * to `false`, the left-hand state, which is `toggle()`'s default too.
   */
  value?: boolean | State<boolean>;
}
/**
 * Builds a switch.
 *
 * @param props - The value, the names of the two states, and the host's props.
 * @returns The host element, which is the focusable one.
 */
declare function Switch(props?: SwitchProps): Element;
/**
 * Describes a switch's keys to a router, for a key-help footer.
 *
 * Left and Right are described by the names of the states they pick, so a footer
 * reads `← off · → on` -- or `← light · → dark`. Scoped to the switch.
 *
 * @param router - What to describe the keys to.
 * @param switches - Hosts that `Switch()` returned.
 * @returns Takes every description back off.
 */
declare function describeSwitch(router: ControlDescriber, ...switches: readonly Element[]): () => void;
export { SwitchProps as n, describeSwitch as r, Switch as t };