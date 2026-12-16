'use strict';

/**
 * Runs a program, and if it says nothing within a window, ends it and its tree and starts it
 * again (SIG-1213). This is the one definition of that, for the places a test starts a
 * PowerShell that may stall: the process-table listing in `dependencies.test.ts`, the locker in
 * `locker.ts` and `startedBy()` in `real-busy.test.ts`. `retry-stalled.d.cts` has the types.
 *
 * It is a plain CommonJS file and not a TypeScript module because the locker is a program of its
 * own, started by node with no transform, and it has to be able to `require()` the same file the
 * tests `import`. A copy of this in the locker's source text would be two definitions of when a
 * PowerShell is called hung, which is what SIG-1131 and the listing had been: each had written its
 * own.
 *
 * **What it decides.** An attempt that has said nothing for `stall` ms is ended and the next one
 * is started, up to `attempts` in all. What counts as saying something is the caller's (`heard`):
 * the listing's PowerShell prints to a pipe and the locker's writes a file, and a helper that
 * decided for them would be the listing's or the locker's and not both. An attempt that **ends** on
 * its own having said nothing is not a stall and is not started again: PowerShell that exits is
 * answering, if only with a failure, and a second run of a script that failed would fail the same
 * way (`trash()` makes the other choice, with a reason of its own: see SIG-1213 in AGENTS.md).
 *
 * **What it does not decide.** Why a PowerShell stalls: nobody knows (SIG-1131), and nothing here
 * says. A stall is silence for `stall` ms and nothing more. A PowerShell started `detached` does not
 * stall, it ends at once without running a line, and that is explained (SIG-1162, `locker.ts`).
 */

const { spawn } = require('node:child_process');
const { join } = require('node:path');

/**
 * How long an attempt that was ended is given to be gone before the next one is started anyway.
 * `taskkill` ends a tree in well under a second on a healthy runner and this is what a stuck one
 * may add, so it is the length of the end and not a figure to spend: the one that is still there
 * after it is reported (`left`) so that its caller can see to it.
 */
const END_WAIT = 5000;

/**
 * How long a `taskkill` is given, which is less than `END_WAIT` so that the kill of the program
 * itself that follows it has time to work before the attempt is called `left`.
 */
const TASKKILL_WAIT = 3000;

/** How often an attempt is asked whether it has said anything. */
const LOOK_EVERY = 50;

/**
 * About the longest `retryStalled()` takes to give up on a program that says nothing: each
 * attempt's window and the end that follows it, not counting the poll that notices the window is
 * over (`LOOK_EVERY`, 50 ms an attempt) or a timer's slop. A caller that waits for the answer waits
 * for more than this.
 *
 * @param {number} stall - The window, in ms.
 * @param {number} attempts - How many attempts there are.
 * @returns {number}
 */
function worstCase(stall, attempts) {
  return attempts * (stall + END_WAIT);
}

/**
 * Ends a program and what it started. Windows has no process group, so the tree is `taskkill /T`,
 * asked before the program itself is killed because `taskkill` finds the tree through its parent; the
 * program is killed afterwards in case `taskkill` could not. Elsewhere it is a kill, which is what
 * a test of the helper on macOS needs and is not a tree.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @returns {Promise<void>}
 */
function endTree(child) {
  return new Promise((done) => {
    if (process.platform !== 'win32' || child.pid === undefined) {
      done();
      return;
    }

    const taskkill = spawn(
      join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
      ['/pid', String(child.pid), '/T', '/F'],
      // a `taskkill` that does not answer is not waited for for ever: the helper must stay able to report
      { stdio: 'ignore', timeout: TASKKILL_WAIT, windowsHide: true }
    );

    taskkill.once('error', () => done());
    taskkill.once('close', () => done());
  }).then(() => {
    child.kill('SIGKILL');
  });
}

/**
 * @typedef {object} Step
 * @property {'spawned' | 'heard' | 'stalled' | 'ended' | 'left'} event - `spawned`: an attempt was
 *   started. `heard`: it said something, so it is no longer timed. `stalled`: it said nothing for
 *   the window and is being ended. `ended`: an attempt that was ended is seen to be gone, which may be
 *   after the next one began. `left`: it was not gone `END_WAIT` after it was ended.
 * @property {number} attempt - Which attempt, from 1.
 * @property {number | undefined} pid
 */

/**
 * @param {object} options
 * @param {(attempt: number) => import('node:child_process').ChildProcess} options.start - Starts
 *   attempt `attempt`, from 1, and answers the child.
 * @param {(attempt: number) => boolean} options.heard - Whether attempt `attempt` has said anything.
 * @param {number} options.stall - How many ms of silence end an attempt.
 * @param {number} options.attempts - How many attempts there are, the first included.
 * @param {number} [options.deadline] - How many ms the whole run may take, every attempt included;
 *   the attempt in progress is ended when it is over. None, for a program that is meant to go on.
 * @param {(step: Step) => void} [options.onStep] - Told of each step as it happens.
 * @returns {Promise<object>} What came of it: `outcome` is `exited` (an attempt ended on its own, and
 *   `attempt`, `code`, `signal` and `child` are its), `stalled` (every attempt was silent for `stall`
 *   ms), `deadline` or `failed` (an attempt could not be started: `error`). `attempts` is how many
 *   were started, `ended` the pids of those that were ended and seen to go, and `left` the pids that
 *   were not.
 */
function retryStalled({ start, heard, stall, attempts, deadline, onStep = () => undefined }) {
  return new Promise((resolve) => {
    const ended = [];
    const left = [];
    let started = 0;
    let settled = false;
    let current;
    let cap;
    let stopLooking = () => undefined;
    let giveUp;

    const finish = (result) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(cap);
      stopLooking();
      clearTimeout(giveUp);
      resolve({ attempts: started, ended, left, ...result });
    };

    if (deadline !== undefined) {
      cap = setTimeout(() => {
        finish({ outcome: 'deadline', ...(current && { attempt: started, child: current }) });

        if (current) {
          void endTree(current);
        }
      }, deadline);
    }

    const attempt = () => {
      const at = ++started;
      let child;

      try {
        child = start(at);
      } catch (error) {
        finish({ outcome: 'failed', attempt: at, error });
        return;
      }

      current = child;

      const step = (event) => onStep({ attempt: at, event, pid: child.pid });
      const since = Date.now();
      let look;
      let over = false;
      let gone = false;

      // the next attempt, or the end of them, once this one is gone or `END_WAIT` has passed
      const next = () => {
        let moved = false;
        const move = () => {
          if (moved) {
            return;
          }

          moved = true;
          clearTimeout(giveUp);

          if (at >= attempts) {
            finish({ outcome: 'stalled', attempt: at, child });
          } else if (!settled) {
            attempt();
          }
        };

        void endTree(child);
        child.once('exit', move);
        giveUp = setTimeout(() => {
          if (!gone) {
            left.push(child.pid);
            step('left');
          }

          move();
        }, END_WAIT);
      };

      // no pid is a program that did not start, and `error` says why
      if (child.pid !== undefined) {
        step('spawned');
      }

      stopLooking = () => clearInterval(look);
      look = setInterval(() => {
        if (heard(at)) {
          // it is no longer timed, and nothing more is asked of it
          clearInterval(look);
          step('heard');
        } else if (!gone && Date.now() - since > stall) {
          // a program that has exited and not closed (something it started holds its stdio) is
          // waiting for its `close`, which is not a stall and has no tree left to end
          clearInterval(look);
          over = true;
          step('stalled');
          next();
        }
      }, LOOK_EVERY);

      child.on('error', (error) => {
        clearInterval(look);

        if (!over) {
          finish({ outcome: 'failed', attempt: at, child, error });
        }
      });
      child.once('exit', () => {
        gone = true;

        if (over) {
          ended.push(child.pid);
          step('ended');
        }
      });
      // `close`, not `exit`: what a program wrote last is read once its stdio has closed
      child.once('close', (code, signal) => {
        clearInterval(look);

        if (!over) {
          finish({ outcome: 'exited', attempt: at, child, code, signal });
        }
      });
    };

    attempt();
  });
}

module.exports = { END_WAIT, retryStalled, worstCase };
