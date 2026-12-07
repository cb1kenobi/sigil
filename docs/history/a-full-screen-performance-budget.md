# A full-screen performance budget — how it was measured

This is the record behind "A full-screen performance budget" in
[packages/sigil/src/renderer/AGENTS.md](../../packages/sigil/src/renderer/AGENTS.md)
and "One code unit is one cluster" in
[packages/sigil/src/width/AGENTS.md](../../packages/sigil/src/width/AGENTS.md).
The decisions are in those files. This file covers the runs, the profiles, the
comparison and the sabotage pass that the decisions rest on.

Everything was measured on node 26.10.0, macOS, an Apple M5 Pro with 18 cores and
48 GiB. Five other agents were building and testing in sibling worktrees the
whole time, so the load average was between 18 and 31. Each figure was taken at
least three times, and the spread is given. Treat the absolute times as a busy
machine's; the ratios between interleaved runs are the stronger evidence.

## The four questions, as the ticket put them

1. **The workload.** It was asked for at 200 by 60, with a 1,000-row live table
   and four live charts, at 30 and at 60 frames a second. It was built that way.
   The charts are one of each kind SIG-284 shipped. "Live" was taken at its worst:
   every row is a new object on every reading, two processes exit and two start,
   and the sort is by CPU, so the order changes on every frame. A real monitor
   reads once a second. This one reads on every frame, because the question is
   what the renderer costs when everything moves.

   The alternative was the monitor itself, fed a fast synthetic machine. That
   would share the most code, but its stand-ins would be measured, and the
   README says they will be deleted. So the monitor is measured as well, as a
   second workload on the same machine (`stress/monitor.js`), but the budget is
   the components'.

2. **What to measure.**
   - Frame time at p50 and p99, both frame after frame and paced.
   - Bytes written per frame, counted in UTF-8 at the sink.
   - Allocation per frame, from V8's `total_allocated_bytes`.
   - The style table's size and sweeps, from `FrameStats`.
   - The tree's counts (elements, changed, restyled, cells), also from `FrameStats`.

   Allocation counts were considered as well. V8 exposes no count of objects
   allocated, only bytes. The heap sampling profiler gives where the bytes went
   but not a count, so it was used for diagnosis and not as a measure.

3. **How it is enforced.** Ceilings on counts in the suite, and a benchmark run by
   hand for the times. The reasons are in the renderer entry.

4. **The comparison.** Ink and OpenTUI, in a throwaway project in scratch,
   installed with `npm install --save-exact` and named in no manifest of this
   repository. The scripts are at the end of this file.

## The fix, A against B

A was `main`'s `dist/` with the `graphemes()` shortcut disabled, built into a
scratch directory. B was the branch's `dist/`. They were run interleaved, ABABAB,
`benchmark.js --only stress --seconds 2`, with the load average at 23 to 24:

| run | frame p50 A | frame p50 B | frame p99 A | frame p99 B |
| --- | ----------- | ----------- | ----------- | ----------- |
| 1   | 12.01 ms    | 10.01 ms    | 17.93 ms    | 15.09 ms    |
| 2   | 11.49 ms    | 9.56 ms     | 16.63 ms    | 13.62 ms    |
| 3   | 11.59 ms    | 9.80 ms     | 17.01 ms    | 14.25 ms    |

Allocation went from 22.0 to 22.1 MiB a frame down to 21.4 to 21.5. GC pauses
went from 391 to 417 ms per run down to 304 to 326. The bytes were identical:
3.9 KiB at p50 and 4.3 KiB at most, on both sides.

The first sighting came from an unminified build of each side, three runs each,
and it agreed: 11.33 to 11.63 ms before and 9.86 to 10.07 ms after.

## Where the frame goes

A CPU profile was taken over 230 frames of the stress workload. The build was
unminified, so the function names could be read. The recipe:

1. Copy `tsdown.config.ts` with `minify: false`.
2. Build it into scratch with `npx tsdown -c <copy> -d <scratch>/plain --no-dts`.
3. Run with `node --import <hooks> --cpu-prof`. The hooks file is a
   `registerHooks()` resolve hook that maps `@ttylabs/sigil/<x>` to
   `<scratch>/plain/<x>.mjs`.

Inclusive time, as a share of the whole profile, before the fix:

| what                                    | share |
| --------------------------------------- | ----- |
| the frame (`runFrame`)                  | 84%   |
| restyle (`settleStyles`)                | 28%   |
| layout (`arrange`)                      | 23%   |
| paint, including the diff               | 15%   |
| effects: the charts' and table's redraw | 14%   |
| the table's sorted rows (`Computed`)    | 12%   |
| garbage collection                      | 11%   |
| `Intl.Segmenter` (`segment`, self)      | 14%   |

The segmenter's time broke down by caller like this:

- `paintBorder` → `Painter.text` → `CellBuffer.write` → `graphemes`: 6.4%
- `stringWidth` from the text measure: 2.6%
- `segmentNode`'s width: 1.5%
- `paintText`: 1.4%
- `wrap`'s tokenizer: 0.9%

The first of these is the fix.

The heap sampling profiler, run with `includeObjectsCollectedByMajorGC` and
`includeObjectsCollectedByMinorGC` at a 4 KiB interval, saw 2.7 GB over 110
frames. The top self allocators:

- `resolveSheets`: 17.6%
- `makeItem`: 5.5%
- `readSettings`: 4.9%
- `measureUncached`: 4.7%
- `margins`: 3.0%
- `CellBuffer.text`: 2.8%
- `match`: 2.6%
- `remeasureLine`: 2.4%

Inclusive, `settleStyles` was 39% and `arrange` 34%. SIG-381 is filed for this.

The table and the charts were split by running the workload with one half
removed. Unminified, single runs, before the fix:

| variant     | frame p50 | allocated | elements | changed | restyled |
| ----------- | --------- | --------- | -------- | ------- | -------- |
| both        | 12.83 ms  | 23.3 MiB  | 1,064    | 845     | 876      |
| table only  | 6.83 ms   | 13.9 MiB  | 481      | 451     | 454      |
| charts only | 6.18 ms   | 11.7 MiB  | 586      | 394     | 422      |

Both halves rebuild nearly everything they show on every reading. They are
SIG-378 and SIG-379.

## The paced runs

These are from `benchmark.js` after the fix. Four runs; the first three are the
`--seconds 2` B runs above, and the fourth is a full `--seconds 5` run.

| rate | painted a second | frame p50        | frame p99         | written a second | event loop |
| ---- | ---------------- | ---------------- | ----------------- | ---------------- | ---------- |
| 30   | 28.3 to 28.6     | 9.59 to 10.11 ms | 13.02 to 15.75 ms | 98 to 108 KiB    | 29 to 31%  |
| 60   | 55.0 to 57.4     | 9.70 to 11.05 ms | 11.92 to 23.67 ms | 212 to 213 KiB   | 60 to 68%  |

The monitor as written, paced, in one run: 3.57 ms at p50 and 4.22 ms at p99 at
30, with the event loop 10% busy; 3.70 ms and 4.45 ms at 60, 22% busy. It painted
25.8 frames a second of 28.6 readings at 30, because two readings that land
inside one frame period are one frame. Its sampler is asynchronous, so a reading
can arrive after the frame it was meant for has been asked for.

## Counts are the same on every run and every node

The deterministic counts of 60 and 300 frames were identical on node 24.18.0 and
26.10.0, and on repeated runs of each. Over 60 frames after five to warm up:

| count                               | value          |
| ----------------------------------- | -------------- |
| bytes, the mount (all 12,000 cells) | 16,693         |
| bytes, the most in a frame          | 4,142          |
| bytes, the 60 frames together       | 217,925        |
| cells, the most in a frame          | 2,114          |
| restyled, the most in a frame       | 935            |
| changed, the most in a frame        | 901            |
| elements, fewest to most            | 1,043 to 1,059 |
| styles                              | 7              |
| sweeps                              | 0              |
| `format` calls a frame              | 123            |

Over 300 frames the figures were 4,416 bytes at most, 2,227 cells, 948 restyled,
1,043 to 1,071 elements, still 7 styles, and no sweep. The ceilings were set from
the 60-frame figures, because that is what the test runs. SIG-922's `restyled`
ceiling is the exception: it is twice the most over 300 frames, 51, since the 60
reach only 41.

`total_allocated_bytes` was `undefined` on 24.18.0. The benchmark prints `n/a`
for it there.

## Sabotage

Each break was made in source and built, and the stress test was run. Each was
then restored, and the restore was checked with `git diff`.

| break                                                      | what failed                                               |
| ---------------------------------------------------------- | --------------------------------------------------------- |
| `present()` always diffs in full                           | frame bytes: 17,085 > 8,500                               |
| `DataTable` formats every new row, declared width or not   | `format` calls: 3,123 > 250                               |
| `rowWindow()` returns every row                            | elements: 11,592 > 2,200                                  |
| chart segments get a background that varies by text length | styles: 72 > 14, and nothing else                         |
| chart segments get a colour from a module counter          | frame bytes, and the repeatability test                   |
| the machine uses `Math.random()`                           | the repeatability test alone                              |
| `graphemes()` without the one-code-unit shortcut           | `should build no segmenter to split one code unit`, alone |

## Ink and OpenTUI

The versions were Ink 8.0.0 with React 19.3.1, which brought react-reconciler
0.34.0 and yoga-layout 3.2.1, and `@opentui/core` 0.8.3, which runs on node 26
through FFI. Both ran on node 26.10.0 like sigil.

Each draws the same seeded machine with the same sort, at 200 by 60. Neither has
a windowed table, so each draws only the rows that fit. The charts are sigil's
own string charts set in a text node: coloured at level 3 in Ink, and uncoloured
in OpenTUI, whose text renderable takes no escape sequences. The cpu chart is the
one-row `sparkline()`, against the stress workload's fourteen-row block graph.
Both of those differences favour the comparison, not sigil.

Ink is timed from the state update to its `onRender` callback, which Ink calls
after it has written the frame. That includes one scheduler hop. Its own
`renderTime`, which covers its output pass alone, was 4.1 to 4.6 ms at p50.
OpenTUI is timed from writing the reading into the renderables to the end of
`renderOnce()` on the test renderer, which paints and diffs and writes nowhere.
For bytes, the CLI renderer was used with a stream that counts, and a frame was
over at its `frame` event.

Interleaved with the stress workload, three rounds, load average 19 to 22:

| renderer                       | frame p50         | frame p99         | bytes a frame | allocated        |
| ------------------------------ | ----------------- | ----------------- | ------------- | ---------------- |
| sigil stress                   | 9.75 to 10.31 ms  | 13.67 to 16.27 ms | 3.9 KiB       | 21.5 MiB         |
| sigil, the monitor's stand-ins | 3.44 to 3.65 ms   | 5.01 to 5.81 ms   | 6.0 KiB       | 7.0 MiB          |
| Ink                            | 12.53 to 12.95 ms | 20.89 to 22.00 ms | 15,955 B      | 41.3 to 41.4 MiB |
| Ink, `incrementalRendering`    | 15.15 to 16.02 ms | 22.06 to 24.91 ms | 11,265 B      | 46.7 MiB         |
| OpenTUI, test renderer         | 5.30 to 5.40 ms   | 7.97 to 10.68 ms  | (no output)   | 8.9 to 9.0 MiB   |
| OpenTUI, CLI renderer          | 5.34 to 5.43 ms   | 9.25 to 9.39 ms   | 16,356 B      | 8.9 to 9.0 MiB   |

A second set of three rounds was run after the scripts were tidied, with the load
average at 25 to 31. The bytes and the allocation were identical. The times all
moved up, and they moved unevenly:

- sigil stress was 11.48, 20.00 and 13.25 ms.
- Ink was 14.36, 14.58 and 27.81 ms.
- OpenTUI was 5.89, 6.05 and 8.76 ms.

In one round Ink came out ahead of sigil. That is what a single round under that
load is worth, and why the first set, under less load, is the one quoted.

To run it again, in an empty directory whose `package.json` is
`{ "type": "module" }`:

```
npm install --save-exact ink@8.0.0 react@19.3.1 @opentui/core@0.8.3
SIGIL=<this repository> node ink-stress.mjs
SIGIL=<this repository> node ink-stress.mjs --incremental
SIGIL=<this repository> node --no-warnings ot-stress.mjs
SIGIL=<this repository> node --no-warnings ot-stress.mjs --cli
```

`pnpm build` has to have run in this repository first: the scripts import the
stress machine from `examples/` and the string charts from `packages/sigil/dist`.

That install line is as SIG-290 ran it, and it does not repeat: it names three packages
and leaves the tree under them to whatever is newest (SIG-926). **The install to repeat is
the lockfile in `docs/ink-opentui/`, and the scripts there are the ones to run (SIG-932,
SIG-933): see "A pinned install, and a like-for-like frame" at the end of this file.** The
scripts printed below are what SIG-290 and SIG-923 ran, kept as the record.

`common.mjs`:

```js
// What both comparisons share with sigil's stress workload: the machine, the
// sort, the history and the chart strings. SIGIL is the repository's root.
const root = process.env.SIGIL;
const { createMachine } = await import(`${root}/examples/system-monitor/stress/machine.js`);
const { formatBytes } = await import(`${root}/examples/system-monitor/src/data.js`);
export const charts = await import(`${root}/packages/sigil/dist/components.mjs`);
export const { createAnsi } = await import(`${root}/packages/sigil/dist/ansi.mjs`);
export { formatBytes };

export const W = 200;
export const H = 60;
export const CHART_ROWS = 16;
export const FRAMES = 300;
export const WARMUP = 30;
/** The rows of the table that fit: the panel's border, its title and the heading. */
export const BODY_ROWS = H - CHART_ROWS - 3;
export const WIDTHS = [7, 13, 6, 6, 9];

export function percentile(values, p) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

/** A reading a frame: the machine moved, the rows sorted by CPU, the history pushed. */
export function createFeed() {
  const machine = createMachine();
  const hist = { cpu: [], rx: [], tx: [] };
  const push = (k, v) => {
    hist[k].push(v);
    if (hist[k].length > W) hist[k].shift();
  };
  return () => {
    const snap = machine.step();
    push('cpu', (snap.cores.reduce((a, b) => a + b, 0) / snap.cores.length) * 100);
    push('rx', snap.net.rx);
    push('tx', snap.net.tx);
    const rows = [...snap.processes].sort((a, b) => b.cpu - a.cpu);
    return { hist, rows, snap };
  };
}

/** The four charts as strings, at a panel's inner width. */
export function drawCharts({ hist, snap }, ansi) {
  const width = W / 4 - 2;
  const { barChart, gauge, lineChart, sparkline } = charts;
  return [
    sparkline(hist.cpu, { ansi, ascii: false, max: 100, min: 0, width }),
    lineChart(
      [
        { data: hist.rx, label: 'rx', role: 'success' },
        { data: hist.tx, label: 'tx', role: 'warn' },
      ],
      { ansi, ascii: false, format: formatBytes, height: CHART_ROWS - 6, step: 1, width }
    ),
    barChart(
      snap.cores.map((load, i) => ({ label: String(i), value: load * 100 })),
      {
        ansi,
        ascii: false,
        direction: 'vertical',
        height: CHART_ROWS - 5,
        max: 100,
        min: 0,
        showValues: false,
        width,
      }
    ),
    gauge(snap.memory.used / snap.memory.total, {
      ansi,
      ascii: false,
      detail: `${formatBytes(snap.memory.used)} / ${formatBytes(snap.memory.total)}`,
      label: 'mem',
      thresholds: { error: 0.9, warn: 0.75 },
      width: width - 30,
    }),
  ];
}

/** A process as the table's six cells. */
export function cells(p) {
  return [
    String(p.pid).padStart(7),
    p.user.padEnd(13).slice(0, 13),
    p.cpu.toFixed(1).padStart(6),
    p.mem.toFixed(1).padStart(6),
    formatBytes(p.rss).padStart(9),
    p.name,
  ];
}
```

`ink-stress.mjs`:

```js
// node ink-stress.mjs [--incremental]
import {
  BODY_ROWS,
  cells,
  CHART_ROWS,
  createAnsi,
  createFeed,
  drawCharts,
  FRAMES,
  H,
  percentile,
  W,
  WARMUP,
  WIDTHS,
} from './common.mjs';
import { Box, render, Text } from 'ink';
import { PassThrough } from 'node:stream';
import { getHeapStatistics } from 'node:v8';
import React, { useState } from 'react';

const h = React.createElement;
const ansi = createAnsi({ level: 3 });
const incremental = process.argv.includes('--incremental');

let bytes = 0;
const stdout = Object.assign(new PassThrough(), { columns: W, isTTY: true, rows: H });
stdout.write = (chunk, enc, cb) => {
  bytes += Buffer.byteLength(chunk);
  (typeof enc === 'function' ? enc : cb)?.();
  return true;
};
const stdin = Object.assign(new PassThrough(), {
  isTTY: true,
  ref() {},
  setRawMode() {},
  unref() {},
});

const step = createFeed();
let setData;
const Panel = ({ children, title, ...props }) =>
  h(
    Box,
    { borderStyle: 'round', flexDirection: 'column', ...props },
    h(Text, null, title),
    children
  );
const cell = (text, i, bold) =>
  h(
    Box,
    { flexGrow: i === 5 ? 1 : 0, key: i, marginRight: 2, width: WIDTHS[i] },
    h(Text, { bold, wrap: 'truncate' }, text)
  );

function App() {
  const [data, set] = useState(step);
  setData = set;
  const [cpu, net, bars, mem] = drawCharts(data, ansi);
  const titles = [
    `cpu · ${data.hist.cpu.at(-1).toFixed(0)}%`,
    'network',
    `cores · ${data.snap.cores.length}`,
    'memory',
  ];
  return h(
    Box,
    { flexDirection: 'column', height: H, width: W },
    h(
      Box,
      { flexDirection: 'row', height: CHART_ROWS },
      ...[cpu, net, bars, mem].map((chart, i) =>
        h(Panel, { flexBasis: 0, flexGrow: 1, key: i, title: titles[i] }, h(Text, null, chart))
      )
    ),
    h(
      Panel,
      { flexGrow: 1, title: `processes · ${data.rows.length}` },
      h(
        Box,
        { flexDirection: 'row' },
        ...['PID', 'USER', 'CPU%', 'MEM%', 'RSS', 'NAME'].map((t, i) => cell(t, i, true))
      ),
      ...data.rows
        .slice(0, BODY_ROWS)
        .map((p) =>
          h(Box, { flexDirection: 'row', key: p.pid }, ...cells(p).map((c, i) => cell(c, i, false)))
        )
    )
  );
}

let rendered = () => {};
const app = render(h(App), {
  alternateScreen: true,
  exitOnCtrlC: false,
  incrementalRendering: incremental,
  interactive: true,
  maxFps: 10_000,
  onRender: () => rendered(),
  patchConsole: false,
  stderr: stdout,
  stdin,
  stdout,
});
await new Promise((resolve) => setTimeout(resolve, 50));

// from the state update to Ink's `onRender`, which it calls after writing the
// frame: React's reconcile, Yoga's layout, Ink's output and the write
const frames = [];
for (let i = 0; i < WARMUP + FRAMES; i++) {
  const next = step();
  // past the throttle window, so the update renders at once
  await new Promise((resolve) => setTimeout(resolve, 2));
  const before = { allocated: getHeapStatistics().total_allocated_bytes, bytes };
  const done = new Promise((resolve) => (rendered = resolve));
  const t0 = performance.now();
  setData(next);
  await done;
  const ms = performance.now() - t0;
  if (i >= WARMUP) {
    frames.push({
      allocated: getHeapStatistics().total_allocated_bytes - before.allocated,
      bytes: bytes - before.bytes,
      ms,
    });
  }
}
app.unmount();
const of = (key) => frames.map((f) => f[key]);
console.log(
  `ink${incremental ? ' incremental' : ''}: p50 ${percentile(of('ms'), 50).toFixed(2)} ms, p99 ${percentile(of('ms'), 99).toFixed(2)} ms, ` +
    `${percentile(of('bytes'), 50)} B a frame, ${(percentile(of('allocated'), 50) / 2 ** 20).toFixed(1)} MiB allocated`
);
process.exit(0);
```

`ot-stress.mjs`:

```js
// node --no-warnings ot-stress.mjs [--cli]
import {
  BODY_ROWS,
  cells,
  CHART_ROWS,
  createAnsi,
  createFeed,
  drawCharts,
  FRAMES,
  H,
  percentile,
  W,
  WARMUP,
  WIDTHS,
} from './common.mjs';
import { BoxRenderable, createCliRenderer, TextRenderable } from '@opentui/core';
import { createTestRenderer } from '@opentui/core/testing';
import { PassThrough, Writable } from 'node:stream';
import { getHeapStatistics } from 'node:v8';

// a text renderable takes no escape sequences, so the charts go in uncoloured
const ansi = createAnsi({ level: 0 });
const cli = process.argv.includes('--cli');

// the test renderer paints and diffs and writes nowhere; the CLI renderer writes
// to a stream that counts, and a frame is over when it says so
let bytes = 0;
let renderer;
let renderOnce;
if (cli) {
  const stdout = Object.assign(
    new Writable({ write: (chunk, _, cb) => ((bytes += chunk.length), cb()) }),
    { columns: W, getColorDepth: () => 24, isTTY: true, rows: H }
  );
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true,
    ref() {},
    setRawMode: () => stdin,
    unref() {},
  });
  renderer = await createCliRenderer({
    consoleMode: 'disabled',
    exitOnCtrlC: false,
    exitSignals: [],
    height: H,
    maxFps: 1000,
    screenMode: 'alternate-screen',
    stdin,
    stdout,
    targetFps: 1000,
    useKittyKeyboard: null,
    useMouse: false,
    width: W,
  });
  renderOnce = async () => {
    const done = new Promise((resolve) => renderer.once('frame', resolve));
    renderer.requestRender();
    await done;
    await new Promise((resolve) => setImmediate(resolve));
  };
} else {
  ({ renderer, renderOnce } = await createTestRenderer({ height: H, width: W }));
}

const step = createFeed();
const box = (opts) => new BoxRenderable(renderer, opts);
const text = () => new TextRenderable(renderer, { content: '' });
const panel = (title, opts = {}) =>
  box({
    border: true,
    borderStyle: 'rounded',
    flexDirection: 'column',
    flexGrow: 1,
    title,
    ...opts,
  });
const column = box({ flexDirection: 'column', height: H, width: W });
const top = box({ flexDirection: 'row', height: CHART_ROWS });
const panels = ['cpu', 'network', 'cores', 'memory'].map((title) => panel(title, { flexBasis: 0 }));
const chartTexts = panels.map((p) => {
  const t = text();
  p.add(t);
  top.add(p);
  return t;
});
const procs = panel('processes');
const row = (labels) => {
  const line = box({ flexDirection: 'row', height: 1 });
  const texts = labels.map((label, i) => {
    const cell = box({ flexGrow: i === 5 ? 1 : 0, marginRight: 2, width: WIDTHS[i] });
    const t = new TextRenderable(renderer, { content: label });
    cell.add(t);
    line.add(cell);
    return t;
  });
  procs.add(line);
  return texts;
};
row(['PID', 'USER', 'CPU%', 'MEM%', 'RSS', 'NAME']);
// a pool rewritten in place: there is no keyed reconciler, so this is how an app writes it
const pool = Array.from({ length: BODY_ROWS }, () => row(['', '', '', '', '', '']));
column.add(top);
column.add(procs);
renderer.root.add(column);

const apply = (data) => {
  drawCharts(data, ansi).forEach((chart, i) => (chartTexts[i].content = chart));
  panels[0].title = `cpu · ${data.hist.cpu.at(-1).toFixed(0)}%`;
  panels[2].title = `cores · ${data.snap.cores.length}`;
  procs.title = `processes · ${data.rows.length}`;
  pool.forEach((texts, i) => {
    const values = data.rows[i] ? cells(data.rows[i]) : ['', '', '', '', '', ''];
    texts.forEach((t, j) => (t.content = values[j]));
  });
};
apply(step());
await renderOnce();

// from writing the reading into the renderables to the end of the frame
const frames = [];
for (let i = 0; i < WARMUP + FRAMES; i++) {
  const next = step();
  const before = { allocated: getHeapStatistics().total_allocated_bytes, bytes };
  const t0 = performance.now();
  apply(next);
  await renderOnce();
  const ms = performance.now() - t0;
  if (i >= WARMUP) {
    frames.push({
      allocated: getHeapStatistics().total_allocated_bytes - before.allocated,
      bytes: bytes - before.bytes,
      ms,
    });
  }
}
renderer.destroy();
const of = (key) => frames.map((f) => f[key]);
console.log(
  `opentui${cli ? ' cli' : ''}: p50 ${percentile(of('ms'), 50).toFixed(2)} ms, p99 ${percentile(of('ms'), 99).toFixed(2)} ms, ` +
    `${cli ? `${percentile(of('bytes'), 50)} B a frame, ` : ''}${(percentile(of('allocated'), 50) / 2 ** 20).toFixed(1)} MiB allocated`
);
process.exit(0);
```

## Ink and OpenTUI again (SIG-923)

SIG-907 re-measured sigil and left this comparison marked as SIG-290's, since the
stress frame it was taken against restyled 88% of its tree. It was run again on
2026-12-06 against sigil at `8d643bd7`, which has `8c260977`'s source (SIG-907
changed no code, only documentation): node 26.10.0, the same Apple M5 Pro, Ink 8.0.0
with React 19.3.1, react-reconciler 0.34.0 and yoga-layout 3.2.1, and `@opentui/core`
0.8.3, installed with `npm install --save-exact` into a directory in the scratch area
with its own npm cache, so no workspace manifest or lockfile saw them. The three
scripts above are used as printed, unchanged. Each ran under the same
`node 26.10.0`, with `bun` not involved: OpenTUI runs through node's FFI as it did
for SIG-290.

Six rounds, each running the sigil stress workload and the monitor (`benchmark.js
--only`), then Ink, Ink incremental, OpenTUI on the test renderer and OpenTUI on the
CLI renderer, in that order. Other agents were building and testing on the machine
throughout. The load average (1 minute) at the start of each round was 8.3, 8.5, 22.9,
58.1, 82.8 and 48.8, so the first two rounds are the quiet ones and the rest are not.

Frame p50, in ms, per round:

| round | sigil stress | sigil monitor | Ink   | Ink incremental | OpenTUI test | OpenTUI CLI |
| ----- | ------------ | ------------- | ----- | --------------- | ------------ | ----------- |
| 1     | 3.77         | 3.94          | 7.94  | 9.34            | 2.72         | 2.63        |
| 2     | 3.02         | 3.15          | 14.49 | 17.66           | 5.98         | 6.19        |
| 3     | 6.62         | 2.82          | 7.22  | 9.25            | 2.86         | 3.12        |
| 4     | 7.34         | 5.31          | 27.46 | 23.59           | 7.21         | 8.46        |
| 5     | 5.77         | 2.74          | 7.51  | 9.46            | 2.82         | 2.75        |
| 6     | 3.54         | 2.62          | 7.26  | 9.82            | 2.90         | 2.80        |

What did not move between rounds: sigil stress 3.9 KiB a frame and 8.6 to 8.7 MiB;
the monitor 6.0 KiB and 6.4 to 6.5 MiB; Ink 15,955 B and 15.2 to 15.4 MiB; Ink
incremental 11,265 B and 20.5 to 20.6 MiB; OpenTUI 16,376 B on the CLI renderer and
5.6 MiB. Sigil's own tree in the last frame was 1,056 elements with 13 restyled, as
SIG-907 recorded.

The SIG-290 figures for Ink and OpenTUI are not comparable with these, and the first
check that says so is the allocation. Both scripts build their charts with
`packages/sigil/dist/components.mjs`, so the charts are whatever sigil's were. A
control was run: SIG-290's merge commit (`8ef43a29`) extracted with `git archive`
into the scratch area, `pnpm install --frozen-lockfile --offline`, built, and the three
scripts pointed at it with `SIGIL=`. Three rounds, load 50 to 62:

| script, over SIG-290's `dist/` | frame p50         | bytes a frame | allocated        | SIG-290 said             |
| ------------------------------ | ----------------- | ------------- | ---------------- | ------------------------ |
| Ink                            | 11.69 to 16.66 ms | 15,955 B      | 18.5 MiB         | 41.4 MiB                 |
| Ink incremental                | 11.94 to 23.46 ms | 11,265 B      | 23.8 to 24.0 MiB | 46.7 MiB                 |
| OpenTUI test                   | 4.46 to 7.51 ms   | (none)        | 9.0 MiB          | 8.9 to 9.0 MiB           |
| OpenTUI CLI                    | 4.45 to 7.54 ms   | 16,356 B      | 9.0 MiB          | 16,356 B, 8.9 to 9.0 MiB |

OpenTUI reproduces to the byte and Ink's bytes do, but Ink's allocation does not,
by about 22.9 MiB, the same amount in both Ink modes. The versions SIG-290 named are the same, and the
difference turned out to be one it had not: see SIG-926 below. What
does explain the movement from there to the current figures is the charts. The four
of them, drawn alone at level 3 (`charts-only.mjs` below), allocate 8.8 MiB a frame
over `8ef43a29`'s `dist/` and 5.4 MiB over the current one (level 0, 8.7 and 5.3).
Subtracting them, Ink's and OpenTUI's own parts are the same in both builds: Ink about
9.7 to 9.8 MiB, OpenTUI about 0.2.

`charts-only.mjs`, beside `common.mjs`:

```js
import { createAnsi, createFeed, drawCharts, percentile, FRAMES, WARMUP } from './common.mjs';
import { getHeapStatistics } from 'node:v8';
for (const level of [3, 0]) {
  const ansi = createAnsi({ level });
  const step = createFeed();
  const out = [];
  for (let i = 0; i < WARMUP + FRAMES; i++) {
    const d = step();
    const a = getHeapStatistics().total_allocated_bytes;
    const t = performance.now();
    drawCharts(d, ansi);
    const ms = performance.now() - t;
    const b = getHeapStatistics().total_allocated_bytes;
    if (i >= WARMUP) out.push({ ms, a: b - a });
  }
  console.log(
    `charts only, level ${level}: p50 ${percentile(
      out.map((o) => o.ms),
      50
    ).toFixed(2)} ms, ${(
      percentile(
        out.map((o) => o.a),
        50
      ) /
      2 ** 20
    ).toFixed(1)} MiB`
  );
}
```

`run.sh`, three rounds, which ran twice to make the six:

```sh
#!/bin/zsh
export SIGIL=<this repository> PATH="$HOME/.nvm/versions/node/v26.10.0/bin:$PATH"
cd <the directory the scripts are in>
for round in 1 2 3; do
  echo "=== round $round, $(uptime | sed 's/.*load averages: //')"
  for w in stress monitor; do
    echo "--- sigil $w"; node $SIGIL/examples/system-monitor/stress/benchmark.js --only $w 2>&1 | grep -E "frame after|frame  |bytes  |allocated|tree"
  done
  echo "--- ink"; node ink-stress.mjs 2>&1 | grep -E "^ink"
  echo "--- ink incremental"; node ink-stress.mjs --incremental 2>&1 | grep -E "^ink"
  echo "--- opentui test"; node --no-warnings ot-stress.mjs 2>&1 | grep -E "^opentui"
  echo "--- opentui cli"; node --no-warnings ot-stress.mjs --cli 2>&1 | grep -E "^opentui"
  echo "=== end round $round, $(uptime | sed 's/.*load averages: //')"
done
```

## Ink's 41.4 MiB, and the charts pinned (SIG-926, SIG-927)

Run on 2026-12-06 at `e89ba7a9`, the head of SIG-923's branch, with the same node 26.10.0
and Apple M5 Pro. Ink 8.0.0, React 19.3.1 and `@opentui/core` 0.8.3 were installed with
`npm install --save-exact` into directories in the scratch area with their own npm cache,
and SIG-290's merge (`8ef43a29`) was a `git worktree`, installed offline and built, with
`SIGIL=` pointed at it. No workspace manifest or lockfile saw any of it. The load
average (1 minute) was 4 to 9 for all of it, which is the quiet end of the machine, and the
figures to trust are still the allocation and the bytes.

### Where the 22.9 MiB was

SIG-923's leads were React's development build, the versions, and the constant. The
scripts in this file are the same text as SIG-290 merged (`diff` over the section is
empty), so it was not them. The checks, in the order they were made:

- **React's development build is 1.5 MiB.** `NODE_ENV` unset is the development build
  (18.5 MiB over `8ef43a29`'s `dist/` both unset and set to `development`), and
  `production` is 17.0. Over the current `dist/` it is 15.2 and 13.6, and in incremental
  mode 20.4 and 18.8. Not the 22.9, and not a difference between the two runs: the
  scripts never set it.
- **The dependency tree below Ink was the difference.** Ink 8.0.0 names its dependencies
  with carets, and the tree installed now is not the one installed on 2026-11-10.
  `npm install --before=2026-11-10T00:00:00Z ink@8.0.0 react@19.3.1 @opentui/core@0.8.3`
  resolves the tree as it stood before SIG-290 merged, and its `package-lock.json` differs
  from a fresh install's in one package: `@alcalzone/ansi-tokenize` is 0.3.1 and not 0.3.2.
  Ink's own, React's, react-reconciler's (0.34.0) and yoga's (3.2.1) are identical.
  0.3.2 was published on 2026-11-16, five days after SIG-290's merge, and its changelog
  begins "Perf: avoid repeated style allocations and diffs within character runs".
- **That package accounts for all of it.** A fresh install with 0.3.1 added beside it
  (`@alcalzone/ansi-tokenize@0.3.1`, exact) against one without, the same script, run
  alternately, two runs each:

  | build of sigil          | Ink, tokenizer | allocated a frame                                      | SIG-290 said |
  | ----------------------- | -------------- | ------------------------------------------------------ | ------------ |
  | `8ef43a29`              | 0.3.2          | 18.5 MiB                                               |              |
  | `8ef43a29`              | 0.3.1          | 41.3 to 41.4 MiB                                       | 41.3 to 41.4 |
  | `8ef43a29`, incremental | 0.3.2          | 23.8 to 23.9 MiB                                       |              |
  | `8ef43a29`, incremental | 0.3.1          | 46.6 to 46.7 MiB                                       | 46.7         |
  | `e89ba7a9`              | 0.3.2          | 15.1 to 15.2 MiB (`NODE_ENV` unset), 13.6 (production) |              |
  | `e89ba7a9`              | 0.3.1          | 38.0 MiB, 36.4                                         |              |
  | `e89ba7a9`, incremental | 0.3.2          | 20.4 MiB, 18.8                                         |              |
  | `e89ba7a9`, incremental | 0.3.1          | 43.2 MiB, 41.6                                         |              |

  The bytes were 15,955 and 11,265 in every row. So SIG-290's Ink figures were right for
  the Ink it installed, 0.3.1 under it; they reproduce to the digit, and the difference
  between the two builds is the charts', as SIG-923 said. The tokenizer
  is 22.8 MiB a frame in each build and each mode, which is the constant, and about 1.4 to
  1.5 ms at p50 (7.5 and 7.6 against 9.0 over the current `dist/`, unset, two runs each; the
  time moves with the load where the allocation does not). A re-run today is on 0.3.2, so
  the install line above wants `@alcalzone/ansi-tokenize@0.3.2` added to it for a figure
  that holds. That holds one package and not the tree: Ink pins nothing beneath it, and
  every other caret under it can drift the same way, so the surer record of a run is its
  `package-lock.json`, or an install with `--before` and the date of the run (SIG-932
  took the first: `docs/ink-opentui/package-lock.json`). 0.4.0 (published the same day)
  is outside Ink's `^0.3.1`.

### The charts pinned

`common.mjs` draws every frame's four charts once, before anything is timed, from a
machine of its own with the same seed, and hands each frame its strings. The frame then
only writes them in. The comparison is then between Ink and OpenTUI and not between
whichever string charts sigil had that day: it is the same over `8ef43a29`'s `dist/` and
the current one, Ink 10.0 MiB and OpenTUI 0.3 to 0.4 both times, run alternately twice
each, with the charts drawn live in the pre-pass and with the strings read back from a
file the first run wrote. That file was a mechanism of its own and is not in the scripts:
the pre-pass already says everything the file did. `createFeed()` takes the colour level
the framework gets its strings at, 3 for Ink and 0 for OpenTUI as before, and is no
longer given `drawCharts()`.

The changes to the three scripts, hunk headers as `diff -u` printed them and the unchanged lines
between hunks left out, so it reads as a patch and does not apply as one. `charts-only.mjs` passes its `level` to
`createFeed()` and is otherwise as it was:

```diff
--- common.mjs
@@ -1,5 +1,7 @@
 // What both comparisons share with sigil's stress workload: the machine, the
-// sort, the history and the chart strings. SIGIL is the repository's root.
+// sort and the history. The chart strings are drawn here too, once, before
+// anything is timed, so what a frame costs is the framework's and not the
+// charts'. SIGIL is the repository's root.
 const root = process.env.SIGIL;
@@ -22,7 +24,7 @@
 /** A reading a frame: the machine moved, the rows sorted by CPU, the history pushed. */
-export function createFeed() {
+function createReadings() {
@@ -87,3 +89,25 @@
     p.name,
   ];
 }
+
+/** The mount's reading, the warm-up and the measured frames, and one over. */
+const READINGS = 1 + WARMUP + FRAMES + 1;
+
+/** Every frame's four charts, drawn from a machine of their own before the run. */
+function freezeCharts(level) {
+  const ansi = createAnsi({ level });
+  const next = createReadings();
+  return Array.from({ length: READINGS }, () => drawCharts(next(), ansi));
+}
+
+/** A reading a frame, with the frame's frozen `charts` on it. */
+export function createFeed(level) {
+  const frozen = freezeCharts(level);
+  const next = createReadings();
+  let n = 0;
+  return () => {
+    const charts = frozen[n++];
+    if (!charts) throw new Error('more readings than were frozen');
+    return { ...next(), charts };
+  };
+}
--- ink-stress.mjs
@@ -3,9 +3,7 @@
   BODY_ROWS,
   cells,
   CHART_ROWS,
-  createAnsi,
   createFeed,
-  drawCharts,
   FRAMES,
@@ -19,7 +17,6 @@
 const h = React.createElement;
-const ansi = createAnsi({ level: 3 });
 const incremental = process.argv.includes('--incremental');
@@ -36,7 +33,7 @@
-const step = createFeed();
+const step = createFeed(3);
@@ -55,7 +52,7 @@
-  const [cpu, net, bars, mem] = drawCharts(data, ansi);
+  const [cpu, net, bars, mem] = data.charts;
--- ot-stress.mjs
@@ -3,9 +3,7 @@
   BODY_ROWS,
   cells,
   CHART_ROWS,
-  createAnsi,
   createFeed,
-  drawCharts,
   FRAMES,
@@ -18,8 +16,6 @@
 import { getHeapStatistics } from 'node:v8';

-// a text renderable takes no escape sequences, so the charts go in uncoloured
-const ansi = createAnsi({ level: 0 });
 const cli = process.argv.includes('--cli');
@@ -62,7 +58,8 @@
-const step = createFeed();
+// a text renderable takes no escape sequences, so the charts go in uncoloured
+const step = createFeed(0);
@@ -104,7 +101,7 @@
-  drawCharts(data, ansi).forEach((chart, i) => (chartTexts[i].content = chart));
+  data.charts.forEach((chart, i) => (chartTexts[i].content = chart));
```

Two sets of three rounds, each round running the sigil stress workload and the monitor,
then the four scripts as printed above, then the four pinned, in that order, over the
current build. Frame p50 in ms, and what was allocated. Set A ran first, with the load at
the start of its rounds 5.4, 4.7 and 4.9, and with a variant of `common.mjs` that read
the pinned strings back from a file written once, which the scripts above do not; set B is
the scripts as printed, after the merge of #882 into this branch and a rebuild, with the
load at 55.7, 28.5 and 15.6 and falling, the machine being busy with other builds.

| script                  | A1   | A2   | A3    | B1   | B2   | B3   | allocated        |
| ----------------------- | ---- | ---- | ----- | ---- | ---- | ---- | ---------------- |
| sigil stress            | 3.36 | 3.35 | 3.21  | 6.54 | 3.26 | 3.26 | 8.7 to 8.8 MiB   |
| sigil monitor           | 2.63 | 2.66 | 2.57  | 2.89 | 2.57 | 2.57 | 6.4 MiB          |
| Ink                     | 7.92 | 7.46 | 9.04  | 7.52 | 7.40 | 7.38 | 15.1 to 15.2 MiB |
| Ink, pinned             | 6.01 | 5.10 | 5.63  | 5.09 | 5.07 | 5.13 | 10.0 MiB         |
| Ink incremental         | 9.92 | 9.56 | 10.10 | 9.66 | 9.41 | 9.44 | 20.4 to 20.5 MiB |
| Ink incremental, pinned | 7.39 | 7.28 | 7.92  | 7.34 | 7.20 | 7.33 | 15.2 to 15.3 MiB |
| OpenTUI test            | 3.02 | 2.80 | 3.10  | 2.84 | 2.76 | 2.78 | 5.5 to 5.6 MiB   |
| OpenTUI test, pinned    | 0.72 | 0.72 | 0.74  | 0.72 | 0.72 | 0.72 | 0.3 to 0.4 MiB   |
| OpenTUI CLI             | 2.86 | 2.72 | 2.99  | 2.81 | 2.70 | 2.69 | 5.5 to 5.6 MiB   |
| OpenTUI CLI, pinned     | 1.83 | 1.84 | 1.86  | 1.85 | 1.83 | 1.84 | 0.3 to 0.4 MiB   |

The 0.3 against 0.4 is the one thing the two sets disagree about, and it is a rounding:
OpenTUI's pinned frame allocated 0.26 to 0.34 MiB with the scripts as printed, and A's
variant, which also held the file's strings in memory, read a little higher. The stress
frame in B1 is 6.54 ms because the load was 56 when it ran, with a p99 of 25 ms, and it
is left in; the frameworks beside it did not move, which is the argument for pairing
within a round that SIG-923 made.

The bytes were 15,955, 11,265 and 16,376, the same pinned and not. How much of
SIG-923's gap to OpenTUI was the charts: about 5.2 of OpenTUI's 5.5 to 5.6 MiB, and 2.0 to
2.3 of its test renderer's 2.8 to 3.0 ms, where the CLI renderer, which has a write path of
its own to pay for, had about 1 ms of it. For Ink they were 5.2 MiB and 2.3 to 2.5 ms. All
of that was sigil's string charts and none of it either framework's, and it hid
OpenTUI's frame: paired within each round (leaving out B1) the stress frame is 4.3 to 4.7
times OpenTUI's test renderer and 1.7 to 1.8 times its CLI renderer, where SIG-923 had
1.0 to 2.3 and a median of 1.3 for the test renderer, and 1.0 to 1.2 over these rounds'
unpinned scripts. Against Ink it is 1.5 to 1.8 times faster pinned, and 2.2 to 2.8
unpinned, and allocates 87% of what Ink does pinned, where it was 57%. The two frames
are still not alike: sigil's draws the charts as live elements and holds a windowed
thousand-row table, and the other two are handed strings and a pool of rows.

`charts-only.mjs`, which draws the four charts alone, prints 0.1 to 0.2 MiB less over
the pinned `common.mjs` than the 8.8, 8.7, 5.4 and 5.3 recorded above (5.2 to 5.4 on the
current build, 8.5 and 8.7 on `8ef43a29`'s), from the pre-pass having run the chart code
first. The figures above are the unpinned ones and are not corrected.

One control run, Ink pinned over `8ef43a29` with the charts drawn live, read a p99 of 49 ms
and a p50 of 6.2, against 5.2 to 5.9 in the other seven: a stall from something else on the
machine, kept because dropping the one that looks wrong is how a table comes to look
better than its runs.

## A pinned install, and a like-for-like frame (SIG-932, SIG-933)

Run on 2026-12-07 on the same node 26.10.0 and Apple M5 Pro, against this branch's
build of sigil (its base is `adcf2542`). The scripts are files now, in
`docs/ink-opentui/`, and are the ones to run: the three printed above are what SIG-290
and SIG-923 ran, and the diff after them is SIG-927's.

### The install is a lockfile (SIG-932)

SIG-926 found that Ink's tree moves under it: 41.4 MiB a frame was
`@alcalzone/ansi-tokenize` 0.3.1, and 0.3.2 was 22.8 MiB less. Ink pins nothing beneath
itself, so the fix that holds is to pin all of it. There were two ways, and the lockfile
was taken over `npm install --before=<date>`:

- **A lockfile names each tarball by its hash, and a date names a tree only while the
  registry agrees about it.** `--before` resolves at install time from the registry's
  publish times, so it holds until a version is unpublished, republished or re-tagged,
  and it says nothing about what a tarball contains. `npm ci` over a lockfile installs
  exactly the recorded tarballs, checks each against its `integrity`, and refuses to run
  when `package.json` and the lockfile disagree. A figure that has to be repeated six
  weeks on wants the stronger of the two.
- **It is the tree the recorded runs used.** A fresh `npm install` of
  `ink@8.0.0 react@19.3.1 @opentui/core@0.8.3` into an empty directory today gave a
  `package-lock.json` whose `diff` against the one SIG-927's runs installed on 2026-12-06
  is empty, apart from the `name` field: `@alcalzone/ansi-tokenize` 0.3.2,
  react-reconciler 0.34.0, yoga-layout 3.2.1. SIG-290's tree is not this one, and what
  reproduces it is `--before=2026-11-10` or 0.3.1 added beside, as SIG-926 recorded.
- **It carries every platform's native package.** `@opentui/core` brings one
  `@opentui/core-<os>-<cpu>` per platform as an optional dependency, and the lockfile
  lists all eight with their hashes, so the same file installs on every platform CI runs
  and on this one.

`docs/ink-opentui/` is not a workspace member and nothing reads it as one:
`pnpm-workspace.yaml` globs `demos`, `examples/*`, `packages/*` and `website` and no
more, Dependabot's `directory` is `/`, and the `pinned dependencies` test names the
manifests it checks. Its `package.json` is `private` and names Ink and OpenTUI at the
exact versions. It is **copied out and installed in the copy, never in place**, so no
`node_modules` appears in the repository and no workspace manifest or lockfile sees Ink:

```
cp -R docs/ink-opentui <an empty directory>
cd <that directory>
npm ci
SIGIL=<this repository> sh run.sh 6
```

`pnpm build` has to have run in the repository first, and node is 26.10.0: the scripts
import the machine and the stress workload from `examples/` and the charts from
`packages/sigil/dist`. OpenTUI runs through node's FFI, so Bun is not involved. `run.sh`
prints the load average before and after each round, because a loaded machine moves the
times and does not move the bytes or the allocation.

### What was not alike, and what is (SIG-933)

After SIG-927 the frames differed in three ways, all of which favoured the others:

|                 | sigil                                          | Ink and OpenTUI                                                 |
| --------------- | ---------------------------------------------- | --------------------------------------------------------------- |
| the four charts | live elements, drawn in the frame              | strings, drawn before the run                                   |
| the sort        | `DataTable` sorts a thousand rows in the frame | the rows were sorted by the feed, outside the timed frame       |
| the rows        | a window of 41 over a thousand                 | the first 41 (Ink 41, and one of them shrunk to nothing, below) |

The frames now match **from both sides, because each difference is on a different
side.** The charts are the sigil side: Ink and OpenTUI have no chart component to give a
live frame of their own, and that was SIG-923's problem in the first place, so sigil is
handed the strings (`createStress({ strings })`, which puts each chart's panel around a
`text` holding them). The sort is the other side: the feed hands over the rows as the
machine has them and `sortRows()` sorts them in the frame, in each script's own code, as
the `DataTable` does in its. The window needed nothing, since an app holding a thousand
rows and drawing the first 41 is what the Ink and OpenTUI scripts already were; what a
windowed table does that theirs do not is the `DataTable`'s own, below.

Three things turned up when the three screens were printed and compared, which is the
check worth repeating when a frame is changed:

- **The first version of sigil's strings were wrapped.** A `Panel` pads one cell each
  side, and the strings are as wide as a panel's inner width, 48, so every row of the
  line chart and the bar chart broke onto two. The frame looked fine in its bytes and its
  time. The text panels are `padding: 0` now, which is the width a border alone leaves, as
  in the others, and `the strings it is given` in `examples/system-monitor/test/stress.test.js`
  draws a string of exactly that width and asks for it whole. Sabotaged by putting the
  padding back, it fails on the first row.
- **Ink drew one row of the table short, in the middle.** Its panel has its title as a row
  inside the border, where the other two put it on the border, so 40 rows fit and the
  script handed it 41. What was measured is that one row from the middle of the list was
  missing from its screen and the 41st was there; the likely cause is Yoga's shrink rounding
  one row to no height, which was not looked into further. It is 40 rows now (`BODY_ROWS - 1`), and the screen is what OpenTUI's is.
- **Ink's `incrementalRendering` writes 11,266 B a frame now, where it wrote 11,265**, and
  the other two are as they were. Not looked into: it is one byte.

The screens at the third reading, printed from each (OpenTUI's `captureCharFrame()`, Ink's
last write with the escape sequences stripped, sigil's from a test terminal): the process
ids of the first 40 rows are identical in the three, OpenTUI's and sigil's 41 are identical,
and the four chart panels are the same text in OpenTUI and in sigil once the spaces and
rules are taken out.

What is still not the same, and is not meant to be:

- **The table is a component in sigil and hand-written rows in the others.** Neither Ink
  nor OpenTUI ships one, so there is nothing to give them. sigil's carries a sort
  indicator, a selection column and a scrollbar, and builds keyed rows for the window; that
  is what an app gets by using it, and it is in the frame.
- **Ink's strings are coloured and sigil's and OpenTUI's are not.** A `text` paints no
  escape sequence, so the colour of Ink's is a cost of Ink's (the tokenizer) and not of
  sigil's. It is also why sigil's bytes are not comparable: 3,545 B a frame is the
  uncoloured one.
- **The frame's ends are each framework's own**: Ink from the state update to `onRender`,
  which includes a scheduler hop; OpenTUI's test renderer from writing the renderables to
  the end of `renderOnce()`, which writes nowhere; sigil's `view.frame()` into a terminal
  that only counts. That is as SIG-290 had it.
- **The measured windows are one reading apart.** sigil's `measureFrames()` takes the mount,
  one frame it does not time, thirty of warm-up and then three hundred, which is readings 33
  to 332; the scripts take the mount, thirty and three hundred, 32 to 331. Two hundred and
  ninety-nine of the frames are the same readings, and no median moved by it.
- **Ink is on React's development build unless `NODE_ENV` says otherwise, and that is the
  one input the lockfile does not pin** (found in review). `NODE_ENV` unset selects it, it
  is what every figure here and since SIG-290 has been, and it costs Ink about a third of
  its frame: 5.4 to 6.3 ms against 3.5 to 4.4 ms over the same readings, and 10.0 MiB
  against 8.5. `run.sh` clears it for the runs that have always been quoted and runs Ink
  again with it set to `production`, as a deployed app is. sigil and OpenTUI do not read it.
- **Allocation is V8's heap and nothing else.** It is `total_allocated_bytes`, so what
  OpenTUI's native side allocates is not in its 0.4 to 0.5 MiB, and reading the counter
  twice with nothing between costs about 0.1 MiB, a quarter of that figure. Both understate
  the gap to sigil.

### The numbers

Twenty-two rounds in four sets. Each round runs sigil's frame with the strings, the stress
workload as it was (`benchmark.js --only stress`, live charts), then Ink, Ink incremental
and OpenTUI on its two renderers, in that order, on a machine other builders were using:
the load average (1 minute) at the start of each round is in the tables, and the figures to
trust are the bytes and the allocation. Set A ran with the Ink script before it was cut to
40 rows (its Ink allocated 10.2 MiB, not 10.0), and B and C are the scripts as committed
before the review. Set D is the final `run.sh`, which also runs Ink with `NODE_ENV=production`,
on the quietest the machine was (load 6 to 22). Frame p50 in ms, sets A to C:

| round | load at start | sigil, strings | sigil, live charts | Ink   | Ink incremental | OpenTUI test | OpenTUI CLI |
| ----- | ------------- | -------------- | ------------------ | ----- | --------------- | ------------ | ----------- |
| A1    | 22.57         | 2.54           | 3.22               | 5.56  | 7.51            | 0.97         | 1.97        |
| A2    | 19.10         | 2.54           | 3.28               | 5.63  | 8.01            | 0.87         | 1.97        |
| A3    | 17.79         | 2.52           | 3.53               | 5.93  | 10.23           | 0.91         | 1.72        |
| A4    | 24.91         | 2.74           | 3.39               | 5.93  | 7.90            | 0.89         | 1.13        |
| A5    | 23.56         | 2.65           | 3.52               | 7.18  | 8.49            | 0.89         | 1.95        |
| A6    | 33.25         | 2.53           | 3.39               | 10.22 | 10.50           | 0.88         | 1.97        |
| B1    | 52.27         | 9.79           | 14.27              | 25.94 | 28.58           | 3.91         | 3.71        |
| B2    | 66.71         | 9.67           | 13.11              | 22.87 | 9.41            | 1.06         | 1.72        |
| B3    | 83.23         | 3.19           | 4.04               | 6.31  | 9.01            | 1.03         | 2.20        |
| B4    | 64.65         | 3.20           | 4.48               | 6.83  | 9.35            | 1.16         | 1.45        |
| B5    | 48.67         | 3.20           | 4.12               | 6.95  | 10.53           | 1.15         | 1.41        |
| B6    | 37.66         | 2.94           | 3.86               | 6.80  | 8.67            | 1.03         | 1.50        |
| C1    | 23.60         | 3.48           | 4.56               | 7.36  | 10.51           | 1.86         | 1.95        |
| C2    | 19.73         | 4.63           | 6.35               | 12.66 | 23.44           | 2.56         | 2.46        |
| C3    | 61.11         | 4.70           | 7.04               | 11.34 | 11.06           | 1.21         | 1.38        |
| C4    | 47.03         | 3.46           | 4.55               | 7.00  | 10.60           | 3.40         | 3.40        |

Set D, final scripts, with Ink's production build beside its development one:

| round | load at start | sigil, strings | sigil, live charts | Ink   | Ink, production | Ink incremental | Ink incremental, production | OpenTUI test | OpenTUI CLI |
| ----- | ------------- | -------------- | ------------------ | ----- | --------------- | --------------- | --------------------------- | ------------ | ----------- |
| D1    | 5.88          | 3.08           | 3.68               | 5.84  | 3.83            | 8.52            | 5.62                        | 0.92         | 1.03        |
| D2    | 5.91          | 2.61           | 3.27               | 5.38  | 3.53            | 7.76            | 5.42                        | 0.87         | 1.03        |
| D3    | 7.36          | 2.65           | 3.32               | 5.20  | 7.46            | 7.97            | 8.79                        | 1.62         | 1.76        |
| D4    | 21.73         | 4.52           | 6.67               | 10.12 | 3.63            | 10.85           | 6.17                        | 1.03         | 1.21        |
| D5    | 21.94         | 2.82           | 3.59               | 5.66  | 4.37            | 8.90            | 6.60                        | 1.10         | 1.36        |
| D6    | 15.93         | 2.99           | 4.36               | 6.27  | 4.44            | 8.73            | 6.20                        | 1.14         | 1.23        |

The paired ratios, round against round, which is the comparison a loaded machine permits.
Rounds B1 and B2 are left out of every range below: sigil's frame was 9.7 and 9.8 ms in
them, three times its figure anywhere else, and in B2 Ink's incremental frame came out
faster than sigil's, which is the machine and not a framework. That leaves twenty rounds
(A, B3 to B6, C, D) except for Ink's production build, which only set D ran.

- **Ink's frame, development build, is 1.9 to 2.7 times sigil's in nineteen of the twenty,
  median 2.2.** The twentieth is A6, at 4.0, where Ink's own frame jumped from 5.9 to 10.2 ms.
  With `incrementalRendering` it is 2.4 to 5.1 times, median 3.0.
- **Ink's frame on its production build is about 1.4 times sigil's**, 1.2 to 1.6 in the four
  rounds of set D where neither stalled (D1, D2, D5, D6) and 0.8 and 2.8 in D3 and D4, where
  one frame ran at twice its figure in the other rounds. With `incrementalRendering` it is 1.8
  to 2.3 times in the same four, median 2.1. **That is the honest figure for what sigil
  costs against Ink as an app would run it, and 2.2 is the one for the development build the
  earlier comparisons used.**
- **OpenTUI's test renderer, which paints and diffs and writes nowhere, is 1.0 to 4.4 times
  faster than sigil's frame over the twenty rounds, median 2.8,** and 2.6 to 3.1 in the middle
  half of them. A sub-millisecond frame is the one a neighbour moves most easily: in C1 to C4 its
  p50 was 1.2 to 3.4 ms and in D3 1.6, and the extremes are those rounds and the ones where
  sigil's frame stalled (D4).
- **Its CLI renderer, which writes the frame, is 1.0 to 3.7 times faster than sigil's, median
  1.9.** Its own p50 comes in two sizes from run to run, about 1.0 to 1.4 ms and about 1.7 to
  2.2 ms, which is why this is the wider of the two ranges.
- **The live charts are 1.2 to 1.5 times the frame with the strings**, in every one of the
  twenty-two rounds (median 1.3).

Allocation did not move between rounds within one script, and is the figure to trust:

| per frame                                | allocated                                | bytes written              |
| ---------------------------------------- | ---------------------------------------- | -------------------------- |
| sigil, the strings                       | 6.2 to 6.3 MiB                           | 3,545 B                    |
| sigil, live charts (SIG-927's workload)  | 7.9 to 8.1 MiB                           | about 3.9 KiB              |
| Ink, development build                   | 10.0 to 10.1 MiB (10.2 in set A)         | 15,955 B                   |
| Ink, production build                    | 8.4 to 8.5 MiB                           | 15,955 B                   |
| Ink, `incrementalRendering`, development | 15.3 to 15.4 MiB (15.4 to 15.5 in set A) | 11,266 B (11,265 in set A) |
| Ink, `incrementalRendering`, production  | 13.7 MiB                                 | 11,266 B                   |
| OpenTUI, test renderer                   | 0.4 to 0.5 MiB                           | none written               |
| OpenTUI, CLI renderer                    | 0.4 to 0.6 MiB                           | 16,376 B                   |

So sigil allocates 62% of what Ink does on the development build and 74% on production
(41% and 46% of its incremental mode), and **twelve to sixteen times what OpenTUI does**, or
fifteen to twenty with the counter's own 0.1 MiB taken off its figure; it writes 22% of
Ink's bytes and 22% of OpenTUI's CLI renderer's, with the caveat above that sigil's chart
strings are uncoloured.

Where sigil's frame goes, from the strings alone (four text panels and no table), the table
alone (SIG-378's `charts: false`) and the two together, three runs each at load 22, with
the table and the strings re-measured in review to 5.2 to 5.3 MiB and 2.3:

| workload         | frame p50       | allocated      | bytes   |
| ---------------- | --------------- | -------------- | ------- |
| four text panels | 1.16 to 1.21 ms | 2.2 to 2.3 MiB | 1,235 B |
| the table        | 1.54 to 1.65 ms | 4.9 to 5.3 MiB | 3,303 B |
| both             | 2.50 to 2.58 ms | 6.0 to 6.3 MiB | 3,545 B |

The parts sum to 7.1 to 7.6 MiB against 6.0 to 6.3 for the whole, which was not looked into, and
the allocation moves by 0.1 to 0.3 MiB with what the process has already run. Four text
elements whose strings change every frame cost about 2.2 MiB and 1.2 ms in sigil, where
OpenTUI's whole frame is 0.4 to 0.5 MiB and 0.9 to 1.2 ms. That is the part of the comparison
with nothing in it to explain it away, and it is a ticket's worth of question rather than an
answer here: what a `text` allocates to measure, wrap and paint fourteen rows of changed
text forty-eight columns wide.

**What the comparison says now, in one place.** With the charts as the same strings and the
sort in every frame, a sigil frame is about 2.2 times faster than Ink's development build
and about 1.4 times faster than its production build (3.0 and 2.1 times for incremental
mode), about 2.8 times slower than OpenTUI's test renderer and about 1.9 times slower than its
CLI renderer; it allocates 62 to 74% of Ink's and about thirteen times OpenTUI's, and writes a
fifth of the bytes of either. SIG-927's 4.3 to 4.7 times for the test renderer was about 1.3
times the live charts, about 1.1 times the sort OpenTUI was not paying for (`sortRows()` is
0.11 ms of its 0.9, measured alone), and the rest, about 3, the frameworks and the machine's
drift between days.
