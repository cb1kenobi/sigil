/**
 * What a live tree costs a frame, with and without an `updateRow` (SIG-816).
 *
 *   pnpm build && node packages/sigil/scripts/benchmark-tree-list-view.mjs
 *   pnpm build && node packages/sigil/scripts/benchmark-tree-list-view.mjs 200 1000
 *
 * Run by hand and committed for the reason `benchmark-frame.mjs` is: a number in a
 * pull request is a claim the next reader has to trust, and a script they can run is
 * one they can check. Not in the suite, since it is a clock; what the suite pins
 * instead is a count of what is built (`test/components/tree-list-view.test.ts`).
 *
 * The workload is a process tree sampled once a second, which is the caller the
 * ticket asked to wait for: every reading hands the tree a new object for **every**
 * node, with the same values and a new CPU figure in the text, over a tree that is
 * all open and 24 rows tall. One side passes no `updateRow` and builds each replaced
 * node's row again; the other passes the hook and writes the figure into the row it
 * has. Both are the same component over the same data in the same process, so the
 * only difference is the one prop.
 *
 * Reported per reading, as the median of the frames that follow `items.set()` and
 * a settled frame: the milliseconds, the rows `row` built, and -- from a second pass
 * with `gatherStats` on, which costs a walk of the tree and so is not the timed one --
 * how many elements the frame changed and restyled. A third pass changes the tree's
 * shape, a branch opened and closed, which the hook must not make slower.
 *
 * Interleaved rather than batched, for the reason `benchmark-frame.mjs` gives.
 * Imports `dist/` rather than `src/`: what ships is what should be measured.
 */
import { runApp } from '../dist/app.mjs';
import { TreeListView } from '../dist/components.mjs';
import { box, renderToLines } from '../dist/element.mjs';
import { State } from '../dist/signals.mjs';
import { createTestTerminal } from '../dist/testing.mjs';

const SIZES = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [100, 400, 1600];
const SAMPLES = 15;
const ROUNDS = 3;

/** @param {number[]} values */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

/**
 * One reading of a tree of `count` processes, in groups of ten under a parent: the same
 * values every time, a figure that moves with `tick` in the text.
 *
 * @param {number} count
 * @param {number} tick
 */
function reading(count, tick) {
  const roots = [];
  for (let g = 0; g * 10 < count; g++) {
    const kids = [];
    for (let i = 1; i < 10 && g * 10 + i < count; i++) {
      const id = g * 10 + i;
      kids.push({ text: `proc ${id}  ${((id * 7 + tick * 13) % 1000) / 10}%`, value: `p${id}` });
    }
    roots.push({
      items: kids,
      text: `group ${g}  ${((g * 7 + tick * 13) % 1000) / 10}%`,
      value: `p${g * 10}`,
    });
  }
  return roots;
}

/**
 * @param {number} count
 * @param {boolean} hook
 * @param {boolean} gather
 */
async function measure(count, hook, gather) {
  let built = 0;
  let host;
  const items = new State(reading(count, 0));
  const expanded = new State(
    new Set(Array.from({ length: Math.ceil(count / 10) }, (_, g) => `p${g * 10}`))
  );
  const term = createTestTerminal({ columns: 80, rows: 24 });
  const app = runApp(
    () =>
      box(
        { 'flex-direction': 'column', height: 24 },
        (host = TreeListView({
          ascii: false,
          expanded,
          items,
          props: { height: 24 },
          row: (node) => {
            built++;
            return node.text;
          },
          updateRow: hook
            ? (node, _info, content) => {
                content.setText(node.text);
                return true;
              }
            : undefined,
        }))
      ),
    { detect: false, gatherStats: gather, terminal: term.terminal }
  );
  const frame = () => app.view.frame();
  frame();
  frame();

  const times = [];
  const builds = [];
  const changed = [];
  const restyled = [];
  for (let tick = 1; tick <= SAMPLES; tick++) {
    const before = built;
    const start = performance.now();
    items.set(reading(count, tick));
    frame();
    times.push(performance.now() - start);
    builds.push(built - before);
    if (gather) {
      const stats = app.view.stats;
      changed.push(stats?.changed ?? 0);
      restyled.push(stats?.resolved ?? 0);
    }
    frame();
  }
  // a faster frame that drew the old figures would be a worse one
  const shown = renderToLines(host, { width: 80 }).join('\n');
  const want = `group 0  ${((SAMPLES * 13) % 1000) / 10}%`;
  if (!shown.includes(want)) {
    throw new Error(`the tree did not draw ${want}`);
  }
  app.exit();
  await app.exited;
  return {
    builds: median(builds),
    changed: median(changed),
    ms: median(times),
    restyled: median(restyled),
  };
}

/** @param {number[]} values */
const range = (values) =>
  `${median(values).toFixed(2)} (${Math.min(...values).toFixed(2)}-${Math.max(...values).toFixed(2)})`;

const table = new Map();
for (const count of SIZES) {
  table.set(count, { off: { ms: [] }, on: { ms: [] } });
}
for (let round = 0; round < ROUNDS; round++) {
  for (const count of SIZES) {
    for (const hook of [false, true]) {
      const got = await measure(count, hook, false);
      table.get(count)[hook ? 'on' : 'off'].ms.push(got.ms);
      table.get(count)[hook ? 'on' : 'off'].builds = got.builds;
    }
  }
}
for (const count of SIZES) {
  for (const hook of [false, true]) {
    const got = await measure(count, hook, true);
    table.get(count)[hook ? 'on' : 'off'].changed = got.changed;
    table.get(count)[hook ? 'on' : 'off'].restyled = got.restyled;
  }
}

console.log(
  `a reading replaces every node; median of ${SAMPLES} readings, ${ROUNDS} rounds: ms (min-max across rounds)`
);
console.log(
  'nodes'.padEnd(8) +
    'updateRow'.padEnd(12) +
    'ms'.padEnd(22) +
    'rows built'.padEnd(14) +
    'changed'.padEnd(10) +
    'restyled'
);
for (const [count, sides] of table) {
  for (const [name, side] of [
    ['none', sides.off],
    ['hook', sides.on],
  ]) {
    console.log(
      String(count).padEnd(8) +
        name.padEnd(12) +
        range(side.ms).padEnd(22) +
        String(side.builds).padEnd(14) +
        String(side.changed).padEnd(10) +
        String(side.restyled)
    );
  }
}
