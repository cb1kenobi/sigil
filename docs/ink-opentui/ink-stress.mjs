// node ink-stress.mjs [--incremental]
import {
  BODY_ROWS,
  cells,
  CHART_ROWS,
  createFeed,
  FRAMES,
  H,
  percentile,
  sortRows,
  W,
  WARMUP,
  WIDTHS,
} from './common.mjs';
import { Box, render, Text } from 'ink';
import { PassThrough } from 'node:stream';
import { getHeapStatistics } from 'node:v8';
import React, { useState } from 'react';

const h = React.createElement;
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

const step = createFeed(3);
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
  const [cpu, net, bars, mem] = data.charts;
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
      // Ink's panel has its title as a row of its own inside the border, where the
      // others have it on the border: one row fewer fits, and a 41st was laid out and
      // squeezed to nothing by Yoga's shrink, which drew one row from the middle short
      ...sortRows(data.rows)
        .slice(0, BODY_ROWS - 1)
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
