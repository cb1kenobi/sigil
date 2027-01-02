import { t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
/** Where the label sits along the line. */
type RuleAlign = "left" | "center" | "right";
/** The character sets a rule may be drawn with. */
type RuleLine = "single" | "double" | "bold" | "ascii";
/** Which role colours a rule. `none` is the terminal's own foreground. */
type RuleRole = "accent" | "error" | "info" | "muted" | "none" | "success" | "warn";
interface RuleOptions extends StyledOptions {
  /** Where the label sits. Defaults to `center`. */
  align?: RuleAlign;
  /** The environment to read the terminal from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** Words set into the line. Left out where there is no room for them. */
  label?: string;
  /**
   * The character the line is drawn with. Defaults to `single`, or `ascii` where
   * `unicodeSupported()` says the terminal cannot be trusted with box drawing.
   */
  line?: RuleLine;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /**
   * Which role colours the line. Defaults to `muted`, because a divider is there
   * to separate things and not to be read.
   */
  role?: RuleRole;
  /** How many columns the rule spans. Defaults to `terminalWidth()`. */
  width?: number;
}
/** The element tree for a rule, and the room it was drawn for. */
interface RuleView {
  readonly element: Element;
  readonly width: number;
}
/**
 * Builds the element tree for a rule.
 *
 * A row of fixed-width texts: the line before the label, the label, the line
 * after it. Each is `white-space: pre` and unshrinkable because the rule has
 * already been fitted to its width, and the label's spaces are part of the text --
 * padding paints nothing, so a space with no content would leave the line showing
 * through. The width is fixed when the tree is built, as it is for every `*View()`
 * here, so an app whose layout resizes builds the rule again.
 *
 * @param opts - The label, where it sits, and the room.
 * @returns The tree, and the room it was built for.
 */
declare function ruleView(opts?: RuleOptions): RuleView;
/**
 * A horizontal divider, with an optional label set into it.
 *
 * A facade over `ruleView()`, the way `note()` is over `noteView()`: the tree is
 * laid out and painted onto a grid of its own and what comes back is the grid read
 * as a line. It returns a string and the caller does the writing, which is also
 * why it ignores `--quiet`.
 *
 * @param opts - The label, where it sits, and the room.
 * @returns The rule, with no trailing newline.
 */
declare function rule(opts?: RuleOptions): string;
export { RuleView as a, RuleRole as i, RuleLine as n, rule as o, RuleOptions as r, ruleView as s, RuleAlign as t };