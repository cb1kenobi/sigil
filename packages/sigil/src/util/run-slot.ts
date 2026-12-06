/**
 * The running `main()` call's slot, as `run-output.ts` publishes it.
 *
 * `run-output.ts` holds an `AsyncLocalStorage`, which is `node:async_hooks`, and
 * publishes a reader of it on `globalThis` under a `Symbol.for()` key, so that the
 * modules that must stay small can ask it without importing it. This is the one
 * place the key is written and the one reader of it: `output.ts` asks it for the
 * sinks, the exit report and `crashes`, and the default effect error handler in
 * `@ttylabs/sigil/signals` asks it for a crash's line (SIG-905) -- from here rather
 * than from `output.ts`, which would have put `node:fs` in the signals entry.
 *
 * @module
 */

/** What the slot may hold, each field as `run-output.ts` declares it. */
export interface RunSlot {
  crashes?: 'message' | 'stack';
  crashLine?: (error: unknown, crashes: 'message' | 'stack' | undefined) => string | undefined;
  exit?: (code: number) => void;
  stderr?: { write(text: string): unknown };
  stdout?: { write(text: string): unknown };
}

/** The key `run-output.ts` reads the slot by; one value however many copies are loaded. */
const RUN_OUTPUT = Symbol.for('@ttylabs/sigil.runOutput');

/**
 * The running `main()` call's slot.
 *
 * @returns The slot, or `undefined` outside a `main()` call and in a program that
 * never imported it.
 */
export function runSlot(): RunSlot | undefined {
  const lookup = (globalThis as unknown as Record<symbol, unknown>)[RUN_OUTPUT] as
    | (() => RunSlot | undefined)
    | undefined;
  return lookup?.();
}

/**
 * What the running `main()` call prints in place of an effect's error, when it is
 * not the whole message (SIG-905).
 *
 * The default effect error handler lives in `@ttylabs/sigil/signals`, which cannot
 * import the error renderer and so cannot know a crash is printed as one generic
 * line in a built app. `main()` puts the renderer's answer in the call's slot and
 * this asks it, which keeps the signals entry free of both the renderer and `__`.
 *
 * It is asked of a slot rather than of the running call, because an effect that is
 * flushed from an event listener runs in the emitter's async context and the
 * call's slot is gone from it (SIG-906): the effect captured the slot when it was
 * created and hands it back here.
 *
 * @param error - What the effect threw.
 * @param slot - The slot to ask, as the effect captured it; the running call's when
 * it was created outside one.
 * @returns The line to print, or `undefined` outside a `main()` call and for an
 * error whose whole message is what a person should read, which is today's report.
 */
export function runCrashLine(error: unknown, slot: RunSlot | undefined): string | undefined {
  const from = slot ?? runSlot();
  return from?.crashLine?.(error, from.crashes);
}
