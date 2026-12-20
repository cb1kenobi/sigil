/**
 * Counts what a CI job did not test because the platform delivered no file event,
 * and writes the count to the job's summary. Run after the tests, from the
 * durations file `scripts/test-durations-reporter.mjs` wrote:
 *
 *     SIGIL_TEST_DURATIONS=<file> node scripts/platform-skips.mjs
 *
 * A second thing is listed beside it and is **not** in the number: a wait that succeeded
 * while the test's second watcher heard nothing about the write (`CANARY_BLIND`). The
 * config watcher published, so nothing was excused; what is said is that the control
 * which separates a dead watcher from a silent platform was blind there, which is a
 * fact about what the platform names in a rename-over and not about the platform's
 * hour. It is its own line so that the number keeps its one meaning.
 *
 * The count is two things: a test that skipped itself with a reason holding
 * `PLATFORM_SILENT` (`packages/sigil/test/config/watch-real.test.ts`), and a note
 * holding it on a test that passed (`packages/cli/test/demos.test.ts` puts one for
 * every step `demos/config/04-watch.js` printed it for). The first is a skip and
 * shows in the console as one; the second is a pass, which is why it needs a count
 * at all. See "A check that was excused is counted" in
 * `packages/sigil/src/config/AGENTS.md`.
 *
 * It reports and never fails: a count is not a verdict, and the reasons are in that
 * entry. What it must not do is say nothing. A file that is not there, or is not
 * readable, is a line in the summary, and a `::warning::` on Actions, that says the
 * count is unknown -- never a zero, which would read as a job that tested everything.
 * Every error it can hit is caught and said, and the exit code is 0.
 *
 * On Actions it appends to the file `GITHUB_STEP_SUMMARY` names, and on every run
 * it prints the same text, so the log has it too and a person can run it by hand.
 */

import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The words that mark a check as excused by the platform. It is lower case and a
 * fragment, so that a skip reason and a demo's line can each carry it inside their
 * own sentence. `packages/cli/test/platform-skips.test.ts` fails when the test or the
 * demo stops saying it, since a demo cannot import this file and the two would
 * otherwise part without anything failing.
 */
export const PLATFORM_SILENT = 'the platform delivered no event';

/**
 * The words of a note on a wait that **succeeded** while the second watcher heard nothing
 * about the write. It must not hold `PLATFORM_SILENT`, and it is spelled out in the test
 * and the demo for the reason that one is: `platform-skips.test.ts` reads both.
 */
export const CANARY_BLIND = 'the second watcher heard nothing about a write that was published';

/**
 * Whether a count read from a durations file is a count. A file written before SIG-1305
 * has no notes to read and so no excused check in it whatever the run did, and reading
 * that as 0 would say the job tested everything. The reporter marks a file with a
 * top-level `notes: true`, and a file from before that marker that has a note anywhere
 * is read as one that does too. A run that was `interrupted` (a stall's end, a cancel)
 * may not have reached the checks it would have excused, so its count is not one either.
 * `scripts/test-durations.mjs` is the reader that asks. The job's own summary does not:
 * the file it reads was written a step before, by a reporter that marks it.
 *
 * @param {unknown} data - The parsed file.
 * @returns {boolean}
 */
export function hasCount(data) {
  if (data === null || typeof data !== 'object' || !Array.isArray(data.modules)) {
    return false;
  }
  if (data.reason === 'interrupted') {
    return false;
  }
  return (
    data.notes === true ||
    data.modules.some((module) => (module.tests ?? []).some((test) => Array.isArray(test[4])))
  );
}

/**
 * Reads a durations file's contents and says what in it was excused by the platform.
 *
 * @param {unknown} data - The parsed file.
 * @returns {{ skipped: { name: string, note: string }[], steps: { name: string, note: string }[], blind: { name: string, note: string }[], tests: number, reason: string, node: string, platform: string }}
 */
export function count(data) {
  if (data === null || typeof data !== 'object' || !Array.isArray(data.modules)) {
    throw new Error('it has no `modules`, so it is not a durations file');
  }
  const skipped = [];
  const steps = [];
  const blind = [];
  let tests = 0;
  for (const module of data.modules) {
    for (const test of module.tests ?? []) {
      tests++;
      const [name, state, , , notes] = test;
      for (const note of Array.isArray(notes) ? notes : []) {
        if (typeof note === 'string' && note.includes(PLATFORM_SILENT)) {
          (state === 's' ? skipped : steps).push({ name: `${module.file} > ${name}`, note });
        } else if (typeof note === 'string' && note.includes(CANARY_BLIND)) {
          blind.push({ name: `${module.file} > ${name}`, note });
        }
      }
    }
  }
  return {
    skipped,
    steps,
    blind,
    tests,
    reason: String(data.reason ?? '?'),
    node: String(data.node ?? '?'),
    platform: String(data.platform ?? '?'),
  };
}

/**
 * The summary text for one job.
 *
 * @param {string} where - What the job is, for its heading.
 * @param {string} file - The durations file's path.
 * @param {(path: string) => string} [read] - How a file is read.
 * @returns {{ text: string, warning?: string }}
 */
export function summarize(where, file, read = (path) => readFileSync(path, 'utf-8')) {
  let found;
  try {
    found = count(JSON.parse(read(file)));
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    const message = `the count is unknown: ${file} could not be read (${why})`;
    return {
      text: `### Platform-silent checks (${where}): unknown\n\n${message}. A run that ended before vitest did leaves no file.\n`,
      warning: `Platform-silent checks (${where}): ${message}`,
    };
  }
  const total = found.skipped.length + found.steps.length;
  const lines = [
    `### Platform-silent checks (${where}): ${total}`,
    '',
    `${found.skipped.length} test${found.skipped.length === 1 ? '' : 's'} skipped and ` +
      `${found.steps.length} demo step${found.steps.length === 1 ? '' : 's'} excused, ` +
      `out of ${found.tests} tests (node ${found.node}, ${found.platform}). ` +
      `A check is counted when it says "${PLATFORM_SILENT}".`,
  ];
  if (found.reason !== 'passed') {
    // a run that failed or was interrupted may not have reached the checks it would have excused
    lines.push(
      '',
      `The run ended as \`${found.reason}\`, so a count of 0 may be a count of checks that did not run.`
    );
  }
  if (total > 0) {
    lines.push('');
    for (const { name, note } of [...found.skipped, ...found.steps]) {
      lines.push(`- \`${name}\`: ${note.replace(/\s+/g, ' ')}`);
    }
  }
  if (found.blind.length > 0) {
    // beside the number and not in it: nothing here was excused, the watcher published
    lines.push(
      '',
      `The second watcher heard nothing about ${found.blind.length} published write${found.blind.length === 1 ? '' : 's'}, ` +
        'so it could not have told a dead watcher from a silent platform ' +
        '(not counted above):',
      ''
    );
    for (const { name, note } of found.blind) {
      lines.push(`- \`${name}\`: ${note.replace(/\s+/g, ' ')}`);
    }
  }
  return { text: `${lines.join('\n')}\n` };
}

/** Runs it: reads `SIGIL_TEST_DURATIONS`, prints, and appends to the job summary. */
function main() {
  const file = process.env.SIGIL_TEST_DURATIONS;
  const where = [process.env.RUNNER_OS, process.env.RUNNER_NAME].filter(Boolean).join(', ');
  let result;
  try {
    result = file
      ? summarize(where || process.platform, file)
      : {
          text: `### Platform-silent checks (${where || process.platform}): unknown\n\nthe count is unknown: SIGIL_TEST_DURATIONS names no file.\n`,
          warning: 'Platform-silent checks: SIGIL_TEST_DURATIONS names no file',
        };
  } catch (error) {
    // `summarize()` catches what a file can do; this is a bug in the script itself, and
    // it is said rather than thrown, because the tests have already told this job's story
    const why = error instanceof Error ? error.message : String(error);
    result = {
      text: `### Platform-silent checks: unknown\n\nthe count is unknown: the script failed (${why}).\n`,
      warning: `Platform-silent checks: the script failed (${why})`,
    };
  }
  process.stdout.write(result.text);
  if (result.warning) {
    process.stdout.write(`::warning::${result.warning.replace(/[\r\n]+/g, ' ')}\n`);
  }
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    try {
      appendFileSync(summary, `${result.text}\n`);
    } catch (error) {
      process.stdout.write(
        `::warning::could not write the job summary: ${error instanceof Error ? error.message : error}\n`
      );
    }
  }
}

/**
 * Whether this file is the one node was started on, and not an import of it.
 * `argv[1]` is the path as typed and `import.meta.url` is the real one, so a symlink (a
 * worktree under `/tmp` on macOS) would make a plain comparison read as imported. A
 * path that cannot be resolved says yes: running and reporting the count unknown is
 * what a broken lookup should cost, and not a throw out of a step that never fails.
 */
function isMain() {
  try {
    return (
      process.argv[1] !== undefined &&
      realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return true;
  }
}

if (isMain()) {
  main();
}
