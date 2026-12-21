import { createCanvas } from '../../src/canvas/index.js';
import { arrange, box, type Element, text } from '../../src/element/index.js';
import { arrangedExtent } from '../../src/element/paint.js';
import * as paint from '../../src/element/paint.js';
import { type Box, measureSubtree } from '../../src/layout/index.js';
import { render } from '../../src/renderer/index.js';
import { createEffects } from '../../src/signals/index.js';
import { createTerminal, type Terminal } from '../../src/terminal/index.js';
import { Screen, screenStream } from '../../src/testing/screen.js';
import {
  CORPUS_SHAPE,
  generate,
  randomDeclarations,
  randomText,
  rng,
  type Spec,
} from '../layout/random.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A frame that lays out a part of the tree, against one that lays out all of it (SIG-771).
 *
 * The layout half is `test/layout/incremental.test.ts`, which edits nodes and marks them as
 * the tree would. This is the other half and the one that can be wrong in ways that one cannot: the
 * marks are the **tree's** -- what `setText()`, `setProp()` and `append()` really record -- and
 * the restyler decides which of them is a layout change. A frame is trusted to know what it was
 * told, and the way to find out it was told too little is to make an edit, let the frame lay out
 * whatever it chose to, and ask a whole layout of the same tree what it would have written.
 */

/** A canvas of a fixed size and the little of a terminal a renderer reads. */
function harness(width: number, height: number) {
  const canvas = createCanvas({ height, width });
  const terminal = {
    closed: false,
    colorLevel: 3,
    height,
    isTTY: true,
    onResize: () => () => {},
    restore() {},
    width,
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
  return { backend: backend as never, terminal };
}

const effects = createEffects();
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The elements of a tree, in document order. */
function elementsOf(root: Element): Element[] {
  const out: Element[] = [];
  const walk = (element: Element): void => {
    out.push(element);
    for (const child of element.children) {
      walk(child);
    }
  };
  walk(root);
  return out;
}

/** What a layout wrote onto an element, as plain data. */
function written(element: Element): string {
  const one = (b: Box | undefined): string => (b ? `${b.x},${b.y} ${b.width}x${b.height}` : '-');
  return [
    one(element.box),
    one(element.content),
    one(element.clip),
    one(element.extent),
    one(element.scrollable),
  ].join(' | ');
}

/** The tree a generator drew, as elements. */
function elementFor(spec: Spec): Element {
  const props = { ...spec.declarations };
  return spec.text === undefined
    ? box(props, ...spec.children.map(elementFor))
    : text(spec.text, props);
}

/** Every declaration an element carries as a prop, so that an edit can take the old ones off. */
function setDeclarations(
  element: Element,
  was: Record<string, string>,
  now: Record<string, string>
): void {
  for (const name of Object.keys(was)) {
    if (!(name in now)) {
      element.setProp(name, undefined);
    }
  }
  for (const [name, value] of Object.entries(now)) {
    element.setProp(name, value);
  }
}

describe('a frame that lays out only what an edit reached', () => {
  for (const seed of [11, 12, 13, 14]) {
    it(`should write what a whole layout writes, over random edits (seed ${seed})`, () => {
      const random = rng(seed);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
      const arranged = vi.spyOn(paint, 'arrangeChanged');
      let partial = 0;
      let frames = 0;

      for (let tree = 0; tree < 25; tree++) {
        const spec = generate(random, CORPUS_SHAPE);
        const root = elementFor(spec);
        const h = harness(40, 12);
        const view = render(() => root, { backend: h.backend, effects, terminal: h.terminal });
        view.frame();
        const declared = new Map<Element, Record<string, string>>(
          elementsOf(root).map((element) => [element, {}])
        );

        for (let step = 0; step < 10; step++) {
          const all = elementsOf(root);
          const batch = 1 + Math.floor(random() * 3);
          for (let i = 0; i < batch; i++) {
            const kind = pick(['text', 'style', 'append', 'remove', 'move', 'scroll']);
            const target = pick(all);
            if (kind === 'text' && target.type === 'text') {
              target.setText(randomText(random));
            } else if (kind === 'style' && target !== root) {
              const now = randomDeclarations(random, CORPUS_SHAPE, target.type !== 'text');
              setDeclarations(target, declared.get(target) ?? {}, now as Record<string, string>);
              declared.set(target, now as Record<string, string>);
            } else if (kind === 'append' && target.type !== 'text') {
              const added = elementFor(generate(random, { breadth: 2, depth: 1, relative: true }));
              const kids = target.children;
              target.insertBefore(added, kids[Math.floor(random() * (kids.length + 1))]);
            } else if (kind === 'remove' && target !== root) {
              target.remove();
            } else if (kind === 'move' && target !== root) {
              const into = pick(all.filter((e) => e.type !== 'text' && !target.contains(e)));
              if (into) {
                into.append(target);
              }
            } else if (kind === 'scroll') {
              target.scrollTo(Math.floor(random() * 4), Math.floor(random() * 6));
            }
          }

          arranged.mockClear();
          view.frame();
          frames++;
          for (const done of arranged.mock.results) {
            if (done.type === 'return' && done.value.partial) {
              partial++;
            }
          }

          const live = elementsOf(root);
          const incremental = live.map(written);
          arrange(root, { height: h.terminal.height, width: h.terminal.width });
          const whole = live.map(written);
          for (const [index, element] of live.entries()) {
            expect(incremental[index], `${element.type} #${index} after step ${step}`).toBe(
              whole[index]
            );
          }
        }
        view.dispose();
      }
      expect(frames).toBeGreaterThan(0);
      expect(partial, 'a frame laid out part of the tree').toBeGreaterThan(0);
    });
  }
});

/** Mounts a tree on a fresh canvas and lays it out once. */
function mounted(root: Element, width = 40, height = 12) {
  const h = harness(width, height);
  const view = render(() => root, { backend: h.backend, effects, terminal: h.terminal });
  view.frame();
  return { h, view };
}

/** Whether every element of a tree holds what a whole layout of it writes. */
function agrees(root: Element, width: number, height: number): string[] {
  const live = elementsOf(root);
  const incremental = live.map(written);
  arrange(root, { height, width });
  const whole = live.map(written);
  return live.flatMap((element, i) =>
    incremental[i] === whole[i] ? [] : [`${element.type} #${i}: ${incremental[i]} != ${whole[i]}`]
  );
}

describe('a frame that lays out part of the tree', () => {
  it('should narrow the clip of a subtree it handed back as it was', () => {
    // the child is the same size at the same place, so the layout hands it back untouched, and
    // what it is clipped by is the container that was resized around it
    const inner = text('a long line that runs past the edge');
    const wide = box({ height: 1, 'flex-shrink': 0, width: 30 }, inner);
    const clipper = box({ height: 3, overflow: 'hidden', width: 30 }, wide);
    const root = box({ height: 6, width: 40 }, clipper);
    const { h, view } = mounted(root);
    clipper.setProp('width', 8);
    view.frame();
    expect(inner.clip?.width).toBe(8);
    expect(agrees(root, h.terminal.width, h.terminal.height)).toEqual([]);
    view.dispose();
  });

  it('should lay out what was edited while it was out of the tree when it comes back', () => {
    const kept = text('kept');
    const away = text('away');
    const root = box({ 'flex-direction': 'column', width: 20 }, kept, away);
    const { h, view } = mounted(root);
    away.remove();
    view.frame();
    away.setText('away and a good deal wider than before, so wrapped');
    root.append(away);
    view.frame();
    expect(agrees(root, h.terminal.width, h.terminal.height)).toEqual([]);
    view.dispose();
  });

  it('should lay out what was edited while it was out of the tree, when it is back in the same frame', () => {
    // taken out, edited and put back where it was before the next frame: the parent's last
    // layout still has the row at that index, so only the attach says the row is not as measured
    const rows = ['one', 'two', 'three'].map((word) => box({ 'flex-shrink': 0 }, text(word)));
    const list = box({ 'flex-direction': 'column', width: 20 }, ...rows);
    const root = box({ height: 10, width: 20 }, list);
    const { h, view } = mounted(root);
    const row = rows[1] as Element;
    row.remove();
    (row.children[0] as Element).setText('two, and a good deal wider than it was, so it wraps');
    list.insertBefore(row, rows[2]);
    view.frame();
    expect(agrees(root, h.terminal.width, h.terminal.height)).toEqual([]);
    view.dispose();
  });

  it('should call an onLayout assigned after the first layout', () => {
    const other = text('one');
    const target = box({ width: 4, height: 1 });
    const root = box({ 'flex-direction': 'column', width: 20 }, other, target);
    const { view } = mounted(root);
    const calls: number[] = [];
    target.onLayout = () => {
      calls.push(1);
      return false;
    };
    other.setText('two');
    view.frame();
    expect(calls.length).toBeGreaterThan(0);
    view.dispose();
  });

  it('should not call an onLayout beneath a hidden box, as a whole layout does not', () => {
    const inner = box({ width: 3, height: 1 });
    const hider = box({ width: 5, height: 1 }, inner);
    const other = text('one');
    const root = box({ 'flex-direction': 'column', width: 20 }, other, hider);
    const { view } = mounted(root);
    const calls: number[] = [];
    inner.onLayout = () => {
      calls.push(1);
      return false;
    };
    other.setText('two');
    view.frame();
    hider.setProp('display', 'none');
    view.frame();
    calls.length = 0;
    other.setText('three');
    view.frame();
    other.setText('four');
    view.frame();
    expect(calls).toEqual([]);
    view.dispose();
  });

  it('should call the onLayout of a box that is itself hidden once a frame, as a whole layout does', () => {
    // a whole layout gives a `display: none` box a zero box and walks it, so its own hook is
    // called; only what is beneath it is not (the case above)
    const hider = box({ width: 5, height: 1 }, text('x'));
    const other = text('one');
    const root = box({ 'flex-direction': 'column', width: 20 }, other, hider);
    const { view } = mounted(root);
    const calls: number[] = [];
    hider.onLayout = () => {
      calls.push(1);
      return false;
    };
    other.setText('two');
    view.frame();
    hider.setProp('display', 'none');
    view.frame();
    calls.length = 0;
    other.setText('three');
    view.frame();
    other.setText('four');
    view.frame();
    expect(calls).toEqual([1, 1]);
    // and a whole layout of the same frame calls it the same once
    calls.length = 0;
    root.setProp('width', '21');
    view.frame();
    expect(calls).toEqual([1]);
    view.dispose();
  });
});

describe('a frame told of many changes in a large tree (SIG-1253)', () => {
  /**
   * A screen of rows, each of seven texts, and a body beneath them that a reply is streamed into
   * by building its content again, as the chat does: every piece is some elements taken out and
   * some new ones put in, and every one of the new ones is a change of its own.
   */
  function screen(rows: number) {
    const body = box(
      { 'flex-direction': 'column', height: 8, 'min-height': 0, overflow: 'hidden', width: 30 },
      text('thinking...')
    );
    // a panel of a size of its own, which is where a reply that is wider than it was stops
    const panel = box(
      { 'flex-direction': 'column', 'flex-shrink': 0, height: 20, overflow: 'hidden', width: 40 },
      ...Array.from({ length: rows }, (_, i) =>
        box(
          { 'flex-shrink': 0, 'flex-direction': 'column', height: 7, overflow: 'hidden' },
          ...Array.from({ length: 7 }, (_, j) => text(`row ${i} line ${j}`))
        )
      ),
      body
    );
    const root = box({ height: 24, width: 44 }, panel);
    return { body, root };
  }

  /** What `arrangeChanged()` said of the frame that last ran, and how many changes it was told. */
  function lastFrame(arranged: { mock: { calls: unknown[][]; results: { value?: unknown }[] } }) {
    const call = arranged.mock.calls.at(-1) as unknown[];
    const result = arranged.mock.results.at(-1)?.value as { partial: boolean };
    return { changes: (call[5] as Map<Element, boolean>).size, partial: result.partial };
  }

  /** Builds the body's content again from `pieces` lines, which is what streaming a reply does. */
  function stream(body: Element, pieces: number): void {
    for (const child of body.children.slice()) {
      child.remove();
    }
    for (let i = 0; i < pieces; i++) {
      body.append(text(`piece ${i} of the thinking...`));
    }
  }

  it('should lay out only what a reply reached when the changes are a small share of a large tree', () => {
    const arranged = vi.spyOn(paint, 'arrangeChanged');
    const { body, root } = screen(120);
    const { h, view } = mounted(root);
    stream(body, 90);
    view.frame();
    const frame = lastFrame(arranged);
    // the premise: more changes than the fixed floor, in a tree that is much larger than that
    expect(frame.changes).toBeGreaterThan(64);
    expect(elementsOf(root).length).toBeGreaterThan(64 * 8);
    expect(frame.partial).toBe(true);
    expect(agrees(root, h.terminal.width, h.terminal.height)).toEqual([]);
    // and the one after it, which takes those out and puts others in
    stream(body, 95);
    view.frame();
    expect(lastFrame(arranged).partial).toBe(true);
    expect(agrees(root, h.terminal.width, h.terminal.height)).toEqual([]);
    view.dispose();
  });

  it('should lay the whole tree out when the changes are a large share of a small one', () => {
    // the floor is what a tree too small to be worth the walk keeps: ninety new elements under
    // a body in a screen of a few dozen is most of what there is
    const arranged = vi.spyOn(paint, 'arrangeChanged');
    const { body, root } = screen(3);
    const { h, view } = mounted(root);
    stream(body, 90);
    view.frame();
    const frame = lastFrame(arranged);
    expect(frame.changes).toBeGreaterThan(64);
    expect(frame.partial).toBe(false);
    expect(agrees(root, h.terminal.width, h.terminal.height)).toEqual([]);
    view.dispose();
  });
});

describe('a canvas that follows its content, laid out from what the last frame kept (SIG-1344)', () => {
  /** A real inline canvas over a modelled screen: the one whose height is the content's. */
  function inline(width: number, height: number) {
    const screen = new Screen(width, height);
    const stream = screenStream(screen);
    const terminal = createTerminal({
      env: {},
      isTTY: true,
      proc: { on() {}, pid: 1, removeListener() {} } as never,
      stderr: stream as never,
      stdin: undefined,
      stdout: stream as never,
    });
    return { screen, terminal };
  }

  /**
   * What the canvas is to be, asked the way a layout from nothing asks it: the content measured
   * from nothing, the tree arranged at that, and the canvas grown where the arrange reached
   * further than the measure said. This is `layoutInto()` as it was before it kept anything.
   */
  function heightOf(root: Element, width: number, room: number): number {
    const measured = measureSubtree(root, width);
    const height = Math.min(room, Math.max(1, Math.ceil(measured.height)));
    const used = Math.min(
      room,
      Math.max(1, Math.ceil(arrangedExtent(arrange(root, { height, width })).height))
    );
    return Math.max(height, used);
  }

  for (const seed of [21, 22, 23, 24]) {
    it(`should size the canvas and write what a layout from nothing does, over random edits (seed ${seed})`, () => {
      const random = rng(seed);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
      const arranged = vi.spyOn(paint, 'arrangeChanged');
      let partial = 0;
      let frames = 0;
      let resizes = 0;

      for (let tree = 0; tree < 25; tree++) {
        const spec = generate(random, CORPUS_SHAPE);
        const root = elementFor(spec);
        const { terminal } = inline(40, 20);
        const view = render(() => root, { effects, terminal });
        view.frame();
        const declared = new Map<Element, Record<string, string>>(
          elementsOf(root).map((element) => [element, {}])
        );
        let last = view.backend.height;

        for (let step = 0; step < 10; step++) {
          const all = elementsOf(root);
          const batch = 1 + Math.floor(random() * 3);
          for (let i = 0; i < batch; i++) {
            const kind = pick(['text', 'style', 'append', 'remove', 'move', 'scroll']);
            const target = pick(all);
            if (kind === 'text' && target.type === 'text') {
              target.setText(randomText(random));
            } else if (kind === 'style' && target !== root) {
              const now = randomDeclarations(random, CORPUS_SHAPE, target.type !== 'text');
              setDeclarations(target, declared.get(target) ?? {}, now as Record<string, string>);
              declared.set(target, now as Record<string, string>);
            } else if (kind === 'append' && target.type !== 'text') {
              const added = elementFor(generate(random, { breadth: 2, depth: 1, relative: true }));
              const kids = target.children;
              target.insertBefore(added, kids[Math.floor(random() * (kids.length + 1))]);
            } else if (kind === 'remove' && target !== root) {
              target.remove();
            } else if (kind === 'move' && target !== root) {
              const into = pick(all.filter((e) => e.type !== 'text' && !target.contains(e)));
              if (into) {
                into.append(target);
              }
            } else if (kind === 'scroll') {
              target.scrollTo(Math.floor(random() * 4), Math.floor(random() * 6));
            }
          }

          arranged.mockClear();
          view.frame();
          frames++;
          for (const done of arranged.mock.results) {
            if (done.type === 'return' && done.value.partial) {
              partial++;
            }
          }
          if (view.backend.height !== last) {
            resizes++;
            last = view.backend.height;
          }

          const live = elementsOf(root);
          const incremental = live.map(written);
          const { height, width } = view.backend;
          expect(height, `the canvas after step ${step}`).toBe(heightOf(root, width, 20));
          arrange(root, { height, width });
          const whole = live.map(written);
          for (const [index, element] of live.entries()) {
            expect(incremental[index], `${element.type} #${index} after step ${step}`).toBe(
              whole[index]
            );
          }
        }
        view.dispose();
      }
      expect(frames).toBeGreaterThan(0);
      expect(partial, 'a frame laid out part of the tree').toBeGreaterThan(0);
      expect(resizes, 'a frame changed the canvas, which is the other path').toBeGreaterThan(0);
    });
  }
});
