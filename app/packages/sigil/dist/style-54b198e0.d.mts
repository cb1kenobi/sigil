/**
 * A cell's style, and the SGR needed to move from one to another.
 *
 * Kept apart from `src/ansi/`, which styles *strings* by wrapping them in an
 * open and a close. A cell grid has no strings to wrap: the diff walks from the
 * style already in effect to the style the next cell wants and emits only the
 * difference, so what it needs is a value to compare rather than a pair of
 * bookends.
 */
/** A colour: the terminal's own, a palette index, or 24-bit. */
type Color = number;
/** The terminal's own foreground or background, whatever the user set it to. */
declare const DEFAULT_COLOR: Color;
/**
 * A palette colour. `0`-`7` are the basic set, `8`-`15` the bright set, and
 * `16`-`255` the xterm cube and grey ramp.
 *
 * @param index - The palette index.
 * @returns The colour.
 */
declare function palette(index: number): Color;
/**
 * A 24-bit colour, packed above the palette range so that any two colours can
 * be compared with `===` regardless of which kind they are.
 *
 * @param r - Red, 0-255.
 * @param g - Green, 0-255.
 * @param b - Blue, 0-255.
 * @returns The colour.
 */
declare function rgb(r: number, g: number, b: number): Color;
/**
 * The channels of a 24-bit colour, which is `rgb()` read backwards.
 *
 * Beside the packing so that one module knows the layout. A palette index or
 * `DEFAULT_COLOR` has no channels of its own -- they are the terminal's, or the
 * xterm cube's -- so those answer `undefined` and the caller decides what they
 * stand for: `paletteRgb()` in the degrader, a screenshot's own palette there.
 *
 * @param color - The colour.
 * @returns Red, green and blue, or `undefined` for a colour that is not 24-bit.
 */
declare function rgbChannels(color: Color): readonly [number, number, number] | undefined;
/**
 * The text attributes, as bits, so a whole style compares as three numbers.
 *
 * Written as literals rather than as shifts because `isolatedDeclarations`
 * cannot infer the type of `1 << 3` -- the same reason the SGR table in
 * `src/ansi/codes.ts` spells its codes out.
 */
declare const ATTR: {
  readonly none: 0;
  readonly bold: 1;
  readonly dim: 2;
  readonly italic: 4;
  readonly underline: 8;
  readonly inverse: 16;
  readonly hidden: 32;
  readonly strikethrough: 64;
  readonly overline: 128;
};
/**
 * What one cell is drawn with: its attributes, foreground and background colours, and hyperlink.
 */
interface Style {
  attrs: number;
  bg: Color;
  fg: Color;
  /**
   * The target of an OSC 8 hyperlink, or `''` for none.
   *
   * A link lives here rather than in a table beside the grid because that is
   * what it is: terminal state that applies to everything written after it
   * until it is changed, exactly like an SGR attribute. Putting it in the style
   * means it is interned, compared, and diffed by the machinery that already
   * does all three, and a cell still holds one integer.
   */
  link: string;
}
/** What a cell looks like when nothing has styled it. */
declare const DEFAULT_STYLE: Style;
/**
 * Interns styles so a cell holds a number rather than an object.
 *
 * A grid repeats a handful of styles across thousands of cells, and the diff's
 * inner loop asks "same style?" once per cell. Comparing integers rather than
 * three fields of an object is most of what makes that loop cheap, and it means
 * the grid can keep its styles in a typed array.
 */
declare class StyleTable {
  #private;
  /** The index of the default style, which is always zero. */
  static readonly DEFAULT = 0;
  /**
   * The index for a style, adding it if this is the first time it is seen.
   *
   * A partial style is filled from the defaults, so `{ fg: palette(4) }` means
   * what it looks like it means.
   *
   * @param style - The style to intern.
   * @returns Its index.
   */
  intern(style: Partial<Style>): number;
  /**
   * The style at an index.
   *
   * Frozen, so a caller inspecting one cannot rewrite what every cell holding
   * that index looks like.
   *
   * @param index - The index.
   * @returns The style, or the default for an index nothing interned.
   */
  get(index: number): Style;
  /**
   * The styles as they stand, indexed the way `get()` is.
   *
   * Read-only and not a copy, and correct for every index handed out before the
   * next `compact()` -- after it as well, which is the point: interning only ever
   * appends, and a compaction builds a new list rather than rewriting this one,
   * so a grid that kept the indices it had keeps a view that still says what they
   * meant. A grid that was *remapped* has to be bound to the new view, which is
   * the canvas's job, because only the canvas knows which grids it rewrote.
   *
   * Handed out where the table itself is not, because a view cannot compact.
   *
   * @returns The styles.
   */
  view(): readonly Style[];
  /** How many distinct styles have been interned, the default included. */
  get size(): number;
  /**
   * Drops every style but the ones named, and says where the survivors moved.
   *
   * The table otherwise only grows. Interning is the only way in and there is
   * no way out: a frame interns what it paints, and nothing tells the table
   * that the frame before it stopped naming anything. That is a leak with a
   * shape -- `Pixels.blit()` interns a style per cell, so a truecolour
   * animation adds an entry per distinct pixel colour per frame, for as long as
   * the process runs.
   *
   * Indices move, so anything holding one across this call is holding the wrong
   * style. Only something that owns both the table and every grid painted with
   * it can say when that is safe, which is why nothing in this module calls it:
   * the canvas does, with what its front buffer names.
   *
   * @param live - The indices still in use. The default survives whether it is
   * named or not, since it is what every other cell falls back to.
   * @returns Where each old index went, for rewriting those grids. An index
   * nothing named lands on the default.
   */
  compact(live: Iterable<number>): Int32Array;
}
/**
 * The SGR sequence that turns `from` into `to`, or an empty string when they
 * are already the same.
 *
 * Only the difference is emitted. A full reset before every run would be
 * simpler and would roughly double the bytes on the wire for a screen of
 * styled text, which is the cost this whole module exists to avoid.
 *
 * @param from - The style currently in effect.
 * @param to - The style wanted.
 * @returns The sequence.
 */
declare function transition(from: Style, to: Style): string;
export { Style as a, rgb as c, DEFAULT_STYLE as i, rgbChannels as l, Color as n, StyleTable as o, DEFAULT_COLOR as r, palette as s, ATTR as t, transition as u };