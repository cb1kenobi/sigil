import { tempDir } from './temp.ts';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Two REPLs of one app at once must not lose each other's lines, and this is the
 * only test that can say so.
 *
 * `packages/sigil/test/components/repl-history.test.ts` interleaves two histories
 * in one process, which proves the ordering rules and cannot prove the claim: an
 * append is atomic **between processes**, and a trim that rewrites the file under
 * a lock cannot swallow one that is in flight. That is a property of the file
 * system and of processes, so it is asserted with real ones, through the built
 * package's own subpath, which is also why it is in the package whose tests
 * require a build.
 */

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '..');

/**
 * What each of these tests may take before vitest gives up on it, in ms.
 *
 * Not a measure of anything: the shared 10 s default is what a quiet machine needs a few
 * times over, and a loaded Windows runner failed these tests twice (SIG-942) -- once past
 * that default in the multi-process test, spawning five node processes through a scanner,
 * and once on the trim's maximum. The trim test's twenty rewrites are close to it too
 * where a rewrite costs a few hundred milliseconds. What these tests answer is
 * whether a line was lost or a lock stood too long, and a slow runner changes neither, so
 * the limit is only there to end a hang. It is over the 60 s `spawnScript()` gives a child,
 * so a child that hangs is reported by name rather than as a bare timeout.
 */
const HANG = 90_000;

/**
 * The nearest-rank percentile of a sorted list: the smallest value that `fraction` of them
 * are at or under, so 0.95 of twenty is the second-slowest and 0.99 of three hundred leaves
 * three above it.
 */
function quantile(sorted: number[], fraction: number): number {
  return sorted[Math.ceil(sorted.length * fraction) - 1] ?? Number.NaN;
}

/**
 * Prints what a history could not do, in a script. It never throws, so an append that went
 * ahead without its lock would otherwise be told from a lost line by nobody (SIG-1545).
 */
const REPORT = `(error) => console.error('history: ' + (error?.stack ?? error))`;

/** A writer: adds `count` lines named for itself, as fast as it can. */
const WRITER = `
import { createHistory } from '@ttylabs/sigil/components/repl-history';
const [file, name, count, max] = process.argv.slice(1);
const history = createHistory({ file, max: Number(max), onError: ${REPORT} });
for (let i = 0; i < Number(count); i++) {
  history.add(name + '-' + i);
}
`;

/** Rewrites the file `rounds` times, as fast as it can. */
const TRIMMER = `
import { createHistory } from '@ttylabs/sigil/components/repl-history';
const [file, rounds] = process.argv.slice(1);
const history = createHistory({ file, max: 10000, onError: ${REPORT} });
for (let i = 0; i < Number(rounds); i++) {
  history.trim();
  // a trim happens now and then and not back to back: a lock taken again the
  // instant it is let go is one nobody else can ever get. A rewrite is a flushed
  // temporary file and a rename, tens of milliseconds on a Windows runner, so what
  // is left between two of them is what the writers get to work in -- the first
  // version slept two and its 150 rounds were the whole of the test's time there.
  // Written out and not \`sleepSync()\`, which is not a published subpath: this script
  // can import only what an app can, and the helper is internal to the package
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
}
`;

/** Runs a script over a file and says how it ended. */
function spawnScript(script: string, name: string, args: string[]): Promise<number | null> {
  return new Promise((settle, fail) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, '--', ...args], {
      // the package is resolved from the working directory, as an app resolves it
      cwd: cli,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      fail(new Error(`${name} did not finish within 60s`));
    }, 60_000);
    child.stderr.on('data', (chunk: Buffer) => void (stderr += chunk.toString()));
    child.on('error', (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        fail(new Error(`${name} exited ${code}: ${stderr}`));
      }
      if (stderr !== '') {
        console.warn(`${name}: ${stderr}`);
      }
      settle(code);
    });
  });
}

/** Runs a trimmer. */
function trimmer(file: string, rounds: number): Promise<number | null> {
  return spawnScript(TRIMMER, 'trimmer', [file, String(rounds)]);
}

/** Runs a writer and says how it ended. */
function write(file: string, name: string, count: number, max: number): Promise<number | null> {
  return spawnScript(WRITER, `writer ${name}`, [file, name, String(count), String(max)]);
}

/** The entries a file holds. */
function entries(file: string): string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as string);
}

describe('a REPL history trim', { timeout: HANG }, () => {
  it('should take far less than the three seconds a lock may stand before it is taken over', async () => {
    // `STALE_LOCK` in `repl-history.ts`: a holder that is alive is promised that long for
    // a read, a write to a temporary file and a rename, and one that takes longer is robbed
    const staleLock = 3000;
    const { createHistory } = await import('@ttylabs/sigil/components/repl-history');
    const file = join(tempDir('sigil-repl-trim-time-'), 'history');
    const lines = Array.from({ length: 1500 }, (_, i) => `${JSON.stringify(`entry ${i}`)}\n`);
    const took: number[] = [];

    for (let round = 0; round < 20; round++) {
      // made before the file is full, because a history over a full one trims on load and
      // the trim timed would be one that had nothing left to cut
      writeFileSync(file, '');
      const history = createHistory({ file, max: 1000, onError: (error) => void error });
      writeFileSync(file, lines.join(''));
      const started = performance.now();
      history.trim();
      took.push(performance.now() - started);
    }

    took.sort((a, b) => a - b);
    // printed so that a CI log is where the number for a platform comes from: the Windows
    // jobs scan every file this writes, which is the case the margin is sized for
    console.info(
      `trim of 1500 entries to 1000, ${process.platform}: ` +
        `median ${quantile(took, 0.5).toFixed(1)} ms, p95 ${quantile(took, 0.95).toFixed(1)} ms, ` +
        `max ${took.at(-1)?.toFixed(1)} ms`
    );
    // Two readings, and neither is the maximum. The slowest of twenty is one stall on a
    // loaded runner -- 1,520 ms on a Windows job whose median was 326, where the other
    // jobs of the runs read never passed 95 -- and a stall is the machine's, where what
    // every trim costs is the code's. So the median is held to half of `STALE_LOCK`: a
    // typical trim that takes half the window has used the margin the three seconds were
    // sized to, and the loaded runner's was a fifth of it. And the second-slowest is held to
    // the whole of it: a trim that long is one a waiter would have robbed, which is the
    // event this test is about, and one stall in twenty is allowed for
    expect(quantile(took, 0.5)).toBeLessThan(staleLock / 2);
    expect(quantile(took, 0.95)).toBeLessThan(staleLock);
    expect(entries(file)).toHaveLength(1000);
  });
});

describe('a REPL history append', { timeout: HANG }, () => {
  it('should take far less than the three seconds a lock may stand before it is taken over', async () => {
    const staleLock = 3000;
    const { createHistory } = await import('@ttylabs/sigil/components/repl-history');
    const file = join(tempDir('sigil-repl-append-time-'), 'history');
    const errors: unknown[] = [];
    const history = createHistory({ file, max: 10_000, onError: (error) => errors.push(error) });
    const took: number[] = [];

    for (let i = 0; i < 300; i++) {
      const started = performance.now();
      history.add(`entry ${i}`);
      took.push(performance.now() - started);
    }

    took.sort((a, b) => a - b);
    // printed for the reason the trim's time is: an append is a lock taken and released
    // -- a staged file made, linked and removed, then the lock read and deleted -- and
    // each of those calls is a scanned one on the Windows jobs (SIG-780)
    console.info(
      `append of 300 entries, ${process.platform}: ` +
        `median ${quantile(took, 0.5).toFixed(2)} ms, p95 ${quantile(took, 0.95).toFixed(2)} ms, ` +
        `max ${took.at(-1)?.toFixed(2)} ms`
    );
    // a lock that failed is an append that went unlocked, which is not the cycle timed
    expect(errors).toEqual([]);
    // the 99th percentile and not the maximum, for the reason the trim's is read the way it
    // is: three of the three hundred may stall, and an append that is slow in general may not.
    // The worst one seen on a runner was 159 ms against this bound's 1,500
    expect(quantile(took, 0.99)).toBeLessThan(staleLock / 2);
    expect(entries(file)).toHaveLength(300);
  });
});

describe('a REPL history shared by processes', { timeout: HANG }, () => {
  it('should keep every line of four writers appending at once', async () => {
    const file = join(tempDir('sigil-repl-writers-'), 'history');
    const names = ['a', 'b', 'c', 'd'];

    await Promise.all(names.map((name) => write(file, name, 150, 10_000)));

    const held = entries(file);
    expect(held).toHaveLength(600);
    for (const name of names) {
      // each writer's own lines are in the order it wrote them, whatever came between
      const own = held.filter((line) => line.startsWith(`${name}-`));
      expect(own).toEqual(Array.from({ length: 150 }, (_, i) => `${name}-${i}`));
    }
  });

  it('should lose no line to a trim that runs while the others append', async () => {
    const file = join(tempDir('sigil-repl-trim-'), 'history');
    writeFileSync(file, `${JSON.stringify('seed')}\n`);
    const names = ['a', 'b', 'c', 'd'];

    // a fifth process does nothing but rewrite the file as the others append to it.
    // Its cap is far over what is there, so every rewrite holds every line it read --
    // which is what makes a line lost to one a line lost to the rewrite, and not to
    // the cap
    await Promise.all([...names.map((name) => write(file, name, 150, 10_000)), trimmer(file, 40)]);

    const held = entries(file);
    // all four at once, so that a failure says whether one writer lost its lines or all did
    expect(
      Object.fromEntries(
        names.map((name) => [name, held.filter((line) => line.startsWith(`${name}-`))])
      )
    ).toEqual(
      Object.fromEntries(
        names.map((name) => [name, Array.from({ length: 150 }, (_, i) => `${name}-${i}`)])
      )
    );
  });
});
