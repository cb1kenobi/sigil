import { ATTR, CellBuffer, Painter, StyleTable } from '../../src/canvas/index.js';
import { TerminalView, type TerminalViewProps } from '../../src/components/terminal-view.js';
import { arrange, box, type Element, paint, resolveStyles } from '../../src/element/index.js';
import type { MouseEvent } from '../../src/input/index.js';
import { createRoot } from '../../src/renderer/index.js';
import { flush, State } from '../../src/signals/index.js';
import { Restyler } from '../../src/style/index.js';
import { themedCascade } from '../../src/theme/index.js';
import { createEmulator, type Emulator } from '../../src/vt/emulator.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Selecting from a terminal view: a drag over the screen and the history, over a child that
 * has the mouse or has not, and what a copy of it holds.
 *
 * Driven through the element's own `onMouse()` over a real layout, because what is asked is
 * which gesture the view takes and what it makes of it. The wire form of the same reports is
 * in `terminal-view.test.ts`.
 */

const disposers: (() => void)[] = [];

afterEach(() => {
  vi.useRealTimers();
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

interface Mods {
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
}

/** A view of an emulator at the top left of its own canvas, and the means to drag over it. */
function mount(
  opts: {
    cols?: number;
    copyMode?: boolean | State<boolean>;
    onInput?: boolean;
    onSelect?: boolean;
    rows?: number;
    scrollback?: number;
    selectable?: boolean;
    vt?: Emulator;
  } = {}
) {
  const cols = opts.cols ?? 10;
  const rows = opts.rows ?? 3;
  const vt = opts.vt ?? createEmulator({ cols, rows, scrollback: opts.scrollback });
  const sent: string[] = [];
  const selected: string[] = [];
  const stopped: string[] = [];
  let view!: Element;
  let root!: Element;
  const props: TerminalViewProps = {
    emulator: vt,
    ...(opts.copyMode === undefined ? {} : { copyMode: opts.copyMode }),
    ...(opts.onSelect === false ? {} : { onSelect: (text: string) => selected.push(text) }),
    props: {
      height: rows,
      width: cols,
      ...(opts.selectable === undefined ? {} : { selectable: opts.selectable }),
    },
    ...(opts.onInput === false ? {} : { onInput: (data: string) => sent.push(data) }),
  };
  disposers.push(
    createRoot((dispose) => {
      view = TerminalView(props);
      root = box({ height: rows + 2, width: cols + 2 }, view);
      return dispose;
    })
  );
  resolveStyles(root, new Restyler(themedCascade({ colorScheme: 'dark' })));
  arrange(root, { height: rows + 2, width: cols + 2 });
  view.onResize?.(view);

  const event = (
    kind: MouseEvent['kind'],
    x: number,
    y: number,
    button: MouseEvent['button'],
    mods: Mods = {},
    clicks?: number
  ): MouseEvent =>
    ({
      button,
      clicks,
      ctrl: mods.ctrl ?? false,
      current: view,
      kind,
      meta: mods.meta ?? false,
      shift: mods.shift ?? false,
      stop() {
        stopped.push(`${kind}`);
      },
      stopped: false,
      target: view,
      wheel: undefined,
      x: x + (view.content ?? view.box)!.x,
      y: y + (view.content ?? view.box)!.y,
    }) as MouseEvent;

  /** Cells of the view, drawn into a buffer: the text and which cells are highlighted. */
  const drawn = () => {
    const buffer = new CellBuffer(cols + 2, rows + 2);
    const styles = new StyleTable();
    paint(root, new Painter(buffer, styles));
    const area = (view.content ?? view.box)!;
    const lit = (y: number): string =>
      Array.from({ length: cols }, (_, x) =>
        (styles.get(buffer.styleAt(area.x + x, area.y + y)).attrs & ATTR.inverse) !== 0 ? '#' : '.'
      ).join('');
    return {
      lines: Array.from({ length: rows }, (_, y) => lit(y)),
      text: buffer.toLines().slice(area.y, area.y + rows),
    };
  };

  return {
    /** Presses, moves to each place in turn, and lets go at the last. */
    drag(
      from: [number, number],
      through: [number, number][],
      mods: Mods = {},
      release = true
    ): void {
      view.onMouse?.(event('mousedown', from[0], from[1], 'left', mods));
      for (const [x, y] of through) {
        view.onMouse?.(event('mousemove', x, y, 'left', mods));
      }
      if (release) {
        const [x, y] = through.at(-1) ?? from;
        view.onMouse?.(event('mouseup', x, y, 'left', mods));
      }
      flush();
    },
    drawn,
    /** Page up with Shift, which reads the history by half a screen. */
    pageUp(): void {
      view.onKey?.({
        current: view,
        key: { ctrl: false, meta: false, name: 'pageup', sequence: '', shift: true },
        paste: false,
        stop() {},
        stopped: false,
        target: view,
      } as never);
      flush();
    },
    press(x: number, y: number, mods: Mods = {}, clicks?: number): void {
      view.onMouse?.(event('mousedown', x, y, 'left', mods, clicks));
      flush();
    },
    /** A press with another button, and its release. */
    other(button: 'middle' | 'right', x: number, y: number, kind: 'mousedown' | 'mouseup'): void {
      view.onMouse?.(event(kind, x, y, button));
      flush();
    },
    /** A key as the router would hand it to the focused view, and whether the view stopped it. */
    key(name: string, mods: Mods = {}): boolean {
      let stoppedIt = false;
      view.onKey?.({
        current: view,
        key: {
          ctrl: mods.ctrl ?? false,
          meta: mods.meta ?? false,
          name,
          sequence: '',
          shift: mods.shift ?? false,
        },
        paste: false,
        stop() {
          stoppedIt = true;
        },
        stopped: false,
        target: view,
      } as never);
      flush();
      return stoppedIt;
    },
    /** A click of a given count: the press, then the release over the same cell. */
    click(x: number, y: number, clicks: number, mods: Mods = {}): void {
      view.onMouse?.(event('mousedown', x, y, 'left', mods, clicks));
      view.onMouse?.(event('mouseup', x, y, 'left', mods, clicks));
      flush();
    },
    move(x: number, y: number, button: MouseEvent['button'] = 'left', mods: Mods = {}): void {
      view.onMouse?.(event('mousemove', x, y, button, mods));
      flush();
    },
    release(x: number, y: number): void {
      view.onMouse?.(event('mouseup', x, y, 'left'));
      flush();
    },
    selected,
    sent,
    stopped,
    view,
    vt,
    wheel(direction: 'down' | 'up'): void {
      view.onMouse?.({ ...event('wheel', 1, 1, undefined), wheel: direction } as MouseEvent);
      flush();
    },
  };
}

/** Eight lines of output over a three-row screen, so five of them are history. */
function filled(opts: Parameters<typeof mount>[0] = {}) {
  const m = mount(opts);
  m.vt.write(Array.from({ length: 8 }, (_, i) => `line${i}`).join('\r\n'));
  return m;
}

describe('selecting from a terminal view', () => {
  it('should select with a drag and hand its text to onSelect when the button is let go', () => {
    const m = mount();
    m.vt.write('hello\r\nworld');
    m.drag([0, 0], [[2, 1]]);

    expect(m.selected).toEqual(['hello\nwor']);
  });

  it('should select nothing for a click', () => {
    const m = mount();
    m.vt.write('hello');
    m.drag([1, 0], []);

    expect(m.selected).toEqual([]);
    expect(m.drawn().lines).toEqual(['..........', '..........', '..........']);
  });

  it('should draw what is selected as inverse, through the end of a row it passes', () => {
    const m = mount();
    m.vt.write('hello\r\nworld\r\nagain');
    m.drag([2, 0], [[1, 1]], {}, false);

    expect(m.drawn().lines).toEqual(['..########', '##........', '..........']);
    expect(m.drawn().text.map((line) => line.trimEnd())).toEqual(['hello', 'world', 'again']);
  });

  it('should take either direction of a drag', () => {
    const m = mount();
    m.vt.write('hello\r\nworld');
    m.drag([2, 1], [[0, 0]]);

    expect(m.selected).toEqual(['hello\nwor']);
  });

  it('should cut trailing blanks from a row that did not wrap, and keep a selected blank inside it', () => {
    const m = mount();
    m.vt.write('ab  cd');
    m.drag([0, 0], [[9, 0]]);
    m.drag([1, 0], [[3, 0]]);

    expect(m.selected).toEqual(['ab  cd', 'b']);
  });

  it('should not call onSelect for a selection with no text in it', () => {
    const m = mount();
    m.drag([0, 1], [[5, 1]]);

    expect(m.selected).toEqual([]);
  });

  it('should keep a selection over the history when the view scrolls back to it, and over output that scrolled it away', () => {
    const m = filled();
    // the screen holds line5..line7: press on line6, and let output push both lines into history
    m.drag([0, 1], [[3, 1]], {}, false);
    m.vt.write('\r\nline8\r\nline9');
    flush();
    // the screen now holds line7..line9: the press is in the history and the pointer, which
    // moves to the cell it was at, is over line8
    m.move(3, 1);
    m.release(3, 1);

    expect(m.selected).toEqual(['line6\nline7\nline']);
  });

  it('should highlight a selection that is read back out of the history', () => {
    const m = filled();
    m.drag([1, 0], [[2, 2]]);
    expect(m.drawn().lines).toEqual(['.#########', '##########', '###.......']);

    m.pageUp();
    expect(m.drawn().text.map((l) => l.trimEnd())).toEqual(['line4', 'line5', 'line6']);
    // line5 is the first of the selected rows, so the highlight is on the lower two
    expect(m.drawn().lines).toEqual(['..........', '.#########', '##########']);
  });

  it('should read history as the drag goes past the top of the view, and select what it passed', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const m = filled();
    // from the last row, up past the first: two rows of history read at once and one more per tick
    m.drag(
      [4, 2],
      [
        [4, 0],
        [4, -1],
      ],
      {},
      false
    );
    vi.advanceTimersByTime(60);
    flush();
    m.release(4, -1);

    // the crossing read one row back and the tick one more: the top of the view is line3,
    // and the focus is at its column 4
    expect(m.selected).toEqual(['3\nline4\nline5\nline6\nline7']);
  });

  it('should keep reading history while the pointer is held outside, with nothing moving it', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const m = filled();
    m.drag([0, 2], [[0, -1]], {}, false);
    const first = m.drawn().text[0];
    vi.advanceTimersByTime(60 * 2);
    flush();

    expect(m.drawn().text[0]).not.toBe(first);

    // and stops when the pointer comes back, or the button goes
    m.move(0, 1);
    const held = m.drawn().text[0];
    vi.advanceTimersByTime(60 * 3);
    flush();
    expect(m.drawn().text[0]).toBe(held);
  });

  it('should read one row for a move along the edge, and leave the rest to the clock', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const m = filled();
    m.press(0, 2);
    for (let x = 0; x < 6; x++) {
      m.move(x, -1);
    }
    const first = m.drawn().text[0];
    expect(first?.trimEnd()).toBe('line4');
    vi.advanceTimersByTime(60);
    expect(m.drawn().text[0]?.trimEnd()).toBe('line3');
  });

  it('should stop reading history when the button is let go', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const m = filled();
    m.drag([0, 2], [[0, -1]], {}, false);
    m.release(0, -1);
    const held = m.drawn().text[0];
    vi.advanceTimersByTime(60 * 5);
    flush();

    expect(m.drawn().text[0]).toBe(held);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should read history below the view back towards the screen', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const m = filled();
    m.pageUp();
    m.pageUp();
    // the view is on line3..line5
    expect(m.drawn().text.map((l) => l.trimEnd())).toEqual(['line3', 'line4', 'line5']);
    m.drag([0, 0], [[0, 3]], {}, false);
    expect(m.drawn().text.map((l) => l.trimEnd())).toEqual(['line4', 'line5', 'line6']);
    m.release(0, 3);

    expect(m.selected).toEqual(['line3\nline4\nline5\nl']);
  });

  it('should follow the wheel while a drag is held, so the drag grows with what is read', () => {
    const m = filled();
    m.drag([0, 2], [[4, 2]], {}, false);
    m.wheel('up');
    m.release(4, 2);

    // the wheel read three rows back under the pointer, which stayed where it was: the focus is
    // now three rows further back, and the drag runs from there to where it began
    expect(m.selected).toEqual(['4\nline5\nline6\nl']);
  });
});

describe('a wide character', () => {
  it('should be copied whole when the drag begins on its second column', () => {
    const m = mount();
    m.vt.write('a\u6f22b');
    // column 2 is the far half of the character in column 1
    m.drag([2, 0], [[3, 0]]);

    expect(m.selected).toEqual(['\u6f22b']);
  });

  it('should be highlighted whole when the drag ends on its first column', () => {
    const m = mount();
    m.vt.write('a\u6f22b');
    m.drag([0, 0], [[1, 0]]);

    expect(m.selected).toEqual(['a\u6f22']);
    expect(m.drawn().lines[0]).toBe('###.......');
  });
});

describe('a wrapped line', () => {
  it('should end where the program erased it, as a shell does when it redraws a shorter command', () => {
    const m = mount({ cols: 10, rows: 4 });
    m.vt.write('% echo aaaaaaaaaaaa');
    m.vt.write('\x1b[A\r% ls\x1b[J');
    m.vt.write('\r\nfile1\r\n% ');
    m.drag([0, 0], [[3, 2]]);

    expect(m.selected).toEqual(['% ls\nfile1\n%']);
  });

  it('should keep a space the program wrote over padding it replaced', () => {
    const m = mount({ cols: 5, rows: 3 });
    m.vt.write('abcd\u6f22');
    m.vt.write('\x1b[Hwxyz q');
    m.drag([0, 0], [[4, 1]]);

    expect(m.selected).toEqual(['wxyz q']);
  });

  it('should leave out the column a wide character did not fit in', () => {
    const m = mount({ cols: 5, rows: 3 });
    m.vt.write('abcd\u6f22\u5b57');
    m.drag([0, 0], [[4, 1]]);

    expect(m.selected).toEqual(['abcd\u6f22\u5b57']);
  });

  it('should keep a space the program wrote in the last column before a wide character', () => {
    const m = mount({ cols: 5, rows: 3 });
    // five columns of `abcd ` and then a wide character, which wraps without padding
    m.vt.write('abcd ');
    m.vt.write('\u6f22');
    m.drag([0, 0], [[4, 1]]);

    expect(m.selected).toEqual(['abcd \u6f22']);
  });

  it('should be joined to the row it ran onto when it is copied', () => {
    const m = mount({ cols: 5, rows: 3 });
    m.vt.write('abcdefghij\r\nxy');
    m.drag([0, 0], [[4, 2]]);

    expect(m.selected).toEqual(['abcdefghij\nxy']);
  });

  it('should keep the space a row wrapped after, which the program wrote', () => {
    const m = mount({ cols: 5, rows: 3 });
    m.vt.write('abcd ef');
    m.drag([0, 0], [[4, 1]]);

    expect(m.selected).toEqual(['abcd ef']);
  });

  it('should join a line that wrapped into the history', () => {
    const m = mount({ cols: 4, rows: 2 });
    m.vt.write('abcdefgh\r\nij\r\nkl');
    // the screen is `ij` and `kl`, and the line that wrapped is the two rows of history
    expect(m.vt.scrollbackLength).toBe(2);
    m.pageUp();
    m.pageUp();
    m.drag([0, 0], [[3, 1]]);

    expect(m.selected).toEqual(['abcdefgh']);
  });

  it('should break where the program broke the line', () => {
    const m = mount({ cols: 5, rows: 3 });
    m.vt.write('abc\r\ndef');
    m.drag([0, 0], [[2, 1]]);

    expect(m.selected).toEqual(['abc\ndef']);
  });
});

describe('a child that tracks the mouse', () => {
  const track = (m: ReturnType<typeof mount>) => m.vt.write('\x1b[?1002h\x1b[?1006h');

  it('should be sent a plain drag and select nothing', () => {
    const m = mount();
    m.vt.write('hello');
    track(m);
    m.drag([0, 0], [[3, 0]]);

    expect(m.selected).toEqual([]);
    expect(m.sent).toEqual(['\x1b[<0;1;1M', '\x1b[<32;4;1M', '\x1b[<0;4;1m']);
    expect(m.drawn().lines).toEqual(['..........', '..........', '..........']);
  });

  it('should select with a Shift drag, and send the child none of it', () => {
    const m = mount();
    m.vt.write('hello\r\nworld');
    track(m);
    m.drag([0, 0], [[2, 1]], { shift: true });

    expect(m.selected).toEqual(['hello\nwor']);
    expect(m.sent).toEqual([]);
  });

  it('should finish a Shift drag whose Shift was let go, and not send the release to a child that never saw the press', () => {
    const m = mount();
    m.vt.write('hello\r\nworld');
    track(m);
    m.press(0, 0, { shift: true });
    // Shift let go part of the way: the rest of the drag is still the selection's
    m.move(2, 1);
    m.release(2, 1);

    expect(m.sent).toEqual([]);
    expect(m.selected).toEqual(['hello\nwor']);
  });

  it('should clear a selection with a press the child takes', () => {
    const m = mount();
    m.vt.write('hello');
    track(m);
    m.drag([0, 0], [[2, 0]], { shift: true });
    expect(m.drawn().lines[0]).toBe('###.......');

    m.drag([0, 0], []);
    expect(m.drawn().lines[0]).toBe('..........');
    expect(m.sent).toEqual(['\x1b[<0;1;1M', '\x1b[<0;1;1m']);
  });

  it('should be selected from by a read-only view with a plain drag, since there is no child to send it to', () => {
    const m = mount({ onInput: false });
    m.vt.write('hello');
    track(m);
    m.drag([0, 0], [[2, 0]]);

    expect(m.selected).toEqual(['hel']);
  });

  it('should keep the Shift-drag selection when the child leaves its tracking mode', () => {
    const m = mount();
    m.vt.write('hello');
    track(m);
    m.drag([0, 0], [[2, 0]], { shift: true });
    m.vt.write('\x1b[?1002l');
    flush();

    expect(m.drawn().lines[0]).toBe('###.......');
  });
});

describe('what the view leaves to the router', () => {
  it('should take no drag without onSelect', () => {
    const m = mount({ onSelect: false });
    m.vt.write('hello');
    m.drag([0, 0], [[2, 0]]);

    expect(m.stopped).toEqual([]);
    expect(m.drawn().lines[0]).toBe('..........');
  });

  it('should not take an Alt drag, which is a block for the router to make', () => {
    const m = mount();
    m.vt.write('hello');
    m.drag([0, 0], [[2, 0]], { meta: true });

    expect(m.selected).toEqual([]);
    expect(m.stopped).toEqual([]);
  });

  it('should not take a drag where selectable is false', () => {
    const m = mount({ selectable: false });
    m.vt.write('hello');
    m.drag([0, 0], [[2, 0]]);

    expect(m.selected).toEqual([]);
    expect(m.drawn().lines[0]).toBe('..........');
  });

  it('should take the moves and the release of its own drag from every router handler, and not the press', () => {
    const m = mount();
    m.vt.write('hello');
    m.drag([0, 0], [[2, 0]]);

    // a press is not stopped, because a click focusing the view is its default action
    expect(m.stopped).toEqual(['mousemove', 'mouseup']);
  });
});

describe('a selection that the view can no longer read', () => {
  it('should be dropped when the screen changes size', () => {
    const m = mount();
    m.vt.write('hello');
    m.drag([0, 0], [[2, 0]]);
    expect(m.drawn().lines[0]).toBe('###.......');

    m.vt.resize(8, 3);
    m.view.onResize?.(m.view);
    flush();
    expect(m.drawn().lines.every((line) => !line.includes('#'))).toBe(true);
  });

  it('should be dropped when the program switches to the alternate screen', () => {
    const m = mount();
    m.vt.write('hello');
    m.drag([0, 0], [[2, 0]]);
    m.vt.write('\x1b[?1049h');
    flush();

    expect(m.drawn().lines.every((line) => !line.includes('#'))).toBe(true);
  });

  it('should be read as what is left when the history drops the rows it began in', () => {
    const m = mount({ rows: 2, scrollback: 2 });
    m.vt.write('a1\r\na2\r\na3\r\na4');
    // the screen is a3 and a4, and the press is on a3
    m.press(0, 0);
    m.move(1, 0);
    m.vt.write('\r\na5\r\na6\r\na7');
    flush();
    // a3 has been cut from the history by the lines since, so the copy starts at what is held
    m.move(1, 1);
    m.release(1, 1);

    expect(m.selected).toEqual(['a4\na5\na6\na7']);
  });

  it('should keep a drag the screen changed under from the child, to its release', () => {
    const m = mount();
    m.vt.write('hello');
    m.vt.write('\x1b[?1002h\x1b[?1006h');
    m.press(0, 0, { shift: true });
    m.move(1, 0);
    m.vt.write('\x1b[?1049h');
    m.move(2, 0);
    m.release(2, 0);

    expect(m.sent).toEqual([]);
    expect(m.selected).toEqual([]);
  });

  it('should be a selection of the screen alone on the alternate screen', () => {
    const m = mount();
    m.vt.write('\x1b[?1049h\x1b[Hone\r\ntwo');
    m.drag([0, 0], [[2, 1]]);

    expect(m.selected).toEqual(['one\ntwo']);
  });
});

describe('selecting by word and by line', () => {
  it('should select the word under a double-click', () => {
    const m = mount({ cols: 20 });
    m.vt.write('one two-three four');
    m.click(5, 0, 1);
    m.click(5, 0, 2);

    expect(m.selected).toEqual(['two-three']);
    expect(m.drawn().lines[0]).toBe('....#########.......');
  });

  it('should select the line under a triple-click, as one line where it wrapped', () => {
    const m = mount({ cols: 10 });
    m.vt.write('abcdefghijklmno\r\nnext');
    m.click(2, 1, 3);

    expect(m.selected).toEqual(['abcdefghijklmno']);
    expect(m.drawn().lines).toEqual(['##########', '##########', '..........']);
  });

  it('should select a run of blanks, and a run of punctuation, as the word under the click', () => {
    const m = mount({ cols: 20 });
    m.vt.write('a   ((b))');
    m.press(2, 0, {}, 2);
    // the spaces are the selection, though a row's trailing blanks are not copied
    expect(m.drawn().lines[0]).toBe('.###................');
    m.release(2, 0);
    m.click(5, 0, 1);
    m.click(5, 0, 2);

    expect(m.selected).toEqual(['((']);
  });

  it('should not break a word at the edge of a row it wrapped across', () => {
    const m = mount({ cols: 10 });
    m.vt.write('xx abcdefghijklmn yy');
    // the word begins on the first row and ends on the second
    m.click(8, 0, 2);

    expect(m.selected).toEqual(['abcdefghijklmn']);
  });

  it('should find the start of a word on the row above when the click is on the row it wrapped onto', () => {
    const m = mount({ cols: 10 });
    m.vt.write('xx abcdefghijklmn yy');
    m.click(2, 1, 2);

    expect(m.selected).toEqual(['abcdefghijklmn']);
  });

  it('should not reach into the main screen from the alternate one, for a word or a line', () => {
    const m = mount({ cols: 5 });
    // the newest row of history wrapped into what was the screen's first row, then a full-screen
    // program began: its first row is not a continuation of that
    m.vt.write('x\r\ny\r\nSECRETtail\r\nlast\r\n');
    m.vt.write('\u001b[?1049h\u001b[H\u001b[2Jvim');
    m.click(1, 0, 2);
    m.click(1, 0, 3);

    expect(m.selected).toEqual(['vim', 'vim']);
  });

  it('should still select words and lines of history a view shows when a program takes the alternate screen', () => {
    const m = mount({ cols: 10 });
    m.vt.write('h1 aa\r\nh2 bb\r\nh3 cc\r\nh4 dd\r\nh5 ee\r\n');
    m.wheel('up');
    m.vt.write('\u001b[?1049h\u001b[H\u001b[2Jvim file');
    m.click(4, 0, 2);
    m.click(4, 0, 3);

    expect(m.selected).toEqual(['aa', 'h1 aa']);
  });

  it('should not join the newest history row to the alternate screen from the history side either', () => {
    const m = mount({ cols: 5 });
    m.vt.write('x\r\ny\r\nSECRETtail\r\nlast\r\n');
    // the view is reading the history when the program takes the alternate screen, and the last
    // row it shows is the newest of the history: SECRE, which wrapped
    m.wheel('up');
    m.vt.write('\u001b[?1049h\u001b[H\u001b[2Jvim');
    m.click(1, 2, 2);
    m.click(1, 2, 3);

    expect(m.selected).toEqual(['SECRE', 'SECRE']);
  });

  it('should join a word across the padding a wide character left at the end of a wrapped row', () => {
    const m = mount({ cols: 5 });
    m.vt.write('ab\u4e2d\u6587\u5b57x');
    m.click(0, 0, 2);

    expect(m.selected).toEqual(['ab\u4e2d\u6587\u5b57x']);
  });

  it('should select a wide character whole', () => {
    const m = mount({ cols: 10 });
    m.vt.write('ab \u4e2d\u6587 cd');
    m.click(3, 0, 2);

    expect(m.selected).toEqual(['\u4e2d\u6587']);
    expect(m.drawn().lines[0]).toBe('...####...');
  });

  it('should cycle back to a plain press on the fourth click', () => {
    const m = mount({ cols: 20 });
    m.vt.write('one two');
    m.click(5, 0, 4);

    expect(m.selected).toEqual([]);
  });

  it('should grow by whole words as a drag goes on from a double-click', () => {
    const m = mount({ cols: 30 });
    m.vt.write('alpha beta gamma delta');
    m.press(7, 0, {}, 2);
    m.move(14, 0);
    m.release(14, 0);
    m.press(7, 0, {}, 2);
    m.move(1, 0);
    m.release(1, 0);

    // forward to the end of the word under the pointer, and back to the start of it
    expect(m.selected).toEqual(['beta gamma', 'alpha beta']);
  });

  it('should grow by whole lines as a drag goes on from a triple-click', () => {
    const m = mount();
    m.vt.write('one\r\ntwo\r\nthree');
    m.press(1, 0, {}, 3);
    m.move(1, 1);
    m.release(1, 1);

    expect(m.selected).toEqual(['one\ntwo']);
  });

  it('should select a word from the history', () => {
    const m = filled();
    m.pageUp();
    m.click(2, 0, 2);

    expect(m.selected).toEqual(['line4']);
  });

  it('should take a double-click over a child that tracks the mouse only with Shift, and send the child the rest', () => {
    const m = mount({ cols: 20 });
    m.vt.write('\u001b[?1000h\u001b[?1006hone two');
    m.click(5, 0, 2);
    expect(m.selected).toEqual([]);
    expect(m.sent.length).toBe(2);

    m.sent.length = 0;
    m.click(5, 0, 2, { shift: true });
    expect(m.selected).toEqual(['two']);
    expect(m.sent).toEqual([]);
  });
});

describe('extending a selection', () => {
  it('should extend the end of the selection a Shift click is past', () => {
    const m = mount({ cols: 20 });
    m.vt.write('abcdefghijklmnop');
    m.drag([2, 0], [[4, 0]]);
    m.click(9, 0, 1, { shift: true });

    expect(m.selected).toEqual(['cde', 'cdefghij']);
    expect(m.drawn().lines[0]).toBe('..########..........');
  });

  it('should extend the start of the selection a Shift click is before', () => {
    const m = mount({ cols: 20 });
    m.vt.write('abcdefghijklmnop');
    m.drag([5, 0], [[7, 0]]);
    m.click(1, 0, 1, { shift: true });

    expect(m.selected.at(-1)).toBe('bcdefgh');
  });

  it('should move whichever end a Shift click inside the selection is nearer', () => {
    const m = mount({ cols: 20 });
    m.vt.write('abcdefghijklmnop');
    m.drag([2, 0], [[11, 0]]);
    m.click(4, 0, 1, { shift: true });
    m.click(10, 0, 1, { shift: true });

    // the first moved the start in to e, the second the end back to k
    expect(m.selected.slice(1)).toEqual(['efghijkl', 'efghijk']);
  });

  it('should begin another selection, and not extend, when the Shift press is dragged', () => {
    const m = mount({ cols: 20 });
    m.vt.write('abcdefghijklmnop');
    m.drag([2, 0], [[4, 0]]);
    m.drag([8, 0], [[10, 0]], { shift: true });

    expect(m.selected).toEqual(['cde', 'ijk']);
  });

  it('should treat a move report from the cell the Shift press was on as still a click', () => {
    const m = mount({ cols: 20 });
    m.vt.write('abcdefghijklmnop');
    m.drag([2, 0], [[4, 0]]);
    m.press(9, 0, { shift: true });
    m.move(9, 0);
    m.release(9, 0);

    expect(m.selected).toEqual(['cde', 'cdefghij']);
  });

  it('should leave the selection standing while a Shift press has not yet moved', () => {
    const m = mount({ cols: 20 });
    m.vt.write('abcdefghijklmnop');
    m.drag([2, 0], [[4, 0]]);
    m.press(9, 0, { shift: true });

    expect(m.drawn().lines[0]).toBe('..###...............');
  });

  it('should start a selection with a Shift click where none stands, which selects nothing', () => {
    const m = mount({ cols: 20 });
    m.vt.write('abcdefghijklmnop');
    m.click(9, 0, 1, { shift: true });

    expect(m.selected).toEqual([]);
  });

  it('should extend with a right click where the view has the mouse', () => {
    const m = mount({ cols: 20 });
    m.vt.write('abcdefghijklmnop');
    m.drag([2, 0], [[4, 0]]);
    m.other('right', 9, 0, 'mousedown');
    m.other('right', 9, 0, 'mouseup');

    expect(m.selected).toEqual(['cde', 'cdefghij']);
    expect(m.sent).toEqual([]);
  });

  it('should send a right click to a child that has the mouse, and not extend', () => {
    const m = mount({ cols: 20 });
    m.vt.write('\u001b[?1000h\u001b[?1006habcdefghijklmnop');
    m.other('right', 9, 0, 'mousedown');

    expect(m.selected).toEqual([]);
    expect(m.sent.length).toBe(1);
  });
});

describe('copy mode', () => {
  const track = '\u001b[?1000h\u001b[?1006h';

  it('should select with a plain drag over a child that has the mouse, and send the child nothing', () => {
    const mode = new State(true);
    const m = mount({ cols: 20, copyMode: mode });
    m.vt.write(`${track}hello world`);
    m.drag([0, 0], [[4, 0]]);

    expect(m.selected).toEqual(['hello']);
    expect(m.sent).toEqual([]);
  });

  it('should leave the mouse to the child while it is off, which is the default', () => {
    const mode = new State(false);
    const m = mount({ cols: 20, copyMode: mode });
    m.vt.write(`${track}hello world`);
    m.drag([0, 0], [[4, 0]]);

    expect(m.selected).toEqual([]);
    expect(m.sent.length).toBeGreaterThan(0);
  });

  it('should follow the State both ways', () => {
    const mode = new State(false);
    const m = mount({ cols: 20, copyMode: mode });
    m.vt.write(`${track}hello world`);
    mode.set(true);
    m.drag([0, 0], [[4, 0]]);
    mode.set(false);
    m.sent.length = 0;
    m.drag([0, 0], [[4, 0]]);

    expect(m.selected).toEqual(['hello']);
    expect(m.sent.length).toBeGreaterThan(0);
  });

  it('should select a word with a double-click over a child that has the mouse', () => {
    const m = mount({ cols: 20, copyMode: true });
    m.vt.write(`${track}hello world`);
    m.click(7, 0, 2);

    expect(m.selected).toEqual(['world']);
    expect(m.sent).toEqual([]);
  });

  it('should read the history with the wheel', () => {
    const m = filled({ copyMode: true });
    m.vt.write(track);
    m.wheel('up');

    expect(m.drawn().text.map((l) => l.trimEnd())).toEqual(['line2', 'line3', 'line4']);
    expect(m.sent).toEqual([]);
  });

  it('should select from the history of a child that has the mouse', () => {
    const m = filled({ copyMode: true });
    m.vt.write(track);
    m.wheel('up');
    m.drag([0, 0], [[4, 1]]);

    expect(m.selected).toEqual(['line2\nline3']);
  });

  it('should keep every key from the child, and say it took them', () => {
    const m = mount({ copyMode: true });

    expect(m.key('a')).toBe(true);
    expect(m.key('enter')).toBe(true);
    expect(m.sent).toEqual([]);
  });

  it('should keep a paste from the child', () => {
    const m = mount({ copyMode: true });
    let stoppedIt = false;
    m.view.onPaste?.({
      current: m.view,
      stop() {
        stoppedIt = true;
      },
      stopped: false,
      target: m.view,
      text: 'pasted',
    } as never);

    expect(stoppedIt).toBe(true);
    expect(m.sent).toEqual([]);
  });

  it('should move through the history with the keys', () => {
    const m = filled({ copyMode: true });
    const lines = () => m.drawn().text.map((l) => l.trimEnd());

    m.key('k');
    expect(lines()).toEqual(['line4', 'line5', 'line6']);
    m.key('up');
    expect(lines()).toEqual(['line3', 'line4', 'line5']);
    m.key('j');
    expect(lines()).toEqual(['line4', 'line5', 'line6']);
    m.key('g');
    expect(lines()).toEqual(['line0', 'line1', 'line2']);
    m.key('pagedown');
    expect(lines()).toEqual(['line1', 'line2', 'line3']);
    m.key('pageup');
    expect(lines()).toEqual(['line0', 'line1', 'line2']);
    m.key('G');
    expect(lines()).toEqual(['line5', 'line6', 'line7']);
    m.key('home');
    m.key('end');
    expect(lines()).toEqual(['line5', 'line6', 'line7']);
  });

  it('should leave with Escape, taking the selection and the scroll with it', () => {
    const mode = new State(true);
    const m = filled({ copyMode: mode });
    m.key('up');
    m.drag([0, 0], [[3, 1]]);
    expect(m.drawn().lines.join('')).toContain('#');

    expect(m.key('escape')).toBe(true);

    expect(mode.get()).toBe(false);
    expect(m.drawn().lines).toEqual(['..........', '..........', '..........']);
    expect(m.drawn().text.map((l) => l.trimEnd())).toEqual(['line5', 'line6', 'line7']);
  });

  it('should keep a held drag from the child when Escape leaves copy mode in the middle of it', () => {
    const mode = new State(true);
    const m = mount({ cols: 20, copyMode: mode });
    m.vt.write(`${track}hello world`);
    m.press(0, 0);
    m.move(3, 0);
    m.key('escape');
    m.move(4, 0);
    m.release(4, 0);

    expect(mode.get()).toBe(false);
    expect(m.sent).toEqual([]);
  });

  it('should not let another button end a held drag, or send it to the child', () => {
    const m = mount({ cols: 20, copyMode: true });
    m.vt.write(`${track}hello world`);
    m.press(0, 0);
    m.move(3, 0);
    m.other('right', 8, 0, 'mousedown');
    m.other('right', 8, 0, 'mouseup');
    m.move(4, 0);
    m.release(4, 0);

    expect(m.selected).toEqual(['hello']);
    expect(m.sent).toEqual([]);
  });

  it('should leave with q, and send the next key to the child', () => {
    const mode = new State(true);
    const m = mount({ copyMode: mode });
    m.key('q');
    m.key('a');

    expect(mode.get()).toBe(false);
    expect(m.sent).toEqual(['a']);
  });

  it('should leave the wheel on the alternate screen to nobody, rather than send the child arrows', () => {
    const m = mount({ copyMode: true });
    m.vt.write('\u001b[?1049h');
    m.wheel('up');

    expect(m.sent).toEqual([]);
  });

  it('should carry the class an app styles it by while it is on', () => {
    const mode = new State(false);
    const m = mount({ copyMode: mode });
    expect(m.view.classes).not.toContain('is-copying');
    mode.set(true);
    flush();
    expect(m.view.classes).toContain('is-copying');
  });

  it('should refuse a copyMode that is not a boolean or a State', () => {
    expect(() => mount({ copyMode: 'yes' as never })).toThrow(TypeError);
  });
});
