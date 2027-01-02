import { n as RgbaImage } from "./image-8f427ffc.mjs";
/** What `decodePng()` takes besides the bytes. */
interface DecodePngOptions {
  /**
   * The most pixels an image may declare, checked against IHDR before anything
   * is inflated or allocated. Defaults to `MAX_PIXELS`, 2^26 -- an 8192 by 8192
   * image, whose RGBA output is 256 MiB. Decoding holds about 8 bytes a pixel,
   * and 12 for a 16-bit RGBA file.
   */
  maxPixels?: number;
}
/** The default `maxPixels`. */
declare const MAX_PIXELS: number;
/**
 * Decodes a PNG into 8-bit RGBA.
 *
 * Throws an `Error` saying what is wrong when the bytes are not a PNG this
 * decoder can read in full: a bad signature, a CRC that does not match, a
 * chunk out of order or missing, image data that is short, long or corrupt,
 * or an image larger than `options.maxPixels`.
 */
declare function decodePng(bytes: Uint8Array, options?: DecodePngOptions): RgbaImage;
/**
 * Encodes 8-bit RGBA as a PNG.
 *
 * Throws a `TypeError` when `image` is not one: dimensions that are not
 * positive whole numbers, or `data` that is not `width * height * 4` bytes.
 */
declare function encodePng(image: RgbaImage): Uint8Array;
export { decodePng as i, DecodePngOptions as n, MAX_PIXELS as r, encodePng as t };