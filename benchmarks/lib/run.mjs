/**
 * One run of the suites, as data: `results/<date>-<host-hash>.json`.
 *
 * A result is one scenario. A run is every scenario that one `pnpm bench` produced, on one
 * machine, at one commit, so a report can say where all of it came from once. The scenarios
 * inside it are ordinary results and are held to `validateResult()`; this file adds only what
 * a run is, and no second description of a result.
 */
import { formatValue } from './format.mjs';
import { hostHash } from './machine.mjs';
import { validateResult } from './results.mjs';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

/** The version of the shape of a run. A change to a field's meaning moves it. */
export const RUN_SCHEMA_VERSION = 1;

/**
 * The order the suites run in, which is the order a report lists them: the cheap ones first, and
 * the one that takes minutes and draws frames last, so a run that is stopped early has lost
 * the least. A suite directory that is not here is refused rather than run last, so an order is
 * a decision somebody made.
 */
export const SUITE_ORDER = [
  'smoke',
  'primitives',
  'parse',
  'startup',
  'footprint',
  'components',
  'tui',
];

/**
 * @typedef {import('./results.mjs').Result} Result
 *
 * @typedef {object} Run
 * @property {1} schema - `RUN_SCHEMA_VERSION`.
 * @property {string} host - `hostHash()`: which machine, without its name.
 * @property {string} startedAt - ISO 8601, UTC, before the first suite.
 * @property {string} finishedAt - ISO 8601, UTC, after the last.
 * @property {boolean} quick - A short run, which is not one to quote.
 * @property {string[]} suites - The suites that ran, in the order they ran.
 * @property {Result[]} results - Every scenario they produced, in the order they were produced.
 */

/**
 * The suites a run covers, in the fixed order, whatever order they were asked for in.
 *
 * @param {string[]} available - The directories under `suites/` that hold an `index.mjs`.
 * @param {string[]} asked - What the command line named; none means all of them.
 * @returns {string[]} The suites to run.
 * @throws {Error} When a suite is not there, or there is one `SUITE_ORDER` does not place.
 */
export function orderSuites(available, asked) {
  const unplaced = available.filter((name) => !SUITE_ORDER.includes(name));
  if (unplaced.length > 0) {
    throw new Error(
      `${unplaced.join(', ')} ${unplaced.length === 1 ? 'is a suite' : 'are suites'} that SUITE_ORDER in lib/run.mjs does not place.`
    );
  }
  const known = SUITE_ORDER.filter((name) => available.includes(name));
  const unknown = asked.filter((name) => !known.includes(name));
  if (unknown.length > 0) {
    throw new Error(`No such suite: ${unknown.join(', ')}. The suites are ${known.join(', ')}.`);
  }
  return asked.length > 0 ? known.filter((name) => asked.includes(name)) : known;
}

/**
 * The file name for a run: `<yyyy-mm-dd>-<host hash>.json` for a whole run, and the same with
 * `-quick` and the suites named when it is not, so that a short run does not take the name of
 * the one worth keeping.
 *
 * @param {Pick<Run, 'host' | 'startedAt' | 'quick' | 'suites'>} run
 * @param {string[]} all - Every suite there is, to tell a whole run from part of one.
 * @returns {string} A file name, without a directory.
 */
export function runFileName(run, all) {
  const whole = all.every((name) => run.suites.includes(name));
  const parts = [run.startedAt.slice(0, 10), run.host];
  if (run.quick) {
    parts.push('quick');
  }
  if (!whole) {
    parts.push(run.suites.join('+'));
  }
  return `${parts.join('-')}.json`;
}

/**
 * What is wrong with a run, or nothing if it is one.
 *
 * @param {unknown} run - A parsed JSON value.
 * @returns {string[]} One message per problem; empty when valid.
 */
export function validateRun(run) {
  if (typeof run !== 'object' || run === null || Array.isArray(run)) {
    return ['a run must be an object'];
  }
  const value = /** @type {Record<string, unknown>} */ (run);
  /** @type {string[]} */
  const errors = [];
  const allowed = ['schema', 'host', 'startedAt', 'finishedAt', 'quick', 'suites', 'results'];
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      errors.push(`${key} is not a field of a run`);
    }
  }
  if (value.schema !== RUN_SCHEMA_VERSION) {
    errors.push(`schema must be ${RUN_SCHEMA_VERSION}`);
  }
  if (typeof value.host !== 'string' || !/^[0-9a-f]{8}$/.test(value.host)) {
    errors.push('host must be eight lower case hex digits');
  }
  for (const key of ['startedAt', 'finishedAt']) {
    const stamp = value[key];
    if (typeof stamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(stamp)) {
      errors.push(`${key} must be an ISO 8601 UTC date`);
    }
  }
  if (typeof value.quick !== 'boolean') {
    errors.push('quick must be a boolean');
  }
  if (
    !Array.isArray(value.suites) ||
    value.suites.length === 0 ||
    !value.suites.every((name) => typeof name === 'string')
  ) {
    errors.push('suites must list the suites that ran');
  }
  if (!Array.isArray(value.results) || value.results.length === 0) {
    errors.push('results must list at least one scenario');
    return errors;
  }
  const hardware = value.results[0]?.machine;
  if (
    typeof value.host === 'string' &&
    /^[0-9a-f]{8}$/.test(value.host) &&
    validateResult(value.results[0]).length === 0 &&
    value.host !== hostHash(hardware)
  ) {
    errors.push('host is not the hash of results[0].machine');
  }
  /** @type {Result | undefined} */
  let first;
  value.results.forEach((result, index) => {
    const problems = validateResult(result);
    for (const problem of problems) {
      errors.push(`results[${index}]: ${problem}`);
    }
    if (problems.length > 0) {
      return;
    }
    first ??= result;
    // one run is one machine at one commit; a file that mixes two is two claims under one name
    const same = (/** @type {Result['machine']} */ m) =>
      JSON.stringify([m.os, m.arch, m.cpu, m.cores, m.memoryBytes, m.node]);
    if (same(first.machine) !== same(result.machine)) {
      errors.push(`results[${index}] ran on a different machine from results[0]`);
    }
    if (first.revision.commit !== result.revision.commit) {
      errors.push(`results[${index}] measured a different commit from results[0]`);
    }
    if (!Array.isArray(value.suites) || !value.suites.includes(result.suite)) {
      errors.push(`results[${index}] is from ${result.suite}, which the run does not list`);
    }
  });
  return errors;
}

/**
 * @param {unknown} run
 * @returns {asserts run is Run}
 */
export function assertRun(run) {
  const errors = validateRun(run);
  if (errors.length > 0) {
    throw new Error(`Not a valid benchmark run:\n  ${errors.join('\n  ')}`);
  }
}

/**
 * Builds a run from the results of the suites, valid or it throws.
 *
 * @param {object} fields
 * @param {string} fields.startedAt - From `new Date().toISOString()` before the first suite.
 * @param {boolean} fields.quick
 * @param {string[]} fields.suites
 * @param {Result[]} fields.results
 * @returns {Run}
 */
export function createRun({ startedAt, quick, suites, results }) {
  const machine = results[0]?.machine;
  if (machine === undefined) {
    throw new Error('A run needs at least one result.');
  }
  /** @type {Run} */
  const run = {
    schema: RUN_SCHEMA_VERSION,
    host: hostHash(machine),
    startedAt,
    finishedAt: new Date().toISOString(),
    quick,
    suites,
    results,
  };
  assertRun(run);
  return run;
}

/**
 * Where a run would be written, and nothing written.
 *
 * @param {string} dir
 * @param {Parameters<typeof runFileName>[0]} run
 * @param {string[]} all
 * @returns {string}
 */
export function runPath(dir, run, all) {
  return join(dir, runFileName(run, all));
}

/**
 * Where a run in progress is kept: the run's own name with `.partial` before the extension. It
 * holds the suites that have finished so far, and is replaced after each one, so a run that fails
 * or is interrupted keeps everything but the suite it was in.
 *
 * @param {string} file - The run's own path, from `runPath()`.
 * @returns {string}
 */
export function progressPath(file) {
  return file.replace(/\.json$/, '.partial.json');
}

/**
 * @typedef {object} Suite
 * @property {(options: { quick: boolean }) => Promise<Result[]>} run
 */

/**
 * Runs the suites in order and writes the run. After each suite the suites finished so far are
 * written to `progressPath(file)`; after the last the whole run is written to `file` and the
 * progress file removed. A suite that throws leaves the progress file as it was after the suite
 * before it, and the error is rethrown with the progress file's path on it.
 *
 * @param {object} options
 * @param {string[]} options.suites - In the order to run them.
 * @param {(name: string) => Promise<Suite>} options.load
 * @param {boolean} options.quick
 * @param {string} options.startedAt
 * @param {string} options.file - Where the whole run goes.
 * @param {(result: Result) => void} [options.onResult] - Called as each result arrives.
 * @param {string} [options.home] - The home directory to refuse; this machine's by default.
 * @returns {Promise<string>} The path of the whole run.
 */
export async function runSuites({
  suites,
  load,
  quick,
  startedAt,
  file,
  onResult,
  home = homedir(),
}) {
  const partial = progressPath(file);
  /** @type {Result[]} */
  const results = [];
  /** @type {string[]} */
  const finished = [];
  for (const name of suites) {
    try {
      const suite = await load(name);
      for (const result of await suite.run({ quick })) {
        try {
          refuseHomeDirectory(result, home);
        } catch (error) {
          throw new Error(
            `${result.suite} / ${result.scenario}: ${error instanceof Error ? error.message : error}.`
          );
        }
        results.push(result);
        onResult?.(result);
      }
    } catch (error) {
      const kept =
        finished.length > 0
          ? ` The suites that finished (${finished.join(', ')}) are in ${partial}.`
          : ' No suite had finished, so nothing was written.';
      throw new Error(`${error instanceof Error ? error.message : error}${kept}`, { cause: error });
    }
    finished.push(name);
    if (finished.length < suites.length) {
      writeRun(createRun({ startedAt, quick, suites: [...finished], results }), partial, { home });
    }
  }
  writeRun(createRun({ startedAt, quick, suites, results }), file, { home });
  rmSync(partial, { force: true });
  return file;
}

/**
 * Every string a value holds, keys included.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function strings(value) {
  /** @type {string[]} */
  const found = [];
  JSON.stringify(value, (key, inner) => {
    found.push(key);
    if (typeof inner === 'string') {
      found.push(inner);
    }
    return inner;
  });
  return found;
}

/**
 * A path as it can be compared across spellings: forward slashes, lower case. A Windows path is
 * written `C:\\Users\\x` in JSON text and `C:/Users/x` by half the tools that print one, so the
 * text is not what is compared.
 *
 * @param {string} path
 * @returns {string}
 */
function spelled(path) {
  return path.replace(/\\/g, '/').toLowerCase();
}

/**
 * What in a run names the person who ran it: the home directory, in any spelling of a path. A
 * note that quotes an absolute path is how a user name gets into a repository. It is asked of
 * each result as it arrives, so that a refusal comes before minutes of work are lost and not
 * after them. The host name is not asked: nothing writes it, a name as short as `node` or
 * `linux` would match what is in every run, and a refusal there costs the whole run.
 *
 * @param {unknown} value - A result or a run.
 * @param {string} [home] - The home directory; this machine's unless a test gives one.
 * @returns {string | undefined} The first string that holds it, or nothing.
 */
export function findHomeDirectory(value, home = homedir()) {
  const needle = spelled(home).replace(/\/+$/, '');
  // A home of one segment (`/root`, `/app`, `C:`) names nobody, and as a substring it would match
  // `/app` in a note about a route, or `/sigil` in `@ttylabs/sigil`. A home with a user in it has
  // two. The match also has to start and stop at a path boundary, so that `/home/ci` is not
  // `/home/circleci`.
  if (needle.split('/').filter(Boolean).length < 2) {
    return undefined;
  }
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const at = new RegExp(`(?<![\\w.~-])${escaped}(?![\\w.~-])`);
  return strings(value).find((text) => at.test(spelled(text)));
}

/**
 * Refuses a result that holds the home directory, saying which string. Asked of each result as it
 * arrives, so that a run stops at the first and not after the last.
 *
 * @param {unknown} result
 * @param {string} [home]
 * @throws {Error} Naming the string.
 */
export function refuseHomeDirectory(result, home = homedir()) {
  const found = findHomeDirectory(result, home);
  if (found !== undefined) {
    throw new Error(
      `it holds this machine's home directory: ${JSON.stringify(found.slice(0, 120))}`
    );
  }
}

/**
 * Writes a run, refusing one that holds the home directory (see `findHomeDirectory()`). The file
 * is what the repository's formatter would leave (`formatValue()`), so a baseline can be committed
 * as it was written. A formatter that fails now, after minutes of suites, does not lose them: the
 * run is written as `JSON.stringify` has it, with a warning that `pnpm fmt` will fix it.
 *
 * @param {Run} run - A valid run.
 * @param {string} file - Where to write it.
 * @param {object} [names] - What must not appear; this machine's, unless a test gives them.
 * @param {string} [names.home]
 * @param {(value: unknown) => string} [names.format] - The formatter; a test replaces it.
 * @returns {string} The path it wrote.
 */
export function writeRun(run, file, { home = homedir(), format = formatValue } = {}) {
  assertRun(run);
  try {
    refuseHomeDirectory(run, home);
  } catch (error) {
    throw new Error(
      `Refusing to write ${basename(file)}: ${error instanceof Error ? error.message : error}`
    );
  }
  mkdirSync(dirname(file), { recursive: true });
  /** @type {string} */
  let text;
  try {
    text = format(run);
  } catch (error) {
    text = `${JSON.stringify(run, null, 2)}\n`;
    console.warn(
      `${basename(file)} is not formatted, because ${error instanceof Error ? error.message : error}. Run pnpm fmt at the repository root.`
    );
  }
  writeFileSync(file, text);
  return file;
}

/**
 * @param {string} file
 * @returns {Run} A valid run.
 * @throws {Error} Naming the file, when it is not JSON or not a run.
 */
export function readRun(file) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file} is not JSON: ${error instanceof Error ? error.message : error}`);
  }
  const errors = validateRun(parsed);
  if (errors.length > 0) {
    throw new Error(`${file} is not a benchmark run:\n  ${errors.join('\n  ')}`);
  }
  return parsed;
}

/**
 * The run files in a directory, oldest name first. The date leads the name, so this is
 * oldest first within a host.
 *
 * @param {string} dir
 * @returns {string[]} Paths; empty when the directory is not there.
 */
export function listRuns(dir) {
  return existsSync(dir) && statSync(dir).isDirectory()
    ? readdirSync(dir)
        .filter((name) => name.endsWith('.json'))
        .sort()
        .map((name) => join(dir, name))
    : [];
}

/**
 * The run in a directory that started last, which is not the last by name: a directory may
 * hold other JSON (an older layout wrote one file per scenario) and a partial run of the same
 * day sorts by its suffix. A file that is not a run is skipped, not reported.
 *
 * @param {string} dir
 * @returns {string | undefined} A path, or nothing when no file in it is a run.
 */
export function newestRun(dir) {
  /** @type {{ file: string, startedAt: string } | undefined} */
  let newest;
  for (const file of listRuns(dir)) {
    try {
      const run = JSON.parse(readFileSync(file, 'utf8'));
      if (
        validateRun(run).length === 0 &&
        (newest === undefined || run.startedAt > newest.startedAt)
      ) {
        newest = { file, startedAt: run.startedAt };
      }
    } catch {
      // not JSON, so not a run
    }
  }
  return newest?.file;
}
