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

import { effect } from './effect.js';
import { Computed, State, untrack } from './graph.js';

/** Makes the effect a resource runs its loads from. Both `effect()` and the renderer's `createEffect()` fit. */
export type MakeEffect = (fn: () => () => void) => () => void;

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

  /** A load that lands is only the answer while its controller has not been aborted. */
  const settle = (controller: AbortController, change: Partial<Snapshot<V>>): void => {
    if (!controller.signal.aborted) {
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
        settle(controller, { error: reason(thrown) });
        return;
      }
      Promise.resolve(loading).then(
        (answer) => settle(controller, { error: undefined, value: answer }),
        (thrown: unknown) => settle(controller, { error: reason(thrown) })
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
    pending: () => pending.get(),
  };
}
