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
 * It is also where `runStream()`, `runCrashes()` and `setRunExitCode()` live: they are
 * what `main()` and the files under it call to write where a call said, and no
 * app, component or toolchain module does, so they are in no public entry --
 * `output.ts` is the entry, and it imports `runStream()` for `writeOut()` and names
 * nothing else from here (SIG-1221).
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

/**
 * What a crash prints for the `main()` call this runs inside, which is how a
 * renderer handed no settings -- `runApp()` reporting a failed frame -- prints it
 * the way `main()` would.
 *
 * @returns What the running `main()` call's settings say a crash prints, or
 * `undefined` outside one, which is the renderer's own default.
 */
export function runCrashes(): 'message' | 'stack' | undefined {
  return runSlot()?.crashes;
}

/**
 * Sets the process's exit code and tells the `main()` call this runs inside what it
 * was (SIG-772).
 *
 * `main()` reports through this wherever it decides a code itself -- the error
 * handler, the help screen and the completion installer -- so a host that ran the call can learn the code
 * that call chose without reading `process.exitCode`, which every call running at
 * once shares. The write is the same one it always was; the report is an extra
 * that goes nowhere unless a host opened a slot for it, so a program that never
 * asked sees no difference.
 *
 * @param code - The code the process is to exit with.
 */
export function setRunExitCode(code: number): void {
  process.exitCode = code;
  runSlot()?.exit?.(code);
}

/**
 * Where output goes for the `main()` call this runs inside: the sink its caller
 * handed it, or the process's own stream (SIG-745).
 *
 * `writeOut()` asks it, and so do the error handler and the update notice, so
 * that everything the framework writes on a run's behalf goes to one place. A
 * program that never calls `main()`, or a call that named no sink, gets
 * `process.stdout` and `process.stderr` exactly as before.
 *
 * @param name - Which stream.
 * @returns The stream to write to.
 */
export function runStream(name: 'stderr' | 'stdout'): {
  readonly fd?: unknown;
  write(text: string): unknown;
} {
  return runSlot()?.[name] ?? process[name];
}
