import { currentFeatures } from '../features/slot.js';
import type { FeatureName } from '../features/types.js';
import { Computed, State } from '../signals/index.js';
import { onCleanup } from './owner.js';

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
export function useFeature(name: FeatureName): Computed<boolean> {
  const store = currentFeatures();
  const declared = store?.declared.has(name) === true;
  const cell = new State(declared ? store!.get(name) : false);

  if (declared) {
    onCleanup(store!.subscribe(name, (value) => cell.set(value)));
  }

  return new Computed(() => cell.get());
}
