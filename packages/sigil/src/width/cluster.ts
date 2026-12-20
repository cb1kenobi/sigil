import { plainRanges } from './grapheme-classes.js';

/**
 * Finds the end of a grapheme cluster without asking `Intl.Segmenter`, for the
 * text where that can be known from a table, and says so when it cannot.
 *
 * The segmenter is what decides a cluster, and it costs about 1 us a call and
 * 40 ns a character, which is most of what measuring a line with a Korean name
 * in it costs. Text that is made of code points that never join anything has
 * no need of it: each is a cluster of its own. What joins is a short list --
 * a mark that extends the one before it, a joiner, a regional indicator waiting
 * for its pair -- and this knows all of it, and gives up on anything it does
 * not: a code point in no class here answers `-1`, and the caller hands the
 * whole string to the segmenter, which is what it did before.
 *
 * The classes, and the break rules each is read by (UAX #29):
 *
 * - **plain** -- a cluster of its own that joins nothing, either side: most
 *   letters, digits, punctuation and symbols, the CJK ideographs, kana, the
 *   precomposed Hangul syllables and the emoji. `grapheme-classes.ts` lists
 *   them, and it was measured against the segmenter rather than read from the
 *   Unicode data.
 * - **extend** -- attaches to whatever came before (GB9): the combining
 *   diacriticals, the variation selectors, the keycap, a skin tone and the tag
 *   characters.
 * - **joiner** -- also GB9, and what GB11 reads: a pictograph, any marks, a
 *   joiner and another pictograph are one cluster.
 * - **regional indicator** -- two make a flag and the third starts another
 *   (GB12 and GB13).
 *
 * Everything else -- a control, a format character, a mark this does not list,
 * a Hangul jamo, a lone surrogate, a script whose letters shape a cluster --
 * is the segmenter's.
 */

/** A code point this knows nothing about. */
const UNKNOWN = 0;
const PLAIN = 1;
const EXTEND = 2;
const JOINER = 3;
const INDICATOR = 4;

/** The first code point of the emoji planes' table, which holds `U+1F000` to `U+1FFFF`. */
const EMOJI_START = 0x1f000;

// built the first time something that is not ASCII is read, because a process
// that measures only ASCII never needs them
let bmp: Uint8Array | undefined;
let emoji: Uint8Array | undefined;

/** The ranges that are not in `plainRanges`, as `[start, end, class]`. */
const others = [
  [0x0300, 0x036f, EXTEND], // Combining Diacritical Marks
  [0x200d, 0x200d, JOINER],
  [0x20e3, 0x20e3, EXTEND], // the combining keycap
  [0xfe00, 0xfe0f, EXTEND], // variation selectors, VS16 among them
  [0x1f1e6, 0x1f1ff, INDICATOR],
  [0x1f3fb, 0x1f3ff, EXTEND], // the skin tones
] as const;

function build(): Uint8Array {
  const low = new Uint8Array(0x10000);
  const high = new Uint8Array(0x1000);
  // a range never crosses the end of the basic plane: no block searched does
  const put = (start: number, end: number, kind: number) => {
    if (start < 0x10000) {
      low.fill(kind, start, end + 1);
    } else {
      high.fill(kind, start - EMOJI_START, end - EMOJI_START + 1);
    }
  };
  for (let i = 0; i < plainRanges.length; i += 2) {
    put(plainRanges[i]!, plainRanges[i + 1]!, PLAIN);
  }
  for (const [start, end, kind] of others) {
    put(start, end, kind);
  }
  emoji = high;
  bmp = low;
  return low;
}

/** The emoji planes carry an escape of their own: `U+E0020` to `U+E007F` are tags, which extend. */
const TAGS_START = 0xe0020;
const TAGS_END = 0xe007f;

/**
 * One pictograph, which is what the first code point of a joined pair has to be.
 * It is the runtime's own property rather than a table of ours, for the reason
 * `isEmoji()` takes its tests from it: the segmenter reads the same one.
 */
const pictograph = /^\p{Extended_Pictographic}$/u;

/**
 * Reads the code point at an index.
 *
 * @param text - The text.
 * @param i - A code unit index inside it.
 * @returns `0` for a code point this does not know, otherwise its class in the
 * low three bits and its length in code units, 1 or 2, above them.
 */
function read(text: string, i: number): number {
  const unit = text.charCodeAt(i);

  if (unit < 0xd800 || unit > 0xdfff) {
    const kind = (bmp ?? build())[unit]!;
    return kind === UNKNOWN ? 0 : kind | 8;
  }

  if (unit < 0xdc00) {
    const low = text.charCodeAt(i + 1);
    if (low >= 0xdc00 && low <= 0xdfff) {
      const cp = ((unit - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
      if (cp >= EMOJI_START && cp < 0x20000) {
        if (emoji === undefined) {
          build();
        }
        const kind = emoji![cp - EMOJI_START]!;
        return kind === UNKNOWN ? 0 : kind | 16;
      }
      if (cp >= TAGS_START && cp <= TAGS_END) {
        return EXTEND | 16;
      }
    }
  }

  return 0;
}

/**
 * Whether the code point at an index is a pictograph.
 *
 * @param text - The text.
 * @param i - Where the code point starts.
 * @returns `true` for `Extended_Pictographic`.
 */
function isPictograph(text: string, i: number): boolean {
  return pictograph.test(String.fromCodePoint(text.codePointAt(i)!));
}

/**
 * Where the cluster that starts at an index ends.
 *
 * The same answer `Intl.Segmenter` gives, for every string this does not give
 * up on, and `test/width/cluster.test.ts` holds it to that over every sequence
 * of up to four code points drawn from one of each class, and a few thousand
 * longer ones.
 *
 * @param text - The text.
 * @param start - Where a cluster starts: the start of the text, or the end this returned last.
 * @returns The index one past the cluster, or `-1` when the cluster or what is
 * next to it holds a code point this does not know, which is the caller's cue to
 * give the whole string to the segmenter. It is not a statement about the
 * cluster: a break next to an unknown code point cannot be told from here.
 */
export function clusterEnd(text: string, start: number): number {
  const n = text.length;
  let next = read(text, start);
  if (next === 0) {
    return -1;
  }

  const first = next & 7;
  let end = start + (next >> 3);

  // a pair of regional indicators is a flag; the third is the start of another
  if (first === INDICATOR && end < n) {
    next = read(text, end);
    if (next === 0) {
      return -1;
    }
    if ((next & 7) === INDICATOR) {
      end += next >> 3;
    }
  }

  // where the pictograph this cluster is "a pictograph and then marks" starts,
  // or -1; and whether the last thing taken was the joiner after one (GB11)
  let base = first === PLAIN ? start : -1;
  let joined = false;

  while (end < n) {
    next = read(text, end);
    if (next === 0) {
      return -1;
    }

    const kind = next & 7;
    if (kind === EXTEND) {
      joined = false;
    } else if (kind === JOINER) {
      joined = base >= 0 && isPictograph(text, base);
      base = -1;
    } else if (kind === PLAIN && joined && isPictograph(text, end)) {
      base = end;
      joined = false;
    } else {
      return end;
    }
    end += next >> 3;
  }

  return end;
}
