import { TerminalView, type TerminalViewProps } from '../../src/components/terminal-view.js';
import { box, type Element } from '../../src/element/index.js';
import { runApp } from '../../src/renderer/app.js';
import { createRoot } from '../../src/renderer/index.js';
import { createTestTerminal, frame, KEYS } from '../../src/testing/index.js';
import { createEmulator, type Emulator } from '../../src/vt/emulator.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The terminal view: what it draws of an emulator, how it sizes one, and the
 * bytes it hands the child for what the person does. The grid, the parser and the
 * key tables have tests of their own beside this one; what is asked here is the
 * element between them and a terminal.
 */

const apps: ReturnType<typeof runApp>[] = [];

afterEach(() => {
  for (const app of apps.splice(0)) {
    app.exit(0);
  }
});

/** A view mounted over a test terminal of its own, with what it told the app recorded. */
async function mount(
  opts: Partial<TerminalViewProps> & {
    colorLevel?: 0 | 1 | 2 | 3;
    columns?: number;
    rows?: number;
    vt?: Emulator;
  } = {}
) {
  const sent: string[] = [];
  const sizes: { cols: number; rows: number }[] = [];
  const vt = opts.vt ?? createEmulator({ cols: 10, rows: 3 });
  const term = createTestTerminal({
    colorLevel: opts.colorLevel ?? 0,
    columns: opts.columns ?? 20,
    rows: opts.rows ?? 6,
  });
  let element: Element | undefined;
  const app = runApp(
    () =>
      (element = TerminalView({
        emulator: vt,
        onInput: opts.onInput ?? ((data) => sent.push(data)),
        onResize: (size) => sizes.push(size),
        props: opts.props ?? { 'flex-grow': 1 },
        ...(opts.onInput === undefined && 'onInput' in opts ? { onInput: undefined } : {}),
      })),
    { detect: false, mouse: true, terminal: term.terminal }
  );
  apps.push(app);
  await frame(app);
  return {
    app,
    element: element as Element,
    focus: async () => {
      await term.press(KEYS.tab);
      await frame(app);
    },
    /** Presses keys and lets the frame they caused come, which a signal write alone does not. */
    press: async (...chunks: string[]) => {
      await term.press(...chunks);
      await frame(app);
    },
    sent,
    sizes,
    term,
    vt,
    write: async (data: string) => {
      vt.write(data);
      await frame(app);
    },
  };
}

describe('TerminalView', () => {
  it('should draw what the emulator holds, and follow what is written after', async () => {
    const m = await mount();
    await m.write('hello\r\nworld');
    expect(m.term.viewport.slice(0, 2)).toEqual(['hello', 'world']);

    await m.write('\x1b[H\x1b[2Jfresh');
    expect(m.term.viewport.slice(0, 2)).toEqual(['fresh', '']);
  });

  it('should size the emulator to its box and say so once', async () => {
    const m = await mount({ columns: 20, rows: 6 });

    expect([m.vt.cols, m.vt.rows]).toEqual([20, 6]);
    expect(m.sizes).toEqual([{ cols: 20, rows: 6 }]);

    await frame(m.app);
    expect(m.sizes).toHaveLength(1);

    // asked again for a size it has already told the child, it tells nobody
    m.element.onResize?.(m.element);
    expect(m.sizes).toHaveLength(1);
  });

  it('should size it again when the box changes, and tell the child', async () => {
    const m = await mount({ columns: 20, rows: 6 });
    m.term.resize(30, 9);
    await frame(m.app);
    await frame(m.app);

    expect([m.vt.cols, m.vt.rows]).toEqual([30, 9]);
    expect(m.sizes.at(-1)).toEqual({ cols: 30, rows: 9 });
  });

  it('should draw a cursor only while it has the focus, and only while the program shows it', async () => {
    const m = await mount({ colorLevel: 1 });
    await m.write('ab');
    expect(m.term.output).not.toContain('\x1b[7m');

    const mark = () => m.term.output.length;
    let from = mark();
    await m.focus();
    expect(m.term.output.slice(from)).toContain('\x1b[7m');

    // the program hides it, and the cell goes back to what it is
    from = mark();
    await m.write('\x1b[?25l');
    expect(m.term.output.slice(from)).not.toContain('\x1b[7m');
    // the cell was drawn again, in its own style
    expect(m.term.output.slice(from)).not.toBe('');

    // and shows it again, as an underline when the program asked for one
    from = mark();
    await m.write('\x1b[?25h\x1b[4 q');
    expect(m.term.output.slice(from)).toContain('\x1b[4m');
    expect(m.term.output.slice(from)).not.toContain('\x1b[7m');
  });

  it('should draw the colours a program set', async () => {
    const term = createTestTerminal({ colorLevel: 3, columns: 20, rows: 4 });
    const vt = createEmulator({ cols: 10, rows: 3 });
    const app = runApp(() => TerminalView({ emulator: vt, props: { 'flex-grow': 1 } }), {
      detect: false,
      mouse: false,
      terminal: term.terminal,
    });
    apps.push(app);
    await frame(app);
    vt.write('\x1b[1;38;2;255;0;0mred\x1b[0m');
    await frame(app);

    expect(term.output).toContain('38;2;255;0;0');
    expect(term.viewport[0]).toBe('red');
  });

  it('should send a key the child as the bytes a terminal would, by the cursor mode', async () => {
    const m = await mount();
    await m.focus();
    await m.press('a', KEYS.up, KEYS.enter);
    m.vt.write('\x1b[?1h');
    await m.press(KEYS.up);

    expect(m.sent).toEqual(['a', '\x1b[A', '\r', '\x1bOA']);
  });

  it('should send Shift-Enter once the child asked for the Kitty keyboard protocol, and not before', async () => {
    const m = await mount();
    await m.focus();
    await m.press('\x1b[13;2u');
    m.vt.write('\x1b[>1u');
    await m.press('\x1b[13;2u');
    m.vt.write('\x1b[<u');
    await m.press('\x1b[13;2u');

    expect(m.sent).toEqual(['\r', '\x1b[13;2u', '\r']);
  });

  it('should send a child nothing for a key in a protocol it never asked for', async () => {
    const m = await mount();
    await m.focus();
    // Super-A, and a release, and the keypad's Insert
    await m.press('\x1b[97;9u', '\x1b[97;1:3u', '\x1b[57425u', 'a');

    expect(m.sent).toEqual(['a']);
  });

  it('should tell a child that asked about the focus when it gains it', async () => {
    const m = await mount();
    await m.write('\x1b[?1004h');
    await m.focus();

    expect(m.sent).toEqual(['\x1b[I']);
  });

  it('should not tell a child that did not ask', async () => {
    const m = await mount();
    await m.focus();

    expect(m.sent).toEqual([]);
  });

  it('should keep Tab for the child once it has the focus', async () => {
    const m = await mount();
    await m.focus();
    await m.press(KEYS.tab);

    expect(m.sent).toEqual(['\t']);
  });

  it('should send a paste bracketed when the child asked, and typed when it did not', async () => {
    const m = await mount();
    await m.focus();
    await m.term.paste('one\ntwo');
    m.vt.write('\x1b[?2004h');
    await m.term.paste('three');

    expect(m.sent).toEqual(['one\rtwo', '\x1b[200~three\x1b[201~']);
  });

  it('should claim no key when it has nowhere to send one', async () => {
    const m = await mount({ onInput: undefined });
    await m.focus();
    await m.press('a');

    expect(m.sent).toEqual([]);
  });

  it('should scroll its history with shift and the page keys, and snap back on a key', async () => {
    const m = await mount({ columns: 10, rows: 3 });
    await m.write('1\r\n2\r\n3\r\n4\r\n5\r\n6');
    expect(m.term.viewport).toEqual(['4', '5', '6']);

    await m.focus();
    await m.press('\x1b[5;2~');
    expect(m.term.viewport).not.toEqual(['4', '5', '6']);
    expect(m.term.viewport.join('')).toMatch(/[1-5]/);

    await m.press('x');
    expect(m.term.viewport).toEqual(['4', '5', '6']);
    expect(m.sent).toEqual(['x']);
  });

  it('should keep the rows it is showing still while output arrives behind them', async () => {
    const m = await mount({ columns: 10, rows: 3 });
    await m.write('1\r\n2\r\n3\r\n4\r\n5\r\n6');
    await m.focus();
    await m.press('\x1b[5;2~');
    const before = m.term.viewport.slice();

    await m.write('\r\n7\r\n8');

    expect(m.term.viewport).toEqual(before);
  });

  it('should keep the rows it is showing still once the history is full and rows are being cut', async () => {
    const vt = createEmulator({ cols: 10, rows: 3, scrollback: 5 });
    const m = await mount({ columns: 10, rows: 3, vt });
    await m.write('L1\r\nL2\r\nL3\r\nL4\r\nL5\r\nL6\r\nL7\r\nL8\r\nL9\r\nL10');
    await m.focus();
    await m.press('\x1b[5;2~');
    const before = m.term.viewport.slice();
    expect(before).not.toEqual(['L8', 'L9', 'L10']);

    await m.write('\r\nN1\r\nN2');

    expect(m.term.viewport).toEqual(before);
  });

  it('should draw a cursor on a wide character without taking the character off the screen', async () => {
    const m = await mount();
    await m.write(String.fromCodePoint(0x4e2d, 0x6587) + '\x1b[1;2H');
    await m.focus();

    expect(m.term.viewport[0]).toBe(String.fromCodePoint(0x4e2d, 0x6587));
  });

  it('should draw an underline cursor on a cell that is already underlined', async () => {
    const m = await mount({ colorLevel: 1 });
    // underlined text, then the underline shape, then the cursor back on the first cell
    await m.write('\x1b[4mab\x1b[0m\x1b[4 q\x1b[1;1H');
    const from = m.term.output.length;
    await m.focus();

    // the underline was there already and adds nothing, so the cell is inverted instead
    // any SGR that carries a 7, by itself or among others, with the escape taken off
    expect(m.term.output.slice(from).replaceAll('\x1b', '')).toMatch(
      /\[(?:[0-9;]*;)?7(?:;[0-9;]*)?m/
    );
  });

  it('should still draw a bar cursor on an inverted cell, as the cell without its inverse', async () => {
    const m = await mount({ colorLevel: 1 });
    await m.write('\x1b[7mab\x1b[0m\x1b[6 q\x1b[1;2H');
    const from = m.term.output.length;
    await m.focus();

    // flipped rather than set: the one cell the cursor is on is drawn plainly among inverted ones
    const drawn = m.term.output.slice(from);
    expect(drawn).not.toBe('');
    expect(drawn).not.toContain('\x1b[7m');
  });

  it('should stand a cursor out of a screen drawn in reverse video', async () => {
    const m = await mount({ colorLevel: 1 });
    await m.write('ab\x1b[?5h');
    const from = m.term.output.length;
    await m.focus();

    // the cell the cursor is on is the one thing not inverted: it is drawn again,
    // plainly, and not as the inverse every other cell is
    const drawn = m.term.output.slice(from);
    expect(drawn).not.toBe('');
    expect(drawn).not.toContain('\x1b[7m');
  });

  it('should let a read-only view scroll its history with the wheel while the child tracks the mouse', async () => {
    const m = await mount({ columns: 10, rows: 3, onInput: undefined });
    await m.write('1\r\n2\r\n3\r\n4\r\n5\r\n6\x1b[?1000h\x1b[?1006h');
    await m.press('\x1b[<64;1;1M');

    expect(m.term.viewport).toEqual(['1', '2', '3']);
  });

  it('should not take the page keys on the alternate screen, which has no history', async () => {
    const m = await mount({ columns: 10, rows: 3 });
    await m.write('\x1b[?1049h');
    await m.focus();
    await m.press('\x1b[5;2~');

    expect(m.sent).toEqual(['\x1b[5;2~']);
  });

  it('should read the history with the wheel when the child has not taken the mouse', async () => {
    const m = await mount({ columns: 10, rows: 3 });
    await m.write('1\r\n2\r\n3\r\n4\r\n5\r\n6');
    await m.press('\x1b[<64;1;1M');
    await frame(m.app);

    expect(m.term.viewport).toEqual(['1', '2', '3']);
    expect(m.sent).toEqual([]);
  });

  it('should hand the mouse to a child that asked for it, in SGR, with cells inside the view', async () => {
    const m = await mount({ columns: 20, rows: 6 });
    await m.write('\x1b[?1000h\x1b[?1006h');
    await m.press('\x1b[<0;5;3M', '\x1b[<0;5;3m', '\x1b[<64;1;1M');

    expect(m.sent).toEqual(['\x1b[<0;5;3M', '\x1b[<0;5;3m', '\x1b[<64;1;1M']);
  });

  it('should release a drag that ends outside the screen, at its edge, so the child is not left holding the button', async () => {
    // a 10x3 view on a 20x6 terminal
    const m = await mount({ columns: 20, rows: 6, props: { height: 3, width: 10 } });
    await m.write('\x1b[?1002h\x1b[?1006h');
    await m.press('\x1b[<0;2;2M', '\x1b[<32;15;5M', '\x1b[<0;15;5m');

    expect(m.sent).toEqual(['\x1b[<0;2;2M', '\x1b[<32;10;3M', '\x1b[<0;10;3m']);
  });

  it('should let shift take the mouse back from a child that has it', async () => {
    const m = await mount({ columns: 20, rows: 6 });
    await m.write('\x1b[?1000h\x1b[?1006h');
    await m.press('\x1b[<4;5;3M', '\x1b[<4;5;3m');

    expect(m.sent).toEqual([]);
  });

  describe('synchronized output', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('should hold the repaint while a program is in the middle of a frame, and draw it whole', async () => {
      const m = await mount();
      await m.write('one');
      expect(m.term.viewport[0]).toBe('one');

      await m.write('\x1b[?2026h\x1b[H\x1b[2Jtw');
      expect(m.term.viewport[0]).toBe('one');
      await m.write('o');
      expect(m.term.viewport[0]).toBe('one');
      await m.write('\x1b[?2026l');
      expect(m.term.viewport[0]).toBe('two');
    });

    it('should draw a frame that was begun and ended in one write', async () => {
      const m = await mount();
      await m.write('\x1b[?2026h\x1b[2Jframe\x1b[?2026l');

      expect(m.term.viewport[0]).toBe('frame');
    });

    it('should draw the frame as it stands after a second, so a program that never ends it cannot freeze the view', async () => {
      const m = await mount();
      await m.write('one');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await m.write('\x1b[?2026h\x1b[H\x1b[2Jtwo');
      vi.advanceTimersByTime(999);
      await frame(m.app);
      expect(m.term.viewport[0]).toBe('one');

      vi.advanceTimersByTime(1);
      await frame(m.app);
      expect(m.term.viewport[0]).toBe('two');

      // the mode is still set, and the rest of that frame is not held again
      await m.write('three');
      expect(m.term.viewport[0]).toBe('twothree');

      // a program that ends the frame and begins another is held again
      await m.write('\x1b[?2026l');
      await m.write('\x1b[?2026h\x1b[H\x1b[2Jfour');
      expect(m.term.viewport[0]).toBe('twothree');
    });

    it('should still paint once a second when every write ends a frame and begins the next', async () => {
      const m = await mount();
      await m.write('one');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await m.write('\x1b[?2026h\x1b[H\x1b[2JF0');
      const seen = new Set<string>();
      for (let i = 1; i <= 30; i++) {
        vi.advanceTimersByTime(100);
        await m.write(`\x1b[?2026l\x1b[?2026h\x1b[H\x1b[2JF${i}`);
        seen.add(m.term.viewport[0]);
      }

      expect(seen.size).toBeGreaterThan(2);
    });

    it('should paint a frame that began in the write that ended the last one when the second is up', async () => {
      const m = await mount();
      await m.write('one');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await m.write('\x1b[?2026h\x1b[H\x1b[2JA');
      vi.advanceTimersByTime(900);
      await m.write('\x1b[?2026l\x1b[?2026h\x1b[H\x1b[2JB');
      expect(m.term.viewport[0]).toBe('one');

      // the second counts from the first frame, and what is shown is the frame as it stands
      vi.advanceTimersByTime(100);
      await frame(m.app);
      expect(m.term.viewport[0]).toBe('B');
    });

    it('should hold a frame begun after one that timed out, though no write left the mode reset', async () => {
      const m = await mount();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await m.write('\x1b[?2026h\x1b[H\x1b[2JA');
      vi.advanceTimersByTime(1000);
      await frame(m.app);
      expect(m.term.viewport[0]).toBe('A');

      await m.write('\x1b[?2026l\x1b[?2026h\x1b[H\x1b[2JB');
      expect(m.term.viewport[0]).toBe('A');
    });

    it('should not let a timer outlive the view', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const vt = createEmulator();

      createRoot((dispose) => {
        TerminalView({ emulator: vt });
        vt.write('\x1b[?2026hx');
        expect(vi.getTimerCount()).toBe(1);
        dispose();
      });

      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it('should refuse a hook of its own in the props, which it would replace', () => {
    const vt = createEmulator();

    // the type refuses it too, so the call is made through a cast
    const held = { onKey: () => {} } as never;
    expect(() => TerminalView({ emulator: vt, props: held })).toThrow(/onKey/);
    expect(() => TerminalView({ emulator: undefined as never })).toThrow(TypeError);
  });

  it('should stop listening to the emulator when its owner is gone', () => {
    const vt = createEmulator();
    const off = vi.fn();
    vi.spyOn(vt, 'on').mockReturnValue(off);

    createRoot((dispose) => {
      TerminalView({ emulator: vt });
      expect(off).not.toHaveBeenCalled();
      dispose();
    });

    expect(off).toHaveBeenCalledTimes(1);
  });

  it('should fill a box of its own beside other things', async () => {
    const term = createTestTerminal({ colorLevel: 0, columns: 20, rows: 6 });
    const vt = createEmulator({ cols: 10, rows: 3 });
    const app = runApp(
      () =>
        box(
          { 'flex-direction': 'column', 'flex-grow': 1 },
          TerminalView({ emulator: vt, props: { height: 3 } }),
          box({ height: 1 })
        ),
      { detect: false, mouse: false, terminal: term.terminal }
    );
    apps.push(app);
    await frame(app);

    expect([vt.cols, vt.rows]).toEqual([20, 3]);
  });
});
