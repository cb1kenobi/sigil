/**
 * Sleeps the calling thread for `ms` milliseconds, without spinning.
 *
 * `Atomics.wait()` on a private buffer nobody will ever notify is a timed block with
 * no dependency and no busy loop, which is what a caller that cannot `await` needs:
 * the synchronous exit path in `renderer/app.ts`, the rename backoff in
 * `config/atomic.ts` and the history lock in `components/repl-history.ts` each had
 * it written out (SIG-741). A leaf that imports nothing, so a module that waits
 * loads nothing more to do it.
 *
 * Asked for a millisecond it may sleep a whole timer tick on some Windows machines,
 * about fifteen, so a caller that retries bounds the retries by the clock and not by a
 * count of calls.
 *
 * A test observes the delays without sleeping by stubbing `Atomics.wait`, which this
 * calls and which reaches it through a built bundle, or by mocking this module where it
 * imports the source.
 *
 * @param ms - How long to wait.
 */
export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
