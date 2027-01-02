import { s as Terminal } from "./index-007cbb8c.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
import { t as PromptBack } from "./prompt-back-9730ce61.mjs";
import { t as PromptError } from "./prompt-error-7c6b81b5.mjs";
/**
 * Whether something a prompt rejected with is a person leaving.
 *
 * A predicate over a caught error rather than a value a prompt resolves with:
 * every prompt still rejects, and `PromptError.aborted` is what separates Ctrl-C
 * from a prompt reached where nobody can answer it. That second kind is a bug in
 * the program's wiring, so it is not a cancel and a `catch` that treated it as
 * one would hide the very failure `PromptError` exists to make loud.
 *
 * @param error - Whatever was caught.
 * @returns `true` for a `PromptError` raised by the person cancelling.
 */
declare function isCancel(error: unknown): error is PromptError;
/**
 * Whether something a prompt rejected with is a person going back a step.
 *
 * Only a prompt asked with `back: true` rejects with one, which `group()` does for
 * every step after its first -- so this is for an app that runs its own loop over
 * prompts and wants Escape to mean what it means in a group.
 *
 * @param error - Whatever was caught.
 * @returns `true` for a `PromptBack`.
 */
declare function isBack(error: unknown): error is PromptBack;
/**
 * What a group hands a step besides the answers before it: the two options that
 * let a prompt go back a step and come back to an answer.
 *
 * Shaped as prompt options on purpose, so a step spreads it into whatever prompt it
 * asks -- `textPrompt({ message, ...step })` -- and every prompt reads both the same way.
 * Each is present only when it says something, which is what makes the spread safe
 * in either position: `{ value: suggestion, ...step }` keeps the suggestion the
 * first time the step is asked and shows the earlier answer every time after.
 */
interface GroupStep<V> {
  /** `true` on every step after the first: Escape goes back to the one before. */
  readonly back?: true;
  /**
   * What this step answered last time, when it is being asked again -- because
   * the person went back to it, or back past it to an earlier one.
   *
   * A starting point and never an answer: a step that is asked again is answered
   * again. A prompt that cannot show it drops it, and a step that knows it no
   * longer means anything after an earlier answer changed can leave it out.
   */
  readonly value?: V;
}
/**
 * The steps of a group, as an object of named functions.
 *
 * Each step is handed what the steps before it answered. The type cannot say
 * *which* those are -- object keys have an order at runtime and none in the type
 * system -- so every other step's answer is offered as optional, and a step reads
 * the ones it knows come first.
 *
 * **`T` is inferred from what the steps resolve with, and that stops working for
 * a step that reads its argument.** Such a step is contextually typed from `T`,
 * which is what is being inferred, so TypeScript fixes `T` before it has looked
 * at that step's return -- the key is then `unknown` in the result. Measured on
 * TypeScript 7 over four spellings of this type, clack's own included. Name the
 * shape, `group<{ name: string; greeting: string }>({ ... })`, and every step is
 * typed and checked against it; leave it off and every step that ignores its
 * argument is still inferred.
 */
type GroupSteps<T> = { [K in keyof T]: (answers: Partial<Omit<T, K>>, step: GroupStep<T[K]>) => Promise<T[K]> | T[K]; };
/**
 * One step of a group given as a `Map`, which is the order the caller wrote.
 *
 * A `Map` cannot say which key resolves with what, so a step is typed over every
 * answer at once: it resolves with one of `T`'s values, and is handed the answers so
 * far as optional. Name the shape -- `group<{ port: number; name: string }>(steps)`
 * -- and every step is checked against the shape's values, so each earlier answer
 * is typed. Leave it off and the answers are `Record<string, unknown>`. What a
 * `Map` cannot check, and an object can, is which step answers which key, or that
 * every key of the shape has a step: the result is typed as the shape either way.
 * A step of a `Map` literal whose returns differ -- one sync, one async, or two
 * types -- needs the `Map`'s own type written, as any `Map` constructor does:
 * `new Map<string, GroupMapStep<Shape>>([...])`.
 */
type GroupMapStep<T> = (answers: Partial<T>, step: GroupStep<T[keyof T]>) => Promise<T[keyof T]> | T[keyof T];
interface GroupOptions<T> {
  /**
   * Called with the answers collected so far when a step is cancelled.
   *
   * What it does decides what `group()` does. Returning nothing leaves the
   * `PromptError` to be rethrown; **throwing replaces it**, and so does
   * *returning* an `Error`, the way a `beforeError` hook may replace an error and
   * never suppress one. A group has no result to hand back for steps that did not
   * run, so there is no way to swallow the cancel -- which is also why the
   * partial answers are an argument rather than a return value.
   *
   * Not called for a step that fails for any other reason.
   */
  onCancel?: (partial: Partial<T>, error: PromptError) => Error | Promise<Error | void> | void;
}
/**
 * Runs prompts in order and collects what they answered.
 *
 * A step is any async function, usually a prompt, so a title or a list of
 * choices that depends on an earlier answer is a closure over the answers it is
 * handed. Steps run one at a time in key order -- the order `Object.keys()` gives,
 * so a key that reads as an integer is first, as it is anywhere in JavaScript.
 * Steps given as a `Map` run in the order the `Map` holds them, which is the
 * order they were written: steps named `'2'` and `'1'` in an object run `'1'`
 * first, and in a `Map` run `'2'` first. Either way the answers resolve as an
 * object keyed by step name, since an answer is read by its name.
 *
 * A step that is cancelled calls `onCancel` and rethrows. A step that throws
 * anything else is a bug in the step: it propagates untouched and `onCancel` is
 * not told, because "the person left" and "the program is wrong" are different
 * things to report.
 *
 * **Escape goes back a step**, in every step after the first that spreads the
 * {@link GroupStep} it is handed into its prompt. The step before is asked again
 * with its earlier answer shown, and so is every step after it on the way forward
 * again: going back never skips a step on the way forward, because a step may
 * depend on the answer that was just changed and nothing here can tell which ones
 * do. What each re-asked step is handed as `value` is only a place to start --
 * still right, it costs one Enter; no longer on offer, the prompt drops it.
 *
 * @param steps - The named steps.
 * @param opts - What to do on a cancel.
 * @returns The answers, keyed by step.
 */
declare function group<T>(steps: GroupSteps<T>, opts?: GroupOptions<T>): Promise<T>;
declare function group<T = Record<string, unknown>>(steps: ReadonlyMap<string, GroupMapStep<T>>, opts?: GroupOptions<T>): Promise<T>;
interface FrameOptions extends StyledOptions {
  /** Whether this is chrome that `--quiet` should silence. Defaults to the process's request. */
  quiet?: boolean;
  /** The terminal to write through. Defaults to the process's. */
  terminal?: Terminal;
}
/**
 * Opens a session, above its first prompt.
 *
 * @param message - The title.
 * @param opts - Where to write and how to style.
 */
declare function intro(message: string, opts?: FrameOptions): void;
/**
 * Closes a session that ran to the end.
 *
 * @param message - The closing line.
 * @param opts - Where to write and how to style.
 */
declare function outro(message: string, opts?: FrameOptions): void;
/**
 * Closes a session that was left.
 *
 * @param message - What to say. `Cancelled` where it is omitted.
 * @param opts - Where to write and how to style.
 */
declare function cancel(message?: string, opts?: FrameOptions): void;
export { cancel as a, isBack as c, GroupSteps as i, isCancel as l, GroupOptions as n, group as o, GroupStep as r, intro as s, FrameOptions as t, outro as u };