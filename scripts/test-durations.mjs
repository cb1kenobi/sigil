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
 *   node scripts/test-durations.mjs --platform-silent --runs 40   what the platform excused, per job
 *   node scripts/test-durations.mjs --platform-silent --since 2026-12-19
 *   node scripts/test-durations.mjs --notes --runs 40 --os macOS   every note a job left, newest first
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
 * `--platform-silent` is a different table over the same files: how many checks each
 * job excused because the platform delivered no file event, which is what
 * `scripts/platform-skips.mjs` writes to one job's summary, over a range of runs and
 * grouped by OS, node and runner. A job whose file predates SIG-1305's notes is "no
 * data" and is never a 0; see `hasCount()` there. The runner is in the file, as `runner`
 * and `runnerEnvironment` (SIG-1310), and a GitHub-hosted job is `github-hosted` rather than
 * the name of a VM that exists for that job alone. A file from before those fields has
 * neither, and for a run with such a file `gh api` is asked for the run's jobs once and they
 * are kept beside the artifacts (`<run>/.jobs.json`), matched to an artifact by node, OS and
 * attempt; a job whose runner cannot be found is `?`. A run whose files all name their
 * runner asks `gh` nothing. See "A check that was excused is counted" in
 * packages/sigil/src/config/AGENTS.md.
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
 * `--notes` lists what `--platform-silent` counts and everything else a job left in its file
 * (a skip's reason and what a test put in `task.meta.notes`; see "The durations file keeps
 * what a test said about itself" in packages/sigil/src/testing/AGENTS.md): one row per note, with its
 * run, job (OS, node, runner, as above, and the attempt in `--json`) and test, newest run first.
 * It honours `--os`, `--node`, `--file` and `--test`, and its summary line counts the
 * jobs the first two leave, the same set as the rows. It is not `--platform-silent` and is
 * refused with it, and `--top`, `--sort` and `--files` mean nothing to it.
 *
 * A file that is not JSON, or is not what the reporter writes anywhere a table reads it, is named
 * on stderr and left out whole, and the rest are reported; the exit code stays 0.
 *
 * The summary line of every table counts the jobs `--os` and `--node` kept, and not every file
 * read, so that it says what the rows under it are over. A job that `--file` or `--test`
 * leave no row of still counts, here and under `--notes`: those two narrow the cases and not the jobs.
 *
 * Options
 *
 *   --runs N        how many of the latest runs to read (default 10), newest first
 *   --branch NAME   only runs of this branch
 *   --since DATE    only runs created on or after DATE (YYYY-MM-DD), newest `--runs` of them; asks `gh`
 *   --platform-silent  the count of excused checks per OS, node and runner, and not the durations
 *   --notes         every note the jobs left, one row each, and not the durations
 *   --os LIST       Windows, Linux, macOS; comma separated (default all)
 *   --node LIST     major versions, comma separated (default all)
 *   --file TEXT     only files whose project and path contain TEXT
 *   --test TEXT     only cases whose name contains TEXT
 *   --files         one row per test file, over the file's own duration
 *   --sort KEY      max (default), p99, median or n
 *   --top N         rows to print (default 30; 0 for all)
 *   --width N       characters of the case column (default 100; 0 for all)
 *   --json          print the rows as JSON, not a table (`--platform-silent`, `--notes`: their own rows)
 *   --dir DIR       where artifacts are kept (default: sigil-test-durations in the tmpdir)
 *   --offline       read DIR as it is and run no `gh`; with no run ids, every run in it
 */

// the source and not `dist/`, so that this needs no build: that module imports nothing, and node
// strips its types on every version `engines` allows
import { escapeControls } from '../packages/sigil/src/util/escape-controls.ts';
import { count, hasCount } from './platform-skips.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

// no prototype: a file's `platform` is looked up here, and `constructor` is not a name of an OS
const OS_NAMES = { __proto__: null, win32: 'Windows', linux: 'Linux', darwin: 'macOS' };
const SORTS = ['max', 'p99', 'median', 'n'];
/** What `matrix.os` in `test.yml` begins with, to the name `runner.os` gives the artifact. */
const MATRIX_OS = [
  ['ubuntu', 'Linux'],
  ['macos', 'macOS'],
  ['windows', 'Windows'],
];

/**
 * Text for a terminal: whitespace folded to one space, and everything else that
 * `escapeControls()` names written as an escape. An artifact is written by whatever ran in its
 * job, on any branch, so every cell and every message that can quote one goes through here,
 * before it is shortened or measured. `--json` does not: it is the data itself.
 */
function printable(text) {
  return escapeControls(String(text).replace(/\s+/g, ' '));
}

/**
 * Where a parsed file is not what the reporter writes, or `undefined` where it is all of what
 * the tables read. It is asked once, as a file is read, so that no table meets a value it
 * throws on: an artifact is written by whatever ran in its job, on any branch, and one bad
 * entry is that file skipped and not the whole report (SIG-1440).
 *
 * Asked for is only what every version of the reporter wrote. `notes`, `runner`,
 * `runnerEnvironment` and a case's fifth element came later and may be missing, and what is
 * in them is judged by whoever reads it.
 *
 * @returns {string | undefined}
 */
function faultIn(data) {
  const text = (value) => typeof value === 'string';
  if (!Array.isArray(data?.modules)) {
    return 'modules';
  }
  for (const key of ['platform', 'node']) {
    if (!text(data[key])) {
      return key;
    }
  }
  if (data.reason !== undefined && !text(data.reason)) {
    return 'reason';
  }
  for (const [i, module] of data.modules.entries()) {
    if (
      !text(module?.project) ||
      !text(module.file) ||
      !Number.isFinite(module.ms) ||
      !Array.isArray(module.tests)
    ) {
      return `modules[${i}]`;
    }
    const bad = module.tests.findIndex(
      (test) =>
        !Array.isArray(test) || !text(test[0]) || !text(test[1]) || !Number.isFinite(test[2])
    );
    if (bad !== -1) {
      return `modules[${i}].tests[${bad}]`;
    }
  }
}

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
 * each OS and node, and says how many jobs that is. `artifacts` are the parsed files, each
 * `{ run, data }`. A job is kept by `--os` and `--node`, and `jobs` is the jobs those two
 * kept, as in `collectNotes()`, so that the summary line and the table are over one set: a
 * job that `--file` or `--test` leave with no row is still a job.
 */
function collect(artifacts, filter) {
  const groups = new Map();
  let jobs = 0;
  for (const { run, data } of artifacts) {
    const os = OS_NAMES[data.platform] ?? data.platform;
    const node = String(data.node).split('.')[0];
    if (filter.os && !filter.os.includes(os.toLowerCase())) {
      continue;
    }
    if (filter.node && !filter.node.includes(node)) {
      continue;
    }
    jobs++;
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
  const rows = [...groups.values()].map((group) => ({
    os: group.os,
    node: group.node,
    name: group.name,
    ...summarize(group.samples, group.failed),
  }));
  return { rows, jobs };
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
  const body = rows.map((row) =>
    [
      row.os,
      row.node,
      row.n,
      ms(row.median),
      ms(row.p99),
      ms(row.max),
      row.maxRun,
      row.fail,
      shorten(printable(row.name), width),
    ].map(printable)
  );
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

/**
 * The runner a durations file names itself, and `undefined` for a file written before
 * SIG-1310, which has neither field. A GitHub-hosted job is `github-hosted` whatever its
 * `runner` says, because that is a VM named for the one job and would make a row of every
 * run; anything else is the `runner` name. A value that is not a non-empty string is not a
 * name, so a file that says something else is read as one that says nothing.
 *
 * @returns {string | undefined}
 */
function runnerOf(data) {
  if (data.runnerEnvironment === 'github-hosted') {
    return 'github-hosted';
  }
  return typeof data.runner === 'string' && data.runner !== '' ? data.runner : undefined;
}

/**
 * The jobs of a run as `fetchJobs()` kept them, keyed by node, OS and attempt, which is
 * all an artifact's name says of its job: `test-durations-node22-macOS-a1`. A job's own
 * name is `Test on node 22 and macos-latest`, whose OS is the matrix's and not the
 * runner's, so it goes through `MATRIX_OS`. A run with no file, or one that is not
 * readable, has no jobs, and an artifact of it that names no runner says `?`.
 *
 * @returns {Map<string, string>} node, OS and attempt to the runner's name.
 */
function runnersOf(dir, run) {
  const runners = new Map();
  let jobs;
  try {
    jobs = JSON.parse(readFileSync(join(dir, run, '.jobs.json'), 'utf8'));
  } catch {
    return runners;
  }
  for (const job of Array.isArray(jobs) ? jobs : []) {
    // an entry that is not what `fetchJobs()` keeps names no runner: a run's one artifact is
    // downloaded into `dir/<run>` itself, so this file is not certain to be the script's own
    if (typeof job?.name !== 'string' || !Number.isInteger(job.attempt)) {
      continue;
    }
    const match = /^Test on node (\d+) and (\S+)$/.exec(job.name);
    const os = MATRIX_OS.find(([prefix]) => match?.[2].startsWith(prefix))?.[1];
    if (match && os) {
      runners.set(
        `${match[1]}\t${os}\t${job.attempt}`,
        job.hosted ? 'github-hosted' : (typeof job.runner === 'string' && job.runner) || '?'
      );
    }
  }
  return runners;
}

/** The runner a job ran on: the file's own word, then the run's jobs file, then `?`. */
function runnerFor(data, name, run, runners) {
  const os = OS_NAMES[data.platform] ?? data.platform;
  const node = String(data.node).split('.')[0];
  const attempt = /-a(\d+)$/.exec(name)?.[1];
  return runnerOf(data) ?? runners.get(run)?.get(`${node}\t${os}\t${attempt}`) ?? '?';
}

/**
 * One row per OS, node and runner: the jobs seen, how many had no data, how many of those
 * with data excused a check, the checks excused in all, and each job's count newest run
 * first (`null` for no data). `artifacts` are `{ run, name, data }`, `name` being the
 * artifact's directory, and `runners` is `runnersOf()` for each run.
 */
function collectSilent(artifacts, runners, filter) {
  const groups = new Map();
  for (const { run, name, data } of artifacts) {
    const os = OS_NAMES[data.platform] ?? data.platform;
    const node = String(data.node).split('.')[0];
    if (filter.os && !filter.os.includes(os.toLowerCase())) {
      continue;
    }
    if (filter.node && !filter.node.includes(node)) {
      continue;
    }
    const runner = runnerFor(data, name, run, runners);
    const key = `${os}\t${node}\t${runner}`;
    const group = groups.get(key) ?? { os, node, runner, counts: [] };
    const found = hasCount(data) ? count(data) : undefined;
    group.counts.push(found ? found.skipped.length + found.steps.length : null);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(({ counts, ...group }) => {
      const known = counts.filter((value) => value !== null);
      return {
        ...group,
        jobs: counts.length,
        noData: counts.length - known.length,
        excusedJobs: known.filter((value) => value > 0).length,
        checks: known.reduce((sum, value) => sum + value, 0),
        counts,
      };
    })
    .sort(
      (a, b) => a.os.localeCompare(b.os) || b.node - a.node || a.runner.localeCompare(b.runner)
    );
}

/** The text of `collectSilent()`'s rows: a count is `-` where there is no data, which is not 0. */
function silentTable(rows) {
  const head = ['OS', 'node', 'runner', 'jobs', 'no data', 'excused', 'checks', 'per job'];
  const body = rows.map((row) =>
    [
      row.os,
      row.node,
      row.runner,
      row.jobs,
      row.noData,
      `${row.excusedJobs}/${row.jobs - row.noData}`,
      row.checks,
      row.counts.map((value) => (value === null ? '-' : String(value))).join(' '),
    ].map(printable)
  );
  const sizes = head.map((text, column) =>
    body.reduce((widest, line) => Math.max(widest, line[column].length), text.length)
  );
  const left = new Set([0, 2, 7]);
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

/**
 * Every note in the jobs of `artifacts` that the filter lets through, one row each, and how
 * many jobs that is. A job is kept by `--os` and `--node` and a note by `--file` and
 * `--test` as well, and `jobs` is the jobs the first two kept, so that the summary line
 * and the rows are over one set. A note is what the reporter keeps it as, a non-empty
 * string, and a job with none is a job and contributes no row. Newest run first (an id
 * grows with time), then by OS, node newest first and attempt, and a job's own notes in the
 * order the file has them.
 */
function collectNotes(artifacts, runners, filter) {
  const rows = [];
  let jobs = 0;
  for (const { run, name, data } of artifacts) {
    const os = OS_NAMES[data.platform] ?? data.platform;
    const node = String(data.node).split('.')[0];
    if (filter.os && !filter.os.includes(os.toLowerCase())) {
      continue;
    }
    if (filter.node && !filter.node.includes(node)) {
      continue;
    }
    jobs++;
    const runner = runnerFor(data, name, run, runners);
    const attempt = Number(/-a(\d+)$/.exec(name)?.[1] ?? 0);
    for (const module of data.modules) {
      if (filter.file && !`${module.project} ${module.file}`.toLowerCase().includes(filter.file)) {
        continue;
      }
      for (const [test, state, , , notes] of module.tests) {
        if (filter.test && !test.toLowerCase().includes(filter.test)) {
          continue;
        }
        for (const note of Array.isArray(notes) ? notes : []) {
          if (typeof note === 'string' && note !== '') {
            rows.push({ run, attempt, os, node, runner, file: module.file, test, state, note });
          }
        }
      }
    }
  }
  rows.sort(
    (a, b) =>
      Number(b.run) - Number(a.run) ||
      b.run.localeCompare(a.run) ||
      a.os.localeCompare(b.os) ||
      b.node - a.node ||
      b.attempt - a.attempt
  );
  return { rows, jobs };
}

/** The text of `collectNotes()`'s rows: the note is last and unpadded, with its whitespace folded. */
function notesTable(rows, width) {
  const head = ['run', 'OS', 'node', 'runner', 'test', 'note'];
  const body = rows.map((row) =>
    [
      row.run,
      row.os,
      row.node,
      row.runner,
      shorten(printable(`${row.file} > ${row.test}`), width),
      row.note,
    ].map(printable)
  );
  const sizes = head.map((text, column) =>
    body.reduce((widest, line) => Math.max(widest, line[column].length), text.length)
  );
  const line = (cells) =>
    cells
      .map((cell, column) => (column === cells.length - 1 ? cell : cell.padEnd(sizes[column])))
      .join('  ');
  return [line(head), ...body.map(line)].join('\n');
}

/** The ids of the latest completed runs of the Test workflow. */
function latestRuns(limit, branch, since) {
  const args = [
    'run',
    'list',
    '--workflow',
    'test.yml',
    '--status',
    'completed',
    '--limit',
    String(limit),
    '--json',
    'databaseId',
  ];
  if (branch) {
    args.push('--branch', branch);
  }
  if (since) {
    args.push('--created', `>=${since}`);
  }
  const result = gh(args);
  if (result.status !== 0) {
    throw new Error(`gh run list failed: ${result.stderr.trim()}`);
  }
  return JSON.parse(result.stdout).map((run) => String(run.databaseId));
}

/**
 * Keeps what a run's jobs say about where they ran, in `dir/<run>/.jobs.json`, once:
 * the name, the attempt, the runner and whether it is self-hosted. A file written before
 * SIG-1310 does not hold any of it, and only a run with one is asked about. A failure is a
 * line on stderr and no file, so the next look asks again.
 */
function fetchJobs(dir, run) {
  const file = join(dir, run, '.jobs.json');
  if (existsSync(file)) {
    return;
  }
  const result = gh([
    'api',
    '--paginate',
    `repos/{owner}/{repo}/actions/runs/${run}/jobs?filter=all&per_page=100`,
    '--jq',
    '.jobs[] | {name, attempt: .run_attempt, runner: .runner_name, hosted: ((.labels | index("self-hosted")) == null)}',
  ]);
  if (result.status !== 0) {
    console.error(printable(`run ${run}: its jobs could not be read: ${result.stderr.trim()}`));
    return;
  }
  const jobs = result.stdout
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
  writeFileSync(file, JSON.stringify(jobs));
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
  console.error(printable(`run ${run}: ${result.stderr.trim()}`));
  return false;
}

/** Every `.json` file under a directory, at any depth, but for the ones this script keeps (`.jobs.json`). */
function jsonFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.endsWith('.json') && !entry.name.startsWith('.')
    )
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
      notes: { type: 'boolean', default: false },
      offline: { type: 'boolean', default: false },
      os: { type: 'string' },
      'platform-silent': { type: 'boolean', default: false },
      runs: { type: 'string', default: '10' },
      since: { type: 'string' },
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

  if (values.since !== undefined) {
    if (!/^\d{4}-\d\d-\d\d$/.test(values.since)) {
      throw new Error(`--since is a date as YYYY-MM-DD, not ${values.since}`);
    }
    if (positionals.length || values.offline) {
      throw new Error('--since asks gh for runs, so it cannot go with run ids or --offline');
    }
  }
  const silent = values['platform-silent'];
  const notes = values.notes;
  if (silent && notes) {
    throw new Error('--notes and --platform-silent are two different tables, so ask for one');
  }

  let runs = positionals;
  if (!runs.length) {
    runs = values.offline
      ? // a run's id grows with time, so newest first is the order `gh run list` gives
        readdirSync(values.dir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort((a, b) => Number(b) - Number(a) || b.localeCompare(a))
      : latestRuns(Number(values.runs), values.branch, values.since);
  }
  mkdirSync(values.dir, { recursive: true });
  const artifacts = [];
  const runners = new Map();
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
        const fault = faultIn(data);
        if (fault) {
          throw new Error(`not a test durations file: bad \`${fault}\``);
        }
        artifacts.push({ run, name: basename(dirname(file)), data });
      } catch (error) {
        console.error(printable(`${file}: ${error.message}`));
      }
    }
    // only a file from before SIG-1310 needs the run's jobs to say where it ran
    if (
      (silent || notes) &&
      !values.offline &&
      artifacts.some((artifact) => artifact.run === run && runnerOf(artifact.data) === undefined)
    ) {
      fetchJobs(values.dir, run);
    }
  }

  if (silent) {
    for (const run of new Set(artifacts.map((artifact) => artifact.run))) {
      runners.set(run, runnersOf(values.dir, run));
    }
    const rows = collectSilent(artifacts, runners, filter);
    if (values.json) {
      console.log(JSON.stringify(rows, null, 2));
      return;
    }
    // both figures count the rows `--os` and `--node` kept, so the line agrees with the table
    const jobs = rows.reduce((sum, row) => sum + row.jobs, 0);
    const noData = rows.reduce((sum, row) => sum + row.noData, 0);
    console.log(
      `${runs.length} runs, ${without} with no artifacts, ${jobs} jobs, ${noData} with no data ` +
        `(checks the platform excused, a job's count where it has one and \`-\` where it does not, newest run first)`
    );
    if (rows.length) {
      console.log(silentTable(rows));
    }
    return;
  }

  if (notes) {
    for (const run of new Set(artifacts.map((artifact) => artifact.run))) {
      runners.set(run, runnersOf(values.dir, run));
    }
    const found = collectNotes(artifacts, runners, filter);
    if (values.json) {
      console.log(JSON.stringify(found.rows, null, 2));
      return;
    }
    console.log(
      `${runs.length} runs, ${without} with no artifacts, ${found.jobs} jobs, ${found.rows.length} notes ` +
        '(what the jobs said of their tests, newest run first)'
    );
    if (found.rows.length) {
      console.log(notesTable(found.rows, Number(values.width)));
    }
    return;
  }

  const sortKey = values.sort;
  const collected = collect(artifacts, filter);
  const rows = collected.rows.sort(
    (a, b) => b[sortKey] - a[sortKey] || a.name.localeCompare(b.name)
  );
  const top = Number(values.top);
  const shown = top ? rows.slice(0, top) : rows;
  if (values.json) {
    console.log(JSON.stringify(shown, null, 2));
    return;
  }
  console.log(
    `${runs.length} runs, ${without} with no artifacts, ${collected.jobs} jobs, ${rows.length} ${values.files ? 'file' : 'case'} rows ` +
      `(ms; sorted by ${sortKey}; showing ${shown.length})`
  );
  if (shown.length) {
    console.log(table(shown, Number(values.width), values.files ? 'file' : 'case'));
  }
}

try {
  main();
} catch (error) {
  console.error(printable(error.message));
  process.exitCode = 1;
}
