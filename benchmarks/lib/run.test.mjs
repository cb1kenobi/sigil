import { describeMachine, hostHash } from './machine.mjs';
import { createResult } from './results.mjs';
import {
  createRun,
  findHomeDirectory,
  listRuns,
  newestRun,
  refuseHomeDirectory,
  orderSuites,
  progressPath,
  readRun,
  runFileName,
  runSuites,
  SUITE_ORDER,
  validateRun,
  writeRun,
} from './run.mjs';
import { summarize } from './stats.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const benchmarks = fileURLToPath(new URL('..', import.meta.url));
const repository = fileURLToPath(new URL('../..', import.meta.url));

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tmp() {
  const dir = mkdtempSync(join(tmpdir(), 'bench-run-'));
  dirs.push(dir);
  return dir;
}

const fixture = () =>
  JSON.parse(readFileSync(new URL('./fixtures/run.json', import.meta.url), 'utf8'));

/** A real result, so that a run is tested against what `createResult()` makes. */
function result(suite = 'smoke') {
  return createResult({
    suite,
    scenario: 'sample',
    description: 'Two functions.',
    kind: 'in-process',
    settings: { rounds: 2 },
    startedAt: new Date().toISOString(),
    machine: describeMachine(),
    competitors: [
      { name: 'a', package: 'node:util', timing: summarize([1, 2, 3]), rounds: [2, 2] },
      { name: 'b', package: 'tinybench', timing: summarize([2, 4, 6]), rounds: [4, 4] },
    ],
  });
}

describe('orderSuites', () => {
  const all = ['tui', 'smoke', 'parse', 'startup', 'primitives', 'footprint', 'components'];

  it('should run every suite in the fixed order whatever order the directory lists them', () => {
    expect(orderSuites(all, [])).toStrictEqual(SUITE_ORDER);
  });

  it('should run the suites asked for in the fixed order, not the order asked', () => {
    expect(orderSuites(all, ['tui', 'smoke'])).toStrictEqual(['smoke', 'tui']);
  });

  it('should refuse a suite that is not there, naming the ones that are', () => {
    expect(() => orderSuites(all, ['nope'])).toThrow(/No such suite: nope\. The suites are smoke/);
  });

  it('should refuse a suite directory that SUITE_ORDER does not place', () => {
    expect(() => orderSuites([...all, 'newcomer'], [])).toThrow(
      /newcomer is a suite that SUITE_ORDER/
    );
  });

  it('should place every suite directory there is, and name none that is not', () => {
    const suites = readdirSync(new URL('../suites', import.meta.url), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    expect([...SUITE_ORDER].sort()).toStrictEqual(suites);
  });
});

describe('runFileName', () => {
  const run = { host: 'abcd1234', startedAt: '2026-12-20T10:12:22.163Z', quick: false };

  it('should be the date and the host hash for a whole run', () => {
    expect(runFileName({ ...run, suites: SUITE_ORDER }, SUITE_ORDER)).toBe(
      '2026-12-20-abcd1234.json'
    );
  });

  it('should not give a quick run, or part of one, the name of the whole run', () => {
    expect(runFileName({ ...run, quick: true, suites: SUITE_ORDER }, SUITE_ORDER)).toBe(
      '2026-12-20-abcd1234-quick.json'
    );
    expect(runFileName({ ...run, suites: ['smoke', 'tui'] }, SUITE_ORDER)).toBe(
      '2026-12-20-abcd1234-smoke+tui.json'
    );
  });
});

describe('hostHash', () => {
  const machine = describeMachine();

  it('should be eight hex digits that depend on the hardware and on nothing else', () => {
    expect(hostHash(machine)).toMatch(/^[0-9a-f]{8}$/);
    expect(hostHash({ ...machine, load: { before: [9, 9, 9], after: [9, 9, 9] } })).toBe(
      hostHash(machine)
    );
  });

  it('should change when the OS, the architecture, the CPU, the cores or the memory does', () => {
    for (const change of [
      { os: `${machine.os}x` },
      { arch: `${machine.arch}x` },
      { cpu: `${machine.cpu} X` },
      { cores: machine.cores + 1 },
      { memoryBytes: machine.memoryBytes * 2 },
    ]) {
      expect(hostHash({ ...machine, ...change })).not.toBe(hostHash(machine));
    }
  });

  it('should be a pinned function of those five, so that adding the host name fails here', () => {
    expect(hostHash(fixture().results[0].machine)).toBe('f13d1636');
  });
});

describe('validateRun', () => {
  it('should accept the fixture', () => {
    expect(validateRun(fixture())).toStrictEqual([]);
  });

  it('should refuse a field a run does not have', () => {
    expect(validateRun({ ...fixture(), hostname: 'x' })).toStrictEqual([
      'hostname is not a field of a run',
    ]);
  });

  it('should refuse a host that is a hash of some other machine', () => {
    expect(validateRun({ ...fixture(), host: '00000000' })).toStrictEqual([
      'host is not the hash of results[0].machine',
    ]);
  });

  it('should refuse a host that is not a hash, which is how a host name would get in', () => {
    expect(validateRun({ ...fixture(), host: 'my-laptop' })).toStrictEqual([
      'host must be eight lower case hex digits',
    ]);
  });

  it('should refuse a result that is not one, naming where it is', () => {
    const run = fixture();
    run.results[1].competitors = [];

    expect(validateRun(run).join('\n')).toMatch(/results\[1\]: competitors must list at least two/);
  });

  it('should refuse results from two machines, or two commits, under one run', () => {
    const machine = fixture();
    machine.results[1].machine.arch = 'riscv64';
    const commit = fixture();
    commit.results[2].revision.commit = 'f'.repeat(40);

    expect(validateRun(machine)).toStrictEqual([
      'results[1] ran on a different machine from results[0]',
    ]);
    expect(validateRun(commit)).toStrictEqual([
      'results[2] measured a different commit from results[0]',
    ]);
  });

  it('should refuse a result from a suite the run does not list', () => {
    const run = fixture();
    run.suites = ['smoke'];

    expect(validateRun(run).join('\n')).toMatch(
      /results\[1\] is from startup, which the run does not list/
    );
  });
});

describe('writing a run', () => {
  it('should round trip through a file, and list it', () => {
    const dir = tmp();
    const run = createRun({
      startedAt: new Date().toISOString(),
      quick: true,
      suites: ['smoke'],
      results: [result()],
    });
    const file = writeRun(run, join(dir, 'nested', 'run.json'));

    expect(readRun(file)).toStrictEqual(run);
    expect(listRuns(join(dir, 'nested'))).toStrictEqual([file]);
    expect(listRuns(join(dir, 'missing'))).toStrictEqual([]);
    expect(listRuns(file)).toStrictEqual([]);
  });

  it('should write a file the repository formatter would not change, so a baseline commits as written', () => {
    const file = writeRun(fixture(), join(tmp(), 'run.json'));
    const check = spawnSync(
      process.execPath,
      [
        join(repository, 'node_modules', 'oxfmt', 'bin', 'oxfmt'),
        '--config',
        join(repository, '.oxfmtrc.json'),
        '--check',
        file,
      ],
      { encoding: 'utf8' }
    );

    expect(check.status).toBe(0);
    // what JSON.stringify wrote before, which is the defect: short arrays on lines of their own
    expect(readFileSync(file, 'utf8')).not.toBe(`${JSON.stringify(readRun(file), null, 2)}\n`);
  });

  it('should write the recorded baseline back as the bytes it holds', () => {
    const baseline = join(benchmarks, 'baseline');
    const files = readdirSync(baseline).filter((name) => name.endsWith('.json'));

    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const written = writeRun(readRun(join(baseline, name)), join(tmp(), name));

      expect(readFileSync(written, 'utf8')).toBe(readFileSync(join(baseline, name), 'utf8'));
    }
  });

  it('should keep a run whose formatter failed, unformatted and with a warning', () => {
    const warnings = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation((line) => warnings.push(line));
    try {
      const run = fixture();
      const file = writeRun(run, join(tmp(), 'run.json'), {
        format: () => {
          throw new Error('oxfmt is gone');
        },
      });

      expect(readRun(file)).toStrictEqual(run);
      expect(warnings.join('\n')).toMatch(/is not formatted, because oxfmt is gone/);
    } finally {
      warn.mockRestore();
    }
  });

  it('should refuse to write the home directory, which a note could carry', () => {
    const run = fixture();
    run.results[0].notes = ['measured in /home/alice/project'];

    expect(() => writeRun(run, join(tmp(), 'run.json'), { home: '/home/alice' })).toThrow(
      /holds this machine's home directory/
    );
    expect(() => writeRun(run, join(tmp(), 'run.json'), { home: '/home/bob' })).not.toThrow();
  });

  it('should find a Windows home directory however a path was spelled', () => {
    const home = 'C:\\Users\\Alice';

    for (const note of [
      'C:\\Users\\Alice\\AppData\\Local\\Temp\\x',
      'C:/Users/Alice/AppData/Local/Temp/x',
      'c:\\users\\alice\\x',
    ]) {
      expect(findHomeDirectory({ notes: [note] }, home)).toBe(note);
    }
    expect(findHomeDirectory({ notes: ['C:\\Users\\Bob\\x'] }, home)).toBeUndefined();
  });

  it('should not mistake a home of / for every path', () => {
    expect(findHomeDirectory({ notes: ['/anything'] }, '/')).toBeUndefined();
  });

  it('should not take a short or one-segment home for a path in a note', () => {
    // `/app` is in a footprint note about a route, and `/sigil` is inside `@ttylabs/sigil`
    const run = { notes: ['`/app` (`runApp()`)', '@ttylabs/sigil', 'C:'] };

    for (const home of ['/app', '/sigil', 'C:', '/', '']) {
      expect(findHomeDirectory(run, home)).toBeUndefined();
    }
  });

  it('should match a home at a path boundary only, and with or without a trailing slash', () => {
    expect(findHomeDirectory({ notes: ['in /home/circleci/x'] }, '/home/ci')).toBeUndefined();
    expect(findHomeDirectory({ notes: ['in /home/ci/x'] }, '/home/ci')).toBe('in /home/ci/x');
    expect(findHomeDirectory({ notes: ['ran in /home/alice'] }, '/home/alice/')).toBe(
      'ran in /home/alice'
    );
    expect(findHomeDirectory({ notes: ['/Users/a.b/x'] }, '/Users/a.b')).toBe('/Users/a.b/x');
  });

  it('should say which string held the home directory', () => {
    expect(() => refuseHomeDirectory({ notes: ['ran in /home/alice/x'] }, '/home/alice')).toThrow(
      /home directory: "ran in \/home\/alice\/x"/
    );
  });

  it('should name the file when it is not JSON, or not a run', () => {
    const dir = tmp();
    const text = join(dir, 'text.json');
    const other = join(dir, 'other.json');
    writeFileSync(text, 'not json');
    writeFileSync(other, '{"schema": 1}');

    expect(() => readRun(text)).toThrow(/text\.json is not JSON/);
    expect(() => readRun(other)).toThrow(/other\.json is not a benchmark run[\s\S]*host must be/);
  });
});

describe('newestRun', () => {
  it('should be the run that started last, and skip a file that is not a run', () => {
    const dir = tmp();
    const older = fixture();
    const newer = { ...fixture(), startedAt: '2026-02-03T04:05:06.000Z' };
    writeFileSync(join(dir, 'z-newer-name-older-run.json'), JSON.stringify(older));
    writeFileSync(join(dir, 'a-newer-run.json'), JSON.stringify(newer));
    // what an older layout wrote, which sorts after every digit
    writeFileSync(join(dir, 'smoke_three-flags_20261218T095101.000Z.json'), '{"schema":1}');
    writeFileSync(join(dir, 'notes.json'), 'not json');

    expect(newestRun(dir)).toBe(join(dir, 'a-newer-run.json'));
    expect(newestRun(join(dir, 'missing'))).toBeUndefined();
  });
});

describe('runSuites', () => {
  const home = join(tmpdir(), 'bench-no-home-here', 'nobody');

  /**
   * Suites that each produce one result, and one that throws when its name is `failing`.
   *
   * @param {string} [failing]
   * @param {(name: string) => void} [before] - Called as each suite starts.
   */
  function loader(failing, before) {
    return async (/** @type {string} */ name) => ({
      run: async () => {
        before?.(name);
        if (name === failing) {
          throw new Error(`${name} broke`);
        }
        return [result(name)];
      },
    });
  }

  it('should write the whole run and leave no progress file', async () => {
    const file = join(tmp(), 'run.json');

    const written = await runSuites({
      suites: ['smoke', 'parse'],
      load: loader(),
      quick: true,
      startedAt: new Date().toISOString(),
      file,
      home,
    });

    expect(written).toBe(file);
    expect(readRun(file).suites).toStrictEqual(['smoke', 'parse']);
    expect(existsSync(progressPath(file))).toBe(false);
  });

  it('should keep the suites that finished when a later one throws', async () => {
    const file = join(tmp(), 'run.json');
    /** @type {string[][]} */
    const seen = [];

    const failed = runSuites({
      suites: ['smoke', 'parse', 'tui'],
      load: loader('tui', () => {
        seen.push(existsSync(progressPath(file)) ? readRun(progressPath(file)).suites : []);
      }),
      quick: true,
      startedAt: new Date().toISOString(),
      file,
      home,
    });

    await expect(failed).rejects.toThrow(
      `tui broke The suites that finished (smoke, parse) are in ${progressPath(file)}.`
    );
    expect(seen).toStrictEqual([[], ['smoke'], ['smoke', 'parse']]);
    expect(readRun(progressPath(file)).suites).toStrictEqual(['smoke', 'parse']);
    expect(existsSync(file)).toBe(false);
  });

  it('should say that nothing was written when the first suite throws', async () => {
    const dir = tmp();

    const failed = runSuites({
      suites: ['smoke', 'parse'],
      load: loader('smoke'),
      quick: true,
      startedAt: new Date().toISOString(),
      file: join(dir, 'run.json'),
      home,
    });

    await expect(failed).rejects.toThrow('smoke broke No suite had finished');
    expect(readdirSync(dir)).toStrictEqual([]);
  });

  it('should keep the progress file out of git status, so it does not mark the run dirty', () => {
    // the baseline is written into a tracked directory, and an untracked file there made every
    // result after the first suite say `dirty: true` (review of #1294)
    for (const dir of ['baseline', 'results']) {
      const file = progressPath(join(benchmarks, dir, '2026-01-02-abcd1234.json'));
      const ignored = spawnSync('git', ['check-ignore', '--quiet', '--no-index', file], {
        cwd: benchmarks,
      });
      expect(ignored.status, file).toBe(0);
    }
  });

  it('should name the progress file after the run', () => {
    expect(progressPath(join('results', '2026-01-02-abcd1234.json'))).toBe(
      join('results', '2026-01-02-abcd1234.partial.json')
    );
  });
});
