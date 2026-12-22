/**
 * The two things a build reads about a feature that carry no state: what a name is, and how
 * a list of them is written.
 *
 * A module of its own, importing nothing, because the toolchain reads both (`sigil build
 * --features` is written in the list variable's syntax, and a name in `sigil.json` is held to the
 * rule a name in a schema is) and its entry point has no use for the rest of `features/`.
 */

/** A feature name: an identifier, which keeps `,`, `-` and whitespace out of a list. */
export const FEATURE_NAME: RegExp = /^[A-Za-z_$][\w$]*$/u;

/**
 * Reads a list variable: names separated by commas, where `-name` is off.
 *
 * Whitespace around an entry is dropped and an empty entry is nothing. The last mention of a
 * name wins. A name the schema does not declare is ignored by the caller, because the variable
 * sits in shell profiles and outlives the version that declared the feature.
 *
 * @param list - What the variable held.
 * @returns Each name and whether it is on.
 */
export function parseFeatureList(list: string): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const raw of list.split(',')) {
    const entry = raw.trim();
    if (!entry) {
      continue;
    }
    const off = entry.startsWith('-');
    out.set(off ? entry.slice(1).trim() : entry, !off);
  }
  return out;
}
