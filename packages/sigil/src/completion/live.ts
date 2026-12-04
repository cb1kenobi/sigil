/**
 * What a generated shell script asks the running app, for a slot whose values
 * come from a `complete` source (SIG-753).
 *
 * A script is static -- its candidates were baked in when it was written -- and a
 * source is a function of an app's data, so the only thing that can call one is
 * the app. The script spawns it as `app completion --live=<the line typed so
 * far>`, which lands here: the line is read the way the REPL reads one, and what
 * the slot under the cursor takes is written one value per line. The line is one
 * argument in the attached form, because an attached value is taken exactly as
 * typed: as separate words a `--zone` among them would be read as an option of
 * `completion`, and nothing after a `--` is allowed unless the app says so. It is the REPL's own question -- `values()` on
 * `openCommandLine()` -- so a slot is found by the walk that finds it for the
 * popup, and a value is cleaned, narrowed to `choices` and given up on by the
 * same function.
 *
 * Exit status is the protocol: `0` is an answer, possibly an empty one, and
 * anything else says the script should offer what it carries. The slot having no
 * source is not an answer, since the script asks wherever *a* positional of the
 * command has one and the cursor may be at another.
 */

import type { ParseState } from '../types.js';
import { openCommandLine } from './command-line.js';
import type { Suggestion } from './typed.js';

export { LIVE_MARKER, liveText } from './typed.js';

/**
 * Answers a shell script's question.
 *
 * @param state - The parse of `app completion --live=<line>`, which carries the
 *   schema to read the line against.
 * @param line - What was typed after the program's name, up to the cursor, **as
 *   typed**: the shell's own words, joined by a space, with their quoting still
 *   on them. The cursor is at the end.
 * @returns What the slot takes, or `undefined` where it has no source.
 */
export async function answerLive(
  state: ParseState,
  line: string
): Promise<readonly Suggestion[] | undefined> {
  const reader = await openCommandLine({ pause: 0, schema: state.schema });
  return reader.values(line, line.length, new AbortController().signal);
}
