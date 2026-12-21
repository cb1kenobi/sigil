import { hasAnsi, hasIntroducer, matcher, strip, stripWellFormed } from '../../src/ansi/strip.js';
import { growthOf } from '../growth.js';
import { describe, expect, it } from 'vitest';

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const CAN = String.fromCharCode(0x18);
const SUB = String.fromCharCode(0x1a);
const ST = `${ESC}\\`;

describe('strip()', () => {
  it('should leave a plain string alone', () => {
    expect(strip('')).toBe('');
    expect(strip('hello')).toBe('hello');
    expect(strip('café 日本語')).toBe('café 日本語');
  });

  it('should remove SGR sequences', () => {
    expect(strip(`${ESC}[31mred${ESC}[39m`)).toBe('red');
    expect(strip(`${ESC}[1m${ESC}[4m${ESC}[38;2;95;135;175mx${ESC}[0m`)).toBe('x');
    expect(strip(`${ESC}[38;5;214mx${ESC}[39m`)).toBe('x');
  });

  it('should remove cursor and erase sequences', () => {
    expect(strip(`${ESC}[2J${ESC}[H`)).toBe('');
    expect(strip(`a${ESC}[3Db${ESC}[?25lc`)).toBe('abc');
    expect(strip(`${ESC}[1;2;3;4;5;6;7;8;9;10H`)).toBe('');
  });

  it('should remove an OSC hyperlink, both terminators', () => {
    expect(strip(`${ESC}]8;;https://example.com${BEL}link${ESC}]8;;${BEL}`)).toBe('link');
    expect(strip(`${ESC}]8;;https://example.com${ST}link${ESC}]8;;${ST}`)).toBe('link');
  });

  it('should remove an OSC window title, semicolons and spaces and all', () => {
    expect(strip(`${ESC}]0;my cli: building; almost${BEL}done`)).toBe('done');
  });

  it('should remove DCS, APC, and the other string sequences', () => {
    expect(strip(`${ESC}P1;2|payload${ST}x`)).toBe('x');
    expect(strip(`${ESC}_tmux;whatever${ST}x`)).toBe('x');
    expect(strip(`${ESC}^private${ST}x`)).toBe('x');
    expect(strip(`${ESC}X${ST}x`)).toBe('x');
  });

  it('should remove a CSI with colon sub-parameters or an intermediate byte', () => {
    // curly underline, a device status query, and a private mode report
    expect(strip(`${ESC}[4:3mx${ESC}[4:0m`)).toBe('x');
    expect(strip(`${ESC}[58;2;0;255;0mx${ESC}[59m`)).toBe('x');
    expect(strip(`${ESC}[1$qx`)).toBe('x');
    expect(strip(`${ESC}[>"px`)).toBe('x');
  });

  it('should remove two and three character escapes', () => {
    expect(strip(`${ESC}(Bx`)).toBe('x');
    expect(strip(`${ESC}7x${ESC}8`)).toBe('x');
    expect(strip(`${ESC}=x${ESC}>`)).toBe('x');
  });

  it('should remove single byte C1 introducers', () => {
    expect(strip('31mred39m')).toBe('red');
    expect(strip(`0;title${BEL}x`)).toBe('x');
  });

  // a half written sequence is still not printable text, and leaving part of
  // one behind would corrupt whatever measures or wraps the result next
  it('should remove a sequence truncated at the end of the string', () => {
    expect(strip(`red${ESC}[3`)).toBe('red');
    expect(strip(`red${ESC}[`)).toBe('red');
    expect(strip(`red${ESC}`)).toBe('red');
    expect(strip(`red${ESC}]8;;https://example.com`)).toBe('red');
    expect(strip(`red${ESC}Ppayload`)).toBe('red');
  });

  // a terminal leaves the string state on a cancel or on an ESC, so an
  // unterminated one must not swallow everything printable after it
  it('should end a string sequence where a terminal ends it', () => {
    expect(strip(`${ESC}]0;title${CAN}visible`)).toBe('visible');
    expect(strip(`${ESC}]0;title${SUB}visible`)).toBe('visible');
    expect(strip(`${ESC}]0;title${ESC}[31mred`)).toBe('red');
    expect(strip(`${ESC}Ppayload${CAN}visible`)).toBe('visible');
    expect(strip(`${ESC}_apc${ESC}[0mvisible`)).toBe('visible');
  });

  it('should not eat text that only looks like a sequence', () => {
    expect(strip('[31mred')).toBe('[31mred');
    expect(strip('a[1;2Hb')).toBe('a[1;2Hb');
  });

  it('should be idempotent', () => {
    const once = strip(`${ESC}[31m${ESC}]8;;x${BEL}red${ESC}[39m`);
    expect(strip(once)).toBe(once);
  });
});

describe('hasAnsi()', () => {
  it('should report whether a string carries a sequence', () => {
    expect(hasAnsi('plain')).toBe(false);
    expect(hasAnsi('')).toBe(false);
    expect(hasAnsi(`${ESC}[31mred${ESC}[39m`)).toBe(true);
    expect(hasAnsi('31m')).toBe(true);
  });

  // a `g` flagged regex kept between calls carries `lastIndex`, which makes
  // `test()` answer differently depending on what ran before it
  it('should answer the same way every time', () => {
    const str = `${ESC}[31mred${ESC}[39m`;
    expect(hasAnsi(str)).toBe(true);
    expect(hasAnsi(str)).toBe(true);
    expect(hasAnsi(str)).toBe(true);
  });
});

describe('hasIntroducer()', () => {
  it('should be false for the other controls, which strip() leaves alone', () => {
    const plain = 'a\tb\nc\r\nd\u0000e\u007ff';
    expect(hasIntroducer(plain)).toBe(false);
    expect(strip(plain)).toBe(plain);
  });

  it('should be true for an ESC and for every C1 character', () => {
    expect(hasIntroducer(`a${ESC}`)).toBe(true);
    for (let code = 0x80; code <= 0x9f; code++) {
      expect(hasIntroducer(`a${String.fromCharCode(code)}b`), code.toString(16)).toBe(true);
    }
    expect(hasIntroducer('\u00A0')).toBe(false);
  });

  // what it is for: a whole string can hold no sequence while a slice of it
  // does, so hasAnsi() of the whole says nothing about its slices
  it('should answer for every slice, where hasAnsi() answers for the whole', () => {
    const csi = String.fromCharCode(0x9b);
    const whole = `${csi}12中`;
    expect(hasAnsi(whole)).toBe(false);
    expect(strip(whole.slice(0, 3))).toBe('');
    expect(hasIntroducer(whole)).toBe(true);
  });
});

// SIG-710: `strip()` reads a lone introducer as a sequence that never ends and takes
// the text after it, which is the terminal's reading and is left alone. What a drawn
// string needs is the other reading, and it is the same grammar read for what is whole
describe('stripWellFormed()', () => {
  const C1 = (code: number): string => String.fromCharCode(code);
  const ST1 = C1(0x9c);
  const MARK = '\uFFFD';

  it('should remove every sequence strip() removes, where each is whole', () => {
    const whole = [
      `${ESC}[31mred${ESC}[39m`,
      `${ESC}[1;2;3H${ESC}[?25l${ESC}[2J`,
      `${C1(0x9b)}31mred${C1(0x9b)}39m`,
      `${ESC}]8;;https://example.com${BEL}link${ESC}]8;;${BEL}`,
      `${ESC}]0;title${ST}text`,
      `${C1(0x9d)}0;title${ST1}text`,
      `${ESC}Pdata${ST}text${ESC}_apc${ST}${ESC}^pm${ST}${ESC}Xsos${ST}`,
      `${C1(0x90)}data${ST1}text`,
      `a${ESC}cb${ESC}7c${ESC}(0d`,
    ];
    for (const str of whole) {
      expect(stripWellFormed(str, MARK), JSON.stringify(str)).toBe(strip(str));
    }
    expect(stripWellFormed(`${ESC}[31mred${ESC}[39m`, MARK)).toBe('red');
  });

  it('should leave a string with no introducer in it as it is', () => {
    const plain = 'caf\u00e9 \u65e5\u672c\u8a9e a\tb\nc';
    expect(stripWellFormed(plain, MARK)).toBe(plain);
  });

  // a Latin-1 decoding of UTF-8 puts C1 characters inside ordinary words
  it('should keep the text after a lone C1 character, and mark the character', () => {
    for (let code = 0x80; code <= 0x9f; code++) {
      if (code === 0x9c) {
        // a lone ST ends nothing, and is as lone as the rest
        expect(stripWellFormed(`a${ST1}\u4e2d rest`, MARK)).toBe(`a${MARK}\u4e2d rest`);
        continue;
      }
      expect(stripWellFormed(`caf${C1(code)}\u4e2d rest`, MARK), code.toString(16)).toBe(
        `caf${MARK}\u4e2d rest`
      );
    }
    // and strip() itself is the terminal's reading, unchanged
    expect(strip(`caf${C1(0x9f)} rest`)).toBe('caf');
    expect(strip(`caf${C1(0x9d)} rest`)).toBe('caf');
    expect(strip(`caf${C1(0x9b)}`)).toBe('caf');
  });

  it('should keep the text after a bare ESC, and mark it', () => {
    expect(stripWellFormed(`caf${ESC}`, MARK)).toBe(`caf${MARK}`);
    expect(stripWellFormed(`caf${ESC}\u4e2d rest`, MARK)).toBe(`caf${MARK}\u4e2d rest`);
    // an intermediate with nothing to escape is a bare ESC and a space
    expect(stripWellFormed(`a${ESC} \u4e2d`, MARK)).toBe(`a${MARK} \u4e2d`);
    // and an ESC that another sequence follows is bare, and the sequence is not
    expect(stripWellFormed(`a${ESC}${ESC}[31mb`, MARK)).toBe(`a${MARK}b`);
    expect(strip(`caf${ESC}`)).toBe('caf');
  });

  it('should keep a CSI that has no final byte, as an introducer and its text', () => {
    expect(stripWellFormed(`a${ESC}[31`, MARK)).toBe(`a${MARK}[31`);
    expect(stripWellFormed(`a${C1(0x9b)}31`, MARK)).toBe(`a${MARK}31`);
    expect(stripWellFormed(`a${ESC}[\u4e2d`, MARK)).toBe(`a${MARK}[\u4e2d`);
    expect(stripWellFormed(`a${ESC}[`, MARK)).toBe(`a${MARK}[`);
  });

  // decided: an OSC cut off at the end of the string is not removed. The text of a
  // sequence that was meant is only its payload, and one that was not meant keeps
  // its words; neither is a cell's to carry out
  it('should keep a string sequence that is never terminated', () => {
    expect(stripWellFormed(`a${ESC}]0;title`, MARK)).toBe(`a${MARK}]0;title`);
    expect(stripWellFormed(`a${ESC}]8;;https://example.com${BEL}link${ESC}]8;;`, MARK)).toBe(
      `alink${MARK}]8;;`
    );
    expect(stripWellFormed(`a${C1(0x9d)}0;title`, MARK)).toBe(`a${MARK}0;title`);
    // cancelled rather than terminated, so it is not whole either
    expect(stripWellFormed(`a${ESC}]0;t${CAN}rest`, MARK)).toBe(`a${MARK}]0;t${CAN}rest`);
    expect(stripWellFormed(`a${ESC}]0;t${SUB}rest`, MARK)).toBe(`a${MARK}]0;t${SUB}rest`);
    // and what is inside one that was never whole is read again
    expect(stripWellFormed(`${C1(0x9d)} caf${C1(0x9f)}\u4e2d`, MARK)).toBe(
      `${MARK} caf${MARK}\u4e2d`
    );
  });

  // the grammar is a terminal's: a C1 CSI is whole with a final byte after it, and a
  // letter is one, so `\u009B` and `m` are the sequence `ESC [ m` said in one byte
  it('should take a C1 introducer and the letter after it as a whole sequence', () => {
    expect(stripWellFormed(`na${C1(0x9b)}me`, MARK)).toBe('nae');
    expect(stripWellFormed(`na${C1(0x9b)}\u4e2dme`, MARK)).toBe(`na${MARK}\u4e2dme`);
  });

  // `ESC [` is not the only introducer that a sequence of its own can follow
  it('should mark an ESC that opens a sequence and is followed by nothing', () => {
    for (const opener of [']', 'P', 'X', '^', '_', '[']) {
      expect(stripWellFormed(`a${ESC}${opener}`, MARK), opener).toBe(`a${MARK}${opener}`);
      expect(stripWellFormed(`a${ESC}${opener}${ESC}[31mb`, MARK), opener).toBe(
        `a${MARK}${opener}b`
      );
    }
    // with an intermediate in front it is a different sequence, and a whole one
    expect(stripWellFormed(`a${ESC} Pb`, MARK)).toBe('ab');
  });

  // the first version recursed into what followed each introducer, one frame each,
  // and the loop that replaced it resumed one character into a match that had
  // already run to the end of the string, so each introducer was matched again
  it('should read a long run of lone introducers in a loop and in time linear in its length', () => {
    // a ratio and not a race with the file's ten seconds (SIG-1174). Resuming
    // one character into each unended match ran every introducer to the end:
    // 100,000 took 10.8 s, and a check of that size only fails once it has
    // already spent them. Eight times the run must cost less than three times
    // eight, where linear is eight and that rescan is sixty-four
    const read = (n: number): void => {
      const run = C1(0x9d).repeat(n);
      expect(stripWellFormed(`a${run}b`, MARK)).toBe(`a${MARK.repeat(n)}b`);
    };
    expect(growthOf(read, 1_000, 8_000, 8, 'introducers', undefined, 24)).toBeLessThan(24);

    // the stack, which a ratio cannot see: one frame per introducer overflowed
    // at about 2,000
    const run = C1(0x9d).repeat(100_000);
    expect(stripWellFormed(`a${run}b`, MARK)).toBe(`a${MARK.repeat(100_000)}b`);
    const words = `word${C1(0x9f)}`.repeat(20_000);
    expect(stripWellFormed(words, MARK)).toBe(`word${MARK}`.repeat(20_000));
    const mojibake = Buffer.from('\u201d'.repeat(5_000), 'utf8').toString('latin1');
    expect(stripWellFormed(mojibake, MARK)).not.toMatch(/[\u0080-\u009f]/u);
  });

  it('should mark with whatever it is given, and not read it as a pattern', () => {
    expect(stripWellFormed(`a${C1(0x85)}b`, '$&')).toBe('a$&b');
    expect(stripWellFormed(`a${C1(0x85)}b`, '')).toBe('ab');
  });
});

// SIG-724: the ESC form is the only one anybody writes on purpose, and a C1 character
// in a string a person wrote is a Latin-1 decoding of UTF-8 punctuation, so it is text
describe('stripWellFormed() with c1 read as text', () => {
  const C1 = (code: number): string => String.fromCharCode(code);
  const ST1 = C1(0x9c);
  const MARK = '\uFFFD';
  const text = (str: string): string => stripWellFormed(str, MARK, { c1: 'text' });

  it('should keep the words between a pair of curly quotes read as Latin-1', () => {
    expect(text(`${C1(0x9d)}quoted words${ST1} after`)).toBe(`${MARK}quoted words${MARK} after`);
    // the same sequence read as a terminal does, which is the default and unchanged
    expect(stripWellFormed(`${C1(0x9d)}quoted words${ST1} after`, MARK)).toBe(' after');
    const mojibake = Buffer.from('\u201cquoted words\u201d and more', 'utf8').toString('latin1');
    expect(text(mojibake)).not.toMatch(/[\u0080-\u009f]/u);
    expect(text(mojibake)).toContain('quoted words');
    expect(text(mojibake)).toContain(' and more');
  });

  it('should keep the text after a C1 CSI, which is a lone character here', () => {
    expect(text(`m\u00c4${C1(0x9b)} sto`)).toBe(`m\u00c4${MARK} sto`);
    expect(stripWellFormed(`m\u00c4${C1(0x9b)} sto`, MARK)).toBe('m\u00c4to');
    expect(text(`na${C1(0x9b)}me`)).toBe(`na${MARK}me`);
    expect(text(`${C1(0x90)}data${ST1}text`)).toBe(`${MARK}data${MARK}text`);
  });

  it('should mark every C1 character and keep everything around it', () => {
    for (let code = 0x80; code <= 0x9f; code++) {
      expect(text(`caf${C1(code)} rest ${C1(code)}x`), code.toString(16)).toBe(
        `caf${MARK} rest ${MARK}x`
      );
    }
  });

  it('should still remove every ESC-form sequence that is whole', () => {
    const whole = [
      `${ESC}[31mred${ESC}[39m`,
      `${ESC}[1;2;3H${ESC}[?25l${ESC}[2J`,
      `${ESC}]8;;https://example.com${BEL}link${ESC}]8;;${BEL}`,
      `${ESC}]0;title${ST}text`,
      `${ESC}Pdata${ST}text${ESC}_apc${ST}${ESC}^pm${ST}${ESC}Xsos${ST}`,
      `a${ESC}cb${ESC}7c${ESC}(0d`,
    ];
    for (const str of whole) {
      expect(text(str), JSON.stringify(str)).toBe(stripWellFormed(str, MARK));
    }
    expect(text(`${ESC}[31mcaf${C1(0x9f)} rest${ESC}[39m`)).toBe(`caf${MARK} rest`);
  });

  // decided: U+009C is a C1 character, so it is text and not a terminator, and an OSC
  // that only it would close is one that never ended
  it('should not close an ESC string with U+009C', () => {
    expect(text(`${ESC}]0;title${ST1}text`)).toBe(`${MARK}]0;title${MARK}text`);
    expect(text(`${ESC}Pdata${ST1}text`)).toBe(`${MARK}Pdata${MARK}text`);
    // it ends the payload and does not carry it on to a BEL that is further along
    expect(text(`a${ESC}]0;t${ST1}x${BEL}y`)).toBe(`a${MARK}]0;t${MARK}x${BEL}y`);
    // BEL and ESC \ still do
    expect(text(`${ESC}]0;title${BEL}text`)).toBe('text');
    expect(text(`${ESC}]0;title${ST}text`)).toBe('text');
    // the default is unchanged
    expect(stripWellFormed(`${ESC}]0;title${ST1}text`, MARK)).toBe('text');
  });

  it('should keep what the default keeps for an unended or lone ESC form', () => {
    for (const str of [`caf${ESC}`, `a${ESC}[31`, `a${ESC}]0;title`, `a${ESC}${ESC}[31mb`]) {
      expect(text(str), JSON.stringify(str)).toBe(stripWellFormed(str, MARK));
    }
  });

  it('should read a long run of C1 characters in linear time and without a recursion', () => {
    // a ratio and not a bound (SIG-1174). `took < 2_000` sat about sixty times
    // above the cost and on a wall clock a loaded runner moves. Eight times the
    // run must cost less than three times eight, where linear is eight and a
    // scan of the tail at every character is sixty-four
    const read = (n: number): void => {
      const run = C1(0x9d).repeat(n);
      expect(text(`a${run}b`)).toBe(`a${MARK.repeat(n)}b`);
    };
    expect(growthOf(read, 2_000, 16_000, 8, 'c1-text', undefined, 24)).toBeLessThan(24);

    const run = C1(0x9d).repeat(100_000);
    expect(text(`a${run}b`)).toBe(`a${MARK.repeat(100_000)}b`);
    expect(text(`${ESC}]${run}`)).toBe(`${MARK}]${MARK.repeat(100_000)}`);
    expect(text(`${C1(0x9b)}${' '.repeat(100_000)}`)).toBe(`${MARK}${' '.repeat(100_000)}`);
    const words = `word${C1(0x9f)}`.repeat(20_000);
    expect(text(words)).toBe(`word${MARK}`.repeat(20_000));
  });

  it('should leave strip() as a terminal reads it', () => {
    expect(strip(`${C1(0x9d)}quoted words${ST1} after`)).toBe(' after');
    expect(strip(`m\u00c4${C1(0x9b)} sto`)).toBe('m\u00c4to');
    expect(strip(`caf${C1(0x9f)} rest`)).toBe('caf');
  });
});

// SIG-1334: `strip()` asked a regular expression whether there was anything to strip
// and then built a new one to strip it, and 825 ns for 920 plain characters was the
// first of those. Both are shared now, behind a guard that names the characters a
// sequence can open with, so the guard is a claim about the grammar: the general path,
// with the grammar as it was, is what it is checked against, here, rather than a number
describe('the fast path of strip()', () => {
  const C1 = (code: number): string => String.fromCharCode(code);
  /**
   * What `strip()` was before the guard: the general path, run over every string,
   * with the grammar as it stood before SIG-1334 moved CSI to the front. It is
   * frozen as text rather than built by `matcher()`, because a reference built from
   * `grammar()` moves with it: a reorder that changed what is stripped would change
   * both sides and pass. A deliberate change to the grammar changes this too.
   */
  const before = new RegExp(
    String.raw`(?:\u001B\]|\u009D)[^\u0007\u0018\u001A\u001B\u009C]*(?:\u0007|\u001B\\|\u009C|\u0018|\u001A|)|(?:\u001B[P^_X]|[\u0090\u0098\u009E\u009F])[^\u0007\u0018\u001A\u001B\u009C]*(?:\u0007|\u001B\\|\u009C|\u0018|\u001A|)|(?:\u001B\[|\u009B)[0-?]*[ -/]*(?:[@-~]|$)|\u001B[ -/]*[0-~]?`,
    'g'
  );
  const general = (str: string): string => str.replace(before, '');
  /** What `hasIntroducer()` was: an ESC, or any single-byte C1 character. */
  const oldGuard = (str: string): boolean => {
    if (str.includes(ESC)) {
      return true;
    }
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code >= 0x80 && code <= 0x9f) {
        return true;
      }
    }
    return false;
  };

  const corpus = [
    '',
    'plain',
    'Usage: mycli build [options] <entry> [--out <dir>] [--watch]',
    'tab\tnewline\nreturn\rnul\u0000del\u007fnbsp\u00a0',
    '中文 \u{1F468}\u200d\u{1F469} and \u00e9',
    `${ESC}[1;31mred${ESC}[0m`,
    `${ESC}[38;2;;255;0;0mx${ESC}[39m`,
    `a${ESC}[?25lb${ESC}[2Kc`,
    `${ESC}]8;;https://x.test${ST}link${ESC}]8;;${ST}`,
    `${ESC}]0;title${BEL}text`,
    `${ESC}P1$rdata${ST}after`,
    `${ESC}_apc${ST}${ESC}^pm${ST}${ESC}Xsos${ST}`,
    `a${ESC}Mb${ESC}7c${ESC}(Bd`,
    // ended by CAN or SUB, by a stray ESC, and by the end of the string
    `${ESC}]0;title${CAN}after`,
    `${ESC}]0;title${SUB}after`,
    `${ESC}]0;title${ESC}[31mred`,
    `${ESC}]8;;http://x never ended`,
    `a${ESC}[b`,
    `a${ESC}[`,
    `a${ESC}`,
    `${ESC}${ESC}${ESC}`,
    // the C1 reading: every introducer, ended and not
    `a${C1(0x9b)}31mb`,
    `${C1(0x9d)}0;title${C1(0x9c)} after`,
    `${C1(0x9d)}0;title${BEL}after`,
    `caf${C1(0x9f)} rest`,
    `${C1(0x90)}1$r${C1(0x9c)}${C1(0x98)}sos${C1(0x9c)}${C1(0x9e)}pm${C1(0x9c)}`,
    `m\u00c4${C1(0x9b)} sto`,
    // C1 characters that open nothing
    `a${C1(0x80)}b${C1(0x85)}c${C1(0x91)}d${C1(0x99)}e${C1(0x9a)}f${C1(0x9c)}g`,
    // `\p{Cc}`: every other control is left where it is
    Array.from({ length: 32 }, (_, code) => String.fromCharCode(code))
      .filter((c) => c !== ESC)
      .join(''),
    String.fromCharCode(0x7f),
  ];

  it('should answer what the general path answers, over a corpus of every shape', () => {
    for (const str of corpus) {
      expect(strip(str), JSON.stringify(str)).toBe(general(str));
    }
  });

  // the guard names seventeen characters (ESC and U+0090 to U+009F) and the grammar has to open with one of them;
  // a character the grammar can open a sequence with and the guard misses is a
  // sequence left in the output
  it('should answer what the general path answers, for every code unit alone and in text', () => {
    for (let code = 0; code <= 0xffff; code++) {
      const c = String.fromCharCode(code);
      for (const str of [c, `a${c}b`, `a${c}${c}`, `${c}[31m`, `${c}]0;t${BEL}x`, `${c}P1${ST}x`]) {
        expect(strip(str), JSON.stringify(str)).toBe(general(str));
      }
    }
  });

  it('should answer what the general path answers, over seeded strings of the characters that matter', () => {
    const alphabet = [
      ESC,
      '[',
      ']',
      'P',
      '^',
      '_',
      'X',
      'M',
      '\\',
      ';',
      '3',
      '1',
      'm',
      ' ',
      '?',
      '$',
      '~',
      'a',
      '中',
      BEL,
      CAN,
      SUB,
      '\n',
      '\u0000',
      '\u007f',
      '\u00a0',
      C1(0x80),
      C1(0x85),
      C1(0x8f),
      C1(0x90),
      C1(0x91),
      C1(0x98),
      C1(0x99),
      C1(0x9a),
      C1(0x9b),
      C1(0x9c),
      C1(0x9d),
      C1(0x9e),
      C1(0x9f),
    ];
    let seed = 0x1334;
    const next = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed >>> 8;
    };
    // the one pattern is shared across all of these calls, which is also the check
    // that no call leaves a position behind for the next
    for (let i = 0; i < 20_000; i++) {
      let str = '';
      for (let n = next() % 14; n > 0; n--) {
        str += alphabet[next() % alphabet.length];
      }
      expect(strip(str), JSON.stringify(str)).toBe(general(str));
      expect(hasIntroducer(str), JSON.stringify(str)).toBe(oldGuard(str));
      expect(hasAnsi(str), JSON.stringify(str)).toBe(matcher().test(str));
    }
  });

  it('should keep hasIntroducer() true for an ESC and every C1 character, and false for no other', () => {
    for (let code = 0; code <= 0xffff; code++) {
      const str = `a${String.fromCharCode(code)}b`;
      expect(hasIntroducer(str), code.toString(16)).toBe(oldGuard(str));
    }
  });

  it('should strip the same text on every call, and hand back what it was given when there is none', () => {
    const styled = `${ESC}[31mred${ESC}[39m and ${ESC}]8;;u${ST}link${ESC}]8;;${ST}`;
    for (let i = 0; i < 4; i++) {
      expect(strip(styled)).toBe('red and link');
    }
    const plain = 'a plain line'.repeat(100);
    expect(strip(plain)).toBe(plain);
  });
});
