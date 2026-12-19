/**
 * Ink's side of the update and scroll scenarios, and the harness both Ink scenarios
 * and the stress frame share: Ink is mounted as `render()` mounts it, over a stdout
 * that counts, and a frame is over when Ink says it has written one.
 *
 * Which build of React this is, and whether Ink renders incrementally, are the
 * environment's and the option's: `NODE_ENV` is read when React loads, so the suite
 * runs each build in a process of its own.
 */
import { SCROLL, scrollItem, trimScreen, UPDATE, updateRow } from './scenario.mjs';
import { Box, render, Text } from 'ink';
import { PassThrough } from 'node:stream';
import { getHeapStatistics } from 'node:v8';
import React, { memo, useState } from 'react';

const h = React.createElement;

/** What V8 has allocated so far. */
const allocated = () => getHeapStatistics().total_allocated_bytes;

/**
 * @typedef {{ ms: number[], bytes: number[], allocated: number[] }} Samples
 * @typedef {{ set: (value: any) => void }} Handle
 */

/**
 * Mounts an element as an interactive full-screen Ink app over a stdout that counts.
 *
 * Ink's own throttle is raised out of the way (`maxFps`), and the stdin is a stub that
 * takes raw mode, so Ink starts as it does on a terminal. `onWrite` hears every chunk.
 *
 * @param {import('react').ReactElement} element
 * @param {{ columns: number, rows: number, incremental?: boolean, onWrite?: (chunk: string) => void }} opts
 */
export async function mountInk(element, { columns, rows, incremental = false, onWrite }) {
  const state = { bytes: 0, rendered: () => {} };
  const stdout = Object.assign(new PassThrough(), { columns, isTTY: true, rows });
  stdout.write = (chunk, enc, cb) => {
    state.bytes += Buffer.byteLength(chunk);
    onWrite?.(String(chunk));
    (typeof enc === 'function' ? enc : cb)?.();
    return true;
  };
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true,
    ref() {},
    setRawMode() {},
    unref() {},
  });
  const app = render(element, {
    alternateScreen: true,
    exitOnCtrlC: false,
    incrementalRendering: incremental,
    interactive: true,
    maxFps: 10_000,
    onRender: () => state.rendered(),
    patchConsole: false,
    stderr: stdout,
    stdin,
    stdout,
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  return {
    app,
    get bytes() {
      return state.bytes;
    },
    /**
     * Runs a change and resolves when Ink has written the frame it caused, with how
     * long that took: from the state update to Ink's `onRender`, which it calls after
     * writing the frame. That is React's reconcile, Yoga's layout, Ink's output and
     * the write.
     *
     * @param {() => void} change
     * @returns {Promise<number>} Milliseconds.
     */
    async frame(change) {
      // past the throttle window, so the update renders at once
      await new Promise((resolve) => setTimeout(resolve, 2));
      const done = new Promise((resolve) => (state.rendered = resolve));
      const t0 = performance.now();
      change();
      await done;
      return performance.now() - t0;
    },
  };
}

/**
 * Applies changes to a mounted app and records what each frame cost.
 *
 * @param {object} opts
 * @param {import('react').ReactElement} opts.element
 * @param {number} opts.columns
 * @param {number} opts.rows
 * @param {boolean} opts.incremental
 * @param {(i: number) => void} opts.change - The i-th change, from zero.
 * @param {(i: number) => void} [opts.prepare] - Called before the i-th change, outside what is
 *   counted and timed: it is for taking the reading the change writes.
 * @param {number} opts.warmup
 * @param {number} opts.count
 * @returns {Promise<Samples>}
 */
export async function measureChanges({
  element,
  columns,
  rows,
  incremental,
  change,
  prepare,
  warmup,
  count,
}) {
  const ink = await mountInk(element, { columns, rows, incremental });
  /** @type {Samples} */
  const samples = { ms: [], bytes: [], allocated: [] };
  for (let i = 0; i < warmup + count; i++) {
    prepare?.(i);
    // the alloc counter is read before the throttle wait and after the frame; the wait
    // allocates a timer and nothing else
    const before = { allocated: allocated(), bytes: ink.bytes };
    const ms = await ink.frame(() => change(i));
    if (i >= warmup) {
      samples.ms.push(ms);
      samples.bytes.push(ink.bytes - before.bytes);
      samples.allocated.push(allocated() - before.allocated);
    }
  }
  ink.app.unmount();
  return samples;
}

/**
 * Mounts an app over a terminal emulator, applies changes and reads the screen back.
 * Every byte Ink wrote is replayed, so a diff written by incremental rendering is
 * applied as a terminal would apply it.
 *
 * @param {object} opts
 * @param {import('react').ReactElement} opts.element
 * @param {number} opts.columns
 * @param {number} opts.rows
 * @param {boolean} [opts.incremental]
 * @param {(i: number) => void} [opts.change]
 * @param {number} [opts.changes]
 * @returns {Promise<string[]>}
 */
export async function readScreen({
  element,
  columns,
  rows,
  incremental = false,
  change,
  changes = 0,
}) {
  const { createEmulator } = await import('@ttylabs/sigil/vt');
  const screen = createEmulator({ cols: columns, rows, scrollback: 0 });
  // a terminal maps a line feed to a carriage return and a line feed on output, and an emulator
  // does it only when asked (LNM)
  screen.write(`${String.fromCharCode(0x1b)}[20h`);
  const ink = await mountInk(element, {
    columns,
    rows,
    incremental,
    onWrite: (chunk) => screen.write(chunk),
  });
  for (let i = 0; i < changes; i++) {
    await ink.frame(() => change?.(i));
  }
  const lines = trimScreen(screen.text());
  ink.app.unmount();
  return lines;
}

// -- the incremental update ---------------------------------------------------

/** A row of the update list. Memoized, as React's own guidance has a list's rows. */
const UpdateRow = memo(function UpdateRow({ index, count }) {
  return h(Text, null, updateRow(index, count));
});

/**
 * The same list: the counters in one state, a memoized row for each, so only the
 * row whose counter changed is rendered again.
 *
 * @param {Handle} handle - Filled in with the setter.
 */
function UpdateApp({ handle }) {
  const [counts, setCounts] = useState(() => Array.from({ length: UPDATE.items }, () => 0));
  handle.set = (/** @type {{ index: number, value: number }} */ { index, value }) =>
    setCounts((previous) => {
      const next = previous.slice();
      next[index] = value;
      return next;
    });
  return h(
    Box,
    { flexDirection: 'column', height: UPDATE.rows, width: UPDATE.columns },
    h(Text, { bold: true }, 'Update benchmark'),
    // a clipping box around a column that does not shrink: Ink gives every child a flexShrink of 1,
    // so five hundred rows in a box forty tall are squeezed into it, most of them to no height
    h(
      Box,
      { flexDirection: 'column', flexShrink: 0, height: UPDATE.rows - 1, overflow: 'hidden' },
      h(
        Box,
        { flexDirection: 'column', flexShrink: 0 },
        ...counts.map((count, index) => h(UpdateRow, { count, index, key: index }))
      )
    )
  );
}

function createUpdateApp() {
  /** @type {Handle} */
  const handle = { set: () => {} };
  return {
    element: h(UpdateApp, { handle }),
    count: (/** @type {number} */ index, /** @type {number} */ value) =>
      handle.set({ index, value }),
  };
}

/**
 * @param {number} changes
 * @param {{ incremental?: boolean }} [opts]
 * @returns {Promise<string[]>}
 */
export function updateScreen(changes, { incremental = false } = {}) {
  const { element, count } = createUpdateApp();
  return readScreen({
    element,
    columns: UPDATE.columns,
    rows: UPDATE.rows,
    incremental,
    change: (i) => count(UPDATE.target, i + 1),
    changes,
  });
}

/**
 * @param {{ incremental?: boolean }} [opts]
 * @returns {Promise<Samples>}
 */
export function measureUpdate({
  incremental = false,
  frames = UPDATE.updates,
  warmup = UPDATE.warmup,
} = {}) {
  const { element, count } = createUpdateApp();
  return measureChanges({
    element,
    columns: UPDATE.columns,
    rows: UPDATE.rows,
    incremental,
    change: (i) => count(UPDATE.target, i + 1),
    warmup,
    count: frames,
  });
}

// -- the list scroll ----------------------------------------------------------

/**
 * Ink has no virtual list: its windowing pattern is to hold the offset in state and
 * render the slice of the items in view, which is what this does.
 *
 * @param {Handle} handle - Filled in with the setter.
 */
function ScrollApp({ handle, items }) {
  const [offset, setOffset] = useState(0);
  handle.set = () => setOffset((previous) => previous + 1);
  return h(
    Box,
    { flexDirection: 'column', height: SCROLL.rows, width: SCROLL.columns },
    ...items
      .slice(offset, offset + SCROLL.rows)
      .map((item, i) => h(Text, { key: offset + i }, `${SCROLL.gutter}${item}`))
  );
}

function createScrollApp() {
  /** @type {Handle} */
  const handle = { set: () => {} };
  const items = Array.from({ length: SCROLL.items }, (_, i) => scrollItem(i));
  return { element: h(ScrollApp, { handle, items }), scroll: () => handle.set(undefined) };
}

/**
 * @param {number} changes
 * @param {{ incremental?: boolean }} [opts]
 * @returns {Promise<string[]>}
 */
export function scrollScreen(changes, { incremental = false } = {}) {
  const { element, scroll } = createScrollApp();
  return readScreen({
    element,
    columns: SCROLL.columns,
    rows: SCROLL.rows,
    incremental,
    change: scroll,
    changes,
  });
}

/**
 * @param {{ incremental?: boolean }} [opts]
 * @returns {Promise<Samples>}
 */
export function measureScroll({
  incremental = false,
  frames = SCROLL.frames,
  warmup = SCROLL.warmup,
} = {}) {
  const { element, scroll } = createScrollApp();
  return measureChanges({
    element,
    columns: SCROLL.columns,
    rows: SCROLL.rows,
    incremental,
    change: scroll,
    warmup,
    count: frames,
  });
}
