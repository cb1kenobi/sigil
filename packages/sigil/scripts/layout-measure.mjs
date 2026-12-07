import { compare, tally } from '../test/layout/measure.ts';
import {
  CORPUS_SHAPE,
  CORPUS_SIZES,
  generate,
  rng,
  shrink,
  source,
} from '../test/layout/random.ts';
import { builders } from '../test/layout/tree.ts';
import { readArguments } from './arguments.mjs';
import { commitOf, run, withBaseCheckout } from './base-checkout.mjs';
/**
 * Judges a layout change by one number, over the same trees on two checkouts.
 *
 *   pnpm build   # in both checkouts: this reads each one's dist/
 *   node packages/sigil/scripts/layout-measure.mjs ../main-checkout
 *   node packages/sigil/scripts/layout-measure.mjs ../main-checkout ../this-branch
 *   node packages/sigil/scripts/layout-measure.mjs ../main-checkout --seeds 50 --show 3
 *   node packages/sigil/scripts/layout-measure.mjs --base-ref origin/main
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
 *   --base-ref REF    the base is this ref, in a temporary worktree this script makes,
 *                     installs and builds, and removes however the run ends
 *   --base-label TEXT what the report calls the base, in place of its path
 *
 * What it counts, and why that is the defect, is under "A layout change is judged
 * by what it draws over" in `src/layout/AGENTS.md`: the cells two leaves share.
 * The trees are the layout fuzzer's (`test/layout/random.ts`, at the shape and the
 * seven sizes `layout-stress.test.ts` draws), generated here once and laid out by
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
  --base-ref REF    in place of <base>: a branch, tag or commit of the repository the
                    head is in. It is checked out detached in a temporary worktree,
                    installed (pnpm install --frozen-lockfile) and built (turbo, so a
                    commit built before is a cache hit), measured against, and removed
                    on success, failure and Ctrl+C. The install is not kept between runs
  --base-label TEXT what the report calls the base, which --base-ref sets itself
  -h, --help        this text`;

function parse(argv) {
  const { help, positional, values } = readArguments(argv, {
    'base-label': { string: true },
    fell: { min: 0 },
    'base-ref': { string: true },
    seeds: { min: 0 },
    show: { min: 0 },
    trees: { min: 0 },
  });
  if (help) {
    console.log(USAGE);
    process.exit(0);
  }

  const { 'base-label': label, 'base-ref': ref, ...counts } = values;
  const options = { fell: 0, seeds: 200, show: 0, trees: 100, ...counts };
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
    const named = label ?? (short.startsWith(ref) ? short : `${ref} (${short})`);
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
    // validated before anything is made, so that a typo is one line and not a worktree
    commitOf(given.head, given.ref);
    process.exitCode = (await againstRef(given)) ?? 1;
    return;
  }
  const { base, head, label, options } = given;
  const [baseEngine, headEngine] = await Promise.all([load(base), load(head)]);

  const layouts = [];
  for (let seed = 1; seed <= options.seeds; seed++) {
    const random = rng(seed);
    for (let tree = 0; tree < options.trees; tree++) {
      const spec = generate(random, CORPUS_SHAPE);
      for (const [width, height] of CORPUS_SIZES) {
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
      `${CORPUS_SIZES.length} sizes`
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
