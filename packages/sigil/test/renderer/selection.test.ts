import { ESC } from '../../src/ansi/index.js';
import { createCanvas, createSelection } from '../../src/canvas/index.js';
import { ScrollBox } from '../../src/components/scroll-box.js';
import { box, type Element, raw, text } from '../../src/element/index.js';
import type { InputRouter, MouseHandler, MouseEvent, KeyHandler } from '../../src/input/index.js';
import { enableSelection, render } from '../../src/renderer/index.js';
import { createEffects } from '../../src/signals/index.js';
import { State } from '../../src/signals/index.js';
import type { Terminal } from '../../src/terminal/index.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Selection through the renderer: the overlay a frame draws, the text it reads
 * back, and the gestures `enableSelection()` turns into one.
 *
 * The pieces each have their own tests -- the geometry over a literal grid, the
 * mask over an arranged tree, the encoder over a string. This is the half none
 * of them can say: that a frame actually draws the highlight, that the text
 * comes off the frame that was painted, and that a drag produces the selection
 * the user drew.
 */

/** A backend over a canvas, with a terminal that collects its writes. */
function harness(width = 20, height = 4) {
  const canvas = createCanvas({ height, width });
  const out: string[] = [];
  const resizeListeners = new Set<(size: { height: number; width: number }) => void>();

  const terminal = {
    height: 24,
    onResize(fn: (size: { height: number; width: number }) => void) {
      resizeListeners.add(fn);
      return () => resizeListeners.delete(fn);
    },
    restore() {},
    width,
    write(chunk: string) {
      out.push(chunk);
      return true;
    },
  } as unknown as Terminal;

  const backend = {
    active: true,
    canvas,
    done() {},
    get height() {
      return canvas.height;
    },
    isLive: true,
    present() {},
    render(draw: (painter: never, canvas: never) => void) {
      canvas.paint(draw as never);
    },
    resize(w: number, h: number) {
      canvas.resize(w, h);
    },
    stop() {},
    terminal,
    get width() {
      return canvas.width;
    },
    write() {},
  };

  return {
    backend: backend as never,
    canvas,
    out,
    /**
     * The SGR parameter lists the diff emits for the frame last painted.
     *
     * The one public way to see what style a cell ended up in: the table is the
     * canvas's own. Parameters rather than bytes, which is the rule
     * `report.test.ts` already keeps -- a transition combines what it closes
     * with what it opens, so pinning a whole sequence pins one implementation of
     * the transition rather than the claim.
     */
    sgr() {
      const output = canvas.present({ full: true }).output;
      return [...output.matchAll(new RegExp(`${ESC}\\[([\\d;]*)m`, 'g'))].map((m) =>
        m[1].split(';')
      );
    },
    resize(w: number, h: number) {
      (terminal as { width: number }).width = w;
      (terminal as { height: number }).height = h;
      for (const fn of resizeListeners) {
        fn({ height: h, width: w });
      }
    },
    terminal,
  };
}

/**
 * A router with nothing behind it, which is all the driver asks for.
 *
 * `createInput()` refuses to exist without a TTY on both sides, deliberately,
 * and what the driver uses is four members of the interface -- so this is the
 * structural minimum rather than a mock of a router.
 */
function router() {
  const mousers = new Set<MouseHandler>();
  const binds = new Set<KeyHandler>();
  const resizers = new Set<(size: { height: number; width: number }) => void>();
  const focus = new State<undefined | { focusable: boolean }>(undefined);

  return {
    bind(handler: KeyHandler) {
      binds.add(handler);
      return () => void binds.delete(handler);
    },
    focus: { current: focus } as never,
    /** How many resize handlers are attached, for "put back what you attached". */
    get resizers() {
      return resizers.size;
    },
    onResize(handler: (size: { height: number; width: number }) => void) {
      resizers.add(handler);
      return () => void resizers.delete(handler);
    },
    /** A resize, the way the router re-emits the terminal's. */
    resized(width: number, height: number) {
      // no snapshot: the router copies the set for the reason its own docblock
      // gives, and `input.test.ts` is what pins that -- here it is a dispatch
      for (const handler of resizers) {
        handler({ height, width });
      }
    },
    /** Dispatches a mouse event, the way the router's own `onMouse` step does. */
    mouse(event: Partial<MouseEvent>) {
      const full = {
        button: 'left' as const,
        ctrl: false,
        current: undefined,
        kind: 'mousedown' as const,
        meta: false,
        shift: false,
        stop() {},
        stopped: false,
        target: undefined,
        wheel: undefined,
        x: 0,
        y: 0,
        ...event,
      };
      for (const handler of mousers) {
        handler(full as MouseEvent);
      }
    },
    onMouse(handler: MouseHandler) {
      mousers.add(handler);
      return () => void mousers.delete(handler);
    },
    /** Presses a key, the way the router's bindings step does. */
    press(key: { ctrl?: boolean; meta?: boolean; name: string; shift?: boolean }) {
      let stopped = false;
      const event = {
        current: undefined,
        key: { ctrl: false, meta: false, sequence: '', shift: false, ...key },
        paste: false,
        stop() {
          stopped = true;
        },
        get stopped() {
          return stopped;
        },
        target: undefined,
      };
      for (const handler of binds) {
        handler(event as never);
      }
      return stopped;
    },
    setFocus(next: undefined | { focusable: boolean }) {
      focus.set(next);
    },
  };
}

let effects = createEffects();
beforeEach(() => {
  effects = createEffects();
});

/** A column of two texts, which is the tree every test here paints. */
const App = () => box({ 'flex-direction': 'column' }, text('hello world'), text('second line'));

describe('the selection overlay', () => {
  it('should draw the highlight into the frame it painted', () => {
    // a colour level named explicitly, because a vitest worker's stdout is a
    // pipe and `supportsColor()` answers 0 there -- which is the level-0 rule
    // working, and would make this assert nothing
    const h = harness();
    const view = render(App, {
      backend: h.backend,
      colorLevel: 3,
      effects,
      terminal: h.terminal,
    });

    expect(h.sgr()).toEqual([]);

    view.setSelection(createSelection({ x: 6, y: 0 }, { x: 5, y: 1 }));
    view.frame();

    // `7` is inverse, and something closed it again -- a frame that left it open
    // would carry the highlight into whatever is written next
    expect(h.sgr().some((params) => params.includes('7'))).toBe(true);
    expect(view.selectionText()).toBe('world\nsecond');
  });

  it('should draw no highlight at colour level 0, where level 3 draws one', () => {
    // the rule the prompt caret already follows: at level 0 the seven attributes
    // go too, so a reverse-video highlight would be the one sequence `NO_COLOR`
    // could not switch off. The selection still exists and still copies.
    //
    // Both levels in one test on purpose: a vitest worker's own level is 0, so a
    // test that only asserted the absence would pass with the guard deleted
    const sel = createSelection({ x: 6, y: 0 }, { x: 5, y: 1 });
    const drawn = (colorLevel: 0 | 3) => {
      const h = harness();
      const view = render(App, { backend: h.backend, colorLevel, effects, terminal: h.terminal });
      view.setSelection(sel);
      view.frame();
      return { sgr: h.sgr(), text: view.selectionText() };
    };

    expect(drawn(3).sgr.some((params) => params.includes('7'))).toBe(true);
    expect(drawn(0).sgr).toEqual([]);
    // and the copy is the same either way, which is what "what is lost is the
    // highlight" means
    expect(drawn(0).text).toBe('world\nsecond');
    expect(drawn(3).text).toBe('world\nsecond');
  });

  it('should take the highlight off again when the selection goes', () => {
    const h = harness();
    const view = render(App, {
      backend: h.backend,
      colorLevel: 3,
      effects,
      terminal: h.terminal,
    });
    view.setSelection(createSelection({ x: 0, y: 0 }, { x: 4, y: 0 }));
    view.frame();
    // asserted before the half this test is named for, or a frame that never
    // drew the highlight at all passes it: both sides would be empty, which is
    // what a sabotage of the repaint flag found
    expect(h.sgr().some((params) => params.includes('7'))).toBe(true);

    view.setSelection(undefined);
    view.frame();
    expect(h.sgr()).toEqual([]);
  });

  it('should mark a selection change a repaint and not a layout', () => {
    // The rule is `repaint` sitting in `needPaint` and *not* in `needLayout`:
    // a selection names cells on a frame that has already been laid out, and no
    // box moved. It cannot be pinned by output, which is why it had no test for
    // as long as it had the flag -- a spurious layout over an unchanged tree
    // produces the same boxes and the same cells, so every assertion about what
    // is on screen passes either way. What it costs is *work*, so the only
    // thing that can see it is a counter, which is the technique the paint cull
    // settled on for the same reason.
    //
    // A `raw`'s `measure` is the seam: measurements are cached for the length of
    // one `layoutTree()` call, so it runs when a layout pass runs and not at all on a
    // frame that skipped the layout.
    //
    // How many times it runs per layout is deliberately **not** asserted, and the
    // reason is worth knowing before anybody edits the fixture. Measured: this
    // column runs it once, and a *row* whose child's width flexing changes runs
    // it twice -- `remeasureLine()` re-measuring at the used width, doing exactly
    // its job. This fixture would stay at one even as a row, because the `raw`'s
    // `minWidth` equals its `width` so flexing cannot move it, but none of that is
    // load bearing: the test compares a before and an after rather than a number,
    // so all it needs is that the count moves when a layout runs and does not when
    // one is skipped. Both hold in either shape.
    let measured = 0;
    const h = harness();
    const view = render(
      () =>
        box(
          { 'flex-direction': 'column' },
          // the text is what carries the selection -- a `raw` defaults to
          // `selectable: false`, which is the whole point of that default, so
          // selecting over one draws no highlight and this would assert nothing
          text('hello'),
          raw({
            measure: () => {
              measured += 1;
              return { height: 1, minHeight: 1, minWidth: 5, width: 5 };
            },
            paint: (painter) => void painter.text(0, 0, 'plot.'),
          })
        ),
      { backend: h.backend, colorLevel: 3, effects, terminal: h.terminal }
    );

    // the first frame lays out, or the count below says nothing
    const laidOut = measured;
    expect(laidOut).toBeGreaterThan(0);

    view.setSelection(createSelection({ x: 0, y: 0 }, { x: 4, y: 0 }));
    view.frame();

    // both halves, or a frame that did nothing at all passes: the highlight
    // really was drawn, and nothing was laid out to draw it
    expect(h.sgr().some((params) => params.includes('7'))).toBe(true);
    expect(measured).toBe(laidOut);
  });

  it('should read the text off the frame rather than off the tree', () => {
    // which is the whole model: laid-out text, so a wrapped paragraph copies
    // with its wrap points in it
    const h = harness(6, 4);
    const view = render(() => box({ width: 6 }, text('alpha beta gamma')), {
      backend: h.backend,
      effects,
      terminal: h.terminal,
    });
    view.setSelection(createSelection({ x: 0, y: 0 }, { x: 5, y: 2 }));
    view.frame();
    expect(view.selectionText()).toBe('alpha\nbeta\ngamma');
  });

  it('should follow a selection that moved without anything else changing', () => {
    const h = harness();
    const view = render(App, { backend: h.backend, effects, terminal: h.terminal });

    view.setSelection(createSelection({ x: 0, y: 0 }, { x: 4, y: 0 }));
    view.frame();
    expect(view.selectionText()).toBe('hello');

    view.setSelection(createSelection({ x: 0, y: 1 }, { x: 5, y: 1 }));
    view.frame();
    expect(view.selectionText()).toBe('second');
  });

  it('should answer nothing with nothing selected', () => {
    const h = harness();
    const view = render(App, { backend: h.backend, effects, terminal: h.terminal });
    expect(view.selection).toBeUndefined();
    expect(view.selectionText()).toBe('');
  });

  it('should clear the selection on a resize, because the cells named a screen that has gone', () => {
    const h = harness();
    const view = render(App, { backend: h.backend, effects, terminal: h.terminal });
    view.setSelection(createSelection({ x: 0, y: 0 }, { x: 4, y: 0 }));
    view.frame();
    expect(view.selection).toBeDefined();

    h.resize(30, 10);
    expect(view.selection).toBeUndefined();
    view.frame();
    expect(view.selectionText()).toBe('');
  });

  it('should leave a cell nothing may copy unhighlighted, as well as uncopied', () => {
    // a highlight over something that will not copy is a lie about what a copy
    // would give you -- and the extraction's mask and the overlay's are two
    // separate wirings, so asserting the text alone leaves one of them loose
    const drawn = (selectable: boolean) => {
      const h = harness();
      const view = render(() => box({}, text('private', { selectable })), {
        backend: h.backend,
        colorLevel: 3,
        effects,
        terminal: h.terminal,
      });
      view.setSelection(createSelection({ x: 0, y: 0 }, { x: 6, y: 0 }));
      view.frame();
      return h.sgr().some((params) => params.includes('7'));
    };

    expect(drawn(true)).toBe(true);
    expect(drawn(false)).toBe(false);
  });

  it('should leave a cell nothing may copy out of what it answers', () => {
    const h = harness();
    const view = render(
      () =>
        box(
          { 'flex-direction': 'column' },
          text('visible'),
          text('private', { selectable: false })
        ),
      { backend: h.backend, effects, terminal: h.terminal }
    );
    view.setSelection(createSelection({ x: 0, y: 0 }, { x: 6, y: 1 }));
    view.frame();
    expect(view.selectionText()).toBe('visible\n');
  });
});

describe('enableSelection', () => {
  function mounted(width = 20, height = 4) {
    const h = harness(width, height);
    const view = render(App, { backend: h.backend, effects, terminal: h.terminal });
    const input = router();
    const selection = enableSelection(view, input as unknown as InputRouter);
    return { h, input, selection, view };
  }

  it('should select nothing for a click with no drag', () => {
    // which is what a terminal does: the press records an anchor and the first
    // motion is what makes a selection
    const { input, view } = mounted();
    input.mouse({ kind: 'mousedown', x: 2, y: 0 });
    input.mouse({ kind: 'mouseup', x: 2, y: 0 });
    expect(view.selection).toBeUndefined();
  });

  it('should select what a drag covered', () => {
    const { input, selection, view } = mounted();
    input.mouse({ kind: 'mousedown', x: 0, y: 0 });
    input.mouse({ kind: 'mousemove', x: 4, y: 0 });
    view.frame();
    expect(selection.text()).toBe('hello');
    expect(view.selection?.mode).toBe('linear');
  });

  it('should make an alt-drag rectangular', () => {
    const { input, view } = mounted();
    input.mouse({ kind: 'mousedown', meta: true, x: 0, y: 0 });
    input.mouse({ kind: 'mousemove', meta: true, x: 4, y: 1 });
    view.frame();
    expect(view.selection?.mode).toBe('block');
    expect(view.selectionText()).toBe('hello\nsecon');
  });

  it('should leave a shift-drag to the terminal', () => {
    // where a terminal honours shift as the override this never sees the report;
    // where it forwards one with the bit set, acting on it would put a selection
    // of ours underneath the terminal's own
    const { input, view } = mounted();
    input.mouse({ kind: 'mousedown', shift: true, x: 0, y: 0 });
    input.mouse({ kind: 'mousemove', shift: true, x: 4, y: 0 });
    expect(view.selection).toBeUndefined();
  });

  it('should not put a selection back from a stale anchor after a resize', () => {
    // the renderer drops the selection on a resize because the cells named a
    // screen that no longer exists -- and the *gesture* is anchored at a cell of
    // that same old grid, so a drag still in progress wrote the selection
    // straight back from it. The renderer's own test could not see this: it
    // calls `view.setSelection()` directly and installs no driver, so there was
    // no anchor for a resize to leave behind
    const { h, input, view } = mounted();

    input.mouse({ kind: 'mousedown', x: 0, y: 0 });
    input.mouse({ kind: 'mousemove', x: 4, y: 0 });
    expect(view.selection).toBeDefined();

    // the terminal's resize reaches the renderer and the router, which is what
    // an app has while a button is still held
    h.resize(30, 10);
    input.resized(30, 10);
    expect(view.selection).toBeUndefined();

    // the drag has not finished: the button is still down and the pointer is
    // still moving
    input.mouse({ kind: 'mousemove', x: 6, y: 1 });
    expect(view.selection).toBeUndefined();
  });

  it('should begin fresh rather than from a stale anchor when extend follows a resize', () => {
    // the half of that which is guaranteed, and it is worth naming because the
    // other half is not: once the renderer's clear and the driver's have both
    // run there is neither an anchor nor a selection to fall back to, so
    // `extend()` starts one where it was asked. What it is *not* is an
    // invariant about the fan-out itself -- `extend()` reads
    // `view.selection?.anchor` where the driver's anchor has gone, so an app
    // handler on `input.onResize` that calls it before the renderer's clear has
    // run can still write a stale cell back. That is an app doing it to itself
    // and is recorded rather than guarded, because the fallback is what makes
    // `extend()` work after a bare `view.setSelection()`
    const { h, input, selection, view } = mounted();

    input.mouse({ kind: 'mousedown', x: 0, y: 0 });
    input.mouse({ kind: 'mousemove', x: 4, y: 0 });
    h.resize(30, 10);
    input.resized(30, 10);

    selection.extend(2, 3);
    expect(view.selection?.anchor).toEqual({ x: 2, y: 3 });
    expect(view.selection?.focus).toEqual({ x: 2, y: 3 });
  });

  it('should put its resize handler back when it stops', () => {
    // "put back what you attached", which is the rule the terminal's own
    // `EPIPE` guard and every mode on the restore list already follow
    const { input, selection } = mounted();
    expect(input.resizers).toBe(1);
    selection.stop();
    expect(input.resizers).toBe(0);
  });

  it('should clear a selection when a new press starts', () => {
    const { input, view } = mounted();
    input.mouse({ kind: 'mousedown', x: 0, y: 0 });
    input.mouse({ kind: 'mousemove', x: 4, y: 0 });
    expect(view.selection).toBeDefined();
    input.mouse({ kind: 'mousedown', x: 1, y: 1 });
    expect(view.selection).toBeUndefined();
  });

  it('should extend with shift and an arrow when nothing is focused', () => {
    const { input, selection, view } = mounted();
    selection.begin(0, 0);
    input.press({ name: 'right', shift: true });
    input.press({ name: 'right', shift: true });
    view.frame();
    expect(selection.text()).toBe('hel');
  });

  it('should leave shift and an arrow to a focused element', () => {
    // a binding is ahead of the focused element, and shift-arrow inside a text
    // field is that field's -- which is the rule `03-focus.js` already follows
    // for its own `q`
    const { input, selection } = mounted();
    selection.begin(0, 0);
    input.setFocus({ focusable: true });
    expect(input.press({ name: 'right', shift: true })).toBe(false);
    expect(selection.current?.focus).toEqual({ x: 0, y: 0 });
  });

  it('should ignore a key whose name a plain object would answer for', () => {
    // `ARROWS` is null-prototype, which is the rule this repo records for every
    // lookup table: on a plain object `constructor` reads back a truthy function,
    // so the step would have an `x` of `undefined` and the focus would be `NaN`
    const { input, selection } = mounted();
    selection.begin(2, 1);
    for (const name of ['constructor', 'toString', '__proto__']) {
      expect(input.press({ name, shift: true })).toBe(false);
    }
    expect(selection.current?.focus).toEqual({ x: 2, y: 1 });
  });

  it('should ignore an arrow with no shift', () => {
    const { input, selection } = mounted();
    selection.begin(0, 0);
    expect(input.press({ name: 'right' })).toBe(false);
    expect(selection.current?.focus).toEqual({ x: 0, y: 0 });
  });

  it('should start at the origin where shift and an arrow find no selection', () => {
    const { input, view } = mounted();
    input.press({ name: 'down', shift: true });
    expect(view.selection?.anchor).toEqual({ x: 0, y: 0 });
  });

  it('should clamp a keyboard extension to the canvas', () => {
    // unlike a drag, which a capture lets wander off: an arrow key has no
    // capture to honour, and an unclamped focus walking further off the edge
    // every keystroke is a selection that looks stuck
    const { input, selection } = mounted(20, 4);
    selection.begin(0, 0);
    input.press({ name: 'left', shift: true });
    input.press({ name: 'left', shift: true });
    input.press({ name: 'up', shift: true });
    expect(selection.current?.focus).toEqual({ x: 0, y: 0 });
  });

  it('should bind no keys where it was told not to', () => {
    const h = harness();
    const view = render(App, { backend: h.backend, effects, terminal: h.terminal });
    const input = router();
    enableSelection(view, input as unknown as InputRouter, { keys: false });
    expect(input.press({ name: 'right', shift: true })).toBe(false);
    expect(view.selection).toBeUndefined();
  });

  it('should copy the selected text with OSC 52', () => {
    const { h, input, selection, view } = mounted();
    input.mouse({ kind: 'mousedown', x: 0, y: 0 });
    input.mouse({ kind: 'mousemove', x: 4, y: 0 });
    view.frame();

    const copy = selection.copy();
    expect(copy.written).toBe(true);
    expect(h.out).toEqual([`${ESC}]52;c;${Buffer.from('hello').toString('base64')}${ESC}\\`]);
  });

  it('should copy nothing with nothing selected, rather than clearing the clipboard', () => {
    const { h, selection } = mounted();
    expect(selection.copy()).toMatchObject({ refused: 'empty', written: false });
    expect(h.out).toEqual([]);
  });

  it('should take its handlers off and leave the selection where it was', () => {
    const { input, selection, view } = mounted();
    input.mouse({ kind: 'mousedown', x: 0, y: 0 });
    input.mouse({ kind: 'mousemove', x: 4, y: 0 });
    const was = view.selection;

    selection.stop();
    input.mouse({ kind: 'mousedown', x: 2, y: 1 });
    input.press({ name: 'right', shift: true });
    expect(view.selection).toBe(was);
  });

  /**
   * The router is the app's and outlives the renderer, so a binding left on it
   * would go on stopping shift-arrow for a selection nothing will paint.
   */
  it('should stop claiming shift and an arrow once the renderer has gone', () => {
    const { input, view } = mounted();
    expect(input.press({ name: 'right', shift: true })).toBe(true);

    view.dispose();
    expect(input.press({ name: 'right', shift: true })).toBe(false);
    expect(input.resizers).toBe(0);
  });

  it('should take nothing at all over a renderer that has already gone', () => {
    const h = harness();
    const view = render(App, { backend: h.backend, effects, terminal: h.terminal });
    view.dispose();
    const input = router();
    enableSelection(view, input as unknown as InputRouter);
    expect(input.press({ name: 'right', shift: true })).toBe(false);
    expect(input.resizers).toBe(0);
  });
});

describe('enableSelection copyOnRelease', () => {
  function mountedWith(opts: Parameters<typeof enableSelection>[2]) {
    const h = harness();
    const view = render(App, { backend: h.backend, effects, terminal: h.terminal });
    const input = router();
    const selection = enableSelection(view, input as unknown as InputRouter, opts);
    return { h, input, selection, view };
  }

  /** What `copy()` writes for `text`, which is what a release must have written. */
  const osc = (text: string) => `${ESC}]52;c;${Buffer.from(text).toString('base64')}${ESC}\\`;

  /** A left drag along the first row, with the frame a real app paints before the release. */
  function drag(m: ReturnType<typeof mountedWith>, to = 4, release: Partial<MouseEvent> = {}) {
    m.input.mouse({ kind: 'mousedown', x: 0, y: 0 });
    m.input.mouse({ kind: 'mousemove', x: to, y: 0 });
    m.view.frame();
    m.input.mouse({ kind: 'mouseup', x: to, y: 0, ...release });
  }

  it('should copy what a drag selected when the button is let go', () => {
    const m = mountedWith({ copyOnRelease: true });
    drag(m);
    expect(m.h.out).toEqual([osc('hello')]);
  });

  it('should copy a rectangle when an alt-drag is let go', () => {
    const m = mountedWith({ copyOnRelease: true });
    m.input.mouse({ kind: 'mousedown', meta: true, x: 0, y: 0 });
    m.input.mouse({ kind: 'mousemove', meta: true, x: 4, y: 1 });
    m.view.frame();
    m.input.mouse({ kind: 'mouseup', meta: true, x: 4, y: 1 });
    expect(m.h.out).toEqual([osc('hello\nsecon')]);
  });

  it('should copy nothing for a click, which selected nothing', () => {
    const m = mountedWith({ copyOnRelease: true });
    m.input.mouse({ kind: 'mousedown', x: 2, y: 0 });
    m.input.mouse({ kind: 'mouseup', x: 2, y: 0 });
    expect(m.h.out).toEqual([]);
  });

  it('should not copy again for a release no press of ours began', () => {
    const m = mountedWith({ copyOnRelease: true });
    drag(m);
    m.input.mouse({ kind: 'mouseup', x: 4, y: 0 });
    expect(m.h.out, 'the earlier drag is not re-copied').toEqual([osc('hello')]);
  });

  it('should not copy for a release that shift was held for, and not on the one after it', () => {
    const m = mountedWith({ copyOnRelease: true });
    drag(m);
    // a press that shift made the terminal's own is never seen by the driver, and the
    // release it ends with is: neither copies, and the next lone release does not either
    m.input.mouse({ kind: 'mousedown', shift: true, x: 1, y: 1 });
    m.input.mouse({ kind: 'mouseup', shift: true, x: 1, y: 1 });
    m.input.mouse({ kind: 'mouseup', x: 1, y: 1 });
    expect(m.h.out).toEqual([osc('hello')]);
  });

  it('should not copy for the release of a press that was still standing when shift pressed', () => {
    // the release of a drag never reached the driver (a text area stops it), and the next press
    // is the terminal's own: the release that ends *that* is not ours to copy on
    const m = mountedWith({ copyOnRelease: true });
    m.input.mouse({ kind: 'mousedown', x: 0, y: 0 });
    m.input.mouse({ kind: 'mousemove', x: 4, y: 0 });
    m.view.frame();
    m.input.mouse({ kind: 'mousedown', shift: true, x: 1, y: 1 });
    m.selection.begin(0, 0);
    m.selection.extend(4, 0);
    m.view.frame();
    m.input.mouse({ kind: 'mouseup', x: 4, y: 0 });
    expect(m.h.out).toEqual([]);
  });

  it('should not copy for a release after a resize ended the gesture', () => {
    const m = mountedWith({ copyOnRelease: true });
    m.input.mouse({ kind: 'mousedown', x: 0, y: 0 });
    m.input.mouse({ kind: 'mousemove', x: 4, y: 0 });
    m.view.frame();
    // the router's resize alone, as an app handler could run before the renderer's
    m.input.resized(20, 4);
    m.selection.begin(0, 0);
    m.selection.extend(4, 0);
    m.view.frame();
    m.input.mouse({ kind: 'mouseup', x: 4, y: 0 });
    expect(m.h.out).toEqual([]);
  });

  it('should not copy when shift is held at the release of an unshifted press', () => {
    const m = mountedWith({ copyOnRelease: true });
    drag(m, 4, { shift: true });
    expect(m.h.out).toEqual([]);
    m.input.mouse({ kind: 'mouseup', x: 4, y: 0 });
    expect(m.h.out, 'and the press was spent by that release').toEqual([]);
  });

  it('should not copy for a button that is not the left one', () => {
    const m = mountedWith({ copyOnRelease: true });
    drag(m, 4, { button: 'right' });
    expect(m.h.out).toEqual([]);
  });

  it('should copy nothing on release by default', () => {
    const m = mountedWith(undefined);
    drag(m);
    expect(m.h.out).toEqual([]);
    expect(m.selection.copy().written, 'and it is still there to ask for').toBe(true);
  });

  it('should write through the clipboard options it was given', () => {
    const m = mountedWith({ clipboard: { target: 'primary' }, copyOnRelease: true });
    drag(m);
    expect(m.h.out).toEqual([osc('hello').replace(';c;', ';p;')]);
  });

  it('should copy nothing once it has stopped', () => {
    const m = mountedWith({ copyOnRelease: true });
    m.selection.stop();
    drag(m);
    expect(m.h.out).toEqual([]);
  });
});

describe('a selection under a scroll box that scrolls', () => {
  /** A line of text above a scroll box over twenty rows, on a canvas four rows high. */
  function scrolling(opts?: Parameters<typeof enableSelection>[2]) {
    const h = harness(20, 4);
    let host: Element | undefined;
    const rows: Element[] = [];
    const view = render(
      () =>
        box(
          { 'flex-direction': 'column' },
          text('hello world'),
          (host = ScrollBox({
            children: () =>
              box(
                { 'flex-direction': 'column' },
                ...Array.from({ length: 20 }, (_, i) => {
                  const row = text(`row ${i}`);
                  rows.push(row);
                  return row;
                })
              ),
            props: { height: 3, width: 20 },
          }))
        ),
      { backend: h.backend, colorLevel: 3, effects, terminal: h.terminal }
    );
    const input = router();
    const selection = enableSelection(view, input as unknown as InputRouter, opts);

    return {
      h,
      input,
      rows,
      selection,
      /** A wheel notch over the box, as the router would hand it to the box's own handler. */
      turn() {
        host?.onMouse?.({
          button: undefined,
          ctrl: false,
          current: host,
          kind: 'wheel',
          meta: false,
          shift: false,
          stop() {},
          stopped: false,
          target: host,
          wheel: 'down',
          x: 1,
          y: 2,
        } as MouseEvent);
        view.frame();
      },
      view,
    };
  }

  /** A left drag from one cell to another, and the frame a real app paints after it. */
  function drag(m: ReturnType<typeof scrolling>, from: [number, number], to: [number, number]) {
    m.input.mouse({ kind: 'mousedown', x: from[0], y: from[1] });
    m.input.mouse({ kind: 'mousemove', x: to[0], y: to[1] });
    m.view.frame();
  }

  const highlighted = (m: ReturnType<typeof scrolling>) =>
    m.h.sgr().some((params) => params.includes('7'));

  it('should leave no highlight on cells the text has scrolled out from under', () => {
    const m = scrolling();
    drag(m, [0, 1], [4, 2]);
    expect(m.selection.text()).toBe('row 0\nrow 1');
    expect(highlighted(m), 'the drag drew its highlight').toBe(true);

    m.turn();

    expect(m.view.selection).toBeUndefined();
    expect(m.selection.text()).toBe('');
    expect(highlighted(m), 'and the scroll took it off').toBe(false);
  });

  it('should keep a selection the scrolled box does not overlap', () => {
    const m = scrolling();
    drag(m, [0, 0], [4, 0]);
    expect(m.selection.text()).toBe('hello');

    m.turn();

    expect(m.selection.text()).toBe('hello');
    expect(highlighted(m)).toBe(true);
  });

  it('should keep a selection under a viewport that another one has scrolled out of sight', () => {
    // the inner viewport's box is at row 4, below the outer one's three rows, where a footer is, but
    // nothing of it is painted there: its clip is empty. Scrolling it moved no cell on screen
    const h = harness(20, 6);
    let inner: Element | undefined;
    const view = render(
      () =>
        box(
          { 'flex-direction': 'column' },
          ScrollBox({
            children: () =>
              box(
                { 'flex-direction': 'column' },
                ...Array.from({ length: 4 }, (_, i) => text(`top ${i}`)),
                (inner = ScrollBox({
                  children: () =>
                    box(
                      { 'flex-direction': 'column' },
                      ...Array.from({ length: 20 }, (_, i) => text(`in ${i}`))
                    ),
                  props: { height: 3, width: 20 },
                }))
              ),
            props: { height: 3, width: 20 },
          }),
          text('footer one'),
          text('footer two')
        ),
      { backend: h.backend, colorLevel: 3, effects, terminal: h.terminal }
    );
    view.setSelection(createSelection({ x: 0, y: 4 }, { x: 5, y: 4 }));
    view.frame();
    expect(view.selectionText()).toBe('footer');

    const viewportOf = (e: Element): Element | undefined =>
      e.scrollable ? e : e.children.map(viewportOf).find((c) => c);
    const viewport = inner && viewportOf(inner);
    expect(viewport, 'the inner viewport is found').toBeDefined();
    viewport?.scrollTo(0, 2);
    view.frame();

    expect(view.selectionText()).toBe('footer');
  });

  describe('and the driver is told it went', () => {
    const osc = (text: string) => `${ESC}]52;c;${Buffer.from(text).toString('base64')}${ESC}\\`;

    it('should not select again from the old anchor on the next motion of the drag', () => {
      const m = scrolling();
      drag(m, [0, 1], [4, 2]);
      m.turn();
      expect(m.view.selection).toBeUndefined();

      m.input.mouse({ kind: 'mousemove', x: 4, y: 3 });
      m.view.frame();

      expect(m.view.selection, 'the drag ended with the selection it had').toBeUndefined();
      expect(m.selection.text()).toBe('');
      expect(highlighted(m)).toBe(false);
    });

    it('should let the next press begin a drag of its own', () => {
      const m = scrolling();
      drag(m, [0, 1], [4, 2]);
      m.turn();
      m.input.mouse({ kind: 'mousemove', x: 4, y: 3 });
      m.input.mouse({ kind: 'mouseup', x: 4, y: 3 });

      drag(m, [0, 0], [4, 0]);

      expect(m.selection.text()).toBe('hello');
    });

    it('should begin a selection afresh when extend() is called after the drop', () => {
      const m = scrolling();
      drag(m, [0, 1], [4, 2]);
      m.turn();

      m.selection.extend(2, 3);

      expect(m.view.selection?.anchor, 'not the cell the dropped drag began on').toEqual({
        x: 2,
        y: 3,
      });
    });

    it('should keep the block mode of the selection the drop took when extend() begins again', () => {
      const m = scrolling();
      m.input.mouse({ kind: 'mousedown', meta: true, x: 0, y: 1 });
      m.input.mouse({ kind: 'mousemove', meta: true, x: 4, y: 2 });
      m.view.frame();
      expect(m.view.selection?.mode).toBe('block');
      m.turn();
      expect(m.view.selection).toBeUndefined();

      m.selection.extend(2, 3);
      m.selection.extend(5, 3);

      expect(m.view.selection?.mode, 'a block, as the dropped one was').toBe('block');
    });

    it('should begin in linear mode when extend() follows a drop of a linear selection', () => {
      const m = scrolling();
      drag(m, [0, 1], [4, 2]);
      m.turn();

      m.selection.extend(2, 3);

      expect(m.view.selection?.mode).toBe('linear');
    });

    it('should keep the block mode when a resize is what dropped the selection', () => {
      const m = scrolling();
      m.input.mouse({ kind: 'mousedown', meta: true, x: 0, y: 1 });
      m.input.mouse({ kind: 'mousemove', meta: true, x: 4, y: 2 });
      m.view.frame();
      expect(m.view.selection?.mode).toBe('block');
      m.h.resize(30, 10);
      m.input.resized(30, 10);
      m.view.frame();
      expect(m.view.selection).toBeUndefined();

      m.selection.extend(2, 3);

      expect(m.view.selection?.mode).toBe('block');
    });

    it('should not carry a dropped block into the extend() after clear()', () => {
      const m = scrolling();
      m.input.mouse({ kind: 'mousedown', meta: true, x: 0, y: 1 });
      m.input.mouse({ kind: 'mousemove', meta: true, x: 4, y: 2 });
      m.view.frame();
      m.turn();
      m.input.mouse({ kind: 'mouseup', meta: true, x: 4, y: 2 });
      m.selection.clear();

      m.selection.extend(8, 0);

      expect(m.view.selection?.mode).toBe('linear');
    });

    it('should not carry a dropped block into the extend() after a plain click', () => {
      const m = scrolling();
      m.input.mouse({ kind: 'mousedown', meta: true, x: 0, y: 1 });
      m.input.mouse({ kind: 'mousemove', meta: true, x: 4, y: 2 });
      m.view.frame();
      m.turn();
      // noticed here, and then the person clicks: a linear gesture of their own, which began
      m.input.mouse({ kind: 'mouseup', meta: true, x: 4, y: 2 });
      m.input.mouse({ kind: 'mousedown', x: 0, y: 0 });
      m.input.mouse({ kind: 'mouseup', x: 0, y: 0 });
      m.h.resize(30, 10);
      m.input.resized(30, 10);

      m.selection.extend(8, 0);

      expect(m.view.selection?.mode).toBe('linear');
    });

    it('should still extend a selection that was not dropped', () => {
      const m = scrolling();
      drag(m, [0, 0], [4, 0]);
      m.turn();
      expect(m.selection.text()).toBe('hello');

      m.selection.extend(6, 0);

      expect(m.view.selection?.anchor).toEqual({ x: 0, y: 0 });
      expect(m.selection.text()).toBe('hello w');
    });

    it('should copy what was highlighted when the release comes after the drop', () => {
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.turn();
      expect(m.selection.text(), 'the scroll left nothing to read').toBe('');

      m.input.mouse({ kind: 'mouseup', x: 4, y: 2 });

      expect(m.h.out).toEqual([osc('row 0\nrow 1')]);
    });

    it('should copy it for a drop in the very frame after the last motion', () => {
      // no frame between the motion and the scroll: the selection was set and never painted, and
      // the frame that drops it is the one that has to have read it first
      const m = scrolling({ copyOnRelease: true });
      m.input.mouse({ kind: 'mousedown', x: 0, y: 1 });
      m.input.mouse({ kind: 'mousemove', x: 4, y: 2 });
      m.turn();
      expect(m.view.selection).toBeUndefined();

      m.input.mouse({ kind: 'mouseup', x: 4, y: 2 });

      expect(m.h.out).toEqual([osc('row 0\nrow 1')]);
    });

    it('should copy it when the drag went on moving after the drop', () => {
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.turn();
      m.input.mouse({ kind: 'mousemove', x: 4, y: 3 });
      m.view.frame();

      m.input.mouse({ kind: 'mouseup', x: 4, y: 3 });

      expect(m.h.out).toEqual([osc('row 0\nrow 1')]);
    });

    it('should copy the text as the last frame showed it when it changed under the held selection', () => {
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.rows[1]?.setText('XYZ 1');
      m.view.frame();
      expect(m.selection.text()).toBe('row 0\nXYZ 1');
      m.turn();

      m.input.mouse({ kind: 'mouseup', x: 4, y: 2 });

      expect(m.h.out).toEqual([osc('row 0\nXYZ 1')]);
    });

    it('should copy a selection the app put up itself, not the text kept from the drag', () => {
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.view.setSelection(createSelection({ x: 0, y: 0 }, { x: 4, y: 0 }));
      m.view.frame();

      m.input.mouse({ kind: 'mouseup', x: 4, y: 2 });

      expect(m.h.out).toEqual([osc('hello')]);
    });

    it('should read nothing on a frame once it has stopped', () => {
      const m = scrolling({ copyOnRelease: true });
      m.input.mouse({ kind: 'mousedown', x: 0, y: 1 });
      m.input.mouse({ kind: 'mousemove', x: 4, y: 2 });
      m.selection.stop();
      const read = vi.spyOn(m.view, 'selectionText');

      m.view.frame();

      expect(read).not.toHaveBeenCalled();
    });

    it('should copy it once, and not for the lone release after', () => {
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.turn();
      m.input.mouse({ kind: 'mouseup', x: 4, y: 2 });
      m.input.mouse({ kind: 'mouseup', x: 4, y: 2 });

      expect(m.h.out).toHaveLength(1);
    });

    it('should copy nothing for a lone release once motion with nothing held says the button is up', () => {
      // the release never reached the driver, and the pointer has moved since with no button down
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.turn();

      m.input.mouse({ button: undefined, kind: 'mousemove', x: 6, y: 3 });
      m.input.mouse({ kind: 'mouseup', x: 6, y: 3 });

      expect(m.h.out).toEqual([]);
    });

    it('should copy nothing for a lone release the router says has no press behind it (SIG-899)', () => {
      // a press the router saw ended when an element stopped its release, which never reached the
      // driver: the next release is lone, and the router is the one that knows
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.turn();

      m.input.mouse({ kind: 'mouseup', paired: false, x: 6, y: 3 });

      expect(m.h.out).toEqual([]);
    });

    it('should copy for the release the router says ends the press it saw', () => {
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.turn();

      m.input.mouse({ kind: 'mouseup', paired: true, x: 4, y: 2 });

      expect(m.h.out).toEqual([osc('row 0\nrow 1')]);
    });

    it('should end the press at a lone release, so the next one is lone too', () => {
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.turn();
      m.input.mouse({ kind: 'mouseup', paired: false, x: 6, y: 3 });

      m.input.mouse({ kind: 'mouseup', x: 6, y: 3 });

      expect(m.h.out).toEqual([]);
    });

    it('should still copy for a release that follows motion the held button made', () => {
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.turn();
      m.input.mouse({ kind: 'mousemove', x: 6, y: 3 });

      m.input.mouse({ kind: 'mouseup', x: 6, y: 3 });

      expect(m.h.out).toEqual([osc('row 0\nrow 1')]);
    });

    it('should not carry the text of one drag into the next press, which only clicked', () => {
      // the release of the first drag never reached the driver, as when a text area stops it
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.turn();

      m.input.mouse({ kind: 'mousedown', x: 0, y: 0 });
      m.input.mouse({ kind: 'mouseup', x: 0, y: 0 });

      expect(m.h.out).toEqual([]);
    });

    it('should copy nothing when clear() ended the drag before the release', () => {
      const m = scrolling({ copyOnRelease: true });
      drag(m, [0, 1], [4, 2]);
      m.selection.clear();
      m.view.frame();

      m.input.mouse({ kind: 'mouseup', x: 4, y: 2 });

      expect(m.h.out).toEqual([]);
    });

    it("should copy the standing selection, not an earlier frame's, when nothing dropped it", () => {
      const m = scrolling({ copyOnRelease: true });
      m.input.mouse({ kind: 'mousedown', x: 0, y: 0 });
      m.input.mouse({ kind: 'mousemove', x: 4, y: 0 });
      m.view.frame();
      m.input.mouse({ kind: 'mousemove', x: 10, y: 0 });
      m.input.mouse({ kind: 'mouseup', x: 10, y: 0 });

      expect(m.h.out, 'the motion after the last frame is in it').toEqual([osc('hello world')]);
    });
  });
});
