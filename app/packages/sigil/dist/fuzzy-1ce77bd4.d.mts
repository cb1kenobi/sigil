interface FuzzyMatch {
  /**
   * Where each query character landed, ascending.
   *
   * Indices into the candidate's **code points** -- `[...candidate]` -- rather
   * than into its code units or its grapheme clusters. Code points are the unit
   * every fuzzy matcher uses and the one that cannot match half a surrogate
   * pair; clusters would be the wrong unit for matching, because a query of `e`
   * would then not match a decomposed `é`. What that costs is that an index may
   * name a combining mark rather than the base it sits on, which is what
   * `highlightRuns()` is for.
   */
  readonly matched: readonly number[];
  /** How good the match is. Higher is better; never negative, never `NaN`. */
  readonly score: number;
}
/**
 * Matches a query against a candidate as a subsequence, and scores it.
 *
 * Case insensitive, per code point. The query is taken exactly as it was typed
 * and is never trimmed or split: a space in it matches a space in the candidate,
 * so `db mig` finds `db migrate` and a query of one space ranks everything with
 * a space in it. Tokenizing would be a second grammar for a reader to hold, and
 * "the whole query is a subsequence" is the version nobody has to be told.
 *
 * An empty query matches everything with a score of nothing to say -- zero, and
 * no indices -- which is what makes an empty palette query the catalog rather
 * than a ranking of it.
 *
 * @param query - What was typed.
 * @param candidate - What to match it against.
 * @returns The match, or `undefined` when the query is not a subsequence.
 */
declare function fuzzyMatch(query: string, candidate: string): FuzzyMatch | undefined;
/** An item and how well it matched. */
interface Ranked<T> {
  /** The item. */
  readonly item: T;
  /** Its match. */
  readonly match: FuzzyMatch;
}
/**
 * Keeps the items a query matches, best first.
 *
 * The order is score descending, then the shorter candidate, then the order they
 * were given in. The length tie-break is the usual "shorter is better" and it
 * decides nothing but the order of two equally good matches; what it compares is
 * the string `key` returned, so an item whose candidate carries extra matchable
 * text -- a palette entry's aliases -- loses a tie to one that does not.
 *
 * An empty query returns the list **unsorted**, which is not an optimization: a
 * palette's catalog is already in an order somebody decided -- the nearest
 * context first, then alphabetically -- and every candidate scores zero, so the
 * length tie-break would put `db` ahead of `db migrate` and reorder a list
 * nobody had filtered.
 *
 * @param query - What was typed.
 * @param items - What to rank.
 * @param key - The string to match each item against.
 * @returns The matches, best first.
 */
declare function rankBy<T>(query: string, items: readonly T[], key: (item: T) => string): Ranked<T>[];
/** A run of text that is either part of the match or is not. */
interface HighlightRun {
  /** Whether this run matched. */
  readonly on: boolean;
  /** The text. */
  readonly text: string;
}
/**
 * Splits a label into the runs that matched and the runs that did not.
 *
 * Over **grapheme clusters** rather than code points, which is the other half of
 * the unit decision `FuzzyMatch.matched` records: a cluster is marked when any of
 * its code points matched, so a combining mark can never be separated from the
 * base it sits on. It has to be, because a `text` element holding a lone
 * combining mark measures zero columns and the grid refuses it a cell -- the mark
 * would simply not be drawn, and the highlight would have eaten a character.
 *
 * An index past the end is ignored rather than refused, so a label and a match
 * taken from a longer string -- which is what a palette does with the aliases it
 * ranks by and does not show -- highlights the part it can see.
 *
 * @param label - What is shown.
 * @param matched - Code point indices, as `fuzzyMatch()` reports them.
 * @returns The runs, in order, with no empty run among them.
 */
declare function highlightRuns(label: string, matched: readonly number[]): HighlightRun[];
export { FuzzyMatch as a, rankBy as i, Ranked as n, fuzzyMatch as o, highlightRuns as r, HighlightRun as t };