import { splitDiagnostic } from '../src/util/diagnostic.js';

/**
 * What a developer error said, without the code in front of it and the line
 * pointing at the guide behind it.
 *
 * A coded error is `[CODE] <sentence>`, a newline and `See <guide>` -- with an
 * `in <App> > <Item> > effect` line between them where it was raised under a
 * component (SIG-902) -- and a test
 * that is about the sentence -- where a template went wrong, what a refusal
 * echoes -- asks for that and nothing else, so it does not change when a code
 * is added or a guide moves. A test about the code reads `err.code`. See
 * "Coded diagnostics for developer errors" in `src/signals/AGENTS.md`.
 *
 * @param message - An error's `message`.
 * @returns The sentence the site wrote.
 */
export function sentence(message: string): string {
  return splitDiagnostic(message)?.sentence ?? message;
}
