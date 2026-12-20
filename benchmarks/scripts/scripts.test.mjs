import { SUITE_ORDER } from '../lib/run.mjs';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const fixture = here('../lib/fixtures/run.json');

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tmp() {
  const dir = mkdtempSync(join(tmpdir(), 'bench-scripts-'));
  dirs.push(dir);
  return dir;
}

function node(script, ...args) {
  const { stdout, stderr, status } = spawnSync(process.execPath, [here(script), ...args], {
    encoding: 'utf8',
    env: { ...process.env, SIGIL_BENCH_RESULTS: join(tmpdir(), 'bench-no-results-here') },
  });
  return { stdout, stderr, status };
}

describe('report.mjs', () => {
  it('should print a report for the run it is given', () => {
    const { stdout, status } = node('report.mjs', fixture);

    expect(status).toBe(0);
    expect(stdout).toMatch(/^# sigil benchmarks\n\n## run\n/);
    expect(stdout).toContain('### startup / help');
  });

  it('should write the report to a file with --out', () => {
    const out = join(tmp(), 'nested', 'report.md');

    expect(node('report.mjs', '--out', out, fixture).status).toBe(0);
    expect(readFileSync(out, 'utf8')).toContain('Fixture CPU 9000');
  });

  it('should read the newest run in SIGIL_BENCH_RESULTS, and skip what is not a run', () => {
    const dir = tmp();
    copyFileSync(fixture, join(dir, '2026-01-02-abcd1234.json'));
    writeFileSync(join(dir, 'smoke_three-flags_20261218T095101.000Z.json'), '{"schema":1}');

    const { stdout, status } = spawnSync(process.execPath, [here('report.mjs')], {
      encoding: 'utf8',
      env: { ...process.env, SIGIL_BENCH_RESULTS: dir },
    });

    expect(status).toBe(0);
    expect(stdout).toContain('## 2026-01-02-abcd1234');
  });

  it('should say so when there is no run to report on', () => {
    const { stderr, status } = node('report.mjs');

    expect(status).not.toBe(0);
    expect(stderr).toContain('No run to report on');
  });

  it('should refuse an --out that is another option', () => {
    expect(node('report.mjs', '--out', '--x').stderr).toContain('--out needs a file');
  });

  it('should refuse a file that is not a run, naming it', () => {
    const file = join(tmp(), 'not-a-run.json');
    writeFileSync(file, '{}');

    const { stderr, status } = node('report.mjs', file);

    expect(status).not.toBe(0);
    expect(stderr).toContain('not-a-run.json is not a benchmark run');
  });
});

describe('summary.mjs', () => {
  /** The fixture holds three suites; a summary is of a whole run, so this one lists them all. */
  function whole() {
    const file = join(tmp(), 'whole.json');
    writeFileSync(
      file,
      JSON.stringify({ ...JSON.parse(readFileSync(fixture, 'utf8')), suites: SUITE_ORDER })
    );
    return file;
  }

  function readme() {
    const file = join(tmp(), 'README.md');
    writeFileSync(
      file,
      'top\n<!-- bench:summary:start -->\nnone\n<!-- bench:summary:end -->\nbottom\n'
    );
    return file;
  }

  it('should write the table between the markers and leave the rest', () => {
    const file = readme();

    const { status } = node('summary.mjs', `--readme=${file}`, whole());
    const text = readFileSync(file, 'utf8');

    expect(status).toBe(0);
    expect(text).toMatch(
      /^top\n<!-- bench:summary:start -->\n\nRecorded 2026-01-02 on Fixture CPU 9000/
    );
    expect(text).toMatch(/<!-- bench:summary:end -->\nbottom\n$/);
    expect(text).toContain('| smoke / three-flags');
  });

  it('should pass --check when the README says what the run says, and fail when it does not', () => {
    const file = readme();

    expect(node('summary.mjs', '--check', `--readme=${file}`, whole()).status).toBe(1);
    expect(node('summary.mjs', `--readme=${file}`, whole()).status).toBe(0);
    expect(node('summary.mjs', '--check', `--readme=${file}`, whole()).status).toBe(0);
  });

  it('should refuse a quick run, which is not one to quote', () => {
    const dir = tmp();
    const file = join(dir, 'quick.json');
    writeFileSync(
      file,
      JSON.stringify({ ...JSON.parse(readFileSync(fixture, 'utf8')), quick: true })
    );

    const { stderr, status } = node('summary.mjs', `--readme=${readme()}`, file);

    expect(status).not.toBe(0);
    expect(stderr).toContain('is a quick run');
  });

  it('should refuse part of a run, which is what a run stopped early leaves', () => {
    const { stderr, status } = node('summary.mjs', `--readme=${readme()}`, fixture);

    expect(status).not.toBe(0);
    expect(stderr).toContain('is part of a run, without primitives, parse, components, tui');
  });
});

describe('run.mjs', () => {
  it('should write one run file named for the date and the host, and refuse to overwrite it', () => {
    const out = tmp();

    const first = node('run.mjs', 'smoke', '--quick', '--out', out);
    const files = readdirSync(out);
    const second = node('run.mjs', 'smoke', '--quick', '--out', out);
    const forced = node('run.mjs', 'smoke', '--quick', '--force', '--out', out);

    expect(first.stderr).toBe('');
    expect(first.status).toBe(0);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}-quick-smoke\.json$/);
    expect(second.status).not.toBe(0);
    expect(second.stderr).toContain('is already there');
    expect(forced.status).toBe(0);
    expect(readdirSync(out)).toStrictEqual(files);
  });

  it('should refuse a suite that is not there before it runs anything', () => {
    const out = tmp();

    const { stderr, status } = node('run.mjs', 'nope', '--out', out);

    expect(status).not.toBe(0);
    expect(stderr).toContain('No such suite: nope');
    expect(readdirSync(out)).toStrictEqual([]);
  });
});
