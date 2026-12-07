// node --no-warnings ot-stress.mjs [--cli]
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
import { BoxRenderable, createCliRenderer, TextRenderable } from '@opentui/core';
import { createTestRenderer } from '@opentui/core/testing';
import { PassThrough, Writable } from 'node:stream';
import { getHeapStatistics } from 'node:v8';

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

// a text renderable takes no escape sequences, so the charts go in uncoloured
const step = createFeed(0);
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
  const rows = sortRows(data.rows);
  data.charts.forEach((chart, i) => (chartTexts[i].content = chart));
  panels[0].title = `cpu · ${data.hist.cpu.at(-1).toFixed(0)}%`;
  panels[2].title = `cores · ${data.snap.cores.length}`;
  procs.title = `processes · ${data.rows.length}`;
  pool.forEach((texts, i) => {
    const values = rows[i] ? cells(rows[i]) : ['', '', '', '', '', ''];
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
