import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
interface NumberOptions extends PromptOptions, AccessibleOptions {
  /** Returned when the answer is empty. Shown dimmed in the empty field. */
  default?: number;
  /**
   * Accept fractions. Defaults to `false`, so the answer is an `int` by the
   * parser's own rules and no decimal point can be typed.
   */
  float?: boolean;
  /** What the field starts with, editable. Unlike `default`, it is not a fallback. */
  initial?: number;
  /**
   * An answer to start from: the field opens holding it, as it does `initial`,
   * which it beats. One the field could not hold -- not finite, or a fraction
   * without `float` -- is dropped rather than refused, leaving `initial`. One out
   * of range is kept, and Enter says so, as it does for an `initial`.
   */
  value?: number;
  /** The largest answer. Up stops here, and Enter above it is an error. */
  max?: number;
  /**
   * The smallest answer. Down stops here, and Enter below it is an error. A
   * `min` of zero or more is also what stops a `-` being typed.
   */
  min?: number;
  /** Shown dimmed when nothing has been typed, in place of `default`. */
  placeholder?: string;
  /** How far Up and Down move. Defaults to `1`. */
  step?: number;
  /**
   * Checks the answer, after the range has. Return a string to reject it with
   * that message, or anything falsy to accept.
   */
  validate?: (value: number) => string | undefined | false | Promise<string | undefined | false>;
}
/**
 * Asks for a number.
 *
 * @param opts - What to ask, and the range the answer must be in.
 * @returns The number.
 */
declare function number(opts: NumberOptions): Promise<number>;
export { number as n, NumberOptions as t };