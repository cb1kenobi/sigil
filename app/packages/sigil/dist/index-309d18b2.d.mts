/** Option key for the callback fired when a signal gains its first watcher. */
declare const watched: unique symbol;
/** Option key for the callback fired when a signal loses its last watcher. */
declare const unwatched: unique symbol;
/**
 * What a signal is made with: how two values compare, and what to run when it gains its first
 * watcher or loses its last.
 */
interface SignalOptions<T> {
  /**
   * Whether two values count as the same, and so whether dependents re-run.
   * Defaults to `Object.is`, matching the proposal.
   */
  equals?: (a: T, b: T) => boolean;
  /**
   * Called when this signal becomes live -- reachable from a watcher -- which
   * is when a signal backed by something external should subscribe to it.
   */
  [watched]?: () => void;
  /** Called when this signal stops being reachable from any watcher. */
  [unwatched]?: () => void;
}
/** A writable cell. */
declare class State<T> {
  #private;
  constructor(initial: T, options?: SignalOptions<T>);
  /**
   * Reads the value, recording the read against whatever is evaluating.
   *
   * @returns The current value.
   */
  get(): T;
  /**
   * Writes the value. A write that `equals` calls the same is not a write.
   *
   * @param next - The value to store.
   */
  set(next: T): void;
}
/** A lazy, cached, automatically tracked derivation. */
declare class Computed<T> {
  #private;
  constructor(fn: () => T, options?: SignalOptions<T>);
  /**
   * Drops every dependency, so that nothing upstream keeps this alive.
   *
   * Not part of the proposal, which leaves this to garbage collection -- and
   * would be right to, if the edges pointed the other way. They do not: a
   * source holds its sinks in a `Set`, so a long-lived signal keeps every
   * computed that ever read it reachable forever. An effect that is disposed,
   * or one whose first run threw before a disposer could be handed back, has to
   * say so or it is never collected.
   *
   * Reading it again recomputes from scratch, so this is a release rather than
   * a destruction.
   */
  dispose(): void;
  /**
   * Reads the value, computing it if it is stale and recording the read against
   * whatever is evaluating.
   *
   * @returns The current value.
   */
  get(): T;
}
/**
 * Watches signals and says when one of them may have changed.
 *
 * The callback is told *that* something happened and nothing else: it may not
 * read or write signals, and it is not where work belongs. It fires at most
 * once until `watch()` is called again, which is what keeps a burst of writes
 * from becoming a burst of notifications -- the holder schedules, drains with
 * `getPending()`, and re-arms.
 */
declare class Watcher {
  #private;
  constructor(notify: () => void);
  /**
   * Starts watching signals, and re-arms the notification either way.
   *
   * Called with no arguments it is the re-arm on its own, which is what a
   * scheduler does once it has drained `getPending()`.
   *
   * @param signals - Signals to watch.
   */
  watch(...signals: (State<any> | Computed<any>)[]): void;
  /**
   * Re-arms the notification and does not look for what went stale.
   *
   * The opposite of a bare `watch()`, and it exists for the holder that has
   * given up. What is dirty then is exactly what it just failed to settle, so
   * announcing it asks for the work that failed all over again -- and the
   * announcement is what schedules that work, which is a loop with nothing to
   * end it. Armed either way, so a later clean-to-dirty transition is still
   * heard.
   *
   * Not part of the proposal, for the same kind of reason `Computed.dispose()`
   * is not: the proposal has no scheduler of its own to livelock.
   */
  rearm(): void;
  /**
   * Stops watching signals. Does not re-arm: something no longer watched is not
   * a reason to hear about the ones that still are.
   *
   * @param signals - Signals to stop watching.
   */
  unwatch(...signals: (State<any> | Computed<any>)[]): void;
  /**
   * The watched computeds that are out of date, for a scheduler to drain by
   * reading each one.
   *
   * A state is never pending: it has no computation to be behind on.
   *
   * @returns The stale computeds, in the order they were watched.
   */
  getPending(): Computed<any>[];
}
/**
 * Runs a function without recording anything it reads.
 *
 * @param fn - What to run.
 * @returns Whatever it returned.
 */
declare function untrack<T>(fn: () => T): T;
/**
 * The `Computed` currently evaluating, if any. A `Watcher` is not one.
 *
 * @returns The computed being evaluated.
 */
declare function currentComputed(): Computed<any> | undefined;
/**
 * What currently reads a signal.
 *
 * @param signal - The signal to inspect.
 * @returns Its dependents.
 */
declare function introspectSinks(signal: State<any> | Computed<any>): (Computed<any> | Watcher)[];
/**
 * How many edges point at this signal, live or not.
 *
 * Not part of the proposal and not in `Signal.subtle`: `hasSinks()` answers the
 * proposal's question, which is about liveness, and this answers the one a leak
 * test needs -- whether anything still holds a reference at all. A source holds
 * its sinks strongly, so an edge that outlives its owner is a leak even when
 * nothing is listening through it.
 *
 * @param signal - The signal to inspect.
 * @returns The number of edges.
 */
declare function sinkCount(signal: State<any> | Computed<any>): number;
/**
 * What a computed or watcher currently reads. A `State` reads nothing.
 *
 * @param signal - The signal to inspect.
 * @returns Its dependencies.
 */
declare function introspectSources(signal: Computed<any> | Watcher): (State<any> | Computed<any>)[];
/**
 * Whether anything is listening to this signal.
 *
 * @param signal - The signal to inspect.
 * @returns Whether it is live.
 */
declare function hasSinks(signal: State<any> | Computed<any>): boolean;
/**
 * Whether this computed or watcher currently reads anything.
 *
 * @param signal - The signal to inspect.
 * @returns Whether it has dependencies.
 */
declare function hasSources(signal: Computed<any> | Watcher): boolean;
/**
 * The running `main()` call's slot, as `run-output.ts` publishes it.
 *
 * `run-output.ts` holds an `AsyncLocalStorage`, which is `node:async_hooks`, and
 * publishes a reader of it on `globalThis` under a `Symbol.for()` key, so that the
 * modules that must stay small can ask it without importing it. This is the one
 * place the key is written and the one reader of it: `output.ts` asks it for the
 * sinks, the exit report and `crashes`, and the default effect error handler in
 * `@ttylabs/sigil/signals` asks it for a crash's line (SIG-905) -- from here rather
 * than from `output.ts`, which would have put `node:fs` in the signals entry.
 *
 * It is also where `runStream()`, `runCrashes()` and `setRunExitCode()` live: they are
 * what `main()` and the files under it call to write where a call said, and no
 * app, component or toolchain module does, so they are in no public entry --
 * `output.ts` is the entry, and it imports `runStream()` for `writeOut()` and names
 * nothing else from here (SIG-1221).
 *
 * @module
 */
/** What the slot may hold, each field as `run-output.ts` declares it. */
interface RunSlot {
  crashes?: "message" | "stack";
  crashLine?: (error: unknown, crashes: "message" | "stack" | undefined) => string | undefined;
  exit?: (code: number) => void;
  stderr?: {
    write(text: string): unknown;
  };
  stdout?: {
    write(text: string): unknown;
  };
}
/**
 * Runs the queued work. A scheduler decides *when* to call this.
 */
type Flush = () => void;
/**
 * Asks for `flush` to be called later. Called only on the transition from
 * nothing-queued to something-queued, so a burst of writes asks once.
 *
 * A scheduler may run `flush` synchronously. That is what a frame loop driving
 * its own timing does, and what a test does to assert on exact ordering.
 */
type Scheduler = (flush: Flush) => void;
/**
 * What a caller may say about an effect it is creating.
 */
interface EffectOptions {
  /**
   * Hands the disposer to the caller *before* the first run, so that a first run
   * that throws can leave the effect live.
   *
   * An effect whose first run throws has no disposer to give back -- the throw
   * is what `effect()` returns -- and one nothing can dispose must not stay
   * watched, so it is torn down. A caller that has somewhere that will dispose
   * it, and says so by taking the disposer here, is the one case where that is
   * not needed: the effect stays, and runs again when a signal it read before
   * the throw changes, the same as one whose later run throws.
   */
  adopt?: (dispose: () => void) => void;
}
/**
 * Reports an error an effect threw. See `setErrorHandler()`.
 *
 * A handler that throws is skipped rather than raised: the default report writes
 * the effect's error and then the handler's.
 */
type EffectErrorHandler = (error: unknown) => void;
/**
 * An independent set of effects: its own watcher, its own scheduler, its own
 * queue.
 *
 * Independent because the alternative is one global, and a global scheduler is
 * a trap the moment there is more than one thing driving frames -- two canvases
 * with different loops, a library using sigil inside a host that also does, or
 * simply two tests in one file where the first leaves a scheduler that never
 * ran and the second is dead before it starts.
 */
interface Effects {
  /**
   * Runs `fn` now, and again whenever a signal it read has changed.
   *
   * @param fn - What to run. May return a cleanup.
   * @param options - What the caller says about the effect.
   * @returns Disposes the effect, running any pending cleanup.
   */
  effect(fn: () => void | (() => void), options?: EffectOptions): () => void;
  /** Runs every effect that has gone stale, now. */
  flush(): void;
  /**
   * Replaces where an error thrown by an effect goes.
   *
   * A handler that throws is skipped, and the default report writes both its
   * throw and the error it was given.
   *
   * The handler that was in place can be wrapped and called later, from a timer, a
   * promise or a listener, and still prints what the `main()` call the error came from
   * says (SIG-931) -- for an error that is an object, handed on as it was given.
   *
   * @param next - The handler, or `undefined` for the default.
   * @returns The handler that was in place.
   */
  setErrorHandler(next: EffectErrorHandler | undefined): EffectErrorHandler;
  /**
   * Replaces the scheduler that decides when pending effects run.
   *
   * @param next - The scheduler, or `undefined` for the microtask default.
   * @returns The scheduler that was in place.
   */
  setScheduler(next: Scheduler | undefined): Scheduler;
}
/**
 * The slot to hand an error source, taken where the source is made (SIG-918).
 *
 * The running `main()` call's, or failing that the slot of the effect body that is
 * running, which is what an effect made inside another takes when its parent re-ran
 * from a listener (SIG-906). An event listener runs in its emitter's async context
 * and the call is gone from it, so anything that reports from one -- the renderer's
 * frame timer, the input router, a prompt -- has to take the slot when it is made, in
 * the call, and hand it back to `handOver()` and `reportBoth()` when it reports.
 *
 * @returns The slot, or `undefined` outside a `main()` call.
 */
declare function captureSlot(): RunSlot | undefined;
/**
 * Hands an error to a handler, and never lets the handler's own throw out.
 *
 * The one place the rule is written, which `deliver()` asks for an effect's error
 * and the renderer asks for a frame's (SIG-674). A handler that throws is skipped,
 * and the default report says both: what it was given, which it did not take, and
 * what it threw. A handler that rethrows what it was given is one error and says
 * so once. Not exported from the signals entry: it is the renderer's, for a
 * failure that arrives where nothing is on the stack to catch what its `onError`
 * throws, and it leaves by `@ttylabs/sigil/renderer` for a component an app can eject
 * and for an app's own callback with nothing to catch it (SIG-683). The input router,
 * which sits below the renderer, imports it from here (SIG-693).
 *
 * @param handler - Where the error goes.
 * @param error - What there is to report.
 * @param what - What it is an error in, as the lead of each line written.
 * @param slot - The `main()` call's slot the error's source was created in, for the
 * report to ask what a crash prints (SIG-906).
 */
declare function handOver(handler: EffectErrorHandler, error: unknown, what: string, slot?: RunSlot): void;
/**
 * Builds an independent set of effects.
 *
 * @returns The effect scope.
 */
declare function createEffects(): Effects;
/**
 * Runs `fn` now, and again whenever a signal it read has changed.
 *
 * An effect is a `Computed` nobody reads for its value, held live by a
 * `Watcher`. Unlike a derivation it **may write** -- reacting to a change by
 * setting something else is most of what an effect is for -- and a flush keeps
 * draining until nothing is left dirty.
 *
 * `fn` may return a cleanup function, which runs before each re-run and once
 * more when the effect is disposed. An effect created inside another effect's
 * body is disposed with it.
 *
 * @param fn - What to run. May return a cleanup.
 * @returns Disposes the effect, running any pending cleanup.
 */
/**
 * Runs `fn` without whatever it creates belonging to the effect that is running.
 *
 * The ownership twin of `untrack()`: that one stops a read being recorded, this
 * one stops a *creation* being adopted. An effect created while another one's
 * body runs is normally a child of it and dies when that body runs again, which
 * is what stops a component leaking an effect per run -- and it is exactly wrong
 * where something else already owns the lifetime.
 *
 * The renderer's keyed list is that case and is why this exists. `For` re-runs
 * its reconcile whenever the list changes, and a row that merely *moved* keeps
 * its element and everything attached to it; the implicit parentage disposed
 * those rows' effects on every reconcile, so a row that had not gone anywhere
 * went dead -- it kept its text from whenever it was last built and stopped
 * following its own state. Nothing leaks by opting out, because the caller
 * opting out is the one that owns the branch and disposes it.
 *
 * Which is the whole of the contract: **what is created in here is yours to
 * dispose**, and there is nothing left that will do it for you. Inside a
 * component, reach for the renderer's `runWithOwner()` instead -- it does this
 * and hands the result to an owner, so the effect still dies with something. A
 * bare `unowned()` around a `createEffect()` in a component body opts out of
 * both, and the disposer it returns is the only way back.
 *
 * @param fn - What to run.
 * @returns Whatever it returned.
 */
declare function unowned<T>(fn: () => T): T;
/**
 * Runs a function now and again whenever a signal it read changes, and returns a function that
 * stops it.
 */
declare function effect(fn: () => void | (() => void), options?: EffectOptions): () => void;
/** Runs every effect that has gone stale, now. */
declare function flush(): void;
/**
 * Replaces the scheduler that decides when pending effects run.
 *
 * @param next - The scheduler, or `undefined` to restore the microtask one.
 * @returns The scheduler that was in place, so a caller can put it back.
 */
declare function setScheduler(next: Scheduler | undefined): Scheduler;
/**
 * Replaces where an error thrown by an effect goes.
 *
 * A handler that throws is skipped, and the default report writes both its
 * throw and the error it was given.
 *
 * The handler that was in place can be wrapped and called later, from a timer or a
 * promise, and still prints what the `main()` call the error came from says (SIG-931).
 * That holds for an error that is an object, handed on as it was given; a thrown
 * string has nothing to carry the call on, so a later call for one asks whichever call is
 * running.
 *
 * @param next - The handler, or `undefined` to restore the default.
 * @returns The handler that was in place.
 */
declare function setErrorHandler(next: EffectErrorHandler | undefined): EffectErrorHandler;
/** Makes the effect a resource runs its loads from. Both `effect()` and the renderer's `createEffect()` fit. */
type MakeEffect = (fn: () => () => void) => () => void;
/**
 * What `resource()` takes: the effect its loads run from, how two keys compare, and the value to
 * hold before the first load settles.
 */
interface ResourceOptions<K, V> {
  /**
   * Makes the effect the loads run from. Defaults to `effect()` from this module,
   * which is the default scope's. A resource made under a component wants the
   * renderer's `createEffect()` instead, which puts the load in the app's own
   * scope and disposes it with the owner -- and is what `createResource()` is.
   */
  effect?: MakeEffect;
  /** Whether two keys are the same one, and so whether a load starts. Defaults to `Object.is`. */
  equals?: (a: K, b: K) => boolean;
  /** What a read answers before the first load lands. Without one it is `undefined`. */
  initial?: V;
}
/** What a resource answers. Every method is a closure, so `res.get` can be handed on bare. */
interface Resource<V> {
  /** Stops the loads and aborts the one in flight. A disposed resource keeps what it held. */
  dispose(): void;
  /**
   * The error of the last load that settled, or `undefined` when it succeeded or
   * nothing has settled. Read without the rethrow `get()` does.
   */
  error(): unknown;
  /**
   * The last value a load produced, held while the next one runs. Throws what the
   * last settled load threw, like a `Computed`.
   */
  get(): V;
  /**
   * The last value a load produced, read without the rethrow `get()` does, so a
   * view can go on showing it with the error beside it. Tracked like `get()`.
   * Before the first answer it is the initial value.
   */
  latest(): V;
  /** Whether a load is in flight, including the first. */
  pending(): boolean;
}
/**
 * A value loaded from a key, held across loads.
 *
 * When `key()` changes, `load` is called with the new key and an `AbortSignal`
 * that fires when a newer load starts or the resource is disposed. Whatever a
 * superseded load answers is dropped, whether it resolved, rejected or ignored the
 * signal. Reads keep the previous value while the next loads.
 *
 * A key that recomputes to the same value starts nothing, and there is no `refetch()`:
 * to load the same thing again, put a counter in the key and bump it.
 *
 * @param key - What to load; read in a tracked scope, so the signals it reads are the dependencies.
 * @param load - Loads from the key. May be sync, and must not read signals that are meant to start a load: they are untracked.
 * @param options - See {@link ResourceOptions}.
 * @returns The resource.
 */
declare function resource<K, V>(key: () => K, load: (key: K, signal: AbortSignal) => V | PromiseLike<V>, options: ResourceOptions<K, V> & {
  initial: V;
}): Resource<V>;
declare function resource<K, V>(key: () => K, load: (key: K, signal: AbortSignal) => V | PromiseLike<V>, options?: ResourceOptions<K, V>): Resource<V | undefined>;
/**
 * The parts of the API the proposal marks as sharp: introspection, the manual
 * watcher, and the escape hatch out of tracking. Reaching for one is a signal
 * in itself -- ordinary code uses `State`, `Computed`, and `effect()`.
 */
interface SignalSubtle {
  currentComputed: typeof currentComputed;
  hasSinks: typeof hasSinks;
  hasSources: typeof hasSources;
  introspectSinks: typeof introspectSinks;
  introspectSources: typeof introspectSources;
  untrack: typeof untrack;
  unwatched: typeof unwatched;
  Watcher: typeof Watcher;
  watched: typeof watched;
}
/**
 * The shape of the `Signal` namespace, which holds `State`, `Computed` and the `subtle` functions.
 */
interface SignalNamespace {
  Computed: typeof Computed;
  State: typeof State;
  subtle: SignalSubtle;
}
/**
 * The namespace object, so that code reads the way the proposal's examples do
 * and so that switching to the native `Signal` is an import change.
 */
declare const Signal: SignalNamespace;
export { sinkCount as A, State as C, hasSources as D, hasSinks as E, unwatched as M, watched as N, introspectSinks as O, SignalOptions as S, currentComputed as T, handOver as _, Resource as a, unowned as b, EffectErrorHandler as c, Flush as d, Scheduler as f, flush as g, effect as h, MakeEffect as i, untrack as j, introspectSources as k, EffectOptions as l, createEffects as m, SignalNamespace as n, ResourceOptions as o, captureSlot as p, SignalSubtle as r, resource as s, Signal as t, Effects as u, setErrorHandler as v, Watcher as w, Computed as x, setScheduler as y };