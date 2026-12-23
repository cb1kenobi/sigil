import { writeExecutable } from '../../sigil/test/executable.ts';
import { tempDir } from './temp.js';
import { spawn, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * What CI keeps of every test's duration, which is two files: the reporter,
 * `scripts/test-durations-reporter.mjs`, that writes one JSON file per run, and
 * `scripts/test-durations.mjs`, that reads a directory of them back. See "Every
 * test's duration is kept in CI" in `packages/sigil/src/testing/AGENTS.md`.
 *
 * The reporter is proven by a vitest of its own over `test/fixtures/test-durations/`,
 * since a reporter is only run by one. The reader is run as a person runs it, with
 * `--offline` over a directory this test writes, so that it needs no `gh` and no
 * network.
 */
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const fixtures = join(here, 'fixtures', 'test-durations');
const reader = join(root, 'scripts', 'test-durations.mjs');

const platformSkips = join(root, 'scripts', 'platform-skips.mjs');
const { PLATFORM_SILENT } = (await import(pathToFileURL(platformSkips).href)) as {
  PLATFORM_SILENT: string;
};

const require = createRequire(import.meta.url);
const vitestPackage = require.resolve('vitest/package.json');
const vitest = join(
  dirname(vitestPackage),
  (JSON.parse(readFileSync(vitestPackage, 'utf-8')) as { bin: { vitest: string } }).bin.vitest
);

/**
 * How long the two runs get between them, in `beforeAll`: each is a vitest
 * starting cold, a second or two on a quiet machine and several times that on a
 * Windows runner. A margin and not a measurement.
 */
const RUNS_TIMEOUT = 120_000;

interface Artifact {
  format: number;
  notes?: boolean;
  runner?: unknown;
  runnerEnvironment?: unknown;
  node: string;
  platform: string;
  vitest: string;
  reason: string;
  cost: number;
  modules: {
    project: string;
    file: string;
    ms: number;
    tests: ([string, string, number, number] | [string, string, number, number, string[]])[];
  }[];
}

interface Ran {
  file: string;
  stdout: string;
  stderr: string;
}

/**
 * The environment a nested vitest gets: the worker's own, less what says it is one
 * of vitest's and what decides its colors. `CI` and, on Windows, the platform turn
 * color on, and with it every duration is split from its unit by an escape code, so
 * the console comparison cannot normalize it; no color is what the run is given.
 */
function clean(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        !entry[0].toUpperCase().startsWith('VITEST') &&
        ![
          'SIGIL_TEST_DURATIONS',
          'SIGIL_TEST_STALL_MS',
          'SIGIL_TEST_STALL_DIR',
          // the runner this suite is on is not the one the fixtures' run is told it is on
          'RUNNER_NAME',
          'RUNNER_ENVIRONMENT',
          'FORCE_COLOR',
          'NO_COLOR',
          'CI',
        ].includes(entry[0])
    )
  );
}

/**
 * Runs the fixtures' vitest, naming `SIGIL_TEST_DURATIONS` unless `named` is false, and with
 * `extra` added to its environment.
 */
function run(named: boolean, extra: Record<string, string> = {}): Promise<Ran> {
  const dir = tempDir('sigil-test-durations-');
  const file = join(dir, 'out', 'durations.json');
  return new Promise((settle, fail) => {
    const child = spawn(
      process.execPath,
      [vitest, 'run', '--config', join(fixtures, 'vitest.config.ts'), '--root', fixtures],
      {
        env: {
          ...clean(),
          NO_COLOR: '1',
          SIGIL_TEST_DURATIONS_CACHE: join(dir, 'cache'),
          ...(named ? { SIGIL_TEST_DURATIONS: file } : {}),
          ...extra,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', fail);
    child.on('close', () =>
      settle({
        file,
        stdout: Buffer.concat(out).toString('utf-8'),
        stderr: Buffer.concat(err).toString('utf-8'),
      })
    );
  });
}

describe('the reporter that keeps every test duration', () => {
  let named: Ran;
  let unnamed: Ran;
  let artifact: Artifact;
  let onRunner: Ran;
  let blank: Ran;

  beforeAll(async () => {
    [named, unnamed, onRunner, blank] = await Promise.all([
      run(true),
      run(false),
      run(true, { RUNNER_NAME: 'yojimbo-2', RUNNER_ENVIRONMENT: 'self-hosted' }),
      // a variable that is set and empty is not a name
      run(true, { RUNNER_NAME: '', RUNNER_ENVIRONMENT: '' }),
    ]);
    artifact = JSON.parse(readFileSync(named.file, 'utf-8')) as Artifact;
  }, RUNS_TIMEOUT);

  it('should name the runner the job is on, and say nothing where it is on none', () => {
    const read = (ran: Ran): Artifact => JSON.parse(readFileSync(ran.file, 'utf-8')) as Artifact;
    // `RUNNER_NAME` and `RUNNER_ENVIRONMENT` are the job's own, so `scripts/test-durations.mjs`
    // can group by runner without asking GitHub (SIG-1310)
    expect(read(onRunner)).toMatchObject({ runner: 'yojimbo-2', runnerEnvironment: 'self-hosted' });
    // a run on a person's machine has neither key, and so has a run whose variables are empty
    for (const ran of [named, blank]) {
      const document = read(ran);
      expect(Object.keys(document), ran.file).not.toContain('runner');
      expect(Object.keys(document), ran.file).not.toContain('runnerEnvironment');
    }
  });

  it('should write each case with its state, its duration and its retries', () => {
    expect(artifact.format).toBe(1);
    // the marker that makes a count read from a file a count, and not a file from before notes
    expect(artifact.notes).toBe(true);
    expect(artifact.platform).toBe(process.platform);
    expect(artifact.node).toBe(process.versions.node);
    expect(artifact.vitest).toMatch(/^\d+\.\d+\.\d+/);
    expect(artifact.reason).toBe('failed');
    expect(artifact.cost).toBeGreaterThanOrEqual(0);
    expect(artifact.modules).toHaveLength(1);
    const module = artifact.modules[0]!;
    expect(module.project).toBe('test-durations-fixture');
    expect(module.file).toBe('cases.fixture.ts');
    expect(module.ms).toBeGreaterThanOrEqual(60);
    const cases = Object.fromEntries(module.tests.map(([name, ...rest]) => [name, rest]));
    expect(Object.keys(cases)).toEqual([
      'a group > should pass',
      'a group > and a nested one > should take a little while',
      'should fail',
      'should be skipped',
      'should be written',
      'should pass on its second attempt',
      'should be skipped with a reason',
      'should keep a note it passed with',
    ]);
    expect(cases['a group > should pass']![0]).toBe('p');
    expect(cases['should fail']![0]).toBe('f');
    expect(cases['should be skipped']![0]).toBe('s');
    expect(cases['should be written']![0]).toBe('s');
    expect(cases['should pass on its second attempt']).toEqual(['p', expect.any(Number), 1]);
    // a test that said something about itself has a fifth element, and one that did not has none
    expect(cases['should be skipped with a reason']).toEqual([
      's',
      expect.any(Number),
      0,
      ['a reason it gave'],
    ]);
    expect(cases['should keep a note it passed with']).toEqual([
      'p',
      expect.any(Number),
      0,
      ['a note', 'and another'],
    ]);
    expect(cases['should be skipped']).toEqual(['s', expect.any(Number), 0]);
    // a body that waits 60 ms cannot have taken less, whatever the machine was doing
    expect(
      cases['a group > and a nested one > should take a little while']![1]
    ).toBeGreaterThanOrEqual(55);
  });

  it('should leave the console as it was', () => {
    // a run of the same files without the file named prints the same lines, less
    // the times, and writes nothing where the file would have gone
    const lines = (text: string) =>
      text
        .split(/\r?\n/)
        .map((line) =>
          line
            .replace(/\d+(\.\d+)?m?s/g, '')
            .replace(/\d\d:\d\d:\d\d/, '')
            .trim()
        )
        .filter((line) => line && !line.startsWith('Duration') && !line.includes(' at '))
        .sort();
    // the comparison cannot normalize a duration an escape code splits from its unit
    expect(named.stdout).not.toContain('\u001b');
    expect(lines(named.stdout + named.stderr)).toEqual(lines(unnamed.stdout + unnamed.stderr));
    expect(named.stderr).not.toContain('[test durations]');
    expect(() => readFileSync(unnamed.file)).toThrow(/ENOENT/);
  });

  it('should be a reporter of the root config only when a run names a file', () => {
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
    expect(reporters({})).toBeNull();
    // vitest's own list stays in it, which is the default reporter and, on
    // Actions, `github-actions`: replacing it would drop the annotations
    const file = join(tempDir('sigil-test-durations-'), 'd.json');
    expect(reporters({ SIGIL_TEST_DURATIONS: file })).toEqual([
      expect.stringMatching(/^(default|minimal)$/),
      './scripts/test-durations-reporter.mjs',
    ]);
    expect(reporters({ SIGIL_TEST_DURATIONS: file, GITHUB_ACTIONS: 'true' })).toEqual([
      expect.stringMatching(/^(default|minimal)$/),
      'github-actions',
      './scripts/test-durations-reporter.mjs',
    ]);
  });
});

/** One job's artifact, as the reporter writes it, of `tests` named `case` with these durations. */
function artifactOf(
  platform: string,
  node: string,
  tests: [string, string, number][],
  file = 'test/a.test.ts'
): Artifact {
  return {
    format: 1,
    node,
    platform,
    vitest: '5.1.2',
    reason: 'passed',
    cost: 0,
    modules: [
      {
        project: '@ttylabs/sigil',
        file,
        ms: tests.reduce((sum, test) => sum + test[2], 0),
        tests: tests.map(([name, state, ms]) => [name, state, ms, 0]),
      },
    ],
  };
}

describe('the script that reads them', () => {
  let dir: string;

  /** Where a run's artifact goes: `gh run download` puts each in a directory of its artifact's name. */
  function put(run: string, name: string, artifact: Artifact): void {
    const where = join(dir, run, name);
    mkdirSync(where, { recursive: true });
    writeFileSync(join(where, 'test-durations.json'), JSON.stringify(artifact));
  }

  function read(...args: string[]): { rows: Record<string, unknown>[]; text: string } {
    const result = spawnSync(process.execPath, [reader, '--offline', '--dir', dir, ...args], {
      encoding: 'utf-8',
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    return {
      text: result.stdout,
      rows: args.includes('--json') ? (JSON.parse(result.stdout) as Record<string, unknown>[]) : [],
    };
  }

  beforeAll(() => {
    dir = tempDir('sigil-test-durations-read-');
    // a case seen in 100 Windows jobs on node 22, at 1 ms to 100 ms, once failed
    for (let i = 1; i <= 100; i++) {
      put(
        String(1000 + i),
        'test-durations-node22-Windows-a1',
        artifactOf('win32', '22.19.0', [
          ['group > a slow one', i === 7 ? 'f' : 'p', i],
          ['group > a skipped one', 's', 0],
        ])
      );
    }
    // the same case on Linux node 24 in two jobs, and one that does not exist on Windows
    put(
      '1001',
      'test-durations-node24-Linux-a1',
      artifactOf('linux', '24.11.0', [
        ['group > a slow one', 'p', 2],
        ['group > a slow one', 'p', 4],
      ])
    );
    put(
      '1002',
      'test-durations-node24-Linux-a1',
      artifactOf('linux', '24.11.0', [['group > a slow one', 'p', 9]])
    );
    put(
      '1003',
      'test-durations-node24-Linux-a1',
      artifactOf('linux', '24.11.0', [['group > only here', 'p', 3]], 'test/b.test.ts')
    );
    // a run that uploaded nothing
    mkdirSync(join(dir, '2000'), { recursive: true });
  });

  it('should give the count, median, 99th percentile and slowest of a case per OS and node', () => {
    const windows = read('--json', '--os', 'Windows', '--test', 'slow one').rows;
    expect(windows).toEqual([
      expect.objectContaining({
        os: 'Windows',
        node: '22',
        name: '@ttylabs/sigil test/a.test.ts > group > a slow one',
        n: 100,
        median: 50.5,
        // nearest rank: ceil(0.99 * 100) is the 99th of 100, so not the slowest
        p99: 99,
        max: 100,
        maxRun: '1100',
        fail: 1,
      }),
    ]);
  });

  it('should keep a case on each OS and node apart', () => {
    const rows = read('--json', '--test', 'slow one').rows;
    expect(rows.map((row) => [row.os, row.node, row.n])).toEqual([
      ['Windows', '22', 100],
      ['Linux', '24', 3],
    ]);
    // below 100 samples the 99th percentile is the slowest
    expect(rows[1]).toMatchObject({ median: 4, p99: 9, max: 9, maxRun: '1002' });
  });

  it('should not count a skipped case, and should leave out what a filter does not name', () => {
    expect(read('--json', '--test', 'skipped').rows).toEqual([]);
    expect(read('--json', '--node', '24', '--file', 'b.test').rows).toMatchObject([
      { name: '@ttylabs/sigil test/b.test.ts > group > only here', n: 1 },
    ]);
    expect(read('--json', '--os', 'macOS').rows).toEqual([]);
  });

  it('should sort by the column it is asked for, slowest first', () => {
    const rows = read('--json', '--sort', 'n', '--node', '24').rows;
    expect(rows.map((row) => row.n)).toEqual([3, 1]);
    expect(read('--json', '--sort', 'max', '--top', '1').rows).toHaveLength(1);
  });

  it('should read a row per file, over the file times, with --files', () => {
    const rows = read('--json', '--files', '--os', 'Windows').rows;
    expect(rows).toEqual([
      expect.objectContaining({
        name: '@ttylabs/sigil test/a.test.ts',
        n: 100,
        // the file's own time: a case's and a skipped zero, the sum the fixture gave it
        max: 100,
      }),
    ]);
  });

  it('should say how many runs held nothing, and print a table a person can read', () => {
    const { text } = read('--top', '2', '--test', 'slow');
    const [summary, head, ...body] = text.trim().split('\n');
    expect(summary).toMatch(/^101 runs, 1 with no artifacts, 103 jobs, 2 case rows/);
    expect(head!.split(/\s+/)).toEqual([
      'OS',
      'node',
      'n',
      'median',
      'p99',
      'max',
      'run',
      'fail',
      'case',
    ]);
    expect(body).toHaveLength(2);
    expect(body[0]).toMatch(/^Windows\s+22\s+100\s+50\.5\s+99\s+100\s+1100\s+1\s+@ttylabs\/sigil/);
  });

  it('should count in its summary line only the jobs a filter kept, as the table does', () => {
    const summary = (...args: string[]): string => read(...args).text.split('\n')[0]!;
    // 103 jobs in all, 100 of them Windows on node 22 and three Linux on node 24
    expect(summary()).toMatch(/^101 runs, 1 with no artifacts, 103 jobs, 3 case rows/);
    expect(summary('--os', 'Linux')).toMatch(/^101 runs, 1 with no artifacts, 3 jobs, 2 case rows/);
    expect(summary('--os', 'Windows', '--node', '22')).toMatch(/, 100 jobs, 1 case rows/);
    expect(summary('--os', 'macOS')).toMatch(/, 0 jobs, 0 case rows/);
    expect(summary('--node', '99')).toMatch(/, 0 jobs, 0 case rows/);
    // --files changes the rows and not the jobs
    expect(summary('--files', '--os', 'Linux')).toMatch(/, 3 jobs, 2 file rows/);
    // a job that --file or --test leave no row of is still a job, as under --notes
    expect(summary('--os', 'Windows', '--test', 'only here')).toMatch(/, 100 jobs, 0 case rows/);
    expect(summary('--node', '24', '--file', 'b.test')).toMatch(/, 3 jobs, 1 case rows/);
  });

  it('should cut a long name from its middle, so that the file and the test words both stay', () => {
    const { text } = read('--top', '1', '--test', 'slow one', '--width', '30');
    const name = text
      .trim()
      .split('\n')[2]!
      .split(/\s{2,}/)
      .pop()!;
    expect(name).toHaveLength(30);
    expect(name).toMatch(/^@ttylabs\/sig.*….*a slow one$/);
  });

  it('should refuse a sort key it does not know', () => {
    const result = spawnSync(
      process.execPath,
      [reader, '--offline', '--dir', dir, '--sort', 'mean'],
      {
        encoding: 'utf-8',
      }
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--sort is one of');
  });
});

/**
 * The count of what the platform excused, over a range of runs (SIG-1308). It reads the same
 * files and asks `scripts/platform-skips.mjs` for the count, so the phrase is that script's
 * and not a second spelling here. A file names its runner since SIG-1310; one from before has
 * a `.jobs.json` beside its artifacts, as `gh api` fills it in. The tests over a directory
 * run `--offline`, so no `gh`; the one that says what is asked of `gh` has a stand-in for it.
 */
describe('the script that counts what the platform excused', () => {
  let dir: string;

  /** A job's artifact with the cases given, each `[state, notes]`, as the reporter writes it. */
  function job(
    platform: string,
    node: string,
    cases: ['p' | 's', string[]?][],
    extra: Partial<Artifact> = {}
  ): Artifact {
    return {
      ...artifactOf(platform, node, []),
      notes: true,
      modules: [
        {
          project: '@ttylabs/sigil',
          file: 'test/config/watch-real.test.ts',
          ms: 1,
          tests: cases.map(([state, notes], index) =>
            notes ? [`case ${index}`, state, 0, 0, notes] : [`case ${index}`, state, 1, 0]
          ),
        },
      ],
      ...extra,
    };
  }

  /** What a skipped watch test and a demo step that passed say when the platform was silent. */
  const SKIP: ['s', string[]] = ['s', [`Nothing to publish: ${PLATFORM_SILENT} within 4000 ms`]];
  const STEP: ['p', string[]] = ['p', [`the step -- (${PLATFORM_SILENT})`]];
  const OTHER: ['s', string[]] = ['s', ['no bun on this machine']];

  function put(run: string, name: string, artifact: Artifact): void {
    const where = join(dir, run, name);
    mkdirSync(where, { recursive: true });
    writeFileSync(join(where, 'test-durations.json'), JSON.stringify(artifact));
  }

  /** What `gh api` is asked for, reduced to what `fetchJobs()` keeps. */
  function jobs(run: string, list: [string, number, string, boolean][]): void {
    mkdirSync(join(dir, run), { recursive: true });
    writeFileSync(
      join(dir, run, '.jobs.json'),
      JSON.stringify(
        list.map(([name, attempt, runner, hosted]) => ({ name, attempt, runner, hosted }))
      )
    );
  }

  function read(...args: string[]): { rows: Record<string, unknown>[]; text: string } {
    const result = spawnSync(
      process.execPath,
      [reader, '--offline', '--dir', dir, '--platform-silent', ...args],
      { encoding: 'utf-8' }
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    return {
      text: result.stdout,
      rows: args.includes('--json') ? (JSON.parse(result.stdout) as Record<string, unknown>[]) : [],
    };
  }

  beforeAll(() => {
    dir = tempDir('sigil-test-durations-silent-');
    const mac22 = 'Test on node 22 and macos-latest';
    // the newest run: a skipped test and a demo step excused on macOS 22, none on 24
    jobs('3003', [
      [mac22, 1, 'yojimbo-2', false],
      ['Test on node 24 and macos-latest', 1, 'yojimbo', false],
    ]);
    put('3003', 'test-durations-node22-macOS-a1', job('darwin', '22.19.0', [SKIP, STEP, ['p']]));
    put('3003', 'test-durations-node24-macOS-a1', job('darwin', '24.11.0', [['p'], OTHER]));
    // one excused check, then a re-run of the same job on another runner: its own job
    jobs('3002', [
      [mac22, 1, 'yojimbo-2', false],
      [mac22, 2, 'yojimbo-3', false],
      ['Test on node 22 and ubuntu-latest', 1, 'GitHub Actions 1000058407', true],
    ]);
    put('3002', 'test-durations-node22-macOS-a1', job('darwin', '22.19.0', [SKIP, ['p']]));
    put('3002', 'test-durations-node22-macOS-a2', job('darwin', '22.19.0', [SKIP, SKIP, STEP]));
    put('3002', 'test-durations-node22-Linux-a1', job('linux', '22.19.0', [['p']]));
    // before SIG-1305: no marker and no note, so a 0 it would read is not one; the same job
    // on the same runner, so it shares a row with the two above and shows as `-`
    jobs('3001', [[mac22, 1, 'yojimbo-2', false]]);
    put(
      '3001',
      'test-durations-node22-macOS-a1',
      job('darwin', '22.19.0', [['p']], { notes: undefined })
    );
    // before the marker, but a note says the file keeps them: that is data, and a 0
    jobs('3000', [[mac22, 1, 'yojimbo-2', false]]);
    put(
      '3000',
      'test-durations-node22-macOS-a1',
      job('darwin', '22.19.0', [OTHER], { notes: undefined })
    );
    // a run that was ended before it reached its checks counts nothing, and is not a 0
    jobs('2999', [[mac22, 1, 'yojimbo-2', false]]);
    put(
      '2999',
      'test-durations-node22-macOS-a1',
      job('darwin', '22.19.0', [SKIP], { reason: 'interrupted' })
    );
    // a run with no `.jobs.json`, so no runner to name
    put('2998', 'test-durations-node22-macOS-a1', job('darwin', '22.19.0', [['p']]));
    // a run that uploaded nothing
    mkdirSync(join(dir, '2997'), { recursive: true });
    // since SIG-1310 a file names its runner, and a run of them has no `.jobs.json`. The same
    // runner as 3003's, so these join its row; a hosted job is `github-hosted` whatever name
    // its VM had, and a runner of the file's own is a row of its own
    put(
      '3004',
      'test-durations-node22-macOS-a1',
      job('darwin', '22.19.0', [SKIP, STEP], {
        runner: 'yojimbo-2',
        runnerEnvironment: 'self-hosted',
      })
    );
    put(
      '3004',
      'test-durations-node22-Linux-a1',
      job('linux', '22.19.0', [SKIP], {
        runner: 'GitHub Actions 1000058407',
        runnerEnvironment: 'github-hosted',
      })
    );
    put(
      '3004',
      'test-durations-node26-macOS-a1',
      job('darwin', '26.1.0', [['p']], { runner: 'yojimbo-4', runnerEnvironment: 'self-hosted' })
    );
    // the file is what the job said of itself and the jobs file is a guess at the same thing, so
    // when a run has both the file wins: this one is on yojimbo-2 and the jobs file says otherwise
    jobs('3005', [[mac22, 1, 'yojimbo-3', false]]);
    put(
      '3005',
      'test-durations-node22-macOS-a1',
      job('darwin', '22.19.0', [SKIP], { runner: 'yojimbo-2', runnerEnvironment: 'self-hosted' })
    );
  });

  it('should count a skipped test and a demo step by OS, node and runner, newest run first', () => {
    expect(read('--json').rows).toEqual([
      {
        os: 'Linux',
        node: '22',
        runner: 'github-hosted',
        jobs: 2,
        noData: 0,
        excusedJobs: 1,
        checks: 1,
        // 3004 names its runner, 3002 is found in its jobs file
        counts: [1, 0],
      },
      {
        os: 'macOS',
        node: '26',
        runner: 'yojimbo-4',
        jobs: 1,
        noData: 0,
        excusedJobs: 0,
        checks: 0,
        counts: [0],
      },
      {
        os: 'macOS',
        node: '24',
        runner: 'yojimbo',
        jobs: 1,
        noData: 0,
        excusedJobs: 0,
        checks: 0,
        counts: [0],
      },
      {
        os: 'macOS',
        node: '22',
        runner: '?',
        jobs: 1,
        noData: 0,
        excusedJobs: 0,
        checks: 0,
        counts: [0],
      },
      {
        os: 'macOS',
        node: '22',
        runner: 'yojimbo-2',
        jobs: 7,
        noData: 2,
        excusedJobs: 4,
        checks: 6,
        // 3005 (a skip, which its file names and its jobs file does not), 3004 (a skip and a
        // step), 3003 (the same, found in its jobs file), 3002, 3001 (no notes: no data),
        // 3000 (a note: 0), 2999 (interrupted)
        counts: [1, 2, 2, 1, null, 0, null],
      },
      {
        os: 'macOS',
        node: '22',
        runner: 'yojimbo-3',
        jobs: 1,
        noData: 0,
        excusedJobs: 1,
        checks: 3,
        counts: [3],
      },
    ]);
  });

  it('should leave out a job a filter does not name', () => {
    expect(
      read('--json', '--os', 'Linux').rows.map((row) => [row.os, row.node, row.runner])
    ).toEqual([['Linux', '22', 'github-hosted']]);
    expect(read('--json', '--node', '24').rows.map((row) => row.runner)).toEqual(['yojimbo']);
    expect(read('--json', '--node', '26').rows.map((row) => row.runner)).toEqual(['yojimbo-4']);
  });

  it('should print a table that says no data and not zero, and what it read', () => {
    const [summary, head, ...body] = read().text.trim().split('\n');
    expect(summary).toMatch(/^9 runs, 1 with no artifacts, 13 jobs, 2 with no data /);
    expect(head!.split(/\s+/)).toEqual([
      'OS',
      'node',
      'runner',
      'jobs',
      'no',
      'data',
      'excused',
      'checks',
      'per',
      'job',
    ]);
    expect(body).toHaveLength(6);
    expect(body.find((line) => line.includes('yojimbo-2'))).toMatch(
      /^macOS\s+22\s+yojimbo-2\s+7\s+2\s+4\/5\s+6\s+1 2 2 1 - 0 -$/
    );
  });

  it('should count in its summary line only the jobs a filter kept, as the table does', () => {
    const jobs = read('--json', '--os', 'Linux').rows.reduce(
      (sum, row) => sum + (row.jobs as number),
      0
    );
    expect(jobs).toBeLessThan(13);
    expect(read('--os', 'Linux').text.split('\n')[0]).toMatch(
      new RegExp(`^9 runs, 1 with no artifacts, ${jobs} jobs, `)
    );
  });

  it('should refuse a date it cannot read, and a range that is not one it can ask for', () => {
    for (const [args, message] of [
      [['--since', 'last week'], 'YYYY-MM-DD'],
      [['--since', '2026-12-19'], 'cannot go with run ids or --offline'],
    ] as const) {
      const result = spawnSync(
        process.execPath,
        [reader, '--offline', '--dir', dir, '--platform-silent', ...args],
        { encoding: 'utf-8' }
      );
      expect(result.status, args.join(' ')).toBe(1);
      expect(result.stderr).toContain(message);
    }
  });

  it('should leave the durations table alone when it is not asked for', () => {
    // `.jobs.json` is the script's own file and is not a durations file
    const result = spawnSync(process.execPath, [reader, '--offline', '--dir', dir, '--json'], {
      encoding: 'utf-8',
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toBeInstanceOf(Array);
  });

  // a POSIX shell script is the stand-in for `gh`, which `spawnSync()` finds by name on a PATH;
  // what it checks is a decision in `main()`, which does not differ by platform
  it.skipIf(process.platform === 'win32')(
    'should ask gh for the jobs of a run only where a file does not name its runner',
    () => {
      const kept = tempDir('sigil-test-durations-gh-');
      const bin = join(kept, 'bin');
      const log = join(kept, 'gh.log');
      mkdirSync(bin);
      // through `writeExecutable()`, which never holds the stub open for writing here (SIG-482)
      writeExecutable(
        join(bin, 'gh'),
        [
          '#!/bin/sh',
          'echo "$*" >> "$GH_LOG"',
          'case "$1" in',
          '  api) echo \'{"name":"Test on node 22 and macos-latest","attempt":1,"runner":"yojimbo-9","hosted":false}\' ;;',
          'esac',
          '',
        ].join('\n')
      );
      // run ids that are named on the command line and already downloaded (`.done`), so
      // that the only thing `gh` can be asked for is a run's jobs
      const data = join(kept, 'data');
      for (const [run, extra] of [
        ['4001', { runner: 'yojimbo-5', runnerEnvironment: 'self-hosted' }],
        ['4000', {}],
      ] as const) {
        const where = join(data, run, 'test-durations-node22-macOS-a1');
        mkdirSync(where, { recursive: true });
        writeFileSync(
          join(where, 'test-durations.json'),
          JSON.stringify(job('darwin', '22.19.0', [SKIP], extra))
        );
        writeFileSync(join(data, run, '.done'), '');
      }
      const asked = (): string[] => {
        const result = spawnSync(
          process.execPath,
          [reader, '--dir', data, '--platform-silent', '--json', '4001', '4000'],
          {
            encoding: 'utf-8',
            env: {
              ...process.env,
              PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
              GH_LOG: log,
            },
          }
        );
        expect(result.stderr).toBe('');
        expect(result.status).toBe(0);
        expect(
          (JSON.parse(result.stdout) as { runner: string }[]).map((row) => row.runner)
        ).toEqual(['yojimbo-5', 'yojimbo-9']);
        return readFileSync(log, 'utf-8').split('\n').filter(Boolean);
      };
      // 4000 is from before the fields and is asked about; 4001 names its runner and is not
      const first = asked();
      expect(first).toHaveLength(1);
      expect(first[0]).toMatch(/^api .*\/actions\/runs\/4000\/jobs/);
      // and the answer is kept, so a second look asks nothing
      expect(asked()).toEqual(first);
    }
  );
});

/**
 * `--notes` is a third table over the same files: every note a job left, with its run, job and
 * test, newest run first (SIG-1326). It reads a runner the way `--platform-silent` does, so what
 * is pinned here is what is its own: the rows and their order, the filters, and that the summary
 * line counts the jobs the filter left and not every file read.
 */
describe('the script that lists the notes', () => {
  let dir: string;

  /** A job's artifact whose cases are `[name, state, notes]`, in one file. */
  function job(
    platform: string,
    node: string,
    cases: [string, 'p' | 's', string[]?][],
    extra: Partial<Artifact> = {},
    file = 'test/config/watch-real.test.ts'
  ): Artifact {
    return {
      ...artifactOf(platform, node, []),
      notes: true,
      modules: [
        {
          project: '@ttylabs/sigil',
          file,
          ms: 1,
          tests: cases.map(([name, state, notes]) =>
            notes ? [name, state, 0, 0, notes] : [name, state, 1, 0]
          ),
        },
      ],
      ...extra,
    };
  }

  function put(run: string, name: string, artifact: Artifact): void {
    const where = join(dir, run, name);
    mkdirSync(where, { recursive: true });
    writeFileSync(join(where, 'test-durations.json'), JSON.stringify(artifact));
  }

  function readNotes(...args: string[]): { rows: Record<string, unknown>[]; text: string } {
    const result = spawnSync(
      process.execPath,
      [reader, '--offline', '--dir', dir, '--notes', ...args],
      { encoding: 'utf-8' }
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    return {
      text: result.stdout,
      rows: args.includes('--json') ? (JSON.parse(result.stdout) as Record<string, unknown>[]) : [],
    };
  }

  /** The columns a row is read by, for a comparison that says what is in it and in which order. */
  const brief = (rows: Record<string, unknown>[]): unknown[][] =>
    rows.map((row) => [row.run, row.os, row.node, row.runner, row.test, row.note]);

  beforeAll(() => {
    dir = tempDir('sigil-test-durations-notes-');
    const mac = { runner: 'yojimbo-2', runnerEnvironment: 'self-hosted' };
    // the oldest run, written first so that order is not the order the files were made in
    put(
      '5001',
      'test-durations-node22-macOS-a1',
      job('darwin', '22.19.0', [['watch', 's', [`Nothing: ${PLATFORM_SILENT}`]]], mac)
    );
    put(
      '5003',
      'test-durations-node22-macOS-a1',
      job(
        'darwin',
        '22.19.0',
        [
          ['watch', 'p', ['first', 'second\nover two lines']],
          ['plain', 'p'],
        ],
        mac
      )
    );
    put(
      '5003',
      'test-durations-node24-macOS-a1',
      job('darwin', '24.11.0', [['canary', 'p', ['the canary heard nothing']]], {
        runner: 'yojimbo-3',
        runnerEnvironment: 'self-hosted',
      })
    );
    put(
      '5003',
      'test-durations-node22-Linux-a1',
      job(
        'linux',
        '22.19.0',
        [['canary', 'p', ['the canary heard nothing']]],
        { runner: 'GitHub Actions 1000058407', runnerEnvironment: 'github-hosted' },
        'test/config/canary.test.ts'
      )
    );
    // a job with an empty note and one that is not text, which the reporter would not have kept, and one
    // from before the notes: none of them has a row
    put(
      '5002',
      'test-durations-node22-Windows-a1',
      job('win32', '22.19.0', [['plain', 'p', ['', 42 as unknown as string]]])
    );
    put(
      '5002',
      'test-durations-node22-macOS-a1',
      job('darwin', '22.19.0', [['plain', 'p']], { notes: undefined })
    );
  });

  it('should list every note with its run, job and test, newest run first', () => {
    expect(brief(readNotes('--json').rows)).toEqual([
      ['5003', 'Linux', '22', 'github-hosted', 'canary', 'the canary heard nothing'],
      ['5003', 'macOS', '24', 'yojimbo-3', 'canary', 'the canary heard nothing'],
      ['5003', 'macOS', '22', 'yojimbo-2', 'watch', 'first'],
      ['5003', 'macOS', '22', 'yojimbo-2', 'watch', 'second\nover two lines'],
      ['5001', 'macOS', '22', 'yojimbo-2', 'watch', `Nothing: ${PLATFORM_SILENT}`],
    ]);
  });

  it('should say which file, which state and which attempt a note came from', () => {
    expect(readNotes('--json').rows[0]).toEqual({
      run: '5003',
      attempt: 1,
      os: 'Linux',
      node: '22',
      runner: 'github-hosted',
      file: 'test/config/canary.test.ts',
      test: 'canary',
      state: 'p',
      note: 'the canary heard nothing',
    });
    expect(readNotes('--json').rows.at(-1)).toMatchObject({ state: 's' });
  });

  it('should keep a run named by hand in newest first order whatever order it was given', () => {
    const result = spawnSync(
      process.execPath,
      [reader, '--offline', '--dir', dir, '--notes', '--json', '5001', '5003'],
      { encoding: 'utf-8' }
    );
    expect(result.stderr).toBe('');
    expect(
      brief(JSON.parse(result.stdout) as Record<string, unknown>[]).map((row) => row[0])
    ).toEqual(['5003', '5003', '5003', '5003', '5001']);
  });

  it('should leave out what --os, --node, --file and --test do not name', () => {
    expect(brief(readNotes('--json', '--os', 'Linux').rows)).toEqual([
      ['5003', 'Linux', '22', 'github-hosted', 'canary', 'the canary heard nothing'],
    ]);
    expect(readNotes('--json', '--node', '24').rows.map((row) => row.runner)).toEqual([
      'yojimbo-3',
    ]);
    expect(readNotes('--json', '--file', 'canary.test').rows.map((row) => row.os)).toEqual([
      'Linux',
    ]);
    expect(readNotes('--json', '--test', 'WATCH').rows.map((row) => row.note)).toEqual([
      'first',
      'second\nover two lines',
      `Nothing: ${PLATFORM_SILENT}`,
    ]);
  });

  it('should count in its summary the jobs the filter left, and not every job it read', () => {
    // six jobs in three runs: all of them, then only the Linux one
    expect(readNotes().text.split('\n')[0]).toMatch(
      /^3 runs, 0 with no artifacts, 6 jobs, 5 notes /
    );
    expect(readNotes('--os', 'Linux').text.split('\n')[0]).toMatch(
      /^3 runs, 0 with no artifacts, 1 jobs, 1 notes /
    );
    expect(readNotes('--node', '99').text.trim().split('\n')).toHaveLength(1);
  });

  it('should print a table with the note last and on one line', () => {
    const [, head, ...body] = readNotes().text.trim().split('\n');
    expect(head!.split(/\s+/)).toEqual(['run', 'OS', 'node', 'runner', 'test', 'note']);
    expect(body).toHaveLength(5);
    expect(body[3]).toMatch(
      /^5003\s+macOS\s+22\s+yojimbo-2\s+\S+ > watch\s+second over two lines$/
    );
  });

  it('should count the jobs a --platform-silent summary shows, not every file it read', () => {
    const result = spawnSync(
      process.execPath,
      [reader, '--offline', '--dir', dir, '--platform-silent', '--os', 'Linux'],
      { encoding: 'utf-8' }
    );
    expect(result.status).toBe(0);
    expect(result.stdout.split('\n')[0]).toMatch(
      /^3 runs, 0 with no artifacts, 1 jobs, 0 with no data /
    );
  });

  it('should refuse to be asked for with --platform-silent', () => {
    const result = spawnSync(
      process.execPath,
      [reader, '--offline', '--dir', dir, '--notes', '--platform-silent'],
      { encoding: 'utf-8' }
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--notes and --platform-silent');
  });
});

/**
 * What `--notes` does with a file that names no runner (one from before SIG-1310), a re-run of a
 * job, and a note with a control character in it. Offline, so `gh` is never asked: the run's
 * jobs are in the `.jobs.json` `gh api` would have kept.
 */
describe('the script that lists the notes of older files', () => {
  let dir: string;
  const ESC = String.fromCharCode(0x1b);

  function put(run: string, name: string, notes: string[]): void {
    const where = join(dir, run, name);
    mkdirSync(where, { recursive: true });
    writeFileSync(
      join(where, 'test-durations.json'),
      JSON.stringify({
        ...artifactOf('darwin', '22.19.0', []),
        notes: true,
        modules: [
          {
            project: '@ttylabs/sigil',
            file: 'test/a.test.ts',
            ms: 1,
            tests: [['a very long name of a test', 's', 0, 0, notes]],
          },
        ],
      })
    );
  }

  function readNotes(...args: string[]): string {
    const result = spawnSync(
      process.execPath,
      [reader, '--offline', '--dir', dir, '--notes', ...args],
      { encoding: 'utf-8' }
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    return result.stdout;
  }

  beforeAll(() => {
    dir = tempDir('sigil-test-durations-notes-old-');
    // a re-run is its own job and on another runner, and an older file is named by its jobs file
    mkdirSync(join(dir, '6002'), { recursive: true });
    writeFileSync(
      join(dir, '6002', '.jobs.json'),
      JSON.stringify(
        [1, 2].map((attempt) => ({
          name: 'Test on node 22 and macos-latest',
          attempt,
          runner: `yojimbo-${attempt}`,
          hosted: false,
        }))
      )
    );
    put('6002', 'test-durations-node22-macOS-a1', ['first attempt']);
    put('6002', 'test-durations-node22-macOS-a2', [`${ESC}[31mred${ESC}[0m\tand\n  tabbed`]);
    // no jobs file for this run: no runner to name
    put('6001', 'test-durations-node22-macOS-a1', ['nowhere']);
  });

  it('should name the runner from the run jobs file, and say ? where there is none', () => {
    const rows = (
      JSON.parse(readNotes('--json')) as { run: string; attempt: number; runner: string }[]
    ).map((row) => [row.run, row.attempt, row.runner]);
    // a re-run comes before the attempt it re-ran
    expect(rows).toEqual([
      ['6002', 2, 'yojimbo-2'],
      ['6002', 1, 'yojimbo-1'],
      ['6001', 1, '?'],
    ]);
  });

  it('should write a control character to the table as an escape and keep the line whole', () => {
    const body = readNotes().trim().split('\n').slice(2);
    expect(body).toHaveLength(3);
    expect(body[0]).toMatch(/\\x1B\[31mred\\x1B\[0m and tabbed$/);
    expect(readNotes()).not.toContain(ESC);
    // JSON has its own escape for it
    expect((JSON.parse(readNotes('--json')) as { note: string }[])[0]!.note).toContain(ESC);
  });

  it('should cut the test column to --width', () => {
    expect(readNotes('--width', '12').split('\n')[2]).toContain('…');
    expect(readNotes('--width', '12')).not.toContain('a very long name of a test');
  });
});

/**
 * An artifact is written by whatever ran in its job, on any branch, and the script prints it to
 * the terminal of whoever reads it (SIG-1403). Every field it prints is made hostile here, with
 * escapes in the JSON, so that nothing but a name in the file system is unusual on disk, and that
 * is U+202E, which every file system takes.
 */
describe('the script that reads a hostile artifact', () => {
  let dir: string;
  const ESC = '\u001b';
  /** What a terminal acts on or draws as something else; a line's own end is not one. */
  const UNSAFE = /(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

  function put(run: string, name: string, content: string): void {
    const where = join(dir, run, name);
    mkdirSync(where, { recursive: true });
    writeFileSync(join(where, 'test-durations.json'), content);
  }

  function read(...args: string[]): { stdout: string; stderr: string } {
    const result = spawnSync(process.execPath, [reader, '--offline', '--dir', dir, ...args], {
      encoding: 'utf-8',
    });
    expect(result.status).toBe(0);
    return result;
  }

  /** The table under the summary line, as its header and its rows. */
  function lines(...args: string[]): string[] {
    const { stdout } = read(...args);
    expect(stdout).not.toMatch(UNSAFE);
    return stdout.trimEnd().split('\n').slice(1);
  }

  /** Each row's last column starts under its header: the widths were measured after escaping. */
  function expectAligned(table: string[], label: string, last: RegExp): void {
    const [head, ...body] = table;
    for (const line of body) {
      expect(line.search(last), line).toBe(head!.indexOf(label));
    }
  }

  beforeAll(() => {
    dir = tempDir('sigil-test-durations-hostile-');
    const run = '7001\u202e';
    const artifact = (platform: string, node: string, extra: object): string =>
      JSON.stringify({
        platform,
        node,
        notes: true,
        modules: [
          {
            project: `proj${ESC}[8m`,
            file: 'file\rforged',
            ms: 1,
            tests: [[`test ${ESC}]0;PWNED\u0007\nforged\u009b2J`, 'p', 1, 0, [`note${ESC}[2J`]]],
          },
        ],
        ...extra,
      });
    put(
      run,
      'test-durations-node22-Linux-a1',
      artifact(`os${ESC}[31m`, `22${ESC}[1A`, { runner: 'runner\u2028forged' })
    );
    put(run, 'test-durations-node24-macOS-a1', artifact('darwin', '24.11.0', {}));
    writeFileSync(
      join(dir, run, '.jobs.json'),
      JSON.stringify([
        {
          name: 'Test on node 24 and macos-latest',
          attempt: 1,
          runner: `jobs${ESC}[2K`,
          hosted: false,
        },
      ])
    );
    put(run, 'bad\u202e-a1', `${ESC}[2J not json`);
  });

  it.each([
    ['the durations table', [], 'case', /proj/],
    ['the table of files', ['--files'], 'file', /proj/],
    ['the platform-silent table', ['--platform-silent'], 'per job', /0$/],
    ['the notes', ['--notes'], 'note', /note/],
  ])('should write an escape and keep the columns in %s', (_, args, label, last) => {
    const table = lines(...args);
    expect(table).toHaveLength(3);
    expect(table.join('\n')).toContain('os\\x1B[31m');
    expect(table.join('\n')).toContain('22\\x1B[1A');
    if (args[0] === '--platform-silent' || args[0] === '--notes') {
      expect(table.join('\n')).toContain('runner forged');
      expect(table.join('\n')).toContain('jobs\\x1B[2K');
    } else {
      expect(table.join('\n')).toContain('proj\\x1B[8m file forged');
    }
    if (args[0] === '--notes') {
      expect(table.join('\n')).toContain('7001\\u{202E}');
      expect(table.join('\n')).toContain('note\\x1B[2J');
    }
    expectAligned(table, label, last);
  });

  it('should cut a name to --width as it is printed', () => {
    const [head, ...body] = lines('--width', '20');
    for (const line of body) {
      expect(line.slice(head!.indexOf('case')).length, line).toBe(20);
    }
  });

  it('should escape the path and the parse error of a file that is not JSON', () => {
    const { stderr } = read();
    expect(stderr.trimEnd()).not.toMatch(UNSAFE);
    expect(stderr).toContain('bad\\u{202E}-a1');
    expect(stderr).toContain('\\x1B[2J');
  });

  // `gh` can quote the names of an artifact's own files; a shell script stands in for it
  it.skipIf(process.platform === 'win32')('should escape what gh says', () => {
    const kept = tempDir('sigil-test-durations-hostile-gh-');
    const bin = join(kept, 'bin');
    mkdirSync(bin);
    writeExecutable(
      join(bin, 'gh'),
      ['#!/bin/sh', "printf 'open \\033[2J: file exists\\n' >&2", 'exit 1', ''].join('\n')
    );
    const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}` };
    const run = (...args: string[]): string =>
      spawnSync(process.execPath, [reader, '--dir', join(kept, 'data'), ...args], {
        encoding: 'utf-8',
        env,
      }).stderr;
    // a download that failed, and a list of runs that could not be read
    for (const stderr of [run('7002'), run()]) {
      expect(stderr.trimEnd()).not.toMatch(UNSAFE);
      expect(stderr).toContain('open \\x1B[2J: file exists');
    }
    // and jobs that could not be read, for a run already downloaded whose file names no runner
    const where = join(kept, 'data', '7003', 'test-durations-node22-macOS-a1');
    mkdirSync(where, { recursive: true });
    writeFileSync(
      join(where, 'test-durations.json'),
      JSON.stringify(artifactOf('darwin', '22.19.0', []))
    );
    writeFileSync(join(kept, 'data', '7003', '.done'), '');
    const stderr = run('--notes', '7003');
    expect(stderr.trimEnd()).not.toMatch(UNSAFE);
    expect(stderr).toContain('its jobs could not be read: open \\x1B[2J');
  });
});

/**
 * An artifact with the right outer shape and a bad entry inside used to throw while the rows
 * were collected, so that there was no table at all and no name of the file (SIG-1440). Each
 * bad file is read beside good ones, and what is printed has to be what the good ones print
 * alone.
 */
describe('the script that reads a malformed artifact', () => {
  let good: string;
  let mixed: string;

  /** What the first reporter wrote, and no key that came after it. */
  const old = artifactOf('linux', '22.19.0', [['old', 'p', 5]]);

  /** A good file with one value replaced, by what it takes to reach it. */
  function broken(path: (string | number)[], value: unknown): string {
    const data = structuredClone(old) as unknown as Record<string | number, unknown>;
    let at = data;
    for (const key of path.slice(0, -1)) {
      at = at[key] as Record<string | number, unknown>;
    }
    at[path.at(-1)!] = value;
    return JSON.stringify(data);
  }

  const one = ['modules', 0];
  const row = ['modules', 0, 'tests', 0];
  /** An object that `String()` and a property lookup both throw on. */
  const unprintable = { toString: 1, valueOf: 1 };
  const BAD: [string, string][] = [
    ['null', 'null'],
    ['no-modules', '{}'],
    ['platform', broken(['platform'], unprintable)],
    ['no-platform', broken(['platform'], undefined)],
    ['node', broken(['node'], unprintable)],
    ['reason', broken(['reason'], unprintable)],
    ['module-null', '{"modules":[null],"platform":"linux","node":"22"}'],
    ['project', broken([...one, 'project'], unprintable)],
    ['file', broken([...one, 'file'], unprintable)],
    ['module-ms', broken([...one, 'ms'], '5')],
    ['no-tests', broken([...one, 'tests'], undefined)],
    ['tests', broken([...one, 'tests'], {})],
    ['test-null', broken(row, null)],
    ['test-number', broken(row, 7)],
    ['name', broken([...row, 0], unprintable)],
    ['state', broken([...row, 1], null)],
    ['ms', broken([...row, 2], '5')],
  ];

  function put(dir: string, run: string, name: string, content: string): void {
    const where = join(dir, run, name);
    mkdirSync(where, { recursive: true });
    writeFileSync(join(where, 'test-durations.json'), content);
  }

  function read(dir: string, args: string[]): SpawnSyncReturns<string> {
    return spawnSync(process.execPath, [reader, '--offline', '--dir', dir, ...args], {
      encoding: 'utf-8',
    });
  }

  beforeAll(() => {
    good = tempDir('sigil-test-durations-good-');
    mixed = tempDir('sigil-test-durations-mixed-');
    for (const dir of [good, mixed]) {
      put(dir, '8001', 'test-durations-node22-Linux-a1', JSON.stringify(old));
    }
    for (const [name, content] of BAD) {
      put(mixed, '8001', `bad-${name}-a1`, content);
    }
  });

  it.each(
    [[], ['--files'], ['--notes'], ['--platform-silent']].flatMap((mode) =>
      [[], ['--json']].map((json) => ({ args: [...mode, ...json, '--os', 'Linux', '--test', 'o'] }))
    )
  )('should skip and name each, and report the rest: $args', ({ args }) => {
    const alone = read(good, args);
    const result = read(mixed, args);
    expect(alone.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(alone.stdout);
    const said = result.stderr.trimEnd().split('\n');
    expect(said).toHaveLength(BAD.length);
    for (const [name] of BAD) {
      expect(said.filter((line) => line.includes(`bad-${name}-a1`))).toHaveLength(1);
    }
  });

  it('should still read a file with only what the first reporter wrote', () => {
    const rows = JSON.parse(read(good, ['--json']).stdout) as { name: string; n: number }[];
    expect(rows.map((row) => [row.name, row.n])).toEqual([
      ['@ttylabs/sigil test/a.test.ts > old', 1],
    ]);
  });

  it('should take no runner from a bad entry of a jobs file, and no name from a platform', () => {
    const dir = tempDir('sigil-test-durations-jobs-');
    put(dir, '8002', 'test-durations-node22-Linux-a1', JSON.stringify(old));
    // a name every plain object inherits is not an OS this script knows
    put(dir, '8002', 'test-durations-node24-constructor-a1', broken(['platform'], 'constructor'));
    const entry = { name: 'Test on node 22 and ubuntu-latest', attempt: 1, runner: 'box' };
    writeFileSync(
      join(dir, '8002', '.jobs.json'),
      JSON.stringify([
        null,
        { ...entry, name: unprintable },
        { ...entry, attempt: unprintable },
        { ...entry, runner: unprintable },
      ])
    );
    const result = read(dir, ['--platform-silent', '--json']);
    expect(result.stderr).toBe('');
    expect(
      (JSON.parse(result.stdout) as { os: string; runner: string }[]).map((r) => [r.os, r.runner])
    ).toEqual([
      ['constructor', '?'],
      ['Linux', '?'],
    ]);
    const filtered = read(dir, ['--os', 'Linux']);
    expect(filtered.stderr).toBe('');
    expect(filtered.status).toBe(0);
  });
});
