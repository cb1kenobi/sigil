import * as mount from '../../src/components/mount.js';
import { mountLive } from '../../src/components/mount.js';
import {
  clampProgress,
  createProgress,
  type ProgressOptions,
  progressState,
  progressTotal,
  progressView,
  renderBar,
  resolveBarWidth,
  trackProgress,
} from '../../src/components/progress.js';
import { box, type Element, text } from '../../src/element/index.js';
import { type OutputStream, createTerminal, type InputStream } from '../../src/terminal/index.js';
import { generate, CORPUS_SHAPE, randomText, rng, type Spec } from '../layout/random.js';
import { createInput, createStream, screenSetup } from './helpers.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The frames a progress bar and an edited text do not draw (SIG-1338).
 *
 * Two shortcuts decide that a frame has nothing to say: a bar whose label, cells,
 * percentage and rate are what the last frame drew does not ask for one, and a text
 * edited to the same measurements at every width it was laid out at is a paint and
 * not a layout. Neither may change a byte, and the claim is held to the thing it
 * replaced rather than to a picture: the same updates, with a frame after every one
 * and a layout after every edit, written to a terminal that keeps what it was given.
 */

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.useRealTimers();
});

/** A terminal that draws in colour, over a stream that keeps every byte. */
function rig(isTTY: boolean) {
  const stdout = createStream({ columns: 60, isTTY });
  const stdin = createInput({ isTTY });
  const terminal = createTerminal({
    colorLevel: 3,
    env: {},
    isTTY,
    proc: { listenerCount: () => 0, on: () => {}, removeListener: () => {} },
    stderr: stdout as unknown as OutputStream,
    stdin: stdin as unknown as InputStream,
    stdout: stdout as unknown as OutputStream,
  });
  return { stdout, terminal };
}

/** What a caller does to a bar. */
type Op =
  | { kind: 'current'; value: number }
  | { kind: 'done'; final?: string }
  | { kind: 'text'; value: string }
  | { kind: 'tick'; by?: number }
  | { kind: 'total'; value: number }
  | { kind: 'wait'; ms: number };

/** A seeded run of operations, over a total, with the odd value a caller could pass. */
function operations(seed: number, total: number): Op[] {
  const random = rng(seed);
  const labels = ['', 'Download', 'Install', 'a longer label than the rest, for the width'];
  const odd = [Number.NaN, Infinity, -5, total * 2, 0, total];
  const ops: Op[] = [];
  for (let i = 0; i < 70; i++) {
    const roll = random();
    if (roll < 0.45) {
      // mostly small forward steps, which is what a bar is driven by
      ops.push({ kind: 'current', value: Math.round(((i + random()) / 70) * total * 100) / 100 });
    } else if (roll < 0.55) {
      ops.push({ kind: 'current', value: odd[Math.floor(random() * odd.length)] as number });
    } else if (roll < 0.7) {
      ops.push({ by: random() < 0.5 ? undefined : Math.floor(random() * 3), kind: 'tick' });
    } else if (roll < 0.8) {
      ops.push({ kind: 'text', value: labels[Math.floor(random() * labels.length)] as string });
    } else if (roll < 0.86) {
      ops.push({ kind: 'total', value: Math.max(1, Math.floor(random() * total * 2)) });
    } else if (roll < 0.97) {
      // a timer a frame was waiting on, which is the other way a frame arrives
      ops.push({ kind: 'wait', ms: 50 });
    } else {
      ops.push({ final: random() < 0.5 ? 'Finished' : undefined, kind: 'done' });
    }
  }
  return ops;
}

/** What the bar did before it skipped a frame that draws what is on screen: a frame per update. */
function everyFrame(ops: Op[], opts: ProgressOptions, isTTY: boolean, clock: { now: number }) {
  const h = rig(isTTY);
  const filled = opts.filled ?? '█';
  const empty = opts.empty ?? '░';
  const step = Math.max(1, Math.round(opts.step ?? 10));
  const state = progressState(opts.text ?? '', progressTotal(opts.total, 100));
  const terminal = h.terminal;
  const track = trackProgress(state, { ...opts, now: () => clock.now });
  const mounted = mountLive(
    (level) =>
      progressView(state, {
        barWidth: () => resolveBarWidth(opts.barWidth, terminal),
        empty,
        filled,
        live: level === 'live',
        step: opts.step === undefined ? 10 : step,
      }),
    { terminal }
  );
  let finished = false;
  const move = (value: number): void => {
    state.current.set(clampProgress(value, state.total.get()));
    track.update();
    mounted.frame();
  };
  for (const op of ops) {
    clock.now += 40;
    if (finished && op.kind !== 'wait') {
      continue;
    }
    switch (op.kind) {
      case 'current': {
        move(op.value);
        break;
      }
      case 'tick': {
        move(state.current.get() + (op.by ?? 1));
        break;
      }
      case 'text': {
        state.label.set(op.value);
        mounted.frame();
        break;
      }
      case 'total': {
        state.total.set(progressTotal(op.value, 1));
        state.current.set(clampProgress(state.current.get(), state.total.get()));
        track.update();
        mounted.frame();
        break;
      }
      case 'wait': {
        vi.advanceTimersByTime(op.ms);
        break;
      }
      case 'done': {
        if (op.final !== undefined) {
          state.label.set(op.final);
        }
        state.current.set(state.total.get());
        track.update();
        mounted.frame();
        mounted.done();
        finished = true;
        break;
      }
    }
  }
  if (!finished) {
    mounted.done();
  }
  vi.advanceTimersByTime(1000);
  return h.stdout.output;
}

/** What the bar does now, driven the way its caller drives it. */
function asBuilt(ops: Op[], opts: ProgressOptions, isTTY: boolean, clock: { now: number }) {
  const h = rig(isTTY);
  const bar = createProgress({ ...opts, now: () => clock.now, terminal: h.terminal });
  let finished = false;
  for (const op of ops) {
    clock.now += 40;
    if (finished && op.kind !== 'wait') {
      continue;
    }
    switch (op.kind) {
      case 'current': {
        bar.current = op.value;
        break;
      }
      case 'tick': {
        bar.tick(op.by);
        break;
      }
      case 'text': {
        bar.text = op.value;
        break;
      }
      case 'total': {
        bar.total = op.value;
        break;
      }
      case 'wait': {
        vi.advanceTimersByTime(op.ms);
        break;
      }
      case 'done': {
        bar.done(op.final);
        finished = true;
        break;
      }
    }
  }
  if (!finished) {
    bar.done();
  }
  vi.advanceTimersByTime(1000);
  return h.stdout.output;
}

describe('a progress bar updated more often than it changes', () => {
  const variants: [string, ProgressOptions][] = [
    ['the defaults', { text: 'Download', total: 200 }],
    ['every percent', { barWidth: 10, step: 1, text: 'Install', total: 1000 }],
    ['a coarse step', { barWidth: 40, step: 30, text: 'Install', total: 90 }],
    ['wide characters', { barWidth: 12, empty: '·', filled: '🙂', text: 'wide', total: 50 }],
    ['a rate and a time', { barWidth: 20, eta: true, rate: true, total: 300, unit: 'files' }],
    ['no label', { barWidth: 8, total: 7 }],
  ];

  for (const [name, opts] of variants) {
    for (const isTTY of [true, false]) {
      it(`should write what a frame per update wrote, over ${name} on ${isTTY ? 'a terminal' : 'a pipe'}`, () => {
        let compared = 0;
        for (const seed of [1, 2, 3, 4, 5, 6]) {
          const ops = operations(seed, opts.total ?? 100);
          const before = everyFrame(ops, opts, isTTY, { now: 0 });
          const after = asBuilt(ops, opts, isTTY, { now: 0 });
          expect(after, `seed ${seed}`).toBe(before);
          compared += before.length;
        }
        expect(compared).toBeGreaterThan(0);
      });
    }
  }

  it('should ask for far fewer frames than it was given updates', () => {
    const real = mount.mountLive;
    let frames = 0;
    vi.spyOn(mount, 'mountLive').mockImplementation((build, opts) => {
      const mounted = real(build, opts);
      const frame = mounted.frame.bind(mounted);
      return Object.assign(Object.create(mounted) as typeof mounted, {
        frame() {
          frames++;
          frame();
        },
      });
    });
    const h = rig(true);
    const bar = createProgress({ barWidth: 40, terminal: h.terminal, total: 1000 });
    const built = frames;
    for (let i = 1; i <= 1000; i++) {
      bar.current = i;
    }
    // forty cells and a hundred percents are a hundred and some different frames, where
    // a thousand updates is a thousand
    expect(frames - built).toBeGreaterThan(100);
    expect(frames - built).toBeLessThan(200);
    bar.done();
    vi.restoreAllMocks();
  });

  it('should draw the frame again when the label changes and nothing else does', () => {
    const h = rig(false);
    const bar = createProgress({ terminal: h.terminal, text: 'one', total: 100 });
    bar.current = 5;
    bar.text = 'two';
    bar.current = 6;
    bar.text = 'three';
    bar.done();
    expect(h.stdout.text).toBe('one 0%\ntwo 0%\nthree 0%\nthree 100%\n');
  });
});

describe('renderBar()', () => {
  it('should keep refusing a control character after a pair of characters was measured', () => {
    expect(renderBar(0.5, 4, '#', '-')).toBe('##--');
    expect(() => renderBar(0.5, 4, '\t', '-')).toThrow(TypeError);
    expect(() => renderBar(0.5, 4, '#', '\n')).toThrow(TypeError);
    // and the refusal did not become what was remembered
    expect(renderBar(0.5, 4, '#', '-')).toBe('##--');
    expect(() => renderBar(0.5, 4, '\t', '-')).toThrow(TypeError);
  });

  it('should measure each pair of characters for itself', () => {
    expect(renderBar(1, 8, '🙂', '·')).toBe('🙂🙂🙂🙂');
    expect(renderBar(1, 8, '#', '-')).toBe('########');
    expect(renderBar(1, 8, '🙂', '·')).toBe('🙂🙂🙂🙂');
    expect(renderBar(0.5, 8, '#', '🙂')).toBe('##🙂🙂');
  });
});

/** The elements of a tree in document order. */
function elementsOf(root: Element): Element[] {
  return [root, ...root.children.flatMap((child) => elementsOf(child))];
}

/** A tree a generator drew, as elements. */
function elementFor(spec: Spec): Element {
  const props = { ...spec.declarations };
  return spec.text === undefined
    ? box(props, ...spec.children.map(elementFor))
    : text(spec.text, props);
}

describe('a text edited to what it measured before', () => {
  /** Edits the same texts in the same order, and writes a frame after each batch. */
  function run(seed: number, relayout: boolean, isTTY: boolean) {
    const random = rng(seed);
    const spec = generate(random, CORPUS_SHAPE);
    const root = elementFor(spec);
    // a terminal is read as a screen: a layout that finds nothing changed still writes the
    // region out again where an edit that kept every size does not, and the question is what
    // the user is looking at. A pipe has no screen, so its bytes are compared
    const ui = isTTY ? screenSetup({ columns: 60, rows: 60 }) : undefined;
    const h = ui ?? rig(false);
    const mounted = mountLive(() => root, { terminal: h.terminal });
    const seen = (): string =>
      ui ? ui.log.join('\n') : (h as ReturnType<typeof rig>).stdout.output;
    const shown: string[] = [seen()];
    mounted.frame();
    shown.push(seen());
    const texts = elementsOf(root).filter((element) => element.type === 'text');
    // widths a text keeps, and widths it does not, so that some edits are a paint and some are not
    const alike = (word: string): string =>
      random() < 0.6 ? word : `${word} ${randomText(random)}`;
    for (let step = 0; step < 30 && texts.length > 0; step++) {
      for (let i = 0; i < 1 + Math.floor(random() * 3); i++) {
        const target = texts[Math.floor(random() * texts.length)] as Element;
        const next = alike(
          `${'abcdefghij'[Math.floor(random() * 10)]}${Math.floor(random() * 90) + 10}`
        );
        target.setText(next);
        if (relayout) {
          // what an edit was before: the answers a layout took are dropped and the
          // layout is run again
          target.invalidateMeasure();
        }
      }
      mounted.frame();
      shown.push(seen());
    }
    mounted.done();
    return shown;
  }

  for (const isTTY of [true, false]) {
    it(`should write what a layout after every edit wrote, over random trees on ${isTTY ? 'a terminal' : 'a pipe'}`, () => {
      let letters = 0;
      let moved = 0;
      for (const seed of [21, 22, 23, 24, 25, 26, 27, 28]) {
        const before = run(seed, true, isTTY);
        const after = run(seed, false, isTTY);
        expect(after, `seed ${seed}`).toEqual(before);
        // the comparison has to be over something drawn, and over something that moved
        letters += before.filter((shown) => /[a-z0-9]/.test(shown)).length;
        moved += new Set(before).size - 1;
      }
      expect(letters).toBeGreaterThan(0);
      expect(moved).toBeGreaterThan(0);
    });
  }
});
