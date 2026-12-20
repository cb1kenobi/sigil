import { describeMachine, hostHash } from './machine.mjs';
import { createResult } from './results.mjs';
import {
  createRun,
  listRuns,
  orderSuites,
  readRun,
  runFileName,
  SUITE_ORDER,
  validateRun,
  writeRun,
} from './run.mjs';
import { summarize } from './stats.mjs';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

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

  it('should not contain the host name', () => {
    const hash = hostHash(machine, 'secret-laptop');

    expect(hash).toMatch(/^[0-9a-f]{8}$/);
    expect(hash).not.toContain('secret');
  });

  it('should tell two hosts with the same hardware apart, and one host with the same name', () => {
    expect(hostHash(machine, 'a')).not.toBe(hostHash(machine, 'b'));
    expect(hostHash(machine, 'a')).toBe(hostHash(machine, 'a'));
  });

  it('should change when the memory does', () => {
    expect(hostHash({ ...machine, memoryBytes: machine.memoryBytes * 2 }, 'a')).not.toBe(
      hostHash(machine, 'a')
    );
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
    machine.results[1].machine.cores = 64;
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
  });

  it('should carry a host hash and no host name, wherever the machine is', () => {
    const run = createRun({
      startedAt: new Date().toISOString(),
      quick: true,
      suites: ['smoke'],
      results: [result()],
      host: 'secret-laptop',
    });

    expect(run.host).toBe(hostHash(run.results[0].machine, 'secret-laptop'));
    expect(JSON.stringify(run)).not.toContain('secret-laptop');
  });

  it('should refuse to write the host name or the home directory, which a note could carry', () => {
    const run = fixture();
    run.results[0].notes = ['measured in /home/alice/project on secret-laptop'];
    const file = join(tmp(), 'run.json');

    expect(() => writeRun(run, file, { host: 'secret-laptop', home: '/nowhere' })).toThrow(
      /contains this machine's host name/
    );
    expect(() => writeRun(run, file, { host: 'other', home: '/home/alice' })).toThrow(
      /contains this machine's home directory/
    );
    expect(() => writeRun(run, file, { host: 'other', home: '/nowhere' })).not.toThrow();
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
