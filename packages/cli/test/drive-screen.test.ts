import { footer, screenLines, screenText, styleRuns } from '../src/drive/screen.ts';
import { createEmulator } from '@ttylabs/sigil/vt';
import { describe, expect, it } from 'vitest';

/**
 * How `sigil mcp` turns a screen into the text an agent reads (SIG-1268). The
 * emulator is fed bytes the way a program's output would be, so these are the
 * cells a real run draws without a pty: `drive.test.ts` is the end to end.
 */

const ESC = String.fromCodePoint(0x1b);

describe('screenLines()', () => {
  it('should cut the blank rows below the last one drawn, and keep what is above them', () => {
    const vt = createEmulator({ cols: 20, rows: 6 });
    vt.write('top\r\n\r\nthird');
    expect(screenLines(vt).lines).toStrictEqual(['top', '', 'third']);
  });

  it('should keep the row the cursor is on when it is blank', () => {
    const vt = createEmulator({ cols: 20, rows: 6 });
    vt.write(`line${ESC}[4;1H`);
    expect(screenLines(vt).lines).toHaveLength(4);
  });

  it('should put the history above the screen where it is asked for', () => {
    const vt = createEmulator({ cols: 10, rows: 2 });
    vt.write('one\r\ntwo\r\nthree');
    expect(screenLines(vt, { scrollback: 5 })).toStrictEqual({
      history: 1,
      lines: ['one', 'two', 'three'],
    });
    expect(screenLines(vt).lines).toStrictEqual(['two', 'three']);
  });
});

describe('footer()', () => {
  it('should say where the cursor is, what the title is and whether the program runs', () => {
    const vt = createEmulator({ cols: 20, rows: 6 });
    vt.write(`${ESC}]2;a title${ESC}\\ab\r\nc`);
    expect(footer(vt, undefined)).toBe('-- 20x6 | cursor row 1 col 1 | title "a title" | running');
  });

  it('should say how a program ended', () => {
    const vt = createEmulator({ cols: 20, rows: 6 });
    expect(footer(vt, { code: 3, signal: null })).toContain('exited with code 3');
    expect(footer(vt, { code: null, signal: 'SIGHUP' })).toContain('ended by SIGHUP');
  });

  it('should count the history in the cursor row it reports', () => {
    const vt = createEmulator({ cols: 10, rows: 2 });
    vt.write('one\r\ntwo\r\nthree');
    expect(screenText(vt, undefined, { scrollback: 1 })).toContain(
      'cursor row 2 col 5 | running | 1 lines of history'
    );
  });
});

describe('styleRuns()', () => {
  it("should list nothing for a screen in the terminal's own colours", () => {
    const vt = createEmulator({ cols: 20, rows: 3 });
    vt.write('plain text');
    expect(styleRuns(vt)).toStrictEqual([]);
  });

  it('should list a run of bold, and a palette colour, and a 24-bit one', () => {
    const vt = createEmulator({ cols: 30, rows: 3 });
    vt.write(
      `ab${ESC}[1mBOLD${ESC}[0m ${ESC}[34mblue${ESC}[0m ${ESC}[38;2;255;128;0mgold${ESC}[0m`
    );
    expect(styleRuns(vt)).toStrictEqual([
      'row 0 col 2-5: bold',
      'row 0 col 7-10: fg=ansi:4',
      'row 0 col 12-15: fg=#ff8000',
    ]);
  });

  it('should list a highlighted row of blanks, which is how a focus shows', () => {
    const vt = createEmulator({ cols: 10, rows: 3 });
    vt.write(`${ESC}[2;1H${ESC}[44;37m${' '.repeat(10)}`);
    expect(styleRuns(vt)).toStrictEqual(['row 1 col 0-9: fg=ansi:7 bg=ansi:4']);
  });
});
