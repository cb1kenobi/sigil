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
 * After each suite the suites finished so far are kept in `<name>.partial.json`, so a run that
 * fails or is stopped keeps them; the whole run replaces it at the end.
 *
 * It refuses before it starts when a package the benchmarks link has a `dist/` that is missing
 * or older than its `src/`, when the repository's formatter is not installed, and when the file it
 * would write, or its `.partial.json`, is already there.
 */
import { assertBuildsCurrent } from '../lib/build-check.mjs';
import { formatJson } from '../lib/format.mjs';
import { describeMachine, hostHash } from '../lib/machine.mjs';
import { formatResult, resultsDir } from '../lib/results.mjs';
import { orderSuites, progressPath, runPath, runSuites } from '../lib/run.mjs';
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
// the file is formatted when it is written, which is minutes from now: a formatter that cannot run
// is found out here and not then
formatJson('{}\n');

const startedAt = new Date().toISOString();
// the name is worked out before the first suite, from the machine as it is now, so that one
// that is taken is refused before minutes of work and not after them
const planned = { host: hostHash(describeMachine()), startedAt, quick, suites };
const file = runPath(out, planned, available);
for (const taken of [file, progressPath(file)]) {
  if (existsSync(taken) && !force) {
    throw new Error(
      `${shown(taken)} is already there. Pass --force to replace it, or --out to write elsewhere.`
    );
  }
}

const written = await runSuites({
  suites,
  load: (name) => import(pathToFileURL(join(suitesDir, name, 'index.mjs')).href),
  quick,
  startedAt,
  file,
  onResult: (result) => console.log(`${formatResult(result)}\n`),
});
console.log(`Wrote ${shown(written)}`);
