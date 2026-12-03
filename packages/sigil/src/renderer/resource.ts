/**
 * A resource that belongs to a component: its load runs in the app's own scope,
 * and unmounting aborts the load in flight.
 */

import { resource, type Resource, type ResourceOptions } from '../signals/resource.js';
import { createEffect } from './owner.js';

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
export function createResource<K, V>(
  key: () => K,
  load: (key: K, signal: AbortSignal) => V | PromiseLike<V>,
  options: Omit<ResourceOptions<K, V>, 'effect'> & { initial: V }
): Resource<V>;
export function createResource<K, V>(
  key: () => K,
  load: (key: K, signal: AbortSignal) => V | PromiseLike<V>,
  options?: Omit<ResourceOptions<K, V>, 'effect'>
): Resource<V | undefined>;
export function createResource<K, V>(
  key: () => K,
  load: (key: K, signal: AbortSignal) => V | PromiseLike<V>,
  options: Omit<ResourceOptions<K, V>, 'effect'> = {}
): Resource<V | undefined> {
  return resource(key, load, { ...options, effect: createEffect });
}
