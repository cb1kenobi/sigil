import { resetDefaultEffects } from '../signals/effect.js';

/**
 * Stops every effect the default scope still holds, and says how many it stopped.
 *
 * The default scope is one per process, shared by every test in a file, and it has
 * no list to read. An effect a test made and kept the stop of can be stopped by the
 * test; one made inside a component, or by a helper the test never saw, cannot --
 * and it outlives its case and reports into the next one. Call this in `afterEach()`
 * and that case's leftovers are gone.
 *
 * **It reports by returning**, so a leak is visible rather than silently cleared:
 * `expect(resetEffects()).toBe(0)` is "this case left nothing running". Nothing is
 * written to a stream, since a test may be capturing them.
 *
 * - Last made is stopped first, and each goes through its own disposer, so its
 *   cleanup runs. A cleanup that throws does not stop the other effects: they are all
 *   stopped, and an `AggregateError` of what was thrown follows. (A throw from a
 *   cleanup of an effect made inside another's body ends that effect's teardown there,
 *   as its own stop function does, and what is left under it keeps running.)
 * - A scope that gave up on a cycle, or on a chain of flushes, settles once its
 *   effects are gone. The scheduler and the error handler are not touched; put those
 *   back with `setScheduler()` and `setErrorHandler()`, which return what they replaced.
 * - Safe to call from inside a flush: an effect stopped there does not run again.
 * - Only the default scope. A scope made with `createEffects()` is the caller's to stop.
 *
 * @returns How many top-level effects were stopped. An effect made inside another's
 * body goes with it and is not counted.
 */
export function resetEffects(): number {
  return resetDefaultEffects();
}
