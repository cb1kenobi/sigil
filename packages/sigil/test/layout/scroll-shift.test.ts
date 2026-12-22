import { box, type Element, text } from '../../src/element/index.js';
import { layoutTreeInto } from '../../src/layout/flex.js';
import { LayoutState, relayoutTree } from '../../src/layout/incremental.js';
import { layoutTree } from '../../src/layout/index.js';
import { runApp } from '../../src/renderer/app.js';
import { createTestTerminal, frame } from '../../src/testing/index.js';
import { differ, editable, type Editable, parents } from './incremental.js';
import { CORPUS_SHAPE, generate, rng, type Spec } from './random.js';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * A scroll offset that changed, over what is beneath the box that scrolled (SIG-1352).
 *
 * `layoutNode()` used to lay out again every node beneath a box whose offset changed, because each
 * stood at the position the old offset put it. It hands each one back moved by the difference
 * instead, and that is only the layout if every box in it moves by one amount, which is what these
 * say: the same boxes as a layout from nothing, at every offset, with the work that was skipped
 * counted and not timed.
 */

const SIZE = { height: 20, width: 40 };

/** A row of a scrolled column: a line of text beside a counter, so each holds two leaves. */
function line(i: number): Spec {
  return {
    children: [
      { children: [], declarations: {}, text: `row ${i} says hello` },
      { children: [], declarations: { 'flex-shrink': '0' }, text: ` #${i}` },
    ],
    declarations: { 'flex-direction': 'row', 'flex-shrink': '0' },
  };
}

/** A pane that scrolls inside the scrolled column, with an offset of its own. */
function pane(i: number): Spec {
  return {
    children: Array.from({ length: 12 }, (_, j) => line(i * 100 + j)),
    declarations: {
      'flex-direction': 'column',
      'flex-shrink': '0',
      height: '4',
      overflow: 'hidden',
    },
  };
}

/** The column's rows: plain lines, nested panes, and random subtrees with positioned nodes. */
function rows(random: () => number, count: number): Spec[] {
  return Array.from({ length: count }, (_, i) => {
    if (i % 17 === 5) {
      return pane(i);
    }
    if (i % 7 === 3) {
      const generated = generate(random, { ...CORPUS_SHAPE, depth: 2 });
      generated.declarations = { ...generated.declarations, 'flex-shrink': '0' };
      return generated;
    }
    return line(i);
  });
}

/** A root, a banner and a box that clips and holds the rows. */
function scrolling(random: () => number, count: number) {
  const spec: Spec = {
    children: [
      { children: [], declarations: { 'flex-shrink': '0' }, text: 'a banner above the list' },
      {
        children: rows(random, count),
        declarations: {
          'flex-direction': 'column',
          'flex-shrink': '0',
          height: '12',
          overflow: 'hidden',
          position: 'relative',
        },
      },
    ],
    declarations: { 'flex-direction': 'column', height: '20', overflow: 'hidden', width: '40' },
  };
  const root = editable(spec);
  const state = new LayoutState();
  layoutTreeInto(root, SIZE, state);
  const [, scroller] = root.children as [Editable, Editable];
  return { root, scroller, state };
}

describe('a scroll offset that changed', () => {
  for (const seed of [3, 5, 8, 13, 21]) {
    it(`should lay out as a layout from nothing does at every offset (seed ${seed})`, () => {
      const random = rng(seed);
      const count = 80;
      const { root, scroller, state } = scrolling(random, count);
      // the panes inside are scrolled too, so what is handed back is moved by two scrolls
      const panes = (scroller.children as Editable[]).filter(
        (child) => child.declarations.overflow === 'hidden'
      );
      expect(panes.length).toBeGreaterThan(0);
      for (const one of panes) {
        one.scroll = { x: 0, y: 3 };
      }
      layoutTreeInto(root, SIZE, state);

      let handed = 0;
      let moved = 0;
      let steps = 0;
      let at = 0;
      for (let step = 0; step < 120; step++) {
        // jumps as well as single rows, back as well as forward, and a column sideways
        at = Math.max(0, Math.min(300, at + Math.floor(random() * 9) - 3));
        const next = { x: Math.floor(random() * 3), y: at };
        if (next.x === (scroller.scroll?.x ?? 0) && next.y === (scroller.scroll?.y ?? 0)) {
          continue;
        }
        scroller.scroll = next;
        const relaid = relayoutTree(state, root, SIZE, new Map([[scroller, false]]), parents(root));
        expect(relaid, `step ${step}`).toBeDefined();
        expect(
          differ(relaid?.result as never, layoutTree(root, SIZE)),
          `step ${step} at ${next.x},${next.y}`
        ).toBeUndefined();
        steps++;
        handed += state.reuse?.count ?? 0;
        for (const child of scroller.children as Editable[]) {
          if (state.reuse?.moved.has(state.resultOf(child) as never)) {
            moved++;
          }
        }
      }
      expect(steps).toBeGreaterThan(30);
      // the work that was skipped, which a layout from nothing does not skip: a row of the
      // column is handed back for every step, instead of being placed again
      expect(handed).toBeGreaterThanOrEqual(steps * (count - 1));
      expect(moved).toBeGreaterThan(0);
    });
  }

  it('should hand back every row a changed offset moved, and place none of them again', () => {
    const { root, scroller, state } = scrolling(rng(2), 60);
    scroller.scroll = { x: 0, y: 7 };
    const relaid = relayoutTree(state, root, SIZE, new Map([[scroller, false]]), parents(root));
    expect(relaid).toBeDefined();
    const results = (scroller.children as Editable[]).map((child) => state.resultOf(child));
    for (const result of results) {
      expect(state.reuse?.reused.has(result as never)).toBe(true);
      expect(state.reuse?.moved.has(result as never)).toBe(true);
    }
    expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
  });

  it('should hand back the neighbours of an edited row moved, and agree with a layout from nothing', () => {
    const { root, scroller, state } = scrolling(rng(4), 60);
    scroller.scroll = { x: 0, y: 9 };
    const row = (scroller.children as Editable[])[11] as Editable;
    const leaf = (row.children as Editable[])[0] as Editable;
    leaf.declarations = { ...leaf.declarations, width: '7' };
    leaf.style = editable({ children: [], declarations: leaf.declarations, text: 'x' }).style;
    const relaid = relayoutTree(
      state,
      root,
      SIZE,
      new Map<Editable, boolean>([
        [scroller, false],
        [leaf, true],
      ]),
      parents(root)
    );
    expect(relaid).toBeDefined();
    expect(differ(relaid?.result as never, layoutTree(root, SIZE))).toBeUndefined();
    // the rows above the edited one were handed back moved (the ones below it stand where its new
    // height puts them, which is a different question to ask them)
    for (const [index, child] of (scroller.children as Editable[]).entries().take(11)) {
      const result = state.resultOf(child) as never;
      expect(state.reuse?.reused.has(result), `row ${index}`).toBe(true);
      expect(state.reuse?.moved.has(result), `row ${index}`).toBe(true);
    }
  });
});

describe('a frame after a scroll offset changed', () => {
  const apps: ReturnType<typeof runApp>[] = [];
  afterEach(async () => {
    for (const app of apps.splice(0)) {
      app.exit();
      await app.exited;
    }
  });

  /** A scrolled column of boxes that hold two texts each, and a pane that scrolls inside it. */
  function content(): { App: () => Element; list: Element } {
    const inner = box(
      { 'flex-direction': 'column', 'flex-shrink': 0, height: 3, overflow: 'hidden' },
      ...Array.from({ length: 9 }, (_, i) => box({ 'flex-shrink': 0 }, text(`pane ${i}`)))
    );
    inner.scrollTo(0, 2);
    const list = box(
      { 'flex-direction': 'column', height: 8, overflow: 'hidden', width: 30 },
      ...Array.from({ length: 60 }, (_, i) =>
        i === 12
          ? inner
          : box(
              { 'flex-direction': 'row', 'flex-shrink': 0 },
              text(`item ${String(i).padStart(2, '0')}`),
              text(` ${'abcdefgh'[i % 8]}`)
            )
      )
    );
    return { App: () => box({ 'flex-direction': 'column' }, list), list };
  }

  /** The screen of a fresh app, laid out from nothing at an offset. */
  async function cold(y: number): Promise<string[]> {
    const { App, list } = content();
    const term = createTestTerminal({ columns: 30, rows: 8 });
    const app = runApp(App, { console: false, detect: false, terminal: term.terminal });
    apps.push(app);
    list.scrollTo(0, y);
    await frame(app);
    return term.viewport;
  }

  it('should draw what a fresh app draws at the same offset', async () => {
    const { App, list } = content();
    const term = createTestTerminal({ columns: 30, rows: 8 });
    const app = runApp(App, { console: false, detect: false, terminal: term.terminal });
    apps.push(app);
    await frame(app);
    const random = rng(9);
    let y = 0;
    const seen = new Set<string>();
    for (let step = 0; step < 40; step++) {
      y = Math.max(0, y + Math.floor(random() * 7) - 2);
      list.scrollTo(0, y);
      await frame(app);
      const screen = term.viewport;
      seen.add(screen.join('\n'));
      expect(screen, `at ${y}`).toEqual(await cold(y));
    }
    // the scroll went somewhere, rather than every frame being the same one
    expect(seen.size).toBeGreaterThan(10);
  });
});
