import { childEnv, measureSpawn, runOnce } from './spawn.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A directory for one test, and the log file that its children append to. */
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-spawn-test-'));
  dirs.push(dir);
  return join(dir, 'log');
}

/**
 * A command that appends one line to the log and exits: its name, whether node
 * was told to load a preload, and whether a memory file was named. Written with
 * `require` because `-e` is CommonJS.
 */
function logging(name, log, extra = {}) {
  const code = `
    const { appendFileSync } = require('node:fs');
    const preloaded = (process.env.NODE_OPTIONS ?? '').includes('rss-preload');
    appendFileSync(process.env.LOG, [process.argv[1], preloaded, !!process.env.SIGIL_BENCH_RSS_FILE].join(' ') + '\\n');
    ${extra.body ?? ''}
  `;
  return {
    name,
    command: process.execPath,
    args: ['-e', code, name],
    env: { LOG: log },
    ...extra.spec,
  };
}

/** @returns {string[][]} Each line of the log, split. */
function lines(log) {
  return readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => line.split(' '));
}

const none = { rssRuns: 0 };

describe('measureSpawn', () => {
  it('should run every command in every round, in an order that rotates', async () => {
    const log = scratch();

    await measureSpawn({
      commands: [logging('a', log), logging('b', log)],
      rounds: 3,
      runs: 2,
      warmup: 0,
      ...none,
    });

    const order = lines(log).map(([name]) => name);
    expect(order.filter((name) => name === 'a')).toHaveLength(6);
    expect(order.filter((name) => name === 'b')).toHaveLength(6);
    // each pair of runs is one of each, and which goes first changes: a fixed
    // order would put whatever is listed last at the end of every slowdown
    const pairs = [];
    for (let i = 0; i < order.length; i += 2) {
      pairs.push(order.slice(i, i + 2).join(''));
    }
    expect(new Set(pairs)).toStrictEqual(new Set(['ab', 'ba']));
    expect(order.slice(0, 4).join('')).toBe('abba');
  });

  it('should run the warmup rounds and not record them', async () => {
    const log = scratch();

    const [a] = await measureSpawn({
      commands: [logging('a', log)],
      rounds: 2,
      runs: 3,
      warmup: 2,
      ...none,
    });

    expect(lines(log)).toHaveLength(2 + 2 * 3);
    expect(a.timing.n).toBe(6);
    expect(a.rounds).toHaveLength(2);
  });

  it('should time a command that takes longer as longer', async () => {
    const [quick, slow] = await measureSpawn({
      commands: [
        { name: 'quick', command: process.execPath, args: ['-e', '0'] },
        { name: 'slow', command: process.execPath, args: ['-e', 'setTimeout(() => {}, 150)'] },
      ],
      rounds: 2,
      runs: 1,
      warmup: 0,
      ...none,
    });

    expect(slow.timing.median).toBeGreaterThanOrEqual(150);
    expect(quick.timing.median).toBeLessThan(slow.timing.median);
  });

  it('should read memory from runs of their own, and never from a timed one', async () => {
    const log = scratch();

    const [a] = await measureSpawn({
      commands: [logging('a', log)],
      rounds: 2,
      runs: 1,
      warmup: 1,
      rssRuns: 3,
    });

    const all = lines(log);
    // the warmup and the two timed rounds are left as they were: no preload, no file
    expect(all.slice(0, 3)).toStrictEqual([
      ['a', 'false', 'false'],
      ['a', 'false', 'false'],
      ['a', 'false', 'false'],
    ]);
    // and the three memory runs after them carry both
    expect(all.slice(3)).toStrictEqual([
      ['a', 'true', 'true'],
      ['a', 'true', 'true'],
      ['a', 'true', 'true'],
    ]);
    expect(a.timing.n).toBe(2);
    expect(a.rss?.n).toBe(3);
  });

  it('should report the peak memory of the child, not of the harness', async () => {
    const [small, big] = await measureSpawn({
      commands: [
        { name: 'small', command: process.execPath, args: ['-e', '0'] },
        {
          name: 'big',
          command: process.execPath,
          // 200 MiB touched and then released: the peak is what is read, so
          // letting go of it before exit does not hide it
          args: ['-e', 'let b = Buffer.alloc(200 * 1024 * 1024, 1); b = null; global.gc?.()'],
        },
      ],
      rounds: 1,
      runs: 1,
      warmup: 0,
      rssRuns: 2,
    });

    expect(small.rss.median).toBeGreaterThan(10 * 1024 * 1024);
    expect(big.rss.median - small.rss.median).toBeGreaterThan(150 * 1024 * 1024);
  });

  it('should not count what the harness held when it spawned the child', async () => {
    // Linux carries ru_maxrss across exec, so a child read at least the harness's
    // resident size: every row of a whole run was about 300 MB, `node -e ''` included
    const held = Buffer.alloc(300 * 1024 * 1024, 1);
    const harness = process.memoryUsage().rss;
    expect(harness).toBeGreaterThan(300 * 1024 * 1024);
    const [small] = await measureSpawn({
      commands: [{ name: 'small', command: process.execPath, args: ['-e', '0'] }],
      rounds: 1,
      runs: 1,
      warmup: 0,
      rssRuns: 2,
    });

    // read after the spawns, so the allocation is still held while they run
    expect(held.at(-1)).toBe(1);
    expect(small.rss.median).toBeGreaterThan(10 * 1024 * 1024);
    expect(small.rss.median).toBeLessThan(harness - 200 * 1024 * 1024);
  });

  it('should not count a process the command started in turn as the command', async () => {
    // the environment is inherited, so a node that a launcher starts would write the
    // memory file too. This child hands a 300 MiB grandchild the file and then takes
    // the variable away from itself, so the only writer left is the grandchild
    const code = `
      const { execFileSync } = require('node:child_process');
      execFileSync(process.execPath, ['-e', 'let b = Buffer.alloc(300 * 1024 * 1024, 1); b = null']);
      delete process.env.SIGIL_BENCH_RSS_FILE;
    `;

    const [launcher] = await measureSpawn({
      commands: [{ name: 'launcher', command: process.execPath, args: ['-e', code] }],
      rounds: 1,
      runs: 1,
      warmup: 0,
      rssRuns: 2,
    });

    expect(launcher.rss).toBeUndefined();
  });

  it('should keep NODE_OPTIONS the command already had', async () => {
    const log = scratch();
    const code = `require('node:fs').appendFileSync(process.env.LOG, process.env.NODE_OPTIONS + '\\n')`;

    await measureSpawn({
      commands: [
        {
          name: 'a',
          command: process.execPath,
          args: ['-e', code],
          env: { LOG: log, NODE_OPTIONS: '--max-old-space-size=64' },
        },
      ],
      rounds: 1,
      runs: 1,
      warmup: 0,
      rssRuns: 1,
    });

    const [timed, measured] = readFileSync(log, 'utf8').trim().split('\n');
    expect(timed).toBe('--max-old-space-size=64');
    expect(measured).toMatch(/^--max-old-space-size=64 --import=file:.*rss-preload\.mjs$/);
  });

  it('should fail a command that exits with a code it did not expect, with what it said', async () => {
    await expect(
      measureSpawn({
        commands: [
          {
            name: 'broken',
            command: process.execPath,
            args: ['-e', 'console.error("no such flag"); process.exit(2)'],
          },
        ],
        rounds: 1,
        warmup: 0,
        ...none,
      })
    ).rejects.toThrow(/broken exited 2 where 0 was expected[\s\S]*no such flag/);
  });

  it('should accept the exit code a command is expected to have', async () => {
    const [a] = await measureSpawn({
      commands: [
        { name: 'a', command: process.execPath, args: ['-e', 'process.exit(3)'], expectExit: 3 },
      ],
      rounds: 1,
      runs: 1,
      warmup: 0,
      ...none,
    });

    expect(a.timing.n).toBe(1);
  });

  it('should kill a command that does not exit', async () => {
    await expect(
      measureSpawn({
        commands: [
          { name: 'hang', command: process.execPath, args: ['-e', 'setTimeout(() => {}, 60000)'] },
        ],
        rounds: 1,
        warmup: 0,
        timeoutMs: 300,
        ...none,
      })
    ).rejects.toThrow('hang did not exit within 300 ms');
  });

  it('should not wait for a grandchild that holds the pipes after the timeout', async () => {
    // `close` waits for the pipes; a grandchild that inherited them outlives the kill. This one
    // lives for as long as a file exists, so that the test asks whether runOnce() came back while it was
    // still holding them and not how long that took, which was under 3000 ms against a grandchild
    // of 4000 and was a race a busy runner could lose (SIG-1331). The grandchild gives up by
    // itself after a minute, so a failed test leaves nothing behind.
    const hold = scratch();
    writeFileSync(hold, '');
    const grandchild = `const { existsSync } = require('node:fs'); setInterval(() => { if (!existsSync(${JSON.stringify(hold)})) process.exit(0); }, 20); setTimeout(() => process.exit(0), 60000)`;
    const code = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'inherit' }); setTimeout(() => {}, 60000)`;
    const waiting = Symbol('still waiting for the pipes');
    /** @type {NodeJS.Timeout | undefined} */
    let timer;
    const gaveUp = new Promise((resolve) => {
      timer = setTimeout(resolve, 20_000, waiting);
    });

    try {
      const outcome = await Promise.race([
        runOnce(
          { name: 'holder', command: process.execPath, args: ['-e', code] },
          { stdio: 'pipe', timeoutMs: 300 }
        ).then(
          () => 'exited',
          (error) => error.message
        ),
        gaveUp,
      ]);

      expect(outcome).toBe('holder did not exit within 300 ms');
    } finally {
      clearTimeout(timer);
      // however it ended, so that the grandchild is not left holding the pipes
      rmSync(hold, { force: true });
    }
  });

  it('should say what a memory run exited with when it was not what was expected', async () => {
    await expect(
      measureSpawn({
        commands: [
          { name: 'e3', command: process.execPath, args: ['-e', 'process.exit(4)'], expectExit: 3 },
        ],
        rounds: 1,
        warmup: 0,
        rssRuns: 1,
      })
    ).rejects.toThrow(/e3 exited 4 where 3 was expected/);
  });

  it('should refuse commands with one name, and numbers that are not counts', async () => {
    const spec = { name: 'a', command: process.execPath, args: ['-e', '0'] };

    await expect(measureSpawn({ commands: [spec, spec] })).rejects.toThrow('its own name');
    await expect(measureSpawn({ commands: [spec], rounds: 0 })).rejects.toThrow('rounds');
    await expect(measureSpawn({ commands: [] })).rejects.toThrow('at least one');
  });
});

describe('childEnv', () => {
  it('should replace the spelling a Windows variable already has instead of adding another', () => {
    const base = { Path: 'C:\\a', Other: 'x' };

    expect(childEnv({ PATH: 'C:\\b' }, base, 'win32')).toStrictEqual({ Path: 'C:\\b', Other: 'x' });
    // elsewhere a name has a case, and two spellings are two variables
    expect(childEnv({ PATH: '/b' }, { Path: '/a' }, 'linux')).toStrictEqual({
      Path: '/a',
      PATH: '/b',
    });
  });

  it('should take a variable away when it is undefined', () => {
    expect(childEnv({ GONE: undefined }, { gone: '1', kept: '3' }, 'win32')).toStrictEqual({
      kept: '3',
    });
  });
});

describe('runOnce', () => {
  it('should lay a command env over this process, and let undefined take a variable away', async () => {
    process.env.SIGIL_BENCH_PROBE = 'inherited';
    try {
      const code = 'console.log(process.env.SIGIL_BENCH_PROBE ?? "unset", process.env.OTHER)';
      const kept = await runOnce(
        { name: 'p', command: process.execPath, args: ['-e', code], env: { OTHER: 'x' } },
        { stdio: 'pipe' }
      );
      const removed = await runOnce(
        {
          name: 'p',
          command: process.execPath,
          args: ['-e', code],
          env: { SIGIL_BENCH_PROBE: undefined },
        },
        { stdio: 'pipe' }
      );

      expect(kept.stdout.trim()).toBe('inherited x');
      expect(removed.stdout.trim()).toBe('unset undefined');
    } finally {
      delete process.env.SIGIL_BENCH_PROBE;
    }
  });
});
