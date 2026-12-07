// node sigil-stress.mjs
//
// sigil's stress frame, given the chart strings Ink and OpenTUI are given: the four
// panels hold a `text` each, and the thousand-row DataTable is the one the stress
// workload has, which sorts every reading in the frame and builds the rows in view.
// The strings are the uncoloured set OpenTUI gets, which is what sigil's text would
// draw of the coloured one: it does not paint an escape sequence.
import { FRAMES, freezeCharts, percentile, WARMUP, W, H } from './common.mjs';

const root = process.env.SIGIL;
const { createStress } = await import(`${root}/examples/system-monitor/stress/app.js`);
const { measureFrames } = await import(`${root}/examples/system-monitor/stress/measure.js`);

const { frames } = await measureFrames(createStress({ strings: freezeCharts(0) }), {
  columns: W,
  frames: FRAMES,
  rows: H,
  warmup: WARMUP,
});
const of = (key) => frames.map((f) => f[key]);
console.log(
  `sigil: p50 ${percentile(of('ms'), 50).toFixed(2)} ms, p99 ${percentile(of('ms'), 99).toFixed(2)} ms, ` +
    `${percentile(of('bytes'), 50)} B a frame, ${(percentile(of('allocated'), 50) / 2 ** 20).toFixed(1)} MiB allocated`
);
process.exit(0);
