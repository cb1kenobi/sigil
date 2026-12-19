import { excused } from './demos.ts';
import { tempDir } from './temp.js';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * What a CI job says about the checks the platform excused: `scripts/platform-skips.mjs`
 * reads the durations file and writes a count to the job summary. See "A check that
 * was excused is counted" in `packages/sigil/src/config/AGENTS.md`.
 *
 * The script is run the way CI runs it, as a process with `SIGIL_TEST_DURATIONS` and
 * `GITHUB_STEP_SUMMARY` in its environment, over files this test writes. The reporter
 * that puts the notes in the file is proven by `test-durations.test.ts`.
 */
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const script = join(root, 'scripts', 'platform-skips.mjs');

const { CANARY_BLIND, PLATFORM_SILENT } = (await import(pathToFileURL(script).href)) as {
  CANARY_BLIND: string;
  PLATFORM_SILENT: string;
};

/** A durations file with the given modules, in the shape the reporter writes. */
function durations(modules: unknown[], reason = 'passed'): string {
  return JSON.stringify({
    format: 1,
    node: '24.0.0',
    platform: 'darwin',
    vitest: '5.1.2',
    reason,
    cost: 1,
    modules,
  });
}

interface Ran {
  stdout: string;
  summary: string;
  code: number | null;
}

/** Runs the script over `file`'s contents, or over a path that is not there when it is undefined. */
function run(contents: string | undefined, env: Record<string, string> = {}): Ran {
  const dir = tempDir('sigil-platform-skips-');
  const file = join(dir, 'durations.json');
  const summary = join(dir, 'summary.md');
  if (contents !== undefined) {
    writeFileSync(file, contents);
  }
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf-8',
    env: {
      ...process.env,
      SIGIL_TEST_DURATIONS: file,
      GITHUB_STEP_SUMMARY: summary,
      RUNNER_OS: 'macOS',
      RUNNER_NAME: 'yojimbo-2',
      ...env,
    },
  });
  expect(result.stderr).toBe('');
  let written = '';
  try {
    written = readFileSync(summary, 'utf-8');
  } catch {
    // no summary file is what a run outside Actions leaves
  }
  return { stdout: result.stdout, summary: written, code: result.status };
}

describe('the words a skip and a demo share', () => {
  it('should be in the test that skips and in the demo that prints it', () => {
    // a demo cannot import from `test/` or from `scripts/`, so its line is a literal, and a
    // reason reworded in either place would be a skip nobody counts, with every check green
    for (const file of [
      'packages/sigil/test/config/watch-real.test.ts',
      'demos/config/04-watch.js',
    ]) {
      expect(readFileSync(join(root, file), 'utf-8'), file).toContain(PLATFORM_SILENT);
      expect(readFileSync(join(root, file), 'utf-8'), file).toContain(CANARY_BLIND);
    }
  });

  it('should keep a blind control and an excused check apart', () => {
    // a note holding both would be counted as excused, and the number would stop meaning that
    expect(CANARY_BLIND).not.toContain(PLATFORM_SILENT);
    expect(PLATFORM_SILENT).not.toContain(CANARY_BLIND);
  });

  it("should be found in a demo's output the way the demo prints it", () => {
    // what `04-watch.js` prints for an excused step, one line under the step's title
    const stdout = [
      'watching, with:',
      '',
      'the user file is replaced atomically:',
      `  (${PLATFORM_SILENT} for this, so there was nothing to publish)`,
      '',
      'the next step:',
      '  [all] server.port: 81 -> 82',
    ].join('\n');
    expect(excused(stdout, PLATFORM_SILENT)).toEqual([
      `the user file is replaced atomically: -- (${PLATFORM_SILENT} for this, so there was nothing to publish)`,
    ]);
    expect(excused('nothing to see\n', PLATFORM_SILENT)).toEqual([]);
  });

  it("should name the step a blind line belongs to when a handler's line is between them", () => {
    const stdout = [
      'the user file is replaced atomically, the way an editor saves:',
      '  [all] editor.theme: "dark" -> "light"',
      `  (${CANARY_BLIND})`,
    ].join('\n');
    expect(excused(stdout, CANARY_BLIND)).toEqual([
      `the user file is replaced atomically, the way an editor saves: -- (${CANARY_BLIND})`,
    ]);
    // and it is not read as the other thing
    expect(excused(stdout, PLATFORM_SILENT)).toEqual([]);
  });
});

describe('the count of what the platform excused', () => {
  it('should count a skipped test and a demo step apart, and list both', () => {
    const { stdout, summary, code } = run(
      durations([
        {
          project: 'sigil',
          file: 'test/config/watch-real.test.ts',
          ms: 9000,
          tests: [
            [
              'a watcher > survives a replace',
              's',
              0,
              0,
              [`Nothing to publish: ${PLATFORM_SILENT} within 4000 ms`],
            ],
            ['a watcher > says what changed', 'p', 12, 0],
            ['skipped for another reason', 's', 0, 0, ['no bun on this machine']],
            ['skipped with no reason', 's', 0, 0],
          ],
        },
        {
          project: 'cli',
          file: 'test/demos.test.ts',
          ms: 9000,
          tests: [
            [
              'should run demos/config/04-watch.js',
              'p',
              8000,
              0,
              [`the step -- (${PLATFORM_SILENT})`],
            ],
          ],
        },
      ])
    );
    expect(code).toBe(0);
    expect(summary).toBe(`${stdout}\n`);
    expect(stdout).toContain('### Platform-silent checks (macOS, yojimbo-2): 2');
    expect(stdout).toContain(
      '1 test skipped and 1 demo step excused, out of 5 tests (node 24.0.0, darwin)'
    );
    expect(stdout).toContain('`test/config/watch-real.test.ts > a watcher > survives a replace`');
    expect(stdout).toContain(
      '`test/demos.test.ts > should run demos/config/04-watch.js`: the step'
    );
    expect(stdout).not.toContain('no bun');
  });

  it('should list a wait the second watcher was blind for beside the number, and not in it', () => {
    const { stdout, code } = run(
      durations([
        {
          project: 'sigil',
          file: 'test/config/watch-real.test.ts',
          ms: 9000,
          tests: [
            [
              'a watcher > survives a replace',
              'p',
              40,
              0,
              [`${CANARY_BLIND} (waiting for the second replace; it was told: rename:config.json)`],
            ],
            ['a watcher > says what changed', 'p', 12, 0],
          ],
        },
        {
          project: 'cli',
          file: 'test/demos.test.ts',
          ms: 9000,
          tests: [
            [
              'should run demos/config/04-watch.js',
              'p',
              8000,
              0,
              [`the step -- (${CANARY_BLIND})`],
            ],
          ],
        },
      ])
    );
    expect(code).toBe(0);
    // the heading's number is checks that were excused, and nothing was
    expect(stdout).toContain('### Platform-silent checks (macOS, yojimbo-2): 0');
    expect(stdout).toContain('0 tests skipped and 0 demo steps excused, out of 3 tests');
    expect(stdout).toContain('The second watcher heard nothing about 2 published writes');
    expect(stdout).toContain('`test/config/watch-real.test.ts > a watcher > survives a replace`');
    expect(stdout).toContain('it was told: rename:config.json');
    expect(stdout).toContain(
      '`test/demos.test.ts > should run demos/config/04-watch.js`: the step'
    );
    expect(stdout).not.toContain('::warning::');
  });

  it('should say one published write in the singular', () => {
    const { stdout } = run(
      durations([
        {
          project: 'sigil',
          file: 'a.test.ts',
          ms: 1,
          tests: [['one', 'p', 1, 0, [`${CANARY_BLIND} (waiting for a replace)`]]],
        },
      ])
    );
    expect(stdout).toContain('heard nothing about 1 published write,');
  });

  it('should say nothing about a blind control when there was none', () => {
    const { stdout } = run(
      durations([{ project: 'sigil', file: 'a.test.ts', ms: 1, tests: [['one', 'p', 1, 0]] }])
    );
    expect(stdout).not.toContain('The second watcher');
  });

  it('should say zero for a job that was not excused, and not leave it out', () => {
    const { stdout, code } = run(
      durations([{ project: 'sigil', file: 'a.test.ts', ms: 1, tests: [['one', 'p', 1, 0]] }])
    );
    expect(code).toBe(0);
    expect(stdout).toContain('### Platform-silent checks (macOS, yojimbo-2): 0');
    expect(stdout).toContain('0 tests skipped and 0 demo steps excused, out of 1 tests');
    expect(stdout).not.toContain('::warning::');
  });

  it('should say the count is unknown, and not zero, when the file is not there', () => {
    const { stdout, summary, code } = run(undefined);
    expect(code).toBe(0);
    expect(summary).toContain('### Platform-silent checks (macOS, yojimbo-2): unknown');
    expect(summary).toContain('the count is unknown');
    expect(summary).not.toMatch(/: 0\n/);
    expect(stdout).toMatch(
      /::warning::Platform-silent checks \(macOS, yojimbo-2\): the count is unknown/
    );
  });

  it('should say the count is unknown for a file that is not a durations file', () => {
    for (const contents of ['{not json', '[]', '{"modules": 3}', 'null']) {
      const { stdout, code } = run(contents);
      expect(code, contents).toBe(0);
      expect(stdout, contents).toContain('unknown');
      expect(stdout, contents).toContain('::warning::');
    }
  });

  it('should say that a run which did not pass may not have reached its checks', () => {
    const { stdout } = run(
      durations(
        [{ project: 'sigil', file: 'a.test.ts', ms: 1, tests: [['one', 'f', 1, 0]] }],
        'failed'
      )
    );
    expect(stdout).toContain('The run ended as `failed`');
    expect(run(durations([])).stdout).not.toContain('The run ended');
  });

  it('should say so when no file is named', () => {
    const { stdout, code } = run(undefined, { SIGIL_TEST_DURATIONS: '' });
    expect(code).toBe(0);
    expect(stdout).toContain('names no file');
    expect(stdout).toContain('::warning::');
  });

  it('should print without a summary file outside Actions', () => {
    const { stdout, summary, code } = run(durations([]), { GITHUB_STEP_SUMMARY: '' });
    expect(code).toBe(0);
    expect(stdout).toContain('Platform-silent checks');
    expect(summary).toBe('');
  });
});

describe('the step that runs it', () => {
  // a workflow line is the one place a later edit drops a check without anything failing
  const workflow = readFileSync(join(root, '.github', 'workflows', 'test.yml'), 'utf-8').replace(
    /\r\n/g,
    '\n'
  );
  const steps = (job: string): string[] => {
    const body =
      new RegExp(`^  ${job}:\\n([\\s\\S]*?)(?=^  \\S|(?![\\s\\S]))`, 'm').exec(workflow)?.[1] ?? '';
    return body.split(/^      - name: /m).slice(1);
  };

  it('should run in the test job after the tests, whatever they came to, over the durations file', () => {
    const all = steps('test');
    const index = (name: string) => all.findIndex((step) => step.startsWith(name));
    const counting = all[index('Count the checks the platform excused')];
    expect(counting, 'the step is missing').toBeDefined();
    expect(index('Count the checks the platform excused')).toBeGreaterThan(index('Run tests'));
    expect(counting).toMatch(/^ {8}if: always\(\)$/m);
    expect(counting).toContain('run: node scripts/platform-skips.mjs');
    // the file the tests wrote and the file this reads are one path
    const path = (step: string) => /SIGIL_TEST_DURATIONS: (.+)$/m.exec(step)?.[1];
    expect(path(counting!)).toBeDefined();
    expect(path(counting!)).toBe(path(all[index('Run tests')]!));
  });
});
