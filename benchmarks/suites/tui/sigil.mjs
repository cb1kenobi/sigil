/**
 * sigil's side of the update, scroll and stress scenarios. Written in the `ui` tag,
 * which runs under plain node with nothing compiled, as Ink's side is written in
 * `React.createElement`: neither side has a build step the other does not.
 *
 * Each scenario has the app, a `...Screen` function that mounts it over a screen
 * model and reads the screen back (what the correctness tests compare), and a
 * `measure...` function that returns what each frame cost. What a scenario needs
 * beyond `runApp()` is loaded when it is asked for, so a child process that runs one
 * scenario has not loaded the others'.
 */
import { SCROLL, scrollItem, trimScreen, UPDATE, updateRow } from './scenario.mjs';
import { runApp } from '@ttylabs/sigil/app';
import { State } from '@ttylabs/sigil/signals';
import { ui } from '@ttylabs/sigil/template';
import { getHeapStatistics } from 'node:v8';

/** A module of this repository, by its path from the root: a file URL, so a drive letter imports. */
const load = (path) => import(new URL(`../../../${path}`, import.meta.url).href);

/**
 * Lets what a change scheduled land: a signal write schedules the effects that read it
 * on a microtask, and a frame painted before they have run draws the old screen.
 */
async function settle() {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
  }
}

/** What V8 has allocated so far. */
const allocated = () => getHeapStatistics().total_allocated_bytes;

/**
 * @typedef {import('@ttylabs/sigil/element').Element} Element
 * @typedef {{ ms: number[], bytes: number[], allocated: number[] }} Samples
 */

// -- an app over a terminal that counts ---------------------------------------

/**
 * Mounts a component as `runApp()` does, over a terminal that only counts, and
 * paints frames when asked.
 *
 * @param {() => Element} App
 * @param {{ columns: number, rows: number }} size
 */
async function mount(App, { columns, rows }) {
  const { countingTerminal } = await load('examples/system-monitor/stress/measure.js');
  const sink = countingTerminal({ columns, rows });
  const app = runApp(App, {
    console: false,
    detect: false,
    // a frame period nobody reaches, so every frame is one this loop asked for
    frameMs: 60_000,
    now: () => performance.now(),
    terminal: sink.terminal,
  });
  if (!app.running) {
    throw new Error('The app did not start');
  }
  return { app, sink };
}

/**
 * Applies a change and paints, `warmup` times unrecorded and then `count` times, and
 * records what each cost. The change and the microtasks it schedules are inside the
 * timer, which is the whole of what an update costs sigil: a signal write runs its
 * effects when they land, and a scroll moves a window when it is asked to, so a timer
 * that began after the change would leave both out.
 *
 * @param {object} opts
 * @param {() => Element} opts.App
 * @param {number} opts.columns
 * @param {number} opts.rows
 * @param {(i: number) => void} opts.change - The i-th change, from zero.
 * @param {number} opts.warmup
 * @param {number} opts.count
 * @returns {Promise<Samples>}
 */
async function measureChanges({ App, columns, rows, change, warmup, count }) {
  const { app, sink } = await mount(App, { columns, rows });
  try {
    // the first frame after a mount paints everything and is not an update
    app.view.frame();
    /** @type {Samples} */
    const samples = { ms: [], bytes: [], allocated: [] };
    for (let i = 0; i < warmup + count; i++) {
      const bytes = sink.bytes;
      const before = allocated();
      const t0 = performance.now();
      change(i);
      await settle();
      app.view.frame();
      const ms = performance.now() - t0;
      const after = allocated();
      if (i >= warmup) {
        samples.ms.push(ms);
        samples.bytes.push(sink.bytes - bytes);
        samples.allocated.push(after - before);
      }
    }
    return samples;
  } finally {
    app.exit(0);
    await app.exited;
  }
}

/**
 * Reads a mounted app's screen after some changes, from a screen model.
 *
 * @param {object} opts
 * @param {() => Element} opts.App
 * @param {number} opts.columns
 * @param {number} opts.rows
 * @param {string[]} [opts.sheets]
 * @param {(i: number) => void} [opts.change]
 * @param {number} [opts.changes]
 * @returns {Promise<string[]>}
 */
export async function readScreen({ App, columns, rows, sheets, change, changes = 0 }) {
  const { createTestTerminal, frame } = await import('@ttylabs/sigil/testing');
  const term = createTestTerminal({ columns, rows });
  const app = runApp(App, { console: false, detect: false, sheets, terminal: term.terminal });
  try {
    await frame(app);
    for (let i = 0; i < changes; i++) {
      change?.(i);
      await frame(app);
    }
    return trimScreen(term.viewport);
  } finally {
    app.exit(0);
    await app.exited;
  }
}

// -- the incremental update ---------------------------------------------------

/**
 * A list of rows, each with a counter of its own, in a box that clips it.
 *
 * @returns {{ App: () => Element, count(index: number, value: number): void }}
 */
export function createUpdateApp() {
  const counts = Array.from({ length: UPDATE.items }, () => new State(0));
  const rows = counts.map((count, i) => ui`<text>${() => updateRow(i, count.get())}</text>`);
  return {
    App: () => ui`<box flex-direction="column" width=${UPDATE.columns} height=${UPDATE.rows}>
      <text font-weight="bold">Update benchmark</text>
      <box flex-direction="column" flex-grow="1" overflow="hidden">${rows}</box>
    </box>`,
    count: (index, value) => counts[index].set(value),
  };
}

/**
 * @param {number} changes - How many times the counter has changed.
 * @returns {Promise<string[]>}
 */
export function updateScreen(changes) {
  const { App, count } = createUpdateApp();
  return readScreen({
    App,
    columns: UPDATE.columns,
    rows: UPDATE.rows,
    change: (i) => count(UPDATE.target, i + 1),
    changes,
  });
}

/** @returns {Promise<Samples>} */
export function measureUpdate({ frames = UPDATE.updates, warmup = UPDATE.warmup } = {}) {
  const { App, count } = createUpdateApp();
  return measureChanges({
    App,
    columns: UPDATE.columns,
    rows: UPDATE.rows,
    change: (i) => count(UPDATE.target, i + 1),
    warmup,
    count: frames,
  });
}

// -- the list scroll ----------------------------------------------------------

/**
 * A virtual list: only the rows in view are built.
 *
 * @returns {Promise<{ App: () => Element, scroll(): void }>}
 */
export async function createScrollApp() {
  const { ListView, listControl } = await import('@ttylabs/sigil/components');
  const { scrollBy } = await import('@ttylabs/sigil/element');
  const items = Array.from({ length: SCROLL.items }, (_, i) => scrollItem(i));
  const list = ListView({
    ascii: false,
    items,
    props: { height: SCROLL.rows, width: SCROLL.columns },
    scrollbar: false,
  });
  const control = listControl(list);
  if (!control) {
    throw new Error('ListView did not build a list');
  }
  return {
    App: () => ui`<box flex-direction="column">${list}</box>`,
    scroll: () => {
      scrollBy(control.scroll.viewport, 0, 1);
    },
  };
}

/**
 * @param {number} changes - How many rows the list has been scrolled.
 * @returns {Promise<string[]>}
 */
export async function scrollScreen(changes) {
  const { App, scroll } = await createScrollApp();
  return readScreen({
    App,
    columns: SCROLL.columns,
    rows: SCROLL.rows,
    change: scroll,
    changes,
  });
}

/** @returns {Promise<Samples>} */
export async function measureScroll({ frames = SCROLL.frames, warmup = SCROLL.warmup } = {}) {
  const { App, scroll } = await createScrollApp();
  return measureChanges({
    App,
    columns: SCROLL.columns,
    rows: SCROLL.rows,
    change: scroll,
    warmup,
    count: frames,
  });
}

// -- the stress frame ---------------------------------------------------------

/**
 * The stress workload, given the uncoloured strings Ink is given the coloured
 * form of: a `text` paints no escape sequence of its own (SIG-933).
 */
async function createStressWorkload() {
  const { createStress } = await load('examples/system-monitor/stress/app.js');
  const { freezeCharts } = await import('./stress-data.mjs');
  return createStress({ strings: freezeCharts(0) });
}

/**
 * @param {number} readings - How many readings after the first.
 * @returns {Promise<string[]>}
 */
export async function stressScreen(readings) {
  const { H, W } = await import('./stress-data.mjs');
  const workload = await createStressWorkload();
  return readScreen({
    App: workload.App,
    columns: W,
    rows: H,
    sheets: workload.sheets,
    change: () => workload.step(),
    changes: readings,
  });
}

/**
 * The stress frame through SIG-290's `measureFrames()`, with `timeWrites`: the machine's
 * reading is taken outside the timer, as Ink's feed is, and the timer starts at the write of
 * it, so the effects that write runs are inside it as React's reconcile is inside Ink's.
 * `timeWrites: false` is the budget's own frame, the frame alone, and is what this
 * scenario used to measure.
 *
 * @param {{ frames?: number, warmup?: number, timeWrites?: boolean, workload?: Awaited<ReturnType<typeof createStressWorkload>> }} [opts] -
 *   `workload` is the machine to measure, and is the stress one unless a test hands it another.
 * @returns {Promise<Samples>}
 */
export async function measureStress({ frames, warmup, timeWrites = true, workload } = {}) {
  const { measureFrames } = await load('examples/system-monitor/stress/measure.js');
  const data = await import('./stress-data.mjs');
  const measured = await measureFrames(workload ?? (await createStressWorkload()), {
    columns: data.W,
    frames: frames ?? data.FRAMES,
    rows: data.H,
    timeWrites,
    warmup: warmup ?? data.WARMUP,
  });
  return {
    ms: measured.frames.map((f) => f.ms),
    bytes: measured.frames.map((f) => f.bytes),
    allocated: measured.frames.map((f) => f.allocated ?? 0),
  };
}
