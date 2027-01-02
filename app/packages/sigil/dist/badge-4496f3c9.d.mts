import { t as ColorLevel } from "./color-support-fec34f01.mjs";
import { n as ElementProps, t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
/** Which role a badge takes its colour from. */
type BadgeVariant = "neutral" | "success" | "warning" | "error" | "info";
interface BadgeOptions extends StyledOptions {
  /**
   * Which role colours the badge. Defaults to `neutral`, which is no role at all
   * -- the terminal's own foreground, inverted.
   */
  variant?: BadgeVariant;
}
/**
 * Builds the element tree for a badge.
 *
 * Two `nowrap` texts in a row, and the sheet shows one of them. The padding is
 * part of the text: a `text` drops the whitespace at the end of a line unless it
 * is `nowrap`, and padding paints nothing -- the paint pass fills the cells of a
 * glyph and not the empty ones around it -- so a column either side of the label
 * has to be a space in the label for the inverse to reach it.
 *
 * What a badge is at colour level 0 is decided by the sheet, by the level the
 * renderer draws at: which characters are drawn is content, but the level is not
 * one this function can know, because a view is built before whatever draws it.
 * With no colour the inverse is gone and a padded `PASS` is just `PASS` with
 * spaces around it, so the other text holds brackets and is the one drawn there --
 * and the label is still set apart. Both are two columns, so the width does not
 * depend on the level. A cascade without the framework's sheet draws both
 * (SIG-644).
 *
 * @param label - The label. Escape sequences and line breaks are dropped.
 * @param opts - The variant.
 * @returns The tree, and how wide it is.
 */
declare function badgeView(label: string, opts?: BadgeOptions): {
  element: Element;
  width: number;
};
/**
 * Where a live badge's label or variant comes from.
 *
 * The value itself, anything with a `get()` -- a `State` or a `Computed`, which is
 * enough because a badge only reads it -- or a function. A signal or a function is
 * read inside an effect, so the badge redraws when what it read changes. The
 * shape `ChartSource` takes, for the same reason.
 */
type BadgeSource<T> = T | {
  get(): T;
} | (() => T);
interface BadgeProps {
  /** Extra classes for the badge's box. The variant's classes are on the two texts inside it. */
  class?: string;
  /**
   * Not read. Padding or brackets is decided by the level the renderer draws at, by
   * the framework's sheet, so a badge follows it whatever it was built at (SIG-644).
   * Kept so a caller that passed it still type-checks.
   */
  colorLevel?: ColorLevel;
  /** The label. Escape sequences and line breaks are dropped, and an empty one draws nothing. */
  label: BadgeSource<string>;
  /**
   * The badge's own props: a margin, a flex factor. They win over the defaults, and
   * are on its box -- except `href`, which a box does not paint and which goes on
   * both of the texts inside it instead, so the label is the link (SIG-656).
   */
  props?: ElementProps;
  /** Which role colours the badge. Defaults to `neutral`. */
  variant?: BadgeSource<BadgeVariant>;
}
/**
 * A badge whose label and variant follow signals.
 *
 * `badgeView()` builds a fixed tree, and a badge that changes -- a trend, a build
 * status -- would otherwise be rebuilt by the app and swapped into its parent. This
 * is the one element, written to in place:
 *
 * ```js
 * import { Badge } from '@ttylabs/sigil/components/badge';
 *
 * Badge({
 *   label: () => `${change.get() > 0 ? '+' : ''}${change.get()}%`,
 *   variant: () => (change.get() >= 0 ? 'success' : 'error'),
 * });
 * ```
 *
 * Each of `label` and `variant` is a value, a `State` or a `Computed`, or a
 * function of signals. Plain values build the element once and start no effect, so
 * a badge that never changes costs what `badgeView()` does. What is drawn is
 * `badgeView()`'s own, from the same function, so the padding, the level 0
 * brackets and the role classes are the same.
 *
 * @param props - The label, the variant, and the element's own props.
 * @returns The badge: a row holding the padded text and the bracketed one, of which
 * the sheet shows one by the level the renderer draws at.
 * @throws If `variant` is not one of the five, when it is first read. A signal that
 * later holds one that is not is reported by the effect, which keeps what the badge
 * last drew until a valid one arrives.
 */
declare function Badge(props: BadgeProps): Element;
/**
 * A short coloured status label, as a string.
 *
 * A facade over `badgeView()`, the way `note()` is over `noteView()`: the tree is
 * laid out and painted onto a grid of its own and what comes back is the grid read
 * as a line. It returns a string and the caller does the writing, so it ignores
 * `--quiet` -- a badge is part of a line that is a result or a status, and
 * silencing it is the caller's statement about its own `write()`.
 *
 * To put one in a `table()`, hand the table `badgeView()` and not this: a string
 * cell has its escape sequences dropped, which is what a styled string is, and a
 * view is the one cell form that keeps its own styling.
 *
 * @param label - The label. Escape sequences and line breaks are dropped.
 * @param opts - The variant, and the colour level.
 * @returns The badge, or an empty string for an empty label.
 */
declare function badge(label: string, opts?: BadgeOptions): string;
export { BadgeVariant as a, BadgeSource as i, BadgeOptions as n, badge as o, BadgeProps as r, badgeView as s, Badge as t };