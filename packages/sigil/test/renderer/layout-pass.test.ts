import { box, type Element, raw, text } from '../../src/element/index.js';
import { createLayoutPass } from '../../src/renderer/layout-pass.js';
import { describe, expect, it } from 'vitest';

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
