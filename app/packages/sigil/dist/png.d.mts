/**
 * `@ttylabs/sigil/png`: a PNG codec with no dependency beyond `node:zlib`.
 *
 * Decoding is what lets an image be drawn at all, and encoding is what a
 * screenshot writes. Both go through one shape, {@link RgbaImage}, so raw RGBA
 * is also the way in for any other format: a caller holding a JPEG brings its
 * own decoder and hands this the pixels.
 */
import { n as RgbaImage, r as assertRgbaImage, t as AssertRgbaImageOptions } from "./image-8f427ffc.mjs";
import { i as decodePng, n as DecodePngOptions, r as MAX_PIXELS, t as encodePng } from "./index-f25ac8cb.mjs";
export { type AssertRgbaImageOptions, type DecodePngOptions, MAX_PIXELS, type RgbaImage, assertRgbaImage, decodePng, encodePng };