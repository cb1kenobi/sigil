/**
 * The owner tree: what a component created, and what disposes it.
 *
 * A component's body runs **once**. There is no re-render, no virtual tree and
 * no diff -- the reactive parts of what it built are effects that update nodes
 * in place, so a signal change runs the one effect that reads it and touches the
 * one node it wrote. That is the whole reason signals came first, and it leaves
 * exactly one problem behind: something has to know what a component made, so
 * that unmounting it can take the effects with it. A long-running CLI that skips
 * that leaks a watcher per mount, and nothing above can see them to clean up.
 *
 * So every component body runs under an owner. Effects created through
 * `createEffect()` register with it, `onCleanup()` adds to it, `onMount()`
 * queues against the root, and context is looked up along it. Disposing an owner
 * disposes its children first and then runs its own cleanups in reverse -- the
 * order things were built in, undone.
 */

import {
  adoptIntoRun,
  currentRun,
  defaultScopeEffect as defaultEffect,
  runAsComponentBody,
} from '../signals/effect.js';
import { type EffectOptions, unowned, untrack } from '../signals/index.js';
import { raise, refuseAsync } from '../signals/raise.js';
import { setOwnerPath } from '../util/diagnostic.js';
import { escapeControls } from '../util/escape-controls.js';

/** What an owner runs when it is disposed: a function that undoes something a component set up. */
export type Cleanup = () => void;

/**
 * An owner: the scope a component's body ran in.
 *
 * Opaque on purpose. Everything worth doing with one is a function below, and a
 * caller that reaches into the fields is a caller the lifecycle can no longer
 * account for.
 */
export interface Owner {
  readonly parent: Owner | undefined;
}

/** The effect factory an owner tree runs its effects through. */
export type EffectFactory = (fn: () => void | Cleanup, options?: EffectOptions) => Cleanup;

/** What a root owner or a context scope holds, which an owner of a component does not. */
interface OwnerData {
  /** Set by `provideContext()`: the one value this scope provides. */
  context?: Map<symbol, unknown>;
  /** Set on a root owner only. */
  effects?: EffectFactory;
  /** Set on a root owner only: callbacks waiting for a frame to have happened. */
  mounts?: Cleanup[];
  /** Set on a root owner only: where an unmount's throws go. */
  report?: (error: unknown) => void;
}

class OwnerNode implements Owner {
  /**
   * The children, as a list threaded through the nodes themselves: the first, the
   * last, and each child's neighbours. A `Set` for every owner that has a child
   * was most of what a component owner cost to mount (SIG-902), and a list is the
   * same operations -- append in order, remove one in constant time, walk in the
   * order they were added -- without an allocation of its own.
   */
  firstChild: OwnerNode | undefined;
  lastChild: OwnerNode | undefined;
  nextSibling: OwnerNode | undefined;
  prevSibling: OwnerNode | undefined;
  /** What runs when this owner is disposed, made on the first cleanup, for the same reason. */
  cleanups: Cleanup[] | undefined;
  /**
   * The component function this owner was made for: set by `runComponent()` and
   * `nameOwner()`, and left `undefined` on a branch, a context scope or a bare
   * root. Kept as the function rather than its name, which is read only when an
   * error asks for the path -- so recording one is a field write.
   */
  component: { readonly name: string } | undefined;
  /**
   * What only a root or a context scope has, in one object a component's owner does
   * not allocate: a node was twelve fields when four of them were nearly always
   * empty, and every owner is held live until its component goes (SIG-902).
   */
  data: OwnerData | undefined;
  disposed = false;
  readonly parent: OwnerNode | undefined;

  constructor(parent: OwnerNode | undefined) {
    this.parent = parent;
    if (parent) {
      this.prevSibling = parent.lastChild;
      if (parent.lastChild) {
        parent.lastChild.nextSibling = this;
      } else {
        parent.firstChild = this;
      }
      parent.lastChild = this;
    }
  }

  /**
   * Takes this node out of its parent's list. Once: it is called where a node is
   * disposed, which happens once. Its own `prevSibling` is left as it was, so a
   * walk that is standing on it can still go on to the sibling before it -- and its
   * `nextSibling` is let go, which nothing reads once it is out: kept, a dead owner
   * somebody still holds (a captured `getOwner()`) would reach every sibling
   * disposed after it, so a list that drops its oldest row as it appends one grew
   * without end.
   */
  detach(): void {
    const parent = this.parent;
    if (!parent) {
      return;
    }
    if (this.prevSibling) {
      this.prevSibling.nextSibling = this.nextSibling;
    } else {
      parent.firstChild = this.nextSibling;
    }
    if (this.nextSibling) {
      this.nextSibling.prevSibling = this.prevSibling;
    } else {
      parent.lastChild = this.prevSibling;
    }
    this.nextSibling = undefined;
  }

  /** Registers a cleanup, in the order it will be undone in reverse. */
  addCleanup(fn: Cleanup): void {
    // a one-element literal on the first, because a push onto an empty array grows its
    // storage to seventeen slots, and an owner with one cleanup is the usual one
    if (this.cleanups) {
      this.cleanups.push(fn);
    } else {
      this.cleanups = [fn];
    }
  }

  root(): OwnerNode {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let at: OwnerNode = this;
    while (at.parent) {
      at = at.parent;
    }
    return at;
  }
}

/** The owner whose body is running. */
let current: OwnerNode | undefined;

/**
 * Cleanups for the effect run in progress, or `undefined` outside one.
 *
 * `onCleanup()` inside an effect body belongs to *that run* rather than to the
 * component, because the body is about to run again and whatever it set up is
 * about to be set up again. Anywhere else it belongs to the component.
 */
let runCleanups: Cleanup[] | undefined;

/**
 * Which signals-level run `runCleanups` belongs to, as `currentRun()` names it.
 *
 * A bare `effect()` created inside one of this file's effect bodies never clears
 * `runCleanups`, so reading the list alone cannot say whether the run that is
 * innermost is the one that list is for. This can: where it no longer matches
 * `currentRun()`, a bare effect is the innermost run and the list is a stale
 * outer one.
 */
let runOf: unknown;

/** Whether an effect body is running, which is what makes ownership implicit. */
let inBody = 0;

/**
 * The owner whose body is running, if any.
 *
 * @returns The owner, or `undefined` outside a component.
 */
export function getOwner(): Owner | undefined {
  return current;
}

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
export function runWithOwner<T>(owner: Owner | undefined, fn: () => T): T {
  const previousOwner = current;
  const previousCleanups = runCleanups;
  const previousRun = runOf;
  const previousBody = inBody;
  // a fresh ownership scope, not just a different context to read: what `fn`
  // registers belongs to `owner`. Both of the others have to be put aside for
  // that to be true, and both were found by `For` rather than reasoned out.
  // `runCleanups` left standing sent a row's `onCleanup` to the *effect run*
  // that built it, so every row was torn down at the end of every reconcile --
  // disposing rows that had not gone anywhere. `inBody` left standing made
  // `createEffect()` decline to register with the branch, on a rule written for
  // re-registering against one owner that this is the opposite of: the branch
  // is a new owner each time and disposing it is what disposes the effect
  current = owner as OwnerNode | undefined;
  runCleanups = undefined;
  runOf = undefined;
  inBody = 0;
  try {
    // and detached at the signals level too, or the ownership this establishes
    // is the second of two that disagree: an effect created here while some
    // other effect's body is running would be a child of *that* one and die
    // when it re-runs. `For` is where the two met -- its reconcile is an effect
    // body, so every row it built was disposed by the next reconcile, kept rows
    // included
    return unowned(fn);
  } finally {
    current = previousOwner;
    runCleanups = previousCleanups;
    runOf = previousRun;
    inBody = previousBody;
  }
}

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
export function createRoot<T>(
  fn: (dispose: Cleanup) => T,
  effects?: EffectFactory,
  report?: (error: unknown) => void
): T {
  return buildRoot(fn, effects, report, true);
}

/**
 * `createRoot()` for a caller that tears the owner down itself when the body
 * throws, which is `render()`: it gives the screen back first and only then runs
 * the cleanups, and reports what they threw through `onError`, so an owner
 * disposed on the way out would put those in the wrong order and in the wrong
 * place. Internal: not re-exported from the renderer's `index.ts`.
 *
 * @returns Whatever `fn` returned.
 */
export function createHeldRoot<T>(
  fn: (dispose: Cleanup) => T,
  effects?: EffectFactory,
  report?: (error: unknown) => void
): T {
  return buildRoot(fn, effects, report, false);
}

function buildRoot<T>(
  fn: (dispose: Cleanup) => T,
  effects: EffectFactory | undefined,
  report: ((error: unknown) => void) | undefined,
  disposeOnThrow: boolean
): T {
  const owner = new OwnerNode(undefined);
  owner.data = { effects, mounts: [], report };
  return untrack(() =>
    runWithOwner(owner, () => {
      try {
        return fn(() => disposeOwner(owner, true));
      } catch (error) {
        if (!disposeOnThrow) {
          throw error;
        }
        // the caller never receives the disposer from a body that threw, so
        // nothing would ever dispose this owner: an effect the body made before
        // the throw kept running, holding whatever it read, for the life of the
        // process (SIG-630). Disposed before the throw leaves, as a failed effect
        // run is, and the throw goes on as it was -- joined by what the cleanups
        // threw where they threw anything. A body that already disposed the owner
        // is a no-op. Inside the untracked, owned run rather than after it, so a
        // cleanup that reads a signal does not make the caller's effect a sink of
        // it, and one that registers another lands on this owner, already
        // disposed, rather than on the caller's
        raise([error, ...disposeOwner(owner, false)], 'Errors in a failed root and its cleanups');
        // not reached: `raise()` throws whenever it is handed anything
        throw error;
      }
    })
  );
}

/**
 * Creates a child owner under the current one.
 *
 * What `Show` and `For` mount a branch into: the branch's effects and cleanups
 * belong to it, so swapping the branch away disposes exactly what that branch
 * built and nothing else.
 *
 * @returns The owner and its disposer.
 */
export function createBranch(): { dispose: Cleanup; owner: Owner } {
  if (current?.disposed) {
    // the same answer `createEffect()` gives, for the same reason: there is
    // nothing left that would ever dispose this branch, so it does not start.
    // Handed back already disposed, so that what runs under it starts nothing
    // either
    const dead = new OwnerNode(undefined);
    dead.disposed = true;
    return { dispose: () => {}, owner: dead };
  }

  const owner = new OwnerNode(current);
  return {
    // what the disposal threw is reported rather than returned and dropped.
    // `Show` and `For` are the callers, and neither is in a position to do
    // anything with a cleanup's throw -- while dropping it is how an unmount
    // that failed to unsubscribe something becomes silent
    dispose: () => {
      const errors = disposeOwner(owner, false);
      if (errors.length > 0) {
        reportTo(owner, errors);
      }
    },
    owner,
  };
}

/**
 * Hands errors to the root owner's sink, or throws them where there is none.
 *
 * Throwing is the fallback rather than dropping, because a `createRoot()` with
 * no renderer over it has nowhere else to put them and silence is the one answer
 * that is always wrong.
 *
 * @param owner - Any owner in the tree.
 * @param errors - What was thrown.
 */
function reportTo(owner: OwnerNode, errors: readonly unknown[]): void {
  const sink = owner.root().data?.report;
  if (!sink) {
    raise(errors, 'Errors while unmounting');
    return;
  }
  for (const error of errors) {
    sink(error);
  }
}

/**
 * Registers a cleanup with the current scope.
 *
 * Inside an effect body that is the run, and the callback fires before the body
 * runs again. Anywhere else it is the component, and the callback fires when the
 * component is unmounted.
 *
 * @param fn - What to run.
 */
export function onCleanup(fn: Cleanup): void {
  if (runCleanups) {
    runCleanups.push(fn);
    return;
  }

  if (current?.disposed) {
    // nothing will ever run it otherwise, and a cleanup that never runs is the
    // subscription this whole file exists to cancel
    fn();
    return;
  }

  current?.addCleanup(fn);
}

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
export function onMount(fn: Cleanup): void {
  const owner = current;
  owner?.root().data?.mounts?.push(() => {
    if (!owner.disposed) {
      runWithOwner(owner, fn);
    }
  });
}

/**
 * Drains the mount callbacks queued under a root owner.
 *
 * @param owner - The root owner.
 * @returns What the callbacks threw, if anything.
 */
export function drainMounts(owner: Owner): unknown[] {
  const root = (owner as OwnerNode).root();
  const queued = root.data?.mounts;
  if (!queued?.length) {
    return [];
  }

  // drained rather than read and cleared, for the reason `Tree.take()` gives: a
  // component mounted *by* one of these callbacks queues against the next frame
  // rather than into the list being walked
  const taken = queued.splice(0, queued.length);
  const errors: unknown[] = [];
  for (const fn of taken) {
    try {
      fn();
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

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
export function createEffect(fn: () => void | Cleanup): Cleanup {
  const owner = current;
  if (owner?.disposed) {
    // the component this belongs to is gone, so there is nothing for an effect
    // to keep up to date and nothing left that would ever dispose it. Reached
    // by a callback that outlived its owner -- a key handler, a promise landing
    // after unmount -- which is exactly the case `runWithOwner()` exists for and
    // exactly the case where the answer is to do nothing
    return () => {};
  }
  const run = owner?.root().data?.effects ?? defaultEffect;
  const owned = inBody === 0;

  const body = (): void | Cleanup => {
    const cleanups: Cleanup[] = [];
    const previousOwner = current;
    const previousCleanups = runCleanups;
    const previousRun = runOf;
    current = owner;
    runCleanups = cleanups;
    runOf = currentRun();
    inBody++;

    let returned: void | Cleanup;
    try {
      try {
        returned = fn();
        if (typeof returned !== 'function') {
          // the same refusal the signals layer makes, and it has to be made here
          // too: this wrapper always returns a function, so the check downstream
          // can no longer see what the body returned. Made before the owner is put
          // back, so that the error says which effect it was (SIG-902): after, it
          // would name the component the effect was created in and nothing about
          // there having been an effect
          refuseAsync(returned);
        }
      } finally {
        current = previousOwner;
        runCleanups = previousCleanups;
        runOf = previousRun;
        inBody--;
      }

      if (typeof returned === 'function') {
        cleanups.push(returned);
      }
    } catch (error) {
      // a run that failed hands the signals layer no cleanup, so what it had
      // registered before the throw -- an `onCleanup()`, the scope a
      // `provideContext()` opened and every effect in it -- went out of scope
      // with this list and never ran, not on the next run and not at unmount.
      // It runs here, after the owner is put back so that nothing it does
      // registers into the run it is undoing, and the throw goes on as it was,
      // joined by what the cleanups threw where they threw anything
      raise([error, ...runAll(cleanups)], 'Errors in a failed effect run and its cleanups');
      // not reached: `raise()` throws whenever it is handed anything
      throw error;
    }

    // raised rather than returned, because this is the cleanup the *signals*
    // layer holds and that layer reports a throw from one on a re-run and raises
    // it at `dispose()`. Handing back the array swallowed it: an `onCleanup()`
    // written inside an effect body -- which is where an unsubscribe belongs --
    // failed in silence, while the same call in a component body was reported
    return cleanups.length > 0
      ? () => raise(runAll(cleanups), 'Errors in an effect cleanup')
      : undefined;
  };

  // taken before the first run, because a run that throws returns nothing -- and
  // an effect that read a signal and then threw would be torn down, never to run
  // again (SIG-611). Given one, the signals layer keeps it live through the
  // throw, which makes it this function's to hand to the owner. A factory that
  // ignores the option never calls it and gets the old behaviour
  let held: Cleanup | undefined;
  let dispose: Cleanup;
  try {
    dispose = run(body, owned && owner ? { adopt: (stop) => (held = stop) } : undefined);
  } catch (error) {
    if (held) {
      if (owner?.disposed) {
        // the owner went during the run, so nothing is left that would ever
        // dispose it -- and what is kept is only kept for that owner's sake
        held();
      } else {
        owner?.addCleanup(held);
      }
    }
    throw error;
  }

  if (!owned || !owner) {
    return dispose;
  }

  owner.addCleanup(dispose);
  // handed back as a disposer that also takes itself off the owner, because the
  // entry is a closure over the computed, the body and its cleanups, and an
  // owner that lives as long as the app -- the root, borrowed through
  // `runWithOwner()` by a handler that starts and stops effects -- otherwise
  // holds every one it was ever given until the app ends. Spliced rather than
  // left as a hole, so what stays is exactly the order it was registered in and
  // the teardown undoes it in reverse as before. From the end, because the
  // effect stopped by hand is usually the one most recently started. Not while
  // the owner is going: `runAll()` is walking the list by index, and a cleanup
  // that stops a sibling must not move the entries under it -- the list is
  // emptied after the walk anyway, and the second call to `dispose` is a no-op
  return () => {
    if (!owner.disposed) {
      const at = owner.cleanups?.lastIndexOf(dispose) ?? -1;
      if (at !== -1) {
        owner.cleanups!.splice(at, 1);
      }
    }
    dispose();
  };
}

/**
 * Runs every cleanup, in reverse, whatever any of them does.
 *
 * Reverse because it is the order they were built in, undone. Every one of them
 * runs even if an earlier one threw, for the reason the signals layer gives
 * about its own sweep: one throwing callback must not leave the rest of the
 * teardown undone, since what is left behind is a subscription nobody can reach
 * to cancel.
 *
 * @param cleanups - The cleanups, in registration order.
 * @returns What they threw, if anything.
 */
function runAll(cleanups: readonly Cleanup[]): unknown[] {
  const errors: unknown[] = [];
  for (let i = cleanups.length - 1; i >= 0; i--) {
    try {
      cleanups[i]?.();
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

/**
 * Disposes an owner, its descendants first.
 *
 * Children first because a child's cleanup may read something the parent's
 * cleanup is about to tear down, which is the order everything else here is
 * built in.
 *
 * @param owner - The owner.
 * @param thrown - Whether to throw what the cleanups threw. A caller that asked
 *   for the disposal wants to hear about it; an unmount the renderer did on its
 *   own reports instead, which is `dispose()`'s caller's choice rather than
 *   this function's.
 * @returns What the cleanups threw, if anything.
 */
export function disposeOwner(owner: Owner, thrown: boolean): unknown[] {
  const top = owner as OwnerNode;
  if (top.disposed) {
    return [];
  }

  // an explicit stack, because a chain of owners is as deep as the components nested
  // in it and a recursive walk gave out at about 4,000 of them (SIG-863), where layout
  // refuses the elements of that tree at about 600. A node is entered when the walk
  // first meets it and left when its children are done, and its cleanups run on the
  // way out: descendants first, and siblings last-built first (SIG-902)
  const errors: unknown[] = [];
  const nodes: OwnerNode[] = [];
  // the child each node on the stack visits next, read before that child is entered:
  // disposing a child takes it out of the list but leaves its own `prevSibling`, so a
  // cleanup that disposed the sibling the walk is about to reach leaves a node that
  // is skipped because it is `disposed` -- and one whose neighbours go on to the rest
  const cursors: (OwnerNode | undefined)[] = [];
  const enter = (node: OwnerNode): void => {
    node.disposed = true;
    node.detach();
    nodes.push(node);
    cursors.push(node.lastChild);
  };
  enter(top);
  while (nodes.length > 0) {
    const child = cursors[cursors.length - 1];
    if (child) {
      cursors[cursors.length - 1] = child.prevSibling;
      if (!child.disposed) {
        enter(child);
      }
      continue;
    }
    cursors.pop();
    const node = nodes.pop()!;
    node.firstChild = node.lastChild = undefined;
    if (node.cleanups) {
      errors.push(...runAll(node.cleanups));
      node.cleanups.length = 0;
    }
  }

  if (thrown) {
    raise(errors, 'Errors while disposing a component');
  }
  return errors;
}

/**
 * A value looked up along the owner chain rather than passed down by hand.
 *
 * Solid's shape, and it is what a theme, a terminal that is not the process's,
 * or a router needs: something every component below a point can read without
 * every component in between having to carry it.
 */
export interface Context<T> {
  readonly defaultValue: T;
  /**
   * What makes this a context and not any object with a `defaultValue`.
   * `createContext()` is the only thing that returns one, and it is a
   * type-level brand: nothing is stored under it at run time.
   */
  readonly [contextBrand]: true;
  /** @internal */
  readonly id: symbol;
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
export function createContext<T>(defaultValue: T, name = 'context'): Context<T> {
  // the brand is a type and has no value to put here
  return { defaultValue, id: Symbol(name) } as Context<T>;
}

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
export function provideContext<T, R>(context: Context<T>, value: T, fn: () => R): R {
  const owner = new OwnerNode(current);
  owner.data = { context: new Map([[context.id, value]]) };
  return scoped(owner, fn);
}

/**
 * Runs `fn` under a child owner just made of the current one, and makes whatever
 * disposes the current scope dispose it.
 *
 * What `provideContext()` does once it has built its owner, and what
 * `runComponent()` does with one that records a component: the two are the same
 * question -- who ends this scope -- and have to answer it the same way, which is
 * why neither carries its own copy.
 *
 * @param owner - The scope, already a child of the current owner.
 * @param fn - What to build under it.
 * @returns Whatever `fn` returned.
 */
function scoped<R>(owner: OwnerNode, fn: () => R): R {
  if (current?.disposed) {
    // the scope was a live child of an owner nothing will ever walk again, so
    // its effects and cleanups lived until the process went, and it was how an
    // effect got past the refusal `createEffect()` makes there. It is born
    // disposed instead, and taken back off the parent it registered with on the
    // way in: `fn` still runs and still reads the value, and what it starts
    // starts nothing and what it registers runs at once -- the answer
    // `createBranch()` gives under a disposed owner, for the same reason
    owner.disposed = true;
    owner.detach();
    return runWithOwner(owner, fn);
  }
  // without this the scope was a child of the component and `runWithOwner()`
  // detached what was built in it from the run, so every re-run left one more
  // scope behind, its effects live and its cleanups waiting for the whole tree
  // to go. Registered *before* `fn` runs, because `fn` may throw and the body
  // may catch it -- registered after, that throw would skip the registration
  // and the scope, with whatever `fn` built before throwing, would leak. Not for
  // ordering: `runWithOwner()` clears `runCleanups`, so nothing `fn` does can
  // land between this and the run's next entry either way. Thrown rather than
  // returned, so that a cleanup inside it that fails is reported the way the
  // run's own cleanups are: by the signals layer on a re-run, and out of
  // `dispose()` where somebody asked
  const run = currentRun();
  if (run === undefined && !runCleanups) {
    // nothing to be disposed with but the parent, which the child set already
    // does -- so no closure, and a component pays for none (SIG-902)
    return runWithOwner(owner, fn);
  }
  const dispose = (): void => {
    disposeOwner(owner, true);
  };
  // and a bare `effect()` from the signals layer has no run list to join, since
  // it is not one of this file's effects -- including one created inside one of
  // this file's bodies, where `runCleanups` is still the outer run's and `runOf`
  // is what says so: it is handed the scope the way it is
  // handed a child effect, which is what it already disposes on a re-run and
  // reports from the same way. A no-op anywhere else -- under `createRoot()`,
  // `createBranch()` or any `runWithOwner()` the signals layer is detached
  // `unowned()` inside the run puts the signals level aside without touching
  // this list, so `undefined` is not a different run: it is the same one with
  // its parentage set down, and the list is still the innermost's
  if (runCleanups && (run === undefined || run === runOf)) {
    runCleanups.push(dispose);
  } else {
    adoptIntoRun(dispose);
  }
  return runWithOwner(owner, fn);
}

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
export function runComponent<P, R>(component: (props: P) => R, props: P): R {
  if (!current) {
    return component(props);
  }
  const owner = new OwnerNode(current);
  owner.component = component;
  return scoped(owner, () => runAsComponentBody(() => component(props)));
}

/**
 * Records a component's name on an owner that already exists.
 *
 * For the root: `render()` builds a root and then calls the component under it,
 * and the root owner is the component's, so it takes the name rather than being
 * given a child to carry it.
 *
 * @param owner - The owner.
 * @param component - The component function it stands for.
 */
export function nameOwner(owner: Owner | undefined, component: { readonly name: string }): void {
  if (owner) {
    (owner as OwnerNode).component = component;
  }
}

/** How many components an owner path names before the outermost are left out. */
const PATH_LIMIT = 12;

/**
 * The `in <A> > <B> > effect` line for the owner whose body is running, or
 * `undefined` where there is nothing to say (SIG-902).
 *
 * Built here, when an error is raised, and nowhere else: nothing is kept per
 * owner but the component function, so a run that raises nothing pays for no
 * string. Outermost first, the way a reader descends. A name is the app's, so it
 * goes through `escapeControls()` where it is read into a message (SIG-412), and
 * an unnamed function is `<anonymous>`.
 *
 * **The last segment is `effect`, and only where the owner tree can say so**: an
 * effect body of this tree is on the stack. A computed has no owner -- the signals
 * graph knows one is being evaluated and the owner tree does not -- so there is
 * no `computed` segment, and an error a computed raises while an effect reads it
 * says `effect`, which is the effect that was running. Owners that are not
 * components (a `Show` branch, a context scope) are not named and so not shown.
 *
 * @returns The line, or `undefined` outside any owner, or under owners that name
 *   no component and are not in an effect.
 */
function describeOwners(): string | undefined {
  const names: string[] = [];
  let more = false;
  for (let at = current; at; at = at.parent) {
    if (at.component) {
      if (names.length === PATH_LIMIT) {
        more = true;
        break;
      }
      names.push(`<${at.component.name ? escapeControls(at.component.name) : 'anonymous'}>`);
    }
  }
  if (inBody > 0 && current) {
    names.unshift('effect');
  }
  if (names.length === 0) {
    return undefined;
  }
  // `names` is innermost first, and `effect`, which is innermost of all, went on the front
  names.reverse();
  return `in ${more ? '... > ' : ''}${names.join(' > ')}`;
}

setOwnerPath(describeOwners);

/**
 * Reads the nearest provided value for `context`.
 *
 * @param context - The context.
 * @returns The value, or the context's default where nothing provided one.
 */
export function useContext<T>(context: Context<T>): T {
  for (let at = current; at; at = at.parent) {
    const held = at.data?.context;
    if (held?.has(context.id)) {
      return held.get(context.id) as T;
    }
  }
  return context.defaultValue;
}
