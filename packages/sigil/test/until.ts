import { vi } from 'vitest';

/**
 * Waits until an assertion holds, rather than for a length of time.
 *
 * A prompt answered by the file system, a lookup or the renderer's paced frame
 * is on screen when that work finishes and not after any number of ticks, so a
 * fixed delay is a guess a loaded runner is free to overrun (SIG-445, SIG-1172).
 * The check is retried until it stops throwing, and `vi.waitFor` rethrows the last
 * thing it threw when the time is up, so a failure names what was on screen.
 *
 * Only for something that is **going to** happen. A test that says something does
 * *not* happen cannot wait for it, and a fixed wait is the right tool there: see
 * "A wait is for what will happen, and a fixed one is for what must not" in
 * `packages/sigil/src/testing/AGENTS.md`.
 *
 * The bound is 8,000 ms, under the 10,000 ms of `testTimeout`, so a check that
 * never holds fails with the assertion that was last seen and not with a test that
 * timed out saying nothing.
 *
 * @param check - An assertion about what was observed, retried until it passes.
 * @param timeout - How long to keep trying, in milliseconds.
 * @returns Once the assertion holds.
 */
export async function until(check: () => unknown, timeout = 8000): Promise<void> {
  await vi.waitFor(check, { interval: 5, timeout });
}
