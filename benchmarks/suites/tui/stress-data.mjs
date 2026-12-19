/**
 * What the stress frame shares between sigil and Ink: the machine, the history, the
 * sort and the chart strings. Moved here from `docs/ink-opentui/common.mjs`
 * (SIG-933's frame) and changed in one way only: it finds the repository by where
 * this file is, where the old one asked for `SIGIL` to be set.
 *
 * The strings are drawn once, before anything is timed, so what a frame costs is the
 * framework's and not the charts'. The sort is not: it is every framework's own
 * work in the frame, as it is the `DataTable`'s in sigil.
 */
import { createAnsi } from '@ttylabs/sigil/ansi';
import * as charts from '@ttylabs/sigil/components';
/** A module of this repository, by its path from the root: a file URL, so a drive letter imports. */
const load = (path) => import(new URL(`../../../${path}`, import.meta.url).href);
const { createMachine } = await load('examples/system-monitor/stress/machine.js');
const { formatBytes } = await load('examples/system-monitor/src/data.js');
export { formatBytes };

export const W = 200;
export const H = 60;
export const CHART_ROWS = 16;
export const FRAMES = 300;
export const WARMUP = 30;
/** The rows of the table that fit, with the title on the border: the border and the heading are not rows. */
export const BODY_ROWS = H - CHART_ROWS - 3;
export const WIDTHS = [7, 13, 6, 6, 9];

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
function drawCharts({ hist, snap }, ansi) {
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
export const READINGS = 1 + WARMUP + FRAMES + 1;

/**
 * Every frame's four charts, drawn from a machine of their own before the run, at
 * a colour level. sigil's stress workload is given the same set (`strings`).
 *
 * @param {0 | 1 | 2 | 3} level
 * @param {number} [count] - How many readings.
 */
export function freezeCharts(level, count = READINGS) {
  const ansi = createAnsi({ level });
  const next = createReadings();
  return Array.from({ length: count }, () => drawCharts(next(), ansi));
}

/**
 * A reading a frame, with the frame's frozen `charts` on it.
 *
 * @param {0 | 1 | 2 | 3} level
 * @param {number} [count]
 */
export function createFeed(level, count = READINGS) {
  const frozen = freezeCharts(level, count);
  const next = createReadings();
  let n = 0;
  return () => {
    const charts = frozen[n++];
    if (!charts) {
      throw new Error('more readings than were frozen');
    }
    return { ...next(), charts };
  };
}
