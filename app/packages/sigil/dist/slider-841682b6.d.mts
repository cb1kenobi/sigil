import { q as DescribeOptions, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { t as ControlCondition } from "./control-08ac1fd1.mjs";
interface SliderProps {
  /**
   * Draw the track with ASCII only. Defaults to what `unicodeSupported()` says,
   * which is the rule `Tabs` and `Collapsible` keep.
   */
  ascii?: boolean;
  /**
   * Whether the slider refuses input.
   *
   * A disabled slider is out of the focus ring, takes no key and no press, and is
   * drawn in the muted role. A `State`, a `Computed` or a function is read live,
   * so the app can derive it. Defaults to `false`.
   */
  disabled?: ControlCondition;
  /**
   * Draws a readout of the value after the track, as this returns it: `${v}%`, a
   * time, a unit.
   *
   * The readout is as wide as the widest thing this returns over the range, so
   * the track does not move as the value does. Absent, there is no readout.
   */
  format?: (value: number) => string;
  /** The top of the range. Defaults to 100. */
  max?: number;
  /** The bottom of the range. Defaults to 0. */
  min?: number;
  /** Called with the value after a key or the pointer moved it. Not called for a write the app made. */
  onChange?: (value: number) => void;
  /**
   * How far Page Up and Page Down move, in the value's own units, rounded to whole
   * steps and never less than one. Defaults to a tenth of the range.
   */
  page?: number;
  /** The host box's own props: a class, a margin, a width. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey">;
  /**
   * The size of one step. The value is always `min` plus a whole number of them,
   * so the top of the range is the last step at or under `max`. Defaults to 1, and
   * must be no larger than `max` minus `min`, the default included.
   */
  step?: number;
  /**
   * The value.
   *
   * A number is where it starts. A `State<number>` is the value itself: the keys
   * and the pointer write it, and an app that writes it moves the thumb. A value
   * outside the range, or between two steps, is drawn at the nearest step rather
   * than refused, since an app writes it. Defaults to `min`.
   */
  value?: number | State<number>;
  /**
   * How many columns the track takes. Defaults to what the layout gives it: the
   * rest of the width in a column, and twenty columns in a row with no width of
   * its own, shrinking to its share where the row is short.
   */
  width?: number;
}
/** Where a slider's keys are described, which is the whole of what is asked of a router. */
interface SliderDescriber {
  describe(keys: string, opts: DescribeOptions): () => void;
}
/**
 * How many digits follow the point when a number is written out, so that a sum
 * of steps can be rounded back to what the steps could add up to.
 *
 * Read off `String(value)`, which is how JavaScript writes a number, and the
 * exponent form counts: `1e-7` is seven places and `1.5e-7` eight, while
 * `1e+21` is none. A value with no digits to count -- `NaN` and either
 * infinity -- is none too.
 *
 * `number()` and the slider both asked this, one with a regex and one by
 * splitting, and the two agreed on every input tried (SIG-366), so this is the
 * one of them. It is the slider's rather than the number prompt's so that the
 * smaller of the two imports nothing for it: `number()` loads the prompt stack
 * anyway, and the slider is a few kilobytes beside that.
 *
 * @param value - The number.
 * @returns How many decimal places it is written with.
 */
declare function decimalPlaces(value: number): number;
/**
 * Builds a slider.
 *
 * @param props - The range, the value, the callbacks, and the host's props.
 * @returns The host element, which is the focusable one.
 */
declare function Slider(props?: SliderProps): Element;
/**
 * Describes a slider's keys to a router, for a key-help footer.
 *
 * Scoped to the slider, which is the one element whose focus makes the keys
 * apply. Page Up, Page Down, Home and End are below the arrows, so a narrow footer
 * drops them first.
 *
 * @param router - What to describe the keys to.
 * @param sliders - Hosts that `Slider()` returned.
 * @returns Takes every description back off.
 */
declare function describeSlider(router: SliderDescriber, ...sliders: readonly Element[]): () => void;
export { describeSlider as a, decimalPlaces as i, SliderDescriber as n, SliderProps as r, Slider as t };