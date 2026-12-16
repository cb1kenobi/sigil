import { worstCase } from './retry-stalled.cjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The program that takes a file with no sharing on Windows, and what it records while it does
 * (SIG-1131, SIG-1162).
 *
 * Three programs are involved and each is a process of its own, which is why this is source text:
 * the locker (node), PowerShell, which is the only thing that can open a file with
 * `FileShare.None`, and whoever asked (a test, or a package manager stand-in). One of them, a
 * PowerShell started by a detached node, once wrote nothing for 60 s on a healthy runner (PR
 * #1086, run 49206822455, node 22), and a test that waits for it can only say that it waited. So
 * every step leaves a mark in a file, and a wait that ends says which step was the last.
 *
 * A PowerShell has to be started **with a console**, so not `detached` (SIG-1162), and the
 * holder has to outlive the test that asked for the lock. The locker is what gives it both: it is
 * the detached process, and the PowerShell it starts, not detached, is given a console of its own
 * and still outlives the caller. See `PS_FLAGS`.
 */

/**
 * How long a PowerShell may take to say anything before it is ended and started once more.
 *
 * Measured, not guessed: on PR #1086's twelve Windows jobs, eleven took the lock in 0.5 to 1.8 s and
 * one hung (run 49206822455). Fifteen seconds is eight times the
 * slowest of those, which is long enough that a slow start is not mistaken for a hang, and short
 * enough that two attempts and the end between them fit in a case's `CASE_TIMEOUT` (90 s, in `real-busy.test.ts`) with half of it to spare.
 */
export const PS_WAIT: number = 15_000;

/** How many PowerShells the locker starts for one lock: the first, and one more if it reported nothing. */
export const ATTEMPTS: number = 2;

/**
 * How long whoever started the locker waits for it to say how it went, given how long a PowerShell
 * may say nothing for: the longest `retryStalled()` takes to give up on `ATTEMPTS` of them (each
 * one's window and the end that follows it), and five seconds more to start the locker and have it
 * write the answer, so that the locker's own answer arrives before this wait gives up. For `PS_WAIT`
 * it is 45 s, and `real-busy.test.ts` gives its cases twice that (`CASE_TIMEOUT`, 90 s): a wait as
 * long as the test's own timeout loses to it, and vitest's bare timeout would replace the step that
 * was reached.
 *
 * @param wait - What the locker was told `HOLD_PS_WAIT` is.
 */
export function lockWait(wait: number): number {
  return worstCase(wait, ATTEMPTS) + 5000;
}

/** `lockWait()` of the default, which is what a package manager stand-in waits. */
export const LOCK_WAIT: number = lockWait(PS_WAIT);

/**
 * How PowerShell is started for a script: everything but the script's path, which goes last.
 *
 * It is started **not detached**, and that is the whole of what a holder's PowerShell needs from
 * how it is started (SIG-1162). `detached: true` is `DETACHED_PROCESS` on Windows, a process with
 * no console, and Windows PowerShell 5.1 and PowerShell 7 both end with status 0 about 100 to 150 ms
 * after starting, without running a statement of the script, a `-Command` or even an `exit 7`: it
 * is `CreateProcess` with that one flag that does it (not the process group, not the streams: the
 * same PowerShell given a file, a pipe or `nul` for each of them ends the same way, and given
 * `stdio: 'ignore'` without `detached` runs the script). The measurements are in `packages/sigil/src/extensions/install/AGENTS.md`
 * ("A PowerShell started detached ends with status 0 before it runs a line"), and
 * `real-busy.test.ts` asserts them on every Windows job.
 */
export const PS_FLAGS: readonly string[] = [
  '-NoProfile',
  '-NonInteractive',
  '-ExecutionPolicy',
  'Bypass',
  '-File',
];

/** The marks, in the order they are made. */
const STEPS = ['started', 'spawned', 'began', 'said'];

/**
 * A module the locker, the wrapper and a test all read the marks with, so there is one definition of
 * the files and one of the sentence. A mark is a line appended to `<base>.<name>`:
 *
 * - `started`: the locker's pid, as its first act.
 * - `spawned`: the pid of each PowerShell it started.
 * - `began`: the pid of each PowerShell that ran the first line of its script.
 * - `said`: what the script said, `locked` or why it could not.
 * - `ended`: the pid of each PowerShell the locker ended, once it was seen to be gone.
 */
const MARKS = `
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const NAMES = ${JSON.stringify(STEPS)};
const mark = (base, name, text) => appendFileSync(base + '.' + name, text + '\\n');
const list = (base, name) => existsSync(base + '.' + name)
  ? readFileSync(base + '.' + name, 'utf-8').split(/\\r?\\n/).filter(Boolean)
  : [];
const reached = (base) => {
  const last = NAMES.filter((name) => list(base, name).length > 0).pop();
  return 'steps: ' + NAMES.map((name) => name + ' ' + (list(base, name).join(', ') || 'never')).join('; ')
    + '; ended ' + (list(base, 'ended').join(', ') || 'none') + '; the last one reached: ' + (last || 'none, so the locker itself never started');
};
module.exports = { list, mark, reached };
`;

/**
 * What PowerShell runs to take the lock: the file with no sharing, and a sentence in the file the
 * environment names, whether it worked or why it did not.
 *
 * The marks are made with .NET and not with a cmdlet, so that a `began` is the script's first
 * statement and not a module that was loaded to run one. `HOLD_STALL` is the attempt that sleeps
 * before the first line, which is how a test makes a PowerShell that never reports.
 */
const PS1 = `$ErrorActionPreference = 'Stop'
if ($env:HOLD_STALL -eq $env:HOLD_ATTEMPT) { Start-Sleep -Seconds 600 }
[IO.File]::AppendAllText($env:HOLD_BEGAN, [string]$PID + [Environment]::NewLine)
try {
  $f = [IO.File]::Open($env:HOLD_FILE, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::None)
  [IO.File]::WriteAllText($env:HOLD_SAID, 'locked')
  Start-Sleep -Seconds 600
} catch {
  [IO.File]::WriteAllText($env:HOLD_SAID, 'failed: ' + $_)
}
`;

/**
 * A program that starts PowerShell to take the lock, and says so in `HOLD_LOCKED` once PowerShell
 * has. It is a process of its own so that ending it ends PowerShell too (`taskkill /T`), which a
 * kill of PowerShell's parent alone does not. PowerShell's own output goes to `HOLD_LOG`.
 *
 * A PowerShell that has said nothing within `HOLD_PS_WAIT` is ended and started again, once, by
 * `retryStalled()` (`HOLD_RETRY`: the one definition of that, which the process listing in
 * `dependencies.test.ts` uses too), since the one that hung on PR #1086 did so on a runner that took
 * the same lock in under two seconds in every other job. What it says is a line in a file of its own
 * (`HOLD_SAID`), which is why `heard` is a read of it. Each PowerShell's pid is in `HOLD_PIDS` if
 * it was not seen to go, so that `releaseHolders()` ends it.
 *
 * Not detached (`PS_FLAGS` says why: a detached PowerShell ends before it runs a line, SIG-1162), and
 * its output goes to a file, which is for reading what it printed and is not what makes it run.
 * The locker itself is started detached by whoever asked, which is no harm: a not detached child of
 * a process with no console is given a console of its own, hidden by `windowsHide`.
 */
const LOCKER = `
const { spawn } = require('node:child_process');
const { appendFileSync, existsSync, openSync, readFileSync, writeFileSync } = require('node:fs');
const env = process.env;
const marks = require(env.HOLD_MARKS);
const { retryStalled } = require(env.HOLD_RETRY);
const base = env.HOLD_LOCKED;
const wait = Number(env.HOLD_PS_WAIT);
const out = openSync(env.HOLD_LOG, 'a');
let done = false;

marks.mark(base, 'started', process.pid);

// the answer, once: whatever finished first, and whether it is what a script said, which is a step
const finish = (text, scripted) => {
  if (done) return;
  done = true;
  if (scripted) marks.mark(base, 'said', text);
  writeFileSync(base, text);
};
const said = (n) => existsSync(base + '.raw' + n) ? readFileSync(base + '.raw' + n, 'utf-8').trim() : '';

retryStalled({
  attempts: ${ATTEMPTS},
  stall: wait,
  start: (n) => spawn(env.HOLD_POWERSHELL, [...${JSON.stringify(PS_FLAGS)}, env.HOLD_PS1], {
    env: { ...env, HOLD_ATTEMPT: String(n), HOLD_BEGAN: base + '.began', HOLD_SAID: base + '.raw' + n },
    stdio: ['ignore', out, out],
    windowsHide: true,
  }),
  heard: (n) => said(n) !== '',
  onStep: (step) => {
    if (step.event === 'spawned') marks.mark(base, 'spawned', step.pid);
    else if (step.event === 'heard') finish(said(step.attempt), true);
    else if (step.event === 'ended') marks.mark(base, 'ended', step.pid);
    // not seen to go, so it is a holder to end after the test
    else if (step.event === 'left') appendFileSync(env.HOLD_PIDS, step.pid + '\\n');
  },
}).then((result) => {
  if (result.outcome === 'stalled') {
    finish('failed: PowerShell said nothing for ' + wait + ' ms, ' + result.attempts + ' times');
  } else if (result.outcome === 'failed') {
    finish('failed: ' + result.error.message);
  } else {
    // what the script said, before the bare exit code: a lock that failed writes its reason and then ends with 0
    const text = said(result.attempt);
    finish(text || 'failed: PowerShell ended with ' + result.code, text !== '');
  }
});
setTimeout(() => {}, 600000);
`;

/** The helper the locker ends and restarts a PowerShell with, which it `require()`s from where it is. */
const RETRY = fileURLToPath(new URL('./retry-stalled.cjs', import.meta.url));

/** Where Windows PowerShell is, which a manager's `PATH` of its own directory cannot find. */
export const POWERSHELL: string = join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
);

/**
 * What the locker is told, and the scripts it runs, written into `box`.
 *
 * @param box - The test's own directory, which every file of the lock is in.
 * @param file - What is to be held with no sharing.
 * @param options - `pids` is the file that names the holders to end after the test, `powershell`
 *   replaces the program that takes the lock (a test of the locker itself), `stall` is the attempt
 *   whose PowerShell sleeps before its first line, and `wait` is how long a PowerShell may say nothing for.
 */
export function lockEnv(
  box: string,
  file: string,
  options: { pids: string; powershell?: string; stall?: string; wait?: number }
): Record<string, string> {
  writeFileSync(join(box, 'lock.ps1'), PS1);
  writeFileSync(join(box, 'locker.cjs'), LOCKER);
  writeFileSync(join(box, 'marks.cjs'), MARKS);

  return {
    HOLD_FILE: file,
    HOLD_LOCKED: join(box, 'locked'),
    HOLD_LOCKER: join(box, 'locker.cjs'),
    HOLD_LOG: join(box, 'locker.log'),
    HOLD_MARKS: join(box, 'marks.cjs'),
    HOLD_PIDS: options.pids,
    HOLD_POWERSHELL: options.powershell ?? POWERSHELL,
    HOLD_PS1: join(box, 'lock.ps1'),
    HOLD_RETRY: RETRY,
    HOLD_PS_WAIT: String(options.wait ?? PS_WAIT),
    ...(options.stall === undefined ? {} : { HOLD_STALL: options.stall }),
  };
}

/** What PowerShell printed while it took the lock, which is nothing when it went well. */
export function lockedBy(box: string): string {
  const log = join(box, 'locker.log');

  return existsSync(log) ? readFileSync(log, 'utf-8').trim() : '';
}

/** The marks of a lock, one line: which steps were reached, and the last one. */
export function stepsOf(box: string): string {
  // the same module the locker wrote them with, so the sentence has one definition
  const marks = createRequire(import.meta.url)(join(box, 'marks.cjs')) as {
    reached: (base: string) => string;
  };

  return marks.reached(join(box, 'locked'));
}

/** The pids a step recorded, one per attempt. */
export function pidsOf(box: string, step: string): number[] {
  const marks = createRequire(import.meta.url)(join(box, 'marks.cjs')) as {
    list: (base: string, name: string) => string[];
  };

  return marks.list(join(box, 'locked'), step).map(Number);
}
