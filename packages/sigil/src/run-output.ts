/**
 * Where one `main()` call's output goes, when its caller said (SIG-745).
 *
 * `main()` writes help, `--version`, a formatted result and a rendered error on
 * the program's behalf, and those went to `process.stdout` and `process.stderr`
 * whatever was running it. A host that runs commands inside a screen of its own
 * -- a full-screen shell over an app's commands -- had nowhere to send them, and
 * `runApp()` catches only the console, so `help` wrote over the alternate screen.
 * `main({ stdout, stderr })` is the answer, and this is the slot the two live in
 * for the length of the call.
 *
 * ## Per call, the way `importModule` is
 *
 * An `AsyncLocalStorage` rather than a module variable, for the reason
 * `parser/command/import-module.ts` gives: two calls in flight at once, or a
 * timer a command started, must each write where their own call said. A slot is
 * opened around every `main()` by {@link withOutput}, and {@link useOutput}
 * fills it from the options **inside** `main()`'s own `try`, so a sink that is
 * not one is refused through the error path like any other bad option -- and
 * that refusal is rendered to whatever the slot held before, since the bad sink
 * was never put in it.
 *
 * ## A nested call inherits, which is where this parts from `importModule`
 *
 * A call that names no sink writes where the call around it was writing. What a
 * command prints by running another app's `main()` is part of the run a host
 * captured, so sending it to the terminal instead would put it on the very screen
 * the host was protecting. An importer is the other way round on purpose -- a
 * nested app can come from another package with a resolution of its own -- and
 * that reason has no counterpart for output. Each stream is inherited on its own,
 * so a nested call that names only `stderr` still writes its help to the outer
 * call's `stdout`. "Around it" means the async context, so a `main()` started
 * from a listener created outside the outer call inherits nothing.
 *
 * ## Read by `output.ts` through a shared symbol, not an import
 *
 * `writeOut()` is the reader that matters, and `output.ts` is a subpath of its
 * own that `dist.test.ts` holds to `node:fs` alone: importing this module would
 * put `node:async_hooks` on it. So the slot's reader is published on
 * `globalThis` under a `Symbol.for()` key, the way `output.ts` already shares its
 * progress observers, and `output.ts` asks it when it is there -- through `util/run-slot.ts`, the one
 * place the key is written, which the default effect error handler asks too
 * (SIG-905). It is there once
 * anything has imported this module, which `main()` does; a program that never
 * calls `main()` writes to `process.stdout` as it always did.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** Anything output can be written to: a Node stream, or an object of the host's. */
export interface OutputSink {
  write(text: string): unknown;
}

/** One call's sinks, where it named them. */
export interface RunOutput {
  /**
   * What a crash prints in this call, as its settings resolved it, so that a
   * renderer that was handed no settings -- `runApp()` reporting a failed frame --
   * prints it the way `main()` would.
   */
  crashes?: 'message' | 'stack';
  /**
   * What the default effect error handler prints for an error, when it is not the
   * error's whole message (SIG-905): `main()` puts the error handler's answer here
   * so that `@ttylabs/sigil/signals`, which cannot import the error renderer, asks
   * it through the slot. It is told the slot's `crashes` when asked and not when it is
   * put here, so a nested call that says otherwise is answered for, and the slot
   * is the one the effect captured when it was created (SIG-906).
   */
  crashLine?: (error: unknown, crashes: 'message' | 'stack' | undefined) => string | undefined;
  /**
   * Told each exit code the call sets, which is how a host learns the code of its own
   * call while others run (SIG-772). Not a `main()` option: see {@link withExitReport}.
   */
  exit?: (code: number) => void;
  stderr?: OutputSink;
  stdout?: OutputSink;
}

/** The key `output.ts` reads the slot by; one value however many copies are loaded. */
const LOOKUP = Symbol.for('@ttylabs/sigil.runOutput');

/** The slot itself, shared through `globalThis` for the same reason. */
const SLOT = Symbol.for('@ttylabs/sigil.runOutputSlot');

const shared = globalThis as unknown as Record<symbol, unknown>;
const slots = (shared[SLOT] ??= new AsyncLocalStorage<RunOutput>()) as AsyncLocalStorage<RunOutput>;
shared[LOOKUP] ??= (): RunOutput | undefined => slots.getStore();

/**
 * Runs one call with a slot of its own, starting from the sinks of the call
 * around it.
 *
 * @param body - The call.
 * @returns What it resolved with.
 */
export function withOutput<T>(body: () => Promise<T>): Promise<T> {
  const outer = slots.getStore();
  return slots.run(
    {
      crashes: outer?.crashes,
      exit: outer?.exit,
      stderr: outer?.stderr,
      stdout: outer?.stdout,
    },
    body
  );
}

/**
 * Runs a call that is to say what exit code it set, to `report` (SIG-772).
 *
 * The slot a `main()` call opens inherits it, so everything inside -- the error
 * handler, the help screen, a nested call -- reports to it, as they all write one
 * `process.exitCode`. It is a channel beside `main()` and not an option on it: a
 * public `main({ onExitCode })` or a different return value would be a promise to
 * every app, where the one host that asks is `commandLine()`.
 *
 * Only the codes `main()` chooses itself arrive here; a command that writes
 * `process.exitCode` on its own is writing the process's, and does not.
 *
 * @param report - Told each code the call sets, in order.
 * @param body - The call.
 * @returns What it resolved with.
 */
export function withExitReport<T>(
  report: (code: number) => void,
  body: () => Promise<T>
): Promise<T> {
  return slots.run({ ...slots.getStore(), exit: report }, body);
}

/**
 * Puts the sinks a call was given in its slot.
 *
 * Read where `main()` reads its other options, inside its `try`, so a value that
 * is not a sink is a `TypeError` on the error path rather than a rejection.
 * `undefined` leaves what the slot inherited. Each is taken on its own, so a good
 * one beside a bad one is in the slot before the bad one is refused.
 *
 * @param stdout - Where help, `--version` and a formatted result go.
 * @param stderr - Where a rendered error and the update notice go.
 * @throws If either is given and has no `write()`.
 */
export function useOutput(stdout: unknown, stderr: unknown): void {
  const slot = slots.getStore();
  let refused: unknown;
  // each on its own, and the good one kept: a refusal of one is rendered to the
  // other, so a host that handed a good `stderr` beside a bad `stdout` is told
  for (const [name, value] of [
    ['stderr', stderr],
    ['stdout', stdout],
  ] as const) {
    try {
      const checked = sink(value, name);
      if (checked !== undefined && slot !== undefined) {
        slot[name] = checked;
      }
    } catch (error) {
      refused ??= error;
    }
  }
  if (refused !== undefined) {
    throw refused;
  }
}

/**
 * Puts what a crash prints in the call's slot, once its settings are merged.
 *
 * `undefined` leaves what the slot inherited, as an unnamed sink does.
 *
 * @param crashes - `Settings.crashes`, resolved.
 */
export function useCrashes(crashes: 'message' | 'stack' | undefined): void {
  const slot = slots.getStore();
  if (crashes !== undefined && slot !== undefined) {
    slot.crashes = crashes;
  }
}

/**
 * Puts the answer to "what does an effect's error print" in the call's slot (SIG-905).
 *
 * @param crashLine - The error handler's own: the generic line for a crash in a call
 * that prints crashes as one, and `undefined` for everything else.
 */
export function useCrashLine(
  crashLine: (error: unknown, crashes: 'message' | 'stack' | undefined) => string | undefined
): void {
  const slot = slots.getStore();
  if (slot !== undefined) {
    slot.crashLine = crashLine;
  }
}

/**
 * A sink, checked.
 *
 * @param value - What the option held.
 * @param name - Which option, for the message.
 * @returns The sink, or nothing for `undefined`.
 * @throws If it is something other than an object with a `write()`.
 */
function sink(value: unknown, name: string): OutputSink | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (
    value === null ||
    typeof value !== 'object' ||
    typeof (value as OutputSink).write !== 'function'
  ) {
    throw new TypeError(
      `Expected ${name} to be a stream or an object with a write() method, got ${
        value === null ? 'null' : typeof value
      }`
    );
  }
  return value as OutputSink;
}
