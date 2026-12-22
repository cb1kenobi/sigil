/**
 * An async value in the graph: a key, a load that runs from it, and the last
 * thing the load said.
 *
 * Built on `State`, `Computed` and one effect, with nothing added to `graph.ts`,
 * because the proposal's graph is synchronous on purpose and leaves this to
 * libraries. See "A resource" in `AGENTS.md` for what each choice below was.
 *
 * ```js
 * import { resource } from '@ttylabs/sigil/signals';
 *
 * const path = new State('a.txt');
 * const text = resource(
 *   () => path.get(),
 *   (path, signal) => readFile(path, { encoding: 'utf8', signal })
 * );
 * text.get();      // undefined, then the file, then the next one when `path` changes
 * text.pending();  // true while a read is in flight
 * ```
 */

import { effect, refuseBareInComponent } from './effect.js';
import { Computed, State, untrack } from './graph.js';

/** Makes the effect a resource runs its loads from. Both `effect()` and the renderer's `createEffect()` fit. */
export type MakeEffect = (fn: () => () => void) => () => void;

/**
 * What `resource()` takes: the effect its loads run from, how two keys compare, and the value to
 * hold before the first load settles.
 */
export interface ResourceOptions<K, V> {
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
export interface Resource<V> {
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

interface Snapshot<V> {
  error: unknown;
  pending: boolean;
  value: V | undefined;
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
export function resource<K, V>(
  key: () => K,
  load: (key: K, signal: AbortSignal) => V | PromiseLike<V>,
  options: ResourceOptions<K, V> & { initial: V }
): Resource<V>;
export function resource<K, V>(
  key: () => K,
  load: (key: K, signal: AbortSignal) => V | PromiseLike<V>,
  options?: ResourceOptions<K, V>
): Resource<V | undefined>;
export function resource<K, V>(
  key: () => K,
  load: (key: K, signal: AbortSignal) => V | PromiseLike<V>,
  options: ResourceOptions<K, V> = {}
): Resource<V | undefined> {
  // a resource that brings its own `effect` has said whose it is, which is what
  // `createResource()` does; the default is the unowned one and is refused in a body
  if (!options.effect) {
    refuseBareInComponent('resource');
  }
  const snap = new State<Snapshot<V>>({
    error: undefined,
    pending: false,
    value: options.initial,
  });
  const pending = new Computed(() => snap.get().pending);
  const error = new Computed(() => snap.get().error);
  const value = new Computed(() => snap.get().value);
  const keyed = new Computed(key, options.equals ? { equals: options.equals } : undefined);

  /** Writes what changed, leaving the rest as it was. Never tracks: it is called from the body. */
  const write = (change: Partial<Snapshot<V>>): void => {
    snap.set({ ...untrack(() => snap.get()), ...change });
  };

  const same = options.equals ?? Object.is;
  /**
   * Whether the key has moved on from the one a load started with. The effect
   * that would abort the load has not necessarily run yet -- under a frame
   * scheduler it is up to a frame away -- so an answer landing in that gap is
   * for a key nobody wants any more, and is dropped here. A key that throws now
   * is also moved on: the effect will say so when it runs.
   */
  const moved = (wanted: K): boolean => {
    try {
      return !same(
        untrack(() => keyed.get()),
        wanted
      );
    } catch {
      return true;
    }
  };

  /** A load that lands is only the answer while its controller is not aborted and its key is the key. */
  const settle = (controller: AbortController, wanted: K, change: Partial<Snapshot<V>>): void => {
    if (!controller.signal.aborted && !moved(wanted)) {
      write({ ...change, pending: false });
    }
  };

  /** A rejection with nothing in it would read as no error at all. */
  const reason = (thrown: unknown): unknown =>
    thrown === undefined ? new Error('A load failed with no reason') : thrown;

  const make = options.effect ?? effect;
  const dispose = make(() => {
    // one controller per run: aborted by the cleanup, which the effect runs
    // before the next run and at disposal, so "aborted" is exactly "superseded
    // or disposed" and nothing else needs to count anything
    const controller = new AbortController();
    let wanted: K;
    try {
      wanted = keyed.get();
    } catch (thrown) {
      write({ error: reason(thrown), pending: false });
      return () => controller.abort();
    }
    untrack(() => {
      write({ pending: true });
      let loading: V | PromiseLike<V>;
      try {
        loading = load(wanted, controller.signal);
      } catch (thrown) {
        settle(controller, wanted, { error: reason(thrown) });
        return;
      }
      Promise.resolve(loading).then(
        (answer) => settle(controller, wanted, { error: undefined, value: answer }),
        (thrown: unknown) => settle(controller, wanted, { error: reason(thrown) })
      );
    });
    return () => controller.abort();
  });

  return {
    dispose,
    error: () => error.get(),
    get: () => {
      const failed = error.get();
      if (failed !== undefined) {
        throw failed;
      }
      return value.get();
    },
    latest: () => value.get(),
    pending: () => pending.get(),
  };
}
