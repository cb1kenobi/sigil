import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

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
 */

/**
 * How long a PowerShell may take to say anything before it is ended and started once more.
 *
 * Measured, not guessed: on PR #1086's twelve Windows jobs, eleven took the lock in 0.5 to 1.8 s and
 * one hung (run 49206822455). Fifteen seconds is eight times the
 * slowest of those, which is long enough that a slow start is not mistaken for a hang, and short
 * enough that two attempts and the end between them fit in a test's 90 s with half of it to spare.
 */
export const PS_WAIT: number = 15_000;

/**
 * How long whoever started the locker waits for it to say how it went, given how long a PowerShell
 * may say nothing for: the locker's two attempts, the five seconds it gives the first to be gone, and
 * ten more for the ends and the start, so that the locker's own answer arrives before this wait gives
 * up. For `PS_WAIT` it is 45 s, half of the 90 s a test is given: a wait as long as the test's own
 * timeout loses to it, and vitest's bare timeout would replace the step that was reached.
 *
 * @param wait - What the locker was told `HOLD_PS_WAIT` is.
 */
export function lockWait(wait: number): number {
  return 2 * wait + 15_000;
}

/** `lockWait()` of the default, which is what a package manager stand-in waits. */
export const LOCK_WAIT: number = lockWait(PS_WAIT);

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

/** How many PowerShells the locker starts for one lock: the first, and one more if it reported nothing. */
export const ATTEMPTS: number = 2;

/**
 * A program that starts PowerShell to take the lock, and says so in `HOLD_LOCKED` once PowerShell
 * has. It is a process of its own so that ending it ends PowerShell too (`taskkill /T`), which a
 * kill of PowerShell's parent alone does not. PowerShell's own output goes to `HOLD_LOG`.
 *
 * A PowerShell that has said nothing within `HOLD_PS_WAIT` is ended by its pid and started again,
 * once, since the one that hung on PR #1086 did so on a runner that took the same lock in under two
 * seconds in every other job. Each PowerShell's pid is in `HOLD_PIDS` as it is started, so that
 * `releaseHolders()` ends it if the end here did not.
 *
 * Not detached, with its output in a file. Started detached with no output of its own, as a holder
 * of a directory is, PowerShell wrote nothing and held nothing on all three of CI's Windows jobs
 * (`-Command` and `-File` alike); this is the change that made it work, and why it does is not
 * known (SIG-1162).
 */
const LOCKER = `
const { spawn, spawnSync } = require('node:child_process');
const { appendFileSync, existsSync, openSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const env = process.env;
const marks = require(env.HOLD_MARKS);
const base = env.HOLD_LOCKED;
const wait = Number(env.HOLD_PS_WAIT);
const out = openSync(env.HOLD_LOG, 'a');
let attempt = 0;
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
// the tree, since PowerShell can have started something of its own. A taskkill that does not
// answer is not waited for for ever: the locker is what reports, and it must stay able to
const end = (child) => {
  if (process.platform === 'win32') {
    spawnSync(join(env.SystemRoot || 'C:\\\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 10000, windowsHide: true });
  } else {
    child.kill('SIGKILL');
  }
};

function start() {
  const n = ++attempt;
  const child = spawn(env.HOLD_POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', env.HOLD_PS1], {
    env: { ...env, HOLD_ATTEMPT: String(n), HOLD_BEGAN: base + '.began', HOLD_SAID: base + '.raw' + n },
    stdio: ['ignore', out, out],
    windowsHide: true,
  });
  let gone = false;
  let ours = false;
  let look;

  // no pid is a program that did not start, and 'error' says why
  if (child.pid !== undefined) marks.mark(base, 'spawned', child.pid);
  child.once('error', (error) => {
    clearInterval(look);
    if (!ours) finish('failed: ' + error.message);
  });
  // what the script said, which the interval may not have copied yet, before the bare exit code:
  // a lock that failed writes its reason and then ends with 0
  child.once('exit', (code) => {
    gone = true;
    if (ours) {
      marks.mark(base, 'ended', child.pid);
      return;
    }
    clearInterval(look);
    const text = said(n);
    finish(text || 'failed: PowerShell ended with ' + code, text !== '');
  });

  const since = Date.now();
  look = setInterval(() => {
    const text = said(n);
    if (text) {
      clearInterval(look);
      finish(text, true);
    } else if (Date.now() - since > wait) {
      clearInterval(look);
      ours = true;
      end(child);
      if (n >= ${ATTEMPTS}) {
        finish('failed: PowerShell said nothing for ' + wait + ' ms, ' + n + ' times');
        return;
      }
      // the next one starts once this one is gone, or after five seconds if it is not, in which
      // case it is a holder to end after the test, which is what its pid in HOLD_PIDS is for
      let next = false;
      const go = () => { if (!next) { next = true; start(); } };
      child.once('exit', go);
      setTimeout(() => {
        if (!gone) appendFileSync(env.HOLD_PIDS, child.pid + '\\n');
        go();
      }, 5000);
    }
  }, 100);
}

start();
setTimeout(() => {}, 600000);
`;

/** Where Windows PowerShell is, which a manager's `PATH` of its own directory cannot find. */
const POWERSHELL = join(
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
