import { describeMachine, finishMachine } from './machine.mjs';
import {
  assertResult,
  createResult,
  formatResult,
  validateResult,
  writeResult,
} from './results.mjs';
import { summarize } from './stats.mjs';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

  it('should refuse memory on a result that was not spawned', () => {
    const result = sample();
    result.competitors[0].rss = summarize([1, 2]);

    expect(validateResult(result)).toStrictEqual([
      'competitors[0].rss is only measured for a spawn result',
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

  it('should refuse something that is not an object', () => {
    expect(validateResult(null)).toStrictEqual(['a result must be an object']);
    expect(() => assertResult([])).toThrow('Not a valid benchmark result');
  });
});

describe('writeResult', () => {
  it('should write a file whose name has no colon, which Windows refuses', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-results-'));
    dirs.push(dir);
    const result = sample();

    const file = writeResult(result, dir);

    expect(basename(file)).toMatch(/^unit-sample-\d{8}T\d{6}Z\.json$/);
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
});
