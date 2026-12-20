#!/usr/bin/env node
/**
 * Writes the README's summary table from a run, between its markers.
 *
 *   node scripts/summary.mjs [--check] [--readme=<file>] [run.json]
 *
 * With no file it reads the one run in `baseline/`, and refuses when there are none or several.
 * `--check` writes nothing and exits 1 when the README is not what this would write. `--readme=` writes a
 * different file, which is how the test does not touch the real one. A `--quick` run, or part of a run (one stopped early leaves a `.partial.json`), is refused: neither is one to quote.
 */
import { renderSummary, replaceBlock } from '../lib/report.mjs';
import { listRuns, readRun, SUITE_ORDER } from '../lib/run.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

let check = false;
let readme = join(root, 'README.md');
/** @type {string[]} */
const files = [];
for (const arg of process.argv.slice(2)) {
  if (arg === '--check') {
    check = true;
  } else if (arg.startsWith('--readme=')) {
    readme = resolve(arg.slice('--readme='.length));
  } else if (arg.startsWith('-')) {
    throw new Error(`Unknown option ${arg}`);
  } else {
    files.push(resolve(arg));
  }
}
if (files.length > 1) {
  throw new Error('Name one run, or none for the one in baseline/.');
}
if (files.length === 0) {
  const found = listRuns(join(root, 'baseline'));
  if (found.length !== 1) {
    throw new Error(
      found.length === 0
        ? 'baseline/ has no run. `pnpm bench:baseline` records one.'
        : 'baseline/ has more than one run. Name the one the README quotes.'
    );
  }
  files.push(found[0]);
}

const run = readRun(files[0]);
if (run.quick) {
  throw new Error(`${files[0]} is a quick run, which is not one to quote.`);
}
const missing = SUITE_ORDER.filter((name) => !run.suites.includes(name));
if (missing.length > 0) {
  throw new Error(
    `${files[0]} is part of a run, without ${missing.join(', ')}, which is not one to quote.`
  );
}
const before = readFileSync(readme, 'utf8');
const after = replaceBlock(before, renderSummary(run));
if (check) {
  if (after !== before) {
    console.error(`${readme} is not what \`pnpm bench:summary\` writes. Run it.`);
    process.exitCode = 1;
  }
} else if (after !== before) {
  writeFileSync(readme, after);
  console.log(`Wrote the summary table in ${readme}`);
} else {
  console.log(`${readme} already says this.`);
}
