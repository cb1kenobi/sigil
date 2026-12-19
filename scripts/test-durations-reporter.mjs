/**
 * A vitest reporter that writes every test's duration to one JSON file, for
 * `scripts/test-durations.mjs` to read. It is a second reporter beside the
 * default one and prints nothing.
 *
 * It is on only when `SIGIL_TEST_DURATIONS` names a file, which is what the
 * `Test` workflow sets and what a person can set to see the numbers of a local
 * run: the root `vitest.config.ts` adds it to `reporters` then and not
 * otherwise, so a run without the variable is exactly the run it was.
 *
 * The file is one JSON document: `{ format, notes, runner, runnerEnvironment, node,
 * platform, vitest, reason, cost, modules }`, `notes` being `true`. `runner` and
 * `runnerEnvironment` are `RUNNER_NAME` and `RUNNER_ENVIRONMENT` (`github-hosted` or
 * `self-hosted`), which GitHub Actions sets on every job, and are in the file only where
 * the variable is set and not empty: a run on a person's machine has neither key.
 * `cost` is the milliseconds the reporter spent reading the results. Each module is `{ project, file, ms, tests }`
 * and each test is `[name, state, ms, retries]`: `state` is `p`, `f` or `s` (skipped, which
 * includes a todo), `ms` is the test's own duration to 0.01 ms, and `retries`
 * is how many retries it took. A test that said something about itself has a
 * fifth element, `notes`, a list of strings: the reason a skipped test gave to
 * `ctx.skip()`, and what a test put in `task.meta.notes`. Most tests have
 * none and no fifth element. A module holds its project and path once and not
 * once per test, and a name is its describe path joined by ` > `, so it is the
 * names that take the room. See "Every test's duration is kept in CI" in
 * packages/sigil/src/testing/AGENTS.md.
 *
 * A failure to write is a line on stderr and never a failed run: a reporter
 * that fails the suite over its own file would make the thing that measures the
 * run the thing that breaks it.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const STATES = { passed: 'p', failed: 'f', skipped: 's', pending: 's' };

/**
 * What a variable of the job says about the runner it is on, as an object to spread into the
 * document: the key when the variable is a non-empty string, and nothing when it is not.
 *
 * @param {string} key
 * @param {string | undefined} value
 * @returns {Record<string, string>}
 */
function ifSet(key, value) {
  return typeof value === 'string' && value !== '' ? { [key]: value } : {};
}

/**
 * What a test said about itself: the reason it gave to `ctx.skip()`, and the strings
 * in `task.meta.notes`. Anything else in either place is not a note.
 *
 * @param {{ note?: unknown }} result
 * @param {{ notes?: unknown }} meta
 * @returns {string[]}
 */
function notesOf(result, meta) {
  const notes = [];
  if (typeof result.note === 'string' && result.note !== '') {
    notes.push(result.note);
  }
  if (Array.isArray(meta?.notes)) {
    notes.push(...meta.notes.filter((note) => typeof note === 'string' && note !== ''));
  }
  return notes;
}

export default class TestDurationsReporter {
  vitest = '';

  /** @param {import('vitest/node').Vitest} vitest */
  onInit(vitest) {
    this.vitest = vitest.version;
  }

  /**
   * @param {ReadonlyArray<import('vitest/node').TestModule>} testModules
   * @param {ReadonlyArray<unknown>} _unhandledErrors
   * @param {string} reason
   */
  onTestRunEnd(testModules, _unhandledErrors, reason) {
    const file = process.env.SIGIL_TEST_DURATIONS;
    if (!file) {
      return;
    }
    try {
      const began = performance.now();
      const modules = [];
      for (const module of testModules) {
        const tests = [];
        for (const test of module.children.allTests()) {
          const diagnostic = test.diagnostic();
          const result = test.result();
          const row = [
            test.fullName,
            STATES[result.state] ?? '?',
            Math.round((diagnostic?.duration ?? 0) * 100) / 100,
            diagnostic?.retryCount ?? 0,
          ];
          const notes = notesOf(result, test.meta());
          if (notes.length > 0) {
            row.push(notes);
          }
          tests.push(row);
        }
        modules.push({
          project: module.project.name,
          file: module.relativeModuleId,
          ms: Math.round(module.diagnostic().duration),
          tests,
        });
      }
      mkdirSync(dirname(file), { recursive: true });
      const document = {
        format: 1,
        // this file keeps what a test said about itself, so a count of what the platform
        // excused read from it is a count: a file without the marker is from before
        // SIG-1305 and has none of that to read (`hasCount()` in `platform-skips.mjs`)
        notes: true,
        // where the job ran, so that a count over runs can group by runner without asking
        // GitHub for each run's jobs (SIG-1310). `RUNNER_NAME` of a hosted job is a VM named
        // for that one job, which is why `runnerEnvironment` is kept beside it
        ...ifSet('runner', process.env.RUNNER_NAME),
        ...ifSet('runnerEnvironment', process.env.RUNNER_ENVIRONMENT),
        node: process.versions.node,
        platform: process.platform,
        vitest: this.vitest,
        reason,
        cost: 0,
        modules,
      };
      // what the reporter spent reading the results, in milliseconds, so that its cost
      // on a runner is read from the file and not guessed from two noisy job times;
      // the one `JSON.stringify` and the one write after it are not in it
      document.cost = Math.round(performance.now() - began);
      writeFileSync(file, JSON.stringify(document));
    } catch (error) {
      process.stderr.write(
        `[test durations] could not write ${file}: ${error?.message ?? error}\n`
      );
    }
  }
}
