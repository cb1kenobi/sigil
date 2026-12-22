import { box, renderToString, text as textNode } from '../element/index.js';
import { __ } from '../i18n/index.js';
import { type Terminal, terminal as defaultTerminal } from '../terminal/index.js';
import { type StyledOptions, themedCascade } from '../theme/index.js';
import { colorLevelOf } from './color-level.js';
import { mountLevel } from './mount.js';
import { PromptBack } from './prompt-back.js';
import { PromptError } from './prompt-error.js';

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
export function isCancel(error: unknown): error is PromptError {
  return error instanceof PromptError && error.aborted;
}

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
export function isBack(error: unknown): error is PromptBack {
  return error instanceof PromptBack;
}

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
export interface GroupStep<V> {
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
export type GroupSteps<T> = {
  [K in keyof T]: (answers: Partial<Omit<T, K>>, step: GroupStep<T[K]>) => Promise<T[K]> | T[K];
};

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
export type GroupMapStep<T> = (
  answers: Partial<T>,
  step: GroupStep<T[keyof T]>
) => Promise<T[keyof T]> | T[keyof T];

export interface GroupOptions<T> {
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
export async function group<T>(steps: GroupSteps<T>, opts?: GroupOptions<T>): Promise<T>;
export async function group<T = Record<string, unknown>>(
  steps: ReadonlyMap<string, GroupMapStep<T>>,
  opts?: GroupOptions<T>
): Promise<T>;
export async function group<T>(
  given: GroupSteps<T> | ReadonlyMap<string, unknown>,
  opts: GroupOptions<T> = {}
): Promise<T> {
  let steps: Record<string, unknown>;
  let keys: (keyof T & string)[];
  if (given instanceof Map) {
    steps = Object.create(null) as Record<string, unknown>;
    for (const [name, step] of given) {
      if (typeof name !== 'string') {
        throw new TypeError('group() step names must be strings');
      }
      steps[name] = step;
    }
    keys = [...given.keys()] as (keyof T & string)[];
  } else {
    steps = given as Record<string, unknown>;
    keys = Object.keys(given) as (keyof T & string)[];
  }
  /** The answers of the steps before the one being asked, and nothing else. */
  const answers: Partial<T> = {};
  /**
   * What each step answered last, kept across going back. Separate from `answers`
   * because it is not an answer: a step past the one being asked has not been
   * answered since everything before it was settled.
   */
  const earlier = new Map<keyof T & string, unknown>();

  let at = 0;
  while (at < keys.length) {
    const key = keys[at] as keyof T & string;
    const step = steps[key] as GroupMapStep<T> | undefined;
    if (typeof step !== 'function') {
      throw new TypeError(`group() step "${key}" must be a function`);
    }

    // only what is true goes in, so a step can spread it after options of its own
    // without an `undefined` overwriting them
    const handed: { back?: true; value?: T[keyof T & string] } = {};
    if (at > 0) {
      handed.back = true;
    }
    if (earlier.has(key)) {
      handed.value = earlier.get(key) as T[keyof T & string];
    }

    let value: Awaited<T[keyof T]>;
    try {
      // a copy, so a step that writes to what it was handed cannot change an
      // answer a later step reads
      value = await step({ ...answers }, Object.freeze(handed));
    } catch (error) {
      // back from the first step is a step that asked for `back` on its own,
      // where there is nothing to go back to: a bug in the step, so it is left
      // alone the way any other one is
      if (isBack(error) && at > 0) {
        at--;
        // the step being gone back to is not answered any more; what it said is
        // still in `earlier`, which is where its re-ask reads it from
        delete answers[keys[at] as keyof T & string];
        continue;
      }
      if (!isCancel(error)) {
        throw error;
      }

      const replaced = await opts.onCancel?.(answers, error);
      throw replaced instanceof Error ? replaced : error;
    }

    // defined rather than assigned: a step called `__proto__` is legal and an
    // assignment would set the prototype and drop the answer
    Object.defineProperty(answers, key, {
      configurable: true,
      enumerable: true,
      value,
      writable: true,
    });
    earlier.set(key, value);
    at++;
  }

  return answers as T;
}

/** The marks a session's frame is written with, matching the spinner's. */
const MARKS = { cancel: '✖', intro: '▶', outro: '✔' } as const;

export interface FrameOptions extends StyledOptions {
  /** Whether this is chrome that `--quiet` should silence. Defaults to the process's request. */
  quiet?: boolean;
  /** The terminal to write through. Defaults to the process's. */
  terminal?: Terminal;
}

/**
 * Writes one framing line to stderr.
 *
 * Stderr, because a command's `run()` returns data for a serializer to present
 * and a prompt's own chrome must not corrupt it: `mycli init --json | jq` has to
 * receive JSON whatever the session said around the questions. Nothing is written
 * when stdout is not a terminal -- the prompts reject there, so there is no
 * session to frame -- or when stderr is not one, or when the process was asked to
 * be quiet.
 *
 * Drawn through the same cascade as every other built-in rather than with a
 * hard-coded colour, so a theme restyles it. It is plain output and not a live
 * region: nothing on a frame changes, and claiming the region would evict a
 * spinner for a line that stays.
 *
 * @param kind - Which mark and role.
 * @param message - What to say.
 * @param opts - Where to write and how to style.
 */
function frame(kind: keyof typeof MARKS, message: string, opts: FrameOptions): void {
  const terminal = opts.terminal ?? defaultTerminal;

  if (!terminal.isTTY || !terminal.stderr.isTTY || mountLevel({ ...opts, terminal }) === 'quiet') {
    return;
  }

  const role = { cancel: 'sigil-error', intro: 'sigil-accent', outro: 'sigil-success' }[kind];
  const tree = box(
    { class: 'sigil-session' },
    textNode(MARKS[kind], {
      class: `sigil-symbol ${role}`,
      'flex-shrink': 0,
      'margin-right': 1,
    }),
    textNode(message, { class: kind === 'intro' ? 'sigil-heading' : role })
  );

  const out = renderToString(tree, {
    cascade: themedCascade(opts),
    colorLevel: colorLevelOf(opts, opts.terminal),
    width: Math.max(1, terminal.width),
  });
  terminal.writeErr(`${out}\n`);
}

/**
 * Opens a session, above its first prompt.
 *
 * @param message - The title.
 * @param opts - Where to write and how to style.
 */
export function intro(message: string, opts: FrameOptions = {}): void {
  frame('intro', message, opts);
}

/**
 * Closes a session that ran to the end.
 *
 * @param message - The closing line.
 * @param opts - Where to write and how to style.
 */
export function outro(message: string, opts: FrameOptions = {}): void {
  frame('outro', message, opts);
}

/**
 * Closes a session that was left.
 *
 * @param message - What to say. `Cancelled` where it is omitted.
 * @param opts - Where to write and how to style.
 */
export function cancel(message: string = __`Cancelled`, opts: FrameOptions = {}): void {
  frame('cancel', message, opts);
}
