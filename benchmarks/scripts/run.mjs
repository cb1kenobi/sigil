#!/usr/bin/env node
/**
 * Runs suites and writes one JSON result per scenario.
 *
 *   node scripts/run.mjs [--quick] [--out <dir>] [suite ...]
 *
 * With no suite name it runs every directory under `suites/` that has an
 * `index.mjs`. A suite exports `name` and `run({ quick })`, which resolves with
 * its results; this script writes them and prints the table. `--quick` asks the
 * suite for a short run, to see that it works and not to quote.
 */
import { formatResult, resultsDir, writeResult } from '../lib/results.mjs';
import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const suitesDir = join(root, 'suites');

let quick = false;
let out = resultsDir();
/** @type {string[]} */
const asked = [];
const args = process.argv.slice(2);
while (args.length > 0) {
  const arg = args.shift();
  if (arg === '--quick') {
    quick = true;
  } else if (arg === '--out') {
    const dir = args.shift();
    if (!dir) {
      throw new Error('--out needs a directory');
    }
    out = dir;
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
  .map((entry) => entry.name)
  .sort();
const unknown = asked.filter((name) => !available.includes(name));
if (unknown.length > 0) {
  throw new Error(`No such suite: ${unknown.join(', ')}. The suites are ${available.join(', ')}.`);
}

for (const name of asked.length > 0 ? asked : available) {
  const suite = await import(pathToFileURL(join(suitesDir, name, 'index.mjs')).href);
  for (const result of await suite.run({ quick })) {
    const file = writeResult(result, out);
    console.log(`${formatResult(result)}\n  -> ${shown(file)}\n`);
  }
}
