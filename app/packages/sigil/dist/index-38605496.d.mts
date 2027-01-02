import { t as ColorLevel } from "./color-support-fec34f01.mjs";
import { d as Selection, f as SelectionMode, h as CanvasBackend } from "./index-138a8d9e.mjs";
import { Pt as Capabilities, Z as InputRouter, n as ElementProps, p as RawOptions, t as Element, y as Tree, zt as DetectOptions } from "./index-3696d4eb.mjs";
import { a as Resource, o as ResourceOptions, u as Effects, x as Computed } from "./index-309d18b2.mjs";
import { K as ColorScheme, T as Cascade, X as ReducedMotion, c as Restyler } from "./index-bff6fc29.mjs";
import { G as ClipboardOptions, W as ClipboardCopy, s as Terminal } from "./index-007cbb8c.mjs";
import { i as Owner } from "./owner-f8a0d44c.mjs";
import { a as FeatureName } from "./types-21cb3bdd.mjs";
/** Whatever `when` produced, where it counts as present. */
type Truthy<T> = Exclude<T, false | null | undefined>;
/**
 * What `Show` takes: the value that decides, how to build the branch, and what to show in its
 * absence.
 */
interface ShowProps<T> {
  /** Built when `when` is absent. */
  fallback?: () => Element;
  /** The wrapper's own props. */
  props?: ElementProps;
  /**
   * Builds the branch.
   *
   * Handed an accessor onto what `when` produced rather than the value itself,
   * for the reason `For`'s index is one: the branch is kept while presence
   * holds, so a value passed at build time is frozen the moment the branch was
   * built. Reading the accessor inside an effect is how a branch follows a
   * value that changed without presence changing with it.
   */
  children: (value: () => Truthy<T>) => Element;
  /** Read reactively; `false`, `null` and `undefined` are absent. */
  when: () => T;
}
/**
 * Mounts a branch while `when` is present, and disposes it when it is not.
 *
 * Disposes rather than hides: a hidden branch is still a branch, its effects
 * still run, and a list of a thousand rows behind a closed disclosure still
 * costs a thousand rows of reactivity. Hiding is `visibility` and it is a
 * different question.
 *
 * The branch is rebuilt only when presence *changes*, not on every change to
 * what `when` returned -- a `when` that reads a counter would otherwise tear its
 * branch down and build it again on every tick, losing whatever state the branch
 * held.
 *
 * Which is why `children` is handed an **accessor** rather than the value. The
 * two go together and only one pairing is coherent: a branch kept across a value
 * change has to be able to read the new value, and a branch handed the value
 * itself would have to be rebuilt whenever it moved -- which is the thing the
 * paragraph above refuses. Handing over the value *and* keeping the branch is the
 * one combination that is wrong, and it is what this used to do: a
 * `when: () => user.get()` whose user changed from one object to another left the
 * branch rendering the first one for good, because presence never moved.
 *
 * @param props - The branch, the condition, and the wrapper's props.
 * @returns The wrapper element.
 */
declare function Show<T>(props: ShowProps<T>): Element;
/**
 * What `Loading` takes: the resource, what to draw while it has no answer, and what to draw
 * once it has one.
 */
interface LoadingProps<V> {
  /**
   * Built once the resource has answered, and kept across later loads, so a view with a
   * scroll position or a focused control keeps both while the next answer is on its way.
   *
   * Handed `resource.latest`, the value held, rather than `get()`: it never throws, so a view
   * that wants the old answer beside a failure can have it.
   */
  children: (value: () => V) => Element;
  /**
   * Built while the resource holds an error, in place of `children`. Without it a failed load
   * ends the loading like any other answer and `children` is drawn, to read `error()` itself.
   * The error and the fallback share one more wrapper box than `children` does.
   */
  error?: (error: () => unknown) => Element;
  /** Built until the first load lands. */
  fallback: () => Element;
  /** The wrapper's own props. */
  props?: ElementProps;
  /**
   * Draw `fallback` again, and drop `children`, whenever a later load is in flight. Off by
   * default, because the resource holds its last value across a load and a branch that is
   * torn down and rebuilt for every key a person types loses what it was holding.
   */
  reload?: boolean;
  /** What is loading. Read reactively; `get()` is never called, so an error does not throw. */
  resource: Pick<Resource<V>, "error" | "latest" | "pending">;
}
/**
 * Draws `fallback` until a resource has its first answer, and `children` from then on.
 *
 * It is `Show` over what `pending()` says, with the two decisions a caller would otherwise write
 * differently each time. **The first answer** is the first time the resource is seen idle, and
 * a resource starts its first load when it is made, so that is the first load settling -- a value
 * or an error -- and not `latest() !== undefined`, which a load that answers `undefined` would
 * never satisfy. **Later loads** leave `children` alone unless `reload` is set. A failed load is
 * an answer: with `error` it draws that, and without it `children` are drawn and read
 * `error()` for themselves.
 *
 * @param props - The resource, the branches, and the wrapper's props.
 * @returns The wrapper element.
 */
declare function Loading<V>(props: LoadingProps<V>): Element;
/**
 * What `For` takes: the list to read, how to build a row, and what to show while the list is
 * empty.
 */
interface ForProps<T> {
  /** Read reactively. */
  each: () => readonly T[];
  /** Built while the list is empty. */
  fallback?: () => Element;
  /** The wrapper's own props. */
  props?: ElementProps;
  /**
   * Builds one row.
   *
   * The index is an accessor rather than a number because a row that moved
   * keeps its element: it is the same row, so rebuilding it to tell it where it
   * now sits would throw away the thing keying exists to keep. Reading the
   * accessor in an effect is how a row follows its own position.
   */
  children: (item: T, index: () => number) => Element;
}
/**
 * Mounts one branch per item, keyed by the item itself.
 *
 * Keyed by identity rather than by position, which is what makes a list that
 * reorders keep each row's element -- and with it the row's effects, its focus,
 * and anything else attached to that element. Position keying rebuilds every row
 * after the first change, which for a terminal means the focus ring moves under
 * whoever was typing.
 *
 * Identity means an item that appears twice is two rows, so the bookkeeping is a
 * queue per key rather than one entry: two equal primitives in a list are a list
 * with two entries in it, not a bug to refuse.
 *
 * A reorder moves the fewest rows it can: the kept rows on a longest run that is
 * already in order stay where they are and only the rest are moved, so taking
 * the first row to the end is one move and swapping the two ends is two.
 *
 * @param props - The list, the row builder, and the wrapper's props.
 * @returns The wrapper element.
 */
declare function For<T>(props: ForProps<T>): Element;
/**
 * Wraps a callback a timer will run, so a throw that nothing is awaiting has
 * somewhere to go where the stream has one (SIG-631, SIG-642).
 *
 * Where the stream has no hook the throw goes on as it always did, which is an
 * uncaught exception -- the deliberate answer for an app, and what SIG-524 has
 * `runApp()` end on. The hook is read **where the throw happens**, so a handler a
 * test registered after the timer was armed is the one asked.
 *
 * Shared by the input router and the components whose timers call a function the
 * app supplied, which is what keeps them one mechanism: `createTestTerminal()`
 * puts the hook on the stream its terminal reads, and every one of them finds it
 * there by way of `terminal.stdin`.
 *
 * @param on - The stream the hook would be on, or an owner under a renderer whose
 *   terminal has one (SIG-653). `undefined` where there is none.
 * @param run - What the timer does.
 * @returns The callback to arm.
 */
declare function timed(on: object | undefined, run: () => void): () => void;
/**
 * The longest a timer can be asked to wait, in milliseconds: 2^31 - 1.
 *
 * `setTimeout()` holds its delay in a signed 32-bit integer, and a delay past it
 * is one the platform fires at once rather than late -- so a toast told to stay
 * a month would vanish immediately, and a countdown longer than about 24.8 days
 * has to be waited for in pieces. `showToast()` refuses a timeout past it and a
 * timer waits in pieces no longer than it, which is one fact about the platform
 * that both had written down, as had the input router's sequence timeout, the
 * fake clock in `testing` and the config watcher's debounce (SIG-366). A leaf,
 * so that none of them loads another for it. It is published from
 * `@ttylabs/sigil/renderer`, whose frame loop is the package's own timer and
 * which the clock and the toast both import already -- so an ejected copy of
 * either loads nothing more for it. They import it from the renderer rather
 * than from here, so that a copy has one import of that subpath and not two.
 */
declare const MAX_TIMER_DELAY: number;
/**
 * Whether a timer can be asked to wait this long: a finite number no greater
 * than `MAX_TIMER_DELAY`. `NaN`, `Infinity` and anything past the limit are
 * delays the platform fires at once, so a component given one as an interval
 * reads it as it reads any other bad value (SIG-1480). The lower bound is the
 * caller's, since a spinner needs more than zero and a typewriter takes zero.
 *
 * @param delay - Milliseconds.
 * @returns Whether `setTimeout()` would wait that long.
 */
declare function fitsTimer(delay: number): boolean;
/**
 * The names of the framework's own components, which a minifier must leave be
 * (SIG-902, SIG-940).
 *
 * An owner path in a coded error is `in <App> > <For> > effect`, and the `For` in
 * it is `Function.prototype.name`, which a minifier renames to `B`. `keepNames`
 * is the blunt answer and costs about ten percent on the renderer and template
 * entries, because it names every function in the bundle; what is wanted is the
 * names an app calls as `<Name>`, so a bundler is handed these as
 * `mangle.reserved`: a binding already carrying a reserved name keeps it, and a
 * declaration kept is a declaration whose `.name` is what the source says.
 *
 * It is one definition for two bundlers. `tsdown.config.ts` reads it for the
 * package as it ships, and `sigil build` reads it through
 * `@ttylabs/sigil/renderer` for the app it bundles `@ttylabs/sigil` into -- a
 * second list worked out in `@ttylabs/cli` would be a second decision about what
 * a component is.
 *
 * It is a list and not a scan of `src/` because a published package has no
 * `src/`. `test/component-names.test.ts` holds it to the source: a component is
 * an exported function whose name is capitalized, which is the convention
 * `<Name>` already relies on, and a component added without joining this list
 * fails there and says which. `Fragment` is in it though nothing calls it.
 *
 * It is not `Object.freeze()`d, because a call is a statement a bundler keeps: the
 * frozen form shipped as an expression of its own in every built app, `hello`
 * included, where an array literal nothing reads is dropped. `readonly` is the
 * type's word for it, and a consumer copies it (`[...COMPONENT_NAMES]`) to hand
 * it on.
 */
declare const COMPONENT_NAMES: readonly string[];
/**
 * Loads a value from a key, for as long as the component that called it lives.
 *
 * `resource()` with the effect made by `createEffect()`: the load starts in the
 * owner's scope, so the app's scheduler and error handler apply, and the owner's
 * disposal disposes it, which aborts the `AbortSignal` the load in flight was
 * given. Nothing needs an `onCleanup()` or a check that the component is still
 * there after an `await`.
 *
 * @param key - What to load; the signals it reads are the dependencies.
 * @param load - Loads from the key, and should stop when the signal fires.
 * @param options - `initial`, and `equals` for the key.
 * @returns The resource.
 */
declare function createResource<K, V>(key: () => K, load: (key: K, signal: AbortSignal) => V | PromiseLike<V>, options: Omit<ResourceOptions<K, V>, "effect"> & {
  initial: V;
}): Resource<V>;
declare function createResource<K, V>(key: () => K, load: (key: K, signal: AbortSignal) => V | PromiseLike<V>, options?: Omit<ResourceOptions<K, V>, "effect">): Resource<V | undefined>;
/**
 * Builds a `raw` element that repaints whenever a signal its paint read changes,
 * and is measured again whenever a signal its measure read changes.
 *
 * Takes what `raw()` takes and returns what it returns. The difference is that
 * the paint and the measure are tracked: whatever they read through `get()` -- a
 * `State`, a `Computed`, a function that reads either -- is what the element is
 * repainted or relaid out for. What the **last** paint read is the whole list for
 * paint, so a branch that stops reading something stops being repainted for it.
 * A measure is asked at more than one width in a layout, so what the last measure
 * at **each width** read is the list for layout, until any of it moves; the
 * measures after that start the list again. Nothing has to be named twice, and no
 * effect is needed beside it. A read wrapped in `untrack()` is not followed,
 * which is the way to say a paint or a measure does not care.
 *
 * The listening is released with the owner the element was built under, which is
 * what a `Show` closing or a `For` row leaving already disposes. Built under no
 * owner it is never released, the rule `createEffect()` follows; built under an
 * owner that is already gone it paints and measures untracked from the start. An
 * element taken out of the tree by hand while its owner lives is told once more,
 * as a mark that lands on an element no tree records, and then not again until
 * something paints or measures it -- but what it last read keeps it as a sink
 * until the owner goes, which is what an effect beside a plain `raw` did too.
 *
 * Whatever calls the paint or the measure is not made to depend on the computed
 * it ran in. A caller tracking its own reads -- `renderToString()` inside an
 * effect or a `Computed` -- is handed the reads instead, the signals a plain
 * `raw` would have left it reading, so it runs again when they move and the
 * element's own listening is not spent on the caller's behalf.
 *
 * A tracked paint or measure is a derivation of what it reads, so it may not
 * write a signal: one that does throws `A Computed may not write to a signal`,
 * which is what it is. A paint that wrote what it read would repaint itself on
 * every frame for as long as the app ran, and a measure would relay out.
 *
 * @param options - How it measures and how it paints, as `raw()` takes them.
 * @param props - Style props, plus `class`, `id` and `key`.
 * @returns The element.
 */
declare function trackedRaw(options: RawOptions, props?: ElementProps): Element;
/**
 * A feature as a signal, for a full-screen app: what `getFeature()` answers, as a cell that
 * follows it.
 *
 * Read-only, and a `Computed` rather than a bare boolean or a `State`: a boolean would be a
 * value that goes stale, and a writable cell would be a second way to set a feature that
 * skips `setFeature()`'s rules. Call sites `.get()` it, hand it to control flow or close over
 * it, and a build that settles the feature can swap the call for a constant cell without
 * touching one of them.
 *
 * It follows `setFeature()` and a config that can `watch()` -- the one handed to `main()` --
 * and stops following when the component that called it is unmounted. A name nothing declares
 * reads `false` and never changes.
 *
 * @param name - The feature.
 * @returns A read-only cell of whether it is on.
 */
declare function useFeature(name: FeatureName): Computed<boolean>;
/** Which modifier makes a drag rectangular. */
type BlockModifier = "alt" | "ctrl" | "none";
/**
 * What `enableSelection()` takes: which modifier makes a drag rectangular, whether to bind keys,
 * the clipboard options, and whether letting go of a drag copies it.
 */
interface SelectionOptions {
  /**
   * What makes a drag rectangular rather than linear. Alt by default.
   *
   * Alt is what Windows Terminal and iTerm2 use for a block selection, so it is
   * the one people already know -- and it carries a caveat worth knowing before
   * it reads as a bug: **in iTerm2 alt is also what overrides mouse reporting**,
   * so an alt-drag there never reaches the app at all. That is not a failure of
   * this option. What the user gets instead is the terminal's own selection,
   * which is the thing they were reaching for; and `'ctrl'`, which is xterm's
   * spelling, is here for an app that wants the block mode reachable everywhere.
   * `'none'` turns the gesture off and leaves the mode to `begin()`.
   */
  block?: BlockModifier;
  /** What `copy()` passes through to the clipboard. */
  clipboard?: ClipboardOptions;
  /**
   * Whether letting go of a drag copies what it selected, over OSC 52. Off by default.
   *
   * Only the release that ends a drag **this driver began** copies: an unshifted left press,
   * then the left release, with something selected. A click selects nothing and so copies
   * nothing, and a release with no such press behind it -- shift let go mid-click, a press
   * the terminal kept or that landed outside the window -- copies nothing either, because
   * the selection it would read is one an earlier gesture left and not one this one made. It
   * goes through `copy()`, so `clipboard` applies and so does every caveat there:
   * there is no reply to an OSC 52.
   *
   * Release is the one trigger an app can claim without taking a key. Ctrl-C is the abort,
   * Ctrl-Shift-C reaches the app as the same byte without the Kitty protocol, and a chord an
   * app picks is one its own editor may already read; a terminal's own "copy on select" is
   * also release, so there is nothing to learn. An app that wants a key leaves this off and
   * calls `copy()` from a binding.
   *
   * A drag that a scroll cut short -- a log that follows its tail appending under it -- still
   * copies the text that was highlighted when the scroll cleared it, since that is what the
   * person saw selected. Further motion of such a drag selects nothing.
   */
  copyOnRelease?: boolean;
  /**
   * Whether shift and an arrow key extend the selection. On by default.
   *
   * Only while **nothing is focused**, which is the rule `03-focus.js` already
   * follows for its own `q`: a focused text input owns shift-arrow for its own
   * selection, and a binding sees every key before anything focused does, so
   * taking it unconditionally would steal it. With nothing focused there is
   * nothing it could belong to.
   *
   * With no selection, shift-arrow starts one at the canvas's own origin, which
   * is the only cell this layer can name -- an app that wants somewhere else
   * calls `begin()` first.
   */
  keys?: boolean;
}
/**
 * What `enableSelection()` hands back: the selection as it stands, ways to begin, extend and clear
 * it, and its text.
 */
interface SelectionHandle {
  /** Clears the selection. */
  clear(): void;
  /**
   * Writes the selected text to the clipboard with OSC 52.
   *
   * **There is no default binding for this**, which is settled rather than
   * missing: Ctrl-C is the abort and the binding order exists so that an app
   * cannot become unquittable, and Ctrl-Shift-C reaches a terminal as the same
   * `0x03` Ctrl-C does without the Kitty keyboard protocol. A framework claiming
   * either would be claiming a key it cannot hear or one it must not take, so an
   * app binds whatever it likes and calls this.
   *
   * @param opts - Overrides whatever `enableSelection()` was given.
   * @returns What was sent. **Never a claim that the clipboard changed** -- there
   *   is no reply to an OSC 52, several terminals refuse it, and tmux needs
   *   `set -g set-clipboard on`.
   */
  copy(opts?: ClipboardOptions): ClipboardCopy;
  /** What is selected, if anything. */
  readonly current: Selection | undefined;
  /**
   * Selects from one cell, which is what a drag or a keyboard extension grows.
   *
   * @param x - The column, in the canvas's own cells.
   * @param y - The row.
   * @param mode - Linear by default.
   */
  begin(x: number, y: number, mode?: SelectionMode): void;
  /**
   * Moves the focus end to a cell, keeping the anchor where it was.
   *
   * With no anchor to keep -- nothing selected, or the renderer dropped the selection since,
   * as a scroll under it does -- this begins a selection at the cell instead.
   *
   * @param x - The column.
   * @param y - The row.
   */
  extend(x: number, y: number): void;
  /**
   * Takes the handlers off. The selection itself is left where it was.
   *
   * Called for you when the renderer is disposed: the router is the app's and
   * outlives it, and shift-arrow bindings left on it would go on stopping keys
   * for a selection nothing will paint.
   */
  stop(): void;
  /** The selected text, read off the frame last painted. */
  text(): string;
}
/**
 * Wires a selection up to a router.
 *
 * @param view - The renderer, which holds the selection and paints it.
 * @param input - The router. Mouse tracking has to be on for a drag to arrive.
 * @param opts - The block modifier, the keyboard, the clipboard options, and `copyOnRelease`.
 * @returns The handle.
 */
declare function enableSelection(view: Renderer, input: InputRouter, opts?: SelectionOptions): SelectionHandle;
/** A component: a function of props that builds one element. */
type Component<P = Record<string, never>> = (props: P) => Element;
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
interface FrameStats {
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
type FrameHandler = (stats: FrameStats | undefined) => void;
/**
 * What `render()` takes: the backend frames go to, the stylesheets, the colour level and scheme,
 * and the frame rate.
 */
interface RenderOptions {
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
  width?: number | "auto";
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
interface Renderer {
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
declare function render(component: () => Element, opts?: RenderOptions): Renderer;
export { ShowProps as C, Show as S, timed as _, Renderer as a, Loading as b, SelectionHandle as c, useFeature as d, trackedRaw as f, fitsTimer as g, MAX_TIMER_DELAY as h, RenderOptions as i, SelectionOptions as l, COMPONENT_NAMES as m, FrameHandler as n, render as o, createResource as p, FrameStats as r, BlockModifier as s, Component as t, enableSelection as u, For as v, LoadingProps as x, ForProps as y };