/**
 * Says whether a change moved what a frame of the stress workload allocates, by
 * comparing two checkouts rather than by comparing one to a number.
 *
 *   pnpm build   # in both checkouts: this reads each one's dist/
 *   node packages/sigil/scripts/stress-allocation.mjs ../main-checkout
 *   node packages/sigil/scripts/stress-allocation.mjs ../main-checkout ../this-branch
 *   node packages/sigil/scripts/stress-allocation.mjs ../main-checkout --rounds 15 --frames 300
 *
 * The first checkout is the base and the second the head, which is the one being
 * judged and is the checkout this script is in when it is left out. Each is the
 * root of a checkout, with `packages/sigil/dist/` built. It needs a node that
 * reports `total_allocated_bytes` (26 does, 24 does not) and refuses to run on one
 * that does not.
 *
 *   --rounds N     how many times each checkout is measured, default 9
 *   --frames N     frames in a run, after 30 to warm up, default 300
 *   --workload W   `stress` (default) or `monitor`, as `examples/system-monitor/stress/` names them
 *   --threshold N  the smallest change worth reporting, in KB, default 60
 *
 * What it prints is the median of each checkout's rounds (each round is the median
 * frame of `--frames`), the lowest and highest of them, and the head minus the base for
 * each round: the two take turns within a round, in an order that alternates, so
 * what else the machine is doing lands on both. It says "changed" only when the
 * median difference is at least the threshold **and** the head is on the same side
 * of the base in at least 8 rounds of every 9, and says "no change" otherwise --
 * so a change smaller than the threshold is reported as none, which is the claim.
 * The threshold and the 8 of 9 are calibrated for the defaults, 9 rounds of 300 frames: fewer
 * of either and the same commit against itself can be reported as changed, so the
 * script says so in its output rather than refusing. The exit code is 0 either way: this reads a difference, it does not gate one.
 *
 * Why this and not a ceiling, and what the threshold is, are under "A change to
 * what a frame allocates is judged by two checkouts, not by a number (SIG-925)" in
 * `src/layout/AGENTS.md`. The workload is this checkout's own `stress/` files run over
 * **each checkout's** `dist/`, by a resolve hook that sends `@ttylabs/sigil` to the
 * checkout being measured, so a change to the workload cannot be mistaken for a
 * change to the engine; and every run is a process of its own, because the JIT's
 * and the heap's state from one run is the largest thing that moves the next.
 *
 * Run by hand, like the benchmarks, for their reason: a number in a pull request is
 * a claim the next reader has to trust, and a script is one they can check. It is
 * not a test because a test has one checkout to compare to, and the only thing it
 * could compare against is a number.
 */
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getHeapStatistics } from 'node:v8';

const HERE = resolve(import.meta.dirname, '../../..');

const WORKLOADS = ['stress', 'monitor'];

function parse(argv) {
  const options = { frames: 300, rounds: 9, threshold: 60, workload: 'stress' };
  const roots = [];
  let child;

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--child') {
      child = resolve(argv[++index]);
    } else if (arg === '--workload') {
      options.workload = argv[++index];
      if (!WORKLOADS.includes(options.workload)) {
        throw new Error(`--workload is one of ${WORKLOADS.join(', ')}`);
      }
    } else if (arg === '--rounds' || arg === '--frames' || arg === '--threshold') {
      const value = Number(argv[++index]);
      if (!Number.isInteger(value) || value < 1) {
        throw new Error(`${arg} takes a whole number above zero`);
      }
      options[arg.slice(2)] = value;
    } else if (arg.startsWith('--')) {
      throw new Error(`unknown option ${arg}`);
    } else {
      roots.push(resolve(arg));
    }
  }

  if (child === undefined && (roots.length < 1 || roots.length > 2)) {
    throw new Error('name the base checkout, and optionally the head one');
  }
  return { base: roots[0], child, head: roots[1] ?? HERE, options };
}

/**
 * One run, in this process: the frames of a workload over one checkout's `dist/`.
 *
 * @returns The median `total_allocated_bytes` a frame took.
 */
async function measureHere(root, options) {
  // a package may import itself by name, so resolving from a file inside the
  // checkout's package is what finds that checkout's own exports map
  const parentURL = pathToFileURL(join(root, 'packages/sigil/dist/index.mjs')).href;
  registerHooks({
    resolve(specifier, context, next) {
      return specifier === '@ttylabs/sigil' || specifier.startsWith('@ttylabs/sigil/')
        ? next(specifier, { ...context, parentURL })
        : next(specifier, context);
    },
  });
  const stress = join(HERE, 'examples/system-monitor/stress');
  const load = (name) => import(pathToFileURL(join(stress, name)).href);
  const [{ measureFrames, percentile }, { createStress }, { createMonitor }] = await Promise.all([
    load('measure.js'),
    load('app.js'),
    load('monitor.js'),
  ]);
  const { frames } = await measureFrames(
    options.workload === 'monitor' ? createMonitor() : createStress(),
    { frames: options.frames }
  );
  const allocated = frames.map((frame) => frame.allocated);
  if (allocated.some((bytes) => bytes === undefined)) {
    throw new Error(
      `node ${process.version} does not report total_allocated_bytes; use node 26 or later`
    );
  }
  return percentile(allocated, 50);
}

/** One run in a process of its own, so no run inherits another's heap or its JIT. */
function measureThere(root, options) {
  const run = spawnSync(
    process.execPath,
    [
      import.meta.filename,
      '--child',
      root,
      '--frames',
      String(options.frames),
      '--workload',
      options.workload,
    ],
    { encoding: 'utf8', maxBuffer: 1 << 24 }
  );
  if (run.error) {
    throw run.error;
  }
  if (run.status !== 0) {
    throw new Error(`measuring ${root} failed\n${run.stderr || run.stdout}`);
  }
  return Number(run.stdout.trim().split('\n').at(-1));
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const kb = (bytes) => {
  const rounded = Math.round(bytes / 1000);
  return `${rounded >= 0 ? '+' : '-'}${Math.abs(rounded)} KB`;
};
const absKb = (bytes) => `${Math.round(Math.abs(bytes) / 1000)} KB`;
const mb = (bytes) => `${(bytes / 1e6).toFixed(3)} MB`;

async function main() {
  const { base, child, head, options } = parse(process.argv.slice(2));

  if (child !== undefined) {
    console.log(await measureHere(child, options));
    return;
  }

  if (getHeapStatistics().total_allocated_bytes === undefined) {
    throw new Error(
      `node ${process.version} does not report total_allocated_bytes; use node 26 or later`
    );
  }

  const runs = { base: [], head: [] };
  for (let round = 0; round < options.rounds; round++) {
    const order = round % 2 === 0 ? ['base', 'head'] : ['head', 'base'];
    for (const side of order) {
      runs[side].push(measureThere(side === 'base' ? base : head, options));
    }
    if (process.stderr.isTTY) {
      process.stderr.write(`\rround ${round + 1} of ${options.rounds}`);
    }
  }
  if (process.stderr.isTTY) {
    process.stderr.write('\r\u001b[K');
  }

  const differences = runs.head.map((bytes, round) => bytes - runs.base[round]);
  const middle = median(differences);
  // how many rounds the head was on the side of the median; a change that is real
  // takes the same side every round, and noise of that size does not
  const agreeing = differences.filter((d) => Math.sign(d) === Math.sign(middle)).length;
  const needed = Math.ceil((options.rounds * 8) / 9);
  const changed = Math.abs(middle) >= options.threshold * 1000 && agreeing >= needed;

  console.log(`base ${base}`);
  console.log(`head ${head}`);
  console.log(
    `${options.workload}, ${options.rounds} rounds of ${options.frames} frames, ` +
      `node ${process.version}, the median of each round's frames`
  );
  console.log('');
  for (const side of ['base', 'head']) {
    const values = runs[side];
    console.log(
      `  ${side}  ${mb(median(values))}   ${mb(Math.min(...values))} to ${mb(Math.max(...values))}`
    );
  }
  console.log(`  head - base by round  ${differences.map(kb).join('  ')}`);
  console.log(
    `  median ${kb(middle)}, ${agreeing} of ${options.rounds} rounds on its side ` +
      `(${needed} needed, and at least ${options.threshold} KB)`
  );
  console.log('');
  if (options.rounds < 9 || options.frames < 300) {
    console.log(
      'note: the threshold is calibrated for 9 rounds of 300 frames; below that the same commit can read as changed'
    );
  }
  console.log(
    changed
      ? `changed: the head allocates ${absKb(middle)} a frame ${middle > 0 ? 'more' : 'less'}`
      : `no change beyond ${options.threshold} KB`
  );
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
