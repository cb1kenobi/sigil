import { box, type Element, raw, resolveStyles, text } from '../../src/element/index.js';
import * as paint from '../../src/element/paint.js';
import { createLayoutPass } from '../../src/renderer/layout-pass.js';
import { describe, expect, it, vi } from 'vitest';

/**
 * The frame's layout on its own: what size the canvas is to be, and the arrange
 * that follows.
 *
 * No renderer, no restyler and no painter -- a canvas that is a width, a height
 * and a `resize()` that records, a terminal that is two numbers, and a tree of
 * elements the arrange walks (SIG-788). The renderer half, where the frame lays
 * out and then paints what that disturbed, stays in `renderer.test.ts`, which is
 * the proof the move changed nothing.
 */

interface Canvas {
  height: number;
  resize(width: number, height: number): void;
  /** Every size the canvas was asked to be, in order. */
  resizes: [number, number][];
  width: number;
}

/** A canvas that does what `resize()` is for and remembers it was asked. */
function canvas(width: number, height: number): Canvas {
  const built: Canvas = {
    height,
    resize(w, h) {
      built.resizes.push([w, h]);
      built.width = w;
      built.height = h;
    },
    resizes: [],
    width,
  };
  return built;
}

/** A pass over a canvas, a screen and a root the test names. */
function build(
  options: { autoHeight?: boolean; autoWidth?: boolean },
  backend: Canvas,
  root: () => Element,
  screen = { height: 24, width: 80 }
) {
  return createLayoutPass({
    autoHeight: options.autoHeight === true,
    autoWidth: options.autoWidth === true,
    backend,
    root,
    terminal: screen,
  });
}

describe("a canvas that is not the renderer's own", () => {
  it('should arrange into the canvas as it is and resize nothing', () => {
    const root = box({}, text('one\ntwo\nthree'));
    const backend = canvas(20, 10);
    const pass = build({}, backend, () => root);
    pass.layoutInto();
    expect(backend.resizes).toEqual([]);
    expect(root.box).toMatchObject({ height: 10, width: 20 });
  });
});

describe('a canvas that follows its content', () => {
  it('should be as tall as what it holds', () => {
    const root = text('one\ntwo\nthree');
    const backend = canvas(20, 1);
    const pass = build({ autoHeight: true }, backend, () => root);
    pass.layoutInto();
    expect(backend.height).toBe(3);
    expect(backend.width, 'a height that follows does not move the width').toBe(20);
  });

  it('should be no taller than the screen, whatever it holds', () => {
    const root = text(Array.from({ length: 50 }, (_, i) => `row ${i}`).join('\n'));
    const backend = canvas(20, 1);
    const pass = build({ autoHeight: true }, backend, () => root, { height: 10, width: 80 });
    pass.layoutInto();
    expect(backend.height).toBe(10);
  });

  it('should be at least one row for nothing at all', () => {
    const root = box({});
    const backend = canvas(20, 5);
    const pass = build({ autoHeight: true }, backend, () => root);
    pass.layoutInto();
    expect(backend.height).toBe(1);
  });

  it('should be as wide as what it holds, and no wider than the screen', () => {
    const narrow = text('hello');
    const a = canvas(80, 1);
    build({ autoWidth: true }, a, () => narrow).layoutInto();
    expect(a.width).toBe(5);

    const wide = text('x'.repeat(200));
    const b = canvas(80, 1);
    build({ autoWidth: true }, b, () => wide, { height: 24, width: 40 }).layoutInto();
    expect(b.width).toBe(40);
  });

  it('should leave a canvas that is already the right size alone', () => {
    const root = text('hello');
    const backend = canvas(5, 1);
    build({ autoHeight: true, autoWidth: true }, backend, () => root).layoutInto();
    expect(backend.resizes).toEqual([]);
  });

  it('should keep a height that is not its to follow', () => {
    // only the width follows here: the height was named, so it is the caller's
    const root = text('one\ntwo\nthree');
    const backend = canvas(80, 7);
    build({ autoWidth: true }, backend, () => root).layoutInto();
    expect(backend.height).toBe(7);
    expect(backend.width).toBe(5);
  });
});

describe('what a layout leaves behind', () => {
  it('should clear what the last layout gave a size at the top of the next', () => {
    const root = text('hello');
    const backend = canvas(20, 5);
    const pass = build({}, backend, () => root);
    const stale = text('left over from the layout before');
    pass.resized.add(stale);
    pass.layoutInto();
    expect(pass.resized.has(stale), 'a stale entry survived the next layout').toBe(false);
  });

  it('should collect an element whose size nothing has been told about', () => {
    const root = box({}, text('hello'));
    root.onLayout = () => false;
    const backend = canvas(20, 5);
    const pass = build({}, backend, () => root);
    pass.layoutInto();
    expect(pass.resized.has(root), 'the arrange was not handed the set').toBe(true);

    // and through the content-following path, which arranges on its own
    const following = box({}, text('hello'));
    following.onLayout = () => false;
    const auto = build({ autoHeight: true }, canvas(20, 1), () => following);
    auto.layoutInto();
    expect(auto.resized.has(following), 'the auto path was not handed the set').toBe(true);
  });

  it('should hand back the one set across calls, which is what the frame reads after', () => {
    const root = text('hello');
    const pass = build({}, canvas(20, 5), () => root);
    const before = pass.resized;
    pass.layoutInto();
    pass.layoutInto();
    expect(pass.resized).toBe(before);
  });

  it('should read the root when it lays out and not when it was built', () => {
    let root: Element = text('first');
    const backend = canvas(20, 1);
    const pass = build({ autoWidth: true }, backend, () => root);
    pass.layoutInto();
    expect(backend.width).toBe(5);
    root = text('second one');
    pass.layoutInto();
    expect(backend.width).toBe(10);
  });
});

describe('a raw whose measure is fractional (SIG-981)', () => {
  // a `raw` measure is the app's own, so what it answers can be half a row; the canvas takes a
  // whole number of cells and `layoutTree()` refuses any other, so the pass rounds up what it measured
  const half = () => raw({ measure: () => ({ height: 1.5, width: 3.5 }), paint: () => {} });

  it('should be as tall and as wide as the cells it reaches into', () => {
    const backend = canvas(80, 1);
    build({ autoHeight: true, autoWidth: true }, backend, () => box({}, half())).layoutInto();
    expect(backend.height).toBe(2);
    expect(backend.width).toBe(4);
  });
});

describe('a canvas that follows its content, laid out again after a change (SIG-1344)', () => {
  /** A column of rows that count how often they are measured, each of a height the test sets. */
  function counted(rows: number) {
    const calls = Array.from({ length: rows }, () => 0);
    const heights = Array.from({ length: rows }, () => 1);
    const elements = Array.from({ length: rows }, (_, i) =>
      raw({
        measure: () => {
          calls[i] = (calls[i] ?? 0) + 1;
          return { height: heights[i] ?? 1, width: 10 };
        },
        paint: () => {},
      })
    );
    const root = box({ 'flex-direction': 'column' }, ...elements);
    // no renderer here, so nothing has resolved the column above into a style
    resolveStyles(root);
    return { calls, elements, heights, root };
  }

  const SCREEN = { height: 100, width: 40 };

  it('should measure only the rows the change reached', () => {
    const rows = counted(50);
    const backend = canvas(40, 1);
    // as tall as the screen, so that a row growing does not make the canvas taller and the layout
    // kept is still of the canvas there is
    const pass = build({ autoHeight: true }, backend, () => rows.root, { height: 50, width: 40 });
    pass.layoutInto();
    expect(backend.height).toBe(50);
    // the first layout from what was kept asks every row the question the canvas is sized by,
    // which the layout from nothing before it did not ask of the cache it kept
    pass.layoutInto(new Map([[rows.elements[0] as Element, false]]));
    rows.calls.fill(0);

    rows.heights[7] = 3;
    pass.layoutInto(new Map([[rows.elements[7] as Element, false]]));

    expect(backend.height, 'the canvas is no taller than the screen').toBe(50);
    expect(rows.elements[7]?.box?.height, 'the row that grew was laid out').toBeGreaterThan(1);
    expect(rows.calls[7], 'the row that changed was measured again').toBeGreaterThan(0);
    const others = rows.calls.reduce((sum, n, i) => (i === 7 ? sum : sum + n), 0);
    expect(others, 'a row nothing reached was measured again').toBe(0);
  });

  it('should measure nothing again for a change that leaves what is measured as it was', () => {
    const rows = counted(50);
    const backend = canvas(40, 1);
    const pass = build({ autoHeight: true }, backend, () => rows.root, SCREEN);
    pass.layoutInto();
    pass.layoutInto(new Map([[rows.elements[0] as Element, false]]));
    rows.calls.fill(0);

    pass.layoutInto(new Map([[rows.elements[20] as Element, false]]));

    expect(backend.height).toBe(50);
    const others = rows.calls.reduce((sum, n, i) => (i === 20 ? sum : sum + n), 0);
    expect(others, 'a row nothing reached was measured again').toBe(0);
  });

  it('should leave every box where a layout from nothing puts it', () => {
    const rows = counted(30);
    const backend = canvas(40, 1);
    const pass = build({ autoHeight: true }, backend, () => rows.root, SCREEN);
    pass.layoutInto();

    // a row grows, then shrinks back, then others change, and one stays as it was: the frames
    // that change the canvas lay out from nothing and the rest from what was kept
    const edits: [number, number][] = [
      [4, 4],
      [4, 1],
      [9, 2],
      [20, 5],
      [9, 1],
      [9, 1],
    ];
    for (const [index, height] of edits) {
      rows.heights[index] = height;
      pass.layoutInto(new Map([[rows.elements[index] as Element, false]]));

      const whole = counted(30);
      whole.heights.splice(0, 30, ...rows.heights);
      const reference = canvas(40, 1);
      build({ autoHeight: true }, reference, () => whole.root, SCREEN).layoutInto();
      expect(backend.height, `canvas after row ${index} became ${height}`).toBe(reference.height);
      expect(
        rows.elements.map((row) => row.box),
        `boxes after row ${index} became ${height}`
      ).toEqual(whole.elements.map((row) => row.box));
    }
  });

  it('should lay out from nothing when the canvas had to change size, and from what it kept after', () => {
    // the layout kept is of the canvas as it was, so the frame after a resize is not laid out
    // from it, and a canvas that grows every frame is not made to lay out twice for each
    const rows = counted(10);
    const backend = canvas(40, 1);
    const pass = build({ autoHeight: true }, backend, () => rows.root, SCREEN);
    const arranged = vi.spyOn(paint, 'arrangeChanged');
    try {
      pass.layoutInto();
      const row = new Map([[rows.elements[2] as Element, false]]);
      // the first frame changed the canvas, so the one after it is laid out from nothing too
      pass.layoutInto(row);
      // what each call was told changed: `undefined` is a layout from nothing
      const told = (): string[] =>
        arranged.mock.calls.map((call) => (call[5] === undefined ? 'nothing' : 'changes'));

      arranged.mockClear();
      rows.heights[2] = 6;
      pass.layoutInto(row);
      expect(backend.height).toBe(15);
      expect(
        told(),
        'the frame that grows is laid out once from what was kept, then again'
      ).toEqual(['changes', 'nothing']);

      arranged.mockClear();
      rows.heights[2] = 7;
      pass.layoutInto(row);
      expect(backend.height).toBe(16);
      expect(told(), 'the frame after a resize is laid out from nothing').toEqual(['nothing']);

      // the next frame comes after one that resized, so it is laid out from nothing too, and
      // keeps the size it came to
      arranged.mockClear();
      pass.layoutInto(row);
      expect(backend.height).toBe(16);
      expect(told(), 'the frame after a resize is laid out from nothing').toEqual(['nothing']);

      arranged.mockClear();
      pass.layoutInto(row);
      expect(told(), 'a canvas that held its size is laid out from what was kept').toEqual([
        'changes',
      ]);
    } finally {
      arranged.mockRestore();
    }
  });

  it('should be as wide as what it holds when that is narrower than the screen', () => {
    // sized by a second measure, at the width the first one came to
    const widths = [10, 12];
    const rows = [0, 1].map((i) =>
      raw({ measure: () => ({ height: 1, width: widths[i] ?? 0 }), paint: () => {} })
    );
    const root = box({ 'flex-direction': 'column' }, ...rows);
    resolveStyles(root);
    const backend = canvas(40, 1);
    const pass = build({ autoHeight: true, autoWidth: true }, backend, () => root, SCREEN);
    pass.layoutInto();
    expect(backend.width).toBe(12);

    pass.layoutInto(new Map([[rows[0] as Element, false]]));
    pass.layoutInto(new Map([[rows[0] as Element, false]]));
    widths[0] = 20;
    pass.layoutInto(new Map([[rows[0] as Element, false]]));
    expect(backend.width, 'the canvas follows the row that widened').toBe(20);
    widths[0] = 5;
    widths[1] = 6;
    pass.layoutInto(
      new Map([
        [rows[0] as Element, false],
        [rows[1] as Element, false],
      ])
    );
    expect(backend.width, 'and narrows with them').toBe(6);
  });
  it('should be as tall as what it holds at the width it came to', () => {
    // a row that reports 25 columns and wraps to two lines in anything narrower than the screen:
    // the height is asked again at the 25, which is what the canvas is
    const wraps = raw({
      measure: (width: number) => ({ height: width < 40 ? 2 : 1, width: 25 }),
      paint: () => {},
    });
    const root = box({ 'flex-direction': 'column' }, wraps);
    resolveStyles(root);
    const backend = canvas(40, 1);
    const pass = build({ autoHeight: true, autoWidth: true }, backend, () => root, SCREEN);
    pass.layoutInto();
    pass.layoutInto(new Map([[wraps, false]]));
    pass.layoutInto(new Map([[wraps, false]]));
    pass.layoutInto(new Map([[wraps, false]]));
    const arranged = vi.spyOn(paint, 'arrangeChanged');
    try {
      pass.layoutInto(new Map([[wraps, false]]));
      // one layout from what was kept, which stood: measuring at the width the canvas came to is
      // what says the canvas is the size it already is
      expect(arranged).toHaveBeenCalledTimes(1);
    } finally {
      arranged.mockRestore();
    }
    expect(backend.width).toBe(25);
    expect(backend.height).toBe(2);
  });
});
