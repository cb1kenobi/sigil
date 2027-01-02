import { t as Element } from "./index-3696d4eb.mjs";
import { n as RgbaImage } from "./image-8f427ffc.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
/**
 * How a picture fills a box whose proportions are not its own.
 *
 * The three `object-fit` values that mean something without a natural size to
 * fall back on. `contain` shows all of it and leaves the rest of the box
 * showing through; `cover` fills the box and crops what does not fit, centered;
 * `fill` stretches it to the box, which is a distortion and is sometimes exactly
 * what a caller wants -- a texture, a background, a picture already the right
 * shape that a rounding should not letterbox by a row.
 */
type ImageFit = "contain" | "cover" | "fill";
/**
 * A picture: PNG bytes, decoded with `decodePng()`, or the RGBA a decoder of
 * the caller's own produced.
 *
 * Told apart by shape rather than by a flag, because the two cannot be confused:
 * a PNG is a byte array and RGBA is an object holding one. A `Buffer` from
 * `readFileSync()` is a `Uint8Array`, so a file read is a picture as it stands.
 */
type ImageSource = RgbaImage | Uint8Array;
interface ImageViewOptions {
  /** How the picture fills a box that is not its shape. Defaults to `contain`. */
  fit?: ImageFit;
  /**
   * How many rows to draw it in. With no `width`, the width follows from the
   * picture's proportions.
   */
  height?: number;
  /**
   * The most pixels a PNG may declare, passed to `decodePng()`, which refuses a
   * larger one before decoding it and defaults to 2^26. It bounds the decode of
   * bytes only: RGBA is already in memory and is not checked.
   */
  maxPixels?: number;
  /**
   * How many columns to draw it in. With no `height`, the height follows from
   * the picture's proportions. Defaults to the picture's own width in pixels,
   * or to the room it was offered where that is less.
   */
  width?: number;
}
/**
 * The picture, as an element that fits it to whatever box layout gives it.
 *
 * It **asks** for the picture's own size -- one column per pixel across, a row
 * per two pixels down -- or for the room it was offered where that is less, at
 * the picture's proportions; `width` and `height` ask for a size instead. What
 * it is **given** is what it draws at: a flex row that squeezes it, a column
 * that stretches it, a stylesheet's `width: 50%`, each resamples the picture to
 * the box it ended up with, and `fit` says what happens where the box is not the
 * picture's shape. Both minimums are zero, so it shrinks where a row is short of
 * room rather than pushing its siblings off the edge -- a picture is drawn at a
 * size, unlike a word, which has one.
 *
 * The resample is the expensive part and is done once per box size, not once per
 * frame: a frame repaints every cell, and redoing a box filter over a photograph
 * sixty times a second to get the same answer is the cost this keeps out of the
 * frame. What is done per frame is the composition over the background, because
 * the background is the grid's and may have changed, and the colour depth.
 *
 * **Colour depth comes free and is still worth saying.** A 256-colour terminal
 * gets the Oklab match per half-cell, through `quantizeColor()`, which is the
 * matcher every stylesheet colour goes through; a 16-colour one gets the nearest
 * of the basic sixteen; and at level 0 -- a pipe, `NO_COLOR` -- it draws nothing,
 * since a picture with its colour taken away is not a picture. The depth is the
 * one the tree was resolved at, read off the element, so it is the frame's own
 * and not a second guess at it. The box is still reserved at level 0: a layout
 * that moved because colour went away would be a layout that depends on it.
 *
 * @param input - The picture: PNG bytes, or RGBA. A caller with a JPEG or
 *   anything else brings their own decoder and passes its pixels in.
 * @param opts - The fit, and a size to ask for in place of the picture's own.
 * @returns The element, and the size it asks for given unlimited room.
 * @throws Whatever `decodePng()` throws for bytes that are not a PNG it can
 *   read, and a `TypeError` for RGBA whose data does not match its size --
 *   here, when the view is built, rather than from inside a frame.
 */
declare function imageView(input: ImageSource, opts?: ImageViewOptions): {
  element: Element;
  height: number;
  width: number;
};
interface ImageOptions extends StyledOptions, ImageViewOptions {}
/**
 * Renders a picture as lines of half blocks.
 *
 * A facade over `imageView()`, the way `qrcode()` is over its view: the tree is
 * laid out and painted onto a grid of its own, and what comes back is the grid
 * read as lines. As wide as the picture, or as the terminal where that is less,
 * unless `width` or `height` say otherwise.
 *
 * At colour level 0 it is the empty string, which is what a picture with no
 * colour comes to: a pipe or `NO_COLOR` asked for no escape sequences, and a
 * column of blank lines the height of the picture would be a strange thing to
 * have written into a log instead. Inside a tree the box is reserved and left
 * blank; here there is no tree to keep the shape of.
 *
 * @param source - The picture: PNG bytes, or RGBA.
 * @param opts - The size, the fit, and the colour depth.
 * @returns The lines, with no trailing newline.
 * @throws What `imageView()` throws, at every level -- a bad picture does not
 *   hide behind a pipe.
 */
declare function image(source: ImageSource, opts?: ImageOptions): string;
export { image as a, ImageViewOptions as i, ImageOptions as n, imageView as o, ImageSource as r, ImageFit as t };