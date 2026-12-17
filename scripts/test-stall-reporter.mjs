/**
 * A vitest reporter that ends a run in which nothing has happened for a while,
 * and says which file and test it was waiting for (SIG-1254). It is a second
 * reporter beside the default one and prints nothing until it fires.
 *
 * It is on only when `SIGIL_TEST_STALL_MS` is a positive number of milliseconds,
 * which is what the `Test` workflow sets: the root `vitest.config.ts` adds it to
 * `reporters` then and not otherwise, so a local run is exactly the run it was.
 *
 * **Why a reporter, and why it works when nothing else does.** Vitest's timeouts
 * (`testTimeout`, `hookTimeout`, `teardownTimeout`) are timers inside the worker
 * thread that runs the file. A call that blocks that thread and never returns --
 * a `spawnSync()` with no `timeout` whose child does not exit -- stops the timer
 * with it, so the test neither passes nor fails with a message and the file never
 * reports. A reporter runs in the main process, which is still free, and every
 * lifecycle event a worker sends it is a sign that worker is alive. When no event
 * of any kind has come for `SIGIL_TEST_STALL_MS`, the run is stuck rather than slow:
 * a worker that is merely slow still finishes a test, a hook or a file within it,
 * and the longest single file in CI is under four minutes.
 *
 * What it prints, on file descriptor 2 so that it lands where the work was: the
 * files that had started and not finished, with the tests and hooks running in
 * each; the files queued and never started, which are the ones a worker was still
 * loading when it blocked; and on POSIX, the processes below this one, with their
 * state and age, because a hung synchronous spawn is a child that did not exit, and
 * the ones reparented to pid 1 that are still in its process group and no older than it
 * (never its own ancestors: the group can be the runner's). Those are killed,
 * and then the process is ended with `SIGKILL` (after `taskkill /T /F` on Windows),
 * because `process.exit()` joins the worker threads and cannot join a blocked one. It
 * does not try to stop the blocked worker, which cannot be stopped from outside, and a
 * run that was going to hang for hours has nothing left worth a graceful exit. In watch mode it does nothing: a watcher
 * sits idle by design.
 *
 * A failure of the reporter's own is a line on stderr and never a failed run, as
 * in `scripts/test-durations-reporter.mjs`. See "A run that goes silent is ended,
 * and says which file" in packages/sigil/src/testing/AGENTS.md.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** How many lines of each list are printed, so that a run that stalled with everything queued is readable. */
const SHOWN = 15;

/** How long the process listing may take, in ms, before it is given up on. */
const LISTING_TIMEOUT = 10_000;

/** The stall limit the environment asks for in ms, or 0 for none. */
function stallLimit(env = process.env) {
  const ms = Number(env.SIGIL_TEST_STALL_MS);

  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/**
 * `ps`'s elapsed time, `[[dd-]hh:]mm:ss`, in seconds (`etimes` is not on macOS).
 *
 * @param {string} etime
 * @returns {number}
 */
function seconds(etime) {
  const [days, clock] = etime.includes('-') ? etime.split('-') : ['0', etime];
  const parts = clock.split(':').map(Number);

  return parts.reduce((total, part) => total * 60 + part, 0) + Number(days) * 86_400;
}

/**
 * The processes below `root`: their ids, and lines of `pid ppid stat etime command`
 * in the order `ps` listed them, or why they could not be listed.
 *
 * @param {number} root - The process id whose descendants are wanted.
 * @returns {{ pids: number[]; rows: string[] }}
 */
function descendants(root) {
  if (process.platform === 'win32') {
    return { pids: [], rows: ['(not listed on Windows)'] };
  }

  const listing = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,pgid=,stat=,etime=,command='], {
    encoding: 'utf-8',
    killSignal: 'SIGKILL',
    timeout: LISTING_TIMEOUT,
  });

  if (listing.error || listing.status !== 0) {
    return {
      pids: [],
      rows: [`(ps failed: ${listing.error?.message ?? `exit ${listing.status}`})`],
    };
  }

  const rows = listing.stdout
    .split('\n')
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line))
    .filter((match) => match !== null)
    .map((match) => ({
      line: match[0].trim(),
      pgid: Number(match[3]),
      pid: Number(match[1]),
      ppid: Number(match[2]),
      seconds: seconds(match[5]),
    }));
  const below = new Set([root]);

  // `ps` lists in pid order and a child can have a lower pid than its parent
  // once pids wrap, so this goes round until nothing more joins
  for (let grew = true; grew;) {
    grew = false;

    for (const row of rows) {
      if (below.has(row.ppid) && !below.has(row.pid)) {
        below.add(row.pid);
        grew = true;
      }
    }
  }

  const not = (row) => row.pid !== root && !/\bps -A -o\b/.test(row.line);
  const mine = rows.filter((row) => below.has(row.pid) && not(row));
  // a grandchild whose parent has exited is reparented to pid 1 (under a system service or in
  // a container, which is CI: a user session on Linux has a subreaper of its own, and there
  // such a process is not found) and is no longer below anything, which is what a
  // `sh -c 'cmd &'` leaves: the shell exits, and the command goes on holding the pipes the
  // worker's `spawnSync()` is waiting to see close. It is still in the group this run was
  // started in, which is how it is found, and that group is not this run's alone: the
  // runner's own top process can be its leader, with a parent of pid 1. So it must be
  // something this run could have started -- no older than vitest -- and never one of
  // vitest's own ancestors
  const group = rows.find((row) => row.pid === root)?.pgid;
  const age = rows.find((row) => row.pid === root)?.seconds ?? 0;
  const ancestors = new Set();

  for (let at = rows.find((row) => row.pid === root); at && !ancestors.has(at.ppid);) {
    ancestors.add(at.ppid);
    at = rows.find((row) => row.pid === at?.ppid);
  }

  const orphans = rows.filter(
    (row) =>
      !below.has(row.pid) &&
      not(row) &&
      !ancestors.has(row.pid) &&
      row.ppid === 1 &&
      row.pgid === group &&
      row.seconds <= age
  );
  const shown = (row, note = '') => {
    const line = `${row.line}${note}`;

    return line.length > 240 ? `${line.slice(0, 237)}...` : line;
  };

  return {
    pids: [...mine, ...orphans].map((row) => row.pid),
    rows: [
      ...mine.map((row) => shown(row)),
      ...orphans.map((row) => shown(row, "  [reparented to pid 1, in vitest's process group]")),
    ],
  };
}

export default class TestStallReporter {
  /** @type {import('vitest/node').Vitest | undefined} */
  vitest;

  limit = stallLimit();

  /** When the last event came, from `Date.now()`. */
  last = Date.now();

  /** @type {ReturnType<typeof setInterval> | undefined} */
  timer;

  /** Files queued and not yet started, by module id, to the name printed for them. @type {Map<string, string>} */
  queued = new Map();

  /** Files started and not yet ended, by module id, to the name printed for them. @type {Map<string, string>} */
  started = new Map();

  /** Where each worker says which test it is in, once a run is armed. */
  markers = '';

  /** @param {import('vitest/node').Vitest} vitest */
  onInit(vitest) {
    this.vitest = vitest;

    if (this.limit && !vitest.config.watch) {
      // a worker is a thread made after this, which reads the variable from the
      // environment it is made with. `packages/sigil/test/timeout-report.ts` is
      // the one that writes to it
      this.markers = mkdtempSync(join(tmpdir(), 'sigil-stall-'));
      process.env.SIGIL_TEST_STALL_DIR = this.markers;
      process.on('exit', () => this.forget());
    }
  }

  /** Removes the directory of markers. */
  forget() {
    if (this.markers) {
      rmSync(this.markers, { force: true, recursive: true });
      this.markers = '';
    }
  }

  onTestRunStart() {
    this.queued.clear();
    this.started.clear();

    if (!this.limit || this.vitest?.config.watch) {
      return;
    }

    this.touch();
    clearInterval(this.timer);
    // checked a few times within the limit rather than re-armed on every event,
    // since a run has tens of thousands of them. `unref()` so that this is never
    // what keeps a process that has finished alive
    this.timer = setInterval(() => this.check(), Math.min(5000, Math.max(50, this.limit / 4)));
    this.timer.unref();
  }

  onTestRunEnd() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.forget();
  }

  /** @param {import('vitest/node').TestModule} module */
  onTestModuleQueued(module) {
    this.queued.set(module.moduleId, label(module));
    this.touch();
  }

  onTestModuleCollected() {
    this.touch();
  }

  /** @param {import('vitest/node').TestModule} module */
  onTestModuleStart(module) {
    this.queued.delete(module.moduleId);
    this.started.set(module.moduleId, label(module));
    this.touch();
  }

  /** @param {import('vitest/node').TestModule} module */
  onTestModuleEnd(module) {
    this.queued.delete(module.moduleId);
    this.started.delete(module.moduleId);
    this.touch();
  }

  onTestCaseReady() {
    this.touch();
  }

  onTestCaseResult() {
    this.touch();
  }

  onTestSuiteReady() {
    this.touch();
  }

  onTestSuiteResult() {
    this.touch();
  }

  onHookStart() {
    this.touch();
  }

  onHookEnd() {
    this.touch();
  }

  touch() {
    this.last = Date.now();
  }

  check() {
    const quiet = Date.now() - this.last;

    if (quiet < this.limit) {
      return;
    }

    /** @type {number[]} */
    let children = [];

    try {
      const report = this.report(quiet);

      children = report.children;
    } catch (error) {
      say(`[stalled test run] the stall reporter failed: ${error?.message ?? error}\n`);
    }

    this.forget();

    // what the blocked worker is waiting on would otherwise outlive the run and
    // hold the pipes of whatever started it open, which is the same hang one level
    // up: a CI step waits for them as well as for the exit
    for (const pid of children) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }

    if (process.platform === 'win32') {
      // no listing there, so the whole tree goes, this process with it (`/F` ends
      // it with code 1, which is the code this exits with on the other platforms)
      spawnSync('taskkill', ['/PID', String(process.pid), '/T', '/F'], {
        timeout: LISTING_TIMEOUT,
      });
    }

    // not `process.exit()` alone: it stops and joins every worker thread, and a thread
    // blocked in a read of a FIFO, or in a spawn whose pipe a process that is not
    // vitest's child holds open, cannot be joined, so the exit never returns and the run
    // is as silent as it was with a report above the silence. The report is already
    // out (a synchronous write), so nothing is lost by not unwinding
    // (on Windows it is the last resort for a `taskkill` that failed)
    process.kill(process.pid, 'SIGKILL');
    process.exit(1);
  }

  /**
   * Says what the run was stuck in.
   *
   * @param {number} quiet - How long nothing has happened, in ms.
   * @returns {{ children: number[] }} The processes below this one, which the caller ends.
   */
  report(quiet) {
    const seconds = Math.round(quiet / 1000);
    const lines = [
      `[stalled test run] no test, hook or file has started or finished for ${seconds} s ` +
        `(SIGIL_TEST_STALL_MS=${this.limit}), so a worker is blocked and not slow. ` +
        'Ending the run.',
    ];
    const tests = this.inTests();

    // the worker's own note, written before it ran the test: the main process
    // is told of a test only when the worker next reports, and a worker that
    // blocks has not
    for (const test of tests.slice(0, SHOWN)) {
      lines.push(`  blocked in test: ${test}`);
    }

    const started = [...this.started.values()];

    for (const name of started.slice(0, SHOWN)) {
      lines.push(`  file started and not finished: ${name}`);
    }

    if (started.length === 0 && tests.length === 0) {
      lines.push('  no file had started');
    }

    const queued = [...this.queued.values()];

    for (const name of queued.slice(0, SHOWN)) {
      lines.push(
        `  file queued and never started (a worker blocked while loading it, if one was free): ${name}`
      );
    }

    if (queued.length > SHOWN) {
      lines.push(`  ... and ${queued.length - SHOWN} more queued`);
    }

    const below = descendants(process.pid);

    lines.push(`  processes below vitest (pid ${process.pid}): pid ppid pgid stat etime command`);

    for (const row of below.rows.slice(0, 40)) {
      lines.push(`    ${row}`);
    }

    say(`${lines.join('\n')}\n`);

    if (process.env.GITHUB_ACTIONS) {
      const first = tests[0] ?? started[0] ?? queued[0] ?? 'no file';

      say(`::error title=Stalled test run::no test event for ${seconds} s; stuck in ${first}\n`);
    }

    return { children: below.pids };
  }

  /**
   * The tests the workers say they are in, from the notes they leave.
   *
   * @returns {string[]}
   */
  inTests() {
    if (!this.markers) {
      return [];
    }

    return readdirSync(this.markers)
      .map((name) => readFileSync(join(this.markers, name), 'utf-8').trim())
      .filter((note) => note !== '')
      .sort();
  }
}

/** @param {import('vitest/node').TestModule} module */
function label(module) {
  return `${module.project.name} ${module.relativeModuleId}`;
}

/** @param {string} text */
function say(text) {
  // straight to descriptor 2, which is synchronous and is where the work happened
  try {
    writeSync(2, text);
  } catch {
    // a closed stderr is nothing to report on
  }
}
