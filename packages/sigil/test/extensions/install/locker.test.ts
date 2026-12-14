import { writeExecutable } from '../../executable.js';
import { tempDir } from '../../temp.js';
import { lockEnv, lockWait, pidsOf, stepsOf } from './locker.js';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * The locker, with PowerShell replaced by a shell script (SIG-1213).
 *
 * `real-busy.test.ts` runs the locker against a real PowerShell, on Windows only, which is the only
 * place a file can be opened with no sharing. What the locker does around it -- the marks, the wait,
 * ending a PowerShell that said nothing and starting another, giving up after the last, reporting
 * why -- does not depend on which program that is, so it runs here on a machine that has a shell:
 * the stand-in writes the files the script would. A `.cmd` cannot be spawned by node without a
 * shell and the locker spawns its PowerShell directly, so this is not Windows' test, and the real
 * one is.
 */
const WINDOWS = process.platform === 'win32';

let box: string;
let pids: string;
const started: number[] = [];

beforeEach(() => {
  box = tempDir('sigil-locker-');
  pids = join(box, 'holders.log');
  writeFileSync(pids, '');
});

afterEach(() => {
  // the locker and the stand-ins hold for 10 minutes if nobody ends them
  for (const pid of [...started.splice(0), ...pidsOf(box, 'spawned')]) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // gone already
    }
  }
});

/** A program that says what a PowerShell running the script would: it began, and it holds the lock. */
const TAKES = `#!/bin/sh
if [ "$HOLD_STALL" = "$HOLD_ATTEMPT" ]; then exec sleep 600; fi
echo $$ >> "$HOLD_BEGAN"
printf locked > "$HOLD_SAID"
exec sleep 600
`;

/** A program that says nothing, ever. */
const SILENT = `#!/bin/sh
exec sleep 600
`;

/** Starts the locker over a stand-in, and answers what it said once it has. */
async function locked(
  stand: string,
  options: { stall?: string; wait: number }
): Promise<{ said: string; steps: string }> {
  const bin = join(box, 'bin');

  mkdirSync(bin);
  writeExecutable(join(bin, 'powershell'), stand);

  const env = lockEnv(box, join(box, 'file'), {
    ...options,
    pids,
    powershell: join(bin, 'powershell'),
  });
  const child = spawn(process.execPath, [env.HOLD_LOCKER as string], {
    env: { ...process.env, ...env },
    stdio: 'ignore',
  });

  started.push(child.pid!);

  const until = Date.now() + lockWait(options.wait);
  const answer = join(box, 'locked');

  while (Date.now() < until && (!existsSync(answer) || readFileSync(answer, 'utf-8') === '')) {
    await new Promise((done) => setTimeout(done, 50));
  }

  return { said: existsSync(answer) ? readFileSync(answer, 'utf-8') : '', steps: stepsOf(box) };
}

describe.skipIf(WINDOWS)('the locker over a stand-in for PowerShell', () => {
  it('should say it has the lock once the first PowerShell does, and start no second', async () => {
    const { said, steps } = await locked(TAKES, { wait: 5000 });

    expect(said, steps).toBe('locked');
    expect(pidsOf(box, 'spawned')).toHaveLength(1);
    expect(pidsOf(box, 'began')).toEqual(pidsOf(box, 'spawned'));
    expect(pidsOf(box, 'ended')).toEqual([]);
  }, 30_000);

  it('should end a PowerShell that said nothing and take the lock with a second', async () => {
    // the first sleeps before its first line, which is what a hung one is from outside
    const { said, steps } = await locked(TAKES, { stall: '1', wait: 1500 });
    const spawned = pidsOf(box, 'spawned');

    expect(said, steps).toBe('locked');
    // two were started, only the second ran a line of its script, and the locker saw the first go
    expect(spawned).toHaveLength(2);
    expect(pidsOf(box, 'began')).toEqual([spawned[1]]);
    expect(pidsOf(box, 'ended')).toEqual([spawned[0]]);
    // and it was not left to be ended after the test: it was seen to be gone
    expect(readFileSync(pids, 'utf-8')).toBe('');
  }, 30_000);

  it('should give up after the last attempt and say how many there were and for how long', async () => {
    const { said, steps } = await locked(SILENT, { wait: 1500 });

    expect(said, steps).toBe('failed: PowerShell said nothing for 1500 ms, 2 times');
    expect(pidsOf(box, 'spawned')).toHaveLength(2);
    expect(pidsOf(box, 'began')).toEqual([]);
    expect(pidsOf(box, 'ended')).toEqual(pidsOf(box, 'spawned'));
  }, 30_000);
});
