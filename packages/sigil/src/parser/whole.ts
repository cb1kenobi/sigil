import type { ParsedBase } from '../types.js';

/**
 * A token as it was typed, for every place that hands one on rather than reading
 * it as an option: a value after the terminator, a positional argument, and a
 * command name (SIG-1461).
 * `inputs` is the split form -- `--foo=bar` was taken apart into a name and a
 * value in the very first pass, before anything knew what the token would turn
 * out to be -- so flattening it turns one token into two.
 *
 * @param entry - The parsed entry.
 * @returns The typed token, or the inputs where nothing recorded one.
 */
export function whole(entry: ParsedBase): (string | undefined)[] {
  return entry.orig === undefined ? entry.inputs : [entry.orig];
}
