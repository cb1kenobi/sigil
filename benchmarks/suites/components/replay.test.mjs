import { replay } from './replay.mjs';
import { describe, expect, it } from 'vitest';

const ESC = String.fromCharCode(0x1b);

describe('replaying what was written to a terminal', () => {
  it('should lay text out in rows', () => {
    expect(replay('one\ntwo\r\nthree').lines).toStrictEqual(['one', 'two', 'three']);
  });

  it('should draw over a line after a carriage return', () => {
    expect(replay('hello\rjy').lines).toStrictEqual(['jyllo']);
  });

  it('should read CSI G, which is how ora and Inquirer return to the start of a line', () => {
    expect(replay(`hello${ESC}[1Gxy`).lines).toStrictEqual(['xyllo']);
  });

  it('should move left by CSI D and right by CSI C, which sigil and Clack use', () => {
    expect(replay(`abcdef${ESC}[3D12${ESC}[1C!`).lines).toStrictEqual(['abc12f!']);
  });

  it('should erase the rest of a line, the whole of it, and down the screen', () => {
    expect(replay(`abcdef\r${ESC}[3C${ESC}[K`).lines).toStrictEqual(['abc']);
    expect(replay(`abc${ESC}[2K`).lines).toStrictEqual([]);
    expect(replay(`one\ntwo\nthree${ESC}[2A\r${ESC}[J`).lines).toStrictEqual([]);
  });

  it('should go up a row and rewrite it', () => {
    expect(replay(`one\ntwo${ESC}[1A\rONE`).lines).toStrictEqual(['ONE', 'two']);
  });

  it('should save and restore the cursor, in both spellings', () => {
    expect(replay(`ab${ESC}7cd${ESC}8X`).lines).toStrictEqual(['abXd']);
    expect(replay(`ab${ESC}[scd${ESC}[uX`).lines).toStrictEqual(['abXd']);
  });

  it('should skip colour, private modes and OSC without drawing them', () => {
    const text = `${ESC}[?25l${ESC}[36mhi${ESC}[39m${ESC}]8;;http://x${ESC}\\!${ESC}[?25h`;

    expect(replay(text).lines).toStrictEqual(['hi!']);
  });

  it('should count a code point outside the BMP as one cell', () => {
    expect(replay('a\u{1F600}b\rX').lines).toStrictEqual(['X\u{1F600}b']);
  });

  it('should drop the empty rows at the end and the spaces at the end of a row', () => {
    expect(replay('abc   \n\n\n').lines).toStrictEqual(['abc']);
  });
});
