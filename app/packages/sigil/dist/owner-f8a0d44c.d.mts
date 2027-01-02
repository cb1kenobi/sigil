import { l as EffectOptions } from "./index-309d18b2.mjs";
/** What an owner runs when it is disposed: a function that undoes something a component set up. */
type Cleanup = () => void;
/**
 * An owner: the scope a component's body ran in.
 *
 * Opaque on purpose. Everything worth doing with one is a function below, and a
 * caller that reaches into the fields is a caller the lifecycle can no longer
 * account for.
 */
interface Owner {
  readonly parent: Owner | undefined;
}
/** The effect factory an owner tree runs its effects through. */
type EffectFactory = (fn: () => void | Cleanup, options?: EffectOptions) => Cleanup;
/**
 * The owner whose body is running, if any.
 *
 * @returns The owner, or `undefined` outside a component.
 */
declare function getOwner(): Owner | undefined;
/**
 * Runs `fn` with `owner` current.
 *
 * What an escape hatch looks like: a callback that has to create effects or read
 * context after the body that registered it has returned -- a promise settling,
 * a key handler -- has no owner of its own, and this is how it borrows one.
 *
 * @param owner - The owner to run under.
 * @param fn - What to run.
 * @returns Whatever `fn` returned.
 */
declare function runWithOwner<T>(owner: Owner | undefined, fn: () => T): T;
/**
 * Builds a detached owner and runs `fn` under it.
 *
 * The root of a tree of owners, which is what a renderer mounts into and what a
 * test uses to own a handful of effects without one.
 *
 * **Detached from tracking as well as from ownership.** `runWithOwner()` already
 * puts the signals layer's parentage aside, so nothing built here dies with the
 * effect that happened to be running; what it did not put aside is the
 * *consumer*, so a body that read a signal directly -- `spinnerView()` reads its
 * label to build the text node -- made the caller's effect a sink of it. A
 * spinner started from an effect then re-ran that effect on every later
 * `s.text = ...` (SIG-321). A root has nothing above it, at either level.
 *
 * **A body that throws disposes the owner first** (SIG-630): the caller is never
 * handed the disposer, so nothing else would. The throw still reaches the caller
 * as it was, unless a cleanup threw as well, when it is an `AggregateError` of
 * both. A body that returns a rejected promise has not thrown, so an `async` body
 * is not covered.
 *
 * @param fn - Handed the disposer for the owner it is running under.
 * @param effects - The effect factory this tree runs through. Defaults to the
 *   module's `effect()`.
 * @returns Whatever `fn` returned.
 */
declare function createRoot<T>(fn: (dispose: Cleanup) => T, effects?: EffectFactory, report?: (error: unknown) => void): T;
/**
 * Creates a child owner under the current one.
 *
 * What `Show` and `For` mount a branch into: the branch's effects and cleanups
 * belong to it, so swapping the branch away disposes exactly what that branch
 * built and nothing else.
 *
 * @returns The owner and its disposer.
 */
declare function createBranch(): {
  dispose: Cleanup;
  owner: Owner;
};
/**
 * Registers a cleanup with the current scope.
 *
 * Inside an effect body that is the run, and the callback fires before the body
 * runs again. Anywhere else it is the component, and the callback fires when the
 * component is unmounted.
 *
 * @param fn - What to run.
 */
declare function onCleanup(fn: Cleanup): void;
/**
 * Registers a callback to run once the tree has been through a frame.
 *
 * After a frame rather than at the end of the body, because the useful thing to
 * do here is read what the component came out as -- `element.box` is where it
 * landed and how big it is, and during the body there is no answer to either.
 * That makes `onMount` the same promise for a component mounted by the first
 * frame and for one a `Show` revealed forty frames later.
 *
 * Outside a renderer nothing drains the queue, so a callback registered under a
 * bare `createRoot()` never fires -- that is the honest answer rather than
 * running it early against a tree that has no boxes.
 *
 * The callback runs under the owner of the component that registered it, so an
 * effect it creates, an `onCleanup()` it registers and a `useContext()` it reads
 * mean what they would have meant in the body. Queued bare, it ran with no owner
 * at all: its effects outlived the unmount and the renderer's `dispose()`, its
 * cleanups were dropped, and every context read its default. A component that is
 * already gone by the time the frame lands -- a `Show` that closed again before
 * anything was drawn -- was never on screen, so its callback is skipped rather
 * than run against an owner that would refuse everything it tried.
 *
 * @param fn - What to run.
 */
declare function onMount(fn: Cleanup): void;
/**
 * Runs `fn` now, and again whenever a signal it read has changed, for as long as
 * the owner lives.
 *
 * This rather than the bare `effect()` from `signals`, because an effect is the
 * one thing a component creates that outlives its body: unmounting has to take
 * it away, and the signals layer has no idea what a component is. The body runs
 * with the creating owner current, so `useContext()` and `onCleanup()` mean
 * inside it what they meant outside.
 *
 * An effect created *inside* a body is not registered against the owner, and is
 * not leaked either: the signals layer already disposes an effect created inside
 * another effect's body along with it. Registering it here as well would grow
 * the owner's cleanup list by one entry per re-run, which is the leak this
 * function exists to prevent, arrived at from the other side.
 *
 * @param fn - What to run. May return a cleanup.
 * @returns Disposes the effect.
 */
declare function createEffect(fn: () => void | Cleanup): Cleanup;
/**
 * A value looked up along the owner chain rather than passed down by hand.
 *
 * Solid's shape, and it is what a theme, a terminal that is not the process's,
 * or a router needs: something every component below a point can read without
 * every component in between having to carry it.
 */
interface Context<T> {
  readonly defaultValue: T;
  /**
   * What makes this a context and not any object with a `defaultValue`.
   * `createContext()` is the only thing that returns one, and it is a
   * type-level brand: nothing is stored under it at run time.
   */
  readonly [contextBrand]: true;
}
/**
 * The key of `Context`'s brand. Declared and never defined: a `unique symbol`
 * is a type, so it needs no value, and it is written out in the published
 * declarations, which `id` is not.
 */
declare const contextBrand: unique symbol;
/**
 * Builds a context.
 *
 * @param defaultValue - What `useContext()` answers where nothing provided one.
 * @param name - A name, for debugging.
 * @returns The context.
 */
declare function createContext<T>(defaultValue: T, name?: string): Context<T>;
/**
 * Provides a value for `context` to everything `fn` builds.
 *
 * Inside an effect body the scope it opens belongs to *that run*, the way an
 * `onCleanup()` there does: the body is about to run again and build the scope
 * again, so the one it built last time is disposed when it does, effects and
 * cleanups with it -- and that holds for a bare `effect()` from the signals
 * layer too, which has no list of cleanups but does dispose what it adopts.
 * Anywhere else it belongs to the component. Under an owner that is already
 * disposed it is born disposed: `fn` runs, and starts nothing.
 *
 * @param context - The context.
 * @param value - The value.
 * @param fn - What to build under it.
 * @returns Whatever `fn` returned.
 */
declare function provideContext<T, R>(context: Context<T>, value: T, fn: () => R): R;
/**
 * Calls a component under an owner of its own, which records its name (SIG-902).
 *
 * What the owner path in a coded error is made of: `in <App> > <Item> > effect`
 * is the chain of these, and an effect or a body that fails under one says which
 * component it was. Both template syntaxes reach a component through here --
 * `emitComponent()` is the one place the JSX runtime and the `ui` tag call one.
 *
 * The scope is a child of the current owner and ends with it, which is the
 * contract `provideContext()` already has and is the same code (`scoped()`):
 * inside an effect body it belongs to *that run* and is disposed when the body
 * runs again, so a component built by an effect is not left behind by every
 * re-run. Called with no owner there is no tree to put it in and nothing that
 * would ever dispose a scope, so the component is simply called, as it was.
 *
 * The cost is the node, and the name is not paid for: the function is stored and
 * `.name` is read only when an error asks.
 *
 * @param component - The component, called with `props`.
 * @param props - What it is handed.
 * @returns Whatever the component built.
 */
declare function runComponent<P, R>(component: (props: P) => R, props: P): R;
/**
 * Reads the nearest provided value for `context`.
 *
 * @param context - The context.
 * @returns The value, or the context's default where nothing provided one.
 */
declare function useContext<T>(context: Context<T>): T;
export { createBranch as a, createRoot as c, onMount as d, provideContext as f, useContext as h, Owner as i, getOwner as l, runWithOwner as m, Context as n, createContext as o, runComponent as p, EffectFactory as r, createEffect as s, Cleanup as t, onCleanup as u };