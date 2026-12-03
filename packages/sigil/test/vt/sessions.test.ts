import { ATTR, palette } from '../../src/canvas/style.js';
import { createEmulator, type Emulator } from '../../src/vt/emulator.js';
import { SESSIONS } from './sessions.js';
import { describe, expect, it } from 'vitest';

/**
 * Replays what real programs wrote and checks the screen they would have left.
 *
 * The expected screens were read off the emulator once and then checked against
 * what each program showed -- `vim` with its tildes and its scrolled window,
 * `less` with its line numbers in the main screen's scrollback, `nano` with its
 * prompt, `top` redrawn in place -- so they are what a real terminal drew and
 * not merely what this one does today. A change to the emulator that moves one
 * of them is a change to what a program looks like.
 */

interface Expected {
  alt: boolean;
  cursor: [number, number];
  modes: Record<string, boolean | string>;
  screen: string[];
  scrollback: number;
}

const EXPECTED: Record<string, Expected> = {
  vim: {
    alt: true,
    cursor: [17, 2],
    modes: { appCursor: true, appKeypad: true, bracketedPaste: true, focusEvents: true },
    scrollback: 0,
    screen: [
      'line one',
      'line two has a tab      here',
      'third lineappended',
      '~',
      '~',
      '~',
      '~',
      '~',
      '~',
      '~',
      '~',
      '',
    ],
  },
  vimscroll: {
    alt: true,
    cursor: [9, 7],
    modes: { appCursor: true, appKeypad: true, bracketedPaste: true, focusEvents: true },
    scrollback: 0,
    screen: [
      'line 33 of the file, long enough to matter',
      'line 34 of the file, long enough to matter',
      'line 35 of the file, long enough to matter',
      'line 36 of the file, long enough to matter',
      'line 37 of the file, long enough to matter',
      'line 38 of the file, long enough to matter',
      'line 39 of the file, long enough to matter',
      'fresh line',
      'line 40 of the file, long enough to matter',
      '~',
      '~',
      '',
    ],
  },
  less: {
    alt: false,
    cursor: [1, 11],
    modes: { appCursor: true, appKeypad: true },
    scrollback: 3,
    screen: [
      '      4 line 04 of the file, long enough to matter',
      '      5 line 05 of the file, long enough to matter',
      '      6 line 06 of the file, long enough to matter',
      '      7 line 07 of the file, long enough to matter',
      '      8 line 08 of the file, long enough to matter',
      '      9 line 09 of the file, long enough to matter',
      '     10 line 10 of the file, long enough to matter',
      '     11 line 11 of the file, long enough to matter',
      '     12 line 12 of the file, long enough to matter',
      '     13 line 13 of the file, long enough to matter',
      '     14 line 14 of the file, long enough to matter',
      ':',
    ],
  },
  nano: {
    alt: true,
    cursor: [59, 9],
    modes: {},
    scrollback: 0,
    screen: [
      '  UW PICO 5.09          File: sample.txt          Modified',
      '',
      'hello nanoline one',
      'line two has a tab      here',
      'third line',
      '',
      '',
      '',
      '',
      'Save modified buffer (ANSWERING "No" WILL DESTROY CHANGES) ?',
      '          Y Yes',
      '^C Cancel N No',
    ],
  },
  top: {
    alt: true,
    cursor: [74, 13],
    modes: { appCursor: true, appKeypad: true },
    scrollback: 0,
    screen: [
      'Processes: 1015 total, 4 running, 1011 sleeping, 8337 threads          02:50:37',
      'Load Avg: 15.73, 25.79, 16.77  CPU usage: 16.76% user, 5.10% sys, 78.12% idle',
      'SharedLibs: 1045M resident, 171M data, 126M linkedit.',
      'MemRegions: 2417 total, 647M resident, 174M private, 3873M shared.',
      'PhysMem: 40G used (5052M wired, 11G compressor), 7454M unused.',
      'VM: 587T vsize, 57G framework vsize, 31760960(0) swapins, 34898534(0) swapouts.',
      'Networks: packets: 41916554/67G in, 20698094/47G out.',
      'Disks: 94863236/3204G read, 187435785/5036G written.',
      '',
      'PID    COMMAND      %CPU TIME     #TH     #WQ  #POR MEM    PURG CMPRS PGRP',
      '616    WindowServer 33.5 45:31:29 27      4    9325 988M+  0B-  369M- 616',
      '1406   Magnet       13.3 06:16:08 5       3    356  96M    0B   82M   1406',
      '0      kernel_task  8.8  29:44:04 1094/19 0    4    31M+   0B   0B    0',
      '66215  top          8.3  00:01.89 1/1     0    29+  8720K+ 0B   0B    66215',
    ],
  },
  ls: {
    alt: false,
    cursor: [0, 2],
    modes: {},
    scrollback: 0,
    screen: [
      'bin/        libexec/    sbin/       standalone/ X11R6@',
      'lib/        local/      share/      X11@',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ],
  },
  gitlog: {
    alt: false,
    cursor: [0, 3],
    modes: {},
    scrollback: 0,
    screen: [
      '* e238a3d (HEAD -> main) fix a bug in the parser',
      '* 843762f (tag: v1.0) add the parser',
      '* 767880c first commit',
      '',
      '',
      '',
      '',
      '',
    ],
  },
};

function replay(
  name: string,
  feed: (vt: Emulator, text: string) => void = (vt, t) => vt.write(t)
): Emulator {
  const session = SESSIONS[name];
  const vt = createEmulator({ cols: session.cols, rows: session.rows });
  feed(vt, session.text);
  return vt;
}

describe('recorded sessions', () => {
  it.each(Object.keys(EXPECTED))('should leave the screen %s left', (name) => {
    const vt = replay(name);
    const expected = EXPECTED[name];

    expect(vt.text()).toEqual(expected.screen);
    expect(vt.altScreen).toBe(expected.alt);
    expect([vt.cursor.x, vt.cursor.y]).toEqual(expected.cursor);
    expect(vt.scrollbackLength).toBe(expected.scrollback);
    expect(vt.modes).toMatchObject(expected.modes);
  });

  it.each(Object.keys(EXPECTED))(
    'should leave the same screen for %s however the output was cut up',
    (name) => {
      const whole = replay(name);
      const chars = replay(name, (vt, text) => {
        for (const ch of text) {
          vt.write(ch);
        }
      });
      // as bytes, cut at every seventh, which falls inside a multi-byte
      // character wherever the text has one
      const bytes = replay(name, (vt, text) => {
        const data = new TextEncoder().encode(text);
        for (let i = 0; i < data.length; i += 7) {
          vt.write(data.subarray(i, i + 7));
        }
      });

      expect(chars.text()).toEqual(whole.text());
      expect(bytes.text()).toEqual(whole.text());
      expect(bytes.cursor).toEqual(whole.cursor);
      expect(chars.scrollbackLength).toBe(whole.scrollbackLength);
    }
  );

  it('should answer the questions vim asks the terminal before it draws', () => {
    const vt = createEmulator({ cols: 60, rows: 12 });
    const replies: string[] = [];
    vt.on('reply', (data) => replies.push(data));
    vt.write(SESSIONS.vim.text);

    // two cursor position reports and the secondary device attributes, in the
    // order vim asked: each position is where the cursor stood when the query came
    expect(replies).toHaveLength(3);
    for (const report of replies.slice(0, 2)) {
      expect(report.startsWith('\x1b[')).toBe(true);
      expect(report.slice(2, -1)).toMatch(/^\d+;\d+$/);
      expect(report.endsWith('R')).toBe(true);
    }
    expect(replies[2]).toBe('\x1b[>0;0;0c');
  });

  it('should keep the colours git log and ls wrote', () => {
    const log = replay('gitlog');
    const line = log.line(0)!;

    // `* ` then the hash in yellow, the branch in bold green
    expect(line.fg[2]).toBe(palette(3));
    expect(line.attrs[2]).toBe(0);
    const head = line.chars.join('').indexOf('HEAD');
    expect(line.fg[head]).toBe(palette(6));
    expect(line.attrs[head]).toBe(ATTR.bold);
    const main = line.chars.join('').indexOf('main');
    expect(line.fg[main]).toBe(palette(2));

    const ls = replay('ls').line(0)!;
    expect(ls.fg[0]).toBe(palette(6));
    expect(ls.attrs[0]).toBe(ATTR.bold);
    // the slash after a directory is written after the reset
    expect(ls.fg[3]).toBe(-1);
    expect(ls.attrs[3]).toBe(0);
  });

  it('should keep what scrolled off the top of less in the scrollback, in order', () => {
    const vt = replay('less');

    expect(vt.scrollbackLength).toBe(3);
    expect(vt.line(-3)?.text()).toBe('      1 line 01 of the file, long enough to matter');
    expect(vt.line(-1)?.text()).toBe('      3 line 03 of the file, long enough to matter');
  });

  it('should put the alternate screen away when vim leaves it', () => {
    const vt = replay('vim');
    vt.write('\x1b[?1049l');

    expect(vt.altScreen).toBe(false);
    expect(vt.text().every((row) => row === '')).toBe(true);
  });
});
