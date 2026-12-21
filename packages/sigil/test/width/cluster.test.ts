import { strip } from '../../src/ansi/strip.js';
import { clusterEnd } from '../../src/width/cluster.js';
import { plainRanges } from '../../src/width/grapheme-classes.js';
import { charWidth, graphemes, graphemeWidth, stringWidth } from '../../src/width/index.js';
import { segment } from '../../src/width/segment.js';
import { describe, expect, it } from 'vitest';

/**
 * SIG-1335: a string is measured and split without the segmenter when every code
 * point in it is one `cluster.ts` has a class for, and the two have to agree.
 *
 * Nothing here times anything. The fast path is correct when it is the segmenter's
 * answer, so each test reads the segmenter on the same string, and the one thing a
 * fast path can do wrong -- answer where it should have given up -- is held by the
 * same comparison: a string with a code point the table does not know must come
 * back `undefined`.
 */

// named, because the formatter turns a `\u` escape into the character itself
const chr = (...points: number[]) => String.fromCodePoint(...points);

/** The code points this module has a class for besides the plain ones. */
const classed = [
  [0x0300, 0x036f], // Combining Diacritical Marks
  [0x200d, 0x200d], // the joiner
  [0x20e3, 0x20e3], // the combining keycap
  [0xfe00, 0xfe0f], // variation selectors
  [0x1f1e6, 0x1f1ff], // regional indicators
  [0x1f3fb, 0x1f3ff], // skin tones
  [0xe0020, 0xe007f], // tags
] as const;

/**
 * The clusters of a string by `clusterEnd()` alone, with none of the shortcuts
 * in `graphemes()` -- not even for printable ASCII -- or `undefined` when it
 * gave up.
 */
function walk(text: string): string[] | undefined {
  const out: string[] = [];
  for (let i = 0; i < text.length;) {
    const end = clusterEnd(text, i);
    if (end < 0) {
      return undefined;
    }
    expect(end).toBeGreaterThan(i);
    out.push(text.slice(i, end));
    i = end;
  }
  return out;
}

/** What `stringWidth()` is without the fast path: the segmenter, and each cluster measured by the rules. */
function fullWidth(str: string): number {
  let width = 0;
  for (const cluster of segment(strip(str))) {
    const points = [...cluster];
    width += points.length === 1 ? charWidth(points[0]!.codePointAt(0)!) : graphemeWidth(cluster);
  }
  return width;
}

function expectWalk(text: string): void {
  // compared by hand first, and handed to `expect` only when the two differ: the
  // walks below ask this over a hundred thousand times, and a deep equality and a
  // message for each was most of what made one of them time out on a Windows runner
  const walked = walk(text);
  const segmented = segment(text);
  if (
    !walked ||
    walked.length !== segmented.length ||
    walked.some((part, i) => part !== segmented[i])
  ) {
    expect(walked, JSON.stringify(text)).toEqual(segmented);
  }
}

describe('the cluster table (SIG-1335)', () => {
  it('should be a cluster of its own, joining nothing either side, for every plain code point', () => {
    let checked = 0;
    for (let i = 0; i < plainRanges.length; i += 2) {
      for (let point = plainRanges[i]!; point <= plainRanges[i + 1]!; point++) {
        const char = chr(point);
        // the code point alone, twice, and between two others -- which is
        // what finds one that attaches to a neighbour or that attaches one
        expect(segment(`a${char}${char}a`), point.toString(16)).toHaveLength(4);
        expect(walk(`a${char}${char}a`), point.toString(16)).toEqual(['a', char, char, 'a']);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50_000);
  });

  it('should hold no surrogate, no control and no format character', () => {
    for (let i = 0; i < plainRanges.length; i += 2) {
      expect(plainRanges[i]).toBeGreaterThanOrEqual(0x20);
      expect(plainRanges[i + 1]! < 0xd800 || plainRanges[i]! > 0xdfff).toBe(true);
    }
    // a delete, a soft hyphen, a zero width space, a non-joiner and a line separator
    for (const char of [chr(0x7f), chr(0xad), chr(0x200b), chr(0x200c), chr(0x2028)]) {
      expect(walk(char), JSON.stringify(char)).toBeUndefined();
    }
  });

  it('should give the segmenter its answer for every other class, alone and beside others', () => {
    for (const [start, end] of classed) {
      for (let point = start; point <= end; point++) {
        const char = chr(point);
        for (const text of [
          char,
          `a${char}`,
          `${char}a`,
          `${char}${char}`,
          `${char}${chr(0x301)}`,
          `${chr(0x1f600)}${char}${chr(0x1f600)}`,
          `${chr(0x1f600)}${chr(0x200d)}${char}`,
        ]) {
          expectWalk(text);
        }
      }
    }
  });
});

describe('clusterEnd()', () => {
  // one of every kind of thing it distinguishes, and a pair of regional
  // indicators to make a flag from
  const alphabet = [
    'a', // printable ASCII
    '1', // an emoji that is not a pictograph
    chr(0xa9), // a pictograph that is a text-default BMP character
    chr(0xe9), // a Latin letter
    '日', // wide
    '한', // a precomposed Hangul syllable
    chr(0x1f600), // a pictograph
    chr(0x1f468), // another one, which a joiner joins
    chr(0x301), // a combining mark
    chr(0xfe0f), // the emoji selector
    chr(0x20e3), // the keycap
    chr(0x1f3fd), // a skin tone
    chr(0xe0067), // a tag
    chr(0x200d), // the joiner
    chr(0x1f1ef), // a regional indicator
    chr(0x1f1f5), // another
  ];

  function* sequences(length: number): Generator<string> {
    const indexes = Array.from({ length }, () => 0);
    for (;;) {
      yield indexes.map((i) => alphabet[i]).join('');
      let at = length - 1;
      while (at >= 0 && ++indexes[at]! === alphabet.length) {
        indexes[at--] = 0;
      }
      if (at < 0) {
        return;
      }
    }
  }

  it('should find the segmenter clusters in every sequence of up to four of them', () => {
    let count = 0;
    for (const length of [1, 2, 3, 4]) {
      for (const text of sequences(length)) {
        expectWalk(text);
        count++;
      }
    }
    expect(count).toBe(16 + 16 ** 2 + 16 ** 3 + 16 ** 4);
  });

  // a joiner reads what came before it and what is after it, and a flag reads
  // how many indicators there have been, so the long ones are drawn from the
  // pieces those rules are made of -- one test per piece they open with, so that
  // each is a seventh of the work under the per-test timeout
  const pieces = [chr(0x1f468), chr(0xa9), '1', chr(0x200d), chr(0x301), chr(0xfe0f), chr(0x1f1ef)];
  it.each(pieces.map((piece) => [piece.codePointAt(0)!.toString(16), piece]))(
    'should find the segmenter clusters in the longer sequences that matter, opening with U+%s',
    (_, first) => {
      let count = 0;
      const walkAll = (prefix: string, depth: number) => {
        expectWalk(prefix);
        count++;
        if (depth === 0) {
          return;
        }
        for (const piece of pieces) {
          walkAll(prefix + piece, depth - 1);
        }
      };
      walkAll(first, 5);
      expect(count).toBe(1 + 7 + 7 ** 2 + 7 ** 3 + 7 ** 4 + 7 ** 5);
    }
  );

  it('should find the segmenter clusters in seeded random mixtures', () => {
    let seed = 1335;
    const next = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const points: number[] = [];
    for (let i = 0; i < plainRanges.length; i += 2) {
      points.push(plainRanges[i]!, plainRanges[i + 1]!);
    }
    for (const [start, end] of classed) {
      points.push(start, end);
    }

    for (let n = 0; n < 4000; n++) {
      let text = '';
      for (let length = Math.floor(next() * 12); length > 0; length--) {
        const range = Math.floor(next() * (points.length / 2)) * 2;
        const low = points[range]!;
        text += chr(low + Math.floor(next() * (points[range + 1]! - low + 1)));
      }
      expectWalk(text);
    }
  });

  it('should give up on a string holding a code point it has no class for, wherever it is', () => {
    const unknown = [
      chr(0x09), // a tab: a control
      chr(0x0a),
      chr(0xad), // a soft hyphen: a format character
      chr(0x200c), // a zero width non-joiner, which extends
      chr(0x600), // a prepended mark
      chr(0x93e), // a spacing mark
      chr(0x94d), // a virama
      chr(0x1100), // a Hangul leading jamo
      chr(0x1161), // a Hangul vowel jamo
      chr(0x3099), // a combining kana mark
      chr(0xff9e), // a halfwidth one
      chr(0x1f1e5), // beside the indicators, and not one
      chr(0xd800), // half a pair
      chr(0xdc00),
      chr(0x20bb7), // an ideograph the table leaves out
    ];
    const known = ['a', '日', chr(0x301), chr(0x1f468), chr(0x200d), chr(0x1f1ef)];

    for (const one of unknown) {
      expect(walk(one), `${one.codePointAt(0)!.toString(16)}`).toBeUndefined();
      for (const other of known) {
        // the cluster before it is not trusted either: the unknown may have joined it
        expect(clusterEnd(`${other}${one}`, 0), JSON.stringify(`${other}${one}`)).toBe(-1);
        for (const text of [`${one}${other}`, `${other}${one}`, `${other}${one}${other}`]) {
          expect(walk(text), JSON.stringify(text)).toBeUndefined();
        }
      }
    }
  });

  it('should join a joiner to a pictograph only when a pictograph came before it', () => {
    const fire = chr(0x1f525);
    // a pictograph, a joiner, a pictograph: one cluster
    expect(walk(`${chr(0x2764)}${chr(0x200d)}${fire}`)).toEqual([
      `${chr(0x2764)}${chr(0x200d)}${fire}`,
    ]);
    // marks between the first and the joiner do not stop it
    expect(walk(`${chr(0x1f468)}${chr(0x1f3fd)}${chr(0x200d)}${fire}`)).toHaveLength(1);
    // a digit is not a pictograph, so the joiner joins nothing after it
    expect(walk(`1${chr(0x200d)}${fire}`)).toEqual([`1${chr(0x200d)}`, fire]);
    // and a mark after the joiner takes it out of reach of the next one
    expect(walk(`${chr(0x1f468)}${chr(0x200d)}${chr(0x301)}${fire}`)).toHaveLength(2);
    // two flags, and a third indicator that starts a third
    const jp = chr(0x1f1ef, 0x1f1f5);
    expect(walk(`${jp}${jp}${chr(0x1f1ef)}`)).toEqual([jp, jp, chr(0x1f1ef)]);
  });
});

describe('the strings that skip the segmenter (SIG-1335)', () => {
  const corpus = [
    '日本語のテキスト',
    '한국어 한글',
    'Zoë, café, naïve, Ångström, ß',
    `cafe${chr(0x301)} and e${chr(0x301)}${chr(0x301)}`,
    `${chr(0x301)}leading mark`,
    `${chr(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467, 0x200d, 0x1f466)} family`,
    `${chr(0x1f469, 0x1f3fd, 0x200d, 0x1f4bb)} fixed it`,
    `${chr(0x1f1ef, 0x1f1f5, 0x1f1fa, 0x1f1f8, 0x1f1e9, 0x1f1ea)} flags`,
    `1${chr(0xfe0f, 0x20e3)} keycap`,
    `${chr(0x2764, 0xfe0f)} and ${chr(0x2600, 0xfe0f)} stay, ${chr(0x2764)} and ${chr(0x2600)} are text`,
    `${chr(0x2764, 0x200d, 0x1f525)} unqualified`,
    `${chr(0x1f3f4, 0xe0067, 0xe0062, 0xe0065, 0xe006e, 0xe0067, 0xe007f)} tagged`,
    `${chr(0x1f44d, 0x1f3fd)} approved`,
    `${chr(0xa9, 0x200d)} nothing to join`,
    `box ${'─'.repeat(5)} ${chr(0x2800)} ${chr(0x2603)} ${chr(0x20ac)} ${chr(0x2192)}`,
    `${chr(0x1b)}[31m日本${chr(0x1b)}[39m red`,
    `${chr(0x1b)}]8;;https://example.com${chr(0x1b)}\\日本${chr(0x1b)}]8;;${chr(0x1b)}\\`,
    'tab\tseparated 日本',
    'का हिन्दी',
    'half \ud800 a pair',
    `${chr(0x600)}1 prefixed`,
    chr(0x20bb7),
    '',
    ' ',
  ];

  it('should measure every string as the segmenter and the rules do', () => {
    for (const str of corpus) {
      expect(stringWidth(str), JSON.stringify(str)).toBe(fullWidth(str));
    }
  });

  it('should split every string as the segmenter does', () => {
    for (const str of corpus) {
      expect(graphemes(str), JSON.stringify(str)).toEqual(segment(str));
    }
  });

  it('should measure a cluster of one code unit as charWidth() does, for every code unit', () => {
    for (let unit = 0; unit < 0x10000; unit++) {
      expect(graphemeWidth(String.fromCharCode(unit)), unit.toString(16)).toBe(charWidth(unit));
    }
    // and asked twice, which is the one that comes out of the memory
    for (let unit = 0; unit < 0x10000; unit += 7) {
      expect(graphemeWidth(String.fromCharCode(unit)), unit.toString(16)).toBe(charWidth(unit));
    }
  });

  it('should measure a single astral code point as charWidth() does, asked twice', () => {
    for (const point of [0x1f600, 0x1f468, 0x1f3fd, 0x1f1ef, 0x20bb7, 0xe0067, 0x10000, 0x1fffd]) {
      const char = chr(point);
      expect(stringWidth(char), point.toString(16)).toBe(charWidth(point));
      expect(stringWidth(`${char}a`), point.toString(16)).toBe(charWidth(point) + 1);
      expect(stringWidth(char), point.toString(16)).toBe(charWidth(point));
    }
  });
});

describe('coloured text, read without being stripped first (SIG-1335)', () => {
  const ESC = chr(0x1b);
  const pieces = [
    'a',
    'word ',
    ' ',
    '日本',
    '한',
    '1',
    chr(0xfe0f),
    chr(0x20e3),
    chr(0x301),
    chr(0x1f468),
    chr(0x200d),
    chr(0x1f1ef),
    chr(0x1f1f5),
    chr(0x9b), // a C1 introducer
    chr(0x07),
    `${ESC}[31m`,
    `${ESC}[0m`,
    `${ESC}[1;38;2;255;100;0m`,
    `${ESC}[38:2::1:2:3m`,
    `${ESC}[?25l`,
    `${ESC}[2 q`, // an intermediate before the final
    `${ESC}[2K`,
    `${ESC}[`, // none of them whole
    `${ESC}[31`,
    `${ESC}[3 1m`, // a parameter after an intermediate
    `${ESC}[1${chr(0x1)}m`, // a control inside
    `${ESC}[1${chr(0xe9)}m`, // a letter that is not a final
    `${ESC}]8;;https://x.test${chr(0x07)}`,
    `${ESC}]8;;${ESC}\\`,
    `${ESC}M`,
    ESC,
  ];

  it('should measure every mixture as the stripped text is measured', () => {
    let seed = 7;
    const next = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    for (let n = 0; n < 6000; n++) {
      let text = '';
      for (let length = Math.floor(next() * 9); length > 0; length--) {
        text += pieces[Math.floor(next() * pieces.length)];
      }
      expect(stringWidth(text), JSON.stringify(text)).toBe(fullWidth(text));
    }
  });

  it('should not let a sequence stand between a base and what attaches to it', () => {
    // taken out, each of these is one cluster, which is what is measured
    for (const text of [
      `e${ESC}[31m${chr(0x301)}`,
      `${chr(0x1f468)}${ESC}[0m${chr(0x1f3fd)}`,
      `${chr(0x1f468)}${chr(0x200d)}${ESC}[0m${chr(0x1f469)}`,
      `${chr(0x1f1ef)}${ESC}[0m${chr(0x1f1f5)}`,
      `a${ESC}[0m${ESC}[1m${chr(0xfe0f)}`,
      `1${ESC}[0m${chr(0xfe0f)}${chr(0x20e3)}`,
      `#${ESC}[1m${chr(0xfe0f)}`,
    ]) {
      expect(stringWidth(text), JSON.stringify(text)).toBe(fullWidth(text));
    }
    expect(stringWidth(`${chr(0x1f1ef)}${ESC}[0m${chr(0x1f1f5)}`)).toBe(2);
  });
});
