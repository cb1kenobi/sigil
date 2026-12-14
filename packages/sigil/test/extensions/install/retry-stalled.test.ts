import { END_WAIT, retryStalled, worstCase, type Result, type Step } from './retry-stalled.cjs';
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * `retryStalled()`: a program that says nothing for a window is ended with its tree and started
 * again, a bounded number of times (SIG-1213).
 *
 * The programs are node stand-ins, which every platform has, and each takes the attempt it is from
 * `ATTEMPT`, as the process listing's and the locker's PowerShell do. On Windows the end is a real
 * `taskkill /T /F`. The windows are seconds and not milliseconds because a node that starts under
 * load takes a second to say anything, and a window it is inside is what lets the test of the first
 * attempt ending not also end the second.
 */

/** Pids this file started, ended after each test whatever the test did. */
const started: number[] = [];

afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // gone already
    }
  }
});

/** Whether a pid is a running process. */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Waits for a process to be gone, which is later than a signal's being sent. */
async function goneBy(pid: number): Promise<boolean> {
  for (let i = 0; i < 200 && running(pid); i++) {
    await new Promise((done) => setTimeout(done, 25));
  }

  return !running(pid);
}

/**
 * What a run is asked to do: `script` is a node program, and `printed[attempt]` is what each attempt
 * wrote. `heard` is whether it wrote anything, which is the listing's reading of it.
 */
function run(
  script: string,
  options: { attempts: number; deadline?: number; stall: number }
): { printed: string[]; result: Promise<Result>; steps: Step[] } {
  const printed: string[] = [];
  const steps: Step[] = [];
  const result = retryStalled({
    ...options,
    heard: (attempt) => (printed[attempt] ?? '') !== '',
    onStep: (step) => {
      steps.push(step);

      if (step.event === 'spawned' && step.pid !== undefined) {
        started.push(step.pid);
      }
    },
    start: (attempt) => {
      printed[attempt] = '';

      const child = spawn(process.execPath, ['-e', script], {
        env: { ...process.env, ATTEMPT: String(attempt) },
        stdio: ['ignore', 'pipe', 'ignore'],
      });

      child.stdout.on('data', (chunk: Buffer) => void (printed[attempt] += chunk.toString()));

      return child;
    },
  });

  return { printed, result, steps };
}

/** A program that is still running 20 s from now, which is as good as for ever here. */
const HANGS = 'setTimeout(() => {}, 20000)';

describe('a program that says nothing', () => {
  it('should be ended and started again, and answer what the second said, and that it took two', async () => {
    const { printed, result, steps } = run(
      `if (process.env.ATTEMPT === '1') ${HANGS}; else console.log('answered')`,
      { attempts: 2, stall: 4000 }
    );
    const done = await result;
    const [first] = done.ended;

    expect(done.outcome).toBe('exited');
    expect(done.attempts).toBe(2);
    expect(done.attempt).toBe(2);
    expect(printed[2]).toBe('answered\n');
    expect(done.left).toEqual([]);
    // the first was ended, and seen to go, before the second began
    expect(done.ended).toHaveLength(1);
    expect(
      steps.map((step) => `${step.event} ${step.attempt}`).filter((one) => !/heard/.test(one))
    ).toEqual(['spawned 1', 'stalled 1', 'ended 1', 'spawned 2']);
    expect(await goneBy(first!), 'the program that said nothing is gone').toBe(true);
  }, 30_000);

  it('should be tried only as many times as there are attempts, and every one ended', async () => {
    const { result } = run(HANGS, { attempts: 2, stall: 1500 });
    const done = await result;

    expect(done.outcome).toBe('stalled');
    expect(done.attempts).toBe(2);
    expect(done.attempt).toBe(2);
    // both are gone: the last is ended too, so that nothing is left running after the give-up
    for (const pid of done.ended) {
      expect(await goneBy(pid)).toBe(true);
    }

    expect(done.ended).toHaveLength(2);
  }, 30_000);

  it('should be ended at the deadline of the whole run, when that comes before the window', async () => {
    const started = Date.now();
    const { result } = run(HANGS, { attempts: 3, deadline: 2500, stall: 4000 });
    const done = await result;

    expect(done.outcome).toBe('deadline');
    expect(done.attempts).toBe(1);
    // the whole run ended at the deadline and not at the window
    expect(Date.now() - started).toBeLessThan(4000);
    expect(await goneBy(done.child!.pid!), 'the attempt in progress is ended').toBe(true);
  }, 30_000);
});

describe('a program that says something, or ends', () => {
  it('should not be ended for taking long to finish once it has said something', async () => {
    const { printed, result } = run(`console.log('started'); setTimeout(() => {}, 6000)`, {
      attempts: 2,
      stall: 4000,
    });
    const done = await result;

    // the window is for saying something and not for finishing
    expect(done.outcome).toBe('exited');
    expect(done.attempts).toBe(1);
    expect(done.ended).toEqual([]);
    expect(printed[1]).toBe('started\n');
  }, 30_000);

  it('should wait for the close of a program that exited with nothing to say, which is not a stall', async () => {
    // it ends at once and something it started holds its stdout for three seconds more
    const { result } = run(
      `require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 3000)'], { stdio: ['ignore', 'inherit', 'ignore'] }).unref()`,
      { attempts: 2, stall: 1000 }
    );
    const done = await result;

    expect(done.outcome).toBe('exited');
    expect(done.attempts).toBe(1);
    expect(done.ended).toEqual([]);
  }, 30_000);

  it('should not be started again for ending with nothing to say, which is an answer', async () => {
    const { result } = run('process.exit(3)', { attempts: 2, stall: 4000 });
    const done = await result;

    expect(done.outcome).toBe('exited');
    expect(done.code).toBe(3);
    expect(done.attempts).toBe(1);
  }, 30_000);

  it('should fail with the error of a program that could not be started, and not try again', async () => {
    const done = await retryStalled({
      attempts: 2,
      heard: () => false,
      stall: 4000,
      start: () => spawn('no-such-program-sigil-1213', []),
    });

    expect(done.outcome).toBe('failed');
    expect((done.error as NodeJS.ErrnoException).code).toBe('ENOENT');
    expect(done.attempts).toBe(1);
  });
});

describe('how long it may take', () => {
  it('should be every attempt, with the window and the end of each', () => {
    expect(worstCase(15_000, 2)).toBe(2 * (15_000 + END_WAIT));
    expect(worstCase(15_000, 1)).toBe(15_000 + END_WAIT);
  });
});
