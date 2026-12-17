import { tempDir } from './temp.js';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * What ends a run that has gone silent, and names the file (SIG-1254): the reporter
 * `scripts/test-stall-reporter.mjs`, which the `Test` workflow switches on with
 * `SIGIL_TEST_STALL_MS`. See "A run that goes silent is ended, and says which file"
 * in `packages/sigil/src/testing/AGENTS.md`.
 *
 * A reporter is only run by a vitest, so this runs one of its own over
 * `test/fixtures/test-stall/`: a file with a test that blocks its worker thread in
 * a synchronous spawn (the shape of the hang this is for), a file that does not, and
 * the same two with nothing blocking as the control. The limit is a second and a
 * half, so the run that must end takes a few seconds and the block it would
 * otherwise wait out is a minute.
 */
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const fixtures = join(here, 'fixtures', 'test-stall');

const require = createRequire(import.meta.url);
const vitestPackage = require.resolve('vitest/package.json');
const vitest = join(
  dirname(vitestPackage),
  (JSON.parse(readFileSync(vitestPackage, 'utf-8')) as { bin: { vitest: string } }).bin.vitest
);

/** How long the fixtures' run may be silent before the reporter ends it, in ms. */
const STALL_MS = 1500;

/**
 * How long a run that is expected to end gets, in `beforeAll`. It is a vitest
 * starting cold, a second or two on a quiet machine and several times that on a
 * Windows runner, and it must stay under the block's own minute so that a reporter
 * that does nothing fails the elapsed-time check and not this one.
 */
const RUNS_TIMEOUT = 120_000;

interface Ran {
  code: number | null;
  signal: NodeJS.Signals | null;
  seconds: number;
  stdout: string;
  stderr: string;
}

/** The environment a nested vitest gets: the worker's own, less what says it is one of vitest's and what decides colors. */
function clean(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        !entry[0].toUpperCase().startsWith('VITEST') &&
        !entry[0].startsWith('SIGIL_TEST_') &&
        !['FORCE_COLOR', 'NO_COLOR', 'CI', 'GITHUB_ACTIONS'].includes(entry[0])
    )
  );
}

/**
 * Runs the fixtures' vitest, blocking in one test in the way `blocks` says: `child` is a
 * `spawnSync` of a child the reporter can list and end, and `fifo` is a read that nothing
 * the reporter can see is holding, and `orphan` is a `spawnSync` of a shell that exits and leaves
 * a process behind that holds its pipes.
 */
function run(blocks: false | 'child' | 'fifo' | 'orphan'): Promise<Ran> {
  const dir = tempDir('sigil-test-stall-');
  const began = Date.now();

  return new Promise((settle, fail) => {
    const child = spawn(
      process.execPath,
      [vitest, 'run', '--config', join(fixtures, 'vitest.config.ts'), '--root', fixtures],
      {
        env: {
          ...clean(),
          NO_COLOR: '1',
          SIGIL_TEST_STALL_CACHE: join(dir, 'cache'),
          SIGIL_TEST_STALL_MS: String(STALL_MS),
          ...(blocks ? { SIGIL_STALL_FIXTURE_BLOCKS: blocks } : {}),
          SIGIL_STALL_FIXTURE_FIFO: join(dir, 'fifo'),
        },
        // a process group of its own on POSIX, which is what the reporter finds a reparented
        // process by: three runs at once in this one's group would find one another's
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', fail);
    child.on('close', (code, signal) =>
      settle({
        code,
        signal,
        seconds: (Date.now() - began) / 1000,
        stdout: Buffer.concat(out).toString('utf-8'),
        stderr: Buffer.concat(err).toString('utf-8'),
      })
    );
  });
}

/**
 * Runs the `child` fixture in a process group whose leader is a process of pid 1's, which is
 * what the top of a CI step can be (a runner started as a service), and says whether the
 * leader outlived the run. A reporter that treats "in vitest's group, reparented to pid 1" as
 * its own leftover ends the leader as well.
 *
 * Three processes, because the leader has to be a group leader (`detached`) whose parent has
 * gone, and the vitest has to be in its group, which it is by not being `detached` itself: a
 * launcher starts the leader and exits, and the leader runs vitest and writes `done` when
 * that has ended, which it can only do if it is still there.
 */
async function leaderSurvives(): Promise<boolean> {
  const dir = tempDir('sigil-test-stall-leader-');
  const done = join(dir, 'done');
  const leader = join(dir, 'leader.mjs');
  const launcher = join(dir, 'launcher.mjs');

  writeFileSync(
    leader,
    "import { spawn } from 'node:child_process';\n" +
      "import { writeFileSync } from 'node:fs';\n" +
      'const [vitest, config, root, done] = process.argv.slice(2);\n' +
      "const child = spawn(process.execPath, [vitest, 'run', '--config', config, '--root', root], { env: process.env, stdio: 'ignore' });\n" +
      "child.on('close', () => writeFileSync(done, 'done'));\n"
  );
  writeFileSync(
    launcher,
    "import { spawn } from 'node:child_process';\n" +
      "spawn(process.execPath, process.argv.slice(2), { detached: true, stdio: 'ignore' }).unref();\n"
  );
  spawnSync(
    process.execPath,
    [launcher, leader, vitest, join(fixtures, 'vitest.config.ts'), fixtures, done],
    {
      env: {
        ...clean(),
        NO_COLOR: '1',
        SIGIL_TEST_STALL_CACHE: join(dir, 'cache'),
        SIGIL_TEST_STALL_MS: String(STALL_MS),
        SIGIL_STALL_FIXTURE_BLOCKS: 'child',
      },
    }
  );

  // the nested run ends in a few seconds, and the fixture's own block is a minute
  for (const until = Date.now() + 40_000; Date.now() < until && !existsSync(done);) {
    await new Promise((settle) => setTimeout(settle, 100));
  }

  return existsSync(done);
}

describe('the reporter that ends a run that has gone silent', () => {
  let blocked: Ran;
  let control: Ran;
  let fifo: Ran | undefined;
  let orphan: Ran | undefined;
  let survived = false;

  beforeAll(async () => {
    [blocked, control, fifo, orphan, survived] = await Promise.all([
      run('child'),
      run(false),
      process.platform === 'win32' ? undefined : run('fifo'),
      process.platform === 'win32' ? undefined : run('orphan'),
      process.platform === 'win32' ? true : leaderSurvives(),
    ]);
  }, RUNS_TIMEOUT);

  it('should end a run whose worker is blocked in a call nothing can time out', () => {
    // the block is a minute: ending in under that is the reporter's doing, and a
    // run that was left to finish would have exited 0. It is ended by a signal on
    // POSIX, which is a null code, and by `taskkill` on Windows
    expect(blocked.code === 0 && blocked.signal === null).toBe(false);
    expect(blocked.seconds).toBeLessThan(50);
    expect(blocked.stderr).toContain('[stalled test run]');
    expect(blocked.stderr).toContain(`SIGIL_TEST_STALL_MS=${STALL_MS}`);
  });

  it('should name the file and the test it was waiting for', () => {
    expect(blocked.stderr).toContain(
      'file started and not finished: test-stall-fixture blocks.fixture.ts'
    );
    expect(blocked.stderr).toContain(
      'blocked in test: test-stall-fixture blocks.fixture.ts > a file that may block > should wait on a child that does not exit, in a call nothing can time out'
    );
    // the file that did not block is not named as stuck
    expect(blocked.stderr).not.toContain(
      'file started and not finished: test-stall-fixture other.fixture.ts'
    );
  });

  it.skipIf(process.platform === 'win32')('should list the child the worker is waiting on', () => {
    // a hung synchronous spawn is a child that did not exit, and its state and age
    // are what say whether it is stuck or only slow
    expect(blocked.stderr).toMatch(/processes below vitest \(pid \d+\)/);
    expect(blocked.stderr).toMatch(/\d+\s+\d+\s+\S+\s+\S+\s+\S*node\S*\s.*setTimeout/);
  });

  it.skipIf(process.platform === 'win32')(
    'should end a run whose worker is blocked in a read that no child of vitest holds',
    () => {
      // `process.exit()` joins the worker threads and cannot join one blocked in a read of a
      // FIFO, so a reporter that ended the run by it would print this and then hang
      expect(fifo?.seconds).toBeLessThan(50);
      expect(fifo?.code === 0 && fifo?.signal === null).toBe(false);
      expect(fifo?.stderr).toContain('[stalled test run]');
      expect(fifo?.stderr).toContain(
        'blocked in test: test-stall-fixture blocks.fixture.ts > a file that may block > should wait on a child'
      );
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should list and end a process the blocked spawn waits on that its shell left behind',
    () => {
      // `sh -c 'sleep &'` exits at once and the sleep, reparented to pid 1, holds the pipes
      // the `spawnSync()` waits to see close: no child of vitest is in the way, and it
      // is the shape a worker's orphan has
      expect(orphan?.seconds).toBeLessThan(50);
      expect(orphan?.stderr).toMatch(/sleep 60.*reparented to pid 1/);
    }
  );

  it('should not end the process that started the run, though it is reparented to pid 1 in the same group', () => {
    // the top process of a CI step can be a group leader whose parent is pid 1, and it is
    // vitest's ancestor, so no orphan of this run's
    expect(survived).toBe(true);
  });

  it('should say nothing, and end nothing, in a run that does not stall', () => {
    expect(control.code).toBe(0);
    expect(control.stderr).not.toContain('[stalled test run]');
    expect(control.stdout).toContain('2 passed');
  });
});

describe('the root config', () => {
  it('should add the reporter only when a run names a limit', () => {
    // asked of the config itself, as `vitest` reads it, because that is where the decision is
    const reporters = (env: Record<string, string>): unknown => {
      const result = spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `const { default: config } = await import(${JSON.stringify(pathToFileURL(join(root, 'vitest.config.ts')).href)});` +
            'console.log(JSON.stringify(config.test.reporters ?? null));',
        ],
        { cwd: root, encoding: 'utf-8', env: { ...clean(), GITHUB_ACTIONS: '', ...env } }
      );
      expect(result.stderr).toBe('');
      return JSON.parse(result.stdout);
    };
    const file = join(tempDir('sigil-test-stall-'), 'd.json');
    const stall = './scripts/test-stall-reporter.mjs';

    expect(reporters({})).toBeNull();
    // nothing that is not a positive number of milliseconds turns it on
    expect(reporters({ SIGIL_TEST_STALL_MS: '0' })).toBeNull();
    expect(reporters({ SIGIL_TEST_STALL_MS: 'soon' })).toBeNull();
    expect(reporters({ SIGIL_TEST_STALL_MS: '600000' })).toEqual([
      expect.stringMatching(/^(default|minimal)$/),
      stall,
    ]);
    // and it sits beside the durations reporter and vitest's own list rather than replacing either
    expect(reporters({ SIGIL_TEST_STALL_MS: '600000', SIGIL_TEST_DURATIONS: file })).toEqual([
      expect.stringMatching(/^(default|minimal)$/),
      './scripts/test-durations-reporter.mjs',
      stall,
    ]);
    expect(reporters({ SIGIL_TEST_STALL_MS: '600000', GITHUB_ACTIONS: 'true' })).toEqual([
      expect.stringMatching(/^(default|minimal)$/),
      'github-actions',
      stall,
    ]);
  });
});
