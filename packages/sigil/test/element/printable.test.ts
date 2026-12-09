import { printable, renderToString, text, toDisplayText } from '../../src/element/index.js';
import { stringWidth } from '../../src/width/index.js';
import { describe, expect, it } from 'vitest';

/**
 * `printable()`: a control character drawn as `�` rather than dropped, which is
 * what a file name needs from a `text` and what both file examples wrote a copy
 * of before it was published here.
 */

/**
 * The invisible format characters `printable()` marks (SIG-484), in order: the
 * list the tests below hold the set to, written out rather than derived from the
 * source's own pattern so that an edit to one is a visible edit to the other.
 */
const INVISIBLE = [
  0x00ad, 0x061c, 0x200b, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2060, 0x2061,
  0x2062, 0x2063, 0x2064, 0x2065, 0x2066, 0x2067, 0x2068, 0x2069, 0x206a, 0x206b, 0x206c, 0x206d,
  0x206e, 0x206f, 0x3164, 0xfeff, 0xffa0, 0xfff9, 0xfffa, 0xfffb,
];

/**
 * What SIG-901 added to the list above that is marked wherever it stands, other
 * than the BMP ones in it: U+E0001, the language tag, and the tag characters.
 */
const ASTRAL = [0xe0001, ...Array.from({ length: 0x60 }, (_, index) => 0xe0020 + index)];

/** The characters marked only when nothing that draws shares their cluster. */
const CLUSTERED = [0x034f, 0x115f, 0x1160];

/**
 * A string from code points, since a test that spells an invisible character
 * with an escape is one nobody can read in a diff.
 *
 * @param codes - The code points.
 * @returns The string.
 */
function of(...codes: number[]): string {
  return String.fromCodePoint(...codes);
}

/** The black flag, then the tag letters of a subdivision, then the cancel tag. */
const ENGLAND = of(0x1f3f4, 0xe0067, 0xe0062, 0xe0065, 0xe006e, 0xe0067, 0xe007f);
const SCOTLAND = of(0x1f3f4, 0xe0067, 0xe0062, 0xe0073, 0xe0063, 0xe0074, 0xe007f);
const WALES = of(0x1f3f4, 0xe0067, 0xe0062, 0xe0077, 0xe006c, 0xe0073, 0xe007f);
const MARK = of(0xfffd);

/**
 * Renders a string in a text and reads the line back.
 *
 * @param value - The string.
 * @returns What the text drew.
 */
function drawn(value: string): string {
  return renderToString(text(value), { width: 40 });
}

describe('printable()', () => {
  it('should draw an escape in a file name as a replacement rather than dropping it', () => {
    const name = 'bad\u001b[31mname';
    // the defect: a text drops the ESC, and what is left is a different name
    expect(drawn(name)).toBe('bad[31mname');
    expect(drawn(printable(name))).toBe('bad\uFFFD[31mname');
  });

  it('should replace one code unit with one, so an offset into the result is an offset into the original', () => {
    const name = 'a\u0000b\u001bc\u007fd\u0085e\u009ff\tg\nh';
    const shown = printable(name);
    expect(shown).toBe('a\uFFFDb\uFFFDc\uFFFDd\uFFFDe\uFFFDf\uFFFDg\uFFFDh');
    expect(shown).toHaveLength(name.length);
    expect(shown.indexOf('h')).toBe(name.indexOf('h'));
    // and each replacement takes a column, where the character it replaced took none
    expect(stringWidth(shown)).toBe(name.length);
  });

  it('should mark DEL and the C1 controls as well as C0', () => {
    for (const code of [0x00, 0x1b, 0x1f, 0x7f, 0x80, 0x85, 0x9b, 0x9f]) {
      expect(printable(String.fromCharCode(code)), code.toString(16)).toBe('\uFFFD');
    }
    // the edges of the set, from outside
    expect(printable(' ~\u00a0')).toBe(' ~\u00a0');
  });

  it('should keep the control characters the caller names and only those', () => {
    expect(printable('one\ntwo\tthree', '\n')).toBe('one\ntwo\uFFFDthree');
    expect(printable('one\ntwo\tthree', '\n\t')).toBe('one\ntwo\tthree');
    expect(printable('a\u001bb', '\n\t')).toBe('a\uFFFDb');
  });

  it('should leave what a text draws as it is', () => {
    expect(printable('')).toBe('');
    expect(printable('plain name.txt')).toBe('plain name.txt');
    expect(printable('日本語 🇯🇵 á')).toBe('日本語 🇯🇵 á');
  });

  it('should mark each invisible format character the set names, one for one (SIG-484)', () => {
    // two names differing only by one of these are drawn identically, because
    // none is stored by the grid; marking is what tells them apart
    for (const code of INVISIBLE) {
      const char = String.fromCharCode(code);
      expect(printable(char), code.toString(16)).toBe('\uFFFD');
      expect(printable(`a${char}b`), code.toString(16)).toBe('a\uFFFDb');
      // a name with the character and one without are no longer drawn alike
      expect(drawn(printable(`file${char}.txt`))).not.toBe(drawn('file.txt'));
    }
    expect(printable('gpj\u202Eexe.jpg')).toBe('gpj\uFFFDexe.jpg');
    expect(printable('a\u202Eb\u2066c\u200Fd')).toBe('a\uFFFDb\uFFFDc\uFFFDd');
  });

  it('should keep a marked format character when the caller names it', () => {
    expect(printable('a\uFEFFb\u200Bc', '\uFEFF')).toBe('a\uFEFFb\uFFFDc');
  });

  it('should leave the joiners, the variation selectors and Mongolian alone', () => {
    // U+200D joins a family emoji, U+200C is how Persian spells some words, and
    // U+FE0F makes a text-default character an emoji: widening the set to
    // `\p{Cf}` would break the first two, which is why it is a list
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    expect(printable(family)).toBe(family);
    const persian = '\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645';
    expect(printable(persian)).toBe(persian);
    expect(printable('a\u200Cb')).toBe('a\u200Cb');
    const heart = '\u2764\uFE0F';
    expect(printable(heart)).toBe(heart);
    expect(printable('\u2601\uFE0E')).toBe('\u2601\uFE0E');
    // the Mongolian vowel separator is left out of the set, on purpose
    expect(printable('\u1820\u180E\u1820')).toBe('\u1820\u180E\u1820');
  });

  it('should show a name as it is even though the grid never reorders a line', () => {
    // the grid stores no cell for a zero-width cluster, so `file<RLO>txt.exe`
    // is drawn as `filetxt.exe` and the spoof the characters are known for
    // cannot happen; if a zero-width cluster ever starts reaching the terminal
    // that stops being true, and the marking is what keeps the name honest then
    for (const control of ['\u061C', '\u200E', '\u200F', '\u202A', '\u202E', '\u2066', '\u2069']) {
      expect(drawn(`file${control}txt.exe`), control.codePointAt(0)!.toString(16)).toBe(
        'filetxt.exe'
      );
      expect(drawn(printable(`file${control}txt.exe`)), control.codePointAt(0)!.toString(16)).toBe(
        'file\uFFFDtxt.exe'
      );
    }
  });

  it('should leave a lone surrogate alone, since it already draws as a replacement', () => {
    expect(printable('a\uD800b')).toBe('a\uD800b');
    // one column, and UTF-8 has no lone surrogate to write, so it goes out as U+FFFD
    expect(stringWidth('\uD800')).toBe(1);
    expect(Buffer.from('\uD800', 'utf8')).toEqual(Buffer.from('\uFFFD', 'utf8'));
  });
});

describe('the rarer invisible characters (SIG-901)', () => {
  it('should mark the soft hyphen, the Hangul fillers and the annotation characters like the rest', () => {
    for (const code of [0x00ad, 0x2065, 0x3164, 0xffa0, 0xfff9, 0xfffa, 0xfffb]) {
      expect(printable(of(code)), code.toString(16)).toBe(MARK);
      expect(printable(`a${of(code)}b`), code.toString(16)).toBe(`a${MARK}b`);
      expect(drawn(printable(`file${of(code)}.txt`))).not.toBe(drawn('file.txt'));
    }
  });

  it('should mark U+E0001 and a stray tag run, one replacement for each code unit', () => {
    // two code units a character, so two marks: an offset into the result is
    // still an offset into the original
    const stray = of(0x61, 0xe0067, 0xe0062, 0x62);
    expect(printable(stray)).toBe(`a${MARK.repeat(4)}b`);
    expect(printable(stray)).toHaveLength(stray.length);
    expect(printable(of(0xe0001))).toBe(MARK.repeat(2));
    expect(printable(of(0xe007f))).toBe(MARK.repeat(2));
    expect(printable(of(0xe0020))).toBe(MARK.repeat(2));
  });

  it('should leave the England, Scotland and Wales flags as they are, and as wide', () => {
    for (const flag of [ENGLAND, SCOTLAND, WALES]) {
      expect(printable(flag)).toBe(flag);
      expect(printable(`a${flag}b`)).toBe(`a${flag}b`);
      expect(stringWidth(printable(flag))).toBe(stringWidth(flag));
      expect(stringWidth(flag)).toBe(2);
      // the flag does not carry what follows it past its cancel tag
      expect(printable(`${flag}${of(0xe0067)}`)).toBe(`${flag}${MARK.repeat(2)}`);
    }
  });

  it('should mark tag characters that are not a whole flag', () => {
    const body = of(0xe0067, 0xe0062, 0xe0065, 0xe006e, 0xe0067);
    // unterminated: no cancel tag
    expect(printable(of(0x1f3f4) + body)).toBe(of(0x1f3f4) + MARK.repeat(10));
    // a cancel tag with nothing before it
    expect(printable(of(0x1f3f4, 0xe007f))).toBe(of(0x1f3f4) + MARK.repeat(2));
    // behind a letter, or behind an emoji that is not the black flag: text is
    // hidden this way, so it is shown
    expect(printable(`a${body}${of(0xe007f)}`)).toBe(`a${MARK.repeat(12)}`);
    const smile = of(0x1f600);
    expect(printable(smile + body + of(0xe007f))).toBe(smile + MARK.repeat(12));
    // a hidden message in the shape of a flag: too long to be a subdivision
    const message = of(...[...'thisisalonghiddenmessage'].map((c) => 0xe0000 + c.charCodeAt(0)));
    expect(printable(of(0x1f3f4) + message + of(0xe007f))).toBe(of(0x1f3f4) + MARK.repeat(2 * 25));
    // and one too short
    expect(printable(of(0x1f3f4, 0xe0061, 0xe007f))).toBe(of(0x1f3f4) + MARK.repeat(4));
    // a cancel tag alone
    expect(printable(of(0xe007f))).toBe(MARK.repeat(2));
    // a tag that is not a letter or digit, inside what has the flag's shape
    expect(printable(of(0x1f3f4, 0xe0020, 0xe007f))).toBe(of(0x1f3f4) + MARK.repeat(4));
  });

  it('should keep the tag characters the caller names', () => {
    const tag = of(0xe0067);
    expect(printable(of(0x61) + tag, tag)).toBe(of(0x61) + tag);
    expect(printable(of(0x61) + tag + of(0xe0068), tag)).toBe(of(0x61) + tag + MARK.repeat(2));
  });

  it('should mark U+034F alone or at the start, and leave it on a letter', () => {
    const joiner = of(0x034f);
    expect(printable(joiner)).toBe(MARK);
    expect(printable(`${joiner}a`)).toBe(`${MARK}a`);
    expect(printable(`a ${joiner} b`)).toBe(`a ${MARK} b`);
    // a base with the joiner and a mark after it, as the Greek and Arabic that use it write
    expect(printable(`e${joiner}`)).toBe(`e${joiner}`);
    expect(printable(of(0x65, 0x034f, 0x0301))).toBe(of(0x65, 0x034f, 0x0301));
    // two of them with nothing between are still nothing
    expect(printable(joiner + joiner)).toBe(MARK + MARK);
    expect(printable(joiner, joiner)).toBe(joiner);
  });

  it('should mark a Hangul filler alone and leave one inside a syllable', () => {
    const lead = of(0x115f);
    const vowel = of(0x1160);
    // the fillers a cluster draws with: L V T, and a lead filler before a vowel
    const syllable = of(0x1100, 0x1160, 0x11a8);
    const filled = of(0x115f, 0x1161, 0x11a8);
    expect(printable(syllable)).toBe(syllable);
    // a lead filler with a vowel and a tail is a cluster the width code measures as
    // no column at all, so it is shown: the replacement takes the column
    expect(stringWidth(filled)).toBe(0);
    expect(printable(filled)).toBe(MARK + of(0x1161, 0x11a8));
    expect(stringWidth(printable(filled))).toBe(1);
    expect(stringWidth(syllable)).toBe(2);
    // alone, around a letter, or paired with nothing that draws
    expect(printable(lead)).toBe(MARK);
    expect(printable(vowel)).toBe(MARK);
    expect(printable(`a${vowel}`)).toBe(`a${MARK}`);
    expect(printable(`${vowel}a`)).toBe(`${MARK}a`);
    expect(printable(lead + vowel)).toBe(MARK + MARK);
    expect(printable(`x ${lead} y`)).toBe(`x ${MARK} y`);
    // a filler beside a real jamo is part of what draws, and `keep` takes one
    expect(printable(of(0xac00, 0x1160))).toBe(of(0xac00, 0x1160));
    expect(printable(lead + vowel, lead + vowel)).toBe(lead + vowel);
    // and a base that is private use draws, so it keeps the joiner
    expect(printable(of(0xe0a0, 0x034f))).toBe(of(0xe0a0, 0x034f));
    // and a filler in a syllable inside a longer name
    expect(printable(`k${syllable}z${vowel}`)).toBe(`k${syllable}z${MARK}`);
  });

  it('should mark each new character one for one, so an offset survives', () => {
    for (const code of [...INVISIBLE, ...CLUSTERED, ...ASTRAL]) {
      const char = of(code);
      const shown = printable(`ab ${char} cd`);
      expect(shown, code.toString(16)).toHaveLength(`ab ${char} cd`.length);
      expect(shown.endsWith('cd')).toBe(true);
      // the offset survives because the character was replaced, not left in
      expect(shown, code.toString(16)).not.toContain(char);
    }
  });
});

describe('the one set of control characters', () => {
  it('should mark exactly what a text would change, for every code point but the newline, plus the invisible set', () => {
    // A text keeps a newline, since it is what a line is split on, and draws a
    // tab as a space; every other control character it drops. So outside the
    // newline, `printable()` marks a control character exactly when a text would
    // not draw it as given -- which is what one shared definition of the set
    // means, asked of every code point rather than of the ones somebody thought
    // of. The invisible format characters (SIG-484) are the one deliberate
    // difference: a text leaves them alone and `printable()` marks them, and the
    // difference is exactly that list, so a code point cannot join it unseen
    const invisible = [...INVISIBLE, ...CLUSTERED, ...ASTRAL]
      .sort((one, two) => one - two)
      .map((code) => code.toString(16));
    const disagree: string[] = [];
    for (let code = 0; code <= 0x10ffff; code++) {
      if (code === 0x0a) {
        continue;
      }
      const char = String.fromCodePoint(code);
      const marked = printable(char) !== char;
      const changed = toDisplayText(char) !== char;
      if (marked !== changed) {
        disagree.push(code.toString(16));
      }
    }
    expect(disagree).toEqual(invisible);
  });

  it('should draw the newline and the tab as a text always has', () => {
    expect(toDisplayText('a\nb\tc\u001bd\u0085e')).toBe('a\nb cde');
    expect(printable('a\nb')).toBe('a\uFFFDb');
  });
});
