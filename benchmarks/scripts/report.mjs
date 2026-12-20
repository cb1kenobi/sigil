#!/usr/bin/env node
/**
 * Turns run files into Markdown: the machine each ran on, then a table per scenario.
 *
 *   node scripts/report.mjs [--out <file>] [run.json ...]
 *
 * With no file it reads the newest run in `results/`. The report goes to standard output
 * unless `--out` names a file.
 */
import { renderReport } from '../lib/report.mjs';
import { resultsDir } from '../lib/results.mjs';
import { newestRun, readRun } from '../lib/run.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

/** @type {string | undefined} */
let out;
/** @type {string[]} */
const files = [];
const args = process.argv.slice(2);
while (args.length > 0) {
  const arg = args.shift();
  if (arg === '--out') {
    out = args.shift();
    if (!out || out.startsWith('-')) {
      throw new Error('--out needs a file');
    }
  } else if (arg?.startsWith('-')) {
    throw new Error(`Unknown option ${arg}`);
  } else if (arg) {
    files.push(resolve(arg));
  }
}

if (files.length === 0) {
  const newest = newestRun(resultsDir());
  if (newest === undefined) {
    throw new Error(`No run to report on: ${resultsDir()} has none. Run \`pnpm bench\` first.`);
  }
  files.push(newest);
}

const report = renderReport(
  files.map((file) => ({ name: basename(file, '.json'), run: readRun(file) }))
);
if (out === undefined) {
  process.stdout.write(report);
} else {
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, report);
}
