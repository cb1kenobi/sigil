import { createCanvas, createSelection } from '../../src/canvas/index.js';
import { ListView } from '../../src/components/list-view.js';
import { createPager } from '../../src/components/pager.js';
import { TerminalView } from '../../src/components/terminal-view.js';
import { TextArea } from '../../src/components/text-area.js';
import { box, type Element } from '../../src/element/index.js';
import type { KeyEvent, MouseEvent } from '../../src/input/index.js';
import { render } from '../../src/renderer/index.js';
import { createEffects, flush, State } from '../../src/signals/index.js';
import type { Terminal } from '../../src/terminal/index.js';
import { createEmulator } from '../../src/vt/emulator.js';
import { beforeEach, describe, expect, it } from 'vitest';

/**
 * A selection over a component that moves its content without a scroll box.
 *
 * The renderer drops a selection when a box under it scrolls, and hears that through
 * the element's `scrollTo()`. A component that draws its own window of something longer
 * -- a terminal's history, a text area's lines -- never calls it unless it says so, so
 * the highlight stayed on cells that now held other text. The ones built on a scroll box
 * already said it, and are pinned here so that the answer is one rule for all of them.
 */

let effects = createEffects();
beforeEach(() => {
  effects = createEffects();
});

/** A frame painted over a canvas that records nothing: what is asked is the selection. */
function mount(make: () => Element, width = 20, height = 6) {
  const canvas = createCanvas({ height, width });
  const terminal = {
    height,
    onResize: () => () => {},
    restore() {},
    width,
    write: () => true,
  } as unknown as Terminal;
  const backend = {
    active: true,
    canvas,
    done() {},
    height,
    isLive: true,
    present() {},
    render(draw: (painter: never, canvas: never) => void) {
      canvas.paint(draw as never);
    },
    resize() {},
    stop() {},
    terminal,
    width,
    write() {},
  };
  let host!: Element;
  const view = render(() => (host = make()), {
    backend: backend as never,
    colorLevel: 3,
    effects,
    terminal,
  });
  view.frame();
  return {
    host,
    /** Selects from one cell to another, and paints the frame that shows it. */
    select(from: [number, number], to: [number, number]) {
      view.setSelection(createSelection({ x: from[0], y: from[1] }, { x: to[0], y: to[1] }));
      view.frame();
    },
    /** What is selected now, or `undefined` once the renderer dropped it. */
    get selected(): string | undefined {
      return view.selection === undefined ? undefined : view.selectionText();
    },
    view,
  };
}

const wheel = (el: Element, dir: 'down' | 'up') =>
  el.onMouse?.({
    button: undefined,
    ctrl: false,
    current: el,
    kind: 'wheel',
    meta: false,
    shift: false,
    stop() {},
    stopped: false,
    target: el,
    wheel: dir,
    x: 1,
    y: 1,
  } as MouseEvent);

const press = (el: Element, name: string, sequence = '') => {
  el.onKey?.({
    current: el,
    key: { ctrl: false, meta: false, name, sequence, shift: false },
    paste: false,
    stop() {},
    stopped: false,
    target: el,
  } as KeyEvent);
  flush();
};

const CSI = `${String.fromCharCode(0x1b)}[`;

const lines = (count: number, label: string) =>
  Array.from({ length: count }, (_, i) => `${label}${i}`);

describe('a selection over a terminal view', () => {
  /** An emulator four rows high with eight rows of output, so four are history. */
  function filled() {
    const vt = createEmulator({ cols: 10, rows: 4 });
    vt.write(lines(8, 'line').join('\r\n'));
    return vt;
  }
  const over = (vt: ReturnType<typeof filled>) =>
    mount(() => TerminalView({ emulator: vt, props: { height: 4, width: 10 } }));

  it('should drop the selection when the wheel reads history under it', () => {
    const m = over(filled());
    m.select([0, 1], [4, 2]);
    expect(m.selected).toBe('line5\nline6');

    wheel(m.host, 'up');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should drop the selection when output scrolls the live screen under it', () => {
    const vt = filled();
    const m = over(vt);
    m.select([0, 1], [4, 2]);
    expect(m.selected).toBe('line5\nline6');

    vt.write('\r\nmore');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should keep a selection over a view that output reached without moving it', () => {
    const vt = filled();
    const m = over(vt);
    m.select([0, 1], [4, 2]);

    // the cursor is on the last row, so a write to it moves nothing that is on screen
    vt.write('!');
    m.view.frame();

    expect(m.selected).toBe('line5\nline6');
  });

  it('should keep a selection over a view held on old rows while output arrives', () => {
    const vt = filled();
    const m = over(vt);
    wheel(m.host, 'up');
    m.view.frame();
    m.select([0, 1], [4, 2]);
    const held = m.selected;
    expect(held).toBe('line2\nline3');

    // the view keeps the same rows in sight as each one that scrolled off pushes them up
    vt.write('\r\nmore');
    m.view.frame();

    expect(m.selected).toBe(held);
  });

  it('should hold a selection through a synchronized frame, and drop it when the frame is shown', () => {
    const vt = filled();
    const m = over(vt);
    m.select([0, 1], [4, 2]);

    // the program begins a frame and scrolls the screen inside it: nothing is shown yet
    vt.write(`${CSI}?2026h\r\nheld1\r\nheld2`);
    m.view.frame();
    expect(m.selected, 'while the frame is held').toBe('line5\nline6');

    vt.write(`${CSI}?2026l`);
    m.view.frame();
    expect(m.selected, 'once it is shown').toBeUndefined();
  });

  it('should keep a selection through a paste during a held frame, which moves nothing', () => {
    const vt = filled();
    const m = mount(() =>
      TerminalView({ emulator: vt, onInput: () => {}, props: { height: 4, width: 10 } })
    );
    m.select([0, 1], [4, 2]);
    vt.write(`${CSI}?2026h\r\nheld1`);
    m.view.frame();

    m.host.onPaste?.({ stop() {}, text: 'pasted' } as never);
    m.view.frame();

    expect(m.selected).toBe('line5\nline6');
  });

  it('should drop the selection when typing takes the view back to the live screen', () => {
    const vt = filled();
    const m = mount(() =>
      TerminalView({ emulator: vt, onInput: () => {}, props: { height: 4, width: 10 } })
    );
    wheel(m.host, 'up');
    m.view.frame();
    m.select([0, 1], [4, 2]);
    expect(m.selected).toBe('line2\nline3');

    press(m.host, 'a', 'a');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });
});

describe('a selection over a text area', () => {
  const value = lines(30, 'row ').join('\n');
  const over = () =>
    mount(() => TextArea({ caret: { col: 0, line: 0 }, props: { height: 5, width: 20 }, value }));

  it('should drop the selection when the wheel scrolls the text under it', () => {
    const m = over();
    m.select([0, 1], [4, 2]);
    expect(m.selected).toBe('row 1\nrow 2');

    wheel(m.host, 'down');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should drop the selection when a page key moves the view under it', () => {
    const m = over();
    m.select([0, 1], [4, 2]);

    press(m.host, 'pagedown');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should drop the selection when the caret walks off the bottom and the view follows', () => {
    const m = over();
    m.select([0, 1], [4, 2]);

    for (let i = 0; i < 6; i++) {
      press(m.host, 'down');
    }
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should keep a selection when the view began scrolled, and typing did not move it', () => {
    // a caret that starts far down is revealed by the first paint, which moves the view without a
    // redraw: the element must already know where it is, or the first key reads as a scroll
    const m = mount(() =>
      TextArea({ caret: { col: 0, line: 20 }, props: { height: 5, width: 20 }, value })
    );
    m.select([0, 1], [4, 2]);
    const held = m.selected;
    expect(held).toBe('row 17\nrow 1');

    press(m.host, 'x', 'x');
    m.view.frame();

    expect(m.selected).toBe(held);
  });

  it('should keep a selection when Enter grows an area that sizes itself to its lines', () => {
    // the area is as tall as its lines: the redraw works the view out against the box it had, and
    // the paint gives it the taller one, so nothing moved
    let area!: Element;
    const m = mount(() =>
      box(
        { 'flex-direction': 'column' },
        (area = TextArea({ caret: { col: 2, line: 2 }, value: 'a0\na1\na2' }))
      )
    );
    m.select([0, 0], [1, 1]);
    expect(m.selected).toBe('a0\na1');

    press(area, 'enter', '\r');
    m.view.frame();

    expect(m.selected).toBe('a0\na1');
  });

  it('should keep a selection over a view that typing did not move', () => {
    const m = over();
    m.select([0, 1], [4, 2]);

    press(m.host, 'x', 'x');
    m.view.frame();

    expect(m.selected).toBe('row 1\nrow 2');
  });
});

describe('a selection over what a scroll box holds', () => {
  it('should be dropped when a pager scrolls under it', () => {
    const pager = createPager({
      content: lines(30, 'page ').join('\n'),
      props: { height: 5, width: 20 },
    });
    const m = mount(() => pager.element);
    m.select([0, 1], [4, 2]);
    expect(m.selected).toContain('page');

    press(pager.element, 'j');
    press(pager.element, 'j');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should be dropped when a list moves its cursor past the window', () => {
    const list = ListView({ items: lines(30, 'item '), props: { height: 5, width: 20 } });
    const m = mount(() => list);
    m.select([0, 1], [4, 2]);
    expect(m.selected).toBeDefined();

    for (let i = 0; i < 8; i++) {
      press(list, 'down');
    }
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should be kept when a list swaps its items in place, which moves nothing', () => {
    // the rows under the cells are replaced, as a text node's are when its signal
    // changes: that is an update rather than a scroll, and the renderer answers only the second
    const items = new State(lines(30, 'item '));
    const list = ListView({ items, props: { height: 5, width: 20 } });
    const m = mount(() => list);
    m.select([0, 1], [4, 2]);
    expect(m.selected).toContain('item');

    items.set(lines(30, 'other '));
    flush();
    m.view.frame();

    expect(m.selected).toContain('othe');
  });
});
