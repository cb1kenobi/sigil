import { tempDir } from './temp.js';
import { readWorkflow } from './workflow.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * `scripts/runner-disk.mjs` is the step at the end of the `test` job that says how
 * full a self-hosted runner's disk is (SIG-1313). Its pure half is imported and
 * given the text `df -Pk` prints; its whole is run as the step runs it, over this
 * machine's own temporary directory. See "A self-hosted runner's disk" in
 * `packages/sigil/src/testing/AGENTS.md`.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const script = join(root, 'scripts', 'runner-disk.mjs');
const { MIN_FREE_GIB, inspect, parseDf, report } = (await import(pathToFileURL(script).href)) as {
  MIN_FREE_GIB: number;
  inspect: (paths: string[], df: (path: string) => string) => unknown;
  parseDf: (
    text: string
  ) => { filesystem: string; mount: string; availableKiB: number } | undefined;
  report: (
    found: unknown,
    runner?: string
  ) => { lines: string[]; warnings: string[]; summary: string };
};

const HEADER = 'Filesystem 1024-blocks Used Available Capacity Mounted on';
const GIB = 1024 * 1024;

/** The text `df -Pk` prints for one volume with `free` GiB available. */
function df(free: number, mount = '/System/Volumes/Data', filesystem = '/dev/disk3s5'): string {
  const total = 926 * GIB;
  const available = Math.round(free * GIB);
  return `${HEADER}\n${filesystem} ${total} ${total - available} ${available} 90% ${mount}\n`;
}

function answer(by: Record<string, string>): (path: string) => string {
  return (path) => {
    const text = by[path];
    if (text === undefined) {
      throw new Error(`df: ${path}: No such file or directory`);
    }
    return text;
  };
}

describe('the runner disk report', () => {
  describe('reading df', () => {
    it('should read the volume out of the POSIX form', () => {
      expect(parseDf(df(105.5))).toMatchObject({
        filesystem: '/dev/disk3s5',
        mount: '/System/Volumes/Data',
        availableKiB: Math.round(105.5 * GIB),
      });
    });

    it('should read a file system name and a mount point that hold a space', () => {
      expect(parseDf(df(50, '/Volumes/Build Disk', 'map auto_home'))).toMatchObject({
        filesystem: 'map auto_home',
        mount: '/Volumes/Build Disk',
      });
    });

    it.each([
      ['nothing', ''],
      ['a header alone', `${HEADER}\n`],
      ['an error', 'df: /nope: No such file or directory\n'],
      ['a line with no percentage', `${HEADER}\n/dev/disk3s5 1 2 3 - /\n`],
      ['two volumes', `${df(10)}${df(10).split('\n')[1]}\n`],
    ])('should say nothing for %s rather than guess', (_, text) => {
      expect(parseDf(text)).toBeUndefined();
    });
  });

  describe('what it reports', () => {
    it('should warn below the floor and not at it', () => {
      const below = report(inspect(['/a'], answer({ '/a': df(MIN_FREE_GIB - 0.1) })));
      const at = report(inspect(['/a'], answer({ '/a': df(MIN_FREE_GIB) })));

      expect(below.warnings).toHaveLength(1);
      expect(below.warnings[0]).toMatch(/^::warning title=[^:]+::19\.9 GiB free on /);
      expect(at.warnings).toStrictEqual([]);
      expect(at.lines).toHaveLength(1);
    });

    it('should name two paths on one volume once, and warn about it once', () => {
      const found = report(inspect(['/work', '/temp'], answer({ '/work': df(5), '/temp': df(5) })));

      expect(found.lines).toHaveLength(1);
      expect(found.lines[0]).toContain('for /work, /temp');
      expect(found.warnings).toHaveLength(1);
    });

    it('should name two volumes separately and warn only about the full one', () => {
      const found = report(
        inspect(
          ['/work', '/temp'],
          answer({ '/work': df(200), '/temp': df(3, '/Volumes/Scratch', '/dev/disk4s1') })
        )
      );

      expect(found.lines).toHaveLength(2);
      expect(found.warnings).toHaveLength(1);
      expect(found.warnings[0]).toContain('/Volumes/Scratch');
    });

    it('should say that it could not read a volume, in the lines and the summary, and not throw', () => {
      const found = report(
        inspect(['/work', '/gone', '/garbled'], (path) =>
          path === '/gone' ? answer({})(path) : path === '/garbled' ? 'what is this' : df(100)
        ),
        'yojimbo-2'
      );

      expect(found.lines.filter((line) => line.startsWith('could not read'))).toHaveLength(2);
      expect(found.summary).toContain('### Free disk space on yojimbo-2');
      expect(found.summary).toContain('| /gone | ? | ? | ? | unreadable: df: /gone: No such file');
      expect(found.summary).toContain('| /garbled | ? | ? | ? | unreadable: df printed something');
      expect(found.warnings).toStrictEqual([]);
    });
  });

  describe('run as the step runs it', () => {
    function run(args: string[], env: Record<string, string>) {
      const result = spawnSync(process.execPath, [script, ...args], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_STEP_SUMMARY: '', RUNNER_NAME: '', ...env },
      });
      expect(result.stderr).toBe('');
      return result;
    }

    // Windows has no `df`, and that is the case the next test makes on purpose
    it.skipIf(process.platform === 'win32')(
      'should print the free space of a real directory and write the summary',
      () => {
        const dir = tempDir('runner-disk-');
        const summary = join(dir, 'summary.md');
        const result = run([dir], { GITHUB_STEP_SUMMARY: summary, RUNNER_NAME: 'yojimbo-9' });

        expect(result.status).toBe(0);
        expect(result.stdout).toMatch(/^\d+\.\d GiB free of \d+\.\d GiB on /);
        expect(readFileSync(summary, 'utf8')).toContain('### Free disk space on yojimbo-9');
      }
    );

    it('should exit 0 and say so when df is not there and the summary cannot be written', () => {
      const dir = tempDir('runner-disk-');
      // an empty PATH finds no `df` on any platform, and a directory is not a file to append to
      const result = run([dir], { PATH: '', Path: '', GITHUB_STEP_SUMMARY: dir });

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('could not read the free space for');
      expect(result.stdout).toContain('could not write the job summary');
    });

    it('should exit 0 with no path to measure', () => {
      const result = run([], {});

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('no path was given');
    });
  });

  describe('the step', () => {
    const text = readFileSync(join(root, '.github/workflows/test.yml'), 'utf8');
    const job = readWorkflow(text).jobs.get('test');
    const step = job?.steps.find((candidate) => candidate.name === 'Report free disk space');

    it('should be the last step of the test job and the only one that runs the script', () => {
      const running = [...(readWorkflow(text).jobs ?? [])].flatMap(([id, candidate]) =>
        candidate.steps
          .filter((s) => s.lines.some((line) => line.includes('scripts/runner-disk.mjs')))
          .map((s) => `${id}: ${s.name}`)
      );

      expect(running).toStrictEqual(['test: Report free disk space']);
      expect(job?.steps.at(-1)).toBe(step);
      expect(existsSync(script)).toBe(true);
    });

    it('should run only on a self-hosted runner, after a failure too, and never fail the job', () => {
      const lines = step?.lines.join('\n') ?? '';

      expect(lines).toMatch(/^\s+if: always\(\) && runner\.environment == 'self-hosted'\s*$/m);
      expect(lines).toMatch(/^\s+continue-on-error: true\s*$/m);
      expect(lines).toMatch(
        /^\s+run: node scripts\/runner-disk\.mjs "\$GITHUB_WORKSPACE" "\$RUNNER_TEMP"\s*$/m
      );
    });

    it('should give a self-hosted job a temporary directory the runner empties, before anything uses one (SIG-1315)', () => {
      const steps = job?.steps ?? [];
      const at = steps.findIndex((s) => s.name === 'Use a temporary directory the runner empties');
      const lines = steps[at]?.lines.join('\n') ?? '';

      expect(lines).toMatch(/^\s+if: runner\.environment == 'self-hosted'\s*$/m);
      expect(lines).toMatch(/^\s+mkdir -p "\$RUNNER_TEMP\/tmp"\s*$/m);
      expect(lines).toMatch(/^\s+echo "TMPDIR=\$RUNNER_TEMP\/tmp" >> "\$GITHUB_ENV"\s*$/m);
      // only the checkout, which the step does not need and which writes nothing there, is before it
      expect(steps.slice(0, at).map((s) => s.name)).toStrictEqual(['Checkout repository']);
    });
  });
});
