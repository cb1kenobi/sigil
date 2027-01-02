/**
 * An image as the codec hands it over and takes it back: 8-bit RGBA, row-major,
 * top row first, four bytes per pixel and no padding between rows -- so
 * `data.length` is always `width * height * 4`, and pixel `(x, y)` starts at
 * `(y * width + x) * 4`.
 *
 * Alpha is straight rather than premultiplied, which is what a PNG stores.
 */
interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}
/**
 * What `assertRgbaImage()` checks beyond an image's shape: who is asking, and the smallest size
 * allowed.
 */
interface AssertRgbaImageOptions {
  /**
   * Who is asking, which every message opens with: `encodePng()`,
   * `resampleImage()`. Defaults to `an RgbaImage`.
   */
  name?: string;
  /**
   * The smallest width and height allowed. Defaults to 0, because an empty
   * picture is a picture -- it is a PNG that cannot be one, so `encodePng()`
   * asks for 1.
   */
  min?: number;
}
/**
 * Throws a `TypeError` unless `image` is an {@link RgbaImage}: a width and a
 * height that are whole numbers from `min` to 2^31-1, and `data` that is a
 * `Uint8Array` -- or a `Uint8ClampedArray`, which is what a canvas hands back
 * and is the same bytes -- of exactly `width * height * 4` bytes.
 *
 * The one check of the shape both directions of the codec use and everything
 * that reads pixels shares, so that what counts as a picture cannot differ
 * between the encoder and whatever draws one. Refused rather than read as far
 * as it goes: a `data` one row short reads as `undefined`, which arithmetic
 * turns into a `NaN` that something else then throws about, far from the
 * mistake. Anything quoted from the argument goes through `escapeControls()`,
 * because the message is printed to a terminal.
 *
 * The ceiling is IHDR's -- a chunk length, and so a PNG dimension, stops at
 * 2^31-1 -- and is no limit on a picture in practice: one that wide and a pixel
 * tall is eight gigabytes of `data`.
 */
declare function assertRgbaImage(image: unknown, options?: AssertRgbaImageOptions): asserts image is RgbaImage;
export { RgbaImage as n, assertRgbaImage as r, AssertRgbaImageOptions as t };