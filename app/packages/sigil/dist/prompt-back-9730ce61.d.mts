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
declare class PromptBack extends Error {
  constructor(message?: string);
}
export { PromptBack as t };