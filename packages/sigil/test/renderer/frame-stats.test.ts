import type { CanvasStats } from '../../src/canvas/index.js';
import { box, type Element, text } from '../../src/element/index.js';
import {
  createFrameStats,
  type FrameRecord,
  type FrameStatsRecorder,
} from '../../src/renderer/frame-stats.js';
import { describe, expect, it } from 'vitest';

/**
 * What the last frame did and what it leaves out, on its own.
 *
 * No renderer, no canvas and no layout -- a tree of elements nobody laid out, a
 * set of what moved that the test writes, and a canvas that is four numbers
 * (SIG-788). The renderer half, where a debug pane excludes itself from what it
 * reports about a real frame, stays in `debug-overlay.test.ts`, which is the proof
 * the move changed nothing.
 */

/** The tree under test: a root, two columns, and a row inside the second. */
function tree() {
  const row = text('row');
  const first = box({}, text('first'));
  const second = box({}, row);
  const root = box({}, first, second);
  return { first, root, row, second };
}

interface Built {
  /** Calls to `canvasStats()`, which a frame that is not gathering never makes. */
  asked: number;
  canvas: CanvasStats;
  clock: number;
  recorder: FrameStatsRecorder;
}

/** A recorder over a tree and a canvas the test can move. */
function build(root: Element, gather = true): Built {
  const built = {
    asked: 0,
    canvas: { bytes: 120, cells: 30, styles: 4, sweeps: 1 },
    clock: 50,
  } as Built;
  built.recorder = createFrameStats({
    canvasStats: () => {
      built.asked++;
      return built.canvas;
    },
    clock: () => built.clock,
    gather,
    root: () => root,
  });
  return built;
}

/** What a frame hands over, with the settle's sets. */
function frame(overrides: Partial<FrameRecord> = {}): FrameRecord {
  return {
    at: 10,
    laidOut: true,
    painted: true,
    update: { layout: new Set(), paint: new Set(), restyled: 0 },
    worked: 40,
    ...overrides,
  };
}

describe('recording', () => {
  it('should have nothing before a frame has been recorded', () => {
    const t = tree();
    expect(build(t.root).recorder.current).toBeUndefined();
  });

  it('should record what the frame did, measured from after the observers', () => {
    const t = tree();
    const b = build(t.root);
    b.recorder.record(
      frame({
        update: { layout: new Set([t.first]), paint: new Set([t.first, t.row]), restyled: 7 },
      })
    );
    expect(b.recorder.current).toEqual({
      at: 10,
      bytes: 120,
      cells: 30,
      changed: 2,
      // the clock at the end, less where the work began
      duration: 10,
      elements: 5,
      frame: 1,
      laidOut: true,
      painted: true,
      resolved: 7,
      styles: 4,
      sweeps: 1,
    });
  });

  it('should count frames from the first', () => {
    const t = tree();
    const b = build(t.root);
    b.recorder.record(frame());
    b.recorder.record(frame());
    b.recorder.record(frame());
    expect(b.recorder.current?.frame).toBe(3);
  });

  it('should count an element that only the layout moved', () => {
    const t = tree();
    const b = build(t.root);
    b.recorder.record(
      frame({ update: { layout: new Set([t.first]), paint: new Set([t.row]), restyled: 0 } })
    );
    expect(b.recorder.current?.changed).toBe(2);
    b.recorder.record(
      frame({ update: { layout: new Set([t.second]), paint: new Set(), restyled: 0 } })
    );
    expect(b.recorder.current?.changed, 'a layout-only move was not counted').toBe(1);
  });

  it('should report zero bytes and cells for a frame that painted nothing', () => {
    // the canvas's numbers describe its last present(), which for a quiet frame is
    // some earlier frame's -- so reading them through would call every quiet frame
    // as costly as the last busy one
    const t = tree();
    const b = build(t.root);
    b.recorder.record(frame({ laidOut: false, painted: false }));
    expect(b.recorder.current).toMatchObject({
      bytes: 0,
      cells: 0,
      painted: false,
      // and the style table is the canvas's own, whatever the frame did
      styles: 4,
      sweeps: 1,
    });
  });

  it('should count a moved element once even when it is in both sets', () => {
    const t = tree();
    const b = build(t.root);
    const both = new Set([t.first]);
    b.recorder.record(frame({ update: { layout: both, paint: both, restyled: 1 } }));
    expect(b.recorder.current?.changed).toBe(1);
  });

  it('should ask the canvas nothing, and walk nothing, when it was not asked to gather', () => {
    const t = tree();
    const b = build(t.root, false);
    b.recorder.record(frame());
    expect(b.recorder.current).toBeUndefined();
    expect(b.asked).toBe(0);
  });
});

describe('excluding', () => {
  it('should leave an excluded subtree out of both counts, descendants included', () => {
    const t = tree();
    const b = build(t.root);
    b.recorder.exclude(t.second);
    b.recorder.record(
      frame({ update: { layout: new Set(), paint: new Set([t.first, t.row]), restyled: 0 } })
    );
    // root, first and first's text: second, and the row inside it, are not there
    expect(b.recorder.current).toMatchObject({ changed: 1, elements: 3 });
  });

  it('should put a subtree back when the unsubscribe is called', () => {
    const t = tree();
    const b = build(t.root);
    const off = b.recorder.exclude(t.second);
    off();
    b.recorder.record(frame());
    expect(b.recorder.current?.elements).toBe(5);
  });

  it('should let an unsubscribe be called twice, and after a clear', () => {
    const t = tree();
    const b = build(t.root);
    const off = b.recorder.exclude(t.second);
    b.recorder.clear();
    expect(() => {
      off();
      off();
    }).not.toThrow();
  });

  it('should forget every exclusion on clear', () => {
    const t = tree();
    const b = build(t.root);
    b.recorder.exclude(t.first);
    b.recorder.exclude(t.second);
    b.recorder.clear();
    b.recorder.record(frame());
    expect(b.recorder.current?.elements).toBe(5);
  });

  it('should read the root when it records and not when it was built', () => {
    const t = tree();
    let root: Element = t.first;
    const recorder = createFrameStats({
      canvasStats: () => ({ bytes: 0, cells: 0, styles: 0, sweeps: 0 }),
      clock: () => 0,
      gather: true,
      root: () => root,
    });
    root = t.root;
    recorder.record(frame());
    expect(recorder.current?.elements).toBe(5);
  });
});
