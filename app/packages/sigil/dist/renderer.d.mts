/**
 * The renderer: components, effects, and the frame loop.
 *
 * Where the signals, the element tree, the cascade, the layout engine and the
 * canvas are finally one thing. A component is a function of props that builds
 * elements; its body runs **once**; and the reactive parts of what it built are
 * effects that write to nodes in place. There is no virtual tree, no diff and no
 * reconciler -- a signal change runs the one effect that reads it and touches
 * the one node it wrote, and the frame that follows restyles, lays out and
 * paints whatever that disturbed.
 *
 * ```js
 * import { box, text } from '@ttylabs/sigil/element';
 * import { createEffect, render } from '@ttylabs/sigil/renderer';
 * import { State } from '@ttylabs/sigil/signals';
 *
 * const count = new State(0);
 * const view = render(() => {
 *   const label = text('');
 *   createEffect(() => label.setText(`count: ${count.get()}`));
 *   return box({ padding: '1' }, label);
 * });
 *
 * count.set(1); // marks the effect stale, which asks for a frame
 * ```
 *
 * **Nothing dirty means no frame, and no frame means no timer.** A CLI that
 * prints one line never starts a loop: the scheduler is asked for a frame by a
 * signal write or a tree mutation, it sets one timer, and a frame that finds
 * nothing to do sets no other. Frame pacing matters more here than on the web --
 * a terminal over ssh cannot absorb 60fps and a fast local one does not need it
 * -- so frames coalesce to `frameMs`, thirty a second by default.
 */
import { _ as handOver, p as captureSlot } from "./index-309d18b2.mjs";
import { a as createBranch, c as createRoot, d as onMount, f as provideContext, h as useContext, i as Owner, l as getOwner, m as runWithOwner, n as Context, o as createContext, r as EffectFactory, s as createEffect, t as Cleanup, u as onCleanup } from "./owner-f8a0d44c.mjs";
import { C as ShowProps, S as Show, _ as timed, a as Renderer, b as Loading, c as SelectionHandle, d as useFeature, f as trackedRaw, g as fitsTimer, h as MAX_TIMER_DELAY, i as RenderOptions, l as SelectionOptions, m as COMPONENT_NAMES, n as FrameHandler, o as render, p as createResource, r as FrameStats, s as BlockModifier, t as Component, u as enableSelection, v as For, x as LoadingProps, y as ForProps } from "./index-38605496.mjs";
export { type BlockModifier, COMPONENT_NAMES, type Cleanup, Component, type Context, type EffectFactory, For, type ForProps, FrameHandler, FrameStats, Loading, type LoadingProps, MAX_TIMER_DELAY, type Owner, RenderOptions, Renderer, type SelectionHandle, type SelectionOptions, Show, type ShowProps, captureSlot, createBranch, createContext, createEffect, createResource, createRoot, enableSelection, fitsTimer, getOwner, handOver, onCleanup, onMount, provideContext, render, runWithOwner, timed, trackedRaw, useContext, useFeature };