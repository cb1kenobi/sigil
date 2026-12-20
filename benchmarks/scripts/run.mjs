#!/usr/bin/env node
/**
 * Runs the suites in a fixed order and writes one file for the run.
 *
 *   node scripts/run.mjs [--quick] [--out <dir>] [--force] [suite ...]
 *
 * With no suite name it runs every suite in `SUITE_ORDER`. A suite exports `name` and
 * `run({ quick })`, which resolves with its results; this script gathers them into one
 * run, `<out>/<date>-<host-hash>.json`, and prints each table as it goes. `--quick` asks
 * the suites for a short run, to see that it works and not to quote.
 *
 * It refuses before it starts when a package the benchmarks link has a `dist/` that is missing
 * or older than its `src/`, and when the file it would write is already there.
 */
import { assertBuildsCurrent } from '../lib/build-check.mjs';
import { describeMachine, hostHash } from '../lib/machine.mjs';
import { formatResult, resultsDir } from '../lib/results.mjs';
import { createRun, refuseHomeDirectory, orderSuites, runPath, writeRun } from '../lib/run.mjs';
import { existsSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const suitesDir = join(root, 'suites');

let quick = false;
let force = false;
let out = resultsDir();
/** @type {string[]} */
const asked = [];
const args = process.argv.slice(2);
while (args.length > 0) {
  const arg = args.shift();
  if (arg === '--quick') {
    quick = true;
  } else if (arg === '--force') {
    force = true;
  } else if (arg === '--out') {
    const dir = args.shift();
    if (!dir || dir.startsWith('-')) {
      throw new Error('--out needs a directory');
    }
    out = resolve(dir);
  } else if (arg?.startsWith('-')) {
    throw new Error(`Unknown option ${arg}`);
  } else if (arg) {
    asked.push(arg);
  }
}

/**
 * A path as it is shown: relative when it is below here, whole otherwise.
 *
 * @param {string} file
 * @returns {string}
 */
function shown(file) {
  const rel = relative(process.cwd(), file);
  return rel.startsWith('..') ? file : rel;
}

const available = readdirSync(suitesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(suitesDir, entry.name, 'index.mjs')))
  .map((entry) => entry.name);
const suites = orderSuites(available, asked);

assertBuildsCurrent();

const startedAt = new Date().toISOString();
// the name is worked out before the first suite, from the machine as it is now, so that one
// that is taken is refused before minutes of work and not after them
const planned = { host: hostHash(describeMachine()), startedAt, quick, suites };
const early = runPath(out, planned, available);
if (existsSync(early) && !force) {
  throw new Error(
    `${shown(early)} is already there. Pass --force to replace it, or --out to write elsewhere.`
  );
}

/** @type {import('../lib/results.mjs').Result[]} */
const results = [];
for (const name of suites) {
  const suite = await import(pathToFileURL(join(suitesDir, name, 'index.mjs')).href);
  for (const result of await suite.run({ quick })) {
    try {
      refuseHomeDirectory(result);
    } catch (error) {
      throw new Error(
        `${result.suite} / ${result.scenario}: ${error instanceof Error ? error.message : error}. Nothing was written.`
      );
    }
    results.push(result);
    console.log(`${formatResult(result)}\n`);
  }
}

const run = createRun({ startedAt, quick, suites, results });
console.log(`Wrote ${shown(writeRun(run, runPath(out, run, available)))}`);
