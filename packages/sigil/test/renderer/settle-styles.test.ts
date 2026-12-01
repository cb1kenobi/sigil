import { createCanvas } from '../../src/canvas/index.js';
import { ScrollBox } from '../../src/components/scroll-box.js';
import { box, type Element, resolveStyles, text } from '../../src/element/index.js';
import { render } from '../../src/renderer/index.js';
import { createEffects } from '../../src/signals/index.js';
import { Cascade, DEFAULT_MEDIA, parseStylesheet, Restyler } from '../../src/style/index.js';
import type { Terminal } from '../../src/terminal/index.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What a frame writes back onto the tree, counted rather than timed.
 *
 * SIG-392: `settleStyles()` walked every element on every frame and asked the
 * restyler for its style and its colour depth, so a frame with nothing dirty cost
 * O(tree) -- and so did the restyler's own walk before it. A time says that on one
 * machine on one afternoon; a count of elements touched says it everywhere, and it
 * is flat or it is not. `scripts/benchmark-frame.mjs` is the clock.
 *
 * "Touched" is three things an element exposes: a write to `style`, a write to
 * `colorLevel`, and a read of `children`, which is the only way a walk gets from an
 * element to the ones below it.
 */

/** A backend over a canvas, and a terminal whose colour depth a test can move. */
function harness(width = 20, height = 6) {
  const canvas = createCanvas({ height, width });
  const resizeListeners = new Set<(size: { height: number; width: number }) => void>();
  const terminal = {
    closed: false,
    colorLevel: 3,
    height,
    isTTY: true,
    onResize(fn: (size: { height: number; width: number }) => void) {
      resizeListeners.add(fn);
      return () => resizeListeners.delete(fn);
    },
    restore() {},
    width,
  } as unknown as Terminal & { colorLevel: 0 | 1 | 2 | 3 };

  const backend = {
    active: true,
    canvas,
    done() {},
    get height() {
      return canvas.height;
    },
    isLive: true,
    present() {},
    render(draw: (painter: never) => void) {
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
    /** The terminal changed what it can show, and says so the way a resize does. */
    changeLevel(level: 0 | 1 | 2 | 3) {
      terminal.colorLevel = level;
      for (const fn of resizeListeners) {
        fn({ height: terminal.height, width: terminal.width });
      }
    },
    terminal,
  };
}

/** What a frame did to the tree it was handed. */
interface Touches {
  /** Reads of `children`: a walk going down. */
  children: number;
  /** Writes to `colorLevel`. */
  levels: number;
  /** Writes to `style`. */
  styles: number;
}

/**
 * Counts every touch on every element under `root` from now on.
 *
 * Defined on the instance, over the prototype's own getter for `children` and over
 * the field for the two that are fields -- so an element built after this is not
 * counted, which is why a test instruments once the tree has settled.
 */
function instrument(root: Element): { reset(): void; touches: Touches } {
  const touches: Touches = { children: 0, levels: 0, styles: 0 };
  const walk = (element: Element): void => {
    const kids = element.children;
    let style = element.style;
    let level = element.colorLevel;
    Object.defineProperty(element, 'children', {
      configurable: true,
      get() {
        touches.children++;
        return kids;
      },
    });
    Object.defineProperty(element, 'style', {
      configurable: true,
      get: () => style,
      set(next) {
        touches.styles++;
        style = next;
      },
    });
    Object.defineProperty(element, 'colorLevel', {
      configurable: true,
      get: () => level,
      set(next) {
        touches.levels++;
        level = next;
      },
    });
    for (const child of kids) {
      walk(child);
    }
  };
  walk(root);
  return {
    reset() {
      touches.children = 0;
      touches.levels = 0;
      touches.styles = 0;
    },
    touches,
  };
}

const effects = createEffects();
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.useRealTimers();
});

/** A column of `rows` rows of two texts, and the leaf in the middle. */
function column(rows: number): { leaf: Element; root: Element } {
  let leaf: Element | undefined;
  const list: Element[] = [];
  for (let i = 0; i < rows; i++) {
    const left = text(`row ${i}`);
    if (i === rows >> 1) {
      leaf = left;
    }
    list.push(box({}, left, text(`value ${i}`)));
  }
  return { leaf: leaf as Element, root: box({ 'flex-direction': 'column' }, ...list) };
}

function sheets(css: string): Cascade {
  return new Cascade([parseStylesheet(css)], { ...DEFAULT_MEDIA, reducedMotion: 'no-preference' });
}

describe('a frame writes back only what the restyler settled', () => {
  const SIZES = [20, 400];

  it('should touch no element on a frame with nothing dirty, whatever the tree holds', () => {
    const touched: Touches[] = [];
    for (const rows of SIZES) {
      const h = harness();
      const { root } = column(rows);
      const view = render(() => root, { backend: h.backend, effects, terminal: h.terminal });
      view.frame();

      const probe = instrument(root);
      view.frame();
      view.frame();
      touched.push({ ...probe.touches });
      view.dispose();
    }

    expect(touched[0]).toEqual({ children: 0, levels: 0, styles: 0 });
    expect(touched[1]).toEqual(touched[0]);
  });

  it('should touch the same elements for one prop on one leaf, at any tree size', () => {
    const touched: Touches[] = [];
    for (const rows of SIZES) {
      const h = harness();
      const { leaf, root } = column(rows);
      const view = render(() => root, { backend: h.backend, effects, terminal: h.terminal });
      view.frame();

      const probe = instrument(root);
      leaf.setProp('color', 'red');
      view.frame();
      touched.push({ ...probe.touches });
      expect(leaf.style.color, 'the write never reached the element').toBe(1);
      view.dispose();
    }

    // the leaf's own style is written once, whatever else is in the tree. Reads of
    // `children` are not compared here: a frame that changed something lays out and
    // paints, and those walk the tree for reasons of their own -- only a frame with
    // nothing dirty has no other reader, which is the test above
    expect(touched[0]?.styles).toBe(1);
    expect(touched[0]?.levels).toBe(1);
    expect(touched[1]?.styles).toBe(1);
    expect(touched[1]?.levels).toBe(1);
  });

  it('should leave an element that was not scrolled alone on a frame that re-windowed a list', () => {
    // the second settle: scrolling runs the window's handler, which builds rows and
    // writes the two spacers' heights, and the frame restyles what it built and lays
    // out again. What it must not do is rewrite the rest of the screen -- a sidebar
    // of two hundred rows beside the list stands for every element the window had
    // no part in
    const h = harness(30, 8);
    const sidebar = column(200);
    let list: Element | undefined;
    const root = box(
      { 'flex-direction': 'row' },
      sidebar.root,
      (list = ScrollBox({
        props: { height: 8, width: 12 },
        rows: { count: 5000, height: 1, row: (i) => text(`r${i}`) },
      }))
    );
    const view = render(() => root, { backend: h.backend, effects, terminal: h.terminal });
    view.frame();

    const side = instrument(sidebar.root);
    const viewport = find(list, (e) => e.classes.includes('sigil-scroll-viewport'));
    viewport!.scrollTo(0, 2500);
    view.frame();

    expect(
      find(root, (e) => e.text === 'r2500'),
      'the window did not move'
    ).toBeDefined();
    expect(side.touches.styles).toBe(0);
    expect(side.touches.levels).toBe(0);
    view.dispose();
  });

  it('should give a re-resolved element the new colour depth when its style came out equal', () => {
    // `paint` holds the elements whose style differed *by value*, and an element
    // with no colour in it has the same style at every level -- so a write-back
    // keyed on that set leaves `colorLevel` at the depth it had, and a `raw` that
    // paints colours of its own then draws truecolour on a terminal that has fallen
    // to 16
    const h = harness();
    const plain = box({});
    const view = render(() => box({}, plain, text('x')), {
      backend: h.backend,
      effects,
      terminal: h.terminal,
    });
    expect(plain.colorLevel).toBe(3);
    const before = plain.style;

    h.changeLevel(1);
    view.frame();

    expect(plain.colorLevel).toBe(1);
    expect(plain.style.color, 'the style moved, so this test is not about the depth').toBe(
      before.color
    );
    view.dispose();
  });
});

describe('an animation through a write-back that skips what was not restyled', () => {
  const CSS = `
    box.bar { width: 4; height: 1; transition: width 300ms linear }
    box.bar.wide { width: 12 }
  `;

  const widthOf = (element: Element) => (element.style.width as { value: number }).value;

  it('should hand the base style back on the frame its last override goes', () => {
    // the settle used to write the base over every element each frame, so an
    // animation that ended was undone by the next settle without anybody asking.
    // It writes only what it re-resolved now, and the element the animation just
    // let go of was not one of them: left alone it keeps the last presented style
    // for good, which is a bar that stops at eleven cells with a base of twelve
    const h = harness(20, 3);
    let bar: Element | undefined;
    const view = render(() => box({}, (bar = box({ class: 'bar' }))), {
      backend: h.backend,
      cascade: sheets(CSS),
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    bar!.addClass('wide');
    vi.setSystemTime(0);
    view.frame();
    vi.setSystemTime(150);
    view.frame();
    expect(widthOf(bar!), 'mid-way').toBeGreaterThan(4);
    expect(widthOf(bar!), 'mid-way').toBeLessThan(12);

    vi.setSystemTime(1000);
    view.frame();
    expect(widthOf(bar!), 'the animation ended and left its last frame behind').toBe(12);
    expect(bar!.box?.width).toBe(12);
    view.dispose();
  });
});

describe('a restyler nobody feeds marks', () => {
  // `resolveStyles(root, restyler)` is exported with a restyler the caller keeps, and
  // `demos/element/02-overlay.js` appends a menu to a tree it never reported to one
  const sheet = () =>
    new Cascade([parseStylesheet('text { color: red } .menu { position: absolute }')]);

  it('should still style an element appended without a mark', () => {
    const root = box({}, text('a'));
    const restyler = new Restyler(sheet());
    resolveStyles(root, restyler);

    const menu = box({ class: 'menu' });
    root.append(menu);
    resolveStyles(root, restyler);

    expect(menu.style.position).toBe('absolute');
  });

  it('should write back an update that was asked for before the settle', () => {
    const leaf = text('a');
    const root = box({}, leaf);
    const restyler = new Restyler(sheet());
    restyler.update(root);
    expect(leaf.style.color, 'not written yet').not.toBe(restyler.styleOf(leaf)?.color);

    resolveStyles(root, restyler);

    expect(leaf.style.color).toBe(restyler.styleOf(leaf)?.color);
  });
});

/** Every element under `at`, itself included. */
function* all(at: Element): Generator<Element> {
  yield at;
  for (const child of at.children) {
    yield* all(child);
  }
}

function find(at: Element, want: (e: Element) => boolean): Element | undefined {
  for (const element of all(at)) {
    if (want(element)) {
      return element;
    }
  }
  return undefined;
}
