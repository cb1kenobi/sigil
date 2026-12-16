/**
 * What one edit costs a frame as the tree grows, and which edits lay out only what they reached.
 *
 *   pnpm build && node packages/sigil/scripts/benchmark-incremental-layout.mjs
 *   pnpm build && node packages/sigil/scripts/benchmark-incremental-layout.mjs 1000 4000 16000
 *   node packages/sigil/scripts/benchmark-incremental-layout.mjs --dist /path/to/other/dist
 *
 * SIG-771's harness, and the half SIG-392's `benchmark-frame.mjs` set aside: that one shows the
 * style write-back is flat and a `setText()` is not, because layout kept nothing between frames.
 * Run by hand, like it, and committed for the reason it is: a number in a pull request is a claim
 * the next reader has to trust, and a script they can run is one they can check. It is not in the
 * suite -- sixteen thousand rows is seconds of build -- and what the suite pins instead is the
 * answer, which is that an incremental layout is the layout a whole one would have made
 * (`test/layout/incremental.test.ts`, `test/renderer/incremental-layout.test.ts`).
 *
 * `runApp()` on an 80x24 test terminal over a column of n rows, the median of seven frames per cell
 * and three rounds interleaved. Two shapes, because the answer is not the same for both:
 *
 * - **fixed**: each row is a box with a width and a height of its own around two texts. A text
 *   edited inside one tells the row nothing it did not already say, so what the layout reaches is
 *   the row.
 * - **auto**: each row is a box with no size, which is what SIG-392 measured. A text edited to one
 *   of the same width is as invisible to the row; one that is wider is a wider row, and a wider row
 *   is a different column, so the layout climbs to the root and lays out every row's place.
 *
 * and three edits: a text to another of the same width, a text to a wider one and back, and a row
 * appended and removed at the end. The first is flat in n in both shapes and is what SIG-771 is
 * for. The other two are **not** flat, and are here to say so: a wider text moves a content-based
 * minimum that the parent can read, so the layout climbs to the root; and a row appended is a
 * change to the root's own children, which is a layout of the root. They are cheaper than they
 * were, because a row nothing changed beneath is handed back as it was and not laid out again, but
 * the root still places every row, so they grow with n.
 *
 * The root is `overflow: hidden`, as an app's is. Without it nothing clips what is drawn, so
 * `paint()` has no rectangle to cull the rows against and walks every one of them every frame --
 * which is a cost of drawing and not of layout, and swamps the thing being measured.
 *
 * `--dist DIR` measures another checkout's build, which is how the before is taken: build the
 * commit before, copy its `dist/` aside, and run this against it with `--dist`.
 *
 * Imports `dist/` rather than `src/`, for the reason the probe does: what ships is what should be
 * measured. Run it with nothing else on the machine and compare ranges rather than single numbers.
 */
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const distAt = args.indexOf('--dist');
const DIST =
  distAt === -1
    ? fileURLToPath(new URL('../dist/', import.meta.url))
    : resolve(args.splice(distAt, 2)[1] ?? '');
const SIZES = args.length > 0 ? args.map(Number) : [1000, 4000, 16000];
const SAMPLES = 7;
const ROUNDS = 3;

const load = (name) => import(pathToFileURL(join(DIST, name)).href);
const { runApp } = await load('app.mjs');
const { box, text } = await load('element.mjs');
const { createTestTerminal } = await load('testing.mjs');

/** @param {number[]} values */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

/**
 * The tree for one shape, and the elements an edit changes.
 *
 * @param {'auto' | 'fixed'} shape
 * @param {number} rows
 */
function build(shape, rows) {
  const mine = {};
  const list = [];
  const row = (i) => {
    const left = text(`row ${i}`);
    const right = text(`value ${i}`);
    if (i === rows >> 1) {
      mine.left = left;
      mine.right = right;
      mine.row = i;
    }
    return box(
      shape === 'fixed' ? { height: 1, 'flex-shrink': 0, 'flex-direction': 'row', width: 40 } : {},
      left,
      right
    );
  };
  for (let i = 0; i < rows; i++) {
    list.push(row(i));
  }
  mine.root = box({ 'flex-direction': 'column', overflow: 'hidden' }, ...list);
  mine.make = row;
  return mine;
}

/**
 * Builds the app and times each kind of edit.
 *
 * @param {'auto' | 'fixed'} shape
 * @param {number} rows
 */
async function measure(shape, rows) {
  const mine = build(shape, rows);
  const term = createTestTerminal({ columns: 80, rows: 24 });
  const app = runApp(() => mine.root, { detect: false, terminal: term.terminal });
  const frame = () => app.view.frame();

  // the first frame resolves every style and is the one nobody is asking about
  frame();
  frame();

  const time = (change) => {
    const samples = [];
    for (let i = 0; i < SAMPLES; i++) {
      change(i);
      const start = performance.now();
      frame();
      samples.push(performance.now() - start);
    }
    return median(samples);
  };

  const result = {
    // `row 5` and `row 6` are the same width, which is what an edit that moves nothing is
    same: time((i) => mine.left.setText(i % 2 ? 'row a' : 'row b')),
    // and `row 5` to `row 5 and more`, which is a wider text and so a wider row where the row has no width
    wider: time((i) => mine.left.setText(i % 2 ? 'row' : 'row and more')),
  };
  let appended;
  result.append = time((i) => {
    if (i % 2 === 0) {
      appended = mine.make(rows + i);
      mine.root.append(appended);
    } else {
      appended.remove();
    }
  });
  app.exit();
  await app.exited;
  return result;
}

/** @type {Map<string, { append: number[], same: number[], wider: number[] }>} */
const table = new Map();
for (const shape of ['fixed', 'auto']) {
  for (const rows of SIZES) {
    table.set(`${shape} ${rows}`, { append: [], same: [], wider: [] });
  }
}

// interleaved rather than batched: two batches minutes apart disagree with each other on a
// machine that is doing anything else
for (let round = 0; round < ROUNDS; round++) {
  for (const shape of ['fixed', 'auto']) {
    for (const rows of SIZES) {
      const got = await measure(shape, rows);
      const into = table.get(`${shape} ${rows}`);
      into.same.push(got.same);
      into.wider.push(got.wider);
      into.append.push(got.append);
    }
  }
}

/** @param {number[]} values */
const range = (values) =>
  `${median(values).toFixed(2)} (${Math.min(...values).toFixed(2)}-${Math.max(...values).toFixed(2)})`;

console.log(
  `${DIST}\nmedian of ${SAMPLES} frames, ${ROUNDS} rounds: ms, then (min-max across rounds)`
);
console.log(
  'tree'.padEnd(14) + 'text, same width'.padEnd(26) + 'text, wider'.padEnd(26) + 'row appended'
);
for (const [name, got] of table) {
  console.log(
    name.padEnd(14) + range(got.same).padEnd(26) + range(got.wider).padEnd(26) + range(got.append)
  );
}
