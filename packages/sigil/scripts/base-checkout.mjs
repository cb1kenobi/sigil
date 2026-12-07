/**
 * A checkout of a git ref that exists for as long as something is measured against it,
 * so that `layout-measure.mjs --base-ref` is one command and not a worktree made and
 * built by hand first (SIG-943).
 *
 * What it promises is the end of it: the worktree is removed, and so is the directory,
 * **whichever way the run ends** -- the work returning, the work throwing, a step of the
 * build failing, the process being told to stop (`SIGINT`, `SIGTERM`, `SIGHUP`), and a
 * `process.exit()` from anywhere. The worktree is made **detached**, so there is no branch
 * to leave behind and the only thing that can be left registered is the worktree itself,
 * which `git worktree remove` answers for.
 *
 * The signals are the reason the work is asynchronous. A node process that is in a
 * synchronous loop does not run its signal handlers, so a measure that ran in this process
 * would ignore `Ctrl+C` for the minute it takes and leave the worktree to the operating
 * system's cleanup of a temporary directory, which does not know it is a worktree. The
 * caller runs the measure as a child through `run()` instead, and this process, which is
 * idle while it waits, is the one that hears the signal, stops the child, cleans up, and
 * then raises the signal again with no handler in the way so that the exit status says
 * what happened.
 *
 * Not reused between runs, and that is deliberate: the build is. The second run against a
 * commit pays for an install (a few seconds with a warm store) and gets its `dist/` from
 * turbo's cache, which is keyed by what the build reads and shared by every worktree of
 * this repository -- so a copy of `dist/` kept here would be a second cache over the first,
 * with its own idea of when it is stale. A directory kept between runs is also the one
 * thing that would have to be there for the "no worktree left behind" promise to be false.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** What a checkout needs before its `dist/` is there to be read. */
export const BUILD_STEPS = [
  {
    args: ['install', '--frozen-lockfile', '--prefer-offline'],
    command: 'pnpm',
    label: 'installing',
  },
  {
    args: ['exec', 'turbo', 'run', 'build', '--filter=@ttylabs/sigil'],
    command: 'pnpm',
    label: 'building',
  },
];

/** The signals that stop a run. */
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/** How much of a failed step's output is put in the error. */
const TAIL = 30;

/** The child processes running now, so that a signal can stop them. */
const running = new Set();

/**
 * Runs a command and says how it ended.
 *
 * Every command goes through here so that a signal can stop the whole of what is
 * running: a child nobody tracks is one that goes on writing into a directory that
 * is being removed.
 *
 * @param {string} command - The program.
 * @param {string[]} args - Its arguments.
 * @param {{ cwd?: string, inherit?: boolean }} [options] - Where to run it, and whether its
 *   output is this process's own rather than collected.
 * @returns {Promise<{ code: number | null, output: string }>} How it ended and, where it was
 *   collected, what it wrote.
 */
export function run(command, args, { cwd, inherit = false } = {}) {
  return new Promise((settle, fail) => {
    const child = spawn(command, args, {
      cwd,
      // pnpm is a `.cmd` shim on Windows, which only a shell can start
      shell: process.platform === 'win32' && command === 'pnpm',
      stdio: inherit ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'],
    });
    running.add(child);

    let output = '';
    child.stdout?.on('data', (chunk) => (output += chunk));
    child.stderr?.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => {
      running.delete(child);
      fail(error);
    });
    child.on('close', (code) => {
      running.delete(child);
      settle({ code, output });
    });
  });
}

/** Stops everything `run()` started and waits for it to be gone, for a while. */
async function stopRunning() {
  const children = [...running];
  for (const child of children) {
    child.kill('SIGTERM');
  }
  const gone = Promise.all(
    children.map((child) => new Promise((settle) => child.once('close', settle)))
  );
  const timeout = new Promise((settle) => setTimeout(settle, 5000).unref());
  await Promise.race([gone, timeout]);
  for (const child of children) {
    child.kill('SIGKILL');
  }
}

/** Runs git in `repo`, and says whether it worked. */
function git(repo, args) {
  return spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
}

/**
 * The commit a ref names.
 *
 * @param {string} repo - A checkout of the repository the ref is in.
 * @param {string} ref - A branch, a tag, a commit or anything else `git` reads as one.
 * @returns {string} The full commit hash.
 * @throws When there is no such commit.
 */
export function commitOf(repo, ref) {
  // `--end-of-options` so that a ref that starts with a dash is a ref and not a flag
  const found = git(repo, [
    'rev-parse',
    '--verify',
    '--quiet',
    '--end-of-options',
    `${ref}^{commit}`,
  ]);
  const sha = found.stdout?.trim();
  if (found.status !== 0 || !sha) {
    throw new Error(`no commit named "${ref}" in ${repo}`);
  }
  return sha;
}

/**
 * Makes a checkout of `ref`, builds it, hands it to `use`, and removes it.
 *
 * @param {string} repo - A checkout of the repository the ref is in; the worktree is
 *   registered against it.
 * @param {string} ref - What to check out.
 * @param {(root: string, sha: string) => Promise<T>} use - What to do with the checkout. It
 *   should run what it runs through `run()`, so that a signal stops it.
 * @param {{ steps?: typeof BUILD_STEPS, log?: (line: string) => void }} [options] - What
 *   to run in the checkout before `use` (the install and the build, unless a test says
 *   otherwise) and where progress is said.
 * @returns {Promise<T>} What `use` returned.
 * @throws What `use` threw, or a step's failure with the end of its output.
 * @template T
 */
export async function withBaseCheckout(repo, ref, use, options = {}) {
  const { log = (line) => console.error(line), steps = BUILD_STEPS } = options;
  const sha = commitOf(repo, ref);

  const dir = mkdtempSync(join(tmpdir(), 'sigil-base-'));
  let added = false;
  let cleaned = false;

  // synchronous, because the last place it runs is a `process.on('exit')` handler
  const cleanup = () => {
    if (cleaned) {
      return;
    }
    cleaned = true;
    const removed = added ? git(repo, ['worktree', 'remove', '--force', dir]) : undefined;
    try {
      rmSync(dir, { force: true, maxRetries: 3, recursive: true });
    } catch (error) {
      // what is in flight is the news, and a cleanup that throws would replace it (or, in
      // a signal handler or an `exit` listener, be the news instead); the directory is
      // named so that somebody can remove it
      console.error(`could not remove ${dir}: ${error instanceof Error ? error.message : error}`);
    }
    // only when git could not unregister it itself: `prune` drops **every** worktree whose
    // directory is missing, and another checkout's that is on an unmounted disk is not ours
    if (removed !== undefined && removed.status !== 0) {
      git(repo, ['worktree', 'prune']);
    }
  };

  let stopping = false;
  const stop = async (signal) => {
    if (stopping) {
      return;
    }
    stopping = true;
    try {
      await stopRunning();
      cleanup();
    } finally {
      detach();
      // with nothing listening, so that the status is the signal's own
      process.kill(process.pid, signal);
    }
  };
  const handlers = SIGNALS.map((signal) => [signal, () => void stop(signal)]);
  const detach = () => {
    for (const [signal, handler] of handlers) {
      process.removeListener(signal, handler);
    }
    process.removeListener('exit', cleanup);
  };
  for (const [signal, handler] of handlers) {
    process.on(signal, handler);
  }
  process.on('exit', cleanup);

  try {
    log(`checking out ${sha.startsWith(ref) ? sha.slice(0, 8) : `${ref} (${sha.slice(0, 8)})`}`);
    const made = git(repo, ['worktree', 'add', '--detach', '--quiet', dir, sha]);
    if (made.status !== 0) {
      throw new Error(`could not check out ${ref}: ${made.stderr?.trim() ?? ''}`);
    }
    added = true;

    for (const { args, command, label } of steps) {
      log(`${label} ${ref}`);
      const { code, output } = await run(command, args, { cwd: dir });
      if (code !== 0) {
        if (stopping) {
          // the step ended because it was stopped: the signal is being answered, and a
          // failure line in front of it would say the build broke
          await new Promise(() => {});
        }
        const tail = output.trimEnd().split('\n').slice(-TAIL).join('\n');
        throw new Error(`${command} ${args.join(' ')} failed in ${ref} (${code})\n${tail}`);
      }
    }

    return await use(dir, sha);
  } finally {
    cleanup();
    detach();
  }
}
