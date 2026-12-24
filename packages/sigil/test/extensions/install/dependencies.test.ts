import { installedExtensions } from '../../../src/extensions/index.js';
import {
  installDependencies,
  installScripts,
} from '../../../src/extensions/install/dependencies.js';
import {
  extensionsCommand,
  installExtension,
  uninstallExtension,
} from '../../../src/extensions/install/index.js';
import type { OutputStream } from '../../../src/terminal/index.js';
import { runCommand } from '../../../src/testing/command.js';
import { escapeRegExp } from '../../../src/util/escape-regexp.js';
import { whichSync } from '../../../src/which.js';
import { bunPty } from '../../bun-pty.js';
import { copyExecutable, copyInChild, writeExecutable } from '../../executable.js';
import { tgz, type Member } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { readRecords, sigilPkg, stubManager } from './helpers.js';
import { END_WAIT, retryStalled, worstCase } from './retry-stalled.cjs';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Installing a package whose dependencies are not inside it.
 *
 * The package manager is a stub on a `PATH` built here: nothing touches the
 * network or the real npm cache, and what is asserted is what the installer asked
 * of it and what it did with the answer. One test at the end runs the real `npm`,
 * against a tarball the package carries, with its cache and its configuration in
 * the scratch directory.
 */

let box: string;
let dir: string;
let log: string;

beforeEach(() => {
  box = tempDir('sigil-ext-deps-');
  dir = join(box, 'extensions');
  log = join(box, 'stub.log');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const HIDE_CURSOR = '\u001b[?25l';
const SHOW_CURSOR = '\u001b[?25h';

/** A stream that is a terminal, and what was written to it. */
function terminalStream(isTTY = true): {
  chunks: string[];
  listeners: Set<unknown>;
  stream: OutputStream;
} {
  const chunks: string[] = [];
  const listeners = new Set<unknown>();

  return {
    chunks,
    listeners,
    stream: {
      columns: 80,
      isTTY,
      on(_event: string, listener: unknown): void {
        listeners.add(listener);
      },
      removeListener(_event: string, listener: unknown): void {
        listeners.delete(listener);
      },
      rows: 24,
      write(chunk: string): boolean {
        chunks.push(chunk);

        return true;
      },
    },
  };
}

/** A package manager called `name` on disk, from the one stand-in the installer's tests share. */
function manager(name: string, env: Record<string, string> = {}, native = false): string {
  return stubManager(box, name, { env, log, native });
}

/** Makes these directories the whole of `PATH`. */
function onPath(...bins: string[]): void {
  vi.stubEnv('PATH', bins.join(delimiter));
}

interface Run {
  argv: string[];
  /** The program that was run: `node` itself, copied, for a manager that is an executable. */
  exec: string;
  bunfig: string | null;
  config: string[];
  cwd: string;
  /** The package.json as the stub found it. */
  manifest: Record<string, unknown> | null;
  /** What `node_modules` held when the stub started, or `null` when there was none. */
  modules: string[] | null;
  nodeDefault?: string;
  /** Every spelling of `npm_config_ignore_scripts` the manager's environment held, with its value. */
  scriptEnv: [string, string][];
  /** Every spelling of `yarn_ignore_scripts` the manager's environment held, with its value. */
  yarnEnv: [string, string][];
  /** What the file named by `--use-yarnrc` held when the manager started, or `null`. */
  yarnrc: string | null;
  registry: Record<string, string>;
}

/**
 * Every time the stub was run, `--version` included, once it has finished writing its record.
 *
 * The stub appends one line per run, and a file that exists is not a file that holds the line:
 * `appendFileSync()` creates it and then writes, and a reader in between sees it empty, where
 * `.trim().split('\n')` gives `['']` and `JSON.parse('')` throws `Unexpected end of JSON input`
 * (SIG-1285). A line is a record only once it ends in a newline, so the text after the last one
 * is a write still under way and is left for the next look: the same rule `pidOf()` follows for
 * a pid, which is read only when it is all digits.
 */
function everyRun(): Run[] {
  if (!existsSync(log)) {
    return [];
  }

  const text = readFileSync(log, 'utf-8');

  return text
    .slice(0, text.lastIndexOf('\n') + 1)
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Run);
}

/** What the stub was asked to install, one entry per run. */
function runs(): Run[] {
  return everyRun().filter(({ argv }) => argv[0] !== '--version' && argv[0] !== 'config');
}

/** What the stub was asked about its configuration. */
function asked(): Run[] {
  return everyRun().filter(({ argv }) => argv[0] === 'config');
}

/** What the stub was asked its version. */
function versions(): Run[] {
  return everyRun().filter(({ argv }) => argv[0] === '--version');
}

/**
 * A child the stub starts. It stays, holding the pipes it was given.
 *
 * The manager writes its pid at `spawn()`. This script does not write it again: that second write
 * truncates the file, and a reader can see it empty (SIG-1198).
 */
const CHILD = `
// a minute and no more: a test that fails must not leave this running for good
setTimeout(() => process.exit(0), 60000);
setInterval(() => {}, 1000);
`;

/**
 * How long a stop test waits for a process to exist, to stop, or to be gone.
 *
 * A fixed handful of iterations is a wait that load stretches past, and the test then fails on
 * the cap rather than on the condition (SIG-1198). The cap is only the give-up: a process that
 * is already there returns on the first look.
 */
const READY_WITHIN = 30_000;

function sleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

/** Polls until `pred` holds, or for {@link READY_WITHIN}, whichever is first. */
async function waitFor(pred: () => boolean): Promise<boolean> {
  const until = Date.now() + READY_WITHIN;

  while (!pred()) {
    if (Date.now() >= until) {
      return false;
    }

    await sleep(25);
  }

  return true;
}

/** The pid a stub wrote down, once it has written all of it. */
async function pidOf(pids: string, name: string, stop: () => string | undefined): Promise<number> {
  const until = Date.now() + READY_WITHIN;

  for (;;) {
    const at = join(pids, name);
    const text = existsSync(at) ? readFileSync(at, 'utf-8') : '';

    if (/^\d+$/.test(text)) {
      return Number(text);
    }

    const why = stop();

    if (why !== undefined) {
      throw new Error(`${name} never wrote its pid: ${why}`);
    }

    if (Date.now() >= until) {
      break;
    }

    await sleep(25);
  }

  throw new Error(`${name} never wrote its pid`);
}

/** Whether a process is there, which a signal of 0 asks without sending anything. */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    // `EPERM` is a process that is there and is somebody else's
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Where `ps` is, found before a test puts a `PATH` of its own in place of the real one. */
const PS = whichSync('ps');

/** A process's state as `ps` reads it: `T` is stopped, and undefined is not there. */
function stateOf(pid: number): string | undefined {
  const said = spawnSync(PS ?? 'ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf-8' });

  return said.stdout.trim() === '' ? undefined : said.stdout.trim();
}

/** Waits for a process to be stopped, or not, which is later than a signal's being sent. */
async function untilStopped(pid: number, stopped: boolean): Promise<boolean> {
  return waitFor(() => stateOf(pid)?.startsWith('T') === stopped);
}

/** Waits for a process to be gone, which is later than a signal's being sent. */
async function expectGone(pid: number, what: string): Promise<void> {
  expect(Number.isInteger(pid) && pid > 1, `${what} has a pid (${pid})`).toBe(true);
  await waitFor(() => !running(pid));
  expect(running(pid), `${what} (${pid}) is still running`).toBe(false);
}

/**
 * Parks the installer's deadline until `release()`, then runs it for `ms`.
 *
 * `run()` arms the timeout when `spawn()` returns, which is before the process is scheduled, so
 * a few seconds of deadline is gone before the stub has written a pid (SIG-1198). There is no
 * public way to change a timer's delay: the handle is rewritten and `refresh()`ed, and only while
 * it is still pending, because `clearTimeout` then `refresh` does not restart it. `restore()`
 * puts `setTimeout` back and, when the deadline was never released, clears what was parked so a
 * failed wait does not leave a day-long timer.
 */
function holdDeadline(ms: number): { release(): void; restore(): void } {
  const real = globalThis.setTimeout;
  const parked: NodeJS.Timeout[] = [];
  let released = false;
  let restored = false;
  const idleOf = (
    timer: NodeJS.Timeout
  ): NodeJS.Timeout & { _destroyed?: boolean; _idleTimeout?: number } =>
    timer as NodeJS.Timeout & { _destroyed?: boolean; _idleTimeout?: number };

  const arm = (timer: NodeJS.Timeout, delay: number): void => {
    const idle = idleOf(timer);

    if (typeof idle._idleTimeout !== 'number') {
      throw new Error('cannot hold the install deadline on this node');
    }

    idle._idleTimeout = delay;
    timer.refresh();
  };

  globalThis.setTimeout = ((
    fn: Parameters<typeof globalThis.setTimeout>[0],
    delay?: number,
    ...args: unknown[]
  ) => {
    const invoke = real as (fn: unknown, delay?: number, ...rest: unknown[]) => NodeJS.Timeout;
    const timer = invoke(fn, delay, ...args);

    if (!released && delay === ms) {
      arm(timer, 86_400_000);
      parked.push(timer);
    }

    return timer;
  }) as typeof globalThis.setTimeout;

  return {
    release() {
      if (released) {
        return;
      }

      // before `refresh`, which can re-enter `setTimeout`
      released = true;
      globalThis.setTimeout = real;

      if (parked.length === 0) {
        throw new Error('the install deadline was never started');
      }

      for (const timer of parked) {
        if (idleOf(timer)._destroyed === true) {
          continue;
        }

        arm(timer, ms);
      }
    },
    restore() {
      if (restored) {
        return;
      }

      restored = true;
      globalThis.setTimeout = real;

      if (!released) {
        for (const timer of parked) {
          clearTimeout(timer);
        }
      }
    },
  };
}

/** A row of the process table. */
interface Proc {
  command: string;
  name: string;
  pid: number;
  ppid: number;
  started: number;
}

function row(one: Proc | undefined): string {
  return one === undefined
    ? 'gone'
    : `${one.pid} (parent ${one.ppid}, created ${one.started}) ${one.name} ${one.command}`;
}

/**
 * What a process started: itself first, then everything under it. Windows never rewrites a
 * parent pid, and a pid is given out again, so a row naming the parent's pid may be a process
 * that was started under another one of that number long before. A child is never older than
 * its parent, which is what tells the two apart (`started` is 0 where it is not known, of either one, and
 * then that child is kept).
 */
function descendants(all: readonly Proc[], top: Proc): Proc[] {
  const found = [top];

  for (let at = 0; at < found.length; at++) {
    const parent = found[at]!;

    found.push(
      ...all.filter(
        (one) =>
          one.ppid === parent.pid &&
          one.pid !== parent.pid &&
          !found.includes(one) &&
          (one.started === 0 || parent.started === 0 || one.started >= parent.started)
      )
    );
  }

  return found;
}

/**
 * Which row of the table is the bun this test started. The program is a copy in the box, so its
 * path says it is this test's and no other bun on the machine's -- if the table spells the path
 * as it was started, or as the system spells it (Windows has a short form for a temporary
 * directory and macOS `/private` in front of one). Where it spells it neither way, the
 * process the test itself started under that name is the same row, and `name` is only there on
 * Windows (SIG-1123: the table was read once and held no bun, and which of the spelling and the
 * timing it was could not be told from the log, so each is covered).
 */
function bunIn(
  all: readonly Proc[],
  spellings: readonly string[],
  name: string,
  parent: number
): Proc | undefined {
  const paths = spellings.map((path) => path.toLowerCase());

  return (
    all.find((one) => paths.some((path) => one.command.toLowerCase().startsWith(path))) ??
    all.find((one) => one.ppid === parent && one.name !== '' && one.name.toLowerCase() === name)
  );
}

/**
 * How long a listing of the process table may say nothing before it is ended and started again
 * (SIG-1213). A listing is a program of its own (PowerShell, and Bun since SIG-1166, on Windows), and a hung
 * one used to leave a test waiting out the test's own timeout and failing without saying which wait
 * it was (SIG-1126); then it was ended at a deadline and the read failed, and two jobs on 13 December
 * had a read that said nothing for 40 s, which the deadline could only report. Now it is ended and
 * started once more (`retryStalled()`, which the locker uses for the same silence).
 *
 * **Measured on the hosted Windows runners (SIG-1127)**, over node 22, 24 and 26 on
 * `windows-latest`, with the whole suite running beside the test. The first read of a job is the
 * one that varies, and it is a cold start (PowerShell and the first `Get-CimInstance` after
 * it), where every later read took 0.45 to 0.64 s (twelve of them):
 *
 * - with three empty PowerShells started just before it (PR 1083, runs 49091060156 and
 *   49092930517, six jobs): 1.2 to 3.1 s, median 1.8 s;
 * - with nothing before it: 3.6 s (node 24 and 26, run 49103947300), **17.2 s** (node 22, same
 *   run; a second PowerShell started at 10 s beside it answered in the same millisecond, so it
 *   was the machine and not that process), and **more than 20 s** (node 22, run 49095445702,
 *   which failed at the 20 s this constant had then, "timed out after 20000 ms and was killed");
 * - and **40 s** of nothing, twice (PR 1085, run 49147245628, node 22; main, run 49150401552, node
 *   24), which the deadline of 40 s then ended and failed on. Both runners were slow besides:
 *   `git.test.ts` took 72.8 s on the first job against 15.5 s and 11.8 s on the other two Windows
 *   jobs of its run, and 51.8 s on the second against 33.8 s.
 *
 * So a cold first read of PowerShell's listing is slow and not hung, 3.6 s at best and 17.2 s at
 * worst of the ones that answered, and its window had to be longer than the slowest of those or a
 * slow start was ended for being slow: 20 s was that 17.2 s and a margin. Nine more cold first
 * reads (SIG-1166, with nothing of this test's before them) took 3.3 to 10.2 s, none of them
 * more than 4.4 s on node 22 or 24 and two of them 7.2 and 10.2 s on node 26, so it is a cold start
 * that varies with what else is starting and not a property of a node version; the 17.2 s one and
 * the three that were silent for 20 s and 40 s are explained under SIG-1166 in
 * `packages/sigil/src/extensions/install/AGENTS.md`.
 *
 * **The tests read the table with Bun now, and the window is 10 s (SIG-1166).** Bun reads it
 * through `kernel32` and never asks WMI, which is what PowerShell's first read waits for. It took
 * 0.20 to 0.30 s as the first or the third program a job started, 32, 36 and 53 ms as the first
 * read of the real-bun test, and 0.12 to 0.34 s in every one of 336 samples taken once in 15 s
 * for 14 minutes beside the whole suite, in six jobs, against 0.40 to 1.26 s for PowerShell's.
 * 10 s is thirty times that slowest, and a little more than half the 17.2 s a PowerShell once
 * took on a machine in a slow window: nothing says how much longer a Bun listing would take in
 * one, since none of the jobs that were measured had one. What a second attempt buys is **not
 * known for the listing**. The locker's own retry did take the lock where the first PowerShell had
 * said nothing (SIG-1131), so a PowerShell that stalls on its own is helped by one; but the 17.2 s
 * read was the machine, which a second PowerShell started beside it showed by answering in the same
 * millisecond, and a retry of that waits on the same thing. `ps` on macOS answered in 154 ms at the
 * median and 221 ms at the worst of 120 reads at a load of 4.5. A 10 s silence cannot be told from
 * here to be a stall or a slow machine, and nothing claims it: the attempt count is printed and is
 * in the failure (why a PowerShell that is running says
 * nothing for that long is not known: SIG-1131).
 */
const LISTING_STALL = 10_000;

/** How many listings one read of the table starts: the first, and one more if it said nothing. */
const LISTING_ATTEMPTS = 2;

/**
 * How long one read of the process table may take, every attempt included: the stall of each, and
 * the end that follows each (`END_WAIT`, which a `taskkill` that is slow to answer may use up)
 * -- 10 s + 5 s + 10 s + 5 s, 30 s (50 s while the window was PowerShell's 20 s, until SIG-1166). A
 * read that has said something and then never ends is the one
 * thing this bounds beyond that, and it is the old deadline's job: ended and reported, rather than
 * waited for until the test's timeout.
 *
 * It is consistent with `BUDGET`: with `TEST_TIMEOUT` of 130 s the budget is 115 s, and a read
 * at its deadline, after the copy and the server took their own limits (`COPY_DEADLINE` and
 * `LISTEN_DEADLINE`, 15 s), leaves `INSTALL_WINDOWS` and `INSTALL_SLACK` for the install with
 * 30 s to spare for the rest (the test below holds the sum). A read is also given no more than is left of the
 * budget (`listed()`). A bound on a read that never ends, and not a prediction: a read slower
 * than this is the read of a runner that cannot run the test.
 */
const LISTING_DEADLINE = worstCase(LISTING_STALL, LISTING_ATTEMPTS);

/** The install's own timeout on Windows, where a first start is slow (the test below). */
const INSTALL_WINDOWS = 30_000;

/** What ending the tree may add to the install's stop: the manager's own `giveUp`. */
const INSTALL_SLACK = 10_000;

/**
 * The least a read of the process table is given, which is what makes a failure say the budget ran
 * out and not that the listing hung (SIG-1149). A read given 40 ms by a nearly spent budget fails
 * after 40 ms with "timed out", which blames a listing that was never given the time to answer:
 * the warmest read measured on Windows took 0.45 s (SIG-1127), so one given under a second says
 * nothing about the listing and is refused, naming the step, without being started.
 */
const MIN_LISTING = 1_000;

/**
 * What copying bun into the box may take, and what the server's `listen` may. Neither had a limit
 * of its own inside the budget, so a hang in either ended as vitest's unnamed timeout (SIG-1149).
 * They are sized with the rest: these, `LISTING_DEADLINE` and the install's stop and slack come to
 * 85 s of the 115 s `BUDGET` (the test below holds it, and the 30 s over is room and not a figure
 * to spend), so that the first read at its deadline after both at theirs still leaves the install
 * its time.
 */
const COPY_DEADLINE = 10_000;
const LISTEN_DEADLINE = 5_000;

/**
 * How long vitest gives the real-bun test before it calls it hung. It was 120 s until a read of the
 * table began to be started again when it stalled (SIG-1213): that made the longest read 50 s where
 * it was 40, and the budget has to keep its 10 s over what the steps may use. It was left at 130 s when
 * the tests began to read the table with Bun (SIG-1166), whose stall window is half of PowerShell's
 * and makes the longest read 30 s: the budget then has 30 s over, which is slack for a runner in a
 * slow window and costs a passing test nothing, and a shorter timeout was not what the ticket asked.
 */
const TEST_TIMEOUT = 130_000;

/**
 * How long the real-bun test's steps may take **together**, which ends before `TEST_TIMEOUT` does
 * (SIG-1128). Each step had a limit of its own -- the install's stop, a read's deadline, the wait for
 * a process to end -- and they were not counted against each other, so a run in which every step
 * was slow and one read hung reached vitest's timeout first, and that failure says only that the
 * test timed out: the failure SIG-1126 set out to stop. A deadline the steps share, with 15 s
 * over to end a process and report it, puts a named failure first whatever the steps took before
 * it, which is the shape `new-linters.test.ts` gives its install and its two lint runs.
 */
const BUDGET = TEST_TIMEOUT - 15_000;

/**
 * The longest one install-script case took on a hosted runner with a real package manager (SIG-1216):
 * 1.806 s, npm's, taken as 1.8 s, over the six ubuntu and macOS jobs of main's run 49263658508 (node
 * 22, 24 and 26; npm 1.1 to 1.8 s, pnpm under 0.3 s to 1.3 s, and bun under the 0.3 s vitest prints a time above). Offline,
 * against a small tarball, it took 0.54 s, 0.22 s and 0.12 s for npm, pnpm and bun on a Mac at a
 * load of 3. Not run on Windows, so no Windows figure exists or is needed.
 */
const REAL_MANAGER_SLOWEST = 1_800;

/**
 * How long vitest gives each case of "the real package managers, with the scripts opted into",
 * which runs a real npm, pnpm or bun twice and is not part of `BUDGET`: nothing else in this file
 * counts against it. SIG-1045 gave it 90 s with no measurement written down, and it is 50 times the
 * slowest measured (`REAL_MANAGER_SLOWEST`: 50 x 1.8 s is 90 s). The factor is large on purpose and
 * is not a prediction. This is the bound on a manager that hangs, which the installer would only
 * end after its own ten minutes, so vitest's timeout is what ends it, and a case that passes never
 * waits on it. The global 10 s is too tight for a cold npm cache on a loaded runner, and 90 s is
 * what the other real-process budgets in this directory are (`GIT_TEST_TIMEOUT`, which SIG-1214 put in `helpers.ts` on main, and `CASE_TIMEOUT` in
 * `real-busy.test.ts`), so a stalled runner (SIG-1167: three to five times as slow) is given the same
 * room here. Written as a product and not as `90_000`: `git-budget.test.ts` refuses a top-level
 * `const NAME = 90_000;` in this directory outside `helpers.ts`, because that is how the git budget
 * came to be written by hand in several files (SIG-1214), and this is a different budget with the same number.
 */
const REAL_MANAGER_TIMEOUT = 50 * REAL_MANAGER_SLOWEST;

/** What a test's steps share: how much is left, and what the step that asks may have of it. */
interface Budget {
  /**
   * What a step may have, at most `most` and no more than is left; fails, saying the budget ran
   * out in the step, when less than `least` is left (`least` is 1 ms unless the step says what
   * is too little to mean anything).
   */
  allow(step: string, most: number, least?: number): number;
  /** Fails, naming the step and what it had, when less than `need` is left. */
  need(step: string, need: number): void;
}

/** A budget of `total` ms that begins now. */
function budgetOf(total: number): Budget {
  const end = Date.now() + total;

  return {
    allow(step, most, least = 1) {
      const left = end - Date.now();

      if (left < least) {
        throw new Error(
          `the budget ran out in ${step}: ${Math.max(0, left)} ms of the ${total} ms the test's steps share were left, and it needs at least ${least} ms`
        );
      }

      return Math.min(most, left);
    },
    need(step, need) {
      const left = Math.max(0, end - Date.now());

      if (left < need) {
        throw new Error(
          `${step} needs ${need} ms and had ${left} ms of the ${total} ms the test's steps share`
        );
      }
    },
  };
}

/** A program that lists the process table, and how its answer is read. */
interface Listing {
  args: readonly string[];
  program: string;
  windows: boolean;
}

/** Where `bun` is, found before a test puts a `PATH` of its own in place of the real one. */
const LISTING_BUN = whichSync('bun');

/** The Bun program that prints the table on Windows, from `kernel32`. */
const PROCESS_TABLE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'fixtures',
  'process-table.mjs'
);

/**
 * PowerShell's listing, on Windows: its full path, since `PATH` is a test's own, and
 * `Get-CimInstance Win32_Process`, because `tasklist` has no parent.
 */
function powershellListing(): Listing {
  return {
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      // `LISTING_STALL` is the attempt that sleeps before it reads anything, which is how a test
      // makes a PowerShell that says nothing (the locker's `HOLD_STALL` is the same switch)
      '$ProgressPreference = "SilentlyContinue"; if ($env:LISTING_STALL -eq $env:LISTING_ATTEMPT) { Start-Sleep -Seconds 600 }; Get-CimInstance Win32_Process | ForEach-Object { $made = 0; if ($_.CreationDate) { $made = $_.CreationDate.ToFileTimeUtc() }; "$($_.ProcessId)`t$($_.ParentProcessId)`t$made`t$($_.Name)`t$($_.ExecutablePath)" }',
    ],
    program: join(
      process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    ),
    windows: true,
  };
}

/** Bun's listing, on Windows: the same rows from `kernel32`, with no PowerShell and no WMI (SIG-1166). */
function bunListing(bun: string): Listing {
  return { args: [PROCESS_TABLE], program: bun, windows: true };
}

/**
 * What the platform lists the process table with. `ps` has no path for a program and a command
 * line is as good. Windows has no `ps` and `tasklist` has no parent: it is Bun, which every test
 * that reads the table there has (the real-bun test needs one), and PowerShell where there is none
 * or where it is a `.cmd` shim, which cannot be started without a shell.
 */
function systemListing(): Listing {
  return process.platform !== 'win32'
    ? { args: ['-axo', 'pid=,ppid=,command='], program: PS ?? 'ps', windows: false }
    : LISTING_BUN === undefined || !/\.exe$/i.test(LISTING_BUN)
      ? powershellListing()
      : bunListing(LISTING_BUN);
}

/** What one read of the process table came to: the rows, and how many listings it took. */
interface Read {
  /** How many were started: 1, unless the first said nothing for `stall` ms and was ended. */
  attempts: number;
  table: Proc[];
}

/**
 * Every process there is: its pid, its parent's, when it was created, what it is called and
 * what it was started as. `started` is 0 where `ps` was asked, which has no use for it: it is
 * Windows' answer to a pid that is given out again. A listing that says nothing for `stall` ms is
 * ended with its tree and started again (`retryStalled()`, up to `attempts` in all), and one that
 * has not answered by the deadline is killed and the read fails saying which listing and after how
 * long, rather than leaving whoever awaited it to wait for the test's own timeout (SIG-1126). A read
 * that took more than one attempt says so, here and in the failure of one that did not answer
 * (SIG-1213).
 */
async function readTable(
  listing: Listing = systemListing(),
  deadline = LISTING_DEADLINE,
  stall = LISTING_STALL,
  attempts = LISTING_ATTEMPTS
): Promise<Read> {
  const { windows } = listing;
  // what each attempt printed, by attempt: a PowerShell that was ended may still write
  const printed: string[] = [];
  // and what each was, since a listing is a process of the table it prints, and it is not a row
  // anybody asked for: Bun's is named `bun.exe`, as is the bun a test started (SIG-1166)
  const listers: (number | undefined)[] = [];
  const result = await retryStalled({
    attempts,
    deadline,
    // a read prints its first row once it has the table, so silence is the whole of the wait
    heard: (attempt) => (printed[attempt] ?? '') !== '',
    stall,
    start: (attempt) => {
      printed[attempt] = '';

      const child = spawn(listing.program, [...listing.args], {
        env: { ...process.env, LISTING_ATTEMPT: String(attempt) },
        stdio: ['ignore', 'pipe', 'inherit'],
      });

      child.stdout.on('data', (chunk: Buffer) => void (printed[attempt] += chunk.toString()));
      listers[attempt] = child.pid;

      return child;
    },
  });
  const program = basename(listing.program);
  // an attempt that was ended and not seen to go is still running, and the failure says so
  const unended = result.left.length > 0 ? `; not seen to go: pid ${result.left.join(', ')}` : '';
  const tried =
    result.attempts > 1
      ? `; ${result.attempts} were started, and every one before the last said nothing for ${stall} ms and was ended`
      : '';

  if (result.outcome === 'exited' && result.attempts > 1) {
    console.info(
      `listing the process table with ${program} took ${result.attempts} attempts: each before the last said nothing for ${stall} ms and was ended`
    );
  }

  if (result.outcome === 'deadline') {
    throw new Error(
      `listing the process table with ${program} timed out after ${deadline} ms and was killed${tried}${unended}`
    );
  }

  if (result.outcome === 'stalled') {
    throw new Error(
      `listing the process table with ${program} said nothing for ${stall} ms, ${result.attempts} times, and each was ended${unended}`
    );
  }

  if (result.outcome === 'failed') {
    throw result.error;
  }

  return {
    attempts: result.attempts,
    table: (printed[result.attempt ?? result.attempts] ?? '')
      .split(/\r?\n/)
      .map((line) =>
        // tab-separated on Windows, since a name may hold a space and a path may be empty
        windows
          ? /^\s*(\d+)\t(\d+)\t(\d+)\t([^\t]*)\t([^\t]*)$/.exec(line)
          : /^\s*(\d+)\s+(\d+)\s*(.*)$/.exec(line)
      )
      .filter((found) => found !== null)
      .filter((found) => !listers.includes(Number(found[1])))
      .map((found) =>
        windows
          ? {
              command: found[5]!.trim(),
              name: found[4]!,
              pid: Number(found[1]),
              ppid: Number(found[2]),
              started: Number(found[3]),
            }
          : {
              command: found[3]!,
              name: '',
              pid: Number(found[1]),
              ppid: Number(found[2]),
              started: 0,
            }
      ),
  };
}

/** The rows of `readTable()`, which is what almost every read wants. */
async function processes(
  listing: Listing = systemListing(),
  deadline = LISTING_DEADLINE,
  stall = LISTING_STALL
): Promise<Proc[]> {
  return (await readTable(listing, deadline, stall)).table;
}

/**
 * One read of the process table out of a budget: it has what is left of it, at most
 * `LISTING_DEADLINE`, and one that does not answer fails naming the step that asked and how long
 * it was given (SIG-1128).
 */
async function listed(
  spent: Budget,
  step: string,
  listing: Listing = systemListing()
): Promise<Proc[]> {
  const had = spent.allow(step, LISTING_DEADLINE, MIN_LISTING);

  try {
    return await processes(listing, had);
  } catch (error) {
    throw new Error(`${step} failed after it was given ${had} ms: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

/**
 * A step with no clock of its own, out of the budget: it is given what is left, at most `most`,
 * and fails naming itself and what it had when it has not finished (SIG-1149). `work` is told what
 * it was given, because a step that blocks this process (`copyExecutable()` waits for `cp`) cannot be
 * stopped from here and has to be told its limit.
 */
async function given<T>(
  spent: Budget,
  step: string,
  most: number,
  work: (had: number) => Promise<T> | T
): Promise<T> {
  const had = spent.allow(step, most);
  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      Promise.resolve(work(had)),
      new Promise<never>((_, fail) => {
        timer = setTimeout(() => fail(new Error('it did not finish')), had);
      }),
    ]);
  } catch (error) {
    throw new Error(`${step} failed after it was given ${had} ms: ${(error as Error).message}`, {
      cause: error,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Waits for processes that were read from the table to be gone, and reads the table **once** for
 * all of them. A pid in use is not enough to say one is not: Windows gives one out again, so what
 * is running under it is read, and it is only the process that was asked about if it was created
 * when that one was. The table was read once for each process still running, which is a read that
 * may take its whole deadline for every one of them (SIG-1128).
 */
async function expectProcessesGone(
  checked: readonly { one: Proc; what: string }[],
  spent: Budget,
  { listing = systemListing(), wait = 5000 } = {}
): Promise<void> {
  for (const { one, what } of checked) {
    expect(Number.isInteger(one.pid) && one.pid > 1, `${what} has a pid (${one.pid})`).toBe(true);
  }

  // nothing is waited for, and no budget asked, when they are gone already
  if (!checked.some(({ one }) => running(one.pid))) {
    return;
  }

  const until = Date.now() + spent.allow('the wait for the processes to end', wait);

  while (Date.now() < until && checked.some(({ one }) => running(one.pid))) {
    await new Promise((done) => setTimeout(done, 25));
  }

  const still = checked.filter(({ one }) => running(one.pid));

  if (still.length === 0) {
    return;
  }

  const table = await listed(spent, 'the last read of the process table', listing);

  // a read that failed is an empty table, and no process in it is not a process that is gone
  expect(
    table.some((other) => other.pid === process.pid),
    `the process table was read again and this process is not in it (${table.length} rows)`
  ).toBe(true);

  const alive = still.flatMap(({ one, what }) => {
    const now = table.find((other) => other.pid === one.pid);

    return now !== undefined && now.started === one.started
      ? [`${what} is still running: ${row(one)}; the pid is now ${row(now)}`]
      : [];
  });

  expect(alive, alive.join('\n')).toEqual([]);
}

/** Where the box holds its copy of bun, which is what says a process is this test's. */
function boxedBun(): string {
  return join(box, 'bin-bun', process.platform === 'win32' ? 'bun.exe' : 'bun');
}

/**
 * Starts `server` on the loopback address, and **rejects** when it cannot (SIG-1165). `listen()` has
 * no callback for a failure: an `EADDRINUSE` or an `EACCES` is an `error` event, and one with no
 * listener is an uncaught exception, which vitest reports as an error of the run and not as the
 * step that failed. The listener is taken off once the server is listening, since an error after
 * that is the connection's and not the start's.
 */
function listenOnLoopback(server: Server, port = 0): Promise<void> {
  return new Promise<void>((listening, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', fail);
      listening();
    });
  });
}

/** What `stopRealBun()` is given: the real ones, or stand-ins that let a step be made to fail. */
interface RealBunSteps {
  /** The bun that is copied into the box. */
  bun: string;
  /** The git that bun starts: what is on `PATH` for it, and no other program. */
  git: string;
  /** Makes the copy of bun; it is told how long it may take (`copyExecutable()`). */
  copy?: (from: string, to: string, timeout: number) => void;
  /** Installs the manifest, with this timeout and no other limit. */
  install: (dir: string, manifest: Manifest, timeout: number) => Promise<unknown>;
  /** Starts the server that git is sent to, which never answers. */
  listen?: (server: Server) => Promise<void>;
  /** The port the default `listen` asks for; 0, any free one, unless a test needs one refused. */
  port?: number;
  /** The listing every read of the process table is made with. */
  listing?: Listing;
  /** What the install's stop may add to its timeout: the manager's own `giveUp`. */
  slack?: number;
  spent: Budget;
  /** The install's timeout, in ms. */
  timeout: number;
  /** How long to wait for the processes to end before the table is read again. */
  wait?: number;
}

/**
 * The real-bun test's steps, in order, each out of one budget (SIG-1128): a copy of bun in the
 * box, a server that never answers, a first read of the process table, an install that bun is
 * stopped in, the reads that find bun with git under it, and the check that the tree is gone.
 *
 * They are a function, and not the body of the test, so that the test and the stand-in tests
 * below run **one** sequence of steps (SIG-1149): every `listed()`, `given()` and `need()` in it is
 * the real case's, and a stand-in listing that hangs at the Nth read fails a test naming that
 * step. A `listed()` put back to `processes()` was not noticed, because nothing but the real case
 * ran it.
 */
async function stopRealBun(steps: RealBunSteps): Promise<void> {
  const {
    bun,
    git: realGit,
    install,
    listing = systemListing(),
    slack = INSTALL_SLACK,
    spent,
    timeout,
    wait,
  } = steps;
  const copy = steps.copy ?? ((from, to, limit) => copyExecutable(from, to, 0o755, limit));
  const listen = steps.listen ?? ((server: Server) => listenOnLoopback(server, steps.port));

  const exe = boxedBun();
  const bin = dirname(exe);
  const sockets = new Set<Socket>();
  // the tree, read while it is known to exist: the first read in which bun has git under it
  const seen: { tree?: Proc[] } = {};
  let reading: Promise<void> | undefined;
  let reads = 0;
  let rows = 0;
  let ended = false;
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.once('data', () => {
      // the request is there, so bun and git are running. Reading the table is a program
      // of its own, and one that starts slowly on a loaded runner
      // reads it after the stop, when there is no bun to find: so it is read again until
      // it holds the tree, or the install is over (SIG-1123)
      reading ??= (async () => {
        const spellings = [exe, realpathSync.native(exe)];

        while (seen.tree === undefined && !ended) {
          const all = await listed(spent, 'reading the tree while the install ran', listing);
          const top = bunIn(all, spellings, basename(exe).toLowerCase(), process.pid);
          const tree = top === undefined ? [] : descendants(all, top);

          reads++;
          rows = all.length;

          if (tree.slice(1).some((one) => /git/i.test(one.command))) {
            seen.tree = tree;
          } else {
            await new Promise((done) => setTimeout(done, 100));
          }
        }
      })();
      // awaited after the install, which is later than a failure here would be reported
      reading.catch(() => undefined);
    });
  });

  try {
    mkdirSync(bin);
    // copied by a child process on POSIX (SIG-1089), so that this one never holds the copy
    // open for writing: a fork from another worker in that window carries the descriptor
    // into its child, and Linux then refuses to run the file (`spawn ETXTBSY`, SIG-482)
    await given(spent, 'copying bun into the box', COPY_DEADLINE, (had) => copy(bun, exe, had));
    await given(spent, 'starting the server', LISTEN_DEADLINE, () => listen(server));

    const { port } = server.address() as { port: number };
    let git = dirname(realGit);

    if (process.platform !== 'win32') {
      // git's own directory may hold an npm or a pnpm, which are asked for first, so
      // what is on `PATH` is a launcher in a directory of this test's own. Windows' is
      // `Git\cmd`, which holds git and nothing else
      git = join(box, 'bin-git');
      mkdirSync(git);
      writeExecutable(join(git, 'git'), `#!/bin/sh\nexec "${realGit}" "$@"\n`);
    }

    // bun and the git it runs, and nothing else: a `PATH` of the real one would find npm
    onPath(bin, git);
    vi.stubEnv('BUN_INSTALL_CACHE_DIR', join(box, 'bun-cache'));
    vi.stubEnv('XDG_CACHE_HOME', join(box, 'xdg-cache'));
    const manifest = { dependencies: { left: `git+http://127.0.0.1:${port}/left.git` } };

    // the listing works at all, which a table that holds nothing of this process says it
    // does not -- and the first read of it is the slow one, so it is not the one that is
    // timed against the stop
    const before = await listed(spent, 'the first read of the process table', listing);

    expect(
      before.some((one) => one.pid === process.pid),
      `the process table holds nothing of this process (${before.length} rows)`
    ).toBe(true);

    mkdirSync(join(box, 'slow'));
    writeFileSync(join(box, 'slow', 'package.json'), JSON.stringify(manifest));

    // what ending the tree may add to the stop; the install itself gives up on a tree that
    // will not end ten seconds after it (`giveUp`), which is the most it can take
    const stop = 8000;

    spent.need('the install', timeout + slack);

    const started = Date.now();

    await expect(install(join(box, 'slow'), manifest, timeout)).rejects.toThrow(
      new RegExp(
        `^bun took longer than ${timeout / 1000} seconds to install the package's dependencies and was stopped\\.(?!.*did not end)`,
        's'
      )
    );
    expect(Date.now() - started).toBeLessThan(timeout + stop);

    // it was a real tree: bun, and git under it, which are what was ended
    expect(reading, 'git was never asked for the repository').toBeDefined();
    ended = true;
    await reading;

    expect(
      seen.tree,
      `no read of the process table held bun with git under it (${reads} reads, the last of ${rows} rows)`
    ).toBeDefined();

    const found = seen.tree!;

    await expectProcessesGone(
      found.map((one) => ({ one, what: one === found[0] ? 'bun' : 'a process bun started' })),
      spent,
      { listing, wait }
    );
  } finally {
    // a read that is still going is not left to run on
    ended = true;

    for (const socket of sockets) {
      socket.destroy();
    }

    server.close();
  }
}

/** A tarball in the box, holding an extension that depends on `left`. */
function pack(extra: Manifest = {}, files: readonly Member[] = []): string {
  const at = join(box, 'ext.tgz');

  writeFileSync(
    at,
    tgz([...sigilPkg('ext', '1.0.0', { dependencies: { left: '^1' }, ...extra }), ...files])
  );

  return at;
}

type Manifest = Record<string, unknown>;

/** What is in the store besides a mount, which should be nothing an install left behind. */
function leftovers(): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.startsWith('.')) : [];
}

describe('a package whose dependencies are not inside it', () => {
  it('should install them with a package manager, in the package, and keep them there', async () => {
    onPath(manager('npm'));

    const installed = await installExtension(pack(), { dir });
    const [ran] = runs();

    expect(runs()).toHaveLength(1);
    expect(existsSync(join(installed.dir, 'node_modules', 'left', 'package.json'))).toBe(true);
    // in the scratch directory the install is made in, and not where it ended up
    expect(ran?.cwd).not.toBe(installed.dir);
    expect(readRecords(dir).ext?.path).toBeDefined();
    expect(installed.warnings).toBeUndefined();
    expect(leftovers()).toEqual([]);
    expect(Object.keys(installedExtensions(dir))).toEqual(['ext']);
  });

  it('should ask for production dependencies only, with no install script and no lockfile', async () => {
    onPath(manager('npm'));

    await installExtension(pack(), { dir });

    expect(runs()[0]?.argv).toEqual(
      expect.arrayContaining([
        'install',
        '--omit=dev',
        '--ignore-scripts',
        '--no-package-lock',
        '--legacy-peer-deps',
      ])
    );
  });

  it.each([
    [
      'pnpm',
      [
        '--prod',
        '--ignore-scripts',
        '--ignore-workspace',
        '--no-lockfile',
        '--ignore-pnpmfile',
        '--config.auto-install-peers=false',
        '--config.manage-package-manager-versions=false',
      ],
    ],
    ['bun', ['--production', '--omit=peer', '--ignore-scripts', '--no-save']],
    ['yarn', ['--production', '--ignore-scripts', '--no-lockfile']],
  ])('should use %s when it is the one there is, with its own spelling', async (name, flags) => {
    onPath(manager(name));

    await installExtension(pack(), { dir });

    expect(runs()[0]?.argv).toEqual(expect.arrayContaining(['install', ...flags]));
  });

  it('should prefer npm, then pnpm, then bun, then yarn', async () => {
    const bins = {
      bun: manager('bun'),
      npm: manager('npm'),
      pnpm: manager('pnpm'),
      yarn: manager('yarn'),
    };
    // the four share one stub and ask for different things, so the flags say who ran
    const ran = (version: string, ...names: (keyof typeof bins)[]): Promise<unknown> => {
      onPath(...names.map((name) => bins[name]));

      return installExtension(pack({ version }), { dir });
    };

    await ran('1.0.0', 'yarn', 'bun', 'pnpm', 'npm');
    await ran('1.0.1', 'yarn', 'bun', 'pnpm');
    await ran('1.0.2', 'yarn', 'bun');
    await ran('1.0.3', 'yarn');

    expect(
      runs().map(({ argv }) =>
        argv.find((arg) => /^--(?:omit=dev|prod|no-save|non-interactive)$/.test(arg))
      )
    ).toEqual(['--omit=dev', '--prod', '--no-save', '--non-interactive']);
    // and only yarn is asked what it is, which is why the other three do not pay for it
    expect(versions()).toHaveLength(1);
  });

  it('should not install with yarn 2 or later, and say which managers it can use instead', async () => {
    for (const version of ['2.4.3', '3.8.7', '4.5.0']) {
      vi.unstubAllEnvs();
      onPath(manager('yarn', { STUB_VERSION: version }));

      const thrown = await installExtension(
        pack({}, [{ data: 'registry: x\n', path: 'package/.yarnrc.yml' }]),
        { dir }
      ).catch((error: unknown) => error);

      expect((thrown as Error).message).toMatch(
        new RegExp(
          `^yarn ${version[0]} is the only package manager on PATH, and Yarn 2 and later is not supported.*Install npm .*pnpm or bun`
        )
      );
    }

    // asked its version and nothing else: never told to install, and nothing left behind
    expect(runs()).toEqual([]);
    expect(versions()).toHaveLength(3);
    // in the package's own scratch directory, with what the package carries already gone
    expect(versions().map(({ config }) => config)).toEqual([[], [], []]);
    expect(versions().map(({ cwd }) => basename(cwd).startsWith('.partial-'))).toEqual([
      true,
      true,
      true,
    ]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('should install with yarn 1, which is the one its flags are for', async () => {
    onPath(manager('yarn', { STUB_VERSION: 'v1.22.22' }));

    await installExtension(pack(), { dir });

    expect(versions()).toHaveLength(1);
    expect(runs()).toHaveLength(1);
  });

  it('should let a yarn whose version it cannot read go on to say what is wrong itself', async () => {
    onPath(manager('yarn', { STUB_VERSION: 'a version nobody can parse' }));

    await installExtension(pack(), { dir });

    expect(runs()).toHaveLength(1);
  });

  it('should say which package manager to install when there is none, and install nothing', async () => {
    onPath(join(box, 'nothing-here'));

    await expect(installExtension(pack(), { dir })).rejects.toThrow(
      /needs a package manager, and none is on PATH. Install npm/
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it('should show what the package manager said when it fails, and install nothing', async () => {
    onPath(
      manager('npm', { STUB_EXIT: '1', STUB_SAY: 'npm error 404 left is not in the registry' })
    );

    const failure = installExtension(pack(), { dir });

    await expect(failure).rejects.toThrow(
      /npm could not install the package's dependencies \(exit 1\)/
    );
    await expect(failure).rejects.toThrow(/ {2}npm error 404 left is not in the registry/);
    await expect(failure).rejects.toThrow(/Nothing was installed\./);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('should leave the scratch directory out of what it says', async () => {
    onPath(
      manager('npm', {
        STUB_EXIT: '1',
        STUB_SAY: 'cannot write <cwd>',
      })
    );

    const thrown = await installExtension(pack(), { dir }).catch((error: unknown) => error);

    expect((thrown as Error).message).toContain('cannot write the package\n');
    expect((thrown as Error).message).not.toContain('.partial-');
  });

  it('should name what it will not run: a dependency with an install script, or a binding.gyp', async () => {
    onPath(manager('npm', { STUB_DEP: JSON.stringify({ scripts: { postinstall: 'node x.js' } }) }));

    const installed = await installExtension(pack(), { dir });

    expect(installed.warnings).toEqual([
      'install scripts were not run, and this dependency declares one: left@1.0.0. The extension may not load. Install it again with --allow-scripts to run it.',
    ]);

    vi.unstubAllEnvs();
    onPath(manager('npm', { STUB_GYP: '1' }));

    const native = await installExtension(pack({ version: '1.0.1' }), { dir });

    expect(native.warnings?.[0]).toMatch(/this dependency declares one: left@1\.0\.0/);
  });

  it('should say nothing about a binding.gyp the package says is not to be built', async () => {
    onPath(manager('npm', { STUB_DEP: JSON.stringify({ gypfile: false }), STUB_GYP: '1' }));

    expect((await installExtension(pack(), { dir })).warnings).toBeUndefined();
  });

  it('should not run the package manager when everything is already inside', async () => {
    onPath(join(box, 'nothing-here'));

    await installExtension(
      pack({}, [{ data: '{"name":"left"}', path: 'package/node_modules/left/package.json' }]),
      { dir }
    );

    expect(runs()).toEqual([]);
    expect(readRecords(dir).ext).toBeDefined();
  });

  it('should not run it for a package with no dependencies, which is a built extension', async () => {
    onPath(join(box, 'nothing-here'));

    await installExtension(
      (() => {
        const at = join(box, 'built.tgz');

        writeFileSync(at, tgz(sigilPkg('built', '1.0.0')));

        return at;
      })(),
      { dir }
    );

    expect(runs()).toEqual([]);
  });

  it('should refuse a dependency whose name is a path, before anything is run', async () => {
    onPath(manager('npm'));

    await expect(
      installExtension(pack({ dependencies: { '../x': '1' } }), { dir })
    ).rejects.toThrow(/depends on \.\.\/x, which is not a name a package can have/);
    expect(runs()).toEqual([]);
  });

  it('should refuse a bad --name before it spends minutes on the dependencies', async () => {
    onPath(manager('npm'));

    await expect(installExtension(pack(), { dir, name: '../x' })).rejects.toThrow();
    expect(runs()).toEqual([]);
  });

  it('should delete the configuration a package carries, which is the publisher’s and not the user’s', async () => {
    onPath(manager('npm'));

    const files = [
      '.npmrc',
      '.pnpmfile.cjs',
      '.pnpmfile.mjs',
      '.yarnrc',
      '.yarnrc.yml',
      'bunfig.toml',
      'pnpm-workspace.yaml',
      '.sigil-scripts-yarnrc',
    ];

    await installExtension(
      pack(
        {},
        files.map((file) => ({ data: 'x\n', path: `package/${file}` }))
      ),
      { dir }
    );

    expect(runs()[0]?.config).toEqual([]);
  });

  it('should not let cmd.exe look for a program in the package first', async () => {
    // some environments already set it, which would make this pass for nothing
    vi.stubEnv('NoDefaultCurrentDirectoryInExePath', undefined);
    onPath(manager('npm'));

    await installExtension(pack(), { dir });

    expect(runs()[0]?.nodeDefault).toBe('1');
  });

  it('should run a package manager that is a program of its own, with no shell and no script', async () => {
    // what a native `pnpm.exe` or `bun.exe` is to the installer, where every other
    // manager in this file is a `.cmd` or a script (SIG-1063)
    onPath(manager('npm', {}, true));

    const installed = await installExtension(pack(), { dir });
    const [ran] = runs();

    expect(runs()).toHaveLength(1);
    expect(basename(ran?.exec ?? '').toLowerCase()).toBe(
      process.platform === 'win32' ? 'npm.exe' : 'npm'
    );
    expect(ran?.argv).toEqual(expect.arrayContaining(['install', '--omit=dev']));
    expect(existsSync(join(installed.dir, 'node_modules', 'left', 'package.json'))).toBe(true);
  });

  /**
   * Installs with a manager that holds a child and never finishes, stops it at the timeout, and
   * asks that nothing it started is left. `escapes` is a child the manager started detached.
   */
  async function stopsWithEverything(native: boolean, escapes = false): Promise<void> {
    // the stub starts a child that holds its pipes and waits 30 s for a file that never
    // comes. Windows ends the tree with `taskkill` and everywhere else it is the process
    // group, and both are asked the same thing: that nothing is left running when the
    // install says it was stopped (SIG-1046). The deadline is parked until both pids exist,
    // so the configured timeout is running time after the tree is up: a slow start is not an
    // install that took too long, and the message's "was stopped." is what says the kill was
    // waited for. A kill of the manager alone gives up only after ten seconds more, and that
    // message has a comma where this one has a period (SIG-1198)
    const timeout = process.platform === 'win32' ? 6000 : 3000;
    const pids = join(box, 'pids');
    const child = join(box, 'child.cjs');

    mkdirSync(pids);
    writeFileSync(child, CHILD);
    onPath(
      manager(
        'npm',
        {
          STUB_CHILD: child,
          STUB_CHILD_ESCAPES: escapes ? '1' : '',
          STUB_PIDS: pids,
          STUB_SAY: 'npm warn still going',
          STUB_WAIT: join(box, 'never'),
        },
        native
      )
    );
    mkdirSync(join(box, 'slow'));
    writeFileSync(join(box, 'slow', 'package.json'), '{}');

    const held = holdDeadline(timeout);
    let why: string | undefined;

    try {
      const installing = installDependencies(
        join(box, 'slow'),
        { dependencies: { left: '1' } },
        { timeout }
      ).then(
        () => new Error('the install finished'),
        (error: Error) => {
          why = error.message;

          return error;
        }
      );

      await pidOf(pids, 'manager', () => why);
      await pidOf(pids, 'grandchild', () => why);
      held.release();

      const error = await installing;

      expect(error.message).toMatch(
        new RegExp(
          `npm took longer than ${timeout / 1000} seconds to install the package's dependencies and was stopped\\.\\n[\\s\\S]*npm warn still going[\\s\\S]*Nothing was installed`
        )
      );

      for (const name of ['manager', 'grandchild']) {
        await expectGone(await pidOf(pids, name, () => undefined), name);
      }
    } finally {
      held.restore();
    }
  }

  it.each([
    ['a script or a shim', false],
    ['a program of its own', true],
  ])(
    'should stop a package manager that is %s and takes too long, and everything it started, and say so, with what it printed',
    (_kind, native) => stopsWithEverything(native),
    // a copy of node.exe is written and started twice, which a scanner looks at first
    60_000
  );

  // Windows has no group, so a child that is out of the manager's reach is a child `taskkill /T` has to
  // walk to: SIG-1084 measured on the hosted runners that ending a manager alone leaves such a child
  // running, for a `.cmd` shim and for a program of its own, and that `/T` ends it. For a program of
  // its own, a child that is not detached did not tell the two apart, since a node manager's own job
  // object ends it either way
  it.skipIf(process.platform !== 'win32').each([
    ['a script or a shim', false],
    ['a program of its own', true],
  ])(
    'should end what a package manager that is %s started detached, which only a tree kill reaches',
    (_kind, native) => stopsWithEverything(native, true),
    60_000
  );

  it('should stop a manager that is slow to start, once it is running, and not before it has said so', async () => {
    // longer than the timeout, and before any pid: without the deadline parked, the stop
    // fires while the process is still waiting to be scheduled and the line it would have
    // printed is never there (SIG-1198)
    const timeout = 1000;
    const pids = join(box, 'pids');
    const child = join(box, 'child.cjs');

    mkdirSync(pids);
    writeFileSync(child, CHILD);
    onPath(
      manager('npm', {
        STUB_CHILD: child,
        STUB_LAG: '2500',
        STUB_PIDS: pids,
        STUB_SAY: 'npm warn still going',
        STUB_WAIT: join(box, 'never'),
      })
    );
    mkdirSync(join(box, 'slow'));
    writeFileSync(join(box, 'slow', 'package.json'), '{}');

    const held = holdDeadline(timeout);
    let why: string | undefined;

    try {
      const installing = installDependencies(
        join(box, 'slow'),
        { dependencies: { left: '1' } },
        { timeout }
      ).then(
        () => new Error('the install finished'),
        (error: Error) => {
          why = error.message;

          return error;
        }
      );

      await pidOf(pids, 'manager', () => why);
      await pidOf(pids, 'grandchild', () => why);
      held.release();

      const error = await installing;

      expect(error.message).toMatch(/npm warn still going/u);
      expect(error.message).toMatch(/was stopped\./u);
      expect(error.message).not.toMatch(/ten seconds/u);
      await expectGone(await pidOf(pids, 'manager', () => undefined), 'manager');
      await expectGone(await pidOf(pids, 'grandchild', () => undefined), 'grandchild');
    } finally {
      held.restore();
    }
  }, 60_000);

  /**
   * What a host said and how it ended, with `ended` settling on `close` and not on `exit`
   * (SIG-1101). `exit` fires when the process is gone, and node documents that its stdio
   * may still be open: a last line written just before it was not always read yet, and a test
   * that read `said()` on `exit` saw an empty stderr over a host that had reported its
   * timeout. `close` is after the streams have ended, so everything the host wrote is in
   * `said()` once `ended` has settled. Every host test goes through this and none listens
   * for `exit` of its own. `gone()` is what a wait for the host's pids says when the host has
   * ended first, and is read on the same event for the same reason.
   */
  function watchHost(host: ChildProcess): {
    ended: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
    gone: () => string | undefined;
    said: () => string;
  } {
    let said = '';
    let gone: string | undefined;

    host.stderr?.on('data', (chunk: Buffer) => {
      said += chunk.toString();
    });

    const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) => {
      host.once('close', (code, signal) => {
        gone = `it exited (${code ?? signal}) ${said.trim().split('\n').at(-1) ?? ''}`;
        done({ code, signal });
      });
    });

    return { ended, gone: () => gone, said: () => said };
  }

  it.skipIf(process.platform === 'win32')(
    'should hold what a host said until its stdio has closed, and not read it as it exits',
    async () => {
      // not on Windows, where a child that is not detached is ended with its parent and never
      // writes (libuv puts it in a job object): the siblings that need a host are skipped there too
      // a line written by a process the host started, after the host has gone, is what `exit`
      // loses every time and a host's own last line lost now and then, under load: the host
      // ends, and what it wrote is still on its way (SIG-1101)
      const host = spawn(
        process.execPath,
        [
          '-e',
          `require('node:child_process').spawn(process.execPath, ['-e', "setTimeout(() => console.error('LAST'), 400)"], { stdio: ['ignore', 'ignore', 'inherit'] }); console.error('FIRST'); process.exit(3);`,
        ],
        { stdio: ['ignore', 'ignore', 'pipe'] }
      );
      const { ended, said } = watchHost(host);

      try {
        expect((await ended).code).toBe(3);
        expect(said()).toContain('FIRST');
        expect(said()).toContain('LAST');
      } finally {
        host.kill('SIGKILL');
      }
    },
    60_000
  );

  /**
   * A process of its own that installs, from what was built, because the signal has to
   * be real. `before` is the host's own code, run first. The manager ignores `SIGTERM`
   * when `ignore` is set. Its pids are written down once it and its child are running.
   */
  async function hostInstalling(
    before: string,
    ignore = false
  ): Promise<{
    ended: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
    host: ChildProcess;
    pids: number[];
    said: () => string;
  }> {
    const pids = join(box, 'pids');
    const child = join(box, 'child.cjs');
    const script = join(box, 'install.mjs');
    const built = pathToFileURL(
      join(import.meta.dirname, '..', '..', '..', 'dist', 'extensions', 'install.mjs')
    ).href;

    mkdirSync(pids);
    writeFileSync(child, CHILD);
    writeFileSync(
      script,
      `${before}\nimport { installExtension } from ${JSON.stringify(built)};\nawait installExtension(${JSON.stringify(pack())}, { dir: ${JSON.stringify(dir)}, progress: true });\n`
    );
    onPath(
      manager('npm', {
        STUB_CHILD: child,
        STUB_PIDS: pids,
        STUB_WAIT: join(box, 'never'),
        ...(ignore ? { STUB_IGNORE_TERM: '1' } : {}),
      })
    );

    const host = spawn(process.execPath, [script], {
      // the default for `SIGQUIT` is a core dump, which is written where the process is
      cwd: box,
      env: process.env,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const { ended, gone, said } = watchHost(host);

    try {
      return {
        ended,
        host,
        said,
        pids: [await pidOf(pids, 'manager', gone), await pidOf(pids, 'grandchild', gone)],
      };
    } catch (error) {
      reap(host, []);

      throw error;
    }
  }

  it.skipIf(process.platform === 'win32')(
    'should end the package manager and what it started when the process is stopped, and then stop',
    async () => {
      // the manager is in a group of its own, so a terminal's ^C and a closed terminal's
      // hangup no longer reach it by themselves: a process that is told to stop passes
      // that on, and then stops as it would have (SIG-1046)
      const { ended, host, pids } = await hostInstalling('');

      try {
        host.kill('SIGTERM');

        // the default for the signal, put back after it was passed on
        expect((await ended).signal).toBe('SIGTERM');

        await expectGone(pids[0]!, 'manager');
        await expectGone(pids[1]!, 'grandchild');
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should end the package manager and what it started when the terminal sends Ctrl-backslash',
    async () => {
      // SIGQUIT is a terminal's `^\\`, and was left out of the signals a group of its own
      // needs passed on: the installer quit and the manager ran on, in a group nothing
      // was left to signal (SIG-1063)
      const { ended, host, pids } = await hostInstalling('');

      try {
        host.kill('SIGQUIT');

        expect((await ended).signal).toBe('SIGQUIT');

        await expectGone(pids[0]!, 'manager');
        await expectGone(pids[1]!, 'grandchild');
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should stop the package manager and what it started when the installer is stopped with Ctrl-Z, and continue them with it',
    async () => {
      // the manager is in a group of its own, which a terminal's Ctrl-Z does not reach: the
      // installer stopped and the manager ran on, and `fg` resumed an installer whose manager
      // had never paused (SIG-1070)
      const { host, pids } = await hostInstalling('');
      const [manager, grandchild] = pids as [number, number];

      try {
        expect(stateOf(manager), 'the manager is running').not.toMatch(/^T/u);

        host.kill('SIGTSTP');

        // all three, each read from the process table rather than assumed from a signal
        expect(await untilStopped(host.pid!, true), 'the installer is stopped').toBe(true);
        expect(await untilStopped(manager, true), 'the manager is stopped').toBe(true);
        expect(await untilStopped(grandchild, true), 'what it started is stopped').toBe(true);

        // what `fg` sends: it reaches the installer's group, and the installer passes it on
        process.kill(host.pid!, 'SIGCONT');

        expect(await untilStopped(host.pid!, false), 'the installer is running').toBe(true);
        expect(await untilStopped(manager, false), 'the manager is running again').toBe(true);
        expect(await untilStopped(grandchild, false), 'what it started is running').toBe(true);
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  /**
   * A process of its own that runs `installDependencies()` from the **source**, since the build
   * does not export it and a test of its timeout needs to give it one. Node reads TypeScript
   * and not the `.js` specifiers the source writes, so they are mapped back. `dirs` are
   * installed at once, each in a directory of that name, and each manager writes its pid under
   * the name too.
   */
  async function hostInstallingFrom(
    dirs: readonly string[],
    options: string,
    before = ''
  ): Promise<{
    ended: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
    host: ChildProcess;
    pids: number[];
    said: () => string;
  }> {
    const pids = join(box, 'pids');
    const script = join(box, 'install-source.mjs');
    const source = pathToFileURL(
      join(import.meta.dirname, '..', '..', '..', 'src', 'extensions', 'install', 'dependencies.ts')
    ).href;

    mkdirSync(pids);

    for (const name of dirs) {
      mkdirSync(join(box, name));
      writeFileSync(join(box, name, 'package.json'), '{}');
    }

    writeFileSync(
      script,
      `${before}
import { registerHooks } from 'node:module';
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.endsWith('.js')) return next(specifier.slice(0, -3) + '.ts', context);
      throw error;
    }
  },
});
const { installDependencies } = await import(${JSON.stringify(source)});
const names = ${JSON.stringify(dirs)};
try {
  await Promise.all(names.map((name) => installDependencies(
    ${JSON.stringify(box)} + '/' + name, { dependencies: { left: '1' } }, ${options})));
  console.error('INSTALLED');
} catch (error) {
  console.error('FAILED ' + error.message);
  process.exit(3);
}
`
    );
    onPath(
      manager('npm', {
        STUB_PID_BY_DIR: '1',
        STUB_PIDS: pids,
        STUB_WAIT: join(box, 'never'),
      })
    );

    const host = spawn(process.execPath, [script], {
      cwd: box,
      env: process.env,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const { ended, gone, said } = watchHost(host);

    try {
      const found: number[] = [];

      for (const name of dirs) {
        found.push(await pidOf(pids, name, gone));
      }

      return { ended, host, pids: found, said };
    } catch (error) {
      reap(host, []);

      throw error;
    }
  }

  /**
   * Ends whatever a host test left behind.
   *
   * `process.kill` throws `ESRCH` when the process exits between the check that it is there and
   * the signal, which failed the cursor test after its assertions had passed (SIG-1198).
   * `host.kill` does not throw `ESRCH`: an exited child returns false. Only that code is
   * swallowed, and only from `process.kill`.
   */
  function reap(host: ChildProcess, pids: readonly number[]): void {
    const end = (pid: number, signal: NodeJS.Signals): void => {
      try {
        process.kill(pid, signal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
          throw error;
        }
      }
    };

    host.kill('SIGCONT');
    host.kill('SIGKILL');

    for (const pid of pids) {
      end(pid, 'SIGCONT');
      end(pid, 'SIGKILL');
    }
  }

  const later = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

  it.skipIf(process.platform === 'win32')(
    'should not count the time the installer is stopped against the timeout of the manager it stopped',
    async () => {
      // the manager is given its time to run, and a stop with Ctrl-Z that outlasts it is not
      // an install that took too long: it was killed the moment it was continued (SIG-1078).
      // The deadline stays armed at spawn. This installer is another process, so it cannot be
      // parked, and `hold()` counts wall time since the timer was created anyway. A budget large
      // enough to absorb a slow start makes the stop and the wait after it outgrow this test's
      // own 60 s (SIG-1198)
      const timeout = 6000;
      const { ended, host, pids, said } = await hostInstallingFrom(
        ['one'],
        `{ timeout: ${timeout} }`
      );

      try {
        host.kill('SIGTSTP');

        expect(await untilStopped(host.pid!, true), 'the installer is stopped').toBe(true);
        expect(await untilStopped(pids[0]!, true), 'the manager is stopped').toBe(true);

        // longer than the whole of it
        await later(timeout + 500);
        host.kill('SIGCONT');

        expect(await untilStopped(host.pid!, false), 'the installer is running').toBe(true);
        expect(await untilStopped(pids[0]!, false), 'the manager is running again').toBe(true);

        await later(800);

        expect(running(pids[0]!), 'the manager was killed on being continued').toBe(true);
        expect(said()).not.toContain('FAILED');

        // and it is still a timeout: what it had left is what it is given
        const result = await ended;

        expect(result.code).toBe(3);
        expect(said()).toContain(`took longer than ${timeout / 1000} seconds`);
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should draw the spinner again when the installer is continued',
    async () => {
      // stopped with Ctrl-Z the line is put away for the shell's prompt, and it was drawn
      // again only by the next step: after `fg` there was nothing on it (SIG-1078)
      // from what was built, since the spinner is not TypeScript node can strip; stderr is a
      // pipe, and one with `isTTY` set is what the spinner takes for a terminal
      const { host, pids, said } = await hostInstalling('process.stderr.isTTY = true;');

      try {
        expect(await waitFor(() => said().includes('Installing')), 'the spinner was drawn').toBe(
          true
        );

        host.kill('SIGTSTP');

        expect(await untilStopped(host.pid!, true), 'the installer is stopped').toBe(true);

        const mark = said().length;

        host.kill('SIGCONT');

        expect(
          await waitFor(() => said().slice(mark).includes('Installing')),
          'the spinner was drawn again'
        ).toBe(true);

        expect(said().slice(mark)).toContain('Installing');
        expect(said().slice(mark)).toContain(HIDE_CURSOR);
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should stop and continue every package manager running when two installs share a process',
    async () => {
      // each install used to count the other's `SIGTSTP` listener as a host's, so neither
      // stopped anything, and the process stopped no more (SIG-1078)
      const { host, pids } = await hostInstallingFrom(['one', 'two'], '{}');

      try {
        host.kill('SIGTSTP');

        expect(await untilStopped(host.pid!, true), 'the installer is stopped').toBe(true);
        expect(await untilStopped(pids[0]!, true), 'the first manager is stopped').toBe(true);
        expect(await untilStopped(pids[1]!, true), 'the second manager is stopped').toBe(true);

        host.kill('SIGCONT');

        expect(await untilStopped(host.pid!, false), 'the installer is running').toBe(true);
        expect(await untilStopped(pids[0]!, false), 'the first manager runs again').toBe(true);
        expect(await untilStopped(pids[1]!, false), 'the second manager runs again').toBe(true);
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should end every package manager running when two installs share a process and it is told to stop',
    async () => {
      // the other signals had the same shape: with two listeners the process was taken to have
      // a host, and the default for the signal was never put back (SIG-1078)
      const { ended, host, pids } = await hostInstallingFrom(['one', 'two'], '{}');

      try {
        host.kill('SIGTERM');

        await expectGone(pids[0]!, 'the first manager');
        await expectGone(pids[1]!, 'the second manager');

        const result = await ended;

        expect(result.signal, 'the process died of the signal').toBe('SIGTERM');
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should end a stopped package manager when the installer is told to stop while it is stopped',
    async () => {
      // a shell's `kill %1` on a stopped job sends the signal and then `SIGCONT`: the signal
      // was passed to a group that could not act on it, and the installer was gone before it
      // continued that group, which stayed stopped for good (found in review)
      const { ended, host, pids } = await hostInstalling('');
      const [manager, grandchild] = pids as [number, number];

      try {
        host.kill('SIGTSTP');

        expect(await untilStopped(manager, true), 'the manager is stopped').toBe(true);
        expect(await untilStopped(host.pid!, true), 'the installer is stopped').toBe(true);

        host.kill('SIGTERM');
        host.kill('SIGCONT');

        expect((await ended).signal).toBe('SIGTERM');
        await expectGone(manager, 'manager');
        await expectGone(grandchild, 'grandchild');
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should leave Ctrl-Z to a host that handles it itself, and not stop a manager it may carry on without',
    async () => {
      // a host that listens has its own idea of what Ctrl-Z does, and a stopped manager under
      // a host that carried on would never be continued (SIG-1070)
      const { host, pids } = await hostInstalling(
        `import { appendFileSync } from 'node:fs';\nprocess.on('SIGTSTP', () => appendFileSync(${JSON.stringify(join(box, 'handled'))}, 'x'));`
      );

      try {
        host.kill('SIGTSTP');

        const handled = (): string =>
          existsSync(join(box, 'handled')) ? readFileSync(join(box, 'handled'), 'utf-8') : '';

        expect(await waitFor(() => handled() === 'x'), 'the host handled Ctrl-Z').toBe(true);

        expect(handled()).toBe('x');
        expect(stateOf(host.pid!)).not.toMatch(/^T/u);
        expect(stateOf(pids[0]!)).not.toMatch(/^T/u);
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should leave a process that handles the signal itself to stop, and still end the manager when it does',
    async () => {
      // a host with its own listener is not killed by the install's: it cleans up and exits
      // when it chooses, and the manager -- which ignores the one signal it was sent -- is
      // ended by the `exit` listener, which the signal must not have taken off (found in review)
      const { ended, host, pids } = await hostInstalling(
        `import { appendFileSync } from 'node:fs';\nprocess.on('SIGTERM', () => { appendFileSync(${JSON.stringify(join(box, 'handled'))}, 'x'); setTimeout(() => process.exit(0), 300); });`,
        true
      );

      try {
        host.kill('SIGTERM');

        expect(await ended).toEqual({ code: 0, signal: null });
        // once: the install did not send the host the signal it had already been given
        expect(readFileSync(join(box, 'handled'), 'utf-8')).toBe('x');

        await expectGone(pids[0]!, 'manager');
        await expectGone(pids[1]!, 'grandchild');
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should put the cursor back and take the spinner off the screen when the process is stopped',
    async () => {
      // stderr here is a pipe, and a pipe with `isTTY` set is what the spinner takes for a terminal
      const { ended, host, pids, said } = await hostInstalling('process.stderr.isTTY = true;');

      try {
        host.kill('SIGTERM');

        expect((await ended).signal).toBe('SIGTERM');
        // drawn, and then put away: the last thing written shows the cursor again
        expect(said()).toContain(HIDE_CURSOR);
        expect(said().lastIndexOf(SHOW_CURSOR)).toBeGreaterThan(said().lastIndexOf(HIDE_CURSOR));
        expect(said()).toContain('Installing');
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  /**
   * Host code that stops the installer where a test needs a signal to reach it: `held()`
   * blocks until the test has written `sent`, so the signal is there before the installer
   * takes another step, however loaded the machine is. A stretch that blocks is where the
   * signal's listeners have to be already, since none can be attached in the middle of it.
   */
  function stall(wraps: string, drawn = true): string {
    const sent = JSON.stringify(join(box, 'sent'));

    return `process.stderr.isTTY = ${drawn};
import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const { existsSync } = fs;
const spawn = cp.spawn;
const held = () => {
  // says the installer got here, so a test cannot pass on a signal sent anywhere else
  fs.writeFileSync(${JSON.stringify(join(box, 'stalled'))}, '');
  const until = Date.now() + ${READY_WITHIN};
  while (!existsSync(${sent}) && Date.now() < until) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
};
${wraps}
syncBuiltinESMExports();`;
  }

  it.skipIf(process.platform === 'win32').each([
    { drawn: true, what: 'a terminal' },
    // with no spinner nothing else is listening, so only the manager's own listeners can
    { drawn: false, what: 'a pipe' },
  ])(
    'should not leave the cursor hidden or the manager running when stopped as the manager is being started, on $what',
    async ({ drawn }) => {
      // the listeners were attached after `spawn()` returned: a `SIGTERM` in between took
      // the default action, with the cursor hidden and the manager, in a group of its own,
      // left running (SIG-1444)
      const { ended, host, pids, said } = await hostInstalling(
        stall(
          'cp.spawn = (...args) => { const child = spawn(...args); held(); return child; };',
          drawn
        )
      );

      try {
        await waitFor(() => existsSync(join(box, 'stalled')));
        expect(existsSync(join(box, 'stalled')), 'the installer is held in spawn').toBe(true);
        host.kill('SIGTERM');
        writeFileSync(join(box, 'sent'), '');

        expect((await ended).signal).toBe('SIGTERM');
        if (drawn) {
          expect(said()).toContain(HIDE_CURSOR);
          expect(said().lastIndexOf(SHOW_CURSOR)).toBeGreaterThan(said().lastIndexOf(HIDE_CURSOR));
        }

        await expectGone(pids[0]!, 'manager');
        await expectGone(pids[1]!, 'grandchild');
      } finally {
        reap(host, pids);
      }
    },
    60_000
  );

  it.skipIf(process.platform === 'win32')(
    'should not leave the cursor hidden, or lose the signal, when stopped after the manager has ended',
    async () => {
      // the listeners came off when the manager closed, and the spinner stayed on the screen
      // while the tree was verified and scanned: a `SIGTERM` there left the cursor hidden
      // (SIG-1444). The stretch is synchronous, so the signal is not handed to a listener
      // until after it, and a listener taken off first would lose it: the install would
      // carry on and succeed
      const script = join(box, 'install-verify.mjs');
      const built = pathToFileURL(
        join(import.meta.dirname, '..', '..', '..', 'dist', 'extensions', 'install.mjs')
      ).href;
      const stalled = join(box, 'stalled');
      // the first look at the disk after the manager has closed is the verification
      const wraps = `let closed = false;
cp.spawn = (...args) => { const child = spawn(...args); child.once('close', () => { closed = true; }); return child; };
fs.existsSync = (path) => {
  if (closed) {
    closed = false;
    held();
  }
  return existsSync(path);
};`;

      writeFileSync(
        script,
        `${stall(wraps)}\nimport { installExtension } from ${JSON.stringify(built)};\nawait installExtension(${JSON.stringify(pack())}, { dir: ${JSON.stringify(dir)}, progress: true });\n`
      );
      onPath(manager('npm'));

      const host = spawn(process.execPath, [script], {
        cwd: box,
        env: process.env,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      const { ended, gone, said } = watchHost(host);

      try {
        await waitFor(() => existsSync(stalled) || gone() !== undefined);
        expect(existsSync(stalled), gone() ?? 'the installer never got there').toBe(true);

        host.kill('SIGTERM');
        writeFileSync(join(box, 'sent'), '');

        expect((await ended).signal).toBe('SIGTERM');
        expect(said()).toContain(HIDE_CURSOR);
        expect(said().lastIndexOf(SHOW_CURSOR)).toBeGreaterThan(said().lastIndexOf(HIDE_CURSOR));
      } finally {
        reap(host, []);
      }
    },
    60_000
  );

  it('should take its listeners off when the stream throws as the spinner is erased', async () => {
    // the listeners outlived the install: what erases the spinner writes to a stream that is
    // the caller's, and a throw there skipped taking them off (SIG-1444)
    onPath(manager('npm'));
    mkdirSync(join(box, 'thrown'));
    writeFileSync(join(box, 'thrown', 'package.json'), '{}');

    const counts = (): number[] =>
      ['SIGHUP', 'SIGINT', 'SIGTERM', 'exit'].map((name) => process.listenerCount(name));
    const before = counts();
    let threw = false;
    const progress: OutputStream = {
      isTTY: true,
      write: (chunk: string) => {
        if (chunk.includes(SHOW_CURSOR)) {
          threw = true;
          throw new Error('the stream broke');
        }

        return true;
      },
    };

    await expect(
      installDependencies(join(box, 'thrown'), { dependencies: { left: '1' } }, { progress })
    ).rejects.toThrow();

    expect(threw).toBe(true);
    expect(counts()).toEqual(before);
  });

  it.skipIf(process.platform === 'win32')(
    'should not throw when a process exits between the check that it is running and the signal that ends it',
    async () => {
      // `reap()` sends `SIGCONT`, which Windows does not have (SIG-1198). The cursor test's
      // finally did this: `running()` was true, the process exited in the gap, and
      // `process.kill` threw ESRCH after the assertions had passed
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 30)'], {
        stdio: 'ignore',
      });
      const pid = child.pid;

      expect(pid).toBeGreaterThan(1);
      await new Promise((done) => child.once('exit', done));
      expect(() => process.kill(pid!, 'SIGKILL')).toThrow(/ESRCH/u);
      expect(() => reap(child, [pid!])).not.toThrow();
    }
  );

  it('should refuse a name another extension holds before it runs the package manager', async () => {
    onPath(manager('npm'));
    await installExtension(
      (() => {
        const at = join(box, 'other.tgz');

        writeFileSync(at, tgz(sigilPkg('other', '1.0.0')));

        return at;
      })(),
      { dir, name: 'ext' }
    );

    await expect(installExtension(pack(), { dir })).rejects.toThrow(/"ext" is already installed/);
    expect(runs()).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')(
    'should refuse a dependency that came out as a link to outside the package',
    async () => {
      // `file:../x` is how npm writes one: node_modules/x -> ../../x
      const outside = join(box, 'outside');

      mkdirSync(outside);
      writeFileSync(join(outside, 'package.json'), '{"name":"left"}');
      onPath(manager('npm', { STUB_LAYOUT: 'outside', STUB_TARGET: outside }));

      await expect(installExtension(pack(), { dir })).rejects.toThrow(
        /depends on left through a link to somewhere outside itself/
      );
      expect(readdirSync(dir)).toEqual([]);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should refuse a link anywhere in node_modules that leads outside, or leads nowhere',
    async () => {
      const outside = join(box, 'outside');

      mkdirSync(outside);

      for (const target of [outside, 'none']) {
        vi.unstubAllEnvs();
        onPath(manager('npm', { STUB_EXTRA: '1', STUB_TARGET: target }));

        await expect(installExtension(pack(), { dir })).rejects.toThrow(
          /node_modules\/left\/node_modules\/extra in the package's node_modules is a link to somewhere outside it/
        );
      }

      expect(readdirSync(dir)).toEqual([]);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should accept a link that stays inside, which is pnpm’s layout',
    async () => {
      onPath(manager('npm', { STUB_LAYOUT: 'pnpm' }));

      const installed = await installExtension(pack(), { dir });

      expect(existsSync(join(installed.dir, 'node_modules', 'left', 'package.json'))).toBe(true);
    }
  );

  it('should not hold the mount’s lock while the package manager runs', async () => {
    // a waiter waits for a rename and a write, never for somebody else's install
    onPath(manager('npm'));
    await installExtension(pack({ version: '1.0.0' }), { dir });

    const release = join(box, 'release');

    vi.stubEnv('STUB_WAIT', release);

    const slow = installExtension(pack({ version: '1.1.0' }), { dir });

    try {
      // the second install is inside its package manager once the stub has logged twice
      expect(await waitFor(() => runs().length >= 2), 'both installs reached the manager').toBe(
        true
      );

      expect(runs()).toHaveLength(2);

      // the same mount, changed while it runs, which is a wait of 45 s if the lock were held
      await uninstallExtension('ext', { dir });
    } finally {
      // a failed assertion above must not leave the install waiting for a file nobody writes,
      // and must not leave it running into the next test: it is waited for (SIG-1285)
      writeFileSync(release, 'go');
      await slow.catch(() => undefined);
    }

    await slow;

    expect(readRecords(dir).ext?.version).toBe('1.1.0');
  }, 60_000);
});

/** A package on disk that depends on `left`, for a call that goes straight to the step. */
function bare(manifest: Manifest = {}): string {
  const at = join(box, 'bare');

  mkdirSync(at, { recursive: true });
  writeFileSync(
    join(at, 'package.json'),
    JSON.stringify({ dependencies: { left: '1' }, name: 'bare', ...manifest })
  );

  return at;
}

describe('running the install scripts, which is an opt-in', () => {
  const SCRIPT = { STUB_DEP: JSON.stringify({ scripts: { postinstall: 'node x.js' } }) };

  it('should name the packages first, and only then install again with the scripts on', async () => {
    onPath(manager('npm', SCRIPT));

    const named: string[][] = [];
    const installed = await installExtension(pack({ scripts: { prepare: 'husky' } }), {
      allowScripts: true,
      dir,
      onScripts: (packages) => {
        // the first install has run, with the scripts off, and the second has not
        expect(runs()).toHaveLength(1);
        named.push([...packages]);
      },
    });

    expect(named).toEqual([['left@1.0.0']]);
    expect(runs().map(({ argv }) => argv.includes('--ignore-scripts'))).toEqual([true, false]);
    // what is opted into is the dependencies' scripts, so the package's own are not there to
    // run -- and they are back in the manifest that was installed
    expect(runs()[1]?.manifest?.scripts).toBeUndefined();
    // a user's own `ignore-scripts=true` is overridden, or the second install is the first again
    expect(runs()[1]?.argv).toContain('--ignore-scripts=false');
    expect(JSON.parse(readFileSync(join(installed.dir, 'package.json'), 'utf-8')).scripts).toEqual({
      prepare: 'husky',
    });
    // nothing is left to warn about, since the scripts ran
    expect(installed.warnings).toBeUndefined();
    expect(existsSync(join(installed.dir, 'node_modules', 'left', 'package.json'))).toBe(true);
    expect(leftovers()).toEqual([]);
  });

  it('should keep what the package shipped in node_modules, and remove only what the first install added', async () => {
    onPath(manager('npm', SCRIPT));

    const patched = JSON.stringify({ name: 'bundled', version: '1.0.0-patched' });
    const installed = await installExtension(
      pack(
        {
          bundleDependencies: ['bundled', '@acme/kept'],
          dependencies: { '@acme/kept': '1', '@acme/added': '1', bundled: '1', left: '^1' },
        },
        [
          { data: patched, path: 'package/node_modules/bundled/package.json' },
          { data: '{"name":"@acme/kept"}', path: 'package/node_modules/@acme/kept/package.json' },
        ]
      ),
      { allowScripts: true, dir }
    );

    expect(runs()).toHaveLength(2);
    expect(runs()[0]?.modules).toEqual(['@acme', 'bundled']);
    // the first install's `left` and `@acme/added` are gone, and what was shipped is not
    expect(runs()[1]?.modules).toEqual(['@acme', 'bundled']);
    expect(readdirSync(join(installed.dir, 'node_modules', '@acme')).sort()).toEqual([
      'added',
      'kept',
    ]);
    expect(
      readFileSync(join(installed.dir, 'node_modules', 'bundled', 'package.json'), 'utf-8')
    ).toBe(patched);
  });

  it("should not let the second install build the package's own binding.gyp, which the line never names", async () => {
    onPath(manager('npm', SCRIPT));

    const installed = await installExtension(
      pack({}, [{ data: '{}', path: 'package/binding.gyp' }]),
      {
        allowScripts: true,
        dir,
      }
    );

    expect(runs()[0]?.manifest?.gypfile).toBeUndefined();
    expect(runs()[1]?.manifest?.gypfile).toBe(false);
    expect(
      JSON.parse(readFileSync(join(installed.dir, 'package.json'), 'utf-8')).gypfile
    ).toBeUndefined();
  });

  it('should take the workspaces out of the second manifest, whose scripts the scan cannot name', async () => {
    onPath(manager('npm', SCRIPT));

    await installExtension(pack({ workspaces: ['pkgs/*'] }), { allowScripts: true, dir });

    expect(runs()[0]?.manifest?.workspaces).toEqual(['pkgs/*']);
    expect(runs()[1]?.manifest?.workspaces).toBeUndefined();
  });

  it('should put the manifest back as the bytes it was, valid UTF-8 or not', async () => {
    onPath(manager('npm', SCRIPT));

    const at = bare();
    const original = Buffer.concat([
      Buffer.from('{"name":"bare","dependencies":{"left":"1"},"description":"'),
      Buffer.from([0xff]),
      Buffer.from('"}'),
    ]);

    writeFileSync(join(at, 'package.json'), original);
    await installDependencies(
      at,
      { dependencies: { left: '1' } },
      { allowScripts: true, onScripts: () => undefined }
    );

    expect(readFileSync(join(at, 'package.json')).equals(original)).toBe(true);
  });

  it('should not install twice for a package none of whose dependencies declares a script', async () => {
    onPath(manager('npm'));

    const named: string[][] = [];

    await installExtension(pack(), {
      allowScripts: true,
      dir,
      onScripts: (packages) => named.push([...packages]),
    });

    expect(runs()).toHaveLength(1);
    expect(named).toEqual([]);
  });

  it('should leave the scripts off without it, and say how to turn them on', async () => {
    onPath(manager('npm', SCRIPT));

    const named: string[][] = [];
    const installed = await installExtension(pack(), {
      dir,
      onScripts: (packages) => named.push([...packages]),
    });

    expect(runs()).toHaveLength(1);
    expect(named).toEqual([]);
    expect(installed.warnings?.[0]).toContain('--allow-scripts');
  });

  it('should let pnpm build, which it does not do unless told to', async () => {
    onPath(manager('pnpm', SCRIPT));

    await installExtension(pack(), { allowScripts: true, dir });

    expect(runs()[0]?.argv).toContain('--ignore-scripts');
    expect(runs()[1]?.argv).not.toContain('--ignore-scripts');
    expect(runs()[1]?.argv).toContain('--config.dangerously-allow-all-builds=true');
  });

  it('should name the packages bun may run in the manifest it installs, and leave the file as it was', async () => {
    onPath(manager('bun', SCRIPT));

    const installed = await installExtension(pack(), { allowScripts: true, dir });

    expect(runs()[0]?.manifest?.trustedDependencies).toBeUndefined();
    expect(runs()[1]?.manifest?.trustedDependencies).toEqual(['left']);
    expect(
      JSON.parse(readFileSync(join(installed.dir, 'package.json'), 'utf-8')).trustedDependencies
    ).toBeUndefined();
  });

  it('should install again from nothing, so a package a script left behind is not kept', async () => {
    onPath(manager('npm', SCRIPT));

    const at = bare({ dependencies: { left: '1' } });

    await installDependencies(
      at,
      { dependencies: { left: '1' } },
      {
        allowScripts: true,
        onScripts: () => {
          // the first install's tree is still there when the line is written, and is gone
          // when the second one starts
          expect(existsSync(join(at, 'node_modules', 'left'))).toBe(true);
          writeFileSync(join(at, 'node_modules', 'stale'), 'x');
        },
      }
    );

    expect(existsSync(join(at, 'node_modules', 'stale'))).toBe(false);
  });

  it.skipIf(process.platform === 'win32')(
    'should refuse what a script left, which is checked again, and restore the manifest',
    async () => {
      onPath(manager('npm', { ...SCRIPT, STUB_SCRIPT_LINK: box }));

      const at = bare({ dependencies: { left: '1' }, scripts: { prepare: 'x' } });

      await expect(
        installDependencies(
          at,
          { dependencies: { left: '1' } },
          { allowScripts: true, onScripts: () => undefined }
        )
      ).rejects.toThrow(/sneaky.*link to somewhere outside/);
      expect(JSON.parse(readFileSync(join(at, 'package.json'), 'utf-8')).scripts).toEqual({
        prepare: 'x',
      });
    }
  );
});

describe('what --allow-scripts cannot name, which is said rather than run', () => {
  const SCRIPT = { STUB_DEP: JSON.stringify({ scripts: { postinstall: 'node x.js' } }) };
  /** `left` declares a script, and lists a dependency of its own that comes from somewhere else. */
  const NESTED = (spec: string): Record<string, string> => ({
    STUB_DEP: JSON.stringify({
      dependencies: { right: spec },
      scripts: { postinstall: 'node x.js' },
    }),
  });

  it('should refuse a git dependency anywhere in the tree, and name it, before it runs anything', async () => {
    onPath(manager('npm', NESTED('github:acme/right#v1')));

    const named: string[][] = [];

    await expect(
      installExtension(pack(), {
        allowScripts: true,
        dir,
        onScripts: (packages) => named.push([...packages]),
      })
    ).rejects.toThrow(
      /--allow-scripts cannot be used here: right from github:acme\/right#v1, listed by left@1\.0\.0\..*prepare.*Nothing was installed/su
    );
    // the first install ran, with the scripts off; nothing was announced and nothing ran
    expect(runs()).toHaveLength(1);
    expect(named).toEqual([]);
    expect(leftovers()).toEqual([]);
  });

  it('should refuse one the extension itself lists, and keep a credential out of what it says', async () => {
    onPath(manager('npm', SCRIPT));

    const failure = await installExtension(
      pack({
        dependencies: { left: '^1', right: 'git+https://user:hunter2@example.test/acme/right.git' },
      }),
      { allowScripts: true, dir }
    ).then(
      () => '',
      (error: unknown) => (error as Error).message
    );

    expect(failure).toMatch(/right from git\+https:\/\/….*listed by the extension/u);
    expect(failure).not.toContain('hunter2');
    expect(failure).not.toContain('user:');
  });

  it.each([
    // the branch, tag or commit is what says which, and is kept; a secret is nowhere in it
    ['github:acme/right#v1', 'github:acme/right#v1'],
    [
      'git+https://example.test/acme/right.git#0123abc',
      'git+https://example.test/acme/right.git#0123abc',
    ],
    [
      'git+ssh://git@example.test/acme/right.git#main',
      'git+ssh://git@example.test/acme/right.git#main',
    ],
    // a `#` in the password is not where the fragment starts
    [
      'git+https://user:pa#ss@example.test/acme/right.git#v2',
      'git+https://…@example.test/acme/right.git#v2',
    ],
    // the query is still not shown
    [
      'git+https://example.test/acme/right.git?token=s3cr3t#v2',
      'git+https://example.test/acme/right.git?…#v2',
    ],
    // a ref is text a person did not write for a terminal
    ['github:acme/right#a\u001b[31mb', 'github:acme/right#a\\x1B[31mb'],
    // a query written after the `#` is cut as well
    [
      'git+https://example.test/acme/right.git#v1?token=s3cr3t',
      'git+https://example.test/acme/right.git#v1?…',
    ],
    // a `://` in the ref does not make a credential before it an authority's
    ['github:user:SEC#RET@acme/right#x://y', 'github:…'],
    // no `//`: there is no telling which `#` is the fragment's, so nothing past the scheme
    ['github:user:to#ken@acme/right#v1', 'github:…'],
  ])(
    'should show the ref of a refused git dependency, and no credential: %s',
    async (spec, shown) => {
      onPath(manager('npm', NESTED(spec)));

      const failure = await installExtension(pack(), { allowScripts: true, dir }).then(
        () => '',
        (error: unknown) => (error as Error).message
      );

      expect(failure).toContain(`right from ${shown}, listed by left@1.0.0.`);
      expect(failure).not.toContain('hunter2');
      expect(failure).not.toContain('pa#ss');
      expect(failure).not.toContain('s3cr3t');
      expect(failure).not.toContain('to#ken');
      expect(failure).not.toContain('SEC');
      expect(failure).not.toContain('\u001b');
    }
  );

  it('should refuse an override that swaps a published package for a repository', async () => {
    onPath(manager('npm', SCRIPT));

    await expect(
      installExtension(pack({ overrides: { left: { '.': 'github:acme/left' } } }), {
        allowScripts: true,
        dir,
      })
    ).rejects.toThrow(/left from github:acme\/left, listed by the extension's overrides/u);
  });

  it.each([
    ['github:acme/right', true],
    ['git+ssh://git@example.test/acme/right.git', true],
    ['git@example.test:acme/right.git', true],
    ['sourcehut:~acme/right', true],
    ['user:pw@github.com:acme/right', true],
    ['acme/right#semver:^1', true],
    ['https://example.test/right-1.0.0.tgz', true],
    ['^1.2.0', false],
    ['latest', false],
    ['npm:other@^1', false],
    ['file:./vendor/right-1.0.0.tgz', false],
    ['workspace:*', false],
    ['@acme/right@1', false],
  ])('should read %s as a git or URL dependency: %s', async (spec, refused) => {
    onPath(manager('npm', NESTED(spec)));

    const done = installExtension(pack(), { allowScripts: true, dir });

    if (refused) {
      await expect(done).rejects.toThrow(/--allow-scripts cannot be used here/u);
    } else {
      await expect(done).resolves.toBeDefined();
      expect(runs()).toHaveLength(2);
    }
  });

  it('should install a git dependency as before when nothing declares a script, which runs nothing', async () => {
    onPath(manager('npm', { STUB_DEP: JSON.stringify({ dependencies: { right: 'github:a/b' } }) }));

    const installed = await installExtension(pack(), { allowScripts: true, dir });

    // one install, with the scripts off: nothing is run for anything to have been unnamed
    expect(runs()).toHaveLength(1);
    expect(installed.warnings).toBeUndefined();
  });

  it('should say, when scripts are off, that a scan cut short is not the whole list', async () => {
    onPath(manager('npm', { ...SCRIPT, STUB_DEEP: '13' }));

    const installed = await installExtension(pack(), { dir });

    expect(installed.warnings).toEqual([
      'install scripts were not run, and this dependency declares one: left@1.0.0. The extension may not load. Install it again with --allow-scripts to run it. The list is incomplete: packages more than 12 levels deep were not read.',
    ]);
  });

  it('should say a scan that found nothing was cut short, when it was', async () => {
    onPath(manager('npm', { STUB_DEEP: '13' }));

    const installed = await installExtension(pack(), { dir });

    expect(installed.warnings).toEqual([
      'install scripts were not run, and the scan for dependencies that declare one was cut short: packages more than 12 levels deep were not read. Some may not be named.',
    ]);
  });

  it('should say so on the line that names what will run, and run them, when the scan was cut short', async () => {
    onPath(manager('npm', { ...SCRIPT, STUB_DEEP: '13' }));

    const ran = await runCommand({
      argv: ['extensions', 'install', '--allow-scripts', pack()],
      schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
    });

    expect(ran.err).toBe(
      'running install scripts (--allow-scripts): left@1.0.0 (the list is incomplete: packages more than 12 levels deep were not read, so scripts of other packages may run)\n'
    );
    expect(runs()).toHaveLength(2);
  });

  it('should install again when nothing could be named and the scan was cut short, and say that nothing was', async () => {
    onPath(manager('npm', { STUB_DEEP: '13' }));

    const ran = await runCommand({
      argv: ['extensions', 'install', '--allow-scripts', pack()],
      schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
    });

    expect(ran.err).toBe(
      'running install scripts (--allow-scripts): none named (the list is incomplete: packages more than 12 levels deep were not read, so scripts of other packages may run)\n'
    );
    expect(runs()).toHaveLength(2);
  });

  it('should stop reading at a number of packages, and say so', async () => {
    onPath(manager('npm', SCRIPT));

    const at = bare({ dependencies: { left: '1', right: '1' } });
    const told: (string | undefined)[] = [];

    await installDependencies(
      at,
      { dependencies: { left: '1', right: '1' } },
      {
        allowScripts: true,
        onScripts: (_packages, incomplete) => told.push(incomplete),
        scanLimits: { packages: 1 },
      }
    );

    expect(told).toEqual(['only the first 1 packages were read']);
  });

  it('should not say it was cut short when it was not', async () => {
    onPath(manager('npm', SCRIPT));

    const told: (string | undefined)[] = [];

    await installExtension(pack(), {
      allowScripts: true,
      dir,
      onScripts: (_packages, incomplete) => told.push(incomplete),
    });

    expect(told).toEqual([undefined]);
  });

  it.each([
    ['github:acme:hunter2@right', 'github:…'],
    ['https:hunter2@example.test/right.tgz', 'https:…'],
    ['git+https://acme:hunter2@example.test/right.git', 'git+https://…'],
  ])('should print no credential from %s', async (spec, shown) => {
    onPath(manager('npm', NESTED(spec)));

    const message = await installExtension(pack(), { allowScripts: true, dir }).then(
      () => '',
      (error: unknown) => (error as Error).message
    );

    expect(message).toContain(`right from ${shown}`);
    expect(message).not.toContain('hunter2');
  });

  it('should not call a tree exactly as deep as the limit cut short', async () => {
    // twelve `node_modules` below the first is what is read; a thirteenth would not be
    onPath(manager('npm', { STUB_DEEP: '12' }));

    expect((await installExtension(pack(), { dir })).warnings).toBeUndefined();
  });
});

describe('--allow-scripts over a user’s own ignore-scripts', () => {
  const SCRIPT = { STUB_DEP: JSON.stringify({ scripts: { postinstall: 'node x.js' } }) };

  it('should turn scripts back on for npm, whatever the user’s configuration says', async () => {
    onPath(manager('npm', SCRIPT));
    await installExtension(pack(), { allowScripts: true, dir });

    expect(runs()[0]?.argv).toContain('--ignore-scripts');
    expect(runs()[1]?.argv).toContain('--ignore-scripts=false');
  });

  it('should name no package to npm 12, and allow every dependency’s script over the user’s own allow-scripts (SIG-1262)', async () => {
    onPath(manager('npm', SCRIPT));
    await installExtension(pack(), { allowScripts: true, dir });

    // npm 11.16 and later run a dependency's script only for a package `allow-scripts` names, and
    // refuse `--allow-scripts` on a project install, so what the opt-in passes is the flag that
    // bypasses the policy -- on the second install only, which is the one that is asked for
    expect(runs()[0]?.argv).not.toContain('--dangerously-allow-all-scripts');
    expect(runs()[1]?.argv).toContain('--dangerously-allow-all-scripts');
    expect(runs()[1]?.argv.some((arg) => arg.startsWith('--allow-scripts'))).toBe(false);
  });

  it.each(['pnpm', 'bun', 'yarn'])('should not pass npm’s bypass to %s', async (name) => {
    onPath(manager(name, SCRIPT));
    await installExtension(pack(), { allowScripts: true, dir });

    expect(runs()[1]?.argv).not.toContain('--dangerously-allow-all-scripts');
  });

  it('should turn them back on for pnpm, over a config.yaml and an environment that say not to', async () => {
    onPath(manager('pnpm', SCRIPT));
    await installExtension(pack(), { allowScripts: true, dir });

    expect(runs()[0]?.argv).not.toContain('--config.ignore-scripts=false');
    expect(runs()[1]?.argv).toContain('--config.ignore-scripts=false');
  });

  it('should give bun a bunfig.toml and an environment that say scripts are on, for the second install only', async () => {
    // the user's own, in the environment: every spelling bun reads must be replaced by ours
    onPath(manager('bun', { ...SCRIPT, NPM_CONFIG_IGNORE_SCRIPTS: 'true' }));
    vi.stubEnv('npm_config_ignore_scripts', 'true');

    const installed = await installExtension(pack(), { allowScripts: true, dir });

    expect(runs()).toHaveLength(2);
    // the first install is the user's environment untouched, and has no file of ours
    expect(runs()[0]?.bunfig).toBeNull();
    expect(runs()[0]?.scriptEnv.map(([, value]) => value)).toContain('true');
    // the second has one entry for the name, whatever the case, and it says false
    expect(runs()[1]?.bunfig).toBe('[install]\nignoreScripts = false\n');
    expect(runs()[1]?.scriptEnv).toHaveLength(1);
    expect(runs()[1]?.scriptEnv[0]?.[1]).toBe('false');
    // and the file is not part of what was installed
    expect(existsSync(join(installed.dir, 'bunfig.toml'))).toBe(false);
    expect(leftovers()).toEqual([]);
  });

  it('should take its own bunfig.toml away even when the second install fails', async () => {
    onPath(manager('bun', SCRIPT));

    const at = bare({ dependencies: { left: '1' } });

    await installDependencies(
      at,
      { dependencies: { left: '1' } },
      {
        allowScripts: true,
        onScripts: () => {
          // the stub fails from now on, which is the second install
          vi.stubEnv('STUB_EXIT', '3');
        },
      }
    ).catch(() => undefined);

    expect(runs()).toHaveLength(2);
    expect(runs()[1]?.bunfig).not.toBeNull();
    expect(existsSync(join(at, 'bunfig.toml'))).toBe(false);
  });

  it('should give yarn a .yarnrc and an environment that say scripts are on, for the second install only (SIG-1075)', async () => {
    // the user's own: Yarn 1 reads `yarn_ignore_scripts`, in any case, and not npm's
    onPath(manager('yarn', { ...SCRIPT, YARN_IGNORE_SCRIPTS: 'true' }));
    vi.stubEnv('yarn_ignore_scripts', 'true');

    const installed = await installExtension(pack(), { allowScripts: true, dir });

    expect(runs()).toHaveLength(2);
    // the first install is the user's environment untouched, and points at no file of ours
    expect(runs()[0]?.argv).not.toContain('--use-yarnrc');
    expect(runs()[0]?.yarnrc).toBeNull();
    expect(runs()[0]?.yarnEnv.map(([, value]) => value)).toContain('true');
    // the second is pointed at one that turns every spelling a .yarnrc has off, and its
    // environment has one entry for the name, whatever the case, and it says false
    expect(runs()[1]?.argv).toEqual([
      'install',
      '--production',
      '--no-lockfile',
      '--non-interactive',
      '--use-yarnrc',
      '.sigil-scripts-yarnrc',
    ]);
    expect(runs()[1]?.yarnrc).toBe(
      'ignore-scripts false\n--ignore-scripts false\n--install.ignore-scripts false\n'
    );
    expect(runs()[1]?.yarnEnv).toHaveLength(1);
    expect(runs()[1]?.yarnEnv[0]?.[1]).toBe('false');
    // and the file is not part of what was installed
    expect(existsSync(join(installed.dir, '.sigil-scripts-yarnrc'))).toBe(false);
    expect(leftovers()).toEqual([]);
  });

  it('should take its own .yarnrc away even when the second yarn install fails', async () => {
    onPath(manager('yarn', SCRIPT));

    const at = bare({ dependencies: { left: '1' } });

    await installDependencies(
      at,
      { dependencies: { left: '1' } },
      {
        allowScripts: true,
        onScripts: () => {
          vi.stubEnv('STUB_EXIT', '3');
        },
      }
    ).catch(() => undefined);

    expect(runs()).toHaveLength(2);
    expect(runs()[1]?.yarnrc).not.toBeNull();
    expect(existsSync(join(at, '.sigil-scripts-yarnrc'))).toBe(false);
  });

  it('should never ask yarn about its configuration, since it is overridden and not asked', async () => {
    onPath(manager('yarn', SCRIPT));

    await installExtension(pack(), { allowScripts: true, dir });

    expect(asked()).toEqual([]);
    expect(runs().map(({ argv }) => argv.includes('--ignore-scripts'))).toEqual([true, false]);
  });
});

describe('the log a stub manager writes (SIG-1285)', () => {
  // The stub's first act is to append its record, and `appendFileSync()` creates the file before it
  // writes, so a reader polling `runs()` can find the log there and empty, or holding the front of
  // a line. Two of the stub's runs at once made it a thing CI hit: `JSON.parse('')` threw
  // `Unexpected end of JSON input` out of a `waitFor()` and failed the test it was waiting in.
  it('should read no record from a log that is empty or whose last line is not all written', () => {
    writeFileSync(log, '');

    expect(runs()).toEqual([]);

    // the front of a line: no newline yet, so nothing is a record
    writeFileSync(log, '{"argv":["install"],"cw');

    expect(runs()).toEqual([]);

    // one whole record and the front of the next
    writeFileSync(log, '{"argv":["install"]}\n{"argv":["inst');

    expect(runs().map(({ argv }) => argv)).toEqual([['install']]);

    writeFileSync(log, '{"argv":["install"]}\n{"argv":["--version"]}\n');

    expect(everyRun().map(({ argv }) => argv)).toEqual([['install'], ['--version']]);
    expect(runs().map(({ argv }) => argv)).toEqual([['install']]);
    expect(versions()).toHaveLength(1);
  });
});

describe('progress while the dependencies install', () => {
  it('should draw a spinner on a terminal, and put the cursor back when it is done', async () => {
    onPath(manager('npm'));
    const at = bare();

    const { chunks, listeners, stream } = terminalStream();

    await installDependencies(at, { dependencies: { left: '1' } }, { progress: stream });

    const out = chunks.join('');

    // the guard the terminal put on the stream is taken off again
    expect(listeners.size).toBe(0);
    expect(out).toContain('Installing the package');
    expect(out).toContain(HIDE_CURSOR);
    expect(out.lastIndexOf(SHOW_CURSOR)).toBeGreaterThan(out.lastIndexOf(HIDE_CURSOR));
  });

  it('should draw nothing when the stream is not a terminal', async () => {
    onPath(manager('npm'));
    const at = bare();

    const { chunks, stream } = terminalStream(false);

    await installDependencies(at, { dependencies: { left: '1' } }, { progress: stream });

    expect(chunks).toEqual([]);
  });

  it('should draw nothing for a library call that did not ask for it', async () => {
    onPath(manager('npm'));

    // a terminal, as far as anything asking can tell: were it passed on, it would be drawn on
    const had = Object.getOwnPropertyDescriptor(process.stderr, 'isTTY');

    Object.defineProperty(process.stderr, 'isTTY', { configurable: true, value: true });

    const written: string[] = [];
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      written.push(String(chunk));

      return true;
    });

    try {
      await installExtension(pack(), { dir });
    } finally {
      write.mockRestore();

      if (had === undefined) {
        delete (process.stderr as { isTTY?: boolean }).isTTY;
      } else {
        Object.defineProperty(process.stderr, 'isTTY', had);
      }
    }

    expect(written).toEqual([]);
  });

  it('should take the spinner off the screen when the package manager fails', async () => {
    onPath(manager('npm', { STUB_EXIT: '1', STUB_SAY: 'npm error nope' }));
    const at = bare();

    const { chunks, stream } = terminalStream();

    await expect(
      installDependencies(at, { dependencies: { left: '1' } }, { progress: stream })
    ).rejects.toThrow(/npm error nope/);

    const out = chunks.join('');

    expect(out).toContain(HIDE_CURSOR);
    expect(out.lastIndexOf(SHOW_CURSOR)).toBeGreaterThan(out.lastIndexOf(HIDE_CURSOR));
    // what the manager said is in the error, and was never written next to the spinner
    expect(out).not.toContain('npm error nope');
  });

  it('should take the spinner off the screen when the package manager times out', async () => {
    onPath(manager('npm', { STUB_WAIT: join(box, 'never') }));
    const at = bare();

    const { chunks, stream } = terminalStream();

    await expect(
      installDependencies(at, { dependencies: { left: '1' } }, { progress: stream, timeout: 1000 })
    ).rejects.toThrow(/took longer/);

    const out = chunks.join('');

    expect(out.lastIndexOf(SHOW_CURSOR)).toBeGreaterThan(out.lastIndexOf(HIDE_CURSOR));
  });

  it.skipIf(process.platform === 'win32').each([
    ['succeeds', {}, 30_000],
    ['fails', { STUB_EXIT: '1' }, 30_000],
    ['times out', { STUB_WAIT: 'never' }, 500],
  ] as const)(
    'should take the Ctrl-Z listeners off again when the package manager %s',
    async (_how, env, timeout) => {
      // a listener for the signal is the default taken away, so one left behind is a process
      // that no longer stops for Ctrl-Z (SIG-1070)
      const count = (): number[] =>
        (['SIGTSTP', 'SIGCONT', 'SIGINT'] as const).map((signal) => process.listenerCount(signal));
      const before = count();

      onPath(
        manager('npm', {
          ...env,
          ...('STUB_WAIT' in env ? { STUB_WAIT: join(box, env.STUB_WAIT) } : {}),
        })
      );
      await installDependencies(bare(), { dependencies: { left: '1' } }, { timeout }).catch(
        () => undefined
      );

      expect(count()).toEqual(before);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should hold one listener for each signal however many installs are running, and none when the last has ended',
    async () => {
      // a listener for each install is how two of them took each other for a host (SIG-1078)
      const count = (): number[] =>
        (['SIGTSTP', 'SIGCONT', 'SIGINT', 'SIGTERM'] as const).map((signal) =>
          process.listenerCount(signal)
        );
      const before = count();
      const second = join(box, 'second');

      mkdirSync(second);
      writeFileSync(join(second, 'package.json'), '{"dependencies":{"left":"1"}}');
      onPath(manager('npm', { STUB_WAIT: join(box, 'release') }));

      const both = Promise.all(
        [bare(), second].map((at) =>
          installDependencies(at, { dependencies: { left: '1' } }, { timeout: 30_000 })
        )
      );

      try {
        // both are past their spawn once each manager has written its record
        expect(await waitFor(() => runs().length >= 2), 'both installs reached the manager').toBe(
          true
        );

        expect(runs()).toHaveLength(2);
        expect(count()).toEqual(before.map((n) => n + 1));
      } finally {
        // a failed assertion above must end both installs before the test does. Each has a 30 s
        // deadline, and one still running when a later test has made `process.platform` say
        // `win32` stops its manager with `taskkill` and writes where that test reads (SIG-1285)
        writeFileSync(join(box, 'release'), '');
        await both.catch(() => undefined);
      }

      await both;

      expect(count()).toEqual(before);
    },
    60_000
  );

  it('should leave nothing drawn over the line that names what is about to run', async () => {
    onPath(manager('npm', { STUB_DEP: JSON.stringify({ scripts: { postinstall: 'x' } }) }));
    const at = bare();

    const { chunks, stream } = terminalStream();
    let mark = -1;

    await installDependencies(
      at,
      { dependencies: { left: '1' } },
      { allowScripts: true, onScripts: () => (mark = chunks.length), progress: stream }
    );

    // the spinner was put away before the line, and a second one drawn after it
    const before = chunks.slice(0, mark).join('');
    const after = chunks.slice(mark).join('');

    expect(before.lastIndexOf(SHOW_CURSOR)).toBeGreaterThan(before.lastIndexOf(HIDE_CURSOR));
    expect(after).toContain('Running the dependencies');
  });
});

describe('the registry an install was given', () => {
  const ACME = 'https://acme.test/npm';

  it('should tell the package manager the registry that was named, in both spellings it is read by', async () => {
    onPath(manager('npm'));

    await installExtension(pack(), { dir, registry: ACME });

    expect(runs()[0]?.registry).toEqual({
      npm_config_registry: `${ACME}/`,
      pnpm_config_registry: `${ACME}/`,
    });
  });

  it('should pass on what `--registry` was given', async () => {
    onPath(manager('npm'));

    const ran = await runCommand({
      argv: ['extensions', 'install', pack(), '--registry', ACME],
      schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
    });

    expect(ran.code).toBe(0);
    expect(runs()[0]?.registry.npm_config_registry).toBe(`${ACME}/`);
  });

  it('should replace the registry the environment holds, whatever its name, and not leave two', async () => {
    onPath(manager('npm'));
    vi.stubEnv('npm_config_registry', 'https://env.test/lower');
    vi.stubEnv('NPM_CONFIG_REGISTRY', 'https://env.test/upper');
    vi.stubEnv('PNPM_CONFIG_REGISTRY', 'https://env.test/pnpm');
    // bun reads this one, and it beat the explicit registry while it was left in place
    vi.stubEnv('BUN_CONFIG_REGISTRY', 'https://env.test/bun');

    await installExtension(pack(), { dir, registry: ACME });

    // the case of what is left is the platform's: Windows has one variable per name
    expect(
      Object.entries(runs()[0]?.registry ?? {}).map(([key, value]) => [key.toLowerCase(), value])
    ).toEqual(
      expect.arrayContaining([
        ['npm_config_registry', `${ACME}/`],
        ['pnpm_config_registry', `${ACME}/`],
      ])
    );
    expect(Object.keys(runs()[0]?.registry ?? {})).toHaveLength(2);
  });

  it('should leave the environment alone when no registry was given, because the manager reads it', async () => {
    onPath(manager('npm'));
    vi.stubEnv('NPM_CONFIG_REGISTRY', undefined);
    vi.stubEnv('PNPM_CONFIG_REGISTRY', undefined);
    vi.stubEnv('npm_config_registry', 'https://env.test/lower');
    vi.stubEnv('pnpm_config_registry', 'https://env.test/pnpm');

    await installExtension(pack(), { dir });

    expect(runs()[0]?.registry).toEqual({
      npm_config_registry: 'https://env.test/lower',
      pnpm_config_registry: 'https://env.test/pnpm',
    });
  });

  it('should tell the second install, the one that runs the scripts, the same registry', async () => {
    onPath(manager('npm', { STUB_DEP: JSON.stringify({ scripts: { postinstall: 'x' } }) }));

    await installExtension(pack(), { allowScripts: true, dir, registry: ACME });

    expect(runs()).toHaveLength(2);
    expect(runs()[1]?.registry.npm_config_registry).toBe(`${ACME}/`);
  });

  it('should hand a path with a shell metacharacter in it over whole', async () => {
    onPath(manager('npm'));

    await installExtension(pack(), { dir, registry: 'https://acme.test/a&b;c' });

    expect(runs()[0]?.registry.npm_config_registry).toBe('https://acme.test/a&b;c/');
  });

  it('should refuse one that is not a registry before it runs the package manager', async () => {
    onPath(manager('npm'));

    await expect(
      installExtension(pack(), { dir, registry: 'http://acme.test/npm' })
    ).rejects.toThrow(/the registry option \(--registry\) is an http:\/\/ URL/);
    expect(runs()).toEqual([]);
    expect(leftovers()).toEqual([]);
  });

  it('should not read it for a package with no dependencies to install', async () => {
    onPath(manager('npm'));

    const none = join(box, 'none.tgz');

    writeFileSync(none, tgz(sigilPkg('none', '1.0.0')));

    await installExtension(none, { dir, registry: 'http://acme.test/npm' });

    expect(runs()).toEqual([]);
    expect(Object.keys(readRecords(dir))).toEqual(['none']);
  });
});

describe('the extensions install command', () => {
  it('should name the packages on stderr before running their scripts, with --allow-scripts', async () => {
    onPath(manager('npm', { STUB_DEP: JSON.stringify({ scripts: { postinstall: 'x' } }) }));

    const ran = await runCommand({
      argv: ['extensions', 'install', '--allow-scripts', pack()],
      schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
    });

    expect(ran.err).toBe('running install scripts (--allow-scripts): left@1.0.0\n');
    expect(ran.out).toMatch(/^Installed ext 1\.0\.0/);
    expect(runs().map(({ argv }) => argv.includes('--ignore-scripts'))).toEqual([true, false]);
  });

  it('should print what it will not run on stderr, and the answer on stdout', async () => {
    onPath(
      manager('npm', { STUB_DEP: JSON.stringify({ scripts: { install: 'node-gyp rebuild' } }) })
    );

    const ran = await runCommand({
      argv: ['extensions', 'install', pack()],
      schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
    });

    expect(ran.err).toBe(
      'warning: install scripts were not run, and this dependency declares one: left@1.0.0. The extension may not load. Install it again with --allow-scripts to run it.\n'
    );
    expect(ran.out).toMatch(/^Installed ext 1\.0\.0/);
    expect(ran.code).toBe(0);
  });
});

describe('installScripts()', () => {
  /** Writes `node_modules/<path>/package.json`. */
  function put(at: string, manifest: Manifest, extra: Record<string, string> = {}): void {
    mkdirSync(join(box, 'pkg', 'node_modules', at), { recursive: true });
    writeFileSync(join(box, 'pkg', 'node_modules', at, 'package.json'), JSON.stringify(manifest));

    for (const [name, text] of Object.entries(extra)) {
      writeFileSync(join(box, 'pkg', 'node_modules', at, name), text);
    }
  }

  it('should find the three script names, a binding.gyp, and a scoped package', () => {
    put('a', { name: 'a', scripts: { preinstall: 'x' }, version: '1.0.0' });
    put('b', { name: 'b', scripts: { install: 'x' }, version: '2.0.0' });
    put('c', { name: 'c', scripts: { postinstall: 'x' }, version: '3.0.0' });
    put('d', { name: 'd', version: '4.0.0' }, { 'binding.gyp': '{}' });
    put('@s/e', { name: '@s/e', scripts: { postinstall: 'x' } });
    put('f', { name: 'f', scripts: { test: 'x', prepare: 'x' }, version: '1.0.0' });

    expect(installScripts(join(box, 'pkg'))).toEqual([
      '@s/e',
      'a@1.0.0',
      'b@2.0.0',
      'c@3.0.0',
      'd@4.0.0',
    ]);
  });

  it('should look inside a nested node_modules, and inside pnpm’s store', () => {
    put('a/node_modules/deep', { name: 'deep', scripts: { install: 'x' }, version: '1.0.0' });
    put('.pnpm/p@1/node_modules/p', { name: 'p', scripts: { install: 'x' }, version: '1.0.0' });

    expect(installScripts(join(box, 'pkg'))).toEqual(['deep@1.0.0', 'p@1.0.0']);
  });

  it('should look inside bun’s isolated store, scoped packages included', () => {
    // the layout `bun install --linker isolated` writes, measured: the package is in
    // `.bun/<name>@<version>+<hash>/node_modules`, and the top level holds links to it
    put('.bun/p@1.0.0+abc/node_modules/p', {
      name: 'p',
      scripts: { install: 'x' },
      version: '1.0.0',
    });
    put('.bun/@s+q@2.0.0+def/node_modules/@s/q', {
      name: '@s/q',
      scripts: { postinstall: 'x' },
      version: '2.0.0',
    });
    put('.bun/ok@1.0.0+ghi/node_modules/ok', { name: 'ok', version: '1.0.0' });

    expect(installScripts(join(box, 'pkg'))).toEqual(['@s/q@2.0.0', 'p@1.0.0']);
  });

  it.skipIf(process.platform === 'win32')(
    'should not follow a link in a store, or a node_modules that is one',
    () => {
      // a package outside `node_modules` whose own `node_modules` holds one with a script
      put('../vendor/x/node_modules/m', { name: 'm', scripts: { install: 'x' }, version: '1.0.0' });
      mkdirSync(join(box, 'pkg', 'node_modules', '.bun'), { recursive: true });
      // a store entry that is a link, and a store entry whose node_modules is one
      symlinkSync(
        join(box, 'pkg', 'vendor', 'x'),
        join(box, 'pkg', 'node_modules', '.bun', 'linked@1')
      );
      mkdirSync(join(box, 'pkg', 'node_modules', '.bun', 'p@1'));
      symlinkSync(
        join(box, 'pkg', 'vendor', 'x', 'node_modules'),
        join(box, 'pkg', 'node_modules', '.bun', 'p@1', 'node_modules')
      );

      expect(installScripts(join(box, 'pkg'))).toEqual([]);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should read a package once, however many links lead to it',
    () => {
      put('.pnpm/p@1/node_modules/p', { name: 'p', scripts: { install: 'x' }, version: '1.0.0' });
      symlinkSync(
        join(box, 'pkg', 'node_modules', '.pnpm', 'p@1', 'node_modules', 'p'),
        join(box, 'pkg', 'node_modules', 'p')
      );

      expect(installScripts(join(box, 'pkg'))).toEqual(['p@1.0.0']);
    }
  );

  it('should be empty when there is no node_modules', () => {
    mkdirSync(join(box, 'pkg'));

    expect(installScripts(join(box, 'pkg'))).toEqual([]);
  });
});

describe('the real npm', () => {
  const npm = whichSync('npm');

  it.skipIf(npm === undefined)(
    'should install a dependency the package carries as a tarball, offline, into its own node_modules',
    async () => {
      const left = tgz([
        {
          data: JSON.stringify({
            name: 'left',
            scripts: { postinstall: 'node x.js' },
            version: '1.2.3',
          }),
          path: 'package/package.json',
        },
        { data: 'module.exports = 1;\n', path: 'package/index.js' },
      ]);

      // npm's cache and configuration are this test's, and nothing is asked of a registry
      const scratch = join(box, 'npm');

      mkdirSync(scratch);
      writeFileSync(join(scratch, 'userrc'), '');
      writeFileSync(join(scratch, 'globalrc'), '');
      vi.stubEnv('npm_config_cache', join(scratch, 'cache'));
      vi.stubEnv('npm_config_userconfig', join(scratch, 'userrc'));
      vi.stubEnv('npm_config_globalconfig', join(scratch, 'globalrc'));
      vi.stubEnv('npm_config_offline', 'true');
      vi.stubEnv('npm_config_update_notifier', 'false');

      const installed = await installExtension(
        pack({ dependencies: { left: 'file:./vendor/left-1.2.3.tgz' } }, [
          { data: left, path: 'package/vendor/left-1.2.3.tgz' },
        ]),
        { dir }
      );

      expect(
        JSON.parse(
          readFileSync(join(installed.dir, 'node_modules', 'left', 'package.json'), 'utf-8')
        ).version
      ).toBe('1.2.3');
      // the script was not run, and the extension is told so
      expect(installed.warnings?.[0]).toMatch(/left@1\.2\.3/);
      expect(existsSync(join(installed.dir, 'package-lock.json'))).toBe(false);
      expect(leftovers()).toEqual([]);
    },
    60_000
  );
});

/** An extension that carries a dependency whose `postinstall` writes a file, and what it was run with. */
function scripted(): string {
  const left = tgz([
    {
      data: JSON.stringify({
        name: 'left',
        scripts: { postinstall: 'node x.js' },
        version: '1.2.3',
      }),
      path: 'package/package.json',
    },
    { data: "require('node:fs').writeFileSync('ran', 'yes');\n", path: 'package/x.js' },
  ]);

  return pack({ dependencies: { left: 'file:./vendor/left-1.2.3.tgz' } }, [
    { data: left, path: 'package/vendor/left-1.2.3.tgz' },
  ]);
}

/** Whether the dependency's script ran, wherever the manager put the package. */
function scriptRan(installed: string): boolean {
  const at = (path: string): boolean =>
    existsSync(join(installed, 'node_modules', ...path.split('/')));

  return at('left/ran') || at(`.pnpm/left@file+vendor+left-1.2.3.tgz/node_modules/left/ran`);
}

/** A temporary directory for the yarn that is asked its version, removed with the file's others. */
let yarnTempDir: string | undefined;
function yarnTemp(): string {
  return (yarnTempDir ??= tempDir('sigil-ext-deps-yarn-'));
}

/** Whether this is Yarn 1, which the installer accepts: a Berry on `PATH` is refused, and is not what is measured. */
function classicYarn(path: string | undefined): boolean {
  return (
    path !== undefined &&
    String(
      // its bundled v8-compile-cache writes a directory into the temporary one and leaves it, and
      // this runs while the file is collected, before any test has stubbed TMPDIR
      spawnSync(path, ['--version'], {
        encoding: 'utf-8',
        env: { ...process.env, TMPDIR: yarnTemp(), TEMP: yarnTemp(), TMP: yarnTemp() },
        timeout: 30_000,
      }).stdout
    ).startsWith('1.')
  );
}

describe('the real package managers, with the scripts opted into', () => {
  /** What every real manager is given of its own, so nothing reaches the machine's. */
  function isolate(name: string): void {
    const scratch = join(box, 'real');

    mkdirSync(scratch, { recursive: true });
    // the user's own configuration says never, in every place each manager reads it (measured:
    // npm and bun read the user `.npmrc` and the environment, bun a `.bunfig.toml` under
    // `XDG_CONFIG_HOME`, pnpm 12 a `pnpm/config.yaml` there and `pnpm_config_ignore_scripts`
    // and not `.npmrc`) -- and the opt-in is the more specific thing
    const config = join(scratch, 'xdg-config');

    mkdirSync(join(config, 'pnpm'), { recursive: true });
    // and, for npm, its own install-script policy (SIG-1262): npm 11.16 and later read an
    // `allow-scripts` list that names nothing the extension depends on, and `strict-allow-scripts`
    // fails an install over any script that list does not cover. Earlier npm warns of both as unknown
    writeFileSync(
      join(scratch, 'userrc'),
      `ignore-scripts=true\n${name === 'npm' ? 'allow-scripts=not-left\nstrict-allow-scripts=true\n' : ''}`
    );
    writeFileSync(join(scratch, 'globalrc'), '');
    writeFileSync(join(config, '.bunfig.toml'), '[install]\nignoreScripts = true\n');
    writeFileSync(join(config, 'pnpm', 'config.yaml'), 'ignoreScripts: true\n');
    vi.stubEnv('XDG_CONFIG_HOME', config);
    vi.stubEnv('npm_config_ignore_scripts', 'true');
    vi.stubEnv('pnpm_config_ignore_scripts', 'true');
    vi.stubEnv('npm_config_cache', join(scratch, 'cache'));
    vi.stubEnv('npm_config_userconfig', join(scratch, 'userrc'));
    vi.stubEnv('npm_config_globalconfig', join(scratch, 'globalrc'));
    vi.stubEnv('npm_config_offline', 'true');
    vi.stubEnv('npm_config_update_notifier', 'false');
    vi.stubEnv('npm_config_store_dir', join(scratch, 'pnpm-store'));
    vi.stubEnv('BUN_INSTALL_CACHE_DIR', join(scratch, 'bun-cache'));
    vi.stubEnv('XDG_CACHE_HOME', join(scratch, 'xdg-cache'));
    vi.stubEnv('XDG_DATA_HOME', join(scratch, 'xdg-data'));
    vi.stubEnv('XDG_STATE_HOME', join(scratch, 'xdg-state'));

    if (name === 'yarn') {
      // Yarn 1 reads `ignore-scripts` from a `.yarnrc` in the home directory -- in each of the three
      // spellings -- and from `yarn_ignore_scripts`, and from nothing npm reads (measured, SIG-1075)
      const home = join(scratch, 'home');

      mkdirSync(home, { recursive: true });
      writeFileSync(
        join(home, '.yarnrc'),
        'ignore-scripts true\n--ignore-scripts true\n--install.ignore-scripts true\n'
      );
      vi.stubEnv('HOME', home);
      vi.stubEnv('yarn_ignore_scripts', 'true');
      vi.stubEnv('YARN_CACHE_FOLDER', join(scratch, 'yarn-cache'));
      // Yarn 1 writes a `yarn--<time>-<n>` directory of shims and its bundled v8-compile-cache a
      // `v8-compile-cache-<uid>` into the temporary directory and leaves both, which is what
      // `pnpm test:leaks` found on ubuntu: so it is handed one inside the box, removed with it
      const temp = join(scratch, 'tmp');

      mkdirSync(temp, { recursive: true });
      vi.stubEnv('TMPDIR', temp);
      vi.stubEnv('TMP', temp);
      vi.stubEnv('TEMP', temp);
    }
  }

  // a shell script stands in front of each, and a script is run by `sh`
  for (const name of ['npm', 'pnpm', 'bun', 'yarn']) {
    it.skipIf(
      process.platform === 'win32' ||
        whichSync(name) === undefined ||
        (name === 'yarn' && !classicYarn(whichSync(name)))
    )(
      `should run a dependency’s install script with ${name} only when asked to`,
      async () => {
        const real = whichSync(name)!;

        isolate(name);
        // the manager is the first on `PATH` in its own order, so the others are taken off it:
        // this directory holds only the one being tried, then node and what a script needs
        const only = join(box, 'only');

        mkdirSync(only, { recursive: true });
        writeExecutable(join(only, name), `#!/bin/sh\nexec "${real}" "$@"\n`);
        // node's own directory holds npm and pnpm beside it, so it is not put on `PATH`: a shim of
        // it is, and `sh` and the rest of what a script needs are the system's
        writeExecutable(join(only, 'node'), `#!/bin/sh\nexec "${process.execPath}" "$@"\n`);
        vi.stubEnv('PATH', [only, '/usr/bin', '/bin'].join(delimiter));

        const asked = await installExtension(scripted(), { allowScripts: true, dir });

        expect(scriptRan(asked.dir), `${name} ran the script when asked`).toBe(true);
        expect(asked.warnings).toBeUndefined();

        const refused = await installExtension(scripted(), { dir, force: true, name: 'other' });

        expect(scriptRan(refused.dir), `${name} ran it unasked`).toBe(false);
        expect(refused.warnings?.[0]).toMatch(/left@1\.2\.3/);
      },
      REAL_MANAGER_TIMEOUT
    );
  }
});

describe('the budget of the real package managers (SIG-1216)', () => {
  it('should stay 90 s, fifty times the slowest case measured, until a measurement says otherwise', () => {
    // a figure is changed by editing `REAL_MANAGER_SLOWEST` and writing down what was measured, and
    // this is what makes that a decision: the product moves and the number here has to with it
    expect(REAL_MANAGER_TIMEOUT).toBe(90_000);
    expect(REAL_MANAGER_TIMEOUT / REAL_MANAGER_SLOWEST).toBe(50);
  });
});

describe('the real bun', () => {
  const bun = whichSync('bun');

  it.skipIf(bun === undefined || process.platform === 'win32')(
    'should have its isolated store read for the install scripts it did not run',
    () => {
      // the layout the scan was written for is the one bun writes, which is the only way to
      // know it is: `--linker isolated` is what a user's own bunfig.toml can ask for, and
      // the package's own is deleted. Two tarballs the package carries, offline
      const app = join(box, 'app');
      const file = (name: string): string => `${name.replace('@', '').replace('/', '-')}.tgz`;
      const packages: [string, Record<string, string>, string][] = [
        ['@sc/left', { postinstall: 'node x.js' }, '1.2.3'],
        ['right', { install: 'node-gyp rebuild' }, '2.0.0'],
        ['quiet', { test: 'node --test' }, '3.0.0'],
      ];

      mkdirSync(join(app, 'vendor'), { recursive: true });

      for (const [name, scripts, version] of packages) {
        writeFileSync(
          join(app, 'vendor', file(name)),
          tgz([{ data: JSON.stringify({ name, scripts, version }), path: 'package/package.json' }])
        );
      }

      writeFileSync(
        join(app, 'package.json'),
        JSON.stringify({
          dependencies: Object.fromEntries(
            packages.map(([name]) => [name, `file:./vendor/${file(name)}`])
          ),
          name: 'app',
          version: '1.0.0',
        })
      );

      const installed = spawnSync(
        bun!,
        ['install', '--production', '--ignore-scripts', '--no-save', '--linker', 'isolated'],
        {
          cwd: app,
          encoding: 'utf-8',
          timeout: 50_000,
          env: {
            ...process.env,
            BUN_INSTALL_CACHE_DIR: join(box, 'bun-cache'),
            XDG_CACHE_HOME: join(box, 'xdg-cache'),
          },
        }
      );

      expect(installed.status, installed.stderr).toBe(0);
      // the packages are in the store, and the top level is links to it
      expect(existsSync(join(app, 'node_modules', '.bun'))).toBe(true);
      expect(installScripts(app)).toEqual(['@sc/left@1.2.3', 'right@2.0.0']);
    },
    60_000
  );

  // on CI a missing bun or git fails rather than skips, as `bunPty()` does for the pty tests
  // (SIG-865): a gate that only skips is how this went quiet before
  const realGit = whichSync('git');

  it.skipIf((bun === undefined || realGit === undefined) && process.env.CI === undefined)(
    'should stop a real bun that takes too long, and the git it started, and say so',
    async () => {
      // a real manager, a program of its own that is started with no shell: on Windows that
      // is `taskkill /T /F` against something that is not a stand-in (SIG-1071). Its
      // dependency is a git repository on a server that accepts the connection and never
      // answers, so bun starts `git clone` and waits on it for ever, which is a tree of
      // three real programs. It is a copy of bun in the box, so that a path says which
      // process is this test's and no other bun on the machine is looked at
      expect(bun, 'no bun on PATH').toBeDefined();
      expect(realGit, 'no git on PATH').toBeDefined();

      // every step is out of this one budget, which ends before the test's own timeout, so that
      // what runs out first fails with its name (SIG-1128). The steps are `stopRealBun()`'s, which
      // the stand-in tests below run with a listing that hangs and an install that does not
      // start bun (SIG-1149)
      await stopRealBun({
        bun: bun!,
        git: realGit!,
        install: (at, manifest, timeout) => installDependencies(at, manifest, { timeout }),
        spent: budgetOf(BUDGET),
        // a Windows runner starts bun, then git, then reads the process table with
        // another bun, and the tree has to be read before the stop
        timeout: process.platform === 'win32' ? INSTALL_WINDOWS : 8000,
      });
    },
    TEST_TIMEOUT
  );
});

/**
 * What `taskkill /T /F` printed, and its exit code, over a tree it ended or did not (SIG-1100).
 *
 * Windows ends the tree with `taskkill`, and two real runs said "something it started did not
 * end" 0.8 s after the stop with, as far as the test could tell, every process in the tree gone:
 * `taskkill` exits non-zero for a child that ended while it walked the tree. The real one cannot
 * be run off Windows, so the process is told it is on it for the length of the stop and the
 * `taskkill` it finds under `SystemRoot` is a program of this test's that ends what it says it
 * ended, prints what it is told to print, and exits as it is told to. The manager is a real
 * process in a real group, which is where it is when the platform really is what it says.
 */
describe.skipIf(process.platform === 'win32')('the stop of a tree on Windows', () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform')!;

  afterEach(() => {
    Object.defineProperty(process, 'platform', real);
  });

  /** The `taskkill` stand-in: it ends what the mode says, and prints what the mode says. */
  const TASKKILL = `
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const pids = process.env.STUB_PIDS;
const read = (name) => Number(readFileSync(join(pids, name), 'utf8'));
const manager = read('manager');
const grandchild = read('grandchild');
const nobody = 2000000000;
const parent = process.env.TASKKILL_PARENT;
const end = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch {} };
const say = (text) => process.stdout.write(text.replaceAll('{m}', manager).replaceAll('{g}', grandchild).replaceAll('{n}', nobody).replaceAll('{p}', parent) + '\\n');
const mode = process.env.TASKKILL_MODE;
// the exit the real one used: 128 and 255 are both observed over the same walk (SIG-1100, SIG-1123)
const code = Number(process.env.TASKKILL_EXIT || 128);
writeFileSync(join(pids, 'taskkill-argv'), process.argv.slice(2).join(' '));
if (mode !== 'survivor' && mode !== 'flooded') end(grandchild);
end(manager);
// the manager closes before this has said anything, as it can: the install waits for it
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
if (mode === 'raced') {
  say('SUCCESS: The process with PID {g} (child process of PID {m}) has been terminated.');
  say('ERROR: The process with PID {n} (child process of PID {g}) could not be terminated.');
  say('Reason: There is no running instance of the task.');
  say('SUCCESS: The process with PID {m} (child process of PID {p}) has been terminated.');
  process.exit(code);
}
if (mode === 'killed') {
  // the walk was cut short before it had said the rest: every number it named is gone, and it
  // is not an answer
  say('SUCCESS: The process with PID {g} (child process of PID {m}) has been terminated.');
  process.kill(process.pid, 'SIGKILL');
}
if (mode === 'localized') {
  say('ERREUR : impossible d arreter le processus de PID {n} (processus enfant du PID {g}).');
  say('Raison : aucune instance de la tache en cours.');
  say('REUSSITE : le processus de PID {g} (processus enfant du PID {m}) a ete arrete.');
  say('REUSSITE : le processus de PID {m} (processus enfant du PID {p}) a ete arrete.');
  process.exit(code);
}
if (mode === 'survivor') {
  say('SUCCESS: The process with PID {m} (child process of PID {p}) has been terminated.');
  say('ERROR: The process with PID {g} (child process of PID {m}) could not be terminated.');
  say('Reason: Access is survivor.');
  process.exit(code);
}
if (mode === 'invalid') {
  // a refusal of the command line: it walked nothing, and names no process
  say('ERROR: Invalid argument/option - something.');
  process.exit(1);
}
if (mode === 'root-only') {
  say('ERROR: The process "{m}" not found.');
  process.exit(code);
}
if (mode === 'flooded') {
  // more than the install keeps, every line of it about a process that is gone, and the one
  // that is not said after the cut
  for (let i = 0; i < 400; i++) say('SUCCESS: The process with PID {n} (child process of PID {m}) has been terminated.');
  say('ERROR: The process with PID {g} (child process of PID {m}) could not be terminated.');
  say('Reason: Access is denied.');
  // not process.exit(), which drops what is still queued once the pipe is full: on Ubuntu's CI
  // the survivor's line never arrived, and what did was too short to have been cut
  process.exitCode = code;
}
`;

  /**
   * Installs with a manager that holds a child and never finishes, and stops it at the timeout
   * with the `taskkill` that `mode` names, or with none for `undefined`: a Windows that has no
   * `taskkill` where it is looked for.
   *
   * `escapes` puts the child in a group of its own, holding the manager's pipes, which is a
   * survivor as Windows has one: nothing the stop sends reaches it, so `close` never comes.
   * `exit` is what the stand-in exits with where the mode does not say.
   */
  async function stopped(
    mode: string | undefined,
    escapes = false,
    exit = 128
  ): Promise<{
    argv: string | undefined;
    error: Error;
    grandchild: number;
    leader: number;
  }> {
    const pids = join(box, 'pids');
    const child = join(box, 'child.cjs');
    const root = join(box, 'windows');
    const script = join(box, 'taskkill.cjs');

    mkdirSync(pids);
    mkdirSync(join(root, 'System32'), { recursive: true });
    writeFileSync(child, CHILD);
    writeFileSync(script, TASKKILL);

    if (mode !== undefined) {
      writeExecutable(
        join(root, 'System32', 'taskkill.exe'),
        `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`
      );
    }

    onPath(
      manager('npm', {
        STUB_CHILD: child,
        STUB_CHILD_ESCAPES: escapes ? '1' : '',
        STUB_PIDS: pids,
        STUB_WAIT: join(box, 'never'),
        SystemRoot: root,
        TASKKILL_EXIT: String(exit),
        TASKKILL_MODE: mode ?? '',
        // what the manager's own line names as its parent, which is this process
        TASKKILL_PARENT: String(process.pid),
      })
    );
    mkdirSync(join(box, 'slow'));
    writeFileSync(join(box, 'slow', 'package.json'), '{}');

    // the deadline is parked until both pids exist and the platform has been flipped, so a
    // slow start is not a stop that ran on the real platform before taskkill was asked (SIG-1198)
    const timeout = 4000;
    const held = holdDeadline(timeout);
    let why: string | undefined;

    try {
      const installing = installDependencies(
        join(box, 'slow'),
        { dependencies: { left: '1' } },
        { timeout }
      ).then(
        () => new Error('the install finished'),
        (error: Error) => {
          why = error.message;

          return error;
        }
      );
      const grandchild = await pidOf(pids, 'grandchild', () => why);
      const leader = await pidOf(pids, 'manager', () => why);

      // from here until the stop it is Windows, and what the install does about it is read
      Object.defineProperty(process, 'platform', { ...real, value: 'win32' });
      held.release();

      const error = await installing;
      const at = join(pids, 'taskkill-argv');

      return {
        argv: existsSync(at) ? readFileSync(at, 'utf-8') : undefined,
        error,
        grandchild,
        leader,
      };
    } finally {
      // put back on every way out, a `release()` that throws included, and not only after the
      // install: the `afterEach` does it too, but only once this test is over
      Object.defineProperty(process, 'platform', real);
      held.restore();
    }
  }

  it.each([
    ['raced', 128],
    ['localized', 128],
    ['raced', 255],
    ['localized', 255],
    // whatever the exit: it is the processes that say whether the tree is there (SIG-1123)
    ['raced', 1],
  ])(
    'should not say something did not end when taskkill exits non-zero over a tree that is gone (%s, exit %i)',
    async (mode, exit) => {
      // a child that ended while the tree was walked is a `taskkill` that exits non-zero, and
      // the tree is gone: 128 was the two Windows runs of SIG-1100, and 255 the one of SIG-1123
      // (`ERROR: ... There is no running instance of the task.` and `SUCCESS` for the rest)
      const { argv, error, grandchild, leader } = await stopped(mode, false, exit);

      expect(argv, 'taskkill was never run').toBe(`/pid ${leader} /T /F`);
      expect(error.message).toMatch(
        /^npm took longer than 4 seconds to install the package's dependencies and was stopped\.(?!.*did not end)/s
      );
      await expectGone(leader, 'the manager');
      await expectGone(grandchild, "the manager's child");
    },
    60_000
  );

  it.each([
    [
      'a process taskkill named that is still running',
      'survivor',
      128,
      (grandchild: number) => `${grandchild} still running`,
    ],
    [
      'a process taskkill named that is still running, under the exit of SIG-1123',
      'survivor',
      255,
      (grandchild: number) => `${grandchild} still running`,
    ],
    ['a refused command line, which names nobody', 'invalid', 1, () => 'taskkill /T /F exited 1'],
    [
      'a tree that names nothing but the manager',
      'root-only',
      128,
      () => 'taskkill /T /F exited 128',
    ],
    [
      'a tree that names nothing but the manager, under the exit of SIG-1123',
      'root-only',
      255,
      () => 'taskkill /T /F exited 255',
    ],
    [
      'an answer too long to read whole, whose survivor is past the cut',
      'flooded',
      255,
      () => '(cut at 16 KiB)',
    ],
    [
      'a taskkill that was killed before it finished, whatever it had named',
      'killed',
      128,
      () => 'taskkill /T /F exited SIGKILL',
    ],
    ['a taskkill that cannot be started', undefined, 128, () => 'taskkill could not be run'],
  ])(
    'should say something did not end, with what taskkill said, for %s',
    async (_kind, mode, exit, shown) => {
      const { argv, error, grandchild } = await stopped(mode, false, exit);

      expect(argv === undefined, `taskkill ran: ${argv}`).toBe(mode === undefined);
      expect(error.message).toMatch(
        /^npm took longer than 4 seconds to install the package's dependencies and was stopped, but something it started did not end\./
      );
      expect(error.message).toContain(shown(grandchild));
      expect(error.message).toMatch(/Nothing was installed\.$/);

      if (mode === 'killed') {
        // the case is only a test of the guard if it had named a process before it was killed
        expect(error.message).toContain('has been terminated');
      }
    },
    60_000
  );

  it('should say what taskkill said when a survivor still holds the output ten seconds on', async () => {
    // `close` never comes for a process that holds the pipes, so `giveUp` is what reports
    // it, and it is the survivor this answer is for
    const { error, grandchild } = await stopped('survivor', true);

    try {
      expect(error.message).toMatch(
        /^npm took longer than 4 seconds to install the package's dependencies and was stopped, but something it started did not end\./
      );
      expect(error.message).toContain('its output was still open ten seconds after it was stopped');
      expect(error.message).toContain(`${grandchild} still running`);
      expect(error.message).toContain('taskkill /T /F exited 128');
    } finally {
      try {
        process.kill(grandchild, 'SIGKILL');
      } catch {}
    }
  }, 60_000);
});

describe('a package manager started the way the installer starts one', () => {
  // Bun's `terminal` is the pty, because nothing in node opens one (see `bun-pty.ts`)
  const { available, bun, skip } = bunPty(whichSync('bun'));

  it.skipIf(skip)(
    'should have no controlling terminal, though the process that installs has one',
    async () => {
      // a git dependency's `ssh` reads a passphrase through `/dev/tty`, so what a manager
      // can ask of the terminal is what such a key can ask (SIG-1063, measured on macOS;
      // this is the same read on every platform with a pty, which is Linux's CI too). The
      // host runs on a pty as its own session's terminal and says it can open `/dev/tty`,
      // which is what makes the manager's answer mean something
      expect(available, 'no bun here, so a pty cannot be opened').toBe(true);

      const out = join(box, 'tty');
      const outside = join(box, 'host-tty');
      const script = join(box, 'host.mjs');
      const harness = join(box, 'pty.mjs');
      const built = pathToFileURL(
        join(import.meta.dirname, '..', '..', '..', 'dist', 'extensions', 'install.mjs')
      ).href;

      writeFileSync(
        script,
        `import { closeSync, openSync, writeFileSync } from 'node:fs';
let own = 'opened';
try { closeSync(openSync('/dev/tty', 'r+')); } catch (error) { own = error.code; }
writeFileSync(${JSON.stringify(outside)}, own);
import { installExtension } from ${JSON.stringify(built)};
await installExtension(${JSON.stringify(pack())}, { dir: ${JSON.stringify(dir)} });
`
      );
      writeFileSync(
        harness,
        `const child = Bun.spawn([process.argv[2], process.argv[3]], {
  cwd: process.argv[4],
  terminal: { cols: 80, rows: 24, data() {} },
});
const code = await child.exited;
child.terminal.close();
process.exit(code);
`
      );
      onPath(manager('npm', { STUB_TTY: out }));

      const ended = spawnSync(bun!, [harness, process.execPath, script, box], {
        encoding: 'utf-8',
        env: process.env,
        timeout: 50_000,
      });

      expect(ended.status, `${ended.stdout}${ended.stderr}`).toBe(0);
      expect(readFileSync(outside, 'utf-8'), 'the host opens /dev/tty').toBe('opened');
      // no controlling terminal, so ssh cannot ask for a passphrase
      expect(readFileSync(out, 'utf-8'), 'the manager opens /dev/tty').toBe('ENXIO');
    },
    60_000
  );
});

describe('the process tree a test reads from the table', () => {
  /** A listing that is a node program, which is what a stand-in is on every platform. */
  const standIn = (script: string): Listing => ({
    args: ['-e', script],
    program: process.execPath,
    windows: false,
  });

  describe('reading the table (SIG-1126)', () => {
    it('should kill a listing that never answers, and say which and after how long', async () => {
      const pids = join(box, 'pids');

      mkdirSync(pids);

      // it writes its pid, so that it can be asked about afterwards, and then it answers nothing
      // for far longer than the deadline: a hung PowerShell, which would otherwise be waited on
      // until the test's own timeout
      const started = Date.now();
      const reading = processes(
        standIn(
          `require('fs').writeFileSync(${JSON.stringify(join(pids, 'listing'))}, String(process.pid)); setTimeout(() => {}, 10000)`
        ),
        2500
      );
      const failed = reading.then(
        () => undefined,
        (error: Error) => error
      );
      let over = false;

      void failed.then(() => (over = true));

      // a node that took longer than the deadline to start was killed before it wrote anything
      const pid = await pidOf(pids, 'listing', () =>
        over
          ? 'it was killed before it started, so the machine is too loaded for the deadline'
          : undefined
      );
      const error = await failed;

      // the stand-in would sleep for 10 s: the kill is what ended it, and so soon
      expect(Date.now() - started).toBeLessThan(8000);
      expect(error?.message).toMatch(/listing the process table/);
      expect(error?.message).toMatch(/timed out after 2500 ms/);
      expect(error?.message).toContain(basename(process.execPath));

      // killed, and not left running until it ends of its own accord
      await waitFor(() => !running(pid));

      expect(running(pid), 'the listing that timed out is gone').toBe(false);
    }, 60_000);

    it('should read a listing that answers after a while, inside the deadline', async () => {
      const table = await processes(
        standIn(`setTimeout(() => console.log('4 1 sh -c x'), 150)`),
        10_000
      );

      expect(table).toEqual([{ command: 'sh -c x', name: '', pid: 4, ppid: 1, started: 0 }]);
    });

    it(
      'should read this process out of the real table',
      async () => {
        const table = await processes();
        const own = table.find((one) => one.pid === process.pid);

        expect(own).toBeDefined();

        if (process.platform === 'win32') {
          // a row says what the rest of the test reads: the name, the path it was started as and when
          // it was created, which is what tells a pid that was given out again from the process
          // that was asked about, and none of them is something `kernel32` hands over for nothing
          const name = basename(process.execPath).toLowerCase();

          expect(own?.name.toLowerCase()).toBe(name);
          expect(own?.command.toLowerCase().endsWith(name), own?.command).toBe(true);
          expect(own?.started).toBeGreaterThan(0);
          expect(own?.ppid).toBeGreaterThan(0);
        }
        // the test's own timeout is above the listing's deadline, or the deadline is not what fails
      },
      LISTING_DEADLINE + 20_000
    );
  });

  describe('a listing that says nothing (SIG-1213)', () => {
    /**
     * A listing that is a node program which says nothing when it is the first attempt, and answers
     * when it is any other: `LISTING_ATTEMPT` is what `readTable()` gives each, and it writes its
     * pid so that the one that stalled can be asked about.
     */
    const stallsOnce = (pids: string): Listing =>
      standIn(
        `const fs = require('fs'); const n = process.env.LISTING_ATTEMPT; fs.writeFileSync(${JSON.stringify(join(pids, 'attempt-'))} + n, String(process.pid)); if (n === '1') setTimeout(() => {}, 20000); else console.log('4 1 sh -c x')`
      );

    it('should end a listing that says nothing, read the table with a second, and say it took two', async () => {
      const pids = join(box, 'pids');

      mkdirSync(pids);

      // a window that a node started under load is inside, so that the second is not ended for being slow
      const read = await readTable(stallsOnce(pids), 30_000, 3000, 3);
      const first = Number(readFileSync(join(pids, 'attempt-1'), 'utf-8'));

      expect(read.table).toEqual([{ command: 'sh -c x', name: '', pid: 4, ppid: 1, started: 0 }]);
      expect(read.attempts).toBe(2);
      // ended, and not left to run for the 20 s it would have
      await waitFor(() => !running(first));

      expect(running(first), 'the listing that said nothing is gone').toBe(false);
    }, 60_000);

    it('should fail saying how long every attempt said nothing, when none of them answers', async () => {
      const error = await readTable(standIn('setTimeout(() => {}, 20000)'), 30_000, 1500, 2).then(
        () => undefined,
        (failed: Error) => failed
      );

      expect(error?.message).toMatch(
        /^listing the process table with \S+ said nothing for 1500 ms, 2 times, and each was ended$/
      );
    }, 30_000);

    it('should name the attempts in a failure at the deadline, when the first said nothing', async () => {
      // every attempt hangs, and the deadline comes before the third would be ended: 1.5 s each,
      // and the end of a kill is at once, so the third is begun and the deadline ends it
      const error = await readTable(standIn('setTimeout(() => {}, 20000)'), 3500, 1500, 3).then(
        () => undefined,
        (failed: Error) => failed
      );

      expect(error?.message).toMatch(
        /timed out after 3500 ms and was killed; \d+ were started, and every one before the last said nothing for 1500 ms and was ended$/
      );
    }, 30_000);

    it('should not end a listing that has begun to answer, however long it takes to finish', async () => {
      const read = await readTable(
        standIn(`console.log('4 1 sh -c x'); setTimeout(() => {}, 6000)`),
        30_000,
        4000,
        2
      );

      // the window is for saying something and not for finishing, so this was never started again
      expect(read.attempts).toBe(1);
      expect(read.table).toHaveLength(1);
    }, 30_000);

    it("should leave the listing's own row out of the table (SIG-1166)", async () => {
      // a listing is a process of the table it prints, and Bun's is named `bun.exe` as the bun a test
      // started is, so a row that is the listing itself is not one that anybody asked for
      const read = await readTable(
        standIn(`console.log(process.pid + ' 1 sh -c x'); console.log('4 1 sh -c y')`),
        30_000,
        10_000,
        2
      );

      expect(read.table.map((one) => one.pid)).toEqual([4]);
    }, 30_000);

    // the real thing, which only a Windows runner can say anything about: the first listing
    // sleeps before it reads the table, as a hung one does, and the second reads it. Each listing
    // has a window of its own. Bun's is the tests' 10 s, thirty times the slowest Bun read
    // measured. PowerShell's second attempt is a **cold** WMI read: every other read in this file
    // goes through Bun, so nothing earlier in the job has warmed it, and the first attempt sleeps
    // before it asks. Cold first reads were measured at 3.3 to 10.2 s here and 17.2 s once
    // (SIG-1127), so it has 25 s, and a deadline and a timeout to hold two such windows
    it.skipIf(process.platform !== 'win32').each([
      ['the listing the tests use', () => systemListing(), 10_000],
      ['PowerShell', () => powershellListing(), 25_000],
    ])(
      'should end %s when it says nothing and read the table with a second',
      async (_, listing, window) => {
        vi.stubEnv('LISTING_STALL', '1');

        const read = await readTable(listing(), 75_000, window, 2);

        expect(read.attempts).toBe(2);
        expect(read.table.some((one) => one.pid === process.pid)).toBe(true);
      },
      90_000
    );
  });

  describe('one budget for the real-bun test (SIG-1128)', () => {
    const children: ChildProcess[] = [];

    afterEach(() => {
      for (const child of children.splice(0)) {
        child.kill('SIGKILL');
      }
    });

    /** A process that runs until it is killed, as a row of the table. */
    async function sleeper(): Promise<Proc> {
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
        stdio: 'ignore',
      });

      children.push(child);
      await new Promise((done) => child.once('spawn', done));

      return { command: 'node', name: '', pid: child.pid!, ppid: process.pid, started: 0 };
    }

    /** A listing that does not answer for far longer than any budget here. */
    const hangs = standIn('setTimeout(() => {}, 10000)');

    it('should fail the step that runs out of the budget, naming it, before the budget is over', async () => {
      const spent = budgetOf(4000);
      const started = Date.now();

      // a step that takes 1.2 s of it, and the next has what is left: a listing that would
      // have had its whole deadline, and is not over until the stand-in ends of its own accord at 10 s
      await new Promise((done) => setTimeout(done, spent.allow('a pause', 1200)));

      const error = await listed(spent, 'the second step', hangs).then(
        () => undefined,
        (failed: Error) => failed
      );
      const took = Date.now() - started;
      const had = Number(/was given (\d+) ms/.exec(error?.message ?? '')?.[1]);

      expect(error?.message).toMatch(/^the second step failed after it was given \d+ ms: /);
      expect(error?.message).toMatch(/listing the process table .* timed out after \d+ ms/);
      // what was left, and not the deadline a listing may have. A timer may fire a few ms early
      // by `Date.now()`, which is why this is not 2800
      expect(had).toBeGreaterThan(0);
      expect(had).toBeLessThan(3500);
      // the budget is over, and so is the test's own timeout a long way off
      expect(took).toBeLessThan(4000 + 2000);
    }, 15_000);

    it('should fail at once, naming the step, when the steps before it used the budget up', async () => {
      const spent = budgetOf(200);
      const ran = join(box, 'ran');

      await new Promise((done) => setTimeout(done, 300));

      const error = await listed(
        spent,
        'the third step',
        standIn(`require('fs').writeFileSync(${JSON.stringify(ran)}, '')`)
      ).then(
        () => undefined,
        (failed: Error) => failed
      );

      expect(error?.message).toMatch(/^the budget ran out in the third step: 0 ms of the 200 ms /);
      // not even started
      expect(existsSync(ran)).toBe(false);
    });

    it('should leave the install its time after a first read that took the whole deadline (SIG-1127)', () => {
      // a read that ends by its own deadline must not be what makes the install refuse to start:
      // the budget leaves the install its stop after the copy, the server and a read that took its
      // whole deadline, which is what the first read of a Windows runner may do (PowerShell's took
      // 17 s once, and more than 20 s; Bun's, which the tests read with now, took 0.3 s at most).
      // The deadline holds every attempt (SIG-1213): each one's window and the end that follows it,
      // 2 x (10 s + 5 s), so a read that stalled once and then answered slowly is inside it, and
      // the sum is 10 + 5 + 30 + 30 + 10 s of the 115 s budget
      expect(LISTING_DEADLINE).toBe(LISTING_ATTEMPTS * (LISTING_STALL + END_WAIT));
      expect(
        COPY_DEADLINE + LISTEN_DEADLINE + LISTING_DEADLINE + INSTALL_WINDOWS + INSTALL_SLACK
      ).toBe(85_000);
      // and the 30 s over it, which the steps after the first read use: it is room and not a figure
      expect(BUDGET - 85_000).toBe(30_000);
    });

    it('should name the constants where those notes used to state a 40 s listing deadline', () => {
      // SIG-1126's 40 s, SIG-1127's 20 s and the return to 40 s, then SIG-1213:
      // each left a present-tense figure in an earlier entry. The entries from
      // SIG-1123's limit through the end of SIG-1127 hold history only, so they
      // may not state the live figure of LISTING_DEADLINE, TEST_TIMEOUT or
      // BUDGET, in any sentence. The spellings checked are `N s` and `N ms`
      // (`50 s`, `50000 ms`): these notes already quote milliseconds
      // (`given 20000 ms`). `50 seconds`, `50s` and `fifty seconds` are not how
      // they write a duration. A digit or a dot before the figure is a longer
      // number or a fraction (`150 s`, `0.50 s`), which a word boundary reads
      // as the figure. Writing the current number back is how it went stale
      // (SIG-1177). The notes wrap mid-phrase, so the check is on the words.
      //
      // What it costs: a future deadline that returns to a figure already in the
      // history (it went 40, 20, 40 once) fails on true text, and the answer then
      // is to drop that constant from the check, not to reword history. A figure
      // dated `N s in SIG-` is history and is left alone (`50 s in SIG-1213`
      // does not go stale). `SIG-1213's 50 s` is the present tense and is
      // refused; the failure names the dated spelling. The milliseconds have no
      // such exemption. The shape checks below only refuse the old sentence
      // shapes.
      const notes = readFileSync(
        join(import.meta.dirname, '../../../src/extensions/install/AGENTS.md'),
        'utf-8'
      );
      const flat = notes.replaceAll(/\s+/g, ' ');
      const budgetAt = flat.indexOf("**The real-bun case's steps share one budget");
      const afterBudget = flat.indexOf('**The real-bun case is one function');
      const deadlineAt = flat.indexOf('the table has a deadline');
      const coldRead = flat.indexOf("**A cold first read is why the listing's deadline");
      const afterListing = flat.indexOf('**A manager has no controlling terminal');

      expect(budgetAt, 'the SIG-1128 entry').toBeGreaterThan(-1);
      expect(afterBudget, 'the entry after SIG-1128').toBeGreaterThan(budgetAt);
      expect(deadlineAt, 'the SIG-1123 limit').toBeGreaterThan(-1);
      expect(deadlineAt).toBeLessThan(budgetAt);
      expect(coldRead, 'the SIG-1127 entry').toBeGreaterThan(afterBudget);
      expect(afterListing, 'the entry after SIG-1127').toBeGreaterThan(coldRead);

      const rewritten = flat.slice(deadlineAt, afterListing);
      // `\b` sits between `.` and a digit, so `0.50 s` was read as `50 s`.
      const boundary = String.raw`(?<![\d.])`;

      for (const [name, ms] of [
        ['LISTING_DEADLINE', LISTING_DEADLINE],
        ['TEST_TIMEOUT', TEST_TIMEOUT],
        ['BUDGET', BUDGET],
      ] as const) {
        const seconds = `${ms / 1000} s`;
        const millis = `${ms} ms`;
        // `50 s in SIG-1213` names when the figure was set. An undated `50 s` is
        // the present tense that went stale. The same number of milliseconds is
        // refused with no dated form: the way to record history is `N s in SIG-`.
        const undated = rewritten.replaceAll(
          new RegExp(boundary + escapeRegExp(seconds) + String.raw` in SIG-`, 'g'),
          ''
        );

        expect(
          undated,
          `the entries through SIG-1127 state ${name}'s live figure, ${seconds} (write "${seconds} in SIG-nnnn" if it is history)`
        ).not.toMatch(new RegExp(boundary + escapeRegExp(seconds) + String.raw`\b`));
        expect(
          undated,
          `the entries through SIG-1127 state ${name}'s live figure, ${millis}`
        ).not.toMatch(new RegExp(boundary + escapeRegExp(millis) + String.raw`\b`));
      }

      const budget = flat.slice(budgetAt, afterBudget);
      expect(budget).toContain('LISTING_DEADLINE');
      expect(budget).toContain('TEST_TIMEOUT');
      expect(budget).not.toMatch(/\d+ s is a limit/);
      expect(budget).not.toMatch(/up to \d+ s each/);
      expect(budget).not.toMatch(/\d+ s since SIG-/);

      const limits = flat.slice(deadlineAt, budgetAt);
      expect(limits).toContain('LISTING_DEADLINE');
      expect(limits).not.toMatch(/deadline \(\d+ s/);

      // the old sentence shapes, only. A later note's own deadline is not this one
      expect(rewritten).not.toMatch(/deadline is \d+ s/);
      expect(flat).not.toContain('80 of 105 now');
      expect(flat).not.toContain('40 s deadline that fires');
      expect(flat).not.toContain('95 s of the 105');
      // what the pointers name has to exist, and the pointers hold both phrases
      // themselves: so the section by its own bold lead, and the test by its `it`
      // line in this file's source
      expect(flat).toContain("**The listing's numbers.**");
      const title =
        'should leave the install its time after a first read that took the whole deadline';
      expect(flat).toContain(`\`${title}\``);
      expect(readFileSync(import.meta.filename, 'utf-8')).toMatch(
        new RegExp(String.raw`^\s*it\(\s*'` + escapeRegExp(title), 'm')
      );
    });

    it('should refuse a step that needs more than is left, with what it had', () => {
      const spent = budgetOf(1000);

      expect(() => spent.need('the install', 5000)).toThrow(
        /^the install needs 5000 ms and had \d+ ms of the 1000 ms/
      );
      expect(() => spent.need('a short step', 100)).not.toThrow();
    });

    describe("the real-bun test's own steps (SIG-1149)", () => {
      /** What this process counts: how many times the stand-in listing was started. */
      const counted = (): number =>
        existsSync(join(box, 'reads')) ? readFileSync(join(box, 'reads'), 'utf-8').length : 0;

      /** The failure a run ended with, or undefined. */
      const failure = (run: Promise<unknown>): Promise<Error | undefined> =>
        run.then(
          () => undefined,
          (error: Error) => error
        );

      /** Waits for processes to be gone, which is later than a signal's being sent. */
      async function ended(pids: readonly number[]): Promise<void> {
        await waitFor(() => pids.every((pid) => !running(pid)));
      }

      /**
       * The steps of the real case with its programs replaced: a bun and a git that are two
       * sleepers, a listing that is a node program which answers or hangs by how many times it
       * has been started (one character a start in a file of the box's), and an install that
       * says it was stopped. What is not replaced is the sequence of steps and their budget.
       */
      async function rig(
        modes: readonly ('hang' | 'table')[],
        {
          over = {},
          stop = false,
          total,
        }: { over?: Partial<RealBunSteps>; stop?: boolean; total: number }
      ): Promise<RealBunSteps> {
        const bunish = await sleeper();
        const gitish = await sleeper();
        const table = [
          `${process.pid} 1 node`,
          `${bunish.pid} ${process.pid} ${boxedBun()}`,
          `${gitish.pid} ${bunish.pid} git clone http://127.0.0.1/left.git`,
        ].join('\n');
        const count = join(box, 'reads');

        return {
          bun: process.execPath,
          copy: (_from, to) => writeFileSync(to, ''),
          git: process.execPath,
          install: async (_at, manifest, timeout) => {
            const url = new URL(
              (manifest.dependencies as Record<string, string>).left!.replace(/^git\+/, '')
            );
            const socket = connect(Number(url.port), '127.0.0.1');

            socket.on('error', () => undefined);
            socket.write('GET /left.git/info/refs HTTP/1.1\r\n\r\n');
            // bun and git are running now, and a moment is the read of the tree
            await new Promise((done) => setTimeout(done, 200));
            socket.destroy();

            if (stop) {
              process.kill(bunish.pid, 'SIGKILL');
              process.kill(gitish.pid, 'SIGKILL');
              await ended([bunish.pid, gitish.pid]);
            }

            throw new Error(
              `bun took longer than ${timeout / 1000} seconds to install the package's dependencies and was stopped.`
            );
          },
          listing: standIn(
            `const fs = require('fs'); let n = ''; try { n = fs.readFileSync(${JSON.stringify(count)}, 'utf8') } catch {}; fs.appendFileSync(${JSON.stringify(count)}, 'r'); const modes = ${JSON.stringify(modes)}; if (modes[Math.min(n.length, modes.length - 1)] === 'hang') setTimeout(() => {}, 10000); else console.log(${JSON.stringify(table)})`
          ),
          slack: 500,
          // begun when the sleepers are, so that starting them is not out of the budget under test
          spent: budgetOf(total),
          timeout: 1000,
          wait: 100,
          ...over,
        };
      }

      it('should run every step of the real case to its end, and read the table twice, not three times', async () => {
        // the budget is half the test's 30 s, because it starts only once the stand-ins have
        // spawned: a budget as long as the timeout would lose to it, and a hang here would end as
        // vitest's bare timeout instead of the budget's named failure. The run takes under a second
        const error = await failure(
          stopRealBun(await rig(['table', 'table', 'table'], { total: 15_000, stop: true }))
        );

        // the install says it was stopped and the stand-ins are gone, so nothing is left to read
        expect(error).toBeUndefined();
        expect(counted()).toBe(2);
      }, 60_000);

      it('should fail naming the first read, when that read does not answer', async () => {
        const error = await failure(stopRealBun(await rig(['hang'], { total: 2500 })));

        expect(error?.message).toMatch(
          /^the first read of the process table failed after it was given \d+ ms: listing the process table with \S+ timed out/
        );
        expect(counted()).toBe(1);
      }, 15_000);

      it('should fail naming the read of the tree, when that read does not answer', async () => {
        const error = await failure(stopRealBun(await rig(['table', 'hang'], { total: 3500 })));

        expect(error?.message).toMatch(
          /^reading the tree while the install ran failed after it was given \d+ ms: listing the process table with \S+ timed out/
        );
        expect(counted()).toBe(2);
      }, 15_000);

      it('should fail naming the last read, when that read does not answer', async () => {
        const error = await failure(
          stopRealBun(await rig(['table', 'table', 'hang'], { total: 3500 }))
        );

        expect(error?.message).toMatch(
          /^the last read of the process table failed after it was given \d+ ms: listing the process table with \S+ timed out/
        );
        expect(counted()).toBe(3);
      }, 15_000);

      it('should say the budget ran out, naming the step, when a read is given too little to mean anything', async () => {
        // less than a read may have, whatever the steps before it took
        const error = await failure(stopRealBun(await rig(['table'], { total: MIN_LISTING - 1 })));

        expect(error?.message).toMatch(
          new RegExp(
            `^the budget ran out in the first read of the process table: \\d+ ms of the ${MIN_LISTING - 1} ms .* at least ${MIN_LISTING} ms$`
          )
        );
        // not started: a read given a few ms would have been called a timeout
        expect(counted()).toBe(0);
      }, 15_000);

      it('should fail naming the copy of bun, when it does not finish', async () => {
        const error = await failure(
          stopRealBun(
            await rig(['table'], {
              over: {
                // `copyExecutable()` with a program that does not end, as it ends `cp` by the
                // time it was given
                copy: (_from, _to, limit) => {
                  const ran = spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 8000)'], {
                    timeout: limit,
                  });

                  if (ran.error) {
                    throw ran.error;
                  }
                },
              },
              total: 1500,
            })
          )
        );

        expect(error?.message).toMatch(
          /^copying bun into the box failed after it was given \d+ ms: .*ETIMEDOUT/
        );
        expect(counted()).toBe(0);
      }, 15_000);

      it.skipIf(process.platform === 'win32')(
        'should hand the copy of bun the limit it was given, with the real `copyExecutable()`',
        async () => {
          const fifo = join(box, 'fifo');

          // a bun that cannot be copied for three seconds, because `cp` blocks opening it until
          // something writes: with no stand-in `copy` the real one runs, and it ends by the time
          // it was given, or a copy that was not given one finishes and the test fails
          expect(spawnSync('mkfifo', [fifo]).status).toBe(0);

          const writer = spawn(process.execPath, [
            '-e',
            `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(fifo)}, 'late'), 3000)`,
          ]);

          try {
            const steps = await rig(['table'], { total: 1500 });
            const error = await failure(stopRealBun({ ...steps, bun: fifo, copy: undefined }));

            expect(error?.message).toMatch(
              /^copying bun into the box failed after it was given \d+ ms: .*ETIMEDOUT/
            );
          } finally {
            writer.kill('SIGKILL');
          }
        },
        15_000
      );

      it.skipIf(process.platform === 'win32')(
        "should fail naming the copy of bun, when Windows's copy in a child process does not finish (SIG-1165)",
        async () => {
          const fifo = join(box, 'fifo');

          // the copy Windows makes when it is given a limit, with a source that blocks it: a
          // hung `copyFileSync()` is what that is on Windows, and a named pipe nobody writes to
          // is the one that can be had here
          expect(spawnSync('mkfifo', [fifo]).status).toBe(0);

          const writer = spawn(process.execPath, [
            '-e',
            `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(fifo)}, 'late'), 3000)`,
          ]);

          try {
            const steps = await rig(['table'], { total: 1500 });
            const error = await failure(
              stopRealBun({
                ...steps,
                bun: fifo,
                copy: (from, to, limit) => copyInChild(from, to, limit),
              })
            );

            expect(error?.message).toMatch(
              /^copying bun into the box failed after it was given \d+ ms: .*ETIMEDOUT/
            );
          } finally {
            writer.kill('SIGKILL');
          }
        },
        15_000
      );

      it('should fail naming the server, when it cannot listen (SIG-1165)', async () => {
        const taken = createServer();

        await listenOnLoopback(taken);

        try {
          const port = (taken.address() as { port: number }).port;
          const error = await failure(
            stopRealBun({ ...(await rig(['table'], { total: 5000 })), port })
          );

          // the step and the reason, inside the budget and not as an error nobody caught
          expect(error?.message).toMatch(
            /^starting the server failed after it was given \d+ ms: listen EADDRINUSE/
          );
          expect(counted()).toBe(0);
        } finally {
          taken.close();
        }
      }, 15_000);

      it('should fail naming the server, when it does not start', async () => {
        const error = await failure(
          stopRealBun(
            await rig(['table'], {
              over: { listen: () => new Promise<void>(() => undefined) },
              total: 1500,
            })
          )
        );

        expect(error?.message).toMatch(
          /^starting the server failed after it was given \d+ ms: it did not finish$/
        );
        expect(counted()).toBe(0);
      }, 15_000);
    });

    describe('checking that processes are gone', () => {
      /** A listing that holds these rows and this process, and writes down that it was read. */
      const reads = (rows: readonly Proc[], count: string): Listing =>
        standIn(
          `require('fs').appendFileSync(${JSON.stringify(count)}, 'read\\n'); console.log(${JSON.stringify(
            [process.pid, ...rows.map((one) => one.pid)].map((pid) => `${pid} 1 node`).join('\n')
          )})`
        );

      it('should read the table once for every process it checks, not once for each', async () => {
        const count = join(box, 'reads');
        const found = [await sleeper(), await sleeper(), await sleeper()];

        const failed = await expectProcessesGone(
          found.map((one, at) => ({ one, what: `process ${at + 1}` })),
          budgetOf(60_000),
          { listing: reads(found, count), wait: 200 }
        ).then(
          () => undefined,
          (error: Error) => error
        );

        // all three are judged by the one read, and each is named
        expect(failed?.message).toMatch(/process 1 is still running/);
        expect(failed?.message).toMatch(/process 2 is still running/);
        expect(failed?.message).toMatch(/process 3 is still running/);
        expect(readFileSync(count, 'utf-8').trim().split('\n')).toEqual(['read']);
      }, 30_000);

      it('should not read the table at all when every process has already gone', async () => {
        const count = join(box, 'reads');
        const found = [await sleeper(), await sleeper()];

        for (const child of children) {
          child.kill('SIGKILL');
        }

        await Promise.all(children.map((child) => new Promise((done) => child.once('exit', done))));

        await expectProcessesGone(
          found.map((one, at) => ({ one, what: `process ${at + 1}` })),
          budgetOf(60_000),
          { listing: reads(found, count), wait: 200 }
        );

        expect(existsSync(count)).toBe(false);
      }, 30_000);
    });
  });

  describe('bun among its rows', () => {
    const exe = join(tmpdir(), 'RUNNER~1', 'box', 'bin-bun', 'bun.exe');
    const long = join(tmpdir(), 'runneradmin', 'box', 'bin-bun', 'bun.exe');
    const made = (pid: number, ppid: number, name: string, command: string): Proc => ({
      command,
      name,
      pid,
      ppid,
      started: 0,
    });

    it('should find bun by either spelling of its path', () => {
      const table = [
        made(1, 0, 'system', ''),
        made(7, 2, 'bun.exe', join(tmpdir(), 'elsewhere', 'bun.exe')),
        made(8, 2, 'bun.exe', long.toUpperCase()),
      ];

      expect(bunIn(table, [exe, long], 'bun.exe', 2)?.pid).toBe(8);
    });

    it('should find the bun this process started when the table spells its path another way (SIG-1123)', () => {
      // an empty or a differently spelled path is a row the path cannot say anything of, and
      // the process this one started under that name is the same row
      const table = [
        made(7, 3, 'bun.exe', ''),
        made(8, 2, 'bun.exe', join(tmpdir(), 'other', 'bun.exe')),
        made(9, 2, 'powershell.exe', ''),
      ];

      expect(bunIn(table, [exe, long], 'bun.exe', 2)?.pid).toBe(8);
    });

    it('should find no bun in a table that holds none, or one of another name', () => {
      expect(bunIn([], [exe], 'bun.exe', 2)).toBeUndefined();
      // where a table has no names (`ps`), a parent is no reason to take a row
      expect(bunIn([made(8, 2, '', 'sh -c x')], [exe], 'bun', 2)).toBeUndefined();
      expect(bunIn([made(8, 2, 'node.exe', '')], [exe], 'bun.exe', 2)).toBeUndefined();
    });
  });

  const proc = (pid: number, ppid: number, started: number, name = 'p.exe'): Proc => ({
    command: '',
    name,
    pid,
    ppid,
    started,
  });

  it('should leave out a process that only names the parent’s pid, which Windows gives out again', () => {
    // 6356 was started under another process that had bun's pid, long before bun was: a
    // parent pid is never rewritten, so the table still says it is bun's child (SIG-1087)
    const bun = proc(100, 1, 5000, 'bun.exe');
    const git = proc(200, 100, 5100, 'git.exe');
    const remote = proc(300, 200, 5200, 'git-remote-http.exe');
    const stale = proc(6356, 100, 900, 'conhost.exe');

    expect(descendants([stale, remote, git, bun], bun)).toEqual([bun, git, remote]);
  });

  it('should keep every child where the table has no creation time', () => {
    const bun = proc(100, 1, 0);
    const git = proc(200, 100, 0);

    expect(descendants([git, bun], bun)).toEqual([bun, git]);
  });

  it('should keep a child whose creation time is not known under a parent whose is', () => {
    const bun = proc(100, 1, 5000);
    const git = proc(200, 100, 0);

    expect(descendants([git, bun], bun)).toEqual([bun, git]);
  });
});
