import { strip } from '../ansi/strip.js';
import { clusterEnd } from './cluster.js';
import { wideRanges } from './east-asian-width.js';
import { segment } from './segment.js';

export { unicodeVersion } from './east-asian-width.js';

// the widest of a list of measurements without spreading it, which a long enough
// list cannot survive -- published here so that an ejected component measures
// with this one rather than a copy
export { maxOf, minOf } from '../util/extent.js';

/**
 * Characters that print nothing and move the cursor nowhere.
 *
 * - `Mn` and `Me` are the marks that draw on top of the character before them:
 *   a combining acute, a variation selector, an enclosing keycap.
 * - `Cf` is the format characters -- the zero width space, the joiner, the
 *   bidi controls, the byte order mark.
 * - `Cc` is the C0 and C1 controls. A tab and a newline are in here, which is
 *   deliberate: neither has a width, they have an effect, and resolving that
 *   effect means knowing where on the line they are. Expand tabs and split
 *   lines before measuring.
 * - `Default_Ignorable_Code_Point` catches the rest, including the Hangul
 *   fillers and the tag characters, which fall into none of the categories
 *   above.
 *
 * These come from the runtime's own Unicode tables rather than from the
 * generated one next door, which is only needed for East Asian Width -- the one
 * property ECMAScript has no escape for.
 */
const zeroWidth = /^[\p{Mn}\p{Me}\p{Cf}\p{Cc}\p{Default_Ignorable_Code_Point}]$/u;

/**
 * A character that a terminal draws as an emoji by default, and therefore two
 * columns wide whatever its East Asian Width says.
 */
const emojiPresentation = /^\p{Emoji_Presentation}$/u;

/**
 * A character that can be drawn as an emoji when asked to be -- which the
 * presentation selector is what asks. It is a wider set than the one above and
 * includes the ASCII digits, `#`, and `*`, which is what makes a keycap
 * sequence two columns.
 */
const emoji = /^\p{Emoji}$/u;

/**
 * A character a skin tone can modify. Every one of them is also `Emoji`, and
 * some are text by default -- `☝`, `✌`, `🕵` -- which a following tone turns
 * into an emoji the way the presentation selector does. A digit, `#` and `*`
 * are `Emoji` and are not in here, so a tone after one is a swatch beside it.
 */
const emojiModifierBase = /^\p{Emoji_Modifier_Base}$/u;

/** The five skin tones, U+1F3FB to U+1F3FF. */
const emojiModifier = /^\p{Emoji_Modifier}$/u;

/**
 * A zero width joiner and the pictograph after it. The segmenter keeps a
 * pictograph after a joiner in the same cluster only when a pictograph, and
 * nothing but extending marks, came before that joiner (rule GB11), so finding
 * this pair inside one cluster means the joiner joined two pictographs. The
 * first of them is usually the cluster's first code point, but not always: a
 * prepended character (GB9b), such as `U+0600`, can come ahead of it.
 *
 * The joiner is an escape, `\u{200D}`, because the raw character is invisible:
 * the pattern would read as any pictograph at all.
 */
const joinedPictograph = /\u{200D}\p{Extended_Pictographic}/u;

/**
 * The Hangul jamo that draw inside the syllable they belong to: the medial
 * vowels and final consonants, in both the original block and Extended-B. A
 * leading consonant is Wide and carries the syllable's two columns; these add
 * nothing to it.
 *
 * They are not in any of the zero-width categories above and there is no
 * property escape that selects them -- their Grapheme_Cluster_Break value is
 * what says so, and ECMAScript exposes no such escape -- so they are listed.
 * This is the same special case every `wcwidth` carries.
 */
const hangulZeroWidth = [
  [0x1160, 0x11ff], // Hangul Jamo: medial vowels and final consonants
  [0xd7b0, 0xd7ff], // Hangul Jamo Extended-B: the same two, and unassigned tail
] as const;

/**
 * Printable ASCII and nothing else -- `U+0020` to `U+007E`: no control, no tab,
 * no `ESC`, no `DEL`.
 *
 * That is the one set where every code unit is a grapheme cluster of its own and
 * one column wide, so neither segmenting nor measuring it can say anything that
 * `str.split('')` and `str.length` do not already say. No grapheme break rule
 * joins two of these -- `CR LF` is the only pair in ASCII that does, and both
 * are controls -- and none of them is an emoji or wide. Everything else goes to
 * the full path rather than being reasoned about: a control has an effect rather
 * than a width, `ESC` opens a sequence, and a printable character followed by a
 * combining mark is one cluster with it.
 *
 * It is the one definition of plain text in this module, and both
 * `stringWidth()` and `graphemes()` ask it, so the width and the clusters cannot
 * disagree about which strings skip the segmenter. Skipping it is the point:
 * building the first `Intl.Segmenter` in a process loads ICU.
 */
const asciiOnly = /^[\x20-\x7E]*$/;

/** The emoji presentation selector, which asks for an emoji rendering. */
const VS16 = 0xfe0f;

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
export function stringWidth(str: string): number {
  if (asciiOnly.test(str)) {
    // the overwhelmingly common case, and no segmentation can change it
    return str.length;
  }

  // text with colour in it is read as it is, without a regular expression to take
  // the sequences out first, when it holds nothing a sequence could change the
  // meaning of -- see `measure()`
  let measured = measure(str);
  if (measured >= 0) {
    return measured;
  }

  const text = strip(str);
  if (asciiOnly.test(text)) {
    return text.length;
  }

  if (text !== str) {
    measured = measure(text);
    if (measured >= 0) {
      return measured;
    }
  }

  let width = 0;
  for (const cluster of segment(text)) {
    width += graphemeWidth(cluster);
  }
  return width;
}

/**
 * Whether a code unit is printable ASCII.
 *
 * @param unit - What `charCodeAt()` answered.
 * @returns `true` for `U+0020` to `U+007E`.
 */
function isPlain(unit: number): boolean {
  return unit >= 0x20 && unit < 0x7f;
}

/**
 * Where a complete CSI sequence that starts at an index ends -- `ESC [`,
 * parameters, intermediates and a final byte, which is every SGR -- or `-1`.
 *
 * It is the first alternative of `strip()`'s grammar that starts with `ESC [`,
 * for the case where it is whole. A sequence that runs off the end of the string,
 * or has a byte in it that is not a parameter, an intermediate or a final, is
 * `-1` and left to `strip()`, which reads those the terminal's way.
 *
 * @param text - The text.
 * @param i - The index of an `ESC`.
 * @returns The index one past the final byte, or `-1`.
 */
function csiEnd(text: string, i: number): number {
  if (text.charCodeAt(i + 1) !== 0x5b) {
    return -1;
  }

  let j = i + 2;
  let unit = text.charCodeAt(j);
  while (unit >= 0x30 && unit <= 0x3f) {
    unit = text.charCodeAt(++j);
  }
  while (unit >= 0x20 && unit <= 0x2f) {
    unit = text.charCodeAt(++j);
  }
  return unit >= 0x40 && unit <= 0x7e ? j + 1 : -1;
}

/**
 * Measures text without the segmenter, when `clusterEnd()` can find its
 * clusters: it adds each cluster's width as `stringWidth()` does, and gives up
 * with `-1` the moment a code point is one it does not know.
 *
 * A printable ASCII character followed by another, or by the end, is a cluster
 * of one column without asking anything, so a line of text with a few names in
 * it spends its time on the names.
 *
 * A complete CSI sequence is skipped where it stands, which is what `strip()`
 * would do to it, so that coloured text is read once rather than stripped and
 * then read. It is taken only between printable ASCII, and the end: the clusters
 * of the stripped text are what is measured, and a sequence between a base and a
 * combining mark, or inside a joined emoji, has to be gone before they are
 * found. Anything else beside one -- a code point that is not ASCII, any other
 * kind of sequence -- is `-1`, and `stringWidth()` strips and tries again.
 *
 * @param text - The text.
 * @returns The width, or `-1` for text that has to be stripped, or split by the segmenter.
 */
function measure(text: string): number {
  const n = text.length;
  let width = 0;
  let i = 0;

  while (i < n) {
    const unit = text.charCodeAt(i);
    if (isPlain(unit)) {
      const after = text.charCodeAt(i + 1);
      // an `ESC` is checked when it is reached: it is taken only if what follows it is plain too
      if (i + 1 === n || isPlain(after) || after === 0x1b) {
        width++;
        i++;
        continue;
      }
    } else if (unit === 0x1b) {
      i = csiEnd(text, i);
      if (i < 0) {
        return -1;
      }
      const after = text.charCodeAt(i);
      if (i < n && !isPlain(after) && after !== 0x1b) {
        return -1;
      }
      continue;
    }

    const end = clusterEnd(text, i);
    if (end < 0) {
      return -1;
    }

    if (end - i === 1) {
      width += unitWidth(unit);
    } else if (end - i === 2 && unit >= 0xd800 && unit <= 0xdbff) {
      width += codePointWidth(text.codePointAt(i)!);
    } else {
      width += clusterWidth(text.slice(i, end));
    }
    i = end;
  }

  return width;
}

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
export function graphemes(str: string): string[] {
  if (str.length === 1) {
    // one code unit is one cluster, and a border is painted a cell at a time
    return [str];
  }
  return asciiOnly.test(str) ? str.split('') : (split(str) ?? segment(str));
}

/**
 * Splits text without the segmenter, when `clusterEnd()` can find its clusters.
 *
 * @param str - The string to split.
 * @returns The clusters, or `undefined` for text the segmenter has to split.
 */
function split(str: string): string[] | undefined {
  const n = str.length;
  const clusters: string[] = [];
  let i = 0;

  while (i < n) {
    if (isPlain(str.charCodeAt(i)) && (i + 1 === n || isPlain(str.charCodeAt(i + 1)))) {
      clusters.push(str[i]!);
      i++;
      continue;
    }

    const end = clusterEnd(str, i);
    if (end < 0) {
      return undefined;
    }
    clusters.push(str.slice(i, end));
    i = end;
  }

  return clusters;
}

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
export function graphemeWidth(cluster: string): number {
  return cluster.length === 1 ? unitWidth(cluster.charCodeAt(0)) : clusterWidth(cluster);
}

// what `clusterWidth()` answered for a cluster of one code unit, plus one, so
// that zero is "not asked yet" -- and for one astral code point, by its value
let unitWidths: Uint8Array | undefined;
const codePointWidths = new Map<number, number>();

/**
 * The width of a cluster of one code unit, remembered.
 *
 * The answer is a pure function of the code unit, and nothing about it is worth
 * working out twice: this is every character of every line that is not ASCII,
 * and the regular expressions behind it cost more than the lookup.
 *
 * @param unit - The code unit.
 * @returns Its width as `clusterWidth()` says it.
 */
function unitWidth(unit: number): number {
  // printable ASCII is one column, and all-ASCII help asks for it without needing the memory
  if (isPlain(unit)) {
    return 1;
  }
  unitWidths ??= new Uint8Array(0x10000);
  const known = unitWidths[unit]!;
  if (known !== 0) {
    return known - 1;
  }
  const width = clusterWidth(String.fromCharCode(unit));
  unitWidths[unit] = width + 1;
  return width;
}

/**
 * The width of a cluster of one astral code point, remembered.
 *
 * @param codePoint - The code point.
 * @returns Its width as `clusterWidth()` says it.
 */
function codePointWidth(codePoint: number): number {
  let width = codePointWidths.get(codePoint);
  if (width === undefined) {
    width = clusterWidth(String.fromCodePoint(codePoint));
    codePointWidths.set(codePoint, width);
  }
  return width;
}

/**
 * Works out the width of one cluster, with nothing remembered.
 *
 * @param cluster - One cluster.
 * @returns The number of columns.
 */
function clusterWidth(cluster: string): number {
  const first = cluster.codePointAt(0);

  if (first === undefined) {
    return 0;
  }

  if (isEmoji(cluster, first)) {
    return 2;
  }

  let width = 0;
  for (const char of cluster) {
    width += charWidth(char.codePointAt(0)!);
  }
  return width;
}

/**
 * Whether a cluster is drawn as a single emoji glyph, which is two columns.
 *
 * Either the base is a character that is an emoji on its own -- and then
 * whatever follows it is a joiner, a skin tone, another emoji joined to it, or a
 * mark, none of which add a column -- or it is a text-default character that
 * something in the cluster turns into one. Three things do:
 *
 * - The presentation selector, immediately after a base that can be an emoji.
 * - A skin tone, immediately after a base a tone can modify: `U+261D U+1F3FD`
 *   is a fully-qualified emoji with no selector in it.
 * - A joiner followed by a pictograph, after a pictograph. This is the
 *   unqualified form, such as the rainbow flag `U+1F3F3 U+200D U+1F308` or the
 *   heart on fire `U+2764 U+200D U+1F525` without their selectors. Terminals
 *   disagree about it -- some advance one column and some two, which
 *   `src/width/AGENTS.md` names -- and two is chosen because it is the width of
 *   the fully-qualified form of the same sequence, and what the terminals that
 *   widen a joined cluster give.
 *
 * The selector and the tone have to come immediately after the base to be
 * about the base, which is what `U+00A9 U+0301 U+FE0F` is not: a copyright sign
 * with an accent on it, followed by a selector that selects nothing. A tone
 * after something it cannot modify -- a digit, a letter, `™` -- is a swatch
 * drawn beside it, so that cluster is the sum unless a joined pictograph
 * follows. A joiner that joins nothing -- `©` and a trailing joiner -- leaves
 * the pictograph as text.
 *
 * @param cluster - The cluster to test.
 * @param first - Its first code point.
 * @returns `true` when the cluster is one emoji.
 */
function isEmoji(cluster: string, first: number): boolean {
  const base = String.fromCodePoint(first);

  if (emojiPresentation.test(base)) {
    return true;
  }

  const next = cluster.codePointAt(base.length);

  // a single code point, which is most clusters that are not ASCII
  if (next === undefined) {
    return false;
  }

  if (next === VS16 && emoji.test(base)) {
    return true;
  }

  if (emojiModifier.test(String.fromCodePoint(next)) && emojiModifierBase.test(base)) {
    return true;
  }

  return joinedPictograph.test(cluster);
}

/**
 * How many columns one code point occupies on its own.
 *
 * Callers measuring text want `stringWidth()`; this is the lookup underneath
 * it, and it knows nothing about the cluster a code point may belong to.
 *
 * @param codePoint - The code point to measure.
 * @returns 0, 1, or 2.
 */
export function charWidth(codePoint: number): number {
  // ASCII first: it is most of every string a CLI prints
  if (codePoint >= 0x20 && codePoint < 0x7f) {
    return 1;
  }

  const char = String.fromCodePoint(codePoint);

  if (zeroWidth.test(char)) {
    return 0;
  }

  for (const [start, end] of hangulZeroWidth) {
    if (codePoint >= start && codePoint <= end) {
      return 0;
    }
  }

  if (emojiPresentation.test(char) || isWide(codePoint)) {
    return 2;
  }

  return 1;
}

/**
 * Whether a code point's East Asian Width is Wide or Fullwidth, by binary
 * search over the generated ranges.
 *
 * @param codePoint - The code point to look up.
 * @returns `true` when it occupies two columns.
 */
function isWide(codePoint: number): boolean {
  let low = 0;
  let high = wideRanges.length / 2 - 1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const start = wideRanges[mid * 2]!;
    const end = wideRanges[mid * 2 + 1]!;

    if (codePoint < start) {
      high = mid - 1;
    } else if (codePoint > end) {
      low = mid + 1;
    } else {
      return true;
    }
  }

  return false;
}
