import { until } from '../until.js';
import { HOLDS_PIPES } from './grandchild.js';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * What a grandchild does when its parent leaves, which is what `HOLDS_PIPES` is for (SIG-833):
 * on Windows one that a node parent starts without `detached` is killed with that parent, so it
 * cannot hold a pipe past the child's exit, and one that is `detached` goes on. A parent that is not
 * node (a shell) was not measured.
 */

const dirs: string[] = [];
const pids: number[] = [];

afterEach(() => {
  for (const pid of pids.splice(0)) {
    try {
      process.kill(pid);
    } catch {
      // it is gone already, which is the case for a grandchild that died with its parent
    }
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Whether a process with this pid is running. */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Runs a parent that starts a grandchild, waits until the grandchild is writing a heartbeat,
 * and leaves. Resolves once the parent is gone and a little longer, with whether the
 * grandchild was still running.
 *
 * @param spawnOption - The text of the property the parent gives `spawn()` for the grandchild.
 */
async function survives(spawnOption: string): Promise<boolean> {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-grandchild-'));
  dirs.push(dir);
  const beat = join(dir, 'beat');
  const pidFile = join(dir, 'pid');
  const grandchild = `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => fs.writeFileSync(${JSON.stringify(beat)}, 'x'), 20); setTimeout(() => process.exit(0), 10000)`;
  const parent = `const fs = require('node:fs'); require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { ${spawnOption}stdio: 'ignore' }).unref(); const w = setInterval(() => { if (fs.existsSync(${JSON.stringify(beat)})) clearInterval(w); }, 10);`;
  const child = spawn(process.execPath, ['-e', parent], { stdio: 'ignore' });
  await new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const pid = Number(readFileSync(pidFile, 'utf8'));
  pids.push(pid);
  // long enough for the platform to have ended it, if it is going to: on Windows that is the job
  // object closing with the parent's process, which is not later than its exit event
  await new Promise((resolve) => setTimeout(resolve, 500));
  return running(pid);
}

describe('a grandchild its parent has left', () => {
  it('should be left running when it is detached, wherever it is', async () => {
    expect(await survives('detached: true, ')).toBe(true);
  }, 15_000);

  it('should be left running as the tests give it, which holds the host pipes', async () => {
    expect(await survives(HOLDS_PIPES)).toBe(true);
  }, 15_000);

  // not on POSIX, where nothing ends a child because its parent has: that is what the first
  // two are for, and what this one is not about
  it.skipIf(process.platform !== 'win32')(
    'should be ended with its parent on Windows when it is not detached',
    async () => {
      expect(await survives('')).toBe(false);
    },
    15_000
  );
});

describe('a flood into a pipe nobody reads', () => {
  // which is why `should report the exit at the cap although the pipes never go quiet` is skipped
  // on Windows: it needs a grandchild that can say its pipe is full, and one there cannot (SIG-833)
  it(`should ${process.platform === 'win32' ? 'stop' : 'not stop'} the loop of the process writing it`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-flood-'));
    dirs.push(dir);
    const started = join(dir, 'started');
    const beat = join(dir, 'beat');
    const script = [
      `const fs = require('node:fs');`,
      `fs.writeFileSync(${JSON.stringify(started)}, '');`,
      `const b = 'x'.repeat(4096); const go = () => { while (process.stdout.write(b)); };`,
      `process.stdout.on('drain', go);`,
      `setInterval(() => fs.writeFileSync(${JSON.stringify(beat)}, ''), 5);`,
      `go();`,
      `setTimeout(() => process.exit(0), 10000);`,
    ].join('\n');
    const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'] });
    // nothing reads it, so the pipe fills
    child.stdout.pause();
    try {
      const giveUp = performance.now() + 5000;
      while (!existsSync(started)) {
        if (performance.now() > giveUp) {
          throw new Error('the process never started');
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (process.platform === 'win32') {
        // the loop is expected to be stopped, so there is no tick to wait for: a second is long
        // enough for a pipe to fill many times over and for a loop that is running to have ticked
        await new Promise((resolve) => setTimeout(resolve, 1000));
      } else {
        // the loop is expected to tick, so what is waited for is the tick and not a length of
        // time a loaded runner is free to overrun (SIG-1241)
        await until(() => expect(existsSync(beat), 'the loop never ticked').toBe(true));
      }

      // a stdout pipe is written with blocking writes on Windows, so the first `write()` that finds
      // the pipe full never returns and the timer is never reached; elsewhere it returns `false`
      // on POSIX the wait above has asserted it already, so this one is what Windows is held to
      expect(existsSync(beat)).toBe(process.platform !== 'win32');
    } finally {
      child.kill();
      child.stdout.destroy();
    }
  }, 15_000);
});
