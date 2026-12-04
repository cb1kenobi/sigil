/**
 * The error a prompt raises when Escape goes back a step, in a module of its own.
 *
 * It lived in `prompt.ts` and `group()` imported it from there, so a group of
 * steps loaded the whole prompt stack -- `run()`, the key reader, the terminal --
 * to ask `instanceof` (SIG-774). It is not in `prompt-error.ts` beside
 * `PromptError`, because its default message is a translated one and that module
 * deliberately imports nothing but the class it extends. `prompt.ts` re-exports it,
 * so `PromptBack` is one class from either path.
 */

import { __ } from '../i18n/index.js';

/**
 * Thrown when a prompt asked with `back` is left with Escape, to go back a step.
 *
 * Not a {@link PromptError}, because it is neither of the two things that is: the
 * person has not left and the program is not wired wrong. They asked to see the
 * question before this one again, which is a request to whatever is asking the
 * questions -- `group()`, or an app's own loop -- and a `catch` that reads every
 * `PromptError` as "give up" must not read it as that.
 *
 * Only a prompt given `back: true` throws one, so code that never asks for it never
 * sees one.
 */
export class PromptBack extends Error {
  constructor(message: string = __`Went back`) {
    super(message);
    this.name = 'PromptBack';
  }
}
