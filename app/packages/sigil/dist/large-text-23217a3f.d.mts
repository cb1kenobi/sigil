import { t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
/** Which way a font says its characters are laid out. */
type FigDirection = "ltr" | "rtl";
/** How close adjacent characters sit. */
type FigLayoutMode =
/** Every character keeps its own columns. */
"full" | /** Blank columns overlap; visible ones never touch. */ "kern" | /** Visible columns may be merged, by the rules below. */ "smush";
/**
 * The six horizontal smushing rules, as the format names them.
 *
 * All six off is not "no smushing" -- it is *universal* smushing, where the later
 * character simply wins. A font says that by turning smushing on and selecting
 * no rules, which is why this is six booleans rather than an optional set.
 */
interface FigSmushRules {
  /** Rule 5: `/` and `\` make `|`, `\` and `/` make `Y`, `>` and `<` make `X`. */
  readonly bigX: boolean;
  /** Rule 1: two of the same character smush to that character. */
  readonly equal: boolean;
  /** Rule 6: two hardblanks smush to a hardblank. */
  readonly hardblank: boolean;
  /** Rule 3: a class hierarchy, `|` then `/\` then `[]` then `{}` then `()` then `<>`. */
  readonly hierarchy: boolean;
  /** Rule 4: a matched bracket pair smushes to `|`. */
  readonly pair: boolean;
  /** Rule 2: an underscore gives way to a border character. */
  readonly underscore: boolean;
}
/** What a font says about spacing, once both header fields have been read. */
interface FigLayout {
  /** Full width, kerning, or smushing. */
  readonly mode: FigLayoutMode;
  /** Which rules smushing uses. All false is universal smushing. */
  readonly rules: FigSmushRules;
}
/** A parsed `.flf` font. */
interface FigFont {
  /**
   * Which row the characters sit on, counting from one.
   *
   * Reported rather than read: nothing here stacks a line of large text against
   * ordinary text, so there is nothing for it to align. A caller doing that
   * alignment itself is the one thing that cannot work it out from the glyphs.
   */
  readonly baseline: number;
  /**
   * The glyphs, by code point.
   *
   * Every entry is exactly `height` rows and every row of one entry is the same
   * number of columns, whatever the file said -- a character is a rectangle, and
   * a font whose rows disagree is padded rather than refused.
   *
   * A column is one code point, which is what the format assumes: a `.flf` is a
   * picture drawn with single-column characters.
   */
  readonly characters: ReadonlyMap<number, readonly string[]>;
  /** The comment block, as the file wrote it. Usually the author and the terms. */
  readonly comment: string;
  /** Which way the characters are laid out. */
  readonly direction: FigDirection;
  /** The character that draws as a space and refuses to be smushed into. */
  readonly hardblank: string;
  /** How many rows one character is. */
  readonly height: number;
  /** How close adjacent characters sit. */
  readonly layout: FigLayout;
}
/**
 * Reads a `.flf` font.
 *
 * @param source - The file.
 * @returns The font.
 * @throws If the file is not a `.flf`, or if what the header says cannot be read.
 */
declare function parseFlf(source: string): FigFont;
interface FigletOptions {
  /**
   * How close adjacent characters sit. Defaults to what the font says.
   *
   * Worth having because most fonts look wrong in the wrong mode, and a caller
   * who wants a tighter or looser banner than the font's author chose has no
   * other way to say so. Forcing `smush` on a font that declares full width uses
   * universal smushing, because a font that declares full width names no rules.
   */
  layout?: FigLayoutMode;
}
/**
 * Renders a string as rows of characters.
 *
 * A newline is a line break: each line is laid out on its own and the blocks are
 * stacked, with no vertical smushing between them. Hardblanks are spaces by the
 * time they are returned, and every row is padded out to the widest -- what comes
 * back is a rectangle, which is what a caller drawing it into anything needs.
 *
 * @param value - The text.
 * @param font - The font.
 * @param opts - The layout mode, if not the font's.
 * @returns One string per row. Empty for an empty string.
 * @throws If the font declares a right-to-left print direction.
 */
declare function renderFiglet(value: string, font: FigFont, opts?: FigletOptions): string[];
interface LargeTextOptions extends StyledOptions, FigletOptions {
  /**
   * The font.
   *
   * Required, and there is no bundled default: see this module's own notes for
   * why. `parseFlf()` is what turns a `.flf` into one.
   */
  font: FigFont;
}
/**
 * The banner, as an element tree.
 *
 * One `nowrap` `text` holding every row, which is what makes the intrinsic size
 * fall out: a `nowrap` text is one line per newline whatever room it was offered,
 * so it measures `font.height` rows by the widest row. Nothing here names a
 * colour, so `color`, `background-color` and `bold` are inherited from whatever
 * the banner was put inside -- each cell is still one cell.
 *
 * `min-width` is deliberately left alone. A `nowrap` text's automatic minimum is
 * its widest line, which is its whole width, so it cannot be squeezed below the
 * banner -- and a `flex-shrink: 0` saying the same thing again would be a
 * declaration that changes nothing.
 *
 * @param value - The text.
 * @param opts - The font and the layout mode.
 * @returns The tree, and how wide it wants to be.
 */
declare function largeTextView(value: string, opts: LargeTextOptions): {
  element: Element;
  width: number;
};
/**
 * Renders a string as large text.
 *
 * A facade over `largeTextView()`, the way `table()` is one over `tableView()`:
 * the tree is laid out and painted onto a grid of its own, and what comes back is
 * the grid read as lines. There is no mounted form, because a banner does not
 * animate -- it is a thing printed into a log beside everything else.
 *
 * As wide as it came out rather than as wide as the terminal: a banner longer than
 * the screen runs past the edge and the terminal wraps it, which is the rule the
 * table and the help screen already keep for a cell and a flag name too wide for
 * their column.
 *
 * @param value - The text.
 * @param opts - The font, the layout mode, and the theme.
 * @returns The banner, with no trailing newline.
 */
declare function largeText(value: string, opts: LargeTextOptions): string;
export { FigSmushRules as a, largeText as c, renderFiglet as d, FigLayoutMode as i, largeTextView as l, FigFont as n, FigletOptions as o, FigLayout as r, LargeTextOptions as s, FigDirection as t, parseFlf as u };