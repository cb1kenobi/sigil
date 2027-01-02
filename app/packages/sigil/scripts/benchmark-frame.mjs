/**
 * What a frame costs as the tree grows: idle, one prop, one text edit.
 *
 *   pnpm build && node packages/sigil/scripts/benchmark-frame.mjs
 *   pnpm build && node packages/sigil/scripts/benchmark-frame.mjs 1000 4000 16000
 *   pnpm build && node packages/sigil/scripts/benchmark-frame.mjs --stats
 *
 * Run by hand, like `benchmark-paint-cull.mjs`, and committed for the reason that
 * one is: a number in a pull request is a claim the next reader has to trust, and
 * a script they can run is one they can check. It is deliberately not in the
 * suite -- sixteen thousand rows is seconds of build, and what the suite pins
 * instead is a **count** (`test/renderer/settle-styles.test.ts`), which is the
 * same claim without a clock.
 *
 * SIG-392's harness: `runApp()` on an 80x24 test terminal over a column of n
 * rows, each `box(text, text)`, the median of seven frames per cell. Three
 * columns, because they answer different questions. An idle `frame()` and a
 * `setProp('color')` on one leaf are what the style write-back decides, and both
 * should be flat in n. A `setText()` on one leaf runs the whole flex pass --
 * layout keeps nothing between frames -- and is **not** flat; that is SIG-771's.
 *
 * `--stats` runs the same frames with `gatherStats: true`, which the debug overlay
 * needs the app to pass: every frame then walks every element once more to count
 * them (SIG-778), so the first two columns rise with n where they were flat.
 *
 * Imports `dist/` rather than `src/`, for the reason the probe does: what ships
 * is what should be measured. Run it before and after a change, interleaved with
 * nothing else on the machine, and compare ranges rather than single numbers.
 */
import { runApp } from '../dist/app.mjs';
import { box, text } from '../dist/element.mjs';
import { createTestTerminal } from '../dist/testing.mjs';

const STATS = process.argv.includes('--stats');
const SIZE_ARGS = process.argv.slice(2).filter((arg) => arg !== '--stats');
const SIZES = SIZE_ARGS.length > 0 ? SIZE_ARGS.map(Number) : [1000, 4000, 16000];
const SAMPLES = 7;
const ROUNDS = 3;

/** @param {number[]} values */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

/**
 * Builds the app and times the three kinds of frame.
 *
 * @param {number} rows
 * @returns {Promise<{ idle: number, prop: number, text: number }>}
 */
async function measure(rows) {
  let leaf;
  const term = createTestTerminal({ columns: 80, rows: 24 });
  const app = runApp(
    () => {
      const list = [];
      for (let i = 0; i < rows; i++) {
        const left = text(`row ${i}`);
        if (i === rows >> 1) {
          leaf = left;
        }
        list.push(box({}, left, text(`value ${i}`)));
      }
      return box({ 'flex-direction': 'column' }, ...list);
    },
    { detect: false, gatherStats: STATS, terminal: term.terminal }
  );
  const frame = () => app.view.frame();

  // the first frame resolves every style and is the one nobody is asking about
  frame();
  frame();

  const time = (change) => {
    const samples = [];
    for (let i = 0; i < SAMPLES; i++) {
      change?.(i);
      const start = performance.now();
      frame();
      samples.push(performance.now() - start);
    }
    return median(samples);
  };

  const result = {
    idle: time(),
    prop: time((i) => leaf.setProp('color', i % 2 ? 'red' : 'green')),
    text: time((i) => leaf.setText(i % 2 ? 'row a' : 'row b')),
  };
  app.exit();
  await app.exited;
  return result;
}

/** @type {Map<number, { idle: number[], prop: number[], text: number[] }>} */
const table = new Map(SIZES.map((n) => [n, { idle: [], prop: [], text: [] }]));

// interleaved rather than batched: two batches minutes apart disagree with each
// other on a machine that is doing anything else
for (let round = 0; round < ROUNDS; round++) {
  for (const rows of SIZES) {
    const got = await measure(rows);
    const into = table.get(rows);
    into.idle.push(got.idle);
    into.prop.push(got.prop);
    into.text.push(got.text);
  }
}

/** @param {number[]} values */
const range = (values) =>
  `${median(values).toFixed(2)} (${Math.min(...values).toFixed(2)}-${Math.max(...values).toFixed(2)})`;

console.log(
  `${STATS ? 'with gatherStats: ' : ''}median of ${SAMPLES} frames, ${ROUNDS} rounds: ms, then (min-max across rounds)`
);
console.log('rows'.padEnd(8) + 'idle frame'.padEnd(26) + 'setProp color'.padEnd(26) + 'setText');
for (const [rows, got] of table) {
  console.log(
    String(rows).padEnd(8) +
      range(got.idle).padEnd(26) +
      range(got.prop).padEnd(26) +
      range(got.text)
  );
}
