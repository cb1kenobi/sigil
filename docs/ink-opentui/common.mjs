// What the comparison shares between sigil's stress workload and the two
// frameworks: the machine, the history, the sort and the chart strings. The
// strings are drawn here, once, before anything is timed, so what a frame costs
// is the framework's and not the charts'. The sort is not: it is every
// framework's own work in the frame, as it is the DataTable's in sigil's.
// SIGIL is the repository's root, and `pnpm build` has to have run in it.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.SIGIL;
if (!root) {
  throw new Error('Set SIGIL to the repository root, built');
}
/** A module of the repository, by its path from the root: a file URL, so a drive letter imports. */
export const load = (path) => import(pathToFileURL(join(root, path)).href);
const { createMachine } = await load('examples/system-monitor/stress/machine.js');
const { formatBytes } = await load('examples/system-monitor/src/data.js');
export const charts = await load('packages/sigil/dist/components.mjs');
export const { createAnsi } = await load('packages/sigil/dist/ansi.mjs');
export { formatBytes };

export const W = 200;
export const H = 60;
export const CHART_ROWS = 16;
export const FRAMES = 300;
export const WARMUP = 30;
/** The rows of the table that fit, with the title on the border: the border and the heading are not rows. */
export const BODY_ROWS = H - CHART_ROWS - 3;
export const WIDTHS = [7, 13, 6, 6, 9];

export function percentile(values, p) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

/** The table's order: busiest first. Called in the frame, on all of the rows. */
export function sortRows(rows) {
  return [...rows].sort((a, b) => b.cpu - a.cpu);
}

/** A reading a frame: the machine moved and the history pushed. The rows are as the machine has them. */
function createReadings() {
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
    return { hist, rows: snap.processes, snap };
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

/** The mount's reading, the warm-up and the measured frames, and one over. */
const READINGS = 1 + WARMUP + FRAMES + 1;

/**
 * Every frame's four charts, drawn from a machine of their own before the run, at
 * a colour level. sigil's stress workload is given the same set (`strings`).
 */
export function freezeCharts(level) {
  const ansi = createAnsi({ level });
  const next = createReadings();
  return Array.from({ length: READINGS }, () => drawCharts(next(), ansi));
}

/** A reading a frame, with the frame's frozen `charts` on it. */
export function createFeed(level) {
  const frozen = freezeCharts(level);
  const next = createReadings();
  let n = 0;
  return () => {
    const charts = frozen[n++];
    if (!charts) throw new Error('more readings than were frozen');
    return { ...next(), charts };
  };
}
