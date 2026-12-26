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
  const selected: string[] = [];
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
        onSelect: (text) => selected.push(text),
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
    selected,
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
  it('should tell the child its size when an emulator listener throws from the resize (SIG-1518)', async () => {
    const m = await mount();
    const stop = m.vt.on('change', () => {
      throw new Error('boom');
    });
    const self = { content: { x: 0, y: 0, width: 7, height: 2 } } as unknown as Element;

    expect(() => m.element.onResize?.(self)).toThrow('boom');
    stop();

    expect(m.sizes.at(-1)).toEqual({ cols: 7, rows: 2 });
    expect([m.vt.cols, m.vt.rows]).toEqual([7, 2]);
  });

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

  describe('the hardware cursor', () => {
    /** Where the terminal's own cursor is, and whether it is showing. */
    const cursorOf = (m: Awaited<ReturnType<typeof mount>>) => ({
      column: m.term.screen.column,
      hidden: m.term.screen.cursorHidden,
      row: m.term.screen.row,
    });

    it("should put the cursor where the child's is while it has the focus, and hand it back when the focus leaves", async () => {
      const m = await mount({ colorLevel: 1 });
      await m.write('ab\x1b[2;4H');
      expect(cursorOf(m).hidden).toBe(true);

      await m.focus();
      expect(cursorOf(m)).toEqual({ column: 3, hidden: false, row: 1 });

      // it follows the child
      await m.write('\x1b[3;2H');
      expect(cursorOf(m)).toEqual({ column: 1, hidden: false, row: 2 });

      m.app.input?.focus.focus(undefined);
      await frame(m.app);
      expect(cursorOf(m).hidden).toBe(true);
    });

    it('should not invert the cell under the cursor, which the terminal draws itself now', async () => {
      const m = await mount({ colorLevel: 1 });
      await m.write('ab');
      const from = m.term.output.length;
      await m.focus();

      expect(m.term.output.slice(from)).not.toContain('\x1b[7m');
    });

    it('should hide the cursor while the program has hidden it, and show it again when it has not', async () => {
      const m = await mount();
      await m.write('ab');
      await m.focus();
      expect(cursorOf(m).hidden).toBe(false);

      await m.write('\x1b[?25l');
      expect(cursorOf(m).hidden).toBe(true);

      await m.write('\x1b[?25h');
      expect(cursorOf(m).hidden).toBe(false);
    });

    it('should ask for the shape and the blink the child asked for', async () => {
      const m = await mount();
      await m.focus();
      const sentAfter = async (data: string) => {
        const from = m.term.output.length;
        await m.write(data);
        return m.term.output.slice(from);
      };

      // a blinking block is what a terminal starts as and what a program that never asked gets
      expect(m.term.output).toContain('\x1b[1 q');
      expect(await sentAfter('\x1b[4 q')).toContain('\x1b[4 q');
      expect(await sentAfter('\x1b[5 q')).toContain('\x1b[5 q');
      // a steady block
      expect(await sentAfter('\x1b[2 q')).toContain('\x1b[2 q');
    });

    it('should say nothing more about a cursor that has not moved', async () => {
      const m = await mount();
      await m.write('ab');
      await m.focus();
      const from = m.term.output.length;
      const version = m.vt.version;
      // the cursor is put where it already is, which is a change as far as the emulator
      // can tell and so a repaint, with nothing for the backend to say
      await m.write('\x1b[1;3H');
      expect(m.vt.version).not.toBe(version);
      expect(m.term.output.slice(from)).toBe('');
    });

    it('should not place a cursor while the history is being read', async () => {
      const m = await mount({ columns: 10, rows: 3 });
      await m.write('1\r\n2\r\n3\r\n4\r\n5\r\n6');
      await m.focus();
      expect(cursorOf(m).hidden).toBe(false);

      await m.press('\x1b[5;2~');
      expect(cursorOf(m).hidden).toBe(true);

      await m.press('x');
      expect(cursorOf(m).hidden).toBe(false);
    });

    it('should mark the first column of a wide character when the cursor is on its second', async () => {
      const m = await mount();
      await m.write(String.fromCodePoint(0x4e2d, 0x6587) + '\x1b[1;2H');
      await m.focus();

      expect(m.term.viewport[0]).toBe(String.fromCodePoint(0x4e2d, 0x6587));
      expect(cursorOf(m).column).toBe(0);
    });

    it('should give the shape back to the terminal, and the cursor to the shell, when the app exits', async () => {
      const m = await mount();
      await m.write('\x1b[4 q');
      await m.focus();
      const from = m.term.output.length;
      m.app.exit(0);
      await m.app.exited;

      expect(m.term.output.slice(from)).toContain('\x1b[0 q');
      expect(cursorOf(m).hidden).toBe(false);
    });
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

  describe('alternate scroll', () => {
    it('should turn the wheel into arrow keys on the alternate screen when the child has not taken the mouse', async () => {
      const m = await mount({ columns: 10, rows: 3 });
      await m.write('\x1b[?1049h');
      await m.press('\x1b[<64;1;1M', '\x1b[<65;1;1M');

      expect(m.sent).toEqual(['\x1b[A'.repeat(3), '\x1b[B'.repeat(3)]);
    });

    it('should send the arrows the way the child asked for them', async () => {
      const m = await mount({ columns: 10, rows: 3 });
      await m.write('\x1b[?1049h\x1b[?1h');
      await m.press('\x1b[<64;1;1M');

      expect(m.sent).toEqual(['\x1bOA'.repeat(3)]);
    });

    it('should leave the wheel alone once the child turns alternate scroll off', async () => {
      const m = await mount({ columns: 10, rows: 3 });
      await m.write('\x1b[?1049h\x1b[?1007l');
      await m.press('\x1b[<64;1;1M');

      expect(m.sent).toEqual([]);

      await m.write('\x1b[?1007h');
      await m.press('\x1b[<64;1;1M');
      expect(m.sent).toEqual(['\x1b[A'.repeat(3)]);
    });

    it('should leave the wheel to a child that tracks the mouse, which gets it as a report', async () => {
      const m = await mount({ columns: 10, rows: 3 });
      await m.write('\x1b[?1049h\x1b[?1000h\x1b[?1006h');
      await m.press('\x1b[<64;1;1M');

      expect(m.sent).toEqual(['\x1b[<64;1;1M']);
    });

    it('should leave the wheel to the router when shift takes the mouse back from a child that tracks it', async () => {
      const m = await mount({ columns: 10, rows: 3 });
      await m.write('\x1b[?1049h\x1b[?1000h\x1b[?1006h');
      await m.press('\x1b[<68;1;1M');

      expect(m.sent).toEqual([]);
    });

    it('should keep scrolling the history on the main screen, with no arrows sent', async () => {
      const m = await mount({ columns: 10, rows: 3 });
      await m.write('1\r\n2\r\n3\r\n4\r\n5\r\n6');
      await m.press('\x1b[<64;1;1M');

      expect(m.term.viewport).toEqual(['1', '2', '3']);
      expect(m.sent).toEqual([]);
    });
  });

  it('should hand the mouse to a child that asked for it, in SGR, with cells inside the view', async () => {
    const m = await mount({ columns: 20, rows: 6 });
    await m.write('\x1b[?1000h\x1b[?1006h');
    await m.press('\x1b[<0;5;3M', '\x1b[<0;5;3m', '\x1b[<64;1;1M');

    expect(m.sent).toEqual(['\x1b[<0;5;3M', '\x1b[<0;5;3m', '\x1b[<64;1;1M']);
  });

  it.each([128, 129])(
    'should forward the extra button %i as itself, not as a left click (SIG-1466)',
    async (code) => {
      const m = await mount({ columns: 20, rows: 6 });
      await m.write('\x1b[?1002h\x1b[?1006h');
      const bytes = [`\x1b[<${code};5;3M`, `\x1b[<${code + 32};6;3M`, `\x1b[<${code};6;3m`];
      await m.press(...bytes);

      expect(m.sent).toEqual(bytes);
    }
  );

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

  it('should select with a Shift drag over a child that has the mouse, and send it nothing', async () => {
    const m = await mount({ columns: 20, rows: 6 });
    await m.write('hello\r\nworld\x1b[?1002h\x1b[?1006h');
    // Shift is bit 4 and motion is 32: a left press, a move, and the release, at columns 1 to 3
    await m.press('\x1b[<4;1;1M', '\x1b[<36;3;2M', '\x1b[<4;3;2m');

    expect(m.selected).toEqual(['hello\nwor']);
    expect(m.sent).toEqual([]);
  });

  it('should select with a plain drag over a child that has not taken the mouse', async () => {
    const m = await mount({ columns: 20, rows: 6 });
    await m.write('hello\r\nworld');
    await m.press('\x1b[<0;1;1M', '\x1b[<32;3;2M', '\x1b[<0;3;2m');

    expect(m.selected).toEqual(['hello\nwor']);
    expect(m.sent).toEqual([]);
  });

  it('should focus the view when a press begins a selection', async () => {
    const m = await mount({ columns: 20, rows: 6 });
    await m.write('hello\x1b[?25h');
    await m.press('\x1b[<0;1;1M', '\x1b[<0;1;1m');

    // the cursor is the terminal's own while the view has the focus
    expect(m.term.screen.cursorHidden).toBe(false);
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
