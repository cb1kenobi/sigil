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

import type { ColorLevel } from '../ansi/index.js';
import { type CanvasBackend, createInlineCanvas, type Selection } from '../canvas/index.js';
import { paintSelection, selectionRuns, selectionText } from '../canvas/selection.js';
import { createTree, type Element, paint, type Tree } from '../element/index.js';
import { settleResized, settleStyles } from '../element/paint.js';
import { overlaps, revealAfterLayout, takeReveal } from '../element/scroll.js';
import { selectableAt } from '../element/selection.js';
import { errorHandler as defaultErrorHandler } from '../error-handler.js';
import type { Capabilities, DetectOptions } from '../input/capabilities.js';
import type { InputRouter } from '../input/index.js';
import type { Box } from '../layout/index.js';
import { captureSlot, handOver, runAsComponentBody } from '../signals/effect.js';
import { createEffects, type Effects, untrack } from '../signals/index.js';
import { type AnimationFrame, Animator } from '../style/animate.js';
import {
  Cascade,
  type ColorScheme,
  type ReducedMotion,
  Restyler,
  type StyleTarget,
} from '../style/index.js';
import { type Terminal, terminal as defaultTerminal } from '../terminal/index.js';
import { errorMessage } from '../util/error-message.js';
import { hearTimersOn } from '../util/timed.js';
import { createFrameStats } from './frame-stats.js';
import { createFrameTimer } from './frame-timer.js';
import { createLayoutPass, layoutChanges } from './layout-pass.js';
import { createMedia } from './media.js';
import {
  createHeldRoot,
  disposeOwner,
  drainMounts,
  getOwner,
  nameOwner,
  type Owner,
} from './owner.js';
import { createReporter } from './reporter.js';

export { For, type ForProps, Loading, type LoadingProps, Show, type ShowProps } from './control.js';
export { timed } from '../util/timed.js';
export { captureSlot, handOver } from '../signals/effect.js';
export { fitsTimer, MAX_TIMER_DELAY } from '../util/timer.js';
export { COMPONENT_NAMES } from './component-names.js';
export { createResource } from './resource.js';
export { trackedRaw } from './raw.js';
export { useFeature } from './use-feature.js';
export {
  type BlockModifier,
  enableSelection,
  type SelectionHandle,
  type SelectionOptions,
} from './selection.js';
export {
  type Cleanup,
  type Context,
  createBranch,
  createContext,
  createEffect,
  createRoot,
  type EffectFactory,
  getOwner,
  onCleanup,
  onMount,
  type Owner,
  provideContext,
  runWithOwner,
  useContext,
} from './owner.js';

/** A component: a function of props that builds one element. */
export type Component<P = Record<string, never>> = (props: P) => Element;

/**
 * How long a frame waits for the next one, in milliseconds.
 *
 * Thirty a second. Sixty is what a browser paces to, and a terminal is not a
 * browser: every frame is bytes down a pipe that may be a network, and the
 * things a TUI animates -- a spinner, a progress bar, a clock -- quantize to
 * something slower than this anyway.
 */
const FRAME_MS = 1000 / 30;

/**
 * What one frame did, for anything reporting on the frame loop.
 *
 * Every number here is one the frame already had in hand: the restyler answers
 * with how many elements it re-resolved, the settle knows whether it laid out
 * and whether it painted, and the canvas was handed the diff's own count of the
 * cells it drew. So gathering this is a read rather than a measurement -- which
 * is why `gatherStats` can be off by default and cost nothing when it is, and
 * why turning it on costs one walk of the tree rather than a second frame.
 *
 * **It describes the frame before the one reading it.** A frame cannot report on
 * itself: the numbers are not known until it has finished, and a tree built from
 * them would be built after the layout and the paint that it is describing. So
 * `Renderer.stats` is what the last completed frame did, and a pane showing it is
 * always one frame behind -- which is the honest answer rather than a limitation,
 * because the alternative is a stat that reports on the instrument reading it.
 *
 * **Two of these numbers are the tree's and four are the grid's.** `elements` and
 * `changed` leave out every subtree `excludeFromStats()` named, which is what
 * keeps an overlay out of what it reports. `resolved`, `bytes`, `cells`, `styles`
 * and `sweeps` cannot: the first is a count the cascade hands back rather than a
 * set to filter, and the rest are the canvas's, where the diff is over a grid and
 * there is no tree left to ask which element painted a cell.
 */
export interface FrameStats {
  /** When the frame ran, from the renderer's own clock. */
  at: number;
  /** How many bytes the diff wrote. Zero for a frame that painted nothing. */
  bytes: number;
  /** How many cells the diff drew. */
  cells: number;
  /**
   * How many elements the settle reported as moved, outside the excluded
   * subtrees: the union of what it marked for layout and for paint.
   */
  changed: number;
  /**
   * How long the settle took, in milliseconds, by the renderer's clock.
   *
   * Measured from **after** the frame handlers, not from the top of the frame,
   * because `onFrame` is an observer and a debug pane is one of them: a handler
   * that spends two milliseconds rebuilding its rows would otherwise make every
   * frame read two milliseconds slower, which is the instrument measuring itself
   * in the one direction somebody turns the pane on to look at. What this is, is
   * the work the frame did.
   *
   * `Date.now` by default, so a frame under a millisecond reads as `0` or `1`.
   * An app that wants better passes `now`, which is the one clock the pacing,
   * the transitions and the frame skip all read -- a second clock here would be
   * a fourth reader with its own idea of what time it is.
   */
  duration: number;
  /** How many elements the tree holds, outside the excluded subtrees. */
  elements: number;
  /** Which frame this was, counted from the first. */
  frame: number;
  /** Whether the layout ran. */
  laidOut: boolean;
  /** Whether anything was painted. */
  painted: boolean;
  /**
   * How many elements the cascade re-resolved, over the **whole** tree.
   *
   * The number the recorded invalidation measurement is about -- a full re-match
   * of 201 elements against 100 rules is 0.67ms -- and the one of the tree-shaped
   * numbers that cannot be attributed to a subtree, because the restyler answers
   * with a count rather than with the elements it visited.
   */
  resolved: number;
  /** How many styles the canvas has interned. */
  styles: number;
  /** How many times its style table has been swept. */
  sweeps: number;
}

/** Called at the top of every frame, before the effects run. */
export type FrameHandler = (stats: FrameStats | undefined) => void;

/**
 * What `render()` takes: the backend frames go to, the stylesheets, the colour level and scheme,
 * and the frame rate.
 */
export interface RenderOptions {
  /**
   * Where frames go. Defaults to an inline canvas that follows its content.
   *
   * Which backend is the *app's* decision rather than a component's, for the
   * reason the canvas layer records at length: something that unilaterally took
   * the screen in the middle of a build log is the failure that split exists to
   * prevent. Pass a full-screen one for a dashboard.
   */
  backend?: CanvasBackend;
  /** The stylesheets. Defaults to none, which is props and inheritance. */
  cascade?: Cascade;
  /**
   * How much colour to resolve for. Defaults to the terminal's `colorLevel` where
   * it names one -- a test terminal does -- and to what the environment says
   * otherwise.
   *
   * The same number `@media (color-level: N)` reads and the depth the cascade
   * degrades to, because one scale is what keeps an author's override and the
   * automatic ladder from disagreeing about what `2` means.
   */
  colorLevel?: ColorLevel;
  /**
   * Whether `colorLevel` is the caller's decision, so a `detect()` reply may not
   * raise it. Off by default.
   *
   * Off is right for a level somebody filled in on the caller's behalf, which is
   * what `mountLive()` does with the environment's own guess: that is a guess a
   * reply has to be able to beat. On is for a level the caller itself chose --
   * `runApp()` sets it exactly when the app named one, the way a named
   * `colorScheme` is never overruled. Raise-only still protects a level of zero
   * either way. Has no effect without a `colorLevel`.
   */
  pinColorLevel?: boolean;
  /**
   * Whether the destination has a light background or a dark one.
   *
   * The top of four sources, and the order is "more specific knowledge about the
   * same question": this, then `SIGIL_COLOR_SCHEME`, then a reply to an OSC 11
   * query where `detect()` was called, then `COLORFGBG`, then dark -- with
   * `setColorScheme()` above all of them, for an app that changes its mind. Unlike
   * `colorLevel` a value named here is **not** overruled by a reply, because
   * nothing fills this in on a caller's behalf -- an app that names one may be
   * painting its own background, so it is stating a fact about its output rather
   * than guessing at the terminal.
   */
  colorScheme?: ColorScheme;
  /**
   * The effect scope. Defaults to one of this renderer's own.
   *
   * Its own rather than the module's, which was the first answer and is a trap:
   * a scope holds one scheduler and one error handler, so a second `render()`
   * installed its frame loop over the first's. The first renderer then painted
   * nothing ever again, an effect that threw in *either* tore down whichever
   * had installed last -- restoring the terminal out from under the other --
   * and disposing one put back the handlers it had saved rather than the ones
   * in place. A `createEffect()` inside a component still reaches this loop,
   * because it asks the owner it was created under rather than the module.
   */
  effects?: Effects;
  /** Milliseconds between frames. Defaults to 1000/30. */
  frameMs?: number;
  /**
   * Whether each frame records what it did. Defaults to `false`.
   *
   * Off by default because a frame that is not asked pays nothing at all: the
   * numbers are already produced by the passes that compute them, and what
   * turning this on adds is one walk of the tree per frame -- which is what
   * `elements` and `changed` cost, since both leave out the subtrees
   * `excludeFromStats()` named and that is a question only a walk answers.
   *
   * A flag rather than always-on for the reason the sweep's growth factor is a
   * comparison rather than a walk: an app that never reads the numbers should
   * not pay `O(elements)` a frame to produce them.
   */
  gatherStats?: boolean;
  /**
   * Where the frame loop reads the time. Defaults to `Date.now`.
   *
   * Injectable because an animation test that depends on wall time is flaky
   * forever, which is the same reason `frameMs` is an option -- and a fake timer
   * that patches `Date.now` happens to work only for as long as nothing else in
   * the process wants a real clock. One function, asked by the pacing, by the
   * transitions and by the frame-skip arithmetic, so none of the three can come
   * to disagree about what time it is.
   */
  now?: () => number;
  /**
   * Whether animations run, or collapse to their end state.
   *
   * The top of three sources, and the order is the scheme's: this, then
   * `SIGIL_REDUCED_MOTION`, then whether there is a terminal to animate on. An
   * app that names one is stating a fact about its output; the variable is the
   * user correcting the detection; and a pipe, a file or a CI log has no frames
   * at all, so an animation there would write a line per tick into something
   * nobody will watch play.
   */
  reducedMotion?: ReducedMotion;
  /**
   * How many rows an inline canvas occupies. Defaults to following the content.
   *
   * Ignored when `backend` was passed: how big that is, is its owner's.
   */
  height?: number;
  /**
   * How many columns an inline canvas occupies. Defaults to the terminal's.
   *
   * `'auto'` follows the content instead, which is what a spinner or a prompt
   * wants: a canvas paints every cell it owns, so one the width of the screen
   * ends each row with blanks out to the margin -- invisible on screen, and
   * trailing whitespace in the scrollback once the frame is left behind.
   *
   * The default is the terminal's rather than auto, unlike the height, because
   * the two costs are not the same. A canvas taller than its content reserves
   * rows of screen that nothing is using, which is always wrong inline; one as
   * wide as the screen merely writes blanks, which is what an app drawing a
   * panel wants. Ignored when `backend` was passed.
   */
  width?: number | 'auto';
  /**
   * Where a throw from a component, an effect or a frame goes.
   *
   * Called only once the screen is back whenever a teardown is involved. What
   * this throws does not stop the teardown or the other reports. It is raised
   * from the call that was doing the reporting once every report has been tried:
   * `frame()`, `dispose()`, or `render()` itself. Several throws are raised as an
   * `AggregateError`. There are two exceptions, both where nothing is on the stack
   * to catch it. A failure that arrives through an effect's flush: what this throws
   * there is reported to stderr by the effect scope, with the exit code set, and
   * not raised. And a frame that fails on the renderer's own timer: it is written
   * the same way, as `Error in frame: ...` and `Error in frame error handler: ...`.
   */
  onError?: (error: unknown) => void;
  /**
   * Called with the renderer before the first frame is painted, which is before
   * `render()` has returned it.
   *
   * What a caller that has to hand the renderer to something running *on* that
   * first frame needs: an `onMount()` callback fires inside `render()`, so a
   * `view` the caller assigns from the return value is not there yet. The
   * renderer is complete when this is called -- it is the object `render()` goes
   * on to return -- but nothing has been drawn, so it is a handle to keep and not
   * a screen to read. It must not throw: a throw here leaves `render()` with
   * nothing torn down, which a throw from the component's body does not.
   */
  onReady?: (renderer: Renderer) => void;
  /** The terminal. Defaults to the process's. */
  terminal?: Terminal;
}

/** A mounted component: the frame loop that keeps its canvas current, and what stops it. */
export interface Renderer {
  /**
   * Whether anything is mid-transition or mid-animation.
   *
   * The one thing the animation machinery exposes, and deliberately the only
   * thing: there is no `onfinish`. An event needs a target identity, a delivery
   * point inside the frame -- where a handler writing a signal is the
   * re-entrancy `runFrame()` already refuses -- and a story for an element
   * unmounted mid-flight. All three have answers and none of them has a caller
   * yet, which is the rule `which` waited on. What a caller genuinely cannot
   * observe any other way is whether the loop will keep going, so that is what
   * is here.
   */
  readonly animating: boolean;
  /** Where frames are going. */
  readonly backend: CanvasBackend;
  /**
   * Asks the terminal what it is, and restyles if the answer moved anything.
   *
   * **This is the only thing in the library that probes**, and it is a method on
   * a mounted renderer rather than a step inside `render()` for the reason
   * SIG-108 exists: a CLI must not pay a round trip to print one line, so
   * `main()`, `parse()`, the help screen and `renderToString()` write no query
   * ever. Environment inference stays the default answer and the synchronous one;
   * this refines it.
   *
   * The first frame does not wait for it. A reply that changes the colour level
   * is published as a media-context change and the frame loop does with it what
   * it already does with a resize -- a full re-match, a layout and a repaint --
   * so this is a signal that settles a frame or two in rather than a startup
   * phase.
   *
   * It takes the router rather than building one, because one thing owns stdin
   * and which backend and which input an app has are the app's decisions. The
   * order is `render()`, then `createInput({ root: view.root })`, then this.
   *
   * @param input - The router. It reads the reply out of the key stream.
   * @param opts - Which capabilities to ask for.
   * @returns What came back, which for a terminal that said nothing is nothing,
   *   and for a renderer that has already gone is nothing without a query being
   *   written. A query that could not be *written* propagates, for the reason
   *   `InputRouter.query()` gives: a broken stream is not a quiet terminal.
   */
  detect(input: InputRouter, opts?: DetectOptions): Promise<Capabilities>;
  /**
   * Unmounts everything, disposes every effect, and gives the screen back.
   *
   * The last frame stays where it was drawn, which inline means in the log,
   * with the cursor below it -- so ordinary output after this lands where it
   * looks like it will.
   *
   * To erase it instead, call `backend.stop()` *before* this: finishing the
   * region is what hands the rows back, and afterwards there is no anchor left
   * for an erase to be relative to, so a `stop()` on the other side of this
   * quietly does nothing.
   *
   * What a dispose handler, a cleanup or `backend.done()` itself threw goes to
   * `onError` after the screen is back, and what `onError` throws in turn is
   * raised from here.
   */
  dispose(): void;
  /**
   * Leaves a subtree out of what `stats` reports about the tree.
   *
   * For a pane that is part of the tree it is reporting on, which is what a
   * debug overlay is: "how many elements changed this frame" that counts the
   * overlay's own rows is a measurement of the instrument. It excludes the
   * element **and its descendants**, read at the moment the stats are gathered
   * rather than captured, so a pane that rebuilds its rows needs to say this
   * once.
   *
   * It reaches `elements` and `changed` and nothing else, for the reason
   * `FrameStats` records: the other numbers are a count the cascade hands back
   * and four the canvas measured over a grid, and neither has a subtree to leave
   * out.
   *
   * The returned function is how it goes back in, and not calling it keeps that
   * element reachable for as long as the renderer is -- the set is a strong one,
   * and `countTree()` walks from the root, so an excluded element that was then
   * removed from the tree is never visited and never dropped. `dispose()` clears
   * the set, so the leak is bounded by the renderer rather than by the process.
   *
   * @param element - The subtree's root.
   * @returns Puts it back in. Idempotent, and safe after `dispose()`.
   */
  excludeFromStats(element: Element): () => void;
  /**
   * Whether this renderer went because something it ran threw.
   *
   * `true` once a frame, an effect, a layout handler or the first paint has failed
   * and the renderer has torn itself down -- set before that teardown starts, so a
   * dispose handler can already read it. `false` while mounted and after
   * `dispose()`, which is somebody deciding it was done. `mounted` is `false` in
   * both cases, which is the question this answers and that one cannot: a
   * cleanup reported during either teardown looks the same from `onError`, and
   * whether the unmount was a failure or a decision is the renderer's to say.
   */
  readonly failed: boolean;
  /** Settles and paints a frame now, whatever the pacing says. */
  frame(): void;
  /** Asks for a frame, for a mutation a signal did not make. */
  invalidate(): void;
  /**
   * Changes the color scheme this renderer resolves `@media (prefers-color-scheme)`
   * against, for as long as it is mounted.
   *
   * What an app calls when it changes what it draws against: a theme that paints a
   * light page over a dark terminal is a light scheme whatever the terminal is,
   * and nothing the renderer detected can say so. It is the top of the chain --
   * above the `colorScheme` option, the user's `SIGIL_COLOR_SCHEME`, a reply to
   * `detect()` and `COLORFGBG` -- because it is the app's own decision, taken after
   * everything the option could have known, and the one source that has to be able
   * to overrule the option it was given at the start.
   *
   * `undefined` takes the decision back: the scheme is whatever the chain below
   * says, as though this had never been called. A reply that arrives while a scheme
   * is set is still recorded and takes effect then, so a terminal that answered
   * during a light theme is not forgotten when the theme goes.
   *
   * The restyle is a media-context change, the same one a resize and a `detect()`
   * reply publish: a full re-match, a layout and a repaint on the next frame, and
   * only when the answer actually moved. Setting the scheme the chain already
   * resolves to costs nothing, and so does a call after `dispose()`.
   *
   * @param scheme - The scheme to resolve against, or `undefined` for what was
   *   detected.
   */
  setColorScheme(scheme: ColorScheme | undefined): void;
  /**
   * Calls back once, when this renderer goes -- by `dispose()`, or by a frame
   * that failed.
   *
   * For whatever was handed the renderer rather than created inside its tree: a
   * toast raised from a key handler, a binding on a router the app goes on
   * owning. Something created in a component body already goes with the owner
   * tree, so this is for the things nothing owns.
   *
   * It fires first, before the owner tree is disposed and before the screen goes
   * back, so a handler still has the whole tree to take its own part out of --
   * and `mounted` already reads `false`, because no frame will paint again. A
   * handler that throws is reported to `onError` and the rest still run, and so
   * does the teardown: one failing listener must not leave the screen unrestored.
   *
   * A handler given to a renderer that has already gone is called at once rather
   * than kept, which is `onCleanup()`'s rule for a disposed owner: nothing would
   * ever call it otherwise. That includes one subscribed by another handler while
   * these are being called.
   *
   * @param handler - Called once, with nothing.
   * @returns Unsubscribes. A handler removed while these are being called is not
   *   called; after the renderer has gone, it does nothing.
   */
  onDispose(handler: () => void): () => void;
  /**
   * Calls back at the top of every frame, before the effects run.
   *
   * Before rather than after, which is the whole of what it is for: a handler
   * that writes a signal or touches an element is settled, laid out and painted
   * by the **same** frame that called it, so a pane reading some non-reactive
   * source picks its changes up on a frame that was already happening rather
   * than asking for one of its own. A handler that runs after the paint would be
   * a frame late and would have to ask for another.
   *
   * It is handed the stats of the frame **before** this one, for the reason
   * `FrameStats` gives: this frame has not done anything yet, and a frame that
   * reported on itself would have to report before it had.
   *
   * A handler that throws is reported to `onError` and the frame carries on: a
   * frame callback is an observer, and a failing observer must not take the
   * screen down -- which is the rule an `onMount` throw already follows.
   *
   * @param handler - Called with the last frame's stats, or `undefined`.
   * @returns Unsubscribes. A handler registered while a frame is dispatching
   *   does not receive that frame, and one removed during it is not called.
   */
  onFrame(handler: FrameHandler): () => void;
  /** Whether this renderer is still mounted. */
  readonly mounted: boolean;
  /**
   * The root owner the component ran under, which is what disposes everything the
   * tree built.
   *
   * For something that has to build under an owner from a place that has none -- a
   * key handler, a promise settling -- and has only the renderer: a branch of this
   * one is disposed with the renderer even if nothing else disposes it, and runs
   * its effects through this renderer's own factory, so a signal it reads asks for
   * a frame. `openModal()` builds a `body` function under one. Hand it to
   * `runWithOwner()`; a caller that disposes what it built disposes the branch,
   * and never this owner itself.
   */
  readonly owner: Owner;
  /** What the component built. Hand this to `createInput()` for keys and focus. */
  readonly root: Element;
  /**
   * What holds each element's resolved style.
   *
   * Exposed for reading what an element resolved to. A stylesheet swapped at
   * runtime is *not* its business any more: change the cascade -- `add()`,
   * `remove()`, `replace()` -- and the renderer restyles on its own, so nobody
   * calls `touchSheets()` from outside.
   *
   * It is incremental (SIG-392): a frame trusts the marks `drainMarks()` hands it
   * and visits only what they lead to. So do not call `update()` or
   * `resolveStyles()` on it, and do not take the tree's marks yourself -- either
   * leaves an element the frame was never told about with the style it had.
   */
  readonly restyler: Restyler;
  /**
   * What is selected, if anything.
   *
   * Two cells and a mode, over the painted grid rather than over the tree --
   * `canvas/selection.ts` records why. The renderer holds it because it is the
   * thing that paints, and because a selection that moved has to ask for a frame
   * the way any other change does.
   */
  readonly selection: Selection | undefined;
  /**
   * What the last completed frame did, or `undefined`.
   *
   * `undefined` with `gatherStats` off, and before the first frame has finished.
   */
  readonly stats: FrameStats | undefined;
  /**
   * Selects a region, or clears the selection.
   *
   * Asks for a frame, and that frame repaints: the highlight is a style override
   * recomputed from the live selection every time the tree is drawn, so moving
   * the selection without a repaint would leave the old one on screen.
   *
   * @param next - The selection, or `undefined` for none.
   */
  setSelection(next: Selection | undefined): void;
  /**
   * The text the selection covers, read off the frame last painted.
   *
   * Laid-out text: a paragraph that wrapped comes back with its wrap points in
   * it, and a two-column row comes back as both columns per line. That is what
   * selecting from a terminal has always given you, and the rectangular mode is
   * the answer where it is not what was wanted. Trailing blanks go per line, and
   * a cell `selectable` excludes comes back as a blank.
   *
   * @returns The text, or `''` with nothing selected.
   */
  selectionText(): string;
  /**
   * The element tree, for anything that wants to read the marks.
   *
   * Reading, not draining: `take()` hands the marks to the caller and the frame
   * then never sees them, which an incremental restyler cannot recover from.
   */
  readonly tree: Tree;
}

/**
 * Mounts a component and starts the frame loop.
 *
 * @param component - Builds the root element. Runs once, under a root owner.
 * @param opts - The backend, the sheets, and the pacing.
 * @returns The handle.
 */
export function render(component: () => Element, opts: RenderOptions = {}): Renderer {
  const terminal = opts.terminal ?? defaultTerminal;
  const ownBackend = opts.backend === undefined;
  const backend =
    opts.backend ??
    createInlineCanvas({
      height: Math.max(1, opts.height ?? 1),
      terminal,
      // a width of its own for an auto one, which reads backwards and is the
      // point: a canvas built without one follows the terminal by erasing and
      // resizing *itself* on every resize, and an auto-width canvas is already
      // re-measured and resized by the frame -- so a spinner twelve columns
      // wide blinked off and back on every time the window changed by a column
      // it was not using. The starting number is the screen's and the first
      // frame narrows it. A canvas that is neither is left to follow the
      // terminal, because nothing else here would move it
      width:
        typeof opts.width === 'number'
          ? Math.max(1, opts.width)
          : opts.width === 'auto'
            ? Math.max(1, terminal.width)
            : undefined,
    });
  /**
   * An inline canvas of our own, with no height named, follows what it draws.
   *
   * One row is the default and is useless for anything but a spinner, and the
   * height a component comes out as is not a number anybody can supply before
   * it has been laid out.
   */
  const autoHeight = ownBackend && opts.height === undefined;
  /** The same for the width, which is opt-in for the reason `width` records. */
  const autoWidth = ownBackend && opts.width === 'auto';
  const frameMs = Math.max(0, opts.frameMs ?? FRAME_MS);
  const clock = opts.now ?? Date.now;
  const scope: Effects = opts.effects ?? createEffects();
  const cascade = opts.cascade ?? new Cascade([]);
  // incremental: `drainMarks()` reports every change before every update
  const restyler = new Restyler(cascade, { incremental: true });
  const animator = new Animator<Element>(cascade);
  const onError = opts.onError ?? ((error: unknown) => defaultErrorHandler(error));

  let disposed = false;
  let failed = false;
  /** Whether the next frame lays out and paints whatever the marks said. */
  let full = true;
  let owner: Owner | undefined;
  let offResize: (() => void) | undefined;
  let offCascade: (() => void) | undefined;
  /**
   * Whether the sheets changed since the animator last heard.
   *
   * Told in the frame, after the restyle, rather than when the cascade says so:
   * the animator reads each element's *new* base, which only the settle has
   * written, and a swap that comes in mid-frame waits for the next one instead of
   * being told twice.
   */
  let sheetsMoved = false;
  /** Whether a frame is settling, which is what makes `frame()` safe to call. */
  let settling = false;
  /** What is selected, which the paint pass draws over whatever it drew. */
  let selected: Selection | undefined;
  /**
   * Whether the next frame has to paint whatever else it finds to do.
   *
   * The selection is not an element and not a style, so nothing in `Marks` or in
   * the restyler's answer can say it moved -- and `full` is the wrong flag,
   * because that forces a layout and no box has moved. A selection change is
   * exactly a repaint.
   */
  let repaint = false;

  /**
   * What is told at the top of each frame.
   *
   * Dispatched over a copy **and** a membership check, which are two rules and
   * not one: without the copy, a handler registered by another handler receives
   * the very frame that registered it, and whether it does depends on where in
   * the iteration it joined; without the check, the copy calls one that has just
   * unsubscribed. The rule the router's bindings and `Terminal.onResize()`
   * already keep.
   */
  const frameHandlers = new Set<FrameHandler>();
  /** What is told when this renderer goes: over a copy, with a membership check, as above. */
  const disposeHandlers = new Set<() => void>();

  /** Calls one dispose handler, reporting rather than raising what it throws. */
  function callDisposeHandler(handler: () => void): void {
    try {
      handler();
    } catch (error) {
      onError(error);
    }
  }

  // the pacing and the one timer, which is how a frame is asked for
  const frameTimer = createFrameTimer({
    clock,
    frameMs,
    live: () => !disposed && !failed,
    run: runFrame,
  });
  const requestFrame = frameTimer.request;

  const media = createMedia({
    cascade,
    // what a moved context implies, which is the renderer's to do: a full re-match,
    // the animator, and a frame
    changed() {
      restyler.touchMedia();
      // and the animator, because `prefers-reduced-motion` is one of the queries
      // that moved: whether an animation runs is a live answer, and a running one
      // that the preference now refuses has to stop asking for frames
      animator.touchMedia(clock());
      full = true;
      requestFrame();
    },
    live: () => !disposed && !failed,
    options: opts,
    terminal,
  });
  const { publish: publishMedia, read: readMedia } = media;
  readMedia();

  /**
   * What every frame records about itself, and the subtrees it leaves out.
   *
   * The record is the *previous* frame's by construction: it is written at the
   * bottom of `settle()`, so what a frame handler at the top of the next one is
   * handed is the one before it.
   */
  const frameStats = createFrameStats({
    canvasStats: () => backend.canvas.stats,
    clock,
    gather: opts.gatherStats === true,
    root: () => root,
  });

  /**
   * Unmounts the tree and, for a `dispose()`, finishes the region.
   *
   * What a dispose handler or a cleanup throws is collected and handed back
   * rather than reported, because `onError` is the caller's and so is what it
   * throws: reporting from in here put it ahead of the screen coming back, and an
   * `onError` that threw left the rest of the teardown undone along with the
   * screen. Everything in the unmount that runs code from outside this file --
   * the dispose handlers, the terminal's and the cascade's unsubscribes, the
   * owner cleanups -- is caught one call at a time, so the unmount itself does
   * not throw. `backend.done()` runs after it, and what that throws is collected
   * with the rest.
   *
   * @returns What was thrown, in the order it was thrown.
   */
  function teardown(finish: boolean): unknown[] {
    if (disposed) {
      return [];
    }
    disposed = true;
    const thrown: unknown[] = [];
    unmount(thrown);
    // and the screen goes back, which is what `dispose()` has always claimed to
    // do and did not. An inline backend holds its rows until it is told
    // otherwise: the anchor stays, and with it the arithmetic that says where
    // the frame's top is relative to the cursor. A `console.log()` after
    // `dispose()` moved the real cursor and left that arithmetic describing
    // somewhere else, so the erase the region does on its way out started two
    // rows *inside* the frame and cleared downwards -- taking the log line with
    // it and leaving the top of the frame behind. `done()` leaves the frame in
    // the log and puts the cursor below it, which is the state the docs
    // describe. Not on the failure path: there the caller wants it erased, and
    // `release()` calls `stop()` itself
    if (finish) {
      try {
        backend.done();
      } catch (error) {
        thrown.push(error);
      }
    }
    return thrown;
  }

  /** The unmount half of `teardown()`, collecting what the app's code threw. */
  function unmount(thrown: unknown[]): void {
    frameTimer.cancel();
    // whoever asked to be told, first: the tree is still whole and every owner
    // still mounted, so a handler can take its own part out of it. `disposed` is
    // already set, so a handler subscribed from in here is called at once rather
    // than added to a set this loop has already copied
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const handler of [...disposeHandlers]) {
      if (disposeHandlers.delete(handler)) {
        try {
          handler();
        } catch (error) {
          thrown.push(error);
        }
      }
    }
    // and what was handed to this renderer goes with it, which is the renderer's
    // own half of "put back what you attached": a handler nothing will ever call
    // and an excluded element nothing will ever walk are both references this
    // object has no further use for. A caller that holds an unsubscribe may
    // still call it, which is why these are cleared rather than replaced.
    //
    // **Declared rather than pinned**, because nothing can observe it: no frame
    // runs after this, `stats` is not recomputed, and a second renderer has sets
    // of its own -- so what the clear buys is that a disposed renderer stops
    // holding an app's handler and a subtree it was asked to skip, which is the
    // category `Restyler.forget()` is in. The sabotage pass found the first test
    // for it to be vacuous for exactly that reason, and it was deleted rather
    // than made to look load bearing
    frameHandlers.clear();
    frameStats.clear();
    // the two unsubscribes belong to a terminal and a cascade the caller may
    // have passed, so one that throws is collected like a cleanup rather than
    // leaving the owner tree below undisposed
    for (const off of [offResize, offCascade]) {
      try {
        off?.();
      } catch (error) {
        thrown.push(error);
      }
    }
    scope.setScheduler(previousScheduler);
    scope.setErrorHandler(previousHandler);
    if (owner) {
      // collected rather than thrown: this is the renderer unmounting rather
      // than a caller who asked, and the rule that one failing cleanup must
      // not leave the rest of the teardown undone is why it collects. Reported
      // by whoever called the teardown, once the screen is back
      thrown.push(...disposeOwner(owner, false));
    }
  }

  /**
   * Unmounts, stops the backend and restores the terminal, each whatever the
   * others threw, which is the failure path's teardown.
   *
   * @returns What was thrown on the way, for the caller to report.
   */
  function release(): unknown[] {
    const thrown: unknown[] = [];
    for (const step of [
      () => thrown.push(...teardown(false)),
      () => backend.stop(),
      () => terminal.restore(),
    ]) {
      try {
        step();
      } catch (error) {
        thrown.push(error);
      }
    }
    return thrown;
  }

  // taken here, in the call, for the fallbacks the frame timer writes from outside it (SIG-918)
  const slot = captureSlot();
  const reporter = createReporter(onError, slot);
  const { raiseThrown, reportOnTimer, report, tell, thrownBy, failTold } = reporter;

  /**
   * Ends the renderer over a failure, and reports it.
   *
   * @param error - What failed.
   * @param onTimer - Whether the frame was run by its own timer, which has no call
   *   to raise what `onError` threw through: it is written by the default report
   *   instead (SIG-674), the way a handler that throws under an effect's flush is.
   * @param fromTold - Whether `error` is what `onError` threw for the frame's own
   *   errors, which `told` holds (SIG-682). Said by `runFrame()` alone: an effect
   *   that fails mid-frame is `fail()`ed by the scope while `told` may already hold
   *   something, and has nothing to do with it.
   */
  function fail(error: unknown, onTimer = false, fromTold = false): void {
    if (failed) {
      return;
    }
    failed = true;
    // the terminal comes back before anything is written about why: a CLI that
    // dies on the alternate buffer with the cursor hidden has eaten the user's
    // shell, and a message printed into a half-drawn frame is unreadable. What the
    // teardown threw is said first, in the order it was thrown, then the failure
    const errors = release();
    if (!onTimer) {
      raiseThrown(report([...errors, ...thrownBy(error, fromTold)]));
      return;
    }
    for (const each of errors) {
      handOver(onError, each, 'Error in frame', slot);
    }
    reportOnTimer(error, fromTold);
  }

  const { layoutInto, resized, shifted } = createLayoutPass({
    autoHeight,
    autoWidth,
    backend,
    root: () => root,
    terminal,
  });

  /**
   * Hands what the tree recorded to the restyler and the animator.
   *
   * A function rather than a block inside `settle()` because a frame drains twice:
   * once for what the effects did, and again for what a resize handler did after
   * the layout. `take()` drains rather than the caller clearing, so the second
   * call sees exactly what the handlers touched and nothing else -- which is what
   * narrows the re-match to the rows a window built and the two spacers whose
   * heights it wrote, where `renderToString()` has no tree and pays a full one.
   *
   * @returns What was recorded, for whoever wants to read it.
   */
  function drainMarks(): ReturnType<Tree['take']> {
    const marks = tree.take();
    for (const element of marks.classes) {
      restyler.touchClasses(element);
    }
    for (const element of marks.within) {
      restyler.touchState(element, 'focus-within');
    }
    for (const element of marks.props) {
      restyler.touchProps(element);
    }
    for (const element of marks.children) {
      restyler.touchChildren(element);
    }
    for (const element of marks.removed) {
      // still attached means it was moved rather than removed, and a move is a
      // removal and an insertion -- forgetting one of those would throw away
      // the style of every row a `For` reordered
      if (!element.tree) {
        restyler.forget(element);
        animator.forget(element);
      }
    }
    // a selection is two cells of the grid, and a scroll moves the text under them while
    // the cells stay put -- so the highlight would mark text the user never dragged over.
    // Dropped rather than moved, which is the same answer a resize gets: moving it needs
    // an anchor in content coordinates, and that is the tree reference the model refuses
    if (selected && marks.scrolled.size > 0 && scrolledUnderSelection(marks.scrolled, selected)) {
      selected = undefined;
      repaint = true;
    }
    return marks;
  }

  /**
   * Judges the moves a paint recorded, and takes them, so the next frame does not hear them twice.
   *
   * Emptying the set is safe because nothing else reads it: the selection check is its one
   * reader and it has just been given every element in it. A second reader would have to
   * look before this runs, or this would have to stop clearing.
   *
   * @param scrolled - The tree's own set, which this empties.
   */
  function lateMoves(scrolled: Set<Element>): void {
    if (scrolled.size === 0) {
      return;
    }
    if (selected && scrolledUnderSelection(scrolled, selected)) {
      selected = undefined;
    }
    scrolled.clear();
  }

  /**
   * Whether any box that scrolled overlaps a row the selection covers.
   *
   * Asked of the selection's own runs, which is the one reading of what it covers, and of
   * the viewport's box as the frame being judged has it. For the drain at the top of a frame
   * that is the last layout's, which is the one the highlight was painted over; for the
   * look after a paint it is **this** frame's, because that is where the paint left the
   * viewport -- a viewport that also moved is judged by where it was as well, which is
   * `shiftedUnderSelection()`'s. A viewport with no box has never been laid out, so nothing
   * was ever painted under it.
   */
  function scrolledUnderSelection(scrolled: ReadonlySet<Element>, sel: Selection): boolean {
    const runs = selectionRuns(sel, backend.width, backend.height);
    for (const element of scrolled) {
      if (element.box && coversRun(runs, element.box, element.clip)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Clears the selection if a layout moved a viewport under it, and empties what it was told.
   *
   * A viewport can move with nobody scrolling it: a sibling above it grows, a pane opens, a
   * banner pushes the column down. Every cell under the selection then holds other text and
   * the highlight stays where it was, which is what `scrolled` exists to stop and cannot hear
   * -- nothing wrote an offset and nothing said `moved()`. `arrange()` is the one place that
   * knows, because it is where a box is written over the one before it, so it records each
   * viewport whose origin changed and the box it had; this reads those after the layout.
   * Where it was **and** where it is are both asked, since text moving off the selection
   * changes what is under it as much as text moving onto it. A viewport that ended where it
   * started is skipped, whatever the passes in between did: a frame lays out twice for an
   * auto-height canvas and again after a layout handler, and a viewport held to the bottom of
   * one is at another row in the first pass than in the second. A viewport that moved and
   * overlaps nothing under the selection leaves it alone, so an unrelated sibling growing
   * costs the selection nothing (SIG-897).
   *
   * Always empties, selection or not: the box kept is the last painted one, so an entry left
   * from a frame with nothing selected would be judged against a selection made since.
   */
  function shiftedUnderSelection(): void {
    if (shifted.size === 0) {
      return;
    }
    if (selected) {
      const runs = selectionRuns(selected, backend.width, backend.height);
      for (const [element, was] of shifted) {
        const now = element.box;
        // moved in one pass and back in the next: nothing is under the selection that was not
        if (now && now.x === was.box.x && now.y === was.box.y) {
          continue;
        }
        if (coversRun(runs, was.box, was.clip) || (now && coversRun(runs, now, element.clip))) {
          selected = undefined;
          break;
        }
      }
    }
    shifted.clear();
  }

  /**
   * Whether a box overlaps a row the selection covers, over the part of it that is on screen.
   *
   * The clip is what an ancestor leaves visible: a viewport inside another one that has
   * scrolled it out of sight painted nothing under the selection, whatever its box says.
   */
  function coversRun(
    runs: readonly { length: number; x: number; y: number }[],
    box: Box,
    clip: Box | undefined
  ): boolean {
    for (const run of runs) {
      const cells = { height: 1, width: run.length, x: run.x, y: run.y };
      if (overlaps(box, cells) && (!clip || overlaps(clip, cells))) {
        return true;
      }
    }
    return false;
  }

  /**
   * Tells whoever is watching that a frame is starting.
   *
   * At the top of the frame, before the flush, so that what a handler writes is
   * settled by this frame rather than by the next one.
   */
  function dispatchFrame(): void {
    if (frameHandlers.size === 0) {
      return;
    }
    // a copy, and `has`: the two rules this file's own handler sets already keep
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const handler of [...frameHandlers]) {
      if (!frameHandlers.has(handler)) {
        continue;
      }
      try {
        handler(frameStats.current);
      } catch (error) {
        // reported rather than raised: this is an observer of the frame, and a
        // failing observer must not take the screen down. Raising would reach
        // `runFrame()`'s catch, which is `fail()`
        tell(error);
      }
    }
    // an `onError` that threw does not stop the handlers after it hearing the
    // frame, which is what a throwing handler never did either (SIG-682)
    failTold();
  }

  /**
   * Style, then layout, then paint: each implies the ones after it, and each is
   * skipped when nothing asked for it.
   */
  function settle(): void {
    // 0. whoever is watching the loop, told *before* the flush: a handler that
    //    writes a signal or touches an element is settled, laid out and painted
    //    by this frame rather than by one it had to ask for. What it is handed is
    //    the frame before this one, because this one has done nothing yet
    const began = clock();
    dispatchFrame();
    if (disposed || failed) {
      // a handler called `dispose()`, which is the one thing it may do that
      // makes carrying on wrong
      return;
    }
    // and the clock the duration is measured from starts *here*, after the
    // observers: `FrameStats.duration` records why
    const worked = clock();

    // 1. run whatever went stale. Effects write to elements, so this is what
    //    produces the marks the rest of the frame reads
    scope.flush();

    // an effect that threw was reported by the scope's error handler, which is
    // `fail()` -- and a handler is called rather than thrown through, so the
    // flush returns normally and this frame would otherwise carry on over a
    // renderer that has already given the screen back: painting onto the
    // restored terminal, and draining mount callbacks against an owner whose
    // cleanups have all run
    if (disposed || failed) {
      return;
    }

    // 2. hand what the tree recorded to the restyler, which is the join between
    //    what changed and what that implies. Without it a restyler kept across
    //    frames re-resolves nothing after the first, and does it silently: the
    //    state really did change and the selector really would match, and the
    //    frame was simply never asked
    const marks = drainMarks();
    // what a `scrollIntoView()` since the last frame left for the layout (SIG-1376). Taken
    // here, with the marks it came with, so that it is paid by the frame those marks asked
    // for. One left from inside this frame -- an `onScroll` that moves the focus -- is the
    // next frame's, which that mark asked for too
    const reveal = takeReveal(tree);
    const update = settleStyles(root, restyler);

    // 2a. the animation, which sits between the cascade and the screen: the
    //     settle has just written each element's *base* style, so the animator
    //     is shown the change and then writes what is actually presented over
    //     the top. Nothing here touches the restyler, which is the whole of
    //     "an animation writes through to paint rather than marking style
    //     dirty" -- the cascade is not re-run for a frame of an animation
    const at = clock();
    /**
     * Shows the animator what a settle wrote, and puts what it presents on screen.
     *
     * A function because a frame settles **twice** when a resize rebuilt something,
     * and both halves of this have to happen for the second settle as well. Missing
     * either was a defect. Without the *observe*, a row that first exists because an
     * `onResize` handler built it is never shown to the animator at all -- it is in
     * the second settle's `paint` and in no other, and the next frame has no mark
     * for it -- so `animation: pulse 1s infinite` on a row a **resize** revealed
     * never started, while the same row revealed by a wheel notch did, because
     * `scrollTo()` runs the handler before the frame. And without the *present*,
     * `settleStyles()` writes the base style over every animating element it
     * re-resolves, so the frame draws and lays out those animations at their start.
     *
     * `tick()` at an unchanged `now` answers the same thing twice: the overrides
     * come out equal, so nothing is reported as moved and the presented objects keep
     * their identity -- which is what makes asking again safe rather than a second
     * frame of the animation.
     *
     * @param paint - What the settle says changed, which is who to observe.
     * @returns What the animator answered, for the frame to fold into its marks.
     */
    const animate = (paint: Iterable<StyleTarget>): AnimationFrame<Element> => {
      for (const target of paint) {
        // the restyler answers in terms of `StyleTarget`, which is what keeps it
        // free of the element tree; what it was handed is this tree's elements
        const element = target as Element;
        animator.observe(element, element.style, at);
      }
      if (sheetsMoved) {
        sheetsMoved = false;
        // an element the swap did not restyle was not observed above, and a
        // `@keyframes` rewritten under a name it already uses changes nothing it
        // would have said
        animator.touchSheets(at);
      }
      const frame = animator.tick(at);
      for (const [element, style] of frame.styles) {
        element.style = style;
      }
      // and an element whose last override has just gone is handed its base style
      // back. The settle writes only what it re-resolved, so nothing else will:
      // when it wrote the base over every element each frame, an animation that
      // ended was undone by the next settle without anybody asking, and now the
      // presented style it was left holding would stay on screen for good
      for (const target of frame.paint) {
        const element = target as Element;
        if (!frame.styles.has(element)) {
          element.style = restyler.styleOf(element) ?? element.style;
        }
      }
      return frame;
    };
    const animated = animate(update.paint);

    // the restyler answers for what a *style* change implies and cannot answer
    // for the other two. A text that was edited or a `raw` that re-measured
    // changed no style and is a different size, which is `marks.layout`. And a
    // child added, removed or moved changed no style either, while every box
    // after it is somewhere else -- found by a `For` that reordered its rows
    // correctly and drew them in the old order, because the frame had nothing
    // telling it to lay out again
    //
    // an animated *geometry* property is in `LAYOUT_PROPERTIES`, so it really
    // does have to re-lay-out -- which is the one refinement the recorded
    // architecture needed and is why the animator reports the two separately.
    // What makes it affordable is that geometry interpolates in whole cells, so
    // a box going from ten columns to twenty lays out ten times rather than
    // once per frame
    const needLayout =
      full ||
      update.layout.size > 0 ||
      marks.layout.size > 0 ||
      marks.children.size > 0 ||
      animated.layout.size > 0;
    const needPaint =
      needLayout ||
      repaint ||
      update.paint.size > 0 ||
      marks.paint.size > 0 ||
      animated.paint.size > 0;

    if (needLayout) {
      // what the frame was told changed, which is how much of the tree a layout has to reach
      // (SIG-771): nothing known when the whole frame is asked for, a rule of its own
      layoutInto(full ? undefined : layoutChanges(marks, update.layout, animated.layout));

      // the same three steps the frame already took, in the same order and through the same
      // two functions: hand the marks over, settle the styles, show the animator what moved
      // and present what it answers, then lay out what that reached. What the second settle's
      // `Update` carries that the first's could not is the rows a handler just built, which
      // is the whole of why `animate()` is given it. A function because two things lay out a
      // second time -- the resize handlers and a reveal -- and they must not come to disagree
      // about what that is
      const settleAgain = (): void => {
        const again = drainMarks();
        const settled = settleStyles(root, restyler);
        const second = animate(settled.paint);
        layoutInto(layoutChanges(again, settled.layout, second.layout));
      };

      // what `scrollIntoView()` read off the layout before this one (SIG-1376). A handler
      // that changes the content of a scroll box and moves the focus in one go asked about
      // boxes the change had not yet moved, so the view was left on the row's old
      // position; it is looked at again against the boxes just written, which is the
      // whole of why the request was kept. Before the handlers below because a scroll it
      // makes is one they hear -- a windowed list re-windows for it exactly as it does for
      // a wheel notch -- and laid out again only where it moved something, which is the
      // rare frame, since an element already on screen asks for nothing
      if (reveal && revealAfterLayout(reveal)) {
        settleAgain();
      }

      // and again for anything the layout gave a size it did not know about, where
      // that changed the tree. The offset is not the only input to a windowed list's
      // window -- the viewport's *height* is the other, and nothing knows that
      // until a layout has run -- so a resize, which writes no offset, used to
      // leave a list holding the window it had: ten rows where forty-one were
      // needed, with thirty rows of the viewport blank until the next scroll.
      //
      // The restyle is what makes this the frame's rather than `arrange()`'s: a
      // handler that *builds* elements leaves them with the shared frozen initial
      // style, which carries none of their props -- measured, a slot built there
      // has `height: auto` and `flex-shrink: 1`, which is both halves of what the
      // windowing rests on. And the marks are drained again rather than left for
      // the next frame, because a new window writes the two spacers' heights with
      // `setProp()`: a kept restyler is marks-driven, so without it those two keep
      // the style they already had and the content box's extent describes the
      // window that has gone. Draining is also what forgets the rows the new
      // window displaced in this frame rather than the next
      settleResized(resized, settleAgain);
      shiftedUnderSelection();
    }
    if (needPaint) {
      backend.render((painter, canvas) => {
        paint(root, painter);

        // a component that works out where its window is *at paint* -- a text area whose
        // caret is brought back into view when a sibling grew -- says so from inside it,
        // and the drain at the top of the frame is behind us. Looked at here, before the
        // highlight goes on, so the selection over text that just moved is not painted
        // for one more frame. Only this mark is taken: the rest of what a paint recorded
        // is the next frame's to hear
        lateMoves(tree.marks.scrolled);

        // the selection last, so it is over everything the tree drew -- and
        // recomputed from `selected` every time rather than written into the
        // cells, because a selection is transient state nobody painted and
        // `paint()`'s own `clear()` is what takes the last one off.
        //
        // Nothing at all at colour level 0, which is the rule the prompt caret
        // already follows: the seven attributes go there too, so a reverse-video
        // highlight would be the one sequence `NO_COLOR` could not switch off.
        // The selection still exists and still copies; what is lost is the
        // highlight, on a destination that is a pipe or a user who asked for
        // plain text
        if (selected && cascade.media.colorLevel > 0) {
          paintSelection(painter, selected, {
            height: canvas.height,
            selectable: selectableAt(root, canvas.width, canvas.height),
            width: canvas.width,
          });
        }
      });
    }
    full = false;
    repaint = false;

    // 3. anything waiting to be told it is on screen, now that it has a box
    if (owner) {
      for (const error of drainMounts(owner)) {
        tell(error);
      }
      failTold();
    }

    // 3a. and what the frame did, if anybody asked. Recorded here rather than
    //     handed to the handlers above, because none of these numbers existed
    //     when they ran: a frame reports on itself to the frame after it
    frameStats.record({ at: began, laidOut: needLayout, painted: needPaint, update, worked });

    // 4. and a frame for the animation to carry on in, asked for *here* rather
    //    than by a timer of its own: nothing dirty still means no frame, and an
    //    animation is the one thing that is dirty about the future rather than
    //    about the past. The delay is how long until something would quantize
    //    differently, which is the frame skip spent as a longer sleep rather
    //    than as a wakeup that does nothing
    if (animator.active) {
      requestFrame(animator.nextChange(at, frameMs) ?? 0);
    }
  }

  /**
   * Runs one frame.
   *
   * @param onTimer - Whether the frame's own timer is what called, with nothing on
   *   the stack to catch what `onError` throws. Only `requestFrame()` says so:
   *   `frame()` and the first frame have a caller, and it is raised to them.
   */
  function runFrame(onTimer = false): void {
    if (disposed || failed || settling) {
      // re-entered from inside an effect that called `frame()`. The flush it
      // would run is a no-op while one is already draining, so what the inner
      // frame would actually do is take the outer frame's marks and paint a
      // half-settled graph -- and the outer frame then finds nothing left to
      // draw. The frame already running is the one that finishes this
      return;
    }
    frameTimer.begin();
    settling = true;
    try {
      // untracked, whole: `frame()` is called from wherever the caller is, and
      // a component's `start()` or `text = ...` called from an effect is inside
      // that effect's body. Nothing a frame reads -- a frame handler, the
      // scope's own flush, a measure, an `onMount` callback -- is something the
      // caller asked to depend on, and every one of them would otherwise have
      // left it subscribed (SIG-321)
      untrack(settle);
    } catch (error) {
      // `settle()` ends on the first throw `told` holds, whenever it holds one
      const fromTold = reporter.heard();
      if (failed) {
        // what `onError` threw while `fail()` reported, on its way out of the
        // frame: the renderer has already failed, and handing this to `fail()`
        // again would return early and drop it in silence. Raised from the frame
        // instead, over a screen that is already back. An effect's flush is not
        // a way here since SIG-660: the scope reports what its handler threw. A
        // frame handler or an `onMount` callback that calls `flush()` is: an effect
        // fails and `fail()` gives the screen back, and then the callback's own
        // throw, or the next one's, goes to an `onError` that throws
        if (!onTimer) {
          raiseThrown(thrownBy(error, fromTold));
          return;
        }
        reportOnTimer(error, fromTold);
        return;
      }
      fail(error, onTimer, fromTold);
    } finally {
      settling = false;
      reporter.clear();
    }
  }

  // installed before the component runs, so that an effect its body creates and
  // then dirties is a frame this renderer hears about
  const previousScheduler = scope.setScheduler(() => requestFrame());
  const previousHandler = scope.setErrorHandler((error) => fail(error));

  let root: Element;
  let tree: Tree;
  try {
    root = createHeldRoot(
      () => {
        // the owner rather than the disposer `createHeldRoot()` hands over:
        // `teardown()` disposes it directly, and reporting what the cleanups
        // threw is the renderer's rather than the caller's
        owner = getOwner();
        // the root owner is the component's own, so it takes the name rather
        // than being given a child for it (SIG-902). An unnamed function is not
        // recorded: `render(() => App())` is the usual spelling, and every path
        // would start at `<anonymous>`, which says nothing
        if (component.name) {
          nameOwner(owner, component);
        }
        // so a timer armed under this renderer finds the terminal's hook without
        // being handed the terminal (SIG-653)
        hearTimersOn(owner, terminal.stdin);
        return runAsComponentBody(component);
      },
      scope.effect,
      onError
    );
    tree = createTree(root, () => requestFrame());
  } catch (error) {
    // the terminal goes back, and the error goes to the caller rather than to
    // `onError`: `render()` is still on the stack, so there is somebody to hand
    // it to, and reporting it as well is the same failure said twice. A throw
    // from an effect during the *first frame* has no such caller and is
    // reported, which is why the two paths differ.
    //
    // An effect the body created that failed on its first run has already been
    // through `fail()`, which gave everything back; what reaches here then is the
    // body's own throw or what `onError` threw in there, and giving the screen
    // back a second time would restore a terminal twice
    if (failed) {
      throw error;
    }
    failed = true;
    // what a cleanup threw is reported once the screen is back, like `fail()`'s.
    // What `onError` throws for one of those travels with the body's error rather
    // than replacing it: the body's is the one the caller is owed
    const raised = report(release());
    if (raised.length > 0) {
      // the body's message is in the aggregate's own, because a writer that
      // renders an error as its message says nothing else about an aggregate
      throw new AggregateError(
        [error, ...raised],
        `${errorMessage(error)} (and onError threw while reporting what the teardown threw)`,
        { cause: error }
      );
    }
    throw error;
  }

  // a change to the cascade restyles on its own: whoever swaps a theme says so to
  // the cascade and never to the restyler, which is the renderer's to keep. A
  // cascade shared by two renderers tells both, and each answers for its own tree.
  // Unsubscribed by `teardown()`, which is also what a cascade that outlives its
  // renderer needs -- a listener nothing will ever call is a reference to a tree
  offCascade = cascade.onChange(() => {
    if (disposed || failed) {
      return;
    }
    restyler.touchSheets();
    sheetsMoved = true;
    requestFrame();
  });

  offResize = terminal.onResize(() => {
    if (disposed || failed) {
      return;
    }
    // the selection goes, because it is two cells of a grid that no longer
    // exists: the canvas discards both buffers on a resize for exactly that
    // reason, and a cell pair kept across one names whatever the re-layout
    // happens to put there. Dropped rather than mapped -- there is nothing to
    // map it through, since the content moved and may have rewrapped
    selected = undefined;

    // everything, media queries included: a rule inside `@media (min-width: 100)`
    // may now apply or may now not, and which elements those are is exactly the
    // question a full re-match answers
    publishMedia();
  });

  const renderer: Renderer = {
    get animating() {
      return animator.active;
    },
    backend,
    detect: media.detect,
    // what the teardown threw is reported after `backend.done()` has given the
    // region back, and what `onError` throws for it is raised from here
    dispose: () => raiseThrown(report(teardown(true))),

    excludeFromStats(element: Element): () => void {
      return frameStats.exclude(element);
    },

    get failed() {
      return failed;
    },

    frame: () => runFrame(),
    invalidate: requestFrame,
    get mounted() {
      return !disposed && !failed;
    },

    // set by the time `render()` hands anything back: `createHeldRoot()` runs the
    // component, and so the assignment, synchronously
    get owner() {
      return owner as Owner;
    },

    onDispose(handler: () => void): () => void {
      if (disposed) {
        callDisposeHandler(handler);
        return () => {};
      }
      disposeHandlers.add(handler);
      return () => {
        disposeHandlers.delete(handler);
      };
    },

    setColorScheme: media.setColorScheme,

    onFrame(handler: FrameHandler): () => void {
      frameHandlers.add(handler);
      return () => {
        frameHandlers.delete(handler);
      };
    },

    restyler,
    root,

    get selection() {
      return selected;
    },

    selectionText(): string {
      if (!selected) {
        return '';
      }
      const cells = backend.canvas.cells;
      return selectionText(cells, selected, {
        selectable: selectableAt(root, cells.width, cells.height),
      });
    },

    get stats() {
      return frameStats.current;
    },

    setSelection(next: Selection | undefined): void {
      if (next === selected) {
        return;
      }
      selected = next;
      repaint = true;
      requestFrame();
    },

    tree,
  };

  // handed over before the first frame rather than after it, because that frame
  // drains the `onMount()` callbacks and one of them may be reading `App.view`:
  // the return value is not anybody's yet at that point
  opts.onReady?.(renderer);

  // the first frame is synchronous, so `render()` returns with something on
  // screen rather than with a timer pending
  runFrame();

  return renderer;
}
