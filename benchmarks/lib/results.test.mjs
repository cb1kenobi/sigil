import { describeMachine, finishMachine } from './machine.mjs';
import {
  assertResult,
  createResult,
  FOOTPRINT_KEYS,
  formatResult,
  validateResult,
  writeResult,
} from './results.mjs';
import { summarize } from './stats.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A valid result with two competitors, built the way a suite builds one. */
function sample(overrides = {}) {
  return createResult({
    suite: 'unit',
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
    ...overrides,
  });
}

describe('createResult', () => {
  it('should read each competitor version from what is installed', () => {
    const result = sample();

    expect(result.competitors.map((c) => [c.package, c.version])).toStrictEqual([
      ['node:util', process.version],
      ['tinybench', expect.stringMatching(/^\d+\.\d+\.\d+$/)],
    ]);
    expect(result.schema).toBe(1);
    expect(validateResult(result)).toStrictEqual([]);
  });

  it('should be a valid result after a round trip through JSON', () => {
    expect(validateResult(JSON.parse(JSON.stringify(sample())))).toStrictEqual([]);
  });

  it('should refuse a result that is not one, naming every problem', () => {
    expect(() => sample({ suite: 'Not A Name', competitors: [] })).toThrow(
      /suite must be lower case[\s\S]*competitors must list at least two/
    );
  });
});

describe('validateResult', () => {
  it('should refuse a competitor listed twice', () => {
    const result = sample();
    result.competitors[1].name = result.competitors[0].name;

    expect(validateResult(result)).toStrictEqual(['competitors[1].name "a" is listed twice']);
  });

  it('should refuse a summary whose statistics are out of order', () => {
    const result = sample();
    result.competitors[0].timing.median = 99;

    expect(validateResult(result)).toStrictEqual([
      expect.stringContaining('competitors[0].timing must satisfy min <= median <= p95 <= max'),
    ]);
  });

  it('should refuse a mean outside min and max, which no measurement can produce', () => {
    const result = sample();
    // what summing ten samples of 0.1 in order used to report as the mean
    result.competitors[0].timing = {
      n: 10,
      min: 0.1,
      median: 0.1,
      mean: 0.09999999999999999,
      p95: 0.1,
      max: 0.1,
    };

    expect(validateResult(result)).toStrictEqual([
      expect.stringContaining(
        'competitors[0].timing must satisfy min <= median <= p95 <= max, and min <= mean <= max'
      ),
    ]);
  });

  it('should refuse memory on a result that was not spawned', () => {
    const result = sample();
    result.competitors[0].rss = summarize([1, 2]);

    expect(validateResult(result)).toStrictEqual([
      'competitors[0].rss is only measured for a spawn result',
    ]);
  });

  it('should take bytes written and bytes allocated on a result that was not spawned', () => {
    const result = sample({
      competitors: [
        {
          name: 'a',
          package: 'node:util',
          timing: summarize([1, 2, 3]),
          rounds: [2, 2],
          bytes: summarize([100, 120]),
          allocated: summarize([4096, 8192]),
        },
        { name: 'b', package: 'tinybench', timing: summarize([2, 4, 6]), rounds: [4, 4] },
      ],
    });

    expect(validateResult(result)).toStrictEqual([]);
    expect(result.competitors[0].bytes.median).toBe(100);
  });

  it('should refuse bytes whose statistics are out of order, as it does a time', () => {
    const result = sample();
    result.competitors[0].bytes = { n: 2, min: 5, median: 1, mean: 3, p95: 9, max: 9 };
    result.competitors[1].allocated = 12;

    expect(validateResult(result)).toStrictEqual([
      expect.stringContaining('competitors[0].bytes must satisfy min <= median <= p95 <= max'),
      'competitors[1].allocated must be an object',
    ]);
  });

  it('should refuse a machine without a load average, which is what makes a figure honest', () => {
    const result = sample();
    delete result.machine.load;

    expect(validateResult(result)).toStrictEqual(['machine.load must be an object']);
  });

  it('should refuse a version that is not a string, so one cannot be left out', () => {
    const result = sample();
    delete result.competitors[1].version;

    expect(validateResult(result)).toStrictEqual([
      'competitors[1].version must be a non-empty string',
    ]);
  });

  it('should refuse a date that is not the one toISOString() writes', () => {
    const result = sample();
    result.startedAt = 'Dec 18, 2026 09:00';
    result.finishedAt = '1';

    expect(validateResult(result)).toStrictEqual([
      expect.stringContaining('startedAt must be an ISO 8601 UTC date'),
      expect.stringContaining('finishedAt must be an ISO 8601 UTC date'),
    ]);
  });

  it('should refuse a negative time', () => {
    const result = sample();
    Object.assign(result.competitors[0].timing, {
      min: -5,
      median: -4,
      mean: -3,
      p95: -2,
      max: -1,
    });

    expect(validateResult(result)).toStrictEqual([
      'competitors[0].timing.min must not be negative',
    ]);
  });

  it('should refuse a field it does not name, so that a suite cannot add one', () => {
    const result = sample();
    result.extra = 1;
    result.competitors[0].extra = 1;

    expect(validateResult(result)).toStrictEqual([
      'extra is not a field of a result',
      'competitors[0].extra is not a field of a competitor',
    ]);
  });

  it('should refuse a field it does not name at any depth', () => {
    const result = sample();
    result.machine.gpu = 'x';
    result.machine.load.extra = 1;
    result.revision.branch = 'main';
    result.competitors[0].timing.p99 = 1;

    expect(validateResult(result)).toStrictEqual([
      'machine.gpu is not a field of machine',
      'machine.load.extra is not a field of machine.load',
      'revision.branch is not a field of revision',
      'competitors[0].timing.p99 is not a field of competitors[0].timing',
    ]);
  });

  it('should say which checkout it measured, and refuse a result that does not', () => {
    const result = sample();

    expect(result.revision.commit === null || /^[0-9a-f]{40}$/.test(result.revision.commit)).toBe(
      true
    );
    expect(typeof result.revision.dirty).toBe('boolean');
    delete result.revision;
    expect(validateResult(result)).toStrictEqual(['revision must be an object']);
  });

  it('should refuse something that is not an object', () => {
    expect(validateResult(null)).toStrictEqual(['a result must be an object']);
    expect(() => assertResult([])).toThrow('Not a valid benchmark result');
  });
});

describe('the footprint of a competitor', () => {
  it('should be accepted with the fields it names, and survive JSON', () => {
    const result = sample();
    result.competitors[0].footprint = { packedBytes: 10, packages: 3, installScripts: 0 };

    expect(validateResult(JSON.parse(JSON.stringify(result)))).toStrictEqual([]);
  });

  it.each([
    [
      'a field it does not name',
      { weight: 1 },
      'competitors[0].footprint.weight is not a field of competitors[0].footprint',
    ],
    [
      'a negative size',
      { packedBytes: -1 },
      'competitors[0].footprint.packedBytes must be a non-negative integer',
    ],
    ['a fraction', { files: 1.5 }, 'competitors[0].footprint.files must be a non-negative integer'],
    ['a string', { files: '3' }, 'competitors[0].footprint.files must be a non-negative integer'],
    ['nothing at all', {}, 'competitors[0].footprint must be an object with at least one field'],
  ])('should refuse %s', (_, footprint, message) => {
    const result = sample();
    result.competitors[0].footprint = footprint;

    expect(validateResult(result)).toStrictEqual([message]);
  });

  it('should be named in the README, every field of it', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

    for (const key of FOOTPRINT_KEYS) {
      expect(readme, key).toContain(key);
    }
  });

  it('should print beside the time', () => {
    const result = sample();
    result.competitors[1].footprint = { packages: 1234 };

    expect(formatResult(result)).toMatch(/b\s+\S+\s+median.*packages 1,234/);
  });

  it('should take the version of a competitor from the install it names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-from-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'node_modules', 'elsewhere'), { recursive: true });
    writeFileSync(
      join(dir, 'node_modules', 'elsewhere', 'package.json'),
      JSON.stringify({ name: 'elsewhere', version: '7.7.7' })
    );

    const result = sample({
      competitors: [
        { name: 'a', package: 'node:util', timing: summarize([1, 2, 3]), rounds: [2, 2] },
        {
          name: 'b',
          package: 'elsewhere',
          from: dir,
          timing: summarize([2, 4, 6]),
          rounds: [4, 4],
        },
      ],
    });

    expect(result.competitors[1]).toMatchObject({ package: 'elsewhere', version: '7.7.7' });
    expect(result.competitors[1]).not.toHaveProperty('from');
  });
});

describe('the result format in the README', () => {
  it('should be a result the validator accepts, once its comments are taken out', () => {
    // the README says the validator is the specification, so its one worked example
    // has to be accepted by it; otherwise it is a second specification that drifted
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
    const block = /```jsonc\n([\s\S]*?)\n```/.exec(readme)?.[1];
    expect(block).toBeDefined();
    const json = block
      .split('\n')
      .map((line) => line.replace(/\s+\/\/ .*$/, '').replace(/^\s*\/\/ .*$/, ''))
      .join('\n')
      .replace(/,(\s*[}\]])/g, '$1');

    expect(validateResult(JSON.parse(json))).toStrictEqual([]);
  });
});

describe('writeResult', () => {
  it('should not let two scenarios whose names run together share a file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-results-'));
    dirs.push(dir);
    const a = sample({ suite: 'a-b', scenario: 'c' });
    const b = { ...a, suite: 'a', scenario: 'b-c' };

    expect(writeResult(a, dir)).not.toBe(writeResult(b, dir));
  });

  it('should write a file whose name has no colon, which Windows refuses', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-results-'));
    dirs.push(dir);
    const result = sample();

    const file = writeResult(result, dir);

    expect(basename(file)).toMatch(/^unit_sample_\d{8}T\d{6}\.\d{3}Z\.json$/);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toStrictEqual(result);
  });
});

describe('finishMachine', () => {
  it('should keep the load it began with and read the load at the end', () => {
    const machine = describeMachine();
    machine.load.before = [1, 2, 3];

    expect(finishMachine(machine).load.before).toStrictEqual([1, 2, 3]);
    expect(finishMachine(machine).load.after).toHaveLength(3);
  });
});

describe('formatResult', () => {
  it('should name each competitor and its version, and what the first is compared with', () => {
    const text = formatResult(sample());

    expect(text).toContain('unit / sample');
    expect(text).toMatch(/a\s+v\d+\.\d+\.\d+\S*\s+median 2\.0000 ms.* x1\.00/);
    expect(text).toMatch(/b\s+\d+\.\d+\.\d+\s+median 4\.0000 ms.* x2\.00/);
  });

  it('should say how much a competitor wrote and allocated when it was measured', () => {
    const text = formatResult(
      sample({
        competitors: [
          {
            name: 'a',
            package: 'node:util',
            timing: summarize([1, 2, 3]),
            rounds: [2, 2],
            bytes: summarize([3545]),
            allocated: summarize([6.5 * 1024 * 1024]),
          },
          { name: 'b', package: 'tinybench', timing: summarize([2, 4, 6]), rounds: [4, 4] },
        ],
      })
    );

    expect(text).toMatch(/a .*written 3545 B  allocated 6\.50 MiB/);
    expect(text.split('\n').at(-1)).not.toContain('written');
  });
});
