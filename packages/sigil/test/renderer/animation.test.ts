import { createCanvas } from '../../src/canvas/index.js';
import { rgbChannels } from '../../src/canvas/style.js';
import { ScrollBox } from '../../src/components/scroll-box.js';
import { box, type Element, text } from '../../src/element/index.js';
import { createEffect, render, Show } from '../../src/renderer/index.js';
import { createEffects } from '../../src/signals/index.js';
import { State } from '../../src/signals/index.js';
import { Cascade, DEFAULT_MEDIA, parseStylesheet } from '../../src/style/index.js';
import type { Terminal } from '../../src/terminal/index.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Animation, end to end through the frame loop.
 *
 * The clock is the test's, which is what `RenderOptions.now` is for -- an
 * animation test that waits for wall time is flaky forever. The frame *pacing* is
 * a real `setTimeout` under vitest's fake timers, because what the frame skip
 * claims is about timers rather than about styles: it does not wake up.
 */

/** A backend over a canvas, with a terminal that claims to be one. */
function harness(width = 24, height = 3) {
  const canvas = createCanvas({ height, width });
  let painted = 0;

  const resizeListeners = new Set<(size: { height: number; width: number }) => void>();
  const terminal = {
    closed: false,
    height: 24,
    isTTY: true,
    onResize(fn: (size: { height: number; width: number }) => void) {
      resizeListeners.add(fn);
      return () => resizeListeners.delete(fn);
    },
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
      painted++;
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
    get painted() {
      return painted;
    },
    /** Fires what a terminal fires when it is resized, which republishes the media. */
    notifyResize() {
      for (const fn of resizeListeners) {
        fn({ height: terminal.height, width: terminal.width });
      }
    },
    /**
     * A real resize: the terminal, the canvas that follows it, and the notify.
     *
     * The canvas follows because every real backend's does -- an inline one with no
     * width of its own erases and resizes itself, and a full-screen one is the
     * alternate buffer. Without that the terminal grows while nothing inside the
     * canvas is given a different box, which is the one thing a test about a resize
     * needs to be true.
     */
    resize(w: number, h: number) {
      (terminal as { width: number }).width = w;
      (terminal as { height: number }).height = h;
      canvas.resize(w, h);
      for (const fn of resizeListeners) {
        fn({ height: h, width: w });
      }
    },
    /** What is on the canvas, with blanks as dots so a width is countable. */
    picture() {
      return canvas
        .toString()
        .split('\n')
        .map((row) => row.padEnd(canvas.width, ' ').replaceAll(' ', '.'))
        .join('\n');
    },
    terminal,
  };
}

/**
 * Counts the timers the frame loop set, and whether each was unref'd.
 *
 * The frame skip is a claim about *waking up* rather than about painting: a loop
 * that woke every frame and found nothing changed would paint exactly as often as
 * one that slept through those frames, so counting paints says nothing about it.
 */
function watchTimers() {
  const unreffed: boolean[] = [];
  const real = globalThis.setTimeout;
  const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
    ...args: Parameters<typeof real>
  ) => {
    const handle = real(...args) as ReturnType<typeof real> & { unref?: () => unknown };
    const index = unreffed.push(false) - 1;
    const own = handle.unref;
    if (own) {
      handle.unref = () => {
        unreffed[index] = true;
        return own.call(handle) as never;
      };
    }
    return handle;
  }) as never);

  return {
    get all() {
      return unreffed;
    },
    restore() {
      spy.mockRestore();
    },
    get wakes() {
      return unreffed.length;
    },
  };
}

let effects = createEffects();
beforeEach(() => {
  effects = createEffects();
  vi.useFakeTimers();
  // from zero, and before anything renders: the first frame happens inside
  // `render()` and is what an animation's clock starts at, so a test that moved
  // the system time afterwards would be moving it *backwards* -- which reads as
  // an animation whose delay has not run out and shows nothing at all
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.useRealTimers();
});

/** A cascade whose sheets animate, with motion allowed. */
function sheets(css: string): Cascade {
  return new Cascade([parseStylesheet(css)], { ...DEFAULT_MEDIA, reducedMotion: 'no-preference' });
}

describe('a transition through the frame loop', () => {
  it('should walk the width a cell at a time rather than snapping', () => {
    const h = harness();
    const wide = new State(false);
    const cascade = sheets(`
      box { width: 4; height: 1; background-color: #ff0000; transition: width 300ms linear }
      box.wide { width: 10 }
    `);

    let node: Element;
    const view = render(
      () => {
        node = box({});
        // the class is what the cascade matches on, so this is an ordinary
        // style change with nothing animation-shaped about it
        void wide;
        return node;
      },
      {
        backend: h.backend,
        cascade,
        effects,
        reducedMotion: 'no-preference',
        terminal: h.terminal,
      }
    );

    expect(node!.style.width).toEqual({ type: 'cells', value: 4 });

    node!.addClass('wide');
    const widths: number[] = [];
    for (let at = 0; at <= 300; at += 30) {
      vi.setSystemTime(at);
      view.frame();
      widths.push((node!.style.width as { value: number }).value);
    }

    // every cell between the two, in order, and nothing outside them
    expect(widths[0]).toBe(4);
    expect(widths.at(-1)).toBe(10);
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
    expect(new Set(widths).size).toBeGreaterThan(4);
    expect(Math.max(...widths)).toBe(10);
    view.dispose();
  });

  it('should lay the frame out again, because a geometry property moved a box', () => {
    // the one refinement the recorded architecture needed. "Writes through to
    // paint rather than marking style dirty" is about the *cascade*, which is
    // not re-run here -- but an animated geometry property is in
    // `LAYOUT_PROPERTIES`, so the boxes really do have to be placed again.
    // Asserted on the picture rather than on the style: paint draws a child at
    // the box the arrange pass gave it, so a frame that repainted without
    // laying out would draw the letter exactly where it already was
    const h = harness(12, 2);
    const cascade = sheets(`
      box { padding-left: 0; height: 1; transition: padding-left 300ms linear }
      box.in { padding-left: 6 }
    `);

    let node: Element;
    const view = render(() => (node = box({}, text('x'))), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    expect(h.picture().split('\n')[0]).toBe('x...........');

    node!.addClass('in');
    const columns = new Set<number>();
    for (let at = 0; at <= 300; at += 30) {
      vi.setSystemTime(at);
      view.frame();
      columns.add(h.picture().split('\n')[0].indexOf('x'));
    }

    expect([...columns].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    view.dispose();
  });

  it('should grow a flex-grow transition through its fractions, a box at a time', () => {
    // the factor is a number like any other, so a transition walks it from 0 to 1, and
    // a fraction of one hands out that fraction of the free space (SIG-393). Eleven
    // cells are free beside the one-cell label, so at a quarter, a half and three
    // quarters the box is two, five and eight cells wide -- where any factor above zero used
    // to take the lot at the first frame. That is the SIG-393 rule reached through the frame
    // loop, kept by SIG-775 through the rewritten resolution. Read off where the label
    // lands, which is what a viewer sees
    const h = harness(12, 1);
    const cascade = sheets(`
      box { height: 1 }
      box.grower { flex-grow: 0; transition: flex-grow 400ms linear }
      box.grower.on { flex-grow: 1 }
    `);

    let node: Element;
    const view = render(() => box({}, (node = box({ class: 'grower' })), text('x')), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    expect(h.picture()).toBe('x...........');

    node!.addClass('on');
    const columns: number[] = [];
    for (let at = 0; at <= 400; at += 100) {
      vi.setSystemTime(at);
      view.frame();
      columns.push(h.picture().indexOf('x'));
    }

    expect(columns).toEqual([0, 2, 5, 8, 11]);
    view.dispose();
  });

  it('should say whether anything is in flight', () => {
    const h = harness();
    const cascade = sheets(`
      box { width: 4; transition: width 300ms linear }
      box.wide { width: 10 }
    `);

    let node: Element;
    const view = render(() => (node = box({})), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    expect(view.animating).toBe(false);
    node!.addClass('wide');
    vi.setSystemTime(0);
    view.frame();
    expect(view.animating).toBe(true);

    vi.setSystemTime(400);
    view.frame();
    expect(view.animating).toBe(false);
    view.dispose();
  });

  it('should keep the text measurement cache across a frame that changed nothing', () => {
    // the whole reason the presented style is the same object where nothing
    // quantized differently: the cache is keyed on that object
    const h = harness();
    const cascade = sheets(`
      text { width: 4; transition: width 1000ms linear }
      text.wide { width: 6 }
    `);

    let node: Element;
    const view = render(() => (node = text('ab cd ef')), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    node!.addClass('wide');
    vi.setSystemTime(0);
    view.frame();
    const first = node!.style;
    vi.setSystemTime(20);
    view.frame();
    expect(node!.style).toBe(first);
    view.dispose();
  });
});

describe('the frame skip', () => {
  it('should not wake for a frame that would draw what is already on screen', () => {
    // the measurement the ticket asked for: a 1000ms transition over ten cells
    // has eleven states, and a loop at thirty frames a second would wake thirty
    // times to draw them
    const h = harness(40, 3);
    const cascade = sheets(`
      box { width: 2; height: 1; background-color: #00ff00; transition: width 1000ms linear }
      box.wide { width: 12 }
    `);

    let node: Element;
    const view = render(() => (node = box({})), {
      backend: h.backend,
      cascade,
      effects,
      frameMs: 1000 / 30,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    const before = h.painted;
    vi.setSystemTime(0);
    node!.addClass('wide');
    view.frame();

    // and then the loop drives itself, because `settle()` asks for the next
    // frame when something is still animating
    vi.advanceTimersByTime(1200);

    const frames = h.painted - before;
    expect((node!.style.width as { value: number }).value).toBe(12);
    // eleven cells plus the frame that puts the base back, against the thirty a
    // naive loop would have painted
    expect(frames).toBeLessThanOrEqual(14);
    expect(frames).toBeGreaterThanOrEqual(10);
    expect(view.animating).toBe(false);
    view.dispose();
  });

  it('should set no timer at all once nothing is animating', () => {
    // "nothing dirty means no frame, and no frame means no timer" survives this
    const h = harness();
    const cascade = sheets(`
      box { width: 2; transition: width 100ms linear }
      box.wide { width: 4 }
    `);

    let node: Element;
    const view = render(() => (node = box({})), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    expect(vi.getTimerCount()).toBe(0);

    vi.setSystemTime(0);
    node!.addClass('wide');
    view.frame();
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(500);
    expect(vi.getTimerCount()).toBe(0);
    view.dispose();
  });

  it('should unref its timer, so a finished process is not kept alive by a frame', () => {
    const timers = watchTimers();
    try {
      const h = harness();
      const cascade = sheets(`
        box { width: 2; transition: width 100ms linear }
        box.wide { width: 4 }
      `);

      let node: Element;
      const view = render(() => (node = box({})), {
        backend: h.backend,
        cascade,
        effects,
        reducedMotion: 'no-preference',
        terminal: h.terminal,
      });

      node!.addClass('wide');
      view.frame();

      expect(timers.wakes).toBeGreaterThan(0);
      expect(timers.all.every(Boolean)).toBe(true);
      view.dispose();
    } finally {
      timers.restore();
    }
  });

  it('should wake far fewer times than a loop that paced itself would', () => {
    // the frame skip is about *waking*, which is why this counts timers rather
    // than paints: a loop that woke thirty times a second and found nothing
    // quantized differently would paint exactly as often as this one does
    const timers = watchTimers();
    try {
      const h = harness(40, 3);
      const cascade = sheets(`
        box { width: 2; height: 1; background-color: #00ff00; transition: width 1000ms linear }
        box.wide { width: 12 }
      `);

      let node: Element;
      const view = render(() => (node = box({})), {
        backend: h.backend,
        cascade,
        effects,
        frameMs: 1000 / 30,
        reducedMotion: 'no-preference',
        terminal: h.terminal,
      });

      const before = timers.wakes;
      node!.addClass('wide');
      view.frame();
      vi.advanceTimersByTime(1200);

      const wakes = timers.wakes - before;
      // eleven cells to visit, plus the wake that retires the transition --
      // against the thirty a loop pacing itself at `frameMs` would have taken
      expect(wakes).toBeLessThanOrEqual(14);
      expect((node!.style.width as { value: number }).value).toBe(12);
      view.dispose();
    } finally {
      timers.restore();
    }
  });

  it('should let a keystroke in before an animation deadline it is waiting out', () => {
    // a frame asked for sooner than one already pending replaces it, which is
    // what keeps a key from waiting out the quarter of a second a slow
    // animation's next change is away
    const h = harness(40, 3);
    const cascade = sheets(`
      box { width: 1; height: 1; transition: width 4000ms linear }
      box.wide { width: 3 }
    `);

    let label: Element;
    const text_ = new State('a');
    const view = render(
      () => {
        label = text('');
        createEffect(() => {
          label.setText(text_.get());
        });
        return box({}, label);
      },
      {
        backend: h.backend,
        cascade,
        effects,
        frameMs: 1000 / 30,
        reducedMotion: 'no-preference',
        terminal: h.terminal,
      }
    );

    view.root.addClass('wide');
    view.frame();
    expect(view.animating).toBe(true);

    // the next cell is about 1300ms away, so the pending frame is too
    const painted = h.painted;
    text_.set('b');
    vi.advanceTimersByTime(100);
    expect(h.painted).toBeGreaterThan(painted);
    expect(h.picture()).toContain('b');
    view.dispose();
  });

  it('should stop the loop for an element that left the tree mid-transition', () => {
    // what forgetting an unmounted element buys is not only the leak: a
    // transition still running on a box nobody can see keeps asking for frames,
    // so the loop spins for as long as its duration over nothing at all
    const h = harness();
    const cascade = sheets(`
      .panel { width: 2; transition: width 2000ms linear }
      .panel.wide { width: 12 }
    `);
    const on = new State(true);

    let panel: Element | undefined;
    const view = render(
      () =>
        box(
          {},
          Show({
            children: () => {
              panel = box({ class: 'panel' });
              return panel;
            },
            when: () => on.get(),
          })
        ),
      {
        backend: h.backend,
        cascade,
        effects,
        reducedMotion: 'no-preference',
        terminal: h.terminal,
      }
    );

    panel!.addClass('wide');
    view.frame();
    expect(view.animating).toBe(true);

    on.set(false);
    view.frame();
    expect(panel?.tree).toBeUndefined();
    expect(view.animating).toBe(false);
    // the mutation itself asked for one more frame, which is ordinary; what
    // matters is that nothing asks for another after it
    vi.advanceTimersByTime(200);
    expect(vi.getTimerCount()).toBe(0);
    view.dispose();
  });
});

describe('an animation through the frame loop', () => {
  it('should cycle a stepped keyframe animation', () => {
    const h = harness();
    const cascade = sheets(`
      @keyframes march { from { left: 0 } to { left: 4 } }
      box { height: 1; position: relative; animation: march 400ms steps(4, end) infinite }
    `);

    let node: Element;
    const view = render(() => (node = box({ height: 1, width: 1 })), {
      backend: h.backend,
      cascade,
      effects,
      frameMs: 1000 / 30,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    const seen: number[] = [];
    for (let at = 0; at < 400; at += 20) {
      vi.setSystemTime(at);
      view.frame();
      seen.push((node!.style.left as { value: number }).value ?? 0);
    }

    expect([...new Set(seen)].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    // and it is still going, because it is infinite
    expect(view.animating).toBe(true);
    view.dispose();
  });
});

describe('reduced motion through the frame loop', () => {
  it('should snap where the terminal is not one', () => {
    // a pipe, a file and a CI log have no frames at all, and that is the last
    // term in the chain rather than something an app has to ask for
    const h = harness();
    (h.terminal as { isTTY: boolean }).isTTY = false;
    const cascade = sheets(`
      box { width: 2; transition: width 1000ms linear }
      box.wide { width: 12 }
    `);

    let node: Element;
    const view = render(() => (node = box({})), {
      backend: h.backend,
      cascade,
      effects,
      terminal: h.terminal,
    });

    vi.setSystemTime(0);
    node!.addClass('wide');
    view.frame();
    expect((node!.style.width as { value: number }).value).toBe(12);
    expect(view.animating).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    view.dispose();
  });

  it('should hold no timer for an infinite animation, which has no end state', () => {
    // the defect the review found, at the layer where it costs something: the
    // animation stayed `active`, so `settle()` asked for another frame every
    // time and the loop woke every two seconds for the life of the process.
    // A non-TTY is the plainest route to `reduce`, and a non-TTY is a CI log --
    // which is the case the requirement was written for
    const h = harness();
    (h.terminal as { isTTY: boolean }).isTTY = false;
    const cascade = sheets(`
      @keyframes march { from { left: 0 } to { left: 4 } }
      box { height: 1; position: relative; animation: march 400ms steps(4, end) infinite }
    `);

    const view = render(() => box({ height: 1, width: 1 }), {
      backend: h.backend,
      cascade,
      effects,
      frameMs: 1000 / 30,
      terminal: h.terminal,
    });

    expect(view.animating).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    // and it stays that way: a loop that woke would wake inside this
    vi.advanceTimersByTime(10_000);
    expect(view.animating).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    view.dispose();
  });

  it('should hold no timer for a finite animation it collapsed either', () => {
    // the same root one step less obvious: the end state reached the screen on
    // the first frame while the animation stayed `active` until the wall clock
    // passed its declared duration -- ten seconds of waking up, here
    const h = harness();
    (h.terminal as { isTTY: boolean }).isTTY = false;
    const cascade = sheets(`
      @keyframes slide { from { left: 0 } to { left: 6 } }
      box {
        height: 1;
        left: 0;
        position: relative;
        animation: slide 10000ms linear 0s 1 normal forwards;
      }
    `);

    let node: Element;
    const view = render(() => (node = box({ height: 1, width: 1 })), {
      backend: h.backend,
      cascade,
      effects,
      frameMs: 1000 / 30,
      terminal: h.terminal,
    });

    // collapsed to the state it would have ended on, which is what the ticket
    // asked for rather than a frame per tick
    expect((node!.style.left as { value: number }).value).toBe(6);
    expect(view.animating).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    view.dispose();
  });

  it('should stop an animation the preference starts refusing', () => {
    // whether an animation runs is a media query's answer, so it is published
    // the way a resize is -- `publishMedia()` tells the animator as well as the
    // restyler, or a refused animation goes on asking for frames
    const h = harness();
    const cascade = sheets(`
      @keyframes march { from { left: 0 } to { left: 4 } }
      box { height: 1; position: relative; animation: march 400ms steps(4, end) infinite }
    `);

    const view = render(() => box({ height: 1, width: 1 }), {
      backend: h.backend,
      cascade,
      effects,
      frameMs: 1000 / 30,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    expect(view.animating).toBe(true);

    // the environment is the live source under an app that named nothing, so a
    // resize re-reads it -- which is the one way this moves under a real app
    const before = process.env.SIGIL_REDUCED_MOTION;
    try {
      process.env.SIGIL_REDUCED_MOTION = '1';
      const motionless = render(() => box({ height: 1, width: 1 }), {
        backend: h.backend,
        cascade,
        effects: createEffects(),
        frameMs: 1000 / 30,
        terminal: h.terminal,
      });
      expect(motionless.animating).toBe(false);
      motionless.dispose();
    } finally {
      if (before === undefined) {
        delete process.env.SIGIL_REDUCED_MOTION;
      } else {
        process.env.SIGIL_REDUCED_MOTION = before;
      }
    }

    view.dispose();
  });

  it('should stop a running animation when the terminal stops being one', () => {
    // the published half of it, and the one route by which this really moves
    // under a running app: the terminal's own stream going away. `publishMedia()`
    // tells the animator as well as the restyler, or the refused animation goes
    // on asking for a frame every two seconds for the life of the process
    const h = harness();
    const cascade = sheets(`
      @keyframes march { from { left: 0 } to { left: 4 } }
      box { height: 1; position: relative; animation: march 400ms steps(4, end) infinite }
    `);

    const view = render(() => box({ height: 1, width: 1 }), {
      backend: h.backend,
      cascade,
      effects,
      frameMs: 1000 / 30,
      terminal: h.terminal,
    });

    expect(view.animating).toBe(true);

    (h.terminal as { isTTY: boolean }).isTTY = false;
    h.notifyResize();
    view.frame();

    expect(view.animating).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(view.animating).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    view.dispose();
  });

  it('should let an app say so over a terminal that is one', () => {
    const h = harness();
    const cascade = sheets(`
      box { width: 2; transition: width 1000ms linear }
      box.wide { width: 12 }
    `);

    let node: Element;
    const view = render(() => (node = box({})), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'reduce',
      terminal: h.terminal,
    });

    vi.setSystemTime(0);
    node!.addClass('wide');
    view.frame();
    expect((node!.style.width as { value: number }).value).toBe(12);
    expect(view.animating).toBe(false);
    view.dispose();
  });
});

describe('an animation on a frame that rebuilt a windowed list', () => {
  it('should start an animation on a row the resize revealed', () => {
    // a row that first exists because an `onResize` handler built it is in the
    // **second** settle's `paint` and in no other -- the next frame has no mark for
    // it, since it now has a cached style and nothing touched it -- so a frame that
    // discarded that `Update` never showed it to the animator at all. Measured as
    // exactly that: `animation` on a row a resize revealed never started, while the
    // same row revealed by a wheel notch did, because `scrollTo()` runs the handler
    // before the frame. Found by review
    const h = harness(14, 6);
    const cascade = sheets(`
      @keyframes grow { from { padding-left: 0 } to { padding-left: 6 } }
      box.row { animation: grow 1s linear infinite }
    `);

    const rows: Element[] = [];
    const view = render(
      () =>
        ScrollBox({
          props: { 'flex-grow': 1, 'min-height': 0 },
          rows: {
            count: 500,
            height: 1,
            row: (i) => {
              const made = box({ class: 'row' }, text(`r${i}`));
              rows.push(made);
              return made;
            },
          },
        }),
      {
        backend: h.backend,
        cascade,
        effects,
        reducedMotion: 'no-preference',
        terminal: h.terminal,
      }
    );

    vi.setSystemTime(0);
    view.frame();
    const first = rows.length;
    expect(first, 'the first frame built the window').toBeGreaterThan(0);

    // a resize reveals rows nothing has ever shown the animator
    h.resize(14, 20);
    vi.setSystemTime(0);
    view.frame();
    const revealed = rows.at(-1);
    expect(rows.length, 'the resize built more rows').toBeGreaterThan(first);

    // half way through the keyframe, the padding is part way between its ends
    vi.setSystemTime(500);
    view.frame();
    const padding = (revealed?.style.paddingLeft as number | undefined) ?? 0;
    expect(padding, 'the row the resize revealed never animated').toBeGreaterThan(0);
    expect(padding).toBeLessThan(6);
    view.dispose();
  });

  it('should not move a running animation on a frame that re-windowed', () => {
    // a frame that re-windows settles **twice** at one `now`, and the second settle
    // writes the base style over every element the restyler has a cached one for.
    // So two things have to hold or an animation jumps on every such frame:
    // `tick()` at an unchanged `now` has to answer the same overrides, and
    // `present()` has to put them back. What this element is *not* is observed
    // twice -- its style did not change, so `difference()` keeps it out of the
    // second settle's `paint` -- which is the correction a review round made to the
    // claim this test was first written for
    const h = harness(14, 12);
    const cascade = sheets(`
      @keyframes grow { from { padding-left: 0 } to { padding-left: 6 } }
      box.pulse { animation: grow 1000ms linear infinite }
    `);

    let pulse: Element;
    const view = render(
      () => {
        pulse = box({ class: 'pulse' }, text('p'));
        return box(
          { 'flex-direction': 'column' },
          pulse,
          ScrollBox({
            props: { 'flex-grow': 1, 'min-height': 0 },
            rows: { count: 500, height: 1, row: (i) => text(`r${i}`) },
          })
        );
      },
      {
        backend: h.backend,
        cascade,
        effects,
        reducedMotion: 'no-preference',
        terminal: h.terminal,
      }
    );

    vi.setSystemTime(0);
    view.frame();
    vi.setSystemTime(900);
    view.frame();
    const late = (pulse!.style.paddingLeft as number | undefined) ?? 0;
    expect(late, 'nine tenths through the cycle').toBeGreaterThan(4);

    // and now a frame that re-windows, at the same moment: a restart would put the
    // padding back at the start of the cycle
    h.resize(14, 30);
    view.frame();
    expect(pulse!.style.paddingLeft, 'the animation restarted').toBe(late);
    view.dispose();
  });

  it('should keep the presented style the second settle would have written over', () => {
    // the two halves of a frame meeting: `settleResized()` restyles what a resize
    // handler built, and `settleStyles()` writes the **base** style onto every
    // element it has a cached one for -- animating ones included. So without
    // putting the presented styles back, a frame that re-windowed drew every
    // animation at its base value and, worse, laid it out there: an animated
    // geometry property is in `LAYOUT_PROPERTIES`, so a width easing from four to
    // twelve is placed at four for that frame. Asserted on the **box** as well as
    // on the style, because that is what says the layout used it and not only the
    // paint -- a picture cannot, since a box with a background and no characters
    // draws blanks either way
    const h = harness(14, 12);
    const cascade = sheets(`
      box.bar { width: 4; height: 1; background-color: #ff0000; transition: width 300ms linear }
      box.bar.wide { width: 12 }
    `);

    let bar: Element;
    let host: Element;
    const view = render(
      () => {
        bar = box({ class: 'bar' });
        host = ScrollBox({
          props: { 'flex-grow': 1, 'min-height': 0 },
          rows: { count: 500, height: 1, row: (i) => text(`r${i}`) },
        });
        return box({ 'flex-direction': 'column' }, bar, host);
      },
      {
        backend: h.backend,
        cascade,
        effects,
        reducedMotion: 'no-preference',
        terminal: h.terminal,
      }
    );

    vi.setSystemTime(0);
    bar!.addClass('wide');
    view.frame();
    // part way through, so the presented width is neither end
    vi.setSystemTime(150);
    view.frame();
    const easing = (bar!.style.width as { value: number }).value;
    expect(easing).toBeGreaterThan(4);
    expect(easing).toBeLessThan(12);
    expect(bar!.box?.width, 'the layout used the eased width').toBe(easing);

    // and now a frame that re-windows as well: the viewport gained rows, which is
    // what makes `settleResized()` run a pass
    h.resize(14, 30);
    vi.setSystemTime(180);
    view.frame();

    const after = (bar!.style.width as { value: number }).value;
    expect(after, 'the presented width was replaced by its base').toBeGreaterThan(4);
    expect(after).toBeLessThan(12);
    // the **box** is what says the layout used it rather than only the paint: a bar
    // laid out at its base width would be four cells wide whatever its style said
    expect(bar!.box?.width, 'the layout used the base width').toBe(after);
    view.dispose();
  });
});

describe('a sheet swapped under an animation', () => {
  /** A cascade of the app's layout and, apart from it, a theme to swap. */
  function swappable(theme: string, layout = '') {
    const sheet = parseStylesheet(theme, { origin: 'theme' });
    const cascade = new Cascade([sheet, ...(layout ? [parseStylesheet(layout)] : [])], {
      ...DEFAULT_MEDIA,
      reducedMotion: 'no-preference',
    });
    return { cascade, sheet };
  }

  const widthOf = (node: Element) => (node.style.width as { value: number }).value;

  it('should ease on from where a transition was when the sheet that sets its target is replaced', () => {
    // verified rather than assumed: the swap is a restyle, so the animator is
    // shown a new base for an element it is already easing, and an interrupted
    // transition animates from the value on screen -- not from the old target,
    // and not from the declared start
    const h = harness();
    const { cascade, sheet } = swappable(
      'box { width: 4 } box.wide { width: 10 }',
      'box { height: 1; transition: width 300ms linear }'
    );

    let node: Element;
    const view = render(() => (node = box({})), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    node!.addClass('wide');
    vi.setSystemTime(0);
    view.frame();
    vi.setSystemTime(150);
    view.frame();
    const midway = widthOf(node!);
    expect(midway).toBeGreaterThan(4);
    expect(midway).toBeLessThan(10);

    cascade.replace(
      sheet,
      parseStylesheet('box { width: 4 } box.wide { width: 20 }', { origin: 'theme' })
    );
    const walked: number[] = [midway];
    for (let at = 150; at <= 450; at += 30) {
      vi.setSystemTime(at);
      view.frame();
      walked.push(widthOf(node!));
    }

    // no jump to the new target and none back to the start: a monotone walk from
    // where it was, to the new end
    expect(walked).toEqual([...walked].sort((a, b) => a - b));
    expect(walked.every((width) => width >= midway)).toBe(true);
    expect(walked.at(-1)).toBe(20);
    expect(new Set(walked).size).toBeGreaterThan(4);
    view.dispose();
  });

  it('should cancel a transition when the sheet that declared it goes', () => {
    // the declaration is the theme's, so removing the theme removes the
    // transition with it -- and a transition still easing on a rule nobody
    // declares any more is one with no live writer
    const h = harness();
    const { cascade, sheet } = swappable(
      'box { width: 4; height: 1; transition: width 300ms linear } box.wide { width: 10 }'
    );

    let node: Element;
    const view = render(() => (node = box({})), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    node!.addClass('wide');
    vi.setSystemTime(0);
    view.frame();
    vi.setSystemTime(100);
    view.frame();
    expect(view.animating).toBe(true);
    expect(widthOf(node!)).toBeLessThan(10);

    cascade.replace(
      sheet,
      parseStylesheet('box { width: 4; height: 1 } box.wide { width: 10 }', { origin: 'theme' })
    );
    vi.setSystemTime(130);
    view.frame();
    expect(widthOf(node!)).toBe(10);
    expect(view.animating).toBe(false);
    view.dispose();
  });

  it('should take up keyframes a swap rewrote under the name the element already used', () => {
    // nothing about the element's resolved style changes here -- same
    // `animation`, same everything -- so the restyle reports nothing for the
    // animator to observe. Only the stops moved
    const h = harness();
    const layout = 'box { height: 1; position: relative; animation: slide 100ms linear forwards }';
    const { cascade, sheet } = swappable(
      '@keyframes slide { from { left: 0 } to { left: 10 } }',
      layout
    );

    let node: Element;
    const view = render(() => (node = box({ height: 1, width: 1 })), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    vi.setSystemTime(0);
    view.frame();
    vi.setSystemTime(50);
    view.frame();
    expect((node!.style.left as { value: number }).value).toBe(5);

    cascade.replace(
      sheet,
      parseStylesheet('@keyframes slide { from { left: 0 } to { left: 100 } }', { origin: 'theme' })
    );
    vi.setSystemTime(50);
    view.frame();
    expect((node!.style.left as { value: number }).value).toBe(50);
    view.dispose();
  });

  it('should not replay a finished animation when the theme that declares it goes and comes back', () => {
    // `setTheme(A)`, `setTheme(undefined)`, `setTheme(A)`: the @keyframes is missing
    // for a frame in the middle, and a name that resolves to nothing used to take
    // the animation's `ran` record with it
    const h = harness();
    const layout = 'box { height: 1; position: relative; animation: slide 100ms linear forwards }';
    const { cascade, sheet } = swappable('@keyframes slide { to { left: 10 } }', layout);

    let node: Element;
    const view = render(() => (node = box({ height: 1, width: 1 })), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });
    const left = () => (node!.style.left as { value?: number }).value;

    vi.setSystemTime(0);
    view.frame();
    vi.setSystemTime(300);
    view.frame();
    expect(left()).toBe(10);

    cascade.remove(sheet);
    vi.setSystemTime(310);
    view.frame();
    expect(left()).toBeUndefined();
    expect(view.animating).toBe(false);

    cascade.add(sheet);
    vi.setSystemTime(320);
    view.frame();
    expect(left()).toBe(10);
    expect(view.animating).toBe(false);
    vi.setSystemTime(330);
    view.frame();
    expect(left()).toBe(10);
    view.dispose();
  });

  it('should recompute the fill of a finished animation when its keyframes are swapped', () => {
    const h = harness();
    const layout = 'box { height: 1; position: relative; animation: slide 100ms linear forwards }';
    const { cascade, sheet } = swappable('@keyframes slide { to { left: 10 } }', layout);

    let node: Element;
    const view = render(() => (node = box({ height: 1, width: 1 })), {
      backend: h.backend,
      cascade,
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    vi.setSystemTime(0);
    view.frame();
    vi.setSystemTime(300);
    view.frame();
    expect((node!.style.left as { value: number }).value).toBe(10);
    expect(view.animating).toBe(false);

    cascade.replace(
      sheet,
      parseStylesheet('@keyframes slide { to { left: 3 } }', { origin: 'theme' })
    );
    vi.setSystemTime(300);
    view.frame();
    expect((node!.style.left as { value: number }).value).toBe(3);
    // held, not restarted
    expect(view.animating).toBe(false);
    view.dispose();
  });
});

describe('a color transition across a change of color scheme', () => {
  // the scheme is a media query's answer and `setColorScheme()` publishes it the way
  // a resize does, so a `transition: color` has to walk from the old scheme's color
  // to the new one's rather than snapping -- nothing said so until this
  //
  // this one pins the *computed* style only: the box's text child is painted in the
  // target color from the first frame (an animated value is presented, not
  // inherited), so what reaches the screen is pinned by the painted-cell test below
  it('should walk the color between the two schemes rather than snapping', () => {
    const h = harness();
    const cascade = sheets(`
      box { height: 1; color: #000000; transition: color 300ms linear }
      @media (prefers-color-scheme: light) { box { color: #ffffff } }
    `);

    let node: Element;
    const view = render(
      () => {
        node = box({}, text('x'));
        return node;
      },
      {
        backend: h.backend,
        cascade,
        colorLevel: 3,
        colorScheme: 'dark',
        effects,
        reducedMotion: 'no-preference',
        terminal: h.terminal,
      }
    );

    const channel = (): number => {
      const channels = rgbChannels(node!.style.color as number);
      expect(channels, 'the color is not a 24-bit one').toBeDefined();
      return channels![0];
    };
    expect(channel()).toBe(0);

    view.setColorScheme('light');
    const reds: number[] = [];
    for (let at = 0; at <= 300; at += 50) {
      vi.setSystemTime(at);
      view.frame();
      reds.push(channel());
    }

    // dark's color first, light's last, and frames between that are neither
    expect(reds[0]).toBe(0);
    expect(reds.at(-1)).toBe(255);
    expect(
      reds.some((r) => r > 0 && r < 255),
      `no intermediate frame: ${reds.join(', ')}`
    ).toBe(true);
    expect(reds).toEqual([...reds].sort((a, b) => a - b));
    expect(new Set(reds).size).toBeGreaterThan(3);

    // and it is a transition that ends: nothing is left asking for frames
    expect(view.animating).toBe(false);
    view.dispose();
  });

  // `node.style` is what the cascade computed; the screen is what `paint()` drew. A
  // frame that computed the mixed color and never marked the element for paint
  // would leave the old color on the canvas until the transition ended, and the
  // test above would read the right style the whole way
  it('should paint the mixed color on the canvas mid-transition, not only compute it', () => {
    const h = harness();
    // the rule is on the `text` itself: an animated value is presented rather than
    // inherited (see "Transitions and keyframe animations" in `src/style`), so a
    // `box` that transitions does not drag the text it holds along with it
    const cascade = sheets(`
      text { color: #000000; transition: color 300ms linear }
      @media (prefers-color-scheme: light) { text { color: #ffffff } }
    `);

    const view = render(() => text('x'), {
      backend: h.backend,
      cascade,
      colorLevel: 3,
      colorScheme: 'dark',
      effects,
      reducedMotion: 'no-preference',
      terminal: h.terminal,
    });

    /** The red channel of the foreground the first cell was *painted* in. */
    const painted = (): number => {
      const { canvas } = h;
      // the harness's `present()` is a no-op, so present here: `snapshot()` is the
      // frame last presented and the only grid that can say what its indices mean
      canvas.present();
      const shot = canvas.snapshot();
      expect(shot.charAt(0, 0), 'the glyph is not on the canvas').toBe('x');
      const fg = shot.cellStyle(0, 0)?.fg;
      expect(fg, 'the cell has no style').toBeDefined();
      const channels = rgbChannels(fg!);
      expect(channels, 'the painted color is not a 24-bit one').toBeDefined();
      return channels![0];
    };

    vi.setSystemTime(0);
    view.frame();
    expect(painted()).toBe(0);

    view.setColorScheme('light');
    vi.setSystemTime(0);
    view.frame();
    const start = painted();
    expect(start).toBe(0);

    // the middle of the transition: neither scheme's color, and the canvas is not
    // allowed to still be showing the one it started on
    vi.setSystemTime(150);
    view.frame();
    const middle = painted();
    // halfway through a linear 300ms, mixed in Oklab rather than in sRGB channels
    // -- which is why black to white is 99 here and not 128 (measured). A range
    // rather than the number, so a rounding change does not fail it, but narrow
    // enough that a jump to the end color, or a stall at the start, does
    expect(
      middle,
      `mid-transition frame painted ${middle}, the start was ${start}`
    ).toBeGreaterThan(94);
    expect(middle).toBeLessThan(104);

    // and it lands on the new scheme's color on the canvas as well
    vi.setSystemTime(300);
    view.frame();
    expect(painted()).toBe(255);
    view.dispose();
  });
});
