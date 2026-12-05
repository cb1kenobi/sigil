import { createCanvas, createSelection } from '../../src/canvas/index.js';
import { DiffView } from '../../src/components/diff-view.js';
import { ListView } from '../../src/components/list-view.js';
import { createPager } from '../../src/components/pager.js';
import { TerminalView } from '../../src/components/terminal-view.js';
import { TextArea } from '../../src/components/text-area.js';
import { box, type Element, text } from '../../src/element/index.js';
import type { KeyEvent, MouseEvent } from '../../src/input/index.js';
import { render } from '../../src/renderer/index.js';
import { createEffects, flush, State } from '../../src/signals/index.js';
import type { Terminal } from '../../src/terminal/index.js';
import { createEmulator } from '../../src/vt/emulator.js';
import { setup } from './helpers.js';
import { beforeEach, describe, expect, it } from 'vitest';

/**
 * A selection over a component that moves its content without a scroll box.
 *
 * The renderer drops a selection when a box under it scrolls, and hears that through
 * the element's `scrollTo()` or its `moved()`. A component that draws its own window of
 * something longer -- a terminal's history, a text area's lines -- says neither unless it
 * is written to, so the highlight stayed on cells that now held other text. The ones built on a scroll box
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
  let paints = 0;
  const backend = {
    active: true,
    canvas,
    done() {},
    height,
    isLive: true,
    present() {},
    render(draw: (painter: never, canvas: never) => void) {
      paints++;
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
    /**
     * Runs frames until one paints nothing, and says how many painted.
     *
     * What a key causes: the frame it asked for and any the paint asked for after it.
     */
    paintsUntilQuiet(): number {
      const before = paints;
      for (let guard = 0; guard < 10; guard++) {
        const at = paints;
        view.frame();
        if (paints === at) {
          break;
        }
      }
      return paints - before;
    },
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
    // the area is as tall as its lines, and the paint gives it the taller box: nothing moved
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

describe('a selection over a terminal view, by page key', () => {
  const vt = () => {
    const made = createEmulator({ cols: 10, rows: 4 });
    made.write(lines(8, 'line').join('\r\n'));
    return made;
  };
  const over = (emulator: ReturnType<typeof vt>) =>
    mount(() => TerminalView({ emulator, props: { height: 4, width: 10 } }));
  const shiftKey = (el: Element, name: string) => {
    el.onKey?.({
      current: el,
      key: { ctrl: false, meta: false, name, sequence: '', shift: true },
      paste: false,
      stop() {},
      stopped: false,
      target: el,
    } as KeyEvent);
    flush();
  };

  it('should drop the selection when a page key moves the view into history', () => {
    const m = over(vt());
    m.select([0, 1], [4, 2]);
    expect(m.selected).toBe('line5\nline6');

    shiftKey(m.host, 'pageup');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should drop the selection when a page key moves the view back out of history', () => {
    const m = over(vt());
    shiftKey(m.host, 'pageup');
    m.view.frame();
    m.select([0, 1], [4, 2]);
    expect(m.selected).toContain('line');

    shiftKey(m.host, 'pagedown');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });
});

describe('a selection over a text area scrolled sideways', () => {
  const long = Array.from({ length: 6 }, (_, i) => `${i}`.repeat(60)).join('\n');
  const over = () =>
    mount(() =>
      TextArea({ caret: { col: 0, line: 0 }, props: { height: 5, width: 20 }, value: long })
    );

  it('should drop the selection when the caret walks off the right edge and the view follows', () => {
    const m = over();
    m.select([0, 1], [4, 1]);
    expect(m.selected).toBe('11111');

    press(m.host, 'end');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should keep the selection while the caret moves inside the columns on screen', () => {
    const m = over();
    m.select([0, 1], [4, 1]);

    press(m.host, 'right');
    press(m.host, 'right');
    m.view.frame();

    expect(m.selected).toBe('11111');
  });
});

describe('the frames a text area page key causes', () => {
  const value = lines(30, 'row ').join('\n');

  it('should be one, however far the view moved (SIG-898)', () => {
    const m = mount(() =>
      TextArea({ caret: { col: 0, line: 0 }, props: { height: 5, width: 20 }, value })
    );
    m.paintsUntilQuiet();
    m.select([0, 1], [4, 2]);

    press(m.host, 'pagedown');

    expect(m.paintsUntilQuiet(), 'the move found at paint asked for a frame of its own').toBe(1);
    expect(m.selected, 'and the selection still heard it').toBeUndefined();
  });
});

describe('a selection over a viewport that a layout moved without scrolling it', () => {
  /**
   * Two clipping boxes in a column with a spacer above each, so either can be pushed down.
   *
   * A clipping box is a viewport to the renderer, and nothing here scrolls one.
   */
  function stacked() {
    let above!: Element;
    let between!: Element;
    const pane = (...rows: string[]) =>
      box(
        { 'flex-direction': 'column', height: rows.length, overflow: 'hidden' },
        ...rows.map((row) => text(row))
      );
    const m = mount(
      () =>
        box(
          { 'flex-direction': 'column' },
          (above = box({ height: 0 })),
          pane('alpha', 'beta'),
          (between = box({ height: 0 })),
          pane('gamma', 'delta')
        ),
      20,
      8
    );
    return { above, between, m };
  }

  it('should drop the selection when a sibling above grows and pushes the viewport down', () => {
    const { above, m } = stacked();
    m.select([0, 0], [4, 1]);
    expect(m.selected).toBe('alpha\nbeta');

    above.setProp('height', 2);
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should drop the selection when a viewport moves onto the cells it covers', () => {
    // the selection is over the blank rows above, and the pane arrives under it
    const { above, m } = stacked();
    above.setProp('height', 3);
    m.view.frame();
    m.select([0, 0], [4, 1]);
    expect(m.selected).toBeDefined();

    above.setProp('height', 0);
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should keep the selection when an unrelated sibling grows and moves another viewport', () => {
    const { between, m } = stacked();
    m.select([0, 0], [4, 1]);

    between.setProp('height', 2);
    m.view.frame();

    expect(m.selected).toBe('alpha\nbeta');
  });

  it('should keep the selection when a layout moves nothing', () => {
    const { above, m } = stacked();
    m.select([0, 0], [4, 1]);

    above.setProp('height', 0);
    above.setProp('width', 3);
    m.view.frame();

    expect(m.selected).toBe('alpha\nbeta');
  });
});

describe('a selection over a viewport that left the clip of its ancestor', () => {
  it('should drop the selection when the viewport moved out of view as the clip shrank', () => {
    // judged by the clip it had: this frame's clip hides the cells it left, which is the point
    let outer!: Element;
    const m = mount(
      () =>
        box(
          { 'flex-direction': 'column' },
          (outer = box(
            {
              'flex-direction': 'column',
              height: 6,
              'justify-content': 'flex-end',
              overflow: 'hidden',
            },
            box(
              { 'flex-direction': 'column', height: 2, overflow: 'hidden' },
              text('alpha'),
              text('beta')
            )
          )),
          text('below1'),
          text('below2')
        ),
      20,
      10
    );
    m.select([0, 4], [4, 5]);
    expect(m.selected).toBe('alpha\nbeta');

    outer.setProp('height', 4);
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });
});

describe('a selection over a viewport that one frame moved and moved back', () => {
  it('should be kept when a layout handler undoes the move in the second layout', () => {
    let header!: Element;
    let footer!: Element;
    let viewport!: Element;
    /** Where the viewport was after each layout of a frame. */
    const seen: (number | undefined)[] = [];
    const m = mount(
      () => {
        const root = box(
          { 'flex-direction': 'column' },
          (header = box({ height: 1 }, text('head'))),
          (footer = box({ height: 2 }, text('status'))),
          (viewport = box(
            { 'flex-direction': 'column', height: 2, overflow: 'hidden' },
            text('alpha'),
            text('beta')
          ))
        );
        // header and footer share three rows: what the header takes, the footer gives back
        root.onLayout = () => {
          seen.push(viewport.box?.y);
          const want = 3 - (header.box?.height ?? 0);
          if (footer.box && footer.box.height !== want) {
            footer.setProp('height', want);
            return true;
          }
          return false;
        };
        return root;
      },
      20,
      8
    );
    m.select([0, 3], [3, 4]);
    expect(m.selected).toBe('alpha\nbeta');

    seen.length = 0;
    header.setProp('height', 2);
    m.view.frame();

    expect(seen, 'down a row in the first layout, back in the second').toEqual([4, 3]);
    expect(m.selected).toBe('alpha\nbeta');
  });

  it('should be kept in an auto-height canvas, which lays out twice on every frame', () => {
    // the first box is one row tall and its content overflows to four, unclipped, so every layout
    // measures two rows, arranges, finds four used and arranges again: a viewport held to the
    // bottom is at row 1 in the first pass and back at row 3 in the second
    const { terminal } = setup({ columns: 40 });
    let viewport!: Element;
    const view = render(
      () =>
        box(
          { 'flex-direction': 'column', 'justify-content': 'flex-end' },
          box(
            { height: 1, width: 6 },
            box(
              { 'flex-direction': 'column', 'flex-shrink': 0 },
              text('r1'),
              text('r2'),
              text('r3'),
              text('r4')
            )
          ),
          (viewport = box(
            { 'flex-direction': 'column', height: 1, overflow: 'hidden', width: 10 },
            text('alpha')
          ))
        ),
      { effects, frameMs: 0, terminal }
    );
    view.frame();
    expect(viewport.box?.y).toBe(3);
    view.setSelection(createSelection({ x: 0, y: 3 }, { x: 4, y: 3 }));
    view.frame();
    expect(view.selectionText()).toBe('alpha');

    // any layout at all: a width the viewport's text still fits
    viewport.setProp('width', 11);
    view.frame();

    expect(view.selection).toBeDefined();
    expect(view.selectionText()).toBe('alpha');
    view.dispose();
  });
});

describe('a selection over a viewport whose clip shrank in an earlier layout of the frame', () => {
  it('should drop the selection when a handler then moves the viewport out from under it', () => {
    // the first pass narrows the ancestor's clip and leaves the viewport where it was; the
    // second moves it. It is judged by the clip the paint drew, which the first pass wrote over
    let outer!: Element;
    let spacer!: Element;
    let armed = false;
    const m = mount(
      () => {
        const root = box(
          { 'flex-direction': 'column' },
          (outer = box(
            { 'flex-direction': 'column', height: 6, overflow: 'hidden' },
            (spacer = box({ height: 4, 'flex-shrink': 0 })),
            box(
              { 'flex-direction': 'column', height: 2, 'flex-shrink': 0, overflow: 'hidden' },
              text('alpha'),
              text('beta')
            )
          )),
          text('below1'),
          text('below2'),
          text('below3')
        );
        root.onLayout = () => {
          if (armed) {
            armed = false;
            spacer.setProp('height', 5);
            return true;
          }
          return false;
        };
        return root;
      },
      20,
      10
    );
    m.select([0, 4], [3, 5]);
    expect(m.selected).toBe('alpha\nbeta');

    outer.setProp('height', 4);
    armed = true;
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });
});

describe('a selection over a text area whose view is moved at paint', () => {
  const value = lines(10, 'row ').join('\n');
  /** An area as tall as the room its sibling leaves, with the caret on the last line. */
  function beside(line = 9) {
    let sibling!: Element;
    const m = mount(
      () =>
        box(
          { 'flex-direction': 'column', height: 6 },
          TextArea({
            caret: { col: 0, line },
            props: { 'flex-grow': 1, 'min-height': 0 },
            value,
          }),
          (sibling = box({ height: 0 }))
        ),
      20,
      6
    );
    return { m, sibling };
  }

  it('should drop the selection when a sibling grows and the caret is brought back into view', () => {
    const { m, sibling } = beside();
    m.select([0, 4], [4, 5]);
    const held = m.selected;
    expect(held).toBe('row 8\nrow 9');

    // the area is three rows shorter, and the paint is what finds the caret off the bottom
    sibling.setProp('height', 3);
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should keep the selection when the sibling grows and the caret is still in view', () => {
    const { m, sibling } = beside(0);
    m.select([0, 0], [4, 1]);
    expect(m.selected).toBe('row 0\nrow 1');

    // the area is shorter and the caret is on its first row either way: the text is where it was
    sibling.setProp('height', 3);
    m.view.frame();

    expect(m.selected).toBe('row 0\nrow 1');
  });
});

describe('a selection over a pager scrolled sideways', () => {
  const wide = Array.from({ length: 8 }, (_, i) => `${i}`.repeat(60));
  const over = () => {
    const pager = createPager({ content: wide, props: { height: 5, width: 20 }, wrap: false });
    const m = mount(() => pager.element);
    return { m, pager };
  };

  it('should drop the selection when a key scrolls the columns under it', () => {
    const { m, pager } = over();
    m.select([0, 1], [4, 1]);
    expect(m.selected).toBe('11111');

    press(pager.element, 'right');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should keep the selection when the key has nowhere to scroll', () => {
    const { m, pager } = over();
    m.select([0, 1], [4, 1]);

    press(pager.element, 'left');
    m.view.frame();

    expect(m.selected).toBe('11111');
  });
});

describe('a selection over a diff view scrolled sideways', () => {
  const content = {
    new: `${'alpha beta gamma delta epsilon zeta eta theta '.repeat(2)}\n`,
    old: 'a\n',
  };
  const over = () => {
    const host = DiffView({
      ascii: false,
      content,
      lineNumbers: false,
      props: { height: 5, width: 20 },
      scrollbar: false,
      wrap: false,
    });
    return mount(() => host);
  };

  it('should drop the selection when a key scrolls the columns under it', () => {
    const m = over();
    m.select([0, 2], [4, 2]);
    expect(m.selected).toBeDefined();

    press(m.host, 'right');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should keep the selection when the key has nowhere to scroll', () => {
    const m = over();
    m.select([0, 2], [4, 2]);
    const held = m.selected;

    press(m.host, 'left');
    m.view.frame();

    expect(m.selected).toBe(held);
  });
});

describe('a selection over a pager at maxLines', () => {
  const log = (tail: boolean) => {
    const pager = createPager({
      content: lines(10, 'log '),
      maxLines: 10,
      props: { height: 5, width: 20 },
      tail,
      wrap: false,
    });
    const m = mount(() => pager.element);
    return { m, pager };
  };

  it('should drop the selection when a following pager drops as many rows as it appends', () => {
    const { m, pager } = log(true);
    m.select([0, 1], [4, 2]);
    expect(m.selected).toBe('log 7\nlog 8');

    // the offset is the same number after: ten rows held, at the end both times
    pager.append('log 10');
    flush();
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should keep the selection when a paused pager keeps the reader on the same text', () => {
    const { m, pager } = log(false);
    // scrolled back to the top: the rows dropped go off above the window
    press(pager.element, 'g');
    press(pager.element, 'j');
    press(pager.element, 'j');
    m.view.frame();
    m.select([0, 0], [4, 1]);
    const held = m.selected;
    expect(held).toBe('log 2\nlog 3');

    pager.append('log 10');
    flush();
    m.view.frame();

    expect(m.selected).toBe(held);
  });

  it('should drop the selection when the rows dropped were the ones the reader was on', () => {
    const { m, pager } = log(false);
    press(pager.element, 'g');
    m.view.frame();
    m.select([0, 0], [4, 1]);
    expect(m.selected).toBe('log 0\nlog 1');

    pager.append('log 10');
    flush();
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });
});

describe('a selection over the other ways a view moves sideways or by an edit', () => {
  it('should drop the selection when a pager search scrolls the columns to a match', () => {
    const content = [`${'a'.repeat(50)}NEEDLE`, 'b'.repeat(56), 'c'.repeat(56)];
    const pager = createPager({ content, props: { height: 5, width: 20 }, wrap: false });
    const m = mount(() => pager.element);
    m.select([0, 1], [4, 1]);
    expect(m.selected).toBe('bbbbb');

    pager.search('NEEDLE');
    flush();
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should drop the selection when Home takes a scrolled diff view back to its first column', () => {
    const content = {
      new: `${'alpha beta gamma delta epsilon zeta eta theta '.repeat(2)}\n`,
      old: 'a\n',
    };
    const host = DiffView({
      ascii: false,
      content,
      lineNumbers: false,
      props: { height: 5, width: 20 },
      scrollbar: false,
      wrap: false,
    });
    const m = mount(() => host);
    press(host, 'right');
    m.view.frame();
    m.select([0, 2], [4, 2]);
    expect(m.selected).toBeDefined();

    press(host, 'home');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should drop the selection when Enter on the bottom row of a fixed-height area scrolls it', () => {
    const value = lines(30, 'row ').join('\n');
    const m = mount(() =>
      TextArea({ caret: { col: 0, line: 4 }, props: { height: 5, width: 20 }, value })
    );
    m.select([0, 1], [4, 2]);
    expect(m.selected).toBe('row 1\nrow 2');

    press(m.host, 'enter', '\r');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });

  it('should drop the selection when an edit and a page key share one paint', () => {
    const value = lines(30, 'row ').join('\n');
    const m = mount(() =>
      TextArea({ caret: { col: 0, line: 2 }, props: { height: 5, width: 20 }, value })
    );
    m.select([0, 0], [4, 1]);

    press(m.host, 'enter', '\r');
    press(m.host, 'pagedown');
    m.view.frame();

    expect(m.selected).toBeUndefined();
  });
});
