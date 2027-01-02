/** The Unicode version the ranges below were generated from. */
export declare const unicodeVersion: string;
/**
 * The largest of a list of numbers, for a list of any length.
 *
 * `Math.max(...values)` puts every element on the call stack as an argument, so
 * past somewhere around a hundred thousand of them -- the figure moves with the
 * Node version, the platform and how deep the call already is -- it throws
 * `RangeError: Maximum call stack size exceeded` instead of answering. That is
 * a limit on the *caller's data*: a line chart of a long series, a table of many
 * rows, a box with many children. So anywhere the list is as long as somebody's
 * data, it is measured with this rather than spread. See "A largest or a
 * smallest over data is `maxOf()` or `minOf()`" in `src/components/AGENTS.md`.
 *
 * The answer is `Math.max(floor, ...values)` exactly, because it is that same
 * function asked one element at a time, and `Math.max` is associative and
 * commutative over every number including the odd ones: a `NaN` anywhere is
 * `NaN`, `-0` against `0` is `0`, and nothing at all is the `floor`, which
 * defaults to `-Infinity` because that is what `Math.max()` of nothing is.
 *
 * Published from `@ttylabs/sigil/width`, where measuring is, and a component
 * imports it from there beside `stringWidth()` -- so an ejected copy reaches it
 * through a subpath it already imports. What is not a component imports this
 * module, so the layout engine does not take the width module on to ask it.
 *
 * @param values - The numbers.
 * @param floor - What is answered when nothing is larger. Defaults to `-Infinity`.
 * @returns The largest.
 */
export declare function maxOf(values: Iterable<number>, floor?: number): number;
/**
 * The smallest of a list of numbers, for a list of any length: `maxOf()` the
 * other way up, and exactly `Math.min(ceiling, ...values)`.
 *
 * @param values - The numbers.
 * @param ceiling - What is answered when nothing is smaller. Defaults to `Infinity`.
 * @returns The smallest.
 */
export declare function minOf(values: Iterable<number>, ceiling?: number): number;
/**
 * How many columns a string occupies in a terminal.
 *
 * Three things make this more than `str.length`:
 *
 * - Escape sequences occupy nothing, so they are stripped first.
 * - A character is not a column. `Intl.Segmenter` splits the text into grapheme
 *   clusters -- one family emoji is eleven code units, one flag is four, and
 *   each is one cluster the terminal draws once.
 * - A cluster is not a column either. An East Asian character takes two, and so
 *   does anything drawn as an emoji.
 *
 * Measure one line at a time: a tab and a newline have an effect rather than a
 * width, and both count zero here.
 *
 * @param str - The string to measure.
 * @returns The number of columns.
 */
export declare function stringWidth(str: string): number;
/**
 * Splits a string into grapheme clusters -- what a reader would call a
 * character, and what a terminal draws as one.
 *
 * This is what keeps a wrap from cutting a flag in half.
 *
 * It knows nothing about escape sequences, and it is not a way to walk styled
 * text: the clusters of `ESC[31ma` include `[`, `3`, `1`, and `m`, which are not
 * characters anything draws. Text with sequences in it has to have them split
 * out first -- which is the wrapper's job, because it needs them kept and put
 * back, not removed.
 *
 * Plain ASCII is split by code unit without a segmenter, because that is what
 * the segmenter would say about it -- see `asciiOnly` -- and building the
 * first one in a process is what loads ICU. So is a string of one code unit,
 * whatever it is: there is nothing for a break rule to join it to, so it is one
 * cluster by construction rather than by anything known about the character.
 * That is every cell of a border, which a frame paints one call at a time.
 * Anything else is segmented, and the segmenter is built the first time
 * something is.
 *
 * @param str - The string to split.
 * @returns The clusters, in order.
 */
export declare function graphemes(str: string): string[];
/**
 * How many columns one grapheme cluster occupies.
 *
 * There are two rules, and which one applies is the whole of it.
 *
 * An emoji cluster is two columns however many characters it is made of. That
 * is the one case where a cluster is not the sum of its parts: a four-person
 * family is four emoji and three joiners, and a terminal draws one glyph two
 * columns wide.
 *
 * Everything else is the sum. A cluster is a base plus what attaches to it, and
 * what attaches is usually invisible -- a combining accent, a virama, a
 * joiner -- so the sum is usually just the base. It is not always: a Devanagari
 * vowel sign is a spacing mark, and a terminal advances the cursor for it, so
 * `का` is two columns rather than one. Summing is also what gets a
 * cluster right when the base is *not* first, which happens with the Arabic and
 * Indic characters that prefix one.
 *
 * @param cluster - One cluster, as `graphemes()` splits it. A string of more
 * than one cluster is not measured as any one of them: the rules read the whole
 * string, so `'ab'` comes out as 2 and a joiner and pictograph anywhere in it
 * make it an emoji. Split first.
 * @returns The number of columns.
 */
export declare function graphemeWidth(cluster: string): number;
/**
 * How many columns one code point occupies on its own.
 *
 * Callers measuring text want `stringWidth()`; this is the lookup underneath
 * it, and it knows nothing about the cluster a code point may belong to.
 *
 * @param codePoint - The code point to measure.
 * @returns 0, 1, or 2.
 */
export declare function charWidth(codePoint: number): number;