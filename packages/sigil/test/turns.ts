/**
 * Two turns of the event loop, which is how long a signal listener stays behind when the
 * last one holding the signal lets go (`src/util/held-signal.ts`).
 */
export function twoTurns(): Promise<void> {
  return new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
}
