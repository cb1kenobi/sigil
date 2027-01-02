import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
interface ToggleOptions extends PromptOptions, AccessibleOptions {
  /** What the `true` state is called. Defaults to `on`. */
  active?: string;
  /** What the `false` state is called. Defaults to `off`. */
  inactive?: string;
  /** The state the prompt starts in. Defaults to `false`, which is the left-hand one. */
  initial?: boolean;
  /**
   * An answer to start from: the state the prompt opens in, which beats `initial`.
   * A value that is not a boolean is dropped rather than refused, since it is an
   * answer handed back rather than an option somebody wrote.
   */
  value?: boolean;
}
/**
 * Asks for one of two named states.
 *
 * @param opts - What to ask, and what the two states are called.
 * @returns `true` for the active state and `false` for the inactive one.
 */
declare function toggle(opts: ToggleOptions): Promise<boolean>;
export { toggle as n, ToggleOptions as t };