import { compare, tally } from '../test/layout/measure.ts';
import { CORPUS_SIZES, rng, shrink, source, TREE_CLASSES } from '../test/layout/random.ts';
import { builders } from '../test/layout/tree.ts';
import { readArguments } from './arguments.mjs';
import { run, withBaseCheckout } from './base-checkout.mjs';
/**
 * Judges a layout change by one number, over the same trees on two checkouts.
 *
 *   pnpm build   # in both checkouts: this reads each one's dist/
 *   node packages/sigil/scripts/layout-measure.mjs ../main-checkout
 *   node packages/sigil/scripts/layout-measure.mjs ../main-checkout ../this-branch
 *   node packages/sigil/scripts/layout-measure.mjs ../main-checkout --seeds 50 --show 3
 *   node packages/sigil/scripts/layout-measure.mjs --base-ref origin/main
 *   node packages/sigil/scripts/layout-measure.mjs ../main-checkout --size 80x24
 *   node packages/sigil/scripts/layout-measure.mjs ../main-checkout --class column
 *
 * The first checkout is the base and the second the head, which is the one being
 * judged and is the checkout this script is in when it is left out. Each is the
 * root of a checkout, with `packages/sigil/dist/` built -- or, with `--base-ref`, the
 * base is a ref this script checks out, builds, measures against and removes.
 *
 *   --seeds N         seeds 1 to N, default 200
 *   --trees N         trees per seed, default 100
 *   --show N          print the first N layouts the head is worse in, each cut down to
 *                     the smallest tree that still is, written as the code that builds it
 *   --fell N          print the first N layouts the head draws fewer leaf cells in, cut
 *                     down the same way: what a fall in `content` is made of
 *   --size WxH        measure only this screen size, in place of the corpus's seven
 *   --class NAME      the class of tree: `corpus` (the default) or `column`, a wrapping column
 *                     of texts among siblings that can shrink
 *   --base-ref REF    the base is this ref, in a temporary worktree this script makes,
 *                     installs and builds, and removes however the run ends
 *   --base-label TEXT what the report calls the base, in place of its path
 *
 * What it counts, and why that is the defect, is under "A layout change is judged
 * by what it draws over" in `src/layout/AGENTS.md`: the cells two leaves share.
 * The trees are the layout fuzzer's (`test/layout/random.ts`, at the shape and the
 * seven sizes `layout-stress.test.ts` draws; `--class column` draws another class, which
 * is reported alone and never mixed in), generated here once and laid out by
 * each checkout's own engine, so both sides see the same 140,000 layouts by
 * default and differ in nothing else.
 *
 * Run by hand, like the benchmarks, for their reason: a number in a pull request
 * is a claim the next reader has to trust, and a script is one they can check.
 * The time at the end is the layout calls alone, the two engines taking turns on
 * every layout, so it is a ratio and not a figure: read it over several runs.
 *
 * It reads `test/layout/{random,measure,tree}.ts` directly, which works because
 * they carry only type-only imports, and **not** `helpers.ts`, which does not.
 */
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const HERE = resolve(import.meta.dirname, '../../..');

const USAGE = `usage: node packages/sigil/scripts/layout-measure.mjs <base> [<head>] [options]

       node packages/sigil/scripts/layout-measure.mjs --base-ref <ref> [<head>] [options]

  <base>, <head>    the root of a checkout with packages/sigil/dist/ built; the head
                    is the checkout this script is in when it is left out
  --seeds N         seeds 1 to N, default 200
  --trees N         trees per seed, default 100
  --show N          print the first N layouts the head is worse in, cut down
  --fell N          print the first N layouts the head draws fewer leaf cells in, cut down
  --size WxH        measure only this screen size, such as 80x24, over the same trees. A size
                    the corpus does not have is measured and says so. The report has a
                    table of better and worse for each size measured
  --class NAME      the class of tree. "corpus" is the fuzzer's own and the default, so that a
                    seed draws what it always drew. "column" is a wrapping column of texts
                    among siblings that can shrink, which "corpus" all but never draws, and
                    it is a sweep of its own: the report says which class it is of
  --base-ref REF    in place of <base>: a branch, tag or commit of the repository the
                    head is in. It is checked out detached in a temporary worktree,
                    installed (pnpm install --frozen-lockfile) and built (turbo, so a
                    commit built before is a cache hit), measured against, and removed
                    on success, failure and Ctrl+C. The install is not kept between runs
  --base-label TEXT what the report calls the base, which --base-ref sets itself
  -h, --help        this text`;

/**
 * A `--size` as the `[width, height]` the corpus lists its sizes in.
 *
 * Whole numbers on both sides of one `x`, and nothing else: `80`, `80x`, `-1x5`, `8.5x4`
 * and `80 x 24` each name no size, so they are refused rather than read as a smaller one.
 * A zero is a size (the corpus has `0x0`).
 */
function readSize(text) {
  const match = /^(\d+)x(\d+)$/.exec(text);
  if (match === null) {
    throw new Error('--size takes WIDTHxHEIGHT, such as 80x24');
  }
  return [Number(match[1]), Number(match[2])];
}

function parse(argv) {
  const { help, positional, values } = readArguments(argv, {
    'base-label': { string: true },
    class: { string: true },
    fell: { min: 0 },
    'base-ref': { string: true },
    seeds: { min: 0 },
    show: { min: 0 },
    size: { string: true },
    trees: { min: 0 },
  });
  if (help) {
    console.log(USAGE);
    process.exit(0);
  }

  const { 'base-label': label, 'base-ref': ref, class: kind, size, ...counts } = values;
  const options = { fell: 0, seeds: 200, show: 0, trees: 100, ...counts };
  if (size !== undefined) {
    readSize(size);
    // kept as the text it was typed as: the options are forwarded to the child `--base-ref`
    // runs, which reads them the way this does
    options.size = size;
  }
  if (kind !== undefined) {
    if (!Object.hasOwn(TREE_CLASSES, kind)) {
      throw new Error(`--class is one of ${Object.keys(TREE_CLASSES).join(', ')}`);
    }
    // forwarded as typed, like `--size`
    options.class = kind;
  }
  const roots = positional.map((root) => resolve(root));

  if (ref !== undefined) {
    if (ref === '') {
      throw new Error('--base-ref needs a ref');
    }
    if (roots.length > 1) {
      throw new Error('--base-ref is the base, so name the head checkout alone, or none');
    }
    return { head: roots[0] ?? HERE, label, options, ref };
  }

  if (roots.length < 1 || roots.length > 2) {
    throw new Error('name the base checkout, and optionally the head one');
  }
  return { base: roots[0], head: roots[1] ?? HERE, label, options };
}

/** One checkout's engine, from its built package. */
async function load(root) {
  const dist = (name) =>
    import(pathToFileURL(join(root, 'packages/sigil/dist', `${name}.mjs`)).href);
  const [layout, style, width, wrap] = await Promise.all([
    dist('layout'),
    dist('style'),
    dist('width'),
    dist('wrap'),
  ]);
  const engine = {
    borderCells: layout.borderCells,
    declare: style.declare,
    layoutTree: layout.layoutTree,
    resolveLength: layout.resolveLength,
    stringWidth: width.stringWidth,
    wrap: wrap.wrap,
  };
  return { ...engine, build: builders(engine).build };
}

/**
 * Lays one tree out with an engine, and says how long the layout alone took.
 *
 * @returns Collisions, `-1` where the engine threw, the cells the leaves take, and the milliseconds.
 */
function lay(engine, { height, spec, width }) {
  let result;
  let ms;
  try {
    const tree = engine.build(spec);
    const started = performance.now();
    result = engine.layoutTree(tree, { height, width });
    ms = performance.now() - started;
  } catch {
    // an engine that threw is a layout left out; a throw in the measure below is
    // this script's own fault and is let through rather than reported as that
    return { collisions: -1, content: 0, ms: 0 };
  }
  const done = tally(result, engine);
  return { collisions: done.collisions, content: done.content, ms };
}

/**
 * Every layout's collisions on both engines, in the order of `layouts`.
 *
 * The two take turns on each layout, in an order that alternates, so that whatever
 * else the machine is doing lands on both and the time is a ratio worth reading;
 * a pass of one engine and then a pass of the other put a second of drift between
 * them that was larger than the change being measured.
 */
function sweep(base, head, layouts) {
  const out = {
    base: {
      collisions: new Int32Array(layouts.length),
      content: new Int32Array(layouts.length),
      ms: 0,
    },
    head: {
      collisions: new Int32Array(layouts.length),
      content: new Int32Array(layouts.length),
      ms: 0,
    },
  };

  for (const [index, layout] of layouts.entries()) {
    const order = index % 2 === 0 ? ['base', 'head'] : ['head', 'base'];
    for (const side of order) {
      const done = lay(side === 'base' ? base : head, layout);
      out[side].collisions[index] = done.collisions;
      out[side].content[index] = done.content;
      out[side].ms += done.ms;
    }
  }
  return out;
}

const count = (value) => value.toLocaleString('en-US');
const signed = (value) => (value === 0 ? '0' : `${value < 0 ? '-' : '+'}${count(Math.abs(value))}`);
const inCorpus = ([width, height]) => CORPUS_SIZES.some(([w, h]) => w === width && h === height);

/**
 * What a sweep came to at each size, and in all of them.
 *
 * The total is not summed from the rows: it is `compare()` over every layout, as the lines
 * above it are, and the rows are `compare()` over the layouts of one size, so the two are
 * computed apart and a test reads that they agree. `layouts` leaves out the ones an engine
 * threw on, as the lines above do. `leaf` is the change in the cells the
 * leaves take, over the layouts both engines laid out, which is what the `content` line is
 * made of.
 */
function summarize(layouts, before, after, keep) {
  const indices = [];
  for (let index = 0; index < layouts.length; index++) {
    if (keep(layouts[index])) {
      indices.push(index);
    }
  }
  const at = (list) => Int32Array.from(indices, (index) => list[index]);
  const result = compare(at(before.collisions), at(after.collisions));
  let leaf = 0;
  for (const index of indices) {
    if (before.collisions[index] >= 0 && after.collisions[index] >= 0) {
      leaf += after.content[index] - before.content[index];
    }
  }
  return { leaf, result };
}

/**
 * Prints better and worse for each size measured, then for all of them: a change that
 * matters at 80x24 is a few layouts among the ones of the screens a few cells across, and
 * the one total above says nothing of which it was.
 */
function printSizes(sizes, layouts, before, after) {
  // wide enough for the longest name, so that a size of five digits does not push its row out
  const name = Math.max(4, ...sizes.map(([width, height]) => `${width}x${height}`.length));
  const columns = [
    ['size', name, 'left'],
    ['layouts', 9],
    ['better', 8],
    ['worse', 8],
    ['cells fewer', 12],
    ['cells more', 11],
    ['net collisions', 15],
    ['net leaf cells', 15],
  ];
  const line = (cells) =>
    '  ' +
    cells
      .map((cell, index) => {
        const [, width, side] = columns[index];
        return side === 'left' ? cell.padEnd(width) : cell.padStart(width);
      })
      .join(' ')
      .trimEnd();
  const row = (name, { leaf, result }) =>
    line([
      name,
      count(result.layouts),
      count(result.better),
      count(result.worse),
      count(result.cellsBetter),
      count(result.cellsWorse),
      signed(result.totals.head - result.totals.base),
      signed(leaf),
    ]);

  console.log('\nby size');
  console.log(line(columns.map(([name]) => name)));
  for (const [width, height] of sizes) {
    const keep = (layout) => layout.width === width && layout.height === height;
    console.log(row(`${width}x${height}`, summarize(layouts, before, after, keep)));
  }
  // one size is its own total, and a second row saying so would be noise
  if (sizes.length > 1) {
    console.log(
      row(
        'all',
        summarize(layouts, before, after, () => true)
      )
    );
  }
}

/**
 * Runs this script on a checkout of `ref`, as a child, and returns its exit code.
 *
 * A child because the measure is one long synchronous loop, in which a process hears
 * no signal: this one is idle while it waits, which is what lets `Ctrl+C` take the
 * worktree down with it (`base-checkout.mjs`).
 */
async function againstRef({ head, label, options, ref }) {
  return withBaseCheckout(head, ref, async (base, sha) => {
    const forwarded = Object.entries(options).flatMap(([name, value]) => [`--${name}`, `${value}`]);
    const short = sha.slice(0, 8);
    const named = label ?? (sha.startsWith(ref) ? short : `${ref} (${short})`);
    const { code } = await run(
      process.execPath,
      [import.meta.filename, base, head, ...forwarded, '--base-label', named],
      { inherit: true }
    );
    return code;
  });
}

async function main() {
  const given = parse(process.argv.slice(2));
  if (given.ref !== undefined) {
    process.exitCode = (await againstRef(given)) ?? 1;
    return;
  }
  const { base, head, label, options } = given;
  const [baseEngine, headEngine] = await Promise.all([load(base), load(head)]);

  const kind = options.class ?? 'corpus';
  const sizes = options.size === undefined ? CORPUS_SIZES : [readSize(options.size)];
  const layouts = [];
  for (let seed = 1; seed <= options.seeds; seed++) {
    const random = rng(seed);
    for (let tree = 0; tree < options.trees; tree++) {
      const spec = TREE_CLASSES[kind](random);
      for (const [width, height] of sizes) {
        layouts.push({ height, seed, spec, width });
      }
    }
  }

  const { base: before, head: after } = sweep(baseEngine, headEngine, layouts);
  const result = compare(before.collisions, after.collisions);

  const differ = result.better + result.worse;
  const ratio = (better, worse) =>
    worse === 0 ? 'no worse ones' : `${(better / worse).toFixed(1)} to 1`;

  console.log(`base ${label ?? base}`);
  console.log(`head ${head}`);
  console.log(
    `${count(layouts.length)} layouts: ${options.seeds} seeds, ${options.trees} trees, ` +
      (options.size === undefined
        ? `${CORPUS_SIZES.length} sizes`
        : `1 size, ${sizes[0].join('x')}${inCorpus(sizes[0]) ? '' : ", which is not one of the corpus's"}`) +
      // the corpus is what a line says when it says nothing, so a sweep of it reads as it always did
      (kind === 'corpus' ? '' : `, ${kind} trees`)
  );
  console.log('');
  console.log(`  differ     ${count(differ).padStart(9)}   of ${count(result.layouts)}`);
  console.log(
    `  better     ${count(result.better).padStart(9)}   ${count(result.cellsBetter)} cells fewer`
  );
  console.log(
    `  worse      ${count(result.worse).padStart(9)}   ${count(result.cellsWorse)} cells more`
  );
  console.log(
    `  by layout  ${ratio(result.better, result.worse).padStart(9)}   ` +
      `by cell ${ratio(result.cellsBetter, result.cellsWorse)}`
  );
  console.log(
    `  collisions ${count(result.totals.base)} -> ${count(result.totals.head)}` +
      `   (net ${count(result.totals.head - result.totals.base)} cells)`
  );
  // what the leaves take, over the layouts both engines laid out: a change that lowers
  // collisions by making less to draw shows here and not above
  let contentBase = 0;
  let contentHead = 0;
  let fell = 0;
  let rose = 0;
  for (let index = 0; index < layouts.length; index++) {
    if (before.collisions[index] >= 0 && after.collisions[index] >= 0) {
      contentBase += before.content[index];
      contentHead += after.content[index];
      fell += after.content[index] < before.content[index] ? 1 : 0;
      rose += after.content[index] > before.content[index] ? 1 : 0;
    }
  }
  console.log(
    `  content    ${count(contentBase)} -> ${count(contentHead)}` +
      `   (${contentHead >= contentBase ? '+' : '-'}${count(Math.abs(contentHead - contentBase))} cells of leaf)`
  );
  // how many layouts that net is made of: a few large falls and a long tail of small
  // ones are different findings, and the net alone says neither
  console.log(`  leaf cells fell in ${count(fell)} layouts and rose in ${count(rose)}`);
  if (result.failed > 0) {
    console.log(`  threw      ${count(result.failed)}   left out of everything above`);
  }
  console.log(
    `  time       ${(before.ms / 1000).toFixed(2)}s -> ${(after.ms / 1000).toFixed(2)}s ` +
      `(${before.ms === 0 ? 0 : (((after.ms - before.ms) / before.ms) * 100).toFixed(1)}%)`
  );

  printSizes(sizes, layouts, before, after);

  // the layouts the head is worse in by collisions, and the ones it draws fewer leaf
  // cells in: each is cut down to the smallest tree that still does it
  const lists = [
    {
      count: options.show,
      measure: (engine, tree, size) => tally(engine.layoutTree(tree, size), engine).collisions,
      moved: (index) => after.collisions[index] > before.collisions[index],
      read: (index) => [before.collisions[index], after.collisions[index], 'cells'],
      worse: (base, head) => head > base,
    },
    {
      count: options.fell,
      measure: (engine, tree, size) => tally(engine.layoutTree(tree, size), engine).content,
      moved: (index) => after.content[index] < before.content[index],
      read: (index) => [before.content[index], after.content[index], 'cells of leaf'],
      worse: (base, head) => head < base,
    },
  ];
  for (const { count: limit, measure, moved, read, worse } of lists) {
    let shown = 0;
    for (const [index, { height, seed, spec, width }] of layouts.entries()) {
      if (shown >= limit) {
        break;
      }
      if (before.collisions[index] < 0 || after.collisions[index] < 0 || !moved(index)) {
        continue;
      }
      shown++;

      const still = (candidate) => {
        try {
          const run = (engine) => measure(engine, engine.build(candidate), { height, width });
          return worse(run(baseEngine), run(headEngine));
        } catch {
          return false;
        }
      };
      const [was, now, unit] = read(index);
      console.log(
        `\nseed ${seed}, at ${width}x${height}: ${was} -> ${now} ${unit}\n\n` +
          source(shrink(spec, still))
      );
    }
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
