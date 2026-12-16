import { commitOf, run, withBaseCheckout } from '../../scripts/base-checkout.mjs';
import { until } from '../until.js';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * `layout-measure.mjs --base-ref` makes a worktree and promises to take it away again
 * (SIG-943). What is asserted is the promise, over a real repository made here: that
 * after every way a run can end, git has no worktree of ours registered, no branch
 * made, and the directory is gone.
 *
 * The install and the build are the two steps a test swaps for a few lines of node --
 * a real pnpm install is a minute's work and is not what is being asked.
 */

const made = mkdtempSync(join(tmpdir(), 'sigil-base-checkout-test-'));
afterAll(() => rmSync(made, { force: true, recursive: true }));

const MODULE = pathToFileURL(resolve(import.meta.dirname, '../../scripts/base-checkout.mjs')).href;

const git = (repo: string, ...args: string[]) => {
  const ran = spawnSync(
    'git',
    ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args],
    { encoding: 'utf8' }
  );
  expect(ran.status, ran.stderr).toBe(0);
  return ran.stdout.trim();
};

let counter = 0;

/** A repository of one commit, on a branch of its own, holding one file. */
function repository(): { repo: string; sha: string } {
  const repo = join(made, `repo-${counter++}`);
  spawnSync('git', ['init', '--quiet', '--initial-branch', 'trunk', repo], { encoding: 'utf8' });
  writeFileSync(join(repo, 'marker.txt'), 'there');
  git(repo, 'add', 'marker.txt');
  git(repo, '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'one');
  return { repo, sha: git(repo, 'rev-parse', 'HEAD') };
}

/** The worktrees git has registered, the first of which is the repository itself. */
const worktrees = (repo: string) =>
  git(repo, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree '));

/** What a repository is left with, which is the whole of the promise. */
function leftover(repo: string) {
  return { branches: git(repo, 'branch', '--format=%(refname:short)'), trees: worktrees(repo) };
}

const node = (script: string, label = 'step') => ({
  args: ['-e', script],
  command: process.execPath,
  label,
});

const quiet = () => undefined;

describe('commitOf()', () => {
  it('should name the commit a branch, a short hash and HEAD each point at', () => {
    const { repo, sha } = repository();
    expect(commitOf(repo, 'trunk')).toBe(sha);
    expect(commitOf(repo, sha.slice(0, 8))).toBe(sha);
    expect(commitOf(repo, 'HEAD')).toBe(sha);
  });

  it('should refuse a ref that names nothing, and one that looks like a flag', () => {
    const { repo } = repository();
    expect(() => commitOf(repo, 'nowhere')).toThrow(`no commit named "nowhere" in ${repo}`);
    expect(() => commitOf(repo, '--all')).toThrow('no commit named "--all"');
  });
});

describe('withBaseCheckout()', () => {
  it('should hand over a checkout of the commit, and leave no worktree or branch behind', async () => {
    const { repo, sha } = repository();
    const before = leftover(repo);
    let seen: { exists: boolean; marker: boolean; registered: number; sha: string } | undefined;

    const result = await withBaseCheckout(
      repo,
      'trunk',
      async (root, commit) => {
        seen = {
          exists: existsSync(root),
          marker: existsSync(join(root, 'marker.txt')),
          registered: worktrees(repo).length,
          sha: commit,
        };
        // a file the way a build leaves one: untracked, so that `remove` has to be forced
        writeFileSync(join(root, 'dist.mjs'), 'built');
        return root;
      },
      { log: quiet, steps: [node("require('node:fs').writeFileSync('built.txt', 'yes')")] }
    );

    expect(seen).toEqual({ exists: true, marker: true, registered: 2, sha });
    expect(existsSync(result)).toBe(false);
    expect(leftover(repo)).toEqual(before);
  });

  it('should run its steps inside the checkout, in order', async () => {
    const { repo } = repository();
    await withBaseCheckout(
      repo,
      'trunk',
      async (root) => {
        expect(existsSync(join(root, 'one.txt'))).toBe(true);
        expect(existsSync(join(root, 'two.txt'))).toBe(true);
      },
      {
        log: quiet,
        steps: [
          node("require('node:fs').writeFileSync('one.txt', '')"),
          // reads what the first wrote, which is the order
          node("require('node:fs').copyFileSync('one.txt', 'two.txt')"),
        ],
      }
    );
  });

  it('should remove the checkout when the work throws', async () => {
    const { repo } = repository();
    const before = leftover(repo);
    let root = '';

    await expect(
      withBaseCheckout(
        repo,
        'trunk',
        async (dir) => {
          root = dir;
          throw new Error('the measure failed');
        },
        { log: quiet, steps: [] }
      )
    ).rejects.toThrow('the measure failed');

    expect(existsSync(root)).toBe(false);
    expect(leftover(repo)).toEqual(before);
  });

  it('should remove the checkout when a step fails, and say what the step wrote', async () => {
    const { repo } = repository();
    const before = leftover(repo);
    let reached = false;

    await expect(
      withBaseCheckout(
        repo,
        'trunk',
        async () => {
          reached = true;
        },
        {
          log: quiet,
          steps: [node("console.error('the build said no'); process.exit(3)", 'building')],
        }
      )
    ).rejects.toThrow(/failed in trunk \(3\)\nthe build said no/);

    expect(reached).toBe(false);
    expect(leftover(repo)).toEqual(before);
  });

  it('should register nothing for a ref that names no commit', async () => {
    const { repo } = repository();
    const before = leftover(repo);

    await expect(
      withBaseCheckout(repo, 'nowhere', async () => undefined, { log: quiet, steps: [] })
    ).rejects.toThrow('no commit named "nowhere"');

    expect(leftover(repo)).toEqual(before);
  });

  it('should collect a tracked command, so that run() reports its code and its output', async () => {
    const { code, output } = await run(process.execPath, [
      '-e',
      "console.log('out'); console.error('err'); process.exit(4)",
    ]);
    expect(code).toBe(4);
    expect(output).toContain('out');
    expect(output).toContain('err');
  });

  it('should remove the checkout when the process exits from inside the work', async () => {
    const { repo } = repository();
    const before = leftover(repo);
    const program = `
      import { withBaseCheckout } from ${JSON.stringify(MODULE)};
      await withBaseCheckout(${JSON.stringify(repo)}, 'trunk', async () => process.exit(7), {
        log: () => {},
        steps: [],
      });
    `;
    const ran = spawnSync(process.execPath, ['--input-type=module', '-e', program], {
      encoding: 'utf8',
    });
    expect(ran.status, ran.stderr).toBe(7);
    expect(leftover(repo)).toEqual(before);
  });

  // a read-only directory cannot be emptied, except by root and except on Windows
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'should report what the work threw, and not what the clean-up could not do',
    async () => {
      const { repo } = repository();
      let root = '';
      const locked = (dir: string) => join(dir, 'locked');

      await expect(
        withBaseCheckout(
          repo,
          'trunk',
          async (dir) => {
            root = dir;
            throw new Error('the measure failed');
          },
          {
            log: quiet,
            steps: [
              node(
                "const fs = require('node:fs'); fs.mkdirSync('locked/inner', { recursive: true }); fs.chmodSync('locked', 0o555)"
              ),
            ],
          }
        )
      ).rejects.toThrow('the measure failed');

      // what it could not remove is left for somebody to, and is made removable here
      chmodSync(locked(root), 0o755);
      rmSync(root, { force: true, recursive: true });
    }
  );

  // a signal cannot be sent on Windows, where a kill is a termination and no handler runs
  describe.skipIf(process.platform === 'win32')('when it is told to stop', () => {
    /**
     * Runs a program that checks a commit out and then waits, stops it with `signal` once it
     * says it is waiting, and reports how it ended and what git is left holding.
     */
    async function interrupted(where: 'step' | 'work', signal: NodeJS.Signals) {
      const { repo } = repository();
      const before = leftover(repo);
      // says it is there before it waits, which is how the test knows there is a process to stop
      // and not a moment it hopes is long enough for one to exist (SIG-1241)
      const there = join(made, `there-${counter++}`);
      const forever = `require('fs').writeFileSync(${JSON.stringify(there)}, ''); setTimeout(() => {}, 60000)`;
      const program = `
        import { run, withBaseCheckout } from ${JSON.stringify(MODULE)};
        const steps = ${where === 'step'} ? [{ args: ['-e', ${JSON.stringify(forever)}], command: process.execPath, label: 'waiting' }] : [];
        try {
          await withBaseCheckout(${JSON.stringify(repo)}, 'trunk', async (root) => {
            console.log('ready ' + root);
            await run(process.execPath, ['-e', ${JSON.stringify(forever)}]);
          }, { log: (line) => console.log('log ' + line), steps });
        } catch (error) {
          // what an app's own catch does with what reaches it
          console.error(error.message);
        }
      `;
      const child = spawn(process.execPath, ['--input-type=module', '-e', program], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let text = '';
      let errors = '';
      child.stderr.on('data', (chunk) => (errors += chunk));
      const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((settle) =>
        child.on('close', (code, by) => settle({ code, signal: by }))
      );
      await new Promise<void>((settle, fail) => {
        child.stdout.on('data', (chunk) => {
          text += chunk;
          // the step is running once it has been announced, and the work once it says so
          if (text.includes(where === 'step' ? 'log waiting' : 'ready ')) {
            settle();
          }
        });
        child.on('close', () => fail(new Error(`it ended before it was waiting:\n${text}`)));
      });
      // the step or the work is running once it has written its file, and that process is what is stopped
      try {
        await Promise.race([
          until(() => expect(existsSync(there), 'the process to stop never started').toBe(true)),
          ended.then(() => {
            throw new Error(`it ended before the process to stop was running:\n${text}`);
          }),
        ]);
      } catch (error) {
        // a program that is still running is stopped, so that a failure leaves no process and no checkout behind
        child.kill('SIGTERM');
        await ended;
        throw error;
      }
      child.kill(signal);
      const result = await ended;
      return { after: leftover(repo), before, errors, ...result, text };
    }

    it.each(['step', 'work'] as const)(
      'should remove the checkout on SIGINT during the %s, and die of the signal',
      async (where) => {
        const result = await interrupted(where, 'SIGINT');
        expect(result.signal, result.text).toBe('SIGINT');
        expect(result.after).toEqual(result.before);
        // a step that was stopped is not a build that broke, so nothing says it failed
        expect(result.errors).not.toContain('failed in');
      },
      20_000
    );

    it.each(['SIGTERM', 'SIGHUP'] as const)(
      'should remove the checkout on %s too',
      async (signal) => {
        const result = await interrupted('work', signal);
        expect(result.signal, result.text).toBe(signal);
        expect(result.after).toEqual(result.before);
      },
      20_000
    );
  });
});
