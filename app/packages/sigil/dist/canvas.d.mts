/**
 * A cell-addressable drawing surface, and the diff that puts it on screen.
 *
 * A canvas is a rect of cells plus a way to reconcile it with what the terminal
 * is already showing. It is deliberately not a rect plus a *position*: where the
 * rect sits is a backend's business -- inline at the bottom of a scrolling log,
 * or the whole alternate screen -- and nothing above the canvas should know
 * which. Everything here is relative to the canvas's own top-left.
 *
 * ```js
 * import { createCanvas, palette } from '@ttylabs/sigil/canvas';
 *
 * const canvas = createCanvas({ width: 20, height: 1 });
 * canvas.paint((p) => p.text(0, 0, 'Loading...', { fg: palette(4) }));
 * process.stdout.write(canvas.present().output);
 * ```
 *
 * A frame may also have **layers** composited over it: a second grid plus where
 * its top-left sits relative to the canvas's, with a mask saying which of its
 * cells show. A layer's position is canvas-relative, which is exactly the thing
 * the canvas is allowed to know -- the screen position it refuses to know is a
 * backend's. What that buys is a transition, because `snapshot()` is the frame
 * that is already on screen and nothing else can reach it.
 *
 * ```js
 * import { maskThreshold, wipeMask } from '@ttylabs/sigil/canvas';
 *
 * const mask = wipeMask(canvas.width, canvas.height);
 * canvas.layers.push({ cells: canvas.snapshot(), mask, x: 0, y: 0 });
 * for (let frame = 30; frame >= 0; frame--) {
 *   mask.threshold = maskThreshold(frame / 30);
 *   canvas.paint(drawTheNewState);
 *   process.stdout.write(canvas.present().output);
 * }
 * canvas.layers.length = 0;
 * ```
 */
import { a as Style, c as rgb, i as DEFAULT_STYLE, l as rgbChannels, n as Color, o as StyleTable, r as DEFAULT_COLOR, s as palette, t as ATTR, u as transition } from "./style-54b198e0.mjs";
import { A as irisMask, B as BLANK, C as Layer, D as WipeDirection, E as Mask, F as Random, G as Painter, H as CellBuffer, I as seeded, K as cellWidth, L as DiffOptions, M as masked, N as openMask, O as blueNoiseMask, P as wipeMask, R as DiffResult, S as createSinkCanvas, T as MASK_MAX, U as Clip, V as CONTINUATION, W as CursorPlacement, _ as Draw, a as Dots, b as createFullscreenCanvas, c as ImageRect, d as Selection, f as SelectionMode, g as CursorProbe, h as CanvasBackend, i as createCanvas, j as maskThreshold, k as dissolveMask, l as resampleImage, m as selectedStyle, n as CanvasOptions, o as Pixels, p as createSelection, r as CanvasStats, s as PixelsBlitOptions, t as Canvas, u as Cell, v as FullscreenCanvasOptions, w as IrisOptions, x as createInlineCanvas, y as InlineCanvasOptions, z as diffCells } from "./index-138a8d9e.mjs";
export { ATTR, BLANK, CONTINUATION, Canvas, type CanvasBackend, CanvasOptions, CanvasStats, type Cell, CellBuffer, type Clip, type Color, type CursorPlacement, type CursorProbe, DEFAULT_COLOR, DEFAULT_STYLE, type DiffOptions, type DiffResult, Dots, type Draw, type FullscreenCanvasOptions, type ImageRect, type InlineCanvasOptions, type IrisOptions, type Layer, MASK_MAX, type Mask, Painter, Pixels, type PixelsBlitOptions, type Random, type Selection, type SelectionMode, type Style, StyleTable, type WipeDirection, blueNoiseMask, cellWidth, createCanvas, createFullscreenCanvas, createInlineCanvas, createSelection, createSinkCanvas, diffCells, dissolveMask, irisMask, maskThreshold, masked, openMask, palette, resampleImage, rgb, rgbChannels, seeded, selectedStyle, transition, wipeMask };