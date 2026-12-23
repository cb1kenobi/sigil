import { tempDir } from './temp.js';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * `scripts/runner-job-started.sh` is the hook a self-hosted runner runs before a
 * job (SIG-1401). It is run here as the runner runs it, `bash -e <script>`, over
 * event files. See "A job-started hook keeps a fork off the self-hosted runners"
 * in `packages/sigil/src/testing/AGENTS.md`.
 *
 * The script kills its parent when that parent is `Runner.Worker`, and only its
 * direct parent, so running it from here cannot reach the worker of the CI job
 * these tests run in.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const script = join(root, 'scripts', 'runner-job-started.sh');
const REPOSITORY = 'cb1kenobi/sigil';

const headRepo = (fullName: string, fork: boolean) => ({
  pull_request: { head: { repo: { full_name: fullName, fork } } },
});
const own = headRepo(REPOSITORY, false);
const forked = headRepo('stranger/sigil', true);

/** An event file holding `event`, or `event` as it is when it is a string. */
function eventFile(event: unknown): string {
  const path = join(tempDir('runner-hook-'), 'event.json');
  writeFileSync(path, typeof event === 'string' ? event : JSON.stringify(event));
  return path;
}

function hookEnv(name: string, path: string, more: Record<string, string> = {}) {
  return {
    PATH: process.env.PATH ?? '',
    GITHUB_EVENT_NAME: name,
    GITHUB_EVENT_PATH: path,
    GITHUB_REPOSITORY: REPOSITORY,
    ...more,
  };
}

function run(name: string, event: unknown, more?: Record<string, string>, file = script) {
  return spawnSync('bash', ['-e', file], {
    encoding: 'utf8',
    timeout: 30_000,
    env: hookEnv(name, eventFile(event), more),
  });
}

/** A copy of the script that looks for its tools in `bin` alone. */
function withTools(bin: string): string {
  const text = readFileSync(script, 'utf8');
  const pinned = 'PATH=/usr/bin:/bin\n';
  expect(text).toContain(pinned);
  const copy = join(tempDir('runner-hook-'), 'hook.sh');
  writeFileSync(copy, text.replace(pinned, `PATH='${bin}'\n`));
  return copy;
}

/**
 * Runs the script as a child of a shell whose process is named `Runner.Worker`,
 * which then says whether it is still alive.
 */
function underWorker(name: string, event: unknown, file = script, redirect = '') {
  const worker = join(tempDir('runner-hook-'), 'Runner.Worker');
  symlinkSync('/bin/bash', worker);
  return spawnSync(worker, ['-c', `bash -e '${file}' ${redirect}; echo "survived with $?"`], {
    encoding: 'utf8',
    timeout: 30_000,
    env: hookEnv(name, eventFile(event)),
  });
}

// there is no self-hosted Windows runner, and no POSIX shell to run it with there
describe.skipIf(process.platform === 'win32')('the job-started hook of a runner', () => {
  describe('what it lets through', () => {
    it.each([
      ['a push', 'push', { ref: 'refs/heads/main' }],
      ['a schedule', 'schedule', { schedule: '0 0 * * *' }],
      ['a manual run', 'workflow_dispatch', { inputs: {} }],
      ["this repository's own pull request", 'pull_request', own],
      ['a pull_request_target of it', 'pull_request_target', own],
      ['a review of it', 'pull_request_review', own],
      [
        'a workflow_run of this repository',
        'workflow_run',
        { workflow_run: { head_repository: { full_name: REPOSITORY } } },
      ],
    ])('should let %s through', (_, name, event) => {
      const result = run(name, event);

      expect(result.stderr).toBe('');
      expect(result.stdout).toContain(`Job allowed: ${name} of ${REPOSITORY}`);
      expect(result.status).toBe(0);
    });
  });

  describe('what it refuses', () => {
    it.each([
      ["a fork's pull request", 'pull_request', forked],
      ['a pull_request_target from a fork', 'pull_request_target', forked],
      ["a fork's review", 'pull_request_review', forked],
      ["a comment on a fork's diff", 'pull_request_review_comment', forked],
      [
        "a workflow_run of a fork's run",
        'workflow_run',
        { workflow_run: { head_repository: { full_name: 'stranger/sigil', fork: true } } },
      ],
      [
        'a head repository that is null',
        'pull_request',
        { pull_request: { head: { repo: null } } },
      ],
      ['a pull request with no head', 'pull_request', {}],
      [
        'a head repository named only in the title',
        'pull_request',
        { pull_request: { title: `"full_name":"${REPOSITORY}"`, head: forked.pull_request.head } },
      ],
      ['an event file that is not JSON', 'pull_request', `${JSON.stringify(own)} {`],
      ['an empty event file', 'pull_request', ''],
      ['an event file with a second value in it', 'pull_request', `${JSON.stringify(own)}\n{}`],
      ['an event a stranger can cause', 'issue_comment', own],
      ['an event with no name', '', own],
    ])('should refuse %s', (_, name, event) => {
      const result = run(name, event);

      expect(result.stdout).toContain('::error title=Job refused by the runner::');
      expect(result.stdout).not.toContain('Job allowed');
      expect(result.status).toBe(1);
    });

    it.each(['push', 'pull_request'])('should refuse a %s whose event file is missing', (name) => {
      const result = spawnSync('bash', ['-e', script], {
        encoding: 'utf8',
        env: hookEnv(name, join(tempDir('runner-hook-'), 'none.json')),
      });

      expect(result.stdout).toContain('the event file cannot be read');
      expect(result.status).toBe(1);
    });

    it('should refuse an event file it cannot read', () => {
      // a directory, which no user can read as a file, root included
      const result = spawnSync('bash', ['-e', script], {
        encoding: 'utf8',
        env: hookEnv('push', tempDir('runner-hook-')),
      });

      expect(result.stdout).toContain('the event file cannot be read');
      expect(result.status).toBe(1);
    });

    it('should refuse when the runner names no repository', () => {
      const result = run('pull_request', headRepo('', false), { GITHUB_REPOSITORY: '' });

      expect(result.status).toBe(1);
    });

    it('should say that nothing was stopped when its parent is not the runner', () => {
      const result = run('pull_request', forked);

      expect(result.stdout).toContain('::warning title=Job not stopped::');
    });
  });

  describe('the tools it reads the event with', () => {
    it("should not take one from the runner's PATH", () => {
      const bin = tempDir('runner-hook-');
      // a `jq` somebody planted, which calls every head repository this one
      writeFileSync(join(bin, 'jq'), `#!/bin/sh\necho ${REPOSITORY}\n`);
      chmodSync(join(bin, 'jq'), 0o755);
      const result = run('pull_request', forked, {
        PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
      });

      expect(result.status).toBe(1);
    });

    it('should refuse a pull request and take a push where there is no jq', () => {
      const hook = withTools(tempDir('runner-hook-'));
      const pull = run('pull_request', own, {}, hook);

      expect(pull.stdout).toContain('there is no jq');
      expect(pull.status).toBe(1);
      expect(run('push', {}, {}, hook).status).toBe(0);
    });
  });

  describe('stopping the job', () => {
    it('should kill the worker that ran it when it refuses', () => {
      const result = underWorker('pull_request', forked);

      expect(result.signal).toBe('SIGKILL');
      expect(result.stdout).toContain('::error title=Job refused by the runner::');
      expect(result.stdout).not.toContain('survived');
      expect(result.stdout).not.toContain('Job not stopped');
    });

    it('should kill the worker when the line saying why cannot be written', () => {
      const result = underWorker('pull_request', forked, script, '1</dev/null');

      expect(result.signal).toBe('SIGKILL');
    });

    it('should leave the worker alone when it lets the job through', () => {
      const result = underWorker('pull_request', own);

      expect(result.stdout).toContain('survived with 0');
      expect(result.stdout).not.toContain('::warning');
      expect(result.signal).toBeNull();
    });

    it('should kill the worker when a signal ends it before it has decided', () => {
      const dir = tempDir('runner-hook-');
      const reading = join(dir, 'reading');
      // a `jq` that is still reading when the hook is told to stop, and whose answer
      // would have let the job through
      writeFileSync(
        join(dir, 'jq'),
        `#!/bin/sh\n: >'${reading}'\n/bin/sleep 1\necho ${REPOSITORY}\n`
      );
      chmodSync(join(dir, 'jq'), 0o755);
      const worker = join(dir, 'Runner.Worker');
      symlinkSync('/bin/bash', worker);
      const stop = [
        `bash -e '${withTools(`${dir}:/usr/bin:/bin`)}' & hook=$!`,
        `until [ -e '${reading}' ]; do sleep 0.05; done`,
        'kill -TERM "$hook"; wait "$hook"; echo "survived with $?"',
      ].join('\n');
      const result = spawnSync(worker, ['-c', stop], {
        encoding: 'utf8',
        timeout: 30_000,
        env: hookEnv('pull_request', eventFile(own)),
      });

      expect(result.signal).toBe('SIGKILL');
      expect(result.stdout).toContain('stopped before it had decided');
      expect(result.stdout).not.toContain('Job allowed');
    });

    it('should write why before it kills the worker', async () => {
      // the runner reads the hook's output through a pipe: the refusal has to be
      // written before the worker is killed, or the log holds no reason
      const worker = join(tempDir('runner-hook-'), 'Runner.Worker');
      symlinkSync('/bin/bash', worker);
      const child = spawn(worker, ['-c', `bash -e '${script}'; sleep 30`], {
        env: hookEnv('pull_request', eventFile(forked)),
      });
      let output = '';
      child.stdout.on('data', (chunk) => (output += chunk));
      const signal = await new Promise((done) => child.on('close', (_, by) => done(by)));

      expect(signal).toBe('SIGKILL');
      expect(output).toContain('is not cb1kenobi/sigil');
    });
  });

  describe('a hook chained after it', () => {
    function next(body: string): Record<string, string> {
      const path = join(tempDir('runner-hook-'), 'job-started.sh');
      writeFileSync(path, body);
      return { RUNNER_GUARD_NEXT_HOOK: path };
    }

    it("should run once the job is let through, with the runner's PATH", () => {
      const result = run('push', {}, next('echo "next saw $PATH"\n'));

      expect(result.stdout).toContain(`next saw ${process.env.PATH}`);
      expect(result.status).toBe(0);
    });

    it('should fail the hook when it fails', () => {
      expect(run('push', {}, next('exit 7\n')).status).toBe(7);
    });

    it('should not run for a refused job', () => {
      const result = run('pull_request', forked, next('echo next ran\n'));

      expect(result.stdout).not.toContain('next ran');
      expect(result.status).toBe(1);
    });
  });
});
