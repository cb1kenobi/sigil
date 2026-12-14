#!/usr/bin/env node

/**
 * Reads the per-test durations CI keeps and prints, for each case on each node
 * and OS: how many runs it was seen in, its median, its 99th percentile and its
 * slowest time.
 *
 *   node scripts/test-durations.mjs                         the last 10 runs of the Test workflow
 *   node scripts/test-durations.mjs --runs 40 --os Windows --node 22
 *   node scripts/test-durations.mjs --file upgrade-options --top 50
 *   node scripts/test-durations.mjs --files                 a row per test file, not per case
 *   node scripts/test-durations.mjs 49249973608 49238053891 these runs and no others
 *   node scripts/test-durations.mjs --offline --dir DIR     what is already in DIR, no `gh`
 *
 * Every `Test on ...` job uploads the file `scripts/test-durations-reporter.mjs`
 * wrote, as the artifact `test-durations-node<N>-<OS>-a<attempt>`, kept 14
 * days. This script downloads them with `gh run download` (so `gh` has to be
 * installed and logged in), keeps them under `--dir` so that a second look at
 * the same runs costs nothing, and reads them. A run whose artifacts have
 * expired, or which uploaded none, is counted and skipped. A run is downloaded
 * once and then read from `--dir`, so the attempts of a job re-run afterwards are
 * missed until `--dir/<run>` is deleted. See "Every test's
 * duration is kept in CI" in packages/sigil/src/testing/AGENTS.md.
 *
 * What a number is, because the log it replaces never said: a case's sample is
 * one job's duration of it, so `n` is the number of jobs that ran it (a re-run
 * attempt is its own job) and the percentiles are over those. It is more than
 * that where one file gives two cases the same name, as an `it.each` with no
 * placeholder in its title does: they are one case here, and each job adds
 * both to `n`. A test that timed out is a sample at
 * its limit, which is all vitest knows (see SIG-1204 for the line that says
 * more), and it is counted in `fail`. A skipped test is not a sample. The 99th
 * percentile is the nearest rank, `ceil(0.99 n)`, so below 100 samples it is the
 * slowest one and the two columns say the same.
 *
 * Options
 *
 *   --runs N        how many of the latest runs to read (default 10), newest first
 *   --branch NAME   only runs of this branch
 *   --os LIST       Windows, Linux, macOS; comma separated (default all)
 *   --node LIST     major versions, comma separated (default all)
 *   --file TEXT     only files whose project and path contain TEXT
 *   --test TEXT     only cases whose name contains TEXT
 *   --files         one row per test file, over the file's own duration
 *   --sort KEY      max (default), p99, median or n
 *   --top N         rows to print (default 30; 0 for all)
 *   --width N       characters of the case column (default 100; 0 for all)
 *   --json          print the rows as JSON, not a table
 *   --dir DIR       where artifacts are kept (default: sigil-test-durations in the tmpdir)
 *   --offline       read DIR as it is and run no `gh`; with no run ids, every run in it
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const OS_NAMES = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' };
const SORTS = ['max', 'p99', 'median', 'n'];

/** The nearest-rank percentile of an ascending list. */
function percentile(sorted, fraction) {
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

/** The summary of one case's samples, which are `[ms, run]` pairs. */
function summarize(samples, failed) {
  const times = samples.map((sample) => sample[0]).sort((a, b) => a - b);
  const middle = times.length >> 1;
  const slowest = samples.reduce((worst, sample) => (sample[0] > worst[0] ? sample : worst));
  return {
    n: times.length,
    median: times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2,
    p99: percentile(times, 0.99),
    max: slowest[0],
    maxRun: slowest[1],
    fail: failed,
  };
}

/**
 * Groups the samples of every artifact into one row per case (or per file) on
 * each OS and node. `artifacts` are the parsed files, each `{ run, data }`.
 */
function collect(artifacts, filter) {
  const groups = new Map();
  for (const { run, data } of artifacts) {
    const os = OS_NAMES[data.platform] ?? data.platform;
    const node = String(data.node).split('.')[0];
    if (filter.os && !filter.os.includes(os.toLowerCase())) {
      continue;
    }
    if (filter.node && !filter.node.includes(node)) {
      continue;
    }
    for (const module of data.modules) {
      const where = `${module.project} ${module.file}`;
      if (filter.file && !where.toLowerCase().includes(filter.file)) {
        continue;
      }
      const add = (name, ms, failed) => {
        const key = `${os}\t${node}\t${name}`;
        const group = groups.get(key) ?? { os, node, name, samples: [], failed: 0 };
        group.samples.push([ms, run]);
        group.failed += failed ? 1 : 0;
        groups.set(key, group);
      };
      if (filter.byFile) {
        add(where, module.ms, false);
        continue;
      }
      for (const [name, state, ms] of module.tests) {
        if (state === 's' || (filter.test && !name.toLowerCase().includes(filter.test))) {
          continue;
        }
        add(`${where} > ${name}`, ms, state === 'f');
      }
    }
  }
  return [...groups.values()].map((group) => ({
    os: group.os,
    node: group.node,
    name: group.name,
    ...summarize(group.samples, group.failed),
  }));
}

/** A duration for a column: two decimals below 10 ms, one above, and no trailing zero. */
function ms(value) {
  return String(Number(value.toFixed(value < 10 ? 2 : 1)));
}

/**
 * A name cut to `width` from its middle, because the two ends are what tell cases
 * apart: the file it is in at the start and the test's own words at the end.
 */
function shorten(name, width) {
  if (!width || name.length <= width) {
    return name;
  }
  const tail = Math.floor((width - 1) * 0.6);
  return `${name.slice(0, width - 1 - tail)}…${name.slice(name.length - tail)}`;
}

/** The text of a table: right-aligned numbers, the case last and unpadded. */
function table(rows, width, label) {
  const head = ['OS', 'node', 'n', 'median', 'p99', 'max', 'run', 'fail', label];
  const body = rows.map((row) => [
    row.os,
    row.node,
    String(row.n),
    ms(row.median),
    ms(row.p99),
    ms(row.max),
    String(row.maxRun),
    String(row.fail),
    shorten(row.name, width),
  ]);
  const sizes = head.map((text, column) =>
    body.reduce((widest, line) => Math.max(widest, line[column].length), text.length)
  );
  const left = new Set([0, 8]);
  const line = (cells) =>
    cells
      .map((cell, column) =>
        column === cells.length - 1
          ? cell
          : left.has(column)
            ? cell.padEnd(sizes[column])
            : cell.padStart(sizes[column])
      )
      .join('  ');
  return [line(head), ...body.map(line)].join('\n');
}

function gh(args) {
  const result = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) {
    throw new Error(`could not run gh: ${result.error.message}`);
  }
  return result;
}

/** The ids of the latest completed runs of the Test workflow. */
function latestRuns(count, branch) {
  const args = [
    'run',
    'list',
    '--workflow',
    'test.yml',
    '--status',
    'completed',
    '--limit',
    String(count),
    '--json',
    'databaseId',
  ];
  if (branch) {
    args.push('--branch', branch);
  }
  const result = gh(args);
  if (result.status !== 0) {
    throw new Error(`gh run list failed: ${result.stderr.trim()}`);
  }
  return JSON.parse(result.stdout).map((run) => String(run.databaseId));
}

/** Downloads a run's artifacts into `dir/<run>` once; says whether it has any. */
function fetchRun(dir, run) {
  const where = join(dir, run);
  if (existsSync(join(where, '.done'))) {
    return true;
  }
  if (existsSync(join(where, '.none'))) {
    return false;
  }
  // `gh run download` refuses a file that is already there, so a download that was
  // interrupted would fail every later one: start from nothing
  rmSync(where, { recursive: true, force: true });
  mkdirSync(where, { recursive: true });
  const result = gh(['run', 'download', run, '--pattern', 'test-durations-*', '--dir', where]);
  if (result.status === 0) {
    writeFileSync(join(where, '.done'), '');
    return true;
  }
  if (/no (valid )?artifacts? (found|matches)|no artifact/i.test(result.stderr)) {
    writeFileSync(join(where, '.none'), '');
    return false;
  }
  console.error(`run ${run}: ${result.stderr.trim()}`);
  return false;
}

/** Every `.json` file under a directory, at any depth. */
function jsonFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => join(entry.parentPath, entry.name));
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      branch: { type: 'string' },
      dir: { type: 'string', default: join(tmpdir(), 'sigil-test-durations') },
      file: { type: 'string' },
      files: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      node: { type: 'string' },
      offline: { type: 'boolean', default: false },
      os: { type: 'string' },
      runs: { type: 'string', default: '10' },
      sort: { type: 'string', default: 'max' },
      test: { type: 'string' },
      top: { type: 'string', default: '30' },
      width: { type: 'string', default: '100' },
    },
  });
  if (!SORTS.includes(values.sort)) {
    throw new Error(`--sort is one of ${SORTS.join(', ')}, not ${values.sort}`);
  }
  const list = (text) =>
    text
      ? text
          .toLowerCase()
          .split(',')
          .map((item) => item.trim())
      : undefined;
  const filter = {
    os: list(values.os),
    node: list(values.node),
    file: values.file?.toLowerCase(),
    test: values.test?.toLowerCase(),
    byFile: values.files,
  };

  let runs = positionals;
  if (!runs.length) {
    runs = values.offline
      ? readdirSync(values.dir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
      : latestRuns(Number(values.runs), values.branch);
  }
  mkdirSync(values.dir, { recursive: true });
  const artifacts = [];
  let without = 0;
  for (const run of runs) {
    if (!values.offline && !fetchRun(values.dir, run)) {
      without++;
      continue;
    }
    const where = join(values.dir, run);
    const files = existsSync(where) ? jsonFiles(where) : [];
    if (!files.length) {
      without++;
    }
    for (const file of files) {
      try {
        const data = JSON.parse(readFileSync(file, 'utf8'));
        if (!Array.isArray(data.modules)) {
          throw new Error('not a test durations file');
        }
        artifacts.push({ run, data });
      } catch (error) {
        console.error(`${file}: ${error.message}`);
      }
    }
  }

  const sortKey = values.sort;
  const rows = collect(artifacts, filter).sort(
    (a, b) => b[sortKey] - a[sortKey] || a.name.localeCompare(b.name)
  );
  const top = Number(values.top);
  const shown = top ? rows.slice(0, top) : rows;
  if (values.json) {
    console.log(JSON.stringify(shown, null, 2));
    return;
  }
  console.log(
    `${runs.length} runs, ${without} with no artifacts, ${artifacts.length} jobs, ${rows.length} ${values.files ? 'file' : 'case'} rows ` +
      `(ms; sorted by ${sortKey}; showing ${shown.length})`
  );
  if (shown.length) {
    console.log(table(shown, Number(values.width), values.files ? 'file' : 'case'));
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
