/**
 * What a developer error said, without the code in front of it and the line
 * pointing at the guide behind it.
 *
 * A coded error is `[CODE] <sentence>` and a newline and `See <guide>`, and a test
 * that is about the sentence -- where a template went wrong, what a refusal
 * echoes -- asks for that and nothing else, so it does not change when a code
 * is added or a guide moves. A test about the code reads `err.code`. See
 * "Coded diagnostics for developer errors" in `src/signals/AGENTS.md`.
 *
 * @param message - An error's `message`.
 * @returns The sentence the site wrote.
 */
export function sentence(message: string): string {
  return message.replace(/^\[SIGIL_[A-Z]+(?:_[A-Z]+)*\] /u, '').replace(/\nSee \S+$/u, '');
}
