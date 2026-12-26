import { ATTR, DEFAULT_COLOR, palette, rgb } from '../../src/canvas/style.js';
import { createEmulator, type Emulator } from '../../src/vt/emulator.js';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

/** Characters a test cannot type: wide, combining, joining, and a bidi control, by code point. */
const CJK = String.fromCodePoint(0x4e2d);
const ACUTE = String.fromCodePoint(0x301);
const HEART = String.fromCodePoint(0x2764);
const VS16 = String.fromCodePoint(0xfe0f);
const ZWJ = String.fromCodePoint(0x200d);
const RLO = String.fromCodePoint(0x202e);
const LRI = String.fromCodePoint(0x2066);
const TL = String.fromCodePoint(0x250c);
const H = String.fromCodePoint(0x2500);
const TR = String.fromCodePoint(0x2510);

/** An emulator of a size small enough to read a whole screen of at once. */
function make(cols = 10, rows = 4, scrollback = 100): Emulator {
  return createEmulator({ cols, rows, scrollback });
}

/** The screen's rows, padded so a failure shows where the text sat. */
function rows(vt: Emulator): string[] {
  return Array.from({ length: vt.rows }, (_, y) => (vt.line(y)?.chars.join('') ?? '').trimEnd());
}

/** What a cell looks like: its colours and attribute bits. */
function look(vt: Emulator, x: number, y: number) {
  const line = vt.line(y)!;
  return { attrs: line.attrs[x], bg: line.bg[x], fg: line.fg[x], link: vt.link(line.link[x]) };
}

describe('writing text', () => {
  it('should put text at the cursor and move it on', () => {
    const vt = make();
    vt.write('abc');

    expect(rows(vt)).toEqual(['abc', '', '', '']);
    expect(vt.cursor).toMatchObject({ x: 3, y: 0 });
  });

  it('should move down on a line feed and home on a carriage return', () => {
    const vt = make();
    vt.write('ab\ncd\r\nef\rX');

    expect(rows(vt)).toEqual(['ab', '  cd', 'Xf', '']);
  });

  it('should wrap at the last column, and not before the next character', () => {
    const vt = make(5, 3);
    vt.write('12345');

    // the cursor waits at the last column: a program that writes exactly a
    // line's width and then a newline must not get a blank line between
    expect(vt.cursor).toMatchObject({ x: 4, y: 0 });
    vt.write('\r\nx');
    expect(rows(vt)).toEqual(['12345', 'x', '']);

    vt.write('\x1b[H\x1b[2J12345678');
    expect(rows(vt)).toEqual(['12345', '678', '']);
    expect(vt.line(0)?.wrapped).toBe(true);
  });

  it('should overwrite the last column in place when wraparound is off', () => {
    const vt = make(5, 2);
    vt.write('\x1b[?7l1234567');

    expect(rows(vt)).toEqual(['12347', '']);
  });

  it('should scroll when text runs off the bottom, keeping what leaves the top', () => {
    const vt = make(5, 3);
    vt.write('a\r\nb\r\nc\r\nd');

    expect(rows(vt)).toEqual(['b', 'c', 'd']);
    expect(vt.scrollbackLength).toBe(1);
    expect(vt.line(-1)?.text()).toBe('a');
  });

  it('should keep no more scrollback than it was asked to', () => {
    const vt = make(5, 2, 3);
    vt.write('1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7');

    expect(vt.scrollbackLength).toBe(3);
    expect([vt.line(-3)?.text(), vt.line(-2)?.text(), vt.line(-1)?.text()]).toEqual([
      '3',
      '4',
      '5',
    ]);
  });

  it('should keep none when it was asked for none', () => {
    const vt = make(5, 2, 0);
    vt.write('1\r\n2\r\n3\r\n4');

    expect(vt.scrollbackLength).toBe(0);
  });

  it('should treat a wide character as two columns, with a tail that prints as nothing', () => {
    const vt = make(6, 2);
    vt.write('a' + CJK + 'b');

    expect(vt.line(0)?.chars.join('|')).toBe('a|' + CJK + '||b| | ');
    expect(vt.cursor.x).toBe(4);
  });

  it('should start a wide character on the next line when only one column is left', () => {
    const vt = make(4, 3);
    vt.write('abc' + CJK);

    expect(rows(vt)).toEqual(['abc', CJK, '']);
  });

  it('should blank the other half of a wide character that is overwritten', () => {
    const vt = make(6, 2);
    vt.write(CJK + '\r');
    vt.write('x');
    expect(rows(vt)[0]).toBe('x');

    vt.write('\x1b[H' + CJK + '\x1b[2Gy');
    expect(rows(vt)[0]).toBe(' y');
  });

  it('should add a combining mark to the character before it', () => {
    const vt = make();
    vt.write('e' + ACUTE + 'x');

    expect(vt.line(0)?.chars.slice(0, 3)).toEqual(['e' + ACUTE, 'x', ' ']);
  });

  it('should join an emoji sequence into one cell pair and widen a variation selector', () => {
    const vt = make(8, 2);
    vt.write(HEART + VS16 + 'x');

    expect(vt.line(0)?.chars.slice(0, 3)).toEqual([HEART + VS16, '', 'x']);

    const family = '\u{1f468}' + ZWJ + '\u{1f469}';
    vt.write(`\r\n${family}y`);
    expect(vt.line(1)?.chars.slice(0, 3)).toEqual([family, '', 'y']);
  });

  it('should make a flag of two regional indicators', () => {
    const vt = make(8, 2);
    vt.write('\u{1f1e8}\u{1f1e6}z');

    expect(vt.line(0)?.chars.slice(0, 3)).toEqual(['\u{1f1e8}\u{1f1e6}', '', 'z']);
  });

  it('should drop a bidi control, which has no direction to reorder in a grid', () => {
    const vt = make();
    vt.write('a' + RLO + 'b' + LRI + 'c');

    expect(rows(vt)[0]).toBe('abc');
  });

  it('should cap the marks one cell keeps, and repeat the base character on REP', () => {
    const vt = make(10, 2);
    vt.write('a' + ACUTE.repeat(5000) + '\x1b[3b');

    // a program sending thousands of marks to one cell is not drawing one grapheme,
    // and a repeat of the whole cluster would multiply the cost of every one of them
    expect(vt.line(0)!.chars[0].length).toBeLessThanOrEqual(32);
    expect(vt.line(0)?.chars.slice(1, 5)).toEqual(['a', 'a', 'a', ' ']);
  });

  it('should drop the Arabic letter mark with the other bidi controls', () => {
    const vt = make();
    vt.write('a' + String.fromCodePoint(0x61c) + 'b');

    expect(vt.line(0)?.chars.slice(0, 3)).toEqual(['a', 'b', ' ']);
  });

  it('should join only a pictograph to what a joiner follows', () => {
    const vt = make(8, 2);
    vt.write('a' + ZWJ + 'bcd');

    expect(vt.line(0)?.chars.slice(0, 4)).toEqual(['a' + ZWJ, 'b', 'c', 'd']);
  });

  it('should not write a wide character into a screen one column wide', () => {
    const vt = make(1, 2);
    vt.write(CJK + 'x');

    expect(vt.line(0)?.chars).toHaveLength(1);
  });

  it('should repeat the last character on REP', () => {
    const vt = make();
    vt.write('x\x1b[3b');

    expect(rows(vt)[0]).toBe('xxxx');
  });

  it('should have nothing for REP to repeat after a full reset (SIG-1467)', () => {
    const vt = make();
    vt.write('X\x1bc\x1b[4b');

    expect(rows(vt)[0]).toBe('');
  });

  it('should still repeat on REP after a soft reset, which leaves the screen alone', () => {
    const vt = make();
    vt.write('X\x1b[!p\x1b[2b');

    expect(rows(vt)[0]).toBe('XXX');
  });

  it('should draw line characters under the DEC special graphics set, and ASCII again after', () => {
    const vt = make();
    vt.write('\x1b(0lqk\x1b(Bq\x0e');

    expect(rows(vt)[0]).toBe(TL + H + TR + 'q');
    vt.write('\x1b)0\x0eq\x0fq');
    expect(rows(vt)[0]).toBe(TL + H + TR + 'q' + H + 'q');
  });

  it('should decode UTF-8 bytes split across two writes', () => {
    const vt = make();
    const bytes = new TextEncoder().encode(CJK);
    vt.write(bytes.subarray(0, 1));
    vt.write(bytes.subarray(1, 2));
    expect(rows(vt)[0]).toBe('');
    vt.write(bytes.subarray(2));

    expect(rows(vt)[0]).toBe(CJK);
  });

  it('should treat text as written, and take a tab to the next stop', () => {
    const vt = make(20, 2);
    vt.write('a\tb\t\tc');

    expect(rows(vt)[0]).toBe('a       b          c');
    expect(vt.cursor.x).toBe(19);
  });

  it('should set and clear tab stops', () => {
    const vt = make(20, 2);
    vt.write('\x1b[3g\x1b[1;5H\x1bH\x1b[H\tx');

    expect(rows(vt)[0]).toBe('    x');
    vt.write('\x1b[1;5H\x1b[g\x1b[H\tx');
    expect(vt.cursor.x).toBe(19);
  });
});

describe('moving the cursor', () => {
  it('should position absolutely, counting from one and clamping to the screen', () => {
    const vt = make();
    vt.write('\x1b[3;4HX\x1b[99;99HY');

    expect(rows(vt)).toEqual(['', '', '   X', '         Y']);
  });

  it('should move relatively and stop at the edges', () => {
    const vt = make();
    vt.write('\x1b[2;5H\x1b[AA\x1b[2BB\x1b[3DC\x1b[99CD');

    expect(rows(vt)).toEqual(['    A', '', '   C B   D', '']);
    expect(vt.cursor.x).toBe(9);
  });

  it('should move to a column and a row on their own', () => {
    const vt = make();
    vt.write('\x1b[3d\x1b[5GX');

    expect(rows(vt)[2]).toBe('    X');
  });

  it('should go to the start of the line a row away on CNL and CPL', () => {
    const vt = make();
    vt.write('\x1b[2;5H\x1b[Ea\x1b[2Fb');

    expect(rows(vt)).toEqual(['b', '', 'a', '']);
  });

  it('should save and restore the cursor with its pen', () => {
    const vt = make();
    vt.write('\x1b[2;3H\x1b[31m\x1b7\x1b[H\x1b[0m\x1b8X');

    expect(vt.cursor).toMatchObject({ x: 3, y: 1 });
    expect(look(vt, 2, 1)).toMatchObject({ fg: palette(1) });
  });

  it('should index, reverse index and next line', () => {
    const vt = make();
    vt.write('a\x1bDb\x1bMc\x1bEd');

    expect(rows(vt)).toEqual(['a c', 'db', '', '']);
  });

  it('should scroll down when a reverse index is at the top', () => {
    const vt = make();
    vt.write('top\x1b[H\x1bMx');

    expect(rows(vt)).toEqual(['x', 'top', '', '']);
  });
});

describe('erasing', () => {
  const full = (): Emulator => {
    const vt = make(5, 3);
    vt.write('aaaaa\r\nbbbbb\r\nccccc');
    return vt;
  };

  it('should erase to the end of the line, to its start, and all of it', () => {
    const vt = full();
    vt.write('\x1b[2;3H\x1b[K');
    expect(rows(vt)[1]).toBe('bb');
    vt.write('\x1b[3;3H\x1b[1K');
    expect(rows(vt)[2]).toBe('   cc');
    vt.write('\x1b[1;1H\x1b[2K');
    expect(rows(vt)[0]).toBe('');
  });

  it('should erase below, above and everywhere', () => {
    const vt = full();
    vt.write('\x1b[2;3H\x1b[J');
    expect(rows(vt)).toEqual(['aaaaa', 'bb', '']);

    const above = full();
    above.write('\x1b[2;3H\x1b[1J');
    expect(rows(above)).toEqual(['', '   bb', 'ccccc']);

    const all = full();
    all.write('\x1b[2J');
    expect(rows(all)).toEqual(['', '', '']);
  });

  it('should leave the history alone on ED 2 and drop it on ED 3', () => {
    const vt = make(5, 2);
    vt.write('1\r\n2\r\n3');
    vt.write('\x1b[2J');
    expect(vt.scrollbackLength).toBe(1);

    vt.write('\x1b[3J');
    expect(vt.scrollbackLength).toBe(0);
  });

  it('should erase characters without moving the rest, and delete and insert with moving it', () => {
    const vt = make(8, 2);
    vt.write('abcdefgh\x1b[1;3H\x1b[2X');
    expect(rows(vt)[0]).toBe('ab  efgh');

    vt.write('\x1b[1;3H\x1b[2P');
    expect(rows(vt)[0]).toBe('abefgh');

    vt.write('\x1b[1;3H\x1b[2@');
    expect(rows(vt)[0]).toBe('ab  efgh');
  });

  it('should insert and delete lines inside the scroll region only', () => {
    const vt = make(3, 5);
    vt.write('1\r\n2\r\n3\r\n4\r\n5\x1b[2;4r\x1b[2;1H\x1b[L');
    expect(rows(vt)).toEqual(['1', '', '2', '3', '5']);

    vt.write('\x1b[M\x1b[M');
    expect(rows(vt)).toEqual(['1', '3', '', '', '5']);
  });

  it('should not add a deleted line to the scrollback', () => {
    const vt = make(3, 3);
    vt.write('1\r\n2\r\n3\x1b[H\x1b[M');

    expect(vt.scrollbackLength).toBe(0);
  });

  it('should leave no half of a wide character when characters are deleted or inserted over it', () => {
    const wide = (): Emulator => {
      const vt = make(6, 2);
      vt.write(CJK + 'ab');
      return vt;
    };

    // deleting the head: its tail must not move up into its place
    const head = wide();
    head.write('\x1b[1;1H\x1b[P');
    expect(head.line(0)?.chars.slice(0, 3)).toEqual([' ', 'a', 'b']);

    // inserting at the tail: both halves go, and nothing is left behind the gap
    const gap = wide();
    gap.write('\x1b[1;2H\x1b[@');
    expect(gap.line(0)?.chars.slice(0, 4)).toEqual([' ', ' ', ' ', 'a']);

    // pushing a head off the end takes its tail with it
    const end = make(4, 2);
    end.write('ab' + CJK + '\x1b[1;1H\x1b[@');
    expect(end.line(0)?.chars).toEqual([' ', 'a', 'b', ' ']);
  });

  it('should leave no half of a wide character at the edges either operation can reach', () => {
    const vt = make(6, 2);
    vt.write(CJK + 'ab' + CJK);

    // DCH with the cursor on a tail: the head loses its tail and goes
    vt.write('\x1b[1;2H\x1b[P');
    expect(vt.line(0)?.chars.slice(0, 5)).toEqual([' ', 'a', 'b', CJK, '']);

    // a count past the line is the rest of the line
    vt.write('\x1b[1;1H\x1b[99P');
    expect(vt.line(0)?.chars).toEqual([' ', ' ', ' ', ' ', ' ', ' ']);

    // at the last column, on the tail of a character that fills the end of the line
    const end = make(4, 2);
    end.write('ab' + CJK + '\x1b[1;4H\x1b[@');
    expect(end.line(0)?.chars).toEqual(['a', 'b', ' ', ' ']);
    end.write('\x1b[1;1H' + CJK + 'a' + CJK + '\x1b[1;4H\x1b[P');
    expect(end.line(0)?.chars).toEqual([CJK, '', 'a', ' ']);
  });

  it('should blank the tail it lands on when a wide character wraps over the last column', () => {
    const vt = make(2, 3);
    vt.write(CJK + '\x1b[1;2H' + CJK);

    expect(vt.line(0)?.chars).toEqual([' ', ' ']);
    expect(vt.line(1)?.chars).toEqual([CJK, '']);
  });

  it('should give a character with a column of its own a cell when the cluster is full', () => {
    const vt = make(8, 2);
    const man = String.fromCodePoint(0x1f468);
    vt.write('a' + ACUTE.repeat(30) + ZWJ + man + 'z');

    expect(vt.line(0)?.chars[0].length).toBeLessThanOrEqual(32);
    expect(vt.line(0)?.chars.slice(1, 4)).toEqual([man, '', 'z']);
  });

  it('should take the tail of a wide character when an erase takes its head, and the head when it takes the tail', () => {
    const wide = (): Emulator => {
      const vt = make(6, 2);
      vt.write('a' + CJK + 'b');
      return vt;
    };

    // EL 1 to the head (column 1): the tail at column 2 must not be left behind
    const upTo = wide();
    upTo.write('\x1b[1;2H\x1b[1K');
    expect(upTo.line(0)?.chars.slice(0, 4)).toEqual([' ', ' ', ' ', 'b']);

    // ECH over `a` and the head
    const chars = wide();
    chars.write('\x1b[1;1H\x1b[2X');
    expect(chars.line(0)?.chars.slice(0, 4)).toEqual([' ', ' ', ' ', 'b']);

    // EL 0 from the tail (column 2): the head at column 1 goes with it
    const from = wide();
    from.write('\x1b[1;3H\x1b[K');
    expect(from.line(0)?.chars.slice(0, 4)).toEqual(['a', ' ', ' ', ' ']);
  });

  it('should erase with the background the pen has set', () => {
    const vt = make(4, 2);
    vt.write('\x1b[44m\x1b[2J');

    expect(look(vt, 3, 1).bg).toBe(palette(4));
  });
});

describe('scroll regions', () => {
  it('should scroll only inside the region, and send nothing to the scrollback', () => {
    const vt = make(3, 5);
    vt.write('1\r\n2\r\n3\r\n4\r\n5\x1b[2;4r\x1b[4;1H\n');

    expect(rows(vt)).toEqual(['1', '3', '4', '', '5']);
    expect(vt.scrollbackLength).toBe(0);
  });

  it('should send the top of a region that starts at the top to the scrollback', () => {
    const vt = make(3, 5);
    vt.write('1\r\n2\r\n3\r\n4\r\n5\x1b[1;4r\x1b[4;1H\n');

    expect(rows(vt)).toEqual(['2', '3', '4', '', '5']);
    expect(vt.scrollbackLength).toBe(1);
  });

  it('should home the cursor when a region is set, and count rows from it in origin mode', () => {
    const vt = make(3, 5);
    vt.write('\x1b[2;4r\x1b[?6h\x1b[1;1HX\x1b[99;1HY');

    expect(rows(vt)).toEqual(['', 'X', '', 'Y', '']);
  });

  it('should take a region whose bottom is past the screen as ending at the screen', () => {
    const vt = make(3, 5);
    vt.write('a\r\nb\r\nc\r\nd\r\ne\x1b[1;3r\x1b[1;24r\x1b[5;1H\nX');

    // the new region is the whole screen, so the LF at the bottom scrolls it all
    expect(rows(vt)).toEqual(['b', 'c', 'd', 'e', 'X']);
  });

  it('should refuse a region of one row and reset on a bare DECSTBM', () => {
    const vt = make(3, 5);
    vt.write('\x1b[2;2r');
    expect(vt.cursor).toMatchObject({ x: 0, y: 0 });

    vt.write('\x1b[2;4r\x1b[r\x1b[5;1H\nz');
    expect(rows(vt)[4]).toBe('z');
  });

  it('should scroll the region on SU and SD', () => {
    const vt = make(3, 4);
    vt.write('1\r\n2\r\n3\r\n4\x1b[2S');
    expect(rows(vt)).toEqual(['3', '4', '', '']);

    vt.write('\x1b[T');
    expect(rows(vt)).toEqual(['', '3', '4', '']);
  });
});

describe('colours and attributes', () => {
  it('should set the sixteen colours, bright ones included', () => {
    const vt = make();
    vt.write('\x1b[31;42ma\x1b[91;104mb\x1b[39;49mc');

    expect(look(vt, 0, 0)).toMatchObject({ bg: palette(2), fg: palette(1) });
    expect(look(vt, 1, 0)).toMatchObject({ bg: palette(12), fg: palette(9) });
    expect(look(vt, 2, 0)).toMatchObject({ bg: DEFAULT_COLOR, fg: DEFAULT_COLOR });
  });

  it('should set a 256-colour and a truecolor, in the semicolon and the colon forms', () => {
    const vt = make();
    vt.write(
      '\x1b[38;5;208ma\x1b[48;2;10;20;30mb\x1b[38:5:99mc\x1b[38:2::1:2:3md\x1b[38:2:4:5:6me'
    );

    expect(look(vt, 0, 0).fg).toBe(palette(208));
    expect(look(vt, 1, 0).bg).toBe(rgb(10, 20, 30));
    expect(look(vt, 2, 0).fg).toBe(palette(99));
    expect(look(vt, 3, 0).fg).toBe(rgb(1, 2, 3));
    expect(look(vt, 4, 0).fg).toBe(rgb(4, 5, 6));
  });

  it('should not read the channels of a semicolon colour as attributes', () => {
    const vt = make();
    // a `0` in the channels is a reset if it is read as a parameter of its own
    vt.write('\x1b[1;38;2;255;0;0mx');

    expect(look(vt, 0, 0)).toMatchObject({ attrs: ATTR.bold, fg: rgb(255, 0, 0) });
  });

  it('should take six parameters for a semicolon truecolor only when the colour space is empty', () => {
    const vt = make();
    vt.write('\x1b[1;38;2;;255;0;0mx\x1b[38;2;1;255;0;1my');

    expect(look(vt, 0, 0)).toMatchObject({ attrs: ATTR.bold, fg: rgb(255, 0, 0) });
    // five parameters with a non-empty first one: it is the red, and what follows is attributes
    expect(look(vt, 1, 0)).toMatchObject({ attrs: ATTR.bold, fg: rgb(1, 255, 0) });
  });

  it('should ignore a colour that is out of range without losing the parameters after it', () => {
    const vt = make();
    vt.write('\x1b[38;5;300;1mx');

    expect(look(vt, 0, 0)).toMatchObject({ attrs: ATTR.bold, fg: DEFAULT_COLOR });
  });

  it('should set and clear each attribute', () => {
    const vt = make(10, 2);
    vt.write('\x1b[1;2;3;4;7;8;9;53mx');
    expect(look(vt, 0, 0).attrs).toBe(
      ATTR.bold |
        ATTR.dim |
        ATTR.italic |
        ATTR.underline |
        ATTR.inverse |
        ATTR.hidden |
        ATTR.strikethrough |
        ATTR.overline
    );

    vt.write('\x1b[22;23;24;27;28;29;55my');
    expect(look(vt, 1, 0).attrs).toBe(0);
  });

  it('should turn an underline off with 4:0 and on with any other style of it', () => {
    const vt = make();
    vt.write('\x1b[4:3ma\x1b[4:0mb');

    expect(look(vt, 0, 0).attrs).toBe(ATTR.underline);
    expect(look(vt, 1, 0).attrs).toBe(0);
  });

  it('should reset everything on SGR 0 and on an empty SGR', () => {
    const vt = make();
    vt.write('\x1b[1;31ma\x1b[0mb\x1b[1;31mc\x1b[md');

    expect(look(vt, 1, 0)).toMatchObject({ attrs: 0, fg: DEFAULT_COLOR });
    expect(look(vt, 3, 0)).toMatchObject({ attrs: 0, fg: DEFAULT_COLOR });
  });

  it('should skip the underline colour without disturbing the parameters around it', () => {
    const vt = make();
    vt.write('\x1b[58;2;1;2;3;1mx');

    expect(look(vt, 0, 0)).toMatchObject({ attrs: ATTR.bold, fg: DEFAULT_COLOR });
  });
});

describe('hyperlinks and titles', () => {
  it('should link the cells written between an open and a close', () => {
    const vt = make(10, 2);
    vt.write('a\x1b]8;;https://example.com\x1b\\bc\x1b]8;;\x1b\\d');

    expect(look(vt, 0, 0).link).toBe('');
    expect(look(vt, 1, 0).link).toBe('https://example.com');
    expect(look(vt, 2, 0).link).toBe('https://example.com');
    expect(look(vt, 3, 0).link).toBe('');
  });

  describe('the link table', () => {
    /** The most links one emulator names, which is what a cell's index can hold. */
    const MAX = 0xffff;
    /** A row's worth of text linked to a target, and the link closed. */
    const link = (url: string, text: string): string => `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`;
    /** Opens `count` distinct links, one per cell, overwriting the first cell of the current row. */
    const churn = (vt: Emulator, count: number, tag = 'churn'): void => {
      for (let i = 0; i < count; i += 500) {
        let chunk = '';
        for (let j = i; j < Math.min(count, i + 500); j++) {
          chunk += '\r' + link(`https://example.com/${tag}/${j}`, 'x');
        }
        vt.write(chunk);
      }
    };

    it('should keep taking new links past what one table holds, when the old ones are gone', () => {
      const vt = make(10, 2, 0);
      churn(vt, MAX * 3);
      vt.write('\r' + link('https://example.com/last', 'z'));

      expect(look(vt, 0, 0).link).toBe('https://example.com/last');
    });

    it('should never hand a held index to another link', () => {
      const vt = make(10, 3, 0);
      vt.write(link('https://example.com/held', 'h') + '\r\n');
      churn(vt, MAX * 2);

      expect(look(vt, 0, 0).link).toBe('https://example.com/held');
      expect(look(vt, 0, 1).link).toBe('https://example.com/churn/' + (MAX * 2 - 1));
    });

    it('should keep the links of cells that have scrolled into the history', () => {
      const vt = make(10, 2, 10);
      vt.write(link('https://example.com/old', 'o') + '\r\n\r\n');
      expect(vt.scrollbackLength).toBe(1);
      churn(vt, MAX * 2);

      expect(vt.line(-1)?.link[0]).not.toBe(0);
      expect(vt.link(vt.line(-1)?.link[0] ?? 0)).toBe('https://example.com/old');
    });

    it('should keep the links of the alternate screen while a sweep runs on it', () => {
      const vt = make(10, 2, 0);
      vt.write('\x1b[?1049h' + link('https://example.com/alt', 'a') + '\r\n');
      churn(vt, MAX * 2);

      expect(look(vt, 0, 0).link).toBe('https://example.com/alt');
    });

    it('should keep the link of a pen saved on the alternate screen', () => {
      const vt = make(10, 2, 0);
      vt.write('\x1b[?1049h\x1b]8;;https://example.com/altsaved\x1b\\\x1b7\x1b]8;;\x1b\\');
      churn(vt, MAX * 2);
      vt.write('\x1b8s');

      expect(look(vt, 0, 0).link).toBe('https://example.com/altsaved');
    });

    it('should give a target that was swept away its own index again when it is reopened', () => {
      const vt = make(10, 2, 0);
      vt.write(link('https://example.com/early', 'e') + '\r\n');
      churn(vt, MAX * 2);
      // the first link's cell is overwritten and swept; a new link takes its slot
      vt.write('\x1b[1;1H' + link('https://example.com/taken', 't'));
      vt.write('\x1b[2;1H');
      churn(vt, 5000, 'again');
      vt.write('\x1b[1;2H' + link('https://example.com/early', 'e'));

      expect(look(vt, 0, 0).link).toBe('https://example.com/taken');
      expect(look(vt, 1, 0).link).toBe('https://example.com/early');
    });

    it('should keep the links of the main screen while the alternate one is up', () => {
      const vt = make(10, 2, 0);
      vt.write(link('https://example.com/main', 'm') + '\x1b[?1049h');
      churn(vt, MAX * 2);
      vt.write('\x1b[?1049l');

      expect(look(vt, 0, 0).link).toBe('https://example.com/main');
    });

    it('should keep the link of a pen that was saved while it was open', () => {
      const vt = make(10, 2, 0);
      vt.write('\x1b]8;;https://example.com/saved\x1b\\\x1b7\x1b]8;;\x1b\\');
      churn(vt, MAX * 2);
      vt.write('\x1b8s');

      expect(look(vt, 0, 0).link).toBe('https://example.com/saved');
    });

    it('should stop dropping links once a sweep has freed room, however long it ran before', () => {
      const vt = make(10, 2, 0);
      churn(vt, MAX + 100);
      // the screen holds one link now: everything else was free to go
      vt.write('\r\n' + link('https://example.com/after', 'a'));

      expect(look(vt, 0, 1).link).toBe('https://example.com/after');
    });

    it('should not sweep once per link when every slot is held by a cell', () => {
      // 70 columns by 1000 rows of history is more cells than there are indices
      const vt = make(70, 20, 1000);
      for (let y = 0; y < 1000; y++) {
        let row = '';
        for (let x = 0; x < 70; x++) {
          row += link(`https://example.com/${y}/${x}`, 'x');
        }
        vt.write(row + '\r\n');
      }
      const first = vt.line(-vt.scrollbackLength)!;
      const cells = first.link;
      const held = (x: number): string => vt.link(cells[x]);
      // a sweep reads `link` off every line of the history and nothing else does, since
      // the writes below touch the screen: so the reads of this one line are the sweeps,
      // which is counted here rather than timed
      let sweeps = 0;
      Object.defineProperty(first, 'link', {
        get: () => {
          sweeps++;
          return cells;
        },
      });
      vt.write(link('https://example.com/new', 'n'));
      churn(vt, 100_000, 'more');

      // the table is full of live links, so what was open at the start is intact
      expect(held(0)).toMatch(/^https:\/\/example.com\/\d+\/0$/);
      // and a full table does not sweep once per link: a sweep that finds no room lets
      // the next 4,096 new links by, so 100,001 of them are at most 25 sweeps, not 100,001
      expect(sweeps).toBeGreaterThan(0);
      expect(sweeps).toBeLessThanOrEqual(Math.ceil(100_001 / 4096));
    });
  });

  describe('a child holding 1 GB through the size of its links', () => {
    /** The budget, and a target long enough that exactly 1,000 of them fill it. */
    const BUDGET = 8_000_000;
    const LONG = 8000;
    const FIT = BUDGET / LONG;

    const link = (url: string): string => `\x1b]8;;${url}\x1b\\x\x1b]8;;\x1b\\`;
    const target = (tag: string, i: number): string =>
      `https://example.com/${tag}/${i}/`.padEnd(LONG, 'a');
    /** Writes `count` distinct long links, one per cell. */
    const fill = (vt: Emulator, tag: string, count: number): void => {
      for (let i = 0; i < count; i++) {
        vt.write(link(target(tag, i)));
      }
    };
    /** How many cells on the screen have a link. */
    const linked = (vt: Emulator): number => {
      let count = 0;
      for (let y = 0; y < vt.rows; y++) {
        count += vt.line(y)!.link.filter((index) => index !== 0).length;
      }
      return count;
    };
    /** A screen with room for more long links than the budget, and no history. */
    const screen = (): Emulator => make(100, 20, 0);
    /**
     * Counts the sweeps from here on: a sweep reads `link` off every line of the
     * history and the writes to the screen read none of them.
     */
    const countSweeps = (vt: Emulator): (() => number) => {
      const first = vt.line(-vt.scrollbackLength)!;
      const cells = first.link;
      let sweeps = 0;
      Object.defineProperty(first, 'link', {
        get: () => {
          sweeps++;
          return cells;
        },
      });
      return () => sweeps;
    };
    /** Overwrites one cell with `count` distinct short links. */
    const churn = (vt: Emulator, count: number): void => {
      for (let i = 0; i < count; i += 500) {
        let chunk = '';
        for (let j = i; j < Math.min(count, i + 500); j++) {
          chunk += '\r' + link(`https://example.com/short/${j}`);
        }
        vt.write(chunk);
      }
    };

    it('should draw the text without its link once the targets reach the budget', () => {
      const vt = screen();
      fill(vt, 'a', FIT + 100);

      expect(linked(vt)).toBe(FIT);
      expect(rows(vt)[10]).toBe('x'.repeat(100));
    });

    it('should count a repeated link once', () => {
      const vt = screen();
      vt.write(link(target('same', 0)).repeat(1500));
      vt.write('\x1b[2J\x1b[H' + link(target('same', 0)));
      fill(vt, 'a', FIT);

      // the repeated one and 999 others
      expect(linked(vt)).toBe(FIT);
    });

    it('should subtract exactly what a sweep frees', () => {
      const vt = screen();
      // every target dead, which the sweep trims off the end of the table
      fill(vt, 'a', FIT);
      vt.write('\x1b[2J\x1b[H');
      fill(vt, 'b', FIT);
      expect(linked(vt)).toBe(FIT);

      // the last one live, so the sweep frees the slots under it
      vt.write('\x1b[H' + ' '.repeat(FIT - 1));
      expect(linked(vt)).toBe(1);
      vt.write('\x1b[H');
      fill(vt, 'c', FIT - 1);
      expect(linked(vt)).toBe(FIT);
      vt.write('\x1b[15;1H' + link(target('over', 0)));
      expect(linked(vt)).toBe(FIT);
    });

    it('should start the budget again on a reset that leaves no history', () => {
      const vt = screen();
      fill(vt, 'a', FIT);
      const held = vt.line(0)!.link[0]!;
      // one over, which sweeps, frees nothing and holds the next sweep off
      fill(vt, 'over', 1);
      vt.reset();

      expect(vt.link(held)).toBe('');
      fill(vt, 'b', FIT + 1);
      expect(linked(vt)).toBe(FIT);
    });

    it('should keep the links the history holds through a reset', () => {
      const vt = make(10, 2, 10);
      vt.write(link('https://example.com/old') + '\r\n\r\n');
      vt.reset();

      expect(vt.link(vt.line(-1)!.link[0]!)).toBe('https://example.com/old');
    });

    it('should not sweep once per link when the budget is full', () => {
      const vt = make(100, 20, 100);
      fill(vt, 'a', FIT);
      vt.write('\r\n'.repeat(30));
      const sweeps = countSweeps(vt);
      churn(vt, 20_000);

      expect(sweeps()).toBeGreaterThan(0);
      expect(sweeps()).toBeLessThanOrEqual(Math.ceil(20_000 / 4096));
    });

    it('should not sweep every few links when the budget is nearly all live', () => {
      const vt = make(100, 20, 100);
      // room for one more long target, or a couple of hundred short ones
      fill(vt, 'a', FIT - 1);
      vt.write('\r\n'.repeat(30));
      const sweeps = countSweeps(vt);
      churn(vt, 20_000);

      expect(sweeps()).toBeGreaterThan(0);
      expect(sweeps()).toBeLessThanOrEqual(Math.ceil(20_000 / 4096) + 1);
    });

    it('should not keep the parameters a short target was sent with', () => {
      // a slice keeps the whole OSC string alive, so what was counted was not what
      // was kept (Node 26 hides it: its Map lookup happens to drop the parent)
      setFlagsFromString('--expose-gc');
      const gc = runInNewContext('gc') as () => void;
      const used = (): number => {
        gc();
        gc();
        return process.memoryUsage().heapUsed;
      };
      const vt = make();
      const params = 'id=' + 'p'.repeat(8000);
      const before = used();
      for (let i = 0; i < 2000; i++) {
        vt.write(`\x1b]8;${params};https://example.com/${i}\x1b\\x`);
      }

      // 16 MB of parameters were sent
      expect(used() - before).toBeLessThan(8_000_000);
      expect(vt.link(vt.line(vt.cursor.y)!.link[0]!)).toContain('https://example.com/');
    });
  });

  it('should not keep the write a title came in', () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    const used = (): number => {
      gc();
      gc();
      return process.memoryUsage().heapUsed;
    };
    const before = used();
    const held = Array.from({ length: 20 }, (_, i) => {
      const vt = make();
      // 1 MB in the same write, in a string nothing prints
      vt.write(
        `\x1b]0;a title long enough to be a slice ${i}\x07\x1bP${'p'.repeat(1 << 20)}\x1b\\`
      );
      return vt;
    });

    expect(used() - before).toBeLessThan(8_000_000);
    expect(held[19]!.title).toBe('a title long enough to be a slice 19');
  });

  it('should refuse a link target with a control character in it', () => {
    const vt = make();
    vt.write('\x1b]8;;http://x/\x7fy\x07z');

    expect(look(vt, 0, 0).link).toBe('');
  });

  it('should report a title with control and format characters taken out', () => {
    const vt = make();
    const titles: string[] = [];
    vt.on('title', (title) => titles.push(title));
    vt.write('\x1b]0;my' + RLO + ' title\x07\x1b]2;second\x1b\\');

    expect(titles).toEqual(['my title', 'second']);
    expect(vt.title).toBe('second');
  });

  it.each([
    ['ESC c', (vt: Emulator) => vt.write('\x1bc')],
    ['reset()', (vt: Emulator) => vt.reset()],
  ])('should say a title is gone when %s clears it', (_name, reset) => {
    const vt = make();
    const titles: string[] = [];
    const seen: string[] = [];
    vt.on('title', (title) => {
      titles.push(title);
      seen.push(`${vt.title}|${rows(vt)[0]}`);
    });
    vt.write('\x1b]2;hello\x07x');
    seen.length = 0;

    reset(vt);
    reset(vt);

    expect(titles).toEqual(['hello', '']);
    expect(seen).toEqual(['|']);
  });

  it('should not report a title a reset had none of to clear', () => {
    const vt = make();
    const titles: string[] = [];
    vt.on('title', (title) => titles.push(title));
    vt.write('x\x1bc');
    vt.reset();
    expect(titles).toEqual([]);

    // a program that set its title to nothing has none to clear either
    vt.write('\x1b]2;\x07\x1bc');
    expect(titles).toEqual(['']);
  });

  it('should ring the bell, and not print it', () => {
    const vt = make();
    let rang = 0;
    vt.on('bell', () => rang++);
    vt.write('a\x07b');

    expect(rang).toBe(1);
    expect(rows(vt)[0]).toBe('ab');
  });

  it('should ignore an OSC it does not implement, the clipboard one included', () => {
    const vt = make();
    vt.write('a\x1b]52;c;aGVsbG8=\x07\x1b]4;1;rgb:ff/00/00\x07b');

    expect(rows(vt)[0]).toBe('ab');
  });
});

describe('modes', () => {
  it('should switch to the alternate screen, leave the main one as it was, and come back', () => {
    const vt = make(6, 3);
    vt.write('main\x1b[2;3H');
    vt.write('\x1b[?1049h');

    expect(vt.altScreen).toBe(true);
    expect(rows(vt)).toEqual(['', '', '']);
    vt.write('alt text\x1b[?1049l');
    expect(vt.altScreen).toBe(false);
    expect(rows(vt)).toEqual(['main', '', '']);
    expect(vt.cursor).toMatchObject({ x: 2, y: 1 });
  });

  it('should count the rows that moved into the history, and go on counting once it is full', () => {
    const vt = make(5, 2, 3);
    vt.write('1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7');

    expect(vt.scrolled).toBe(5);
    expect(vt.scrollbackLength).toBe(3);
    vt.resize(5, 4);
    expect(vt.scrolled).toBe(3);
  });

  it('should keep no scrollback on the alternate screen', () => {
    const vt = make(5, 2);
    vt.write('\x1b[?1049h1\r\n2\r\n3\r\n4');

    expect(vt.scrollbackLength).toBe(0);
    vt.write('\x1b[?1049l');
    expect(vt.scrollbackLength).toBe(0);
  });

  it('should start the alternate screen blank each time it is entered', () => {
    const vt = make(6, 2);
    vt.write('\x1b[?1049hfirst\x1b[?1049l\x1b[?1049h');

    expect(rows(vt)).toEqual(['', '']);
  });

  it('should hide and show the cursor', () => {
    const vt = make();
    vt.write('\x1b[?25l');
    expect(vt.cursor.visible).toBe(false);
    vt.write('\x1b[?25h');
    expect(vt.cursor.visible).toBe(true);
  });

  it('should take a cursor shape and blink from DECSCUSR', () => {
    const vt = make();
    vt.write('\x1b[6 q');
    expect(vt.cursor).toMatchObject({ blink: false, shape: 'bar' });
    vt.write('\x1b[3 q');
    expect(vt.cursor).toMatchObject({ blink: true, shape: 'underline' });
    vt.write('\x1b[0 q');
    expect(vt.cursor).toMatchObject({ blink: true, shape: 'block' });
  });

  it('should record application cursor keys, the keypad, bracketed paste and focus events', () => {
    const vt = make();
    vt.write('\x1b[?1h\x1b=\x1b[?2004h\x1b[?1004h');

    expect(vt.modes).toMatchObject({
      appCursor: true,
      appKeypad: true,
      bracketedPaste: true,
      focusEvents: true,
    });
    vt.write('\x1b[?1l\x1b>\x1b[?2004l\x1b[?1004l');
    expect(vt.modes).toMatchObject({
      appCursor: false,
      appKeypad: false,
      bracketedPaste: false,
      focusEvents: false,
    });
  });

  it('should have alternate scroll on until the program turns it off, and on again after a soft reset', () => {
    const vt = make();
    expect(vt.modes.alternateScroll).toBe(true);
    vt.write('\x1b[?1007l');
    expect(vt.modes.alternateScroll).toBe(false);
    vt.write('\x1b[?1007h');
    expect(vt.modes.alternateScroll).toBe(true);

    vt.write('\x1b[?1007l\x1b[!p');
    expect(vt.modes.alternateScroll).toBe(true);
  });

  it('should record synchronized output, and clear it on a soft reset', () => {
    const vt = make();
    expect(vt.modes.syncOutput).toBe(false);
    vt.write('\x1b[?2026h');
    expect(vt.modes.syncOutput).toBe(true);
    vt.write('\x1b[?2026l');
    expect(vt.modes.syncOutput).toBe(false);

    vt.write('\x1b[?2026h\x1b[!p');
    expect(vt.modes.syncOutput).toBe(false);
  });

  it('should count the frames begun, so a frame that ended and another that began in one write show', () => {
    const vt = make();
    vt.write('\x1b[?2026h\x1b[?2026h');
    expect(vt.syncFrames).toBe(1);
    vt.write('\x1b[?2026l\x1b[?2026h');

    expect(vt.syncFrames).toBe(2);
    expect(vt.modes.syncOutput).toBe(true);
  });

  it('should go on applying output while a frame is held, since only the view waits', () => {
    const vt = make();
    vt.write('\x1b[?2026hhello');

    expect(rows(vt)[0]).toBe('hello');
  });

  it('should record which mouse events were asked for, and how they are written', () => {
    const vt = make();
    vt.write('\x1b[?1000h');
    expect(vt.modes.mouse).toBe('normal');
    vt.write('\x1b[?1002h');
    expect(vt.modes.mouse).toBe('button');
    vt.write('\x1b[?1003h\x1b[?1006h');
    expect(vt.modes).toMatchObject({ mouse: 'any', mouseEncoding: 'sgr' });
    vt.write('\x1b[?1003l\x1b[?1006l');
    expect(vt.modes).toMatchObject({ mouse: 'none', mouseEncoding: 'x10' });
  });

  it('should insert rather than overwrite in insert mode, and turn a line feed into a new line in LNM', () => {
    const vt = make();
    vt.write('abc\x1b[1;1H\x1b[4hX');
    expect(rows(vt)[0]).toBe('Xabc');

    vt.write('\x1b[20h\x1b[2;3Hy\nz');
    expect(rows(vt)[2]).toBe('z');
  });

  it('should fill the screen for the alignment test', () => {
    const vt = make(3, 2);
    vt.write('\x1b#8');

    expect(rows(vt)).toEqual(['EEE', 'EEE']);
  });

  it('should tell its listeners once about a full reset inside one write', () => {
    const vt = make();
    let changes = 0;
    vt.on('change', () => changes++);
    vt.write('text\x1bcmore');

    expect(changes).toBe(1);
  });

  it('should restore a default pen when nothing was saved', () => {
    const vt = make();
    vt.write('\x1b[31m\x1b8x');

    expect(look(vt, 0, 0).fg).toBe(DEFAULT_COLOR);
  });

  it('should return everything to its defaults on a soft reset and on a full one', () => {
    const vt = make();
    vt.write('\x1b[?1h\x1b[31m\x1b[?25l\x1b[!p');
    expect(vt.modes.appCursor).toBe(false);
    expect(vt.cursor.visible).toBe(true);
    vt.write('x');
    expect(look(vt, 0, 0).fg).toBe(DEFAULT_COLOR);

    vt.write('text\x1bc');
    expect(rows(vt)).toEqual(['', '', '', '']);
    expect(vt.cursor).toMatchObject({ x: 0, y: 0 });
  });
});

describe('what the terminal says back', () => {
  function replies(vt: Emulator): string[] {
    const out: string[] = [];
    vt.on('reply', (data) => out.push(data));
    return out;
  }

  it('should answer a mode query, so a program can find out that synchronized output is here', () => {
    const vt = make();
    const out = replies(vt);
    vt.write('\x1b[?2026$p\x1b[?2026h\x1b[?2026$p\x1b[?2026l\x1b[?2026$p');

    expect(out).toEqual(['\x1b[?2026;2$y', '\x1b[?2026;1$y', '\x1b[?2026;2$y']);
  });

  it('should answer a mode query for alternate scroll with what is set', () => {
    const vt = make();
    const out = replies(vt);
    vt.write('\x1b[?1007$p\x1b[?1007l\x1b[?1007$p');

    expect(out).toEqual(['\x1b[?1007;1$y', '\x1b[?1007;2$y']);
  });

  it('should answer a mode query with what is true of the modes it implements and 0 for the rest', () => {
    const vt = make();
    const out = replies(vt);
    vt.write('\x1b[?2004h\x1b[?2004$p\x1b[?1049h\x1b[?1049$p\x1b[?25$p\x1b[?7$p\x1b[?9999$p');
    vt.write('\x1b[4$p\x1b[4h\x1b[4$p\x1b[?$p');

    expect(out).toEqual([
      '\x1b[?2004;1$y',
      '\x1b[?1049;1$y',
      '\x1b[?25;1$y',
      '\x1b[?7;1$y',
      '\x1b[?9999;0$y',
      '\x1b[4;2$y',
      '\x1b[4;1$y',
      '\x1b[?0;0$y',
    ]);
  });

  it('should answer a cursor position report with one-based coordinates', () => {
    const vt = make();
    const out = replies(vt);
    vt.write('\x1b[3;5H\x1b[6n');

    expect(out).toEqual(['\x1b[3;5R']);
  });

  it('should count the row from the region in origin mode', () => {
    const vt = make(10, 6);
    const out = replies(vt);
    vt.write('\x1b[3;5r\x1b[?6h\x1b[2;1H\x1b[6n');

    expect(out).toEqual(['\x1b[2;1R']);
  });

  it('should answer the status report and both device attribute requests', () => {
    const vt = make();
    const out = replies(vt);
    vt.write('\x1b[5n\x1b[c\x1b[>c');

    expect(out).toEqual(['\x1b[0n', '\x1b[?1;2c', '\x1b[>0;0;0c']);
  });

  it('should answer the text area size report', () => {
    const vt = make(30, 12);
    const out = replies(vt);
    vt.write('\x1b[18t');

    expect(out).toEqual(['\x1b[8;12;30t']);
  });

  it('should answer nothing it does not know', () => {
    const vt = make();
    const out = replies(vt);
    vt.write('\x1b[?99n\x1b[=c\x1b[99t');

    expect(out).toEqual([]);
  });
});

describe('resizing', () => {
  it('should cut and pad lines to the new width without reflowing them', () => {
    const vt = make(6, 2);
    vt.write('abcdef');
    vt.resize(3, 2);
    expect(rows(vt)[0]).toBe('abc');

    vt.resize(8, 2);
    expect(rows(vt)[0]).toBe('abc');
    expect(vt.cols).toBe(8);
  });

  it('should keep the cursor on the screen, sending rows to the history when it shrinks', () => {
    const vt = make(5, 4);
    vt.write('1\r\n2\r\n3\r\n4');
    vt.resize(5, 2);

    expect(rows(vt)).toEqual(['3', '4']);
    expect(vt.scrollbackLength).toBe(2);
    expect(vt.cursor.y).toBe(1);
  });

  it('should take rows back from the history when it grows', () => {
    const vt = make(5, 2);
    vt.write('1\r\n2\r\n3\r\n4');
    expect(vt.scrollbackLength).toBe(2);
    vt.resize(5, 4);

    expect(rows(vt)).toEqual(['1', '2', '3', '4']);
    expect(vt.scrollbackLength).toBe(0);
    expect(vt.cursor.y).toBe(3);
  });

  it('should clamp the cursor and reset the scroll region', () => {
    const vt = make(10, 6);
    vt.write('\x1b[2;4r\x1b[6;10H');
    vt.resize(4, 3);

    expect(vt.cursor.x).toBeLessThan(4);
    expect(vt.cursor.y).toBeLessThan(3);
    vt.write('\x1b[3;1H\nz');
    expect(rows(vt)[2]).toBe('z');
  });

  it('should resize the alternate screen with the main one behind it', () => {
    const vt = make(6, 3);
    vt.write('main\x1b[?1049halt');
    vt.resize(8, 5);
    expect(rows(vt)).toHaveLength(5);
    vt.write('\x1b[?1049l');

    expect(rows(vt)[0]).toBe('main');
    expect(rows(vt)).toHaveLength(5);
  });

  it('should keep the rows around the saved cursor when the alternate screen shrinks', () => {
    const vt = make(5, 4);
    vt.write('1\r\n2\r\n3\r\n$ ');
    vt.write('\x1b[?1049halt');
    vt.resize(5, 2);
    vt.write('\x1b[?1049l');

    expect(rows(vt)).toEqual(['3', '$']);
    expect(vt.cursor).toMatchObject({ x: 2, y: 1 });
    expect(vt.scrollbackLength).toBe(2);
  });

  it('should take rows back for the saved cursor when the alternate screen grows', () => {
    const vt = make(5, 2);
    vt.write('1\r\n2\r\n3\r\n$ ');
    vt.write('\x1b[?1049halt');
    vt.resize(5, 4);
    vt.write('\x1b[?1049l');

    expect(rows(vt)).toEqual(['1', '2', '3', '$']);
    expect(vt.cursor).toMatchObject({ x: 2, y: 3 });
    expect(vt.scrollbackLength).toBe(0);
  });

  it('should cut the main screen at the bottom under 47, whatever an earlier DECSC left', () => {
    const vt = make(5, 6);
    vt.write('a\r\nb\r\nc\r\nd\r\ne\r\nf\x1b7\x1b[2;1H\x1b[?47h');
    vt.resize(5, 3);
    vt.write('\x1b[?47l');

    expect(rows(vt)).toEqual(['a', 'b', 'c']);
    expect(vt.cursor.y).toBe(1);
  });

  it('should cut the main screen at the bottom under 1047, whatever an earlier 1049 left', () => {
    const vt = make(5, 6);
    vt.write('a\r\nb\r\nc\r\nd\r\ne\r\nf\x1b[?1049h\x1b[?1049l\x1b[2;1H\x1b[?1047h');
    vt.resize(5, 3);
    vt.write('\x1b[?1047l');

    expect(rows(vt)).toEqual(['a', 'b', 'c']);
    expect(vt.cursor.y).toBe(1);
  });

  it('should cut the main screen at the bottom when no cursor was saved for it', () => {
    const vt = make(5, 4);
    vt.write('1\r\n2\r\n3\r\n4\x1b[?47h');
    vt.resize(5, 2);
    vt.write('\x1b[?47l');

    expect(rows(vt)).toEqual(['1', '2']);
  });

  it('should refuse a size that is not a whole number of at least one, or is absurd', () => {
    const vt = make();

    expect(() => vt.resize(0, 5)).toThrow(RangeError);
    expect(() => vt.resize(5, 1.5)).toThrow(RangeError);
    expect(() => vt.resize(5, 100_000)).toThrow(RangeError);
    expect(() => createEmulator({ cols: NaN })).toThrow(RangeError);
  });
});

describe('what it tells its listeners', () => {
  it('should say a write changed the screen once, however much it wrote', () => {
    const vt = make();
    let changes = 0;
    vt.on('change', () => changes++);
    vt.write('a\r\nb\r\nc\x1b[2J');

    expect(changes).toBe(1);
  });

  it('should move its version with every change and stop telling a listener that left', () => {
    const vt = make();
    let changes = 0;
    const off = vt.on('change', () => changes++);
    const before = vt.version;
    vt.write('x');
    off();
    vt.write('y');

    expect(vt.version).toBe(before + 2);
    expect(changes).toBe(1);
  });

  it('should not change for an empty write', () => {
    const vt = make();
    const before = vt.version;
    vt.write('');
    vt.write(new Uint8Array());

    expect(vt.version).toBe(before);
  });
});

describe('a listener that throws', () => {
  /** A listener that fails the way a broken app's would. */
  function fail(): never {
    throw new Error('boom');
  }

  it.each([
    ['title', 'BEL-ended', '\x1b]2;hi\x07'],
    ['title', 'ST-ended', '\x1b]2;hi\x1b\\'],
    ['bell', 'on its own', '\x07'],
    ['bell', 'inside an escape sequence', '\x1b\x07[m'],
    ['bell', 'inside a control sequence', '\x1b[2\x07m'],
    ['reply', 'a position report', '\x1b[6n'],
    ['change', 'a write', ''],
  ] as const)(
    'should not stop the vt emulator parsing when a %s listener throws (%s)',
    (event, _, sequence) => {
      const vt = make(20, 3);
      const off = vt.on(event, fail);

      expect(() => vt.write(`a${sequence}b`)).toThrow('boom');
      off();
      vt.write('c\r\nd');

      // the rest of the chunk included, each byte once
      expect(rows(vt)).toEqual(['abc', 'd', '']);
    }
  );

  it('should finish a sequence cut by the chunk a title listener threw in', () => {
    const vt = make(20, 3);
    vt.on('title', fail);

    expect(() => vt.write('\x1b]2;hi\x07\x1b[2;')).toThrow('boom');
    vt.write('3Hx');

    expect(rows(vt)).toEqual(['', '  x', '']);
  });

  it.each([
    ['ESC c', (vt: Emulator) => vt.write('\x1bc')],
    ['reset()', (vt: Emulator) => vt.reset()],
  ])('should finish a full reset by %s when the title listener throws', (_, reset) => {
    const vt = make(20, 3);
    vt.write('\x1b]2;hi\x07old');
    let changes = 0;
    vt.on('change', () => changes++);
    vt.on('title', fail);
    const before = vt.version;

    expect(() => reset(vt)).toThrow('boom');
    expect(rows(vt)).toEqual(['', '', '']);
    expect(vt.title).toBe('');
    expect(vt.version).toBe(before + 1);
    expect(changes).toBe(1);
  });

  it.each([
    ['resize()', (vt: Emulator) => vt.resize(30, 3), [30, 1]],
    ['clearScrollback()', (vt: Emulator) => vt.clearScrollback(), [20, 0]],
  ])('should throw out of %s, after the call is done', (_, call, size) => {
    const vt = make(20, 3);
    vt.write('1\r\n2\r\n3\r\n4');
    const off = vt.on('change', fail);

    expect(() => call(vt)).toThrow('boom');
    off();
    expect([vt.cols, vt.scrollbackLength]).toEqual(size);
    // the failure was thrown once and is not kept for the next call
    expect(() => vt.write('x')).not.toThrow();
  });

  it('should call the listeners after it, and throw the first failure', () => {
    const vt = make(20, 3);
    const replies: string[] = [];
    vt.on('reply', fail);
    vt.on('reply', (data) => replies.push(data));
    vt.on('change', () => {
      throw new Error('later');
    });

    expect(() => vt.write('\x1b[5n\x1b[5n')).toThrow('boom');
    expect(replies).toEqual(['\x1b[0n', '\x1b[0n']);
  });

  it.each([
    ['title', 'BEL-ended', '\x1b]2;hi\x07'],
    ['title', 'ST-ended', '\x1b]2;hi\x1b\\'],
    ['reply', 'a status report', '\x1b[5n'],
  ] as const)(
    'should read what a %s listener writes back in as text, not as the sequence (%s)',
    (event, _, sequence) => {
      const vt = make(20, 3);
      vt.on(event, () => vt.write('echo'));
      vt.write(`a${sequence}b`);

      expect(rows(vt)).toEqual(['aechob', '', '']);
    }
  );

  it('should keep its failure through a listener that writes back in', () => {
    const vt = make(20, 3);
    vt.on('title', fail);
    let echoed = false;
    vt.on('bell', () => {
      vt.write('echo');
      echoed = true;
    });

    expect(() => vt.write('\x1b]2;hi\x07\x07')).toThrow('boom');
    // the write made inside did not raise what the one around it was holding
    expect(echoed).toBe(true);
    expect(rows(vt)).toEqual(['echo', '', '']);
  });
});

describe('the Kitty keyboard protocol', () => {
  /** An emulator that collects what it says back. */
  function ask(): { replies: string[]; vt: Emulator } {
    const vt = make();
    const replies: string[] = [];
    vt.on('reply', (data) => replies.push(data));
    return { replies, vt };
  }

  it('should answer the query with the flags in effect, none to begin with', () => {
    const { replies, vt } = ask();
    vt.write('\x1b[?u');
    vt.write('\x1b[>1u\x1b[?u');

    expect(replies).toEqual(['\x1b[?0u', '\x1b[?1u']);
    expect(vt.modes.keyboard).toBe(1);
  });

  it('should go back to what a push replaced when it is popped', () => {
    const { vt } = ask();
    vt.write('\x1b[>1u\x1b[>9u');
    expect(vt.modes.keyboard).toBe(9);

    vt.write('\x1b[<u');
    expect(vt.modes.keyboard).toBe(1);
    vt.write('\x1b[<u');
    expect(vt.modes.keyboard).toBe(0);
  });

  it('should pop several at once, and reset when a pop asks for more than it holds', () => {
    const { vt } = ask();
    vt.write('\x1b[>1u\x1b[>8u\x1b[>9u\x1b[<2u');
    expect(vt.modes.keyboard).toBe(1);

    vt.write('\x1b[<99u');
    expect(vt.modes.keyboard).toBe(0);
    vt.write('\x1b[<u');
    expect(vt.modes.keyboard).toBe(0);
  });

  it('should set, add and remove flags without a push, which a pop then undoes nothing of', () => {
    const { vt } = ask();
    vt.write('\x1b[=1u');
    expect(vt.modes.keyboard).toBe(1);
    vt.write('\x1b[=8;2u');
    expect(vt.modes.keyboard).toBe(9);
    vt.write('\x1b[=1;3u');
    expect(vt.modes.keyboard).toBe(8);
    vt.write('\x1b[=1;1u');
    expect(vt.modes.keyboard).toBe(1);
    // a mode that is not one is ignored
    vt.write('\x1b[=8;9u');
    expect(vt.modes.keyboard).toBe(1);

    vt.write('\x1b[<u');
    expect(vt.modes.keyboard).toBe(0);
  });

  it('should keep only the flags it can write, and answer with those', () => {
    const { replies, vt } = ask();
    // 2 is event types and 4 alternate keys, neither of which a decoded key can carry
    vt.write('\x1b[>31u\x1b[?u');

    expect(replies).toEqual(['\x1b[?25u']);
  });

  it('should give the alternate screen a stack of its own, empty on the way in and out', () => {
    const { vt } = ask();
    vt.write('\x1b[>1u\x1b[?1049h');
    expect(vt.modes.keyboard).toBe(0);

    vt.write('\x1b[>8u');
    expect(vt.modes.keyboard).toBe(8);
    vt.write('\x1b[?1049l');
    expect(vt.modes.keyboard).toBe(1);

    // a program that died in the alternate screen leaves nothing behind
    vt.write('\x1b[?1049h');
    expect(vt.modes.keyboard).toBe(0);
  });

  it('should not grow its stack without limit, and drop the oldest push', () => {
    const { vt } = ask();
    vt.write('\x1b[>8u');
    for (let i = 0; i < 200; i++) {
      vt.write('\x1b[>1u');
    }
    vt.write('\x1b[<100u');

    // the 8 was pushed out, so the 101st pop has nothing to restore
    expect(vt.modes.keyboard).toBe(1);
    vt.write('\x1b[<u');
    expect(vt.modes.keyboard).toBe(0);
  });

  it('should drop it on a soft and a hard reset', () => {
    const { vt } = ask();
    vt.write('\x1b[>1u\x1b[!p');
    expect(vt.modes.keyboard).toBe(0);

    vt.write('\x1b[>1u');
    vt.reset();
    expect(vt.modes.keyboard).toBe(0);
    vt.write('\x1b[<u');
    expect(vt.modes.keyboard).toBe(0);
  });

  it('should print nothing for any of it', () => {
    const { vt } = ask();
    vt.write('\x1b[?u\x1b[>1u\x1b[=1;2u\x1b[<u');

    expect(rows(vt)).toEqual(['', '', '', '']);
  });
});
