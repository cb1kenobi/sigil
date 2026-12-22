/**
 * Whether a prompt is asked as lines, in a module that imports no prompt.
 *
 * `prompt.ts` held the switch, so `repl()` -- which has a line form of its own and
 * asks only whether to use it -- loaded the whole prompt stack for an environment
 * variable (SIG-774). What stays in `prompt.ts` is the engine: `runLinePrompt()`
 * and the forms. The names are the published ones, `promptAsLines()` for what the
 * prompts here call `asLines()`, and `prompt.ts` re-exports every one so none moved.
 */

/**
 * The one option that turns a prompt into lines, on the prompts that have a line
 * form: `textPrompt()`, `password()`, `multiline()`, `confirm()`, `select()` and
 * `multiselect()` here, and every prompt in a module of its own but
 * `commandPalette()` and `editor()`, which are drawn whatever the mode.
 */
export interface AccessibleOptions {
  /**
   * Asks with plain lines in and lines out rather than a region that redraws,
   * for a screen reader: the question is written once, what is typed is echoed
   * where it is typed, and nothing already written is ever moved or erased.
   *
   * Unset, `SIGIL_ACCESSIBLE` decides, and unset there too it is off. It is never
   * inferred -- see {@link forcedAccessible} -- and it does not lift the rule that
   * a prompt needs a terminal at both ends: a line form over a pipe would read
   * whatever the pipe carries as the answers.
   */
  accessible?: boolean;
}

/**
 * Whether the person asked for line prompts, or `undefined` where nobody said.
 *
 * `SIGIL_ACCESSIBLE` is the third `SIGIL_` variable and is namespaced for the
 * reason `SIGIL_REDUCED_MOTION` is: there is no cross-tool convention for it,
 * so an unnamespaced name would be claiming a standard that does not exist. It
 * is a variable at all, where quiet deliberately is not one, because quiet is a
 * statement about one invocation and argv is where that goes; this is a
 * statement about the person, true of every invocation of every app they run,
 * which is what a shell profile is for. Nothing guesses it -- there is no
 * reliable way to ask whether a screen reader is listening, and a guess that
 * came out wrong would hand a sighted person a numbered list for every question.
 *
 * It reads the vocabulary a boolean property does, `1`, `on`, `yes`, `true` and
 * their opposites. A value that is neither falls through rather than deciding,
 * and an empty variable is unset, the two rules `forcedMotion()` keeps.
 *
 * ```js
 * import { forcedAccessible } from '@ttylabs/sigil/components/prompt';
 *
 * forcedAccessible(); // true with SIGIL_ACCESSIBLE=1, else undefined
 * ```
 *
 * @param env - The environment. The process's, by default.
 * @returns The preference, or `undefined` where nobody said.
 */
export function forcedAccessible(
  env: Record<string, string | undefined> = process.env
): boolean | undefined {
  const raw = env.SIGIL_ACCESSIBLE?.trim().toLowerCase();
  if (!raw) {
    return undefined;
  }
  if (raw === '1' || raw === 'on' || raw === 'yes' || raw === 'true') {
    return true;
  }
  if (raw === '0' || raw === 'off' || raw === 'no' || raw === 'false') {
    return false;
  }
  return undefined;
}

/**
 * Whether a prompt is asked as lines.
 *
 * The option beats the variable, which is the most-specific-source rule every
 * fold here keeps. Read strictly rather than as truthy, because `'false'` is a
 * string somebody passes and reading it as on is the trap `setQuiet()` records.
 */
export function promptAsLines(opts: AccessibleOptions): boolean {
  return typeof opts.accessible === 'boolean' ? opts.accessible : (forcedAccessible() ?? false);
}
