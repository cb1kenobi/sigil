/**
 * The Damerau-Levenshtein distance between two strings, case folded.
 *
 * Optimal string alignment: an insertion, a deletion, a substitution or a
 * transposition of two **adjacent** characters each cost one. The transposition
 * is the whole reason this is not plain Levenshtein, and it is not a refinement
 * -- it is most of the feature. A transposition is two edits to Levenshtein, so
 * `verbsoe` is distance 2 from `verbose` there and 1 here, and every floor tight
 * enough to be safe refuses 2: measured, the same corpus and the same floor
 * answer 44 with the transposition priced at one and 17 without it.
 *
 * Over **code points** rather than code units, which is the unit
 * `FuzzyMatch.matched` already records: by code unit a surrogate pair is two
 * edits from nothing and an astral typo is twice as far from its candidate as it
 * should be.
 *
 * Unbounded on purpose. A bound is the obvious optimization and it buys nothing
 * here: a candidate list is a few dozen names of a dozen characters, which is
 * thousands of integer comparisons on a path that is already about to throw.
 *
 * @param a - One string.
 * @param b - The other.
 * @returns The distance, in edits.
 */
export declare function distance(a: string, b: string): number;
/** What a candidate is compared as, where that is not what it is typed as. */
export type SuggestKey = (candidate: string) => string;
/**
 * The nearest candidate by edit distance, or nothing where that is ambiguous.
 *
 * Two floors, and both were measured rather than chosen. The **rate** is
 * `limit()`. The other is that a suggestion has to have **something in common**
 * with what was typed: a distance at or past the shorter string's own length
 * means the two share nothing, which for a one-character string means the two
 * characters simply differ. That is the whole of what refuses `-x` for `-v`, and
 * short options are common enough that without it the feature is unusable.
 *
 * An **exact** match is allowed, and is reachable rather than dead: it is `--p`
 * against a declared `-p`, where the names agree and only the spelling differs.
 * A candidate whose own spelling equals what was typed cannot be in the list at
 * all, because the parse would have resolved it instead of failing.
 *
 * **A tie is no answer**, which is the "a wrong suggestion is worse than none"
 * rule applied to ambiguity: two candidates equally near is one right answer and
 * one wrong one, and choosing between them would choose by registration order --
 * which for a directory of command modules is whatever the file system felt
 * like, and which this repository refuses everywhere else.
 *
 * @param typed - What was typed.
 * @param candidates - What it could have been.
 * @param key - What to compare each of them as, applied to both sides.
 * @returns The candidate, as it is typed, or nothing.
 */
export declare function nearMiss(typed: string, candidates: readonly string[], key: SuggestKey): string | undefined;