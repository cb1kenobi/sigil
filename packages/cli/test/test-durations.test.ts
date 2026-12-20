import { tempDir } from './temp.js';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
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
          'FORCE_COLOR',
          'NO_COLOR',
          'CI',
        ].includes(entry[0])
    )
  );
}

/** Runs the fixtures' vitest, naming `SIGIL_TEST_DURATIONS` unless `named` is false. */
function run(named: boolean): Promise<Ran> {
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

  beforeAll(async () => {
    [named, unnamed] = await Promise.all([run(true), run(false)]);
    artifact = JSON.parse(readFileSync(named.file, 'utf-8')) as Artifact;
  }, RUNS_TIMEOUT);

  it('should write each case with its state, its duration and its retries', () => {
    expect(artifact.format).toBe(1);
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
