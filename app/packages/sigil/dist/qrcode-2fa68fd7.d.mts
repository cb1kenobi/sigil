import { t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
/** How much of a symbol may be lost and still read: about 7, 15, 25 and 30 per cent. */
type QrEcc = "L" | "M" | "Q" | "H";
/** How a segment's characters are packed into bits. */
type QrMode = "numeric" | "alphanumeric" | "byte";
/** A parsed, masked, finished symbol. */
interface QrCode {
  /** Which error-correction level it carries. */
  readonly ecc: QrEcc;
  /** Which of the eight data masks was applied, 0 to 7. */
  readonly mask: number;
  /**
   * The modules, `[y][x]`, true for dark.
   *
   * The **symbol** and not the quiet zone, which is what the spec calls the
   * symbol and what every encoder reports: a version 1 code is 21 rows of 21.
   * The quiet zone is the renderer's, for the reason this module's notes give.
   */
  readonly modules: readonly (readonly boolean[])[];
  /** How the payload was packed. */
  readonly mode: QrMode;
  /** How many modules on a side, which is `version * 4 + 17`. */
  readonly size: number;
  /** The version, 1 to 40. */
  readonly version: number;
}
interface QrEncodeOptions {
  /**
   * How much error correction, L through H. Defaults to `M`.
   *
   * `M` because it is the level every generator defaults to and the one the
   * recovery it buys -- about fifteen per cent -- is worth its size for: `L` is
   * a smaller code that a camera at an angle loses, and `H` is a much larger one
   * for damage a screen does not have.
   */
  ecc?: QrEcc;
  /**
   * Which of the eight data masks to use. Defaults to the lowest-penalty one.
   *
   * Worth having for a test and for nothing else: the spec's penalty rules are
   * what pick a mask that a scanner can read, and overriding them is asking for
   * a code with a finder-like run in its data.
   */
  mask?: number;
  /**
   * The smallest version to use, 1 to 40. Defaults to 1.
   *
   * A floor rather than an answer: a payload that does not fit the version named
   * here moves up until it does, because the alternative is refusing a code over
   * a size preference. A caller who wants a bigger code than the payload needs
   * -- so that a run of codes is all one size -- says so here.
   */
  version?: number;
}
/**
 * Encodes a string as a QR symbol.
 *
 * The narrowest mode that can spell the whole string is chosen -- numeric,
 * then alphanumeric, then byte with UTF-8 -- and then the smallest version at or
 * above `version` that the payload fits at the chosen level.
 *
 * **Segments are deliberately not mixed, and what that costs is measured rather
 * than argued.** A payload split into a numeric run and a byte run can be a
 * version smaller than one segment of either, and `QR_SEGMENTS` in
 * `test/components/qrcode-vectors.ts` is the same payloads through a reference
 * encoder's own segment optimiser: 29 of 31 come out the same version either way,
 * including an https URL, an otpauth URI, a vCard and a network credential.
 * `tel:+15551234567` is one version larger here, and a label followed by a
 * hundred and twenty digits -- which is the worst case this shape has -- is four.
 * So the decision is free for what a CLI draws and is not free for a payload that
 * is mostly one long run of a narrower mode. The shape of the fix is a dynamic
 * program over the three modes per version, iterated over the versions because
 * the count indicator gets wider at 10 and 27; it wants a caller who has met the
 * second case before the surface for it is invented.
 *
 * @param value - The payload.
 * @param opts - The level, the version floor, and the mask.
 * @returns The symbol.
 * @throws If the value is not a string or is empty, if it does not fit version
 *   40, or if an option is out of range.
 */
declare function encodeQr(value: string, opts?: QrEncodeOptions): QrCode;
/** How many cells a module gets. */
type QrForm =
/** A half block per cell: one column by half a cell per module. */
"compact" | /** Two columns by one cell per module. */ "large";
interface QrLinesOptions {
  /** How many cells a module gets. Defaults to `compact`. */
  form?: QrForm;
  /**
   * Whether the light modules are the drawn ones rather than the dark.
   *
   * Defaults to false, which is what a destination that can paint its own two
   * colours wants. `qrcodeView()` is what works out when it should be true.
   */
  invert?: boolean;
  /**
   * How many light modules on every side. Defaults to one.
   *
   * A number of **modules** rather than of cells, so it is the same count on
   * every side in both forms. `QUIET` is where the default is and why it is not
   * the spec's four; widening it to four is what to do when a scanner is
   * struggling, and `0` is for a caller whose surroundings are already light --
   * what that costs is the thing the quiet zone is for, and it is measured.
   */
  quietZone?: number;
}
interface QrPaintOptions {
  /**
   * Whether to paint the code's own two colours rather than borrow the
   * terminal's. Defaults to false.
   *
   * **Painting guarantees the polarity and the contrast and costs an uneven
   * border, and the border is why it is not the default.** A painted code is a
   * white rectangle of whole cells, a symbol is an odd number of module rows,
   * and a half block per cell pairs them two at a time -- so the vertical white
   * border is `2 * cells - size`, which is odd for every version and every
   * quiet zone there is. An odd total cannot split evenly, so a painted border
   * is one module on one edge and two on the other and can never be one and
   * one. Measured at versions 1, 3, 10 and 40 and quiet zones 1 to 4: 3, 5, 7
   * and 9 half-rows, never even.
   *
   * Unpainted there is no rectangle: the drawn modules are whichever ones match
   * the terminal's foreground, the rest is its background, and the half-cell an
   * odd span leaves over is the page -- so the border is the quiet zone and
   * nothing else, on every edge. That is the polarity `colorLevel: 0` has
   * always used, it is what every other terminal QR renderer draws, and it is
   * one of the three destinations `scripts/verify-qrcode-decode.mjs` decodes.
   *
   * What painting buys is a code that does not depend on the terminal's own two
   * colours having the contrast a camera needs, which is the case to reach for
   * it in.
   */
  paint?: boolean;
}
interface QrViewOptions extends StyledOptions, QrEncodeOptions, QrLinesOptions, QrPaintOptions {}
/**
 * The code, as an element tree.
 *
 * One `nowrap` `text` of the lines, inside a box that carries the component
 * class. By default it carries no colour at all: the drawn modules are whichever
 * ones match the terminal's own foreground, which is what keeps the border the
 * quiet zone and nothing else -- see `QrPaintOptions.paint` for the parity that
 * decides. `paint: true` adds `.sigil-qrcode-paint`, which is black on white, and
 * it is on the body rather than on the box because `background-color` does not
 * inherit.
 *
 * **Which modules are drawn follows the scheme of whatever draws the tree.** With
 * no `colorScheme` or `invert` to say, the box holds both
 * polarities as two bodies and the framework's sheet shows the one that matches
 * `@media (prefers-color-scheme)` -- so a tree mounted in a renderer redraws the
 * right one when `Renderer.setColorScheme()` moves it, with nothing here listening
 * for anything, and the scheme is one answer rather than a second read of the
 * environment. A cascade that does not carry the framework's sheet has no rule to
 * hide either body and draws both -- every body, for a painted code -- and one that
 * wants a single body names the scheme, or an `invert` when it is painted.
 * The scheme a tree is drawn against is the media context's, and
 * `renderToString()` fills that from `colorScheme` or else the cascade's own.
 *
 * @param value - The payload.
 * @param opts - The encoding, the form, and the theme.
 * @returns The tree, how wide it wants to be, and the symbol it drew.
 */
declare function qrcodeView(value: string, opts?: QrViewOptions): {
  code: QrCode;
  element: Element;
  width: number;
};
interface QrcodeOptions extends QrViewOptions {}
/**
 * Renders a string as a QR code.
 *
 * A facade over `qrcodeView()`, the way `table()` and `largeText()` are over
 * theirs: the tree is laid out and painted onto a grid of its own, and what comes
 * back is the grid read as lines.
 *
 * **It is a string, so it is the scheme at the moment it was asked.** With no
 * `colorScheme` it reads `schemeFromEnv()` -- `SIGIL_COLOR_SCHEME`, then
 * `COLORFGBG`, then dark -- because a string helper has no renderer to ask and
 * may be called where there is none. It cannot follow `Renderer.setColorScheme()`
 * after it returns; a code that has to is `qrcodeView()` in a tree, which leaves
 * the polarity to the renderer's media context and redraws when that moves. An app
 * that has changed the scheme passes it here as `colorScheme`.
 *
 * @param value - The payload.
 * @param opts - The encoding, the form, and the theme.
 * @returns The code, with no trailing newline.
 * @throws Whatever `encodeQr()` throws.
 */
declare function qrcode(value: string, opts?: QrcodeOptions): string;
export { QrLinesOptions as a, QrcodeOptions as c, qrcodeView as d, QrForm as i, encodeQr as l, QrEcc as n, QrMode as o, QrEncodeOptions as r, QrViewOptions as s, QrCode as t, qrcode as u };