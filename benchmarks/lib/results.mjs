/**
 * The result of one run of one scenario, as data.
 *
 * One JSON file per run, the same shape for every suite, so a report can read
 * all of them without knowing which suite wrote which. A later suite adds
 * scenarios and competitors; it does not add fields. The shape is documented in
 * `benchmarks/README.md` and is **this validator**: there is no second
 * specification to drift from it, and `writeResult()` refuses a result it does
 * not accept.
 */
import { describeMachine, describeRevision, finishMachine } from './machine.mjs';
import { versionOf } from './versions.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The version of the shape. A change to a field's meaning moves it. */
export const SCHEMA_VERSION = 1;

/**
 * @typedef {import('./stats.mjs').Summary} Summary
 * @typedef {import('./machine.mjs').Machine} Machine
 *
 * @typedef {object} Competitor
 * @property {string} name - What the report calls it: `commander`, `sigil main()`.
 * @property {string} package - The npm package (or `node:` builtin) that was measured.
 * @property {string} version - Its installed version, read from its `package.json`.
 *   A `node:` builtin's version is the node that ran it.
 * @property {Summary} timing - Wall time per iteration or per spawn, in milliseconds.
 * @property {number[]} rounds - The median of each interleaved round, in milliseconds,
 *   so the spread between rounds is visible and not only the pooled figure.
 * @property {Summary} [rss] - Peak resident set size of a spawned process, in bytes,
 *   from runs that were not timed. Only a `spawn` result has it.
 * @property {Footprint} [footprint] - What installing or importing it costs, in bytes
 *   and counts. Deterministic, so a number and not a summary.
 * @property {Summary} [bytes] - Bytes written per iteration: to the terminal for a frame, the
 *   length of a string for a render. One sample is one iteration, as in `timing`.
 * @property {Summary} [allocated] - Bytes V8 allocated per iteration, from
 *   `v8.getHeapStatistics().total_allocated_bytes`: the heap and nothing native.
 * @property {string} [notes] - What this side does that another does not.
 */

/**
 * What a competitor weighs, every field optional and a non-negative number: only the footprint
 * suite writes them, and which it writes depends on what it measured.
 *
 * @typedef {object} Footprint
 * @property {number} [packedBytes] - The tarballs of every package in the installed tree.
 * @property {number} [unpackedBytes] - Every file of every package in it, apparent size.
 * @property {number} [codeBytes] - Of those, the `.js`, `.mjs` and `.cjs` files.
 * @property {number} [nativeBytes] - Of those, the `.node`, `.wasm`, `.so` and `.dylib` files.
 * @property {number} [packages] - Packages in the tree, a nested copy counted again.
 * @property {number} [files] - Files in it.
 * @property {number} [installScripts] - Packages in it that npm would run an install script for.
 * @property {number} [modules] - Bundles that a static `import` of one entry loads.
 * @property {number} [staticBytes] - The bytes of those bundles.
 *
 * @typedef {object} Result
 * @property {1} schema - `SCHEMA_VERSION`.
 * @property {string} suite - The suite: `smoke`, `parsing`.
 * @property {string} scenario - The scenario in it: `three-flags`.
 * @property {string} description - One sentence on what was done.
 * @property {'in-process' | 'spawn'} kind - Timed inside one process, or across spawns.
 * @property {string} startedAt - ISO 8601, UTC.
 * @property {string} finishedAt - ISO 8601, UTC.
 * @property {Record<string, string | number | boolean>} settings - Rounds, warmup and
 *   anything else that decides how the figures were taken, so two runs compare honestly.
 * @property {Machine} machine - Where it ran.
 * @property {import('./machine.mjs').Revision} revision - Which checkout of this repository.
 * @property {Competitor[]} competitors - At least two.
 * @property {string[]} [notes] - What a reader needs to know that the figures do not say.
 */

/** Every field a result may have; one that is not here is a field somebody added. */
const RESULT_KEYS = [
  'schema',
  'suite',
  'scenario',
  'description',
  'kind',
  'startedAt',
  'finishedAt',
  'settings',
  'machine',
  'revision',
  'competitors',
  'notes',
];
const MACHINE_KEYS = ['os', 'release', 'arch', 'cpu', 'cores', 'memoryBytes', 'node', 'load'];

/**
 * @param {Record<string, unknown>} value
 * @param {string[]} allowed
 * @param {string} where
 * @param {string[]} errors
 */
function checkKeys(value, allowed, where, errors) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      errors.push(`${where}.${key} is not a field of ${where}`);
    }
  }
}

const COMPETITOR_KEYS = [
  'name',
  'package',
  'version',
  'timing',
  'rounds',
  'rss',
  'footprint',
  'bytes',
  'allocated',
  'notes',
];

/** The fields of a competitor's `footprint`, which is how "later suites add no fields" holds for it. */
export const FOOTPRINT_KEYS = [
  'packedBytes',
  'unpackedBytes',
  'codeBytes',
  'nativeBytes',
  'packages',
  'files',
  'installScripts',
  'modules',
  'staticBytes',
];

/** What `Date.prototype.toISOString()` writes. */
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** A suite or scenario name: lower case, digits and dashes, so it is a safe file name. */
const NAME = /^[a-z0-9][a-z0-9-]*$/;

const SUMMARY_KEYS = ['n', 'min', 'median', 'mean', 'p95', 'max'];

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * @param {unknown} value
 * @param {string} where
 * @param {string[]} errors
 */
function checkSummary(value, where, errors) {
  if (!isObject(value)) {
    errors.push(`${where} must be an object`);
    return;
  }
  checkKeys(value, SUMMARY_KEYS, where, errors);
  const missing = SUMMARY_KEYS.filter((key) => !isNumber(value[key]));
  for (const key of missing) {
    errors.push(`${where}.${key} must be a finite number`);
  }
  if (missing.length > 0) {
    return;
  }
  const { n, min, median, mean, p95, max } = /** @type {Summary} */ (value);
  if (!Number.isInteger(n) || n < 1) {
    errors.push(`${where}.n must be a positive integer`);
  }
  if (min < 0) {
    errors.push(`${where}.min must not be negative`);
  }
  if (!(min <= median && median <= p95 && p95 <= max && min <= mean && mean <= max)) {
    errors.push(`${where} must satisfy min <= median <= p95 <= max, and min <= mean <= max`);
  }
}

/**
 * @param {unknown} value
 * @param {string} where
 * @param {string[]} errors
 */
function checkString(value, where, errors) {
  if (typeof value !== 'string' || value === '') {
    errors.push(`${where} must be a non-empty string`);
  }
}

/**
 * What is wrong with a result, or nothing if it is a result.
 *
 * @param {unknown} result - A parsed JSON value.
 * @returns {string[]} One message per problem; empty when valid.
 */
export function validateResult(result) {
  /** @type {string[]} */
  const errors = [];
  if (!isObject(result)) {
    return ['a result must be an object'];
  }
  for (const key of Object.keys(result)) {
    if (!RESULT_KEYS.includes(key)) {
      errors.push(`${key} is not a field of a result`);
    }
  }
  if (result.schema !== SCHEMA_VERSION) {
    errors.push(`schema must be ${SCHEMA_VERSION}`);
  }
  for (const key of ['suite', 'scenario']) {
    if (typeof result[key] !== 'string' || !NAME.test(result[key])) {
      errors.push(`${key} must be lower case letters, digits and dashes`);
    }
  }
  checkString(result.description, 'description', errors);
  if (result.kind !== 'in-process' && result.kind !== 'spawn') {
    errors.push('kind must be "in-process" or "spawn"');
  }
  for (const key of ['startedAt', 'finishedAt']) {
    const value = result[key];
    if (typeof value !== 'string' || !ISO.test(value) || Number.isNaN(Date.parse(value))) {
      errors.push(`${key} must be an ISO 8601 UTC date, as toISOString() writes it`);
    }
  }
  if (!isObject(result.settings)) {
    errors.push('settings must be an object');
  } else {
    for (const [key, value] of Object.entries(result.settings)) {
      if (!['string', 'number', 'boolean'].includes(typeof value)) {
        errors.push(`settings.${key} must be a string, a number or a boolean`);
      }
    }
  }

  const machine = result.machine;
  if (!isObject(machine)) {
    errors.push('machine must be an object');
  } else {
    checkKeys(machine, MACHINE_KEYS, 'machine', errors);
    for (const key of ['os', 'release', 'arch', 'cpu', 'node']) {
      checkString(machine[key], `machine.${key}`, errors);
    }
    for (const key of ['cores', 'memoryBytes']) {
      if (!isNumber(machine[key]) || machine[key] <= 0) {
        errors.push(`machine.${key} must be a positive number`);
      }
    }
    const load = machine.load;
    if (!isObject(load)) {
      errors.push('machine.load must be an object');
    } else {
      checkKeys(load, ['before', 'after'], 'machine.load', errors);
      for (const key of ['before', 'after']) {
        const values = load[key];
        if (!Array.isArray(values) || values.length !== 3 || !values.every(isNumber)) {
          errors.push(`machine.load.${key} must be the 1, 5 and 15 minute averages`);
        }
      }
    }
  }

  const revision = result.revision;
  if (!isObject(revision)) {
    errors.push('revision must be an object');
  } else {
    checkKeys(revision, ['commit', 'dirty'], 'revision', errors);
    if (
      revision.commit !== null &&
      (typeof revision.commit !== 'string' || revision.commit === '')
    ) {
      errors.push('revision.commit must be a commit, or null when there is none');
    }
    if (typeof revision.dirty !== 'boolean') {
      errors.push('revision.dirty must be a boolean');
    }
  }

  if (!Array.isArray(result.competitors) || result.competitors.length < 2) {
    errors.push('competitors must list at least two, because a benchmark compares');
  } else {
    const names = new Set();
    result.competitors.forEach((competitor, index) => {
      const where = `competitors[${index}]`;
      if (!isObject(competitor)) {
        errors.push(`${where} must be an object`);
        return;
      }
      for (const key of Object.keys(competitor)) {
        if (!COMPETITOR_KEYS.includes(key)) {
          errors.push(`${where}.${key} is not a field of a competitor`);
        }
      }
      for (const key of ['name', 'package', 'version']) {
        checkString(competitor[key], `${where}.${key}`, errors);
      }
      if (names.has(competitor.name)) {
        errors.push(`${where}.name "${competitor.name}" is listed twice`);
      }
      names.add(competitor.name);
      checkSummary(competitor.timing, `${where}.timing`, errors);
      if (!Array.isArray(competitor.rounds) || !competitor.rounds.every(isNumber)) {
        errors.push(`${where}.rounds must be an array of numbers`);
      } else if (competitor.rounds.length === 0) {
        errors.push(`${where}.rounds must not be empty`);
      }
      if (competitor.rss !== undefined) {
        if (result.kind !== 'spawn') {
          errors.push(`${where}.rss is only measured for a spawn result`);
        }
        checkSummary(competitor.rss, `${where}.rss`, errors);
      }
      if (competitor.footprint !== undefined) {
        const footprint = competitor.footprint;
        if (!isObject(footprint) || Object.keys(footprint).length === 0) {
          errors.push(`${where}.footprint must be an object with at least one field`);
        } else {
          checkKeys(footprint, FOOTPRINT_KEYS, `${where}.footprint`, errors);
          for (const [key, value] of Object.entries(footprint)) {
            if (!isNumber(value) || value < 0 || !Number.isInteger(value)) {
              errors.push(`${where}.footprint.${key} must be a non-negative integer`);
            }
          }
        }
      }
      for (const key of ['bytes', 'allocated']) {
        if (competitor[key] !== undefined) {
          checkSummary(competitor[key], `${where}.${key}`, errors);
        }
      }
      if (competitor.notes !== undefined) {
        checkString(competitor.notes, `${where}.notes`, errors);
      }
    });
  }

  if (result.notes !== undefined) {
    if (!Array.isArray(result.notes) || !result.notes.every((note) => typeof note === 'string')) {
      errors.push('notes must be an array of strings');
    }
  }
  return errors;
}

/**
 * A competitor as a suite hands it over, before it is measured: a name, and the
 * *package* it stands for. The version is read, never given.
 *
 * @typedef {object} CompetitorInput
 * @property {string} name - What the report calls it.
 * @property {string} package - An installed npm package, or a `node:` builtin.
 * @property {string} [notes] - What this side does that another does not.
 * @property {string} [from] - A directory with its own `node_modules` that the package
 *   was installed into, when it is not `benchmarks/node_modules`. Not written to the result.
 */

/**
 * Builds a result, filling in what a suite must not type by hand: the schema,
 * the machine, the dates and each competitor's installed version. It validates
 * before it returns, so a suite that drifts from the shape fails where it is
 * written and not in a report.
 *
 * @param {object} fields
 * @param {string} fields.suite
 * @param {string} fields.scenario
 * @param {string} fields.description
 * @param {'in-process' | 'spawn'} fields.kind
 * @param {Record<string, string | number | boolean>} fields.settings
 * @param {(CompetitorInput & { timing: Summary, rounds: number[], rss?: Summary, footprint?: Footprint, bytes?: Summary, allocated?: Summary })[]} fields.competitors
 * @param {string} fields.startedAt - From `new Date().toISOString()` before the run.
 * @param {Machine} fields.machine - From `describeMachine()` before the run.
 * @param {string[]} [fields.notes]
 * @returns {Result} The result, valid.
 * @throws {Error} Listing every problem, when it is not.
 */
export function createResult(fields) {
  const { competitors, machine, ...rest } = fields;
  /** @type {Result} */
  const result = {
    schema: SCHEMA_VERSION,
    ...rest,
    finishedAt: new Date().toISOString(),
    machine: finishMachine(machine),
    revision: describeRevision(),
    competitors: competitors.map(({ name, package: pkg, notes, from, ...measured }) => ({
      name,
      ...versionOf(pkg, from),
      ...measured,
      ...(notes === undefined ? {} : { notes }),
    })),
  };
  assertResult(result);
  return result;
}

/**
 * @param {unknown} result
 * @returns {asserts result is Result}
 */
export function assertResult(result) {
  const errors = validateResult(result);
  if (errors.length > 0) {
    throw new Error(`Not a valid benchmark result:\n  ${errors.join('\n  ')}`);
  }
}

/** `benchmarks/results/`, or `SIGIL_BENCH_RESULTS` when it is set and not empty. */
export function resultsDir() {
  return (
    process.env.SIGIL_BENCH_RESULTS ||
    join(dirname(fileURLToPath(import.meta.url)), '..', 'results')
  );
}

/**
 * Writes a result to `<dir>/<suite>_<scenario>_<startedAt>.json`. The stamp has
 * no colon, which Windows does not allow in a file name, and carries the
 * milliseconds so that two runs in one second do not share a file. The
 * underscore is the separator because a name cannot contain one: `a-b` and `c`
 * are not `a` and `b-c`.
 *
 * @param {Result} result - A valid result.
 * @param {string} [dir] - Where to write it. Defaults to `resultsDir()`.
 * @returns {string} The path it wrote.
 */
export function writeResult(result, dir = resultsDir()) {
  assertResult(result);
  const stamp = result.startedAt.replace(/[-:]/g, '');
  const file = join(dir, `${result.suite}_${result.scenario}_${stamp}.json`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  return file;
}

/**
 * Builds a machine block at the start of a run. Re-exported so a suite imports
 * everything about a result from here.
 */
export { describeMachine };

/**
 * A result as the table a person reads: the median and 95th percentile of each
 * competitor, and how it compares with the fastest.
 *
 * @param {Result} result - A valid result.
 * @returns {string} Lines, without a trailing newline.
 */
export function formatResult(result) {
  const fastest = Math.min(...result.competitors.map((c) => c.timing.median));
  const width = Math.max(...result.competitors.map((c) => c.name.length));
  const lines = [
    `${result.suite} / ${result.scenario} (${result.kind}, ${result.machine.os} ${result.machine.arch}, node ${result.machine.node})`,
    `load before ${result.machine.load.before.join(' ')}, after ${result.machine.load.after.join(' ')}`,
  ];
  for (const { name, version, timing, rss, footprint, bytes, allocated } of result.competitors) {
    const ratio = fastest > 0 ? ` x${(timing.median / fastest).toFixed(2)}` : '';
    const memory = rss === undefined ? '' : `  rss ${(rss.median / 1024 / 1024).toFixed(1)} MiB`;
    const written = bytes === undefined ? '' : `  written ${Math.round(bytes.median)} B`;
    const heap =
      allocated === undefined
        ? ''
        : `  allocated ${(allocated.median / 1024 / 1024).toFixed(2)} MiB`;
    const weight =
      footprint === undefined
        ? ''
        : Object.entries(footprint)
            .map(([key, value]) => `  ${key} ${value.toLocaleString('en-US')}`)
            .join('');
    lines.push(
      `  ${name.padEnd(width)}  ${version.padEnd(10)} median ${timing.median.toFixed(4)} ms  p95 ${timing.p95.toFixed(4)} ms${ratio}${written}${heap}${memory}${weight}`
    );
  }
  return lines.join('\n');
}
