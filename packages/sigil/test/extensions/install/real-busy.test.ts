import { installDependencies } from '../../../src/extensions/install/dependencies.js';
import { fetchGit, resolveGit } from '../../../src/extensions/install/git.js';
import { installExtension } from '../../../src/extensions/install/index.js';
import { parseSource, type ParsedSource } from '../../../src/extensions/install/source.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { copyExecutable, HOLD, releaseHolders } from '../../executable.js';
import { REMOVAL_LEAK } from '../../refused-removal.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { sigilPkg, stubManager } from './helpers.js';
import {
  LOCK_WAIT,
  lockEnv,
  lockedBy,
  lockWait,
  pidsOf,
  PS_WAIT,
  stepsOf,
  ATTEMPTS,
  POWERSHELL,
  PS_FLAGS,
} from './locker.js';
import { retryStalled } from './retry-stalled.cjs';
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  openSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A real refusal, on Windows (SIG-1131).
 *
 * `scratch-removal.test.ts` and `dependencies-restore.test.ts` replace `node:fs` with a function
 * that throws, which proves the decisions on every platform and nothing about what Windows says.
 * A removal throws `refusedRemoval()`, the error this node gives; a write stays `EBUSY` from
 * `open`, which a held file answered on node 22, 24 and 26. These hold something real: a process
 * that has a directory as its working directory, which is what refuses the removal of that
 * directory, and a file opened with no sharing, which is what refuses a write to it. Nothing here
 * is mocked, so each test proves the same claim as its sibling against the answer the file system
 * gives.
 *
 * Windows only, and only CI runs it. A handle opened by `openSync()` would hold nothing: node
 * opens every file with `FILE_SHARE_DELETE`, so it neither stops a removal nor a rename, and a
 * file opened with no sharing can only be had from a program that asks for it, which is
 * PowerShell here. A process has its working directory only once it has started, so whoever
 * starts a holder waits for it to say that it does. What each premise answered is printed, so
 * that a CI log says what a real refusal looked like, and the premise tests assert it.
 */
const WINDOWS = process.platform === 'win32';

/**
 * A package manager that holds something after it has done what the stub does: the working
 * directory it was started in (a process that outlives it, as a build it started would), or
 * `package.json` with no sharing. `HOLD_FAIL` makes it fail once it holds the file.
 *
 * It waits until what it started says it holds, since a handle taken after the manager has
 * returned would be taken after the install has asked for the removal.
 */
const WRAPPER = `
const { spawn } = require('node:child_process');
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const env = process.env;
const argv = process.argv.slice(2);
const runs = !argv.includes('--version') && argv[0] !== 'config';
const hold = (command, args) => {
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  appendFileSync(env.HOLD_PIDS, child.pid + '\\n');
};
const waited = (path) => {
  const until = Date.now() + ${LOCK_WAIT};
  let text = '';
  while (!text && Date.now() < until) {
    if (existsSync(path)) text = readFileSync(path, 'utf-8').trim();
    if (!text) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
  return text;
};

if (runs && env.HOLD_CWD) {
  hold(env.HOLD_NODE, ['-e', env.HOLD_CODE]);
  if (!waited(env.HOLD_READY)) {
    process.stderr.write('the holder never started: nothing wrote ' + env.HOLD_READY + ' in ${LOCK_WAIT} ms');
    process.exit(5);
  }
}
require(env.HOLD_STUB);
if (runs && env.HOLD_FILE && !argv.includes('--ignore-scripts')) {
  hold(env.HOLD_NODE, [env.HOLD_LOCKER]);
  const said = waited(env.HOLD_LOCKED);
  if (said !== 'locked') {
    const reached = require(env.HOLD_MARKS).reached(env.HOLD_LOCKED);
    process.stderr.write('the lock was not taken: ' + (said || 'nothing was said') + ' (' + reached + ')');
    process.exit(4);
  }
  if (env.HOLD_FAIL) { process.stderr.write(env.HOLD_FAIL); process.exit(3); }
}
`;

let box: string;
let dir: string;
let pids: string;

/**
 * What a refusal looked like, which a CI log shows, as `code` and `syscall`.
 *
 * Measured on GitHub's `windows-latest` (SIG-1131): a **removal** of a directory a process is in is
 * `EBUSY` from `rmdir` on node 22 and `EPERM` from `rm` on node 24 and 26 (`EPERM, Permission
 * denied: '<path>'`, which names neither the call nor a busy resource), and a **write** to a file
 * opened with no sharing is `EBUSY` from `open` on all three.
 */
function said(what: string, error: unknown): { code?: string; syscall?: string } {
  const { code, errno, message, syscall } = error as NodeJS.ErrnoException;

  console.info(`real ${what}: ${JSON.stringify({ code, errno, syscall, message })}`);

  return { code, syscall };
}

/** The two answers to a removal that is refused, which node's own `rmSync` changed between 22 and 24. */
const REMOVAL = [
  { code: 'EBUSY', syscall: 'rmdir' },
  { code: 'EPERM', syscall: 'rm' },
];

/**
 * A package manager called `name` that holds what `env` says, on a `PATH` of its own directory.
 *
 * @param env - `HOLD_CWD` to keep a process in the directory it ran in, `lockEnv()` to take a
 *   file (`lockEnv()` from `locker.ts`), and whatever the stub reads besides.
 */
function holding(name: string, env: Record<string, string>): void {
  const bin = stubManager(box, name, {
    env: {
      HOLD_CODE: HOLD,
      HOLD_NODE: process.execPath,
      HOLD_PIDS: pids,
      HOLD_READY: join(box, 'held'),
      HOLD_STUB: join(box, `bin-${name}`, 'stub.cjs'),
      ...env,
    },
    log: join(box, 'stub.log'),
  });
  const wrapper = join(bin, 'wrapper.cjs');

  writeFileSync(wrapper, WRAPPER);
  writeFileSync(join(bin, `${name}.cmd`), `@"${process.execPath}" "${wrapper}" %*\r\n`);
  vi.stubEnv('PATH', bin);
}

/** A package on disk that depends on `left`, whose dependency has a script of its own. */
function bare(): string {
  const at = join(box, 'bare');

  mkdirSync(at, { recursive: true });
  writeFileSync(
    join(at, 'package.json'),
    JSON.stringify({ dependencies: { left: '1' }, name: 'bare', scripts: { prepare: 'husky' } })
  );

  return at;
}

/** The options of a run that goes on to the second install, which is the one with scripts. */
const SCRIPTS = { allowScripts: true, onScripts: () => undefined };

/** The directories of the extensions directory that are a scratch directory's. */
function leftovers(): string[] {
  return (existsSync(dir) ? readdirSync(dir) : []).filter((name) => name.startsWith('.partial-'));
}

beforeEach(() => {
  box = tempDir('sigil-real-busy-');
  dir = join(box, 'extensions');
  pids = join(box, 'holders.log');
  vi.stubEnv('STUB_DEP', JSON.stringify({ scripts: { postinstall: 'node x.js' } }));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  // before the suite removes `box`: a directory somebody is in cannot be
  await releaseHolders(pids);
});

/** Waits for a file to say something, and answers what it said. */
async function told(path: string, within = 60_000): Promise<string> {
  const until = Date.now() + within;

  while (Date.now() < until) {
    const text = existsSync(path) ? readFileSync(path, 'utf-8').trim() : '';

    if (text !== '') {
      return text;
    }

    await new Promise((done) => setTimeout(done, 100));
  }

  return '';
}

/**
 * How long vitest gives each case below before it calls it hung (SIG-1131 gave them all 90 s, and
 * SIG-1216 named it): twice `LOCK_WAIT`, which is the longest a case waits for a PowerShell it started.
 * The arithmetic, with `PS_WAIT` 15 s, `ATTEMPTS` 2 and `END_WAIT` 5 s: `LOCK_WAIT` is
 * 2 x (15 s + 5 s) + 5 s, 45 s, so this is 90 s. All eight cases are this one budget and not eight,
 * because they share the reason, that every wait ends before vitest does, and differ only in how long the wait is:
 *
 * - the write and the three package manager cases wait `LOCK_WAIT` for the locker or the holder
 *   (the wrapper's `waited()` and `lockedByLocker()`), 45 s;
 * - the stall case waits `lockWait(STALL_WAIT)`, 2 x (8 s + 5 s) + 5 s, 31 s;
 * - the two git cases wait `LOCK_WAIT` for the holder the stand-in `git`'s `init` starts (the
 *   preload's wait for `HOLD_READY`), and then pay two refused removals, about 5 s on node 24 and
 *   26 (SIG-1163): inside 90 s with 40 s to spare;
 * - the removal case waits for a plain `node`, which is no PowerShell, for up to `told()`'s 60 s
 *   (a default of its own, not derived from `LOCK_WAIT`), and then removes with node's linear
 *   backoff of at most 1.5 s: the one wait that is not `LOCK_WAIT`, and it leaves 28 s.
 *
 * A wait as long as the timeout loses to it, and vitest's bare timeout would replace the step that
 * was reached (the failure SIG-1131 was written to stop), so each wait ends before this does and
 * names its step. Derived and not written as `90_000`, so that a change to `PS_WAIT` or `ATTEMPTS`
 * moves it, and `git-budget.test.ts` (SIG-1214) has no literal to refuse: that guard is for the
 * git budget, and this is a different one with the same number.
 */
const CASE_TIMEOUT = 2 * LOCK_WAIT;

/** How long the test of the locker lets a PowerShell say nothing: more than four times the slowest start measured (1.8 s). */
const STALL_WAIT = 8000;

/**
 * Starts the locker on `file` and answers what it said: `locked`, or why not, or nothing when
 * even its own wait ran out. What it did is printed, so that a CI log shows the steps of a lock
 * that took one second and of one that took two PowerShells.
 *
 * @param file - What is to be held with no sharing.
 * @param options - `stall` and `wait`, as `lockEnv()` takes them.
 */
async function lockedByLocker(
  file: string,
  options: { stall?: string; wait?: number } = {}
): Promise<string> {
  const child = spawn(process.execPath, [join(box, 'locker.cjs')], {
    detached: true,
    env: { ...process.env, ...lockEnv(box, file, { ...options, pids }) },
    stdio: 'ignore',
    windowsHide: true,
  });

  child.unref();
  appendFileSync(pids, `${child.pid}\n`);

  const locked = await told(join(box, 'locked'), lockWait(options.wait ?? PS_WAIT));

  console.info(
    `the lock: ${locked || 'nothing'}; ${stepsOf(box)}; PowerShell said: ${lockedBy(box).replace(/\n/gu, ' | ')}`
  );

  return locked;
}

/** What a PowerShell that runs a statement of its script leaves behind, and then ends. */
const MARK_PS1 = '[IO.File]::WriteAllText($env:HOLD_MARK, [string]$PID)\n';

/** Which of `startedBy()`'s PowerShells this is, so that each has a mark file of its own. */
let started = 0;

/**
 * Starts a PowerShell on a script that writes a file as its first statement, and says whether it
 * did (SIG-1162). It is started as the locker starts one, by `retryStalled()`, so that a PowerShell
 * that stalls (SIG-1131) is ended and started once more rather than failing a premise about
 * something else; a PowerShell that **ends** having written nothing is not started again, and
 * `attempts` says so.
 *
 * @param options - `detached` is `spawn()`'s, and `log` gives the PowerShell a file for its output
 *   and its errors in place of `'ignore'`.
 */
async function startedBy(options: { detached: boolean; log?: boolean }): Promise<{
  attempts: number;
  code: number | null | undefined;
  marked: boolean;
  printed: string;
}> {
  const name = `mark-${++started}`;
  const mark = join(box, name);
  const log = join(box, `${name}.log`);
  const script = join(box, 'mark.ps1');
  const fd = options.log ? openSync(log, 'a') : undefined;

  writeFileSync(script, MARK_PS1);

  try {
    const result = await retryStalled({
      attempts: ATTEMPTS,
      heard: () => existsSync(mark),
      onStep: (step) => {
        // not seen to go, so it is something to end after the test; one that went is left out, since
        // its pid may be somebody else's by then
        if (step.event === 'left') {
          appendFileSync(pids, `${step.pid}\n`);
        }
      },
      stall: PS_WAIT,
      start: () =>
        spawn(POWERSHELL, [...PS_FLAGS, script], {
          detached: options.detached,
          env: { ...process.env, HOLD_MARK: mark },
          stdio: fd === undefined ? 'ignore' : ['ignore', fd, fd],
          windowsHide: true,
        }),
    });

    return {
      attempts: result.attempts,
      code: result.code,
      marked: existsSync(mark),
      printed: existsSync(log) ? readFileSync(log, 'utf-8').trim() : '',
    };
  } finally {
    if (fd !== undefined) {
      closeSync(fd);
    }
  }
}

/** What a write to a file does, as `code` and `syscall`, or `undefined` when it went through. */
function refusedWrite(file: string): { code?: string; syscall?: string } | undefined {
  try {
    writeFileSync(file, 'x');
  } catch (error) {
    return said('write to a file opened with no sharing', error);
  }

  return undefined;
}

/** What `rmSync()` throws for a directory, with the retries a scratch removal is given. */
function refusedRemoval(path: string): unknown {
  try {
    rmSync(path, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
  } catch (error) {
    return error;
  }

  return undefined;
}

describe.runIf(WINDOWS)('what Windows answers to a removal and a write it refuses', () => {
  it(
    'should refuse the removal of a directory a process is in',
    async () => {
      const held = join(box, 'held-directory');

      mkdirSync(held);
      // not through `holding()`: the premise is about the file system and nothing of ours
      const child = spawn(process.execPath, ['-e', HOLD], {
        cwd: held,
        detached: true,
        env: { ...process.env, HOLD_READY: join(box, 'held') },
        stdio: 'ignore',
        windowsHide: true,
      });

      child.unref();
      appendFileSync(pids, `${child.pid}\n`);
      expect(await told(join(box, 'held'))).toBe('1');

      const caught = refusedRemoval(held);

      expect(caught).toBeInstanceOf(Error);
      expect(REMOVAL).toContainEqual(said('removal of a directory a process is in', caught));
      expect(existsSync(held)).toBe(true);
    },
    CASE_TIMEOUT
  );

  it(
    'should end a PowerShell started detached before it runs a line, and run one that is not',
    async () => {
      // the same script and the same streams, so that detaching is the one thing that differs
      for (const log of [false, true]) {
        const detached = await startedBy({ detached: true, log });

        console.info(
          `a detached PowerShell, ${log ? 'output in a file' : 'no streams'}: ${JSON.stringify(detached)}`
        );
        // it ended by itself, once, with status 0, and neither wrote the mark nor printed an error
        expect(detached, 'a PowerShell started detached ran its script').toEqual({
          attempts: 1,
          code: 0,
          marked: false,
          printed: '',
        });
      }

      // and the same PowerShell, with no streams and not detached, runs it
      const attached = await startedBy({ detached: false });

      console.info(`a PowerShell that is not detached, no streams: ${JSON.stringify(attached)}`);
      expect(attached.marked, 'a PowerShell that was not detached did not run its script').toBe(
        true
      );
      expect(attached.code).toBe(0);
    },
    CASE_TIMEOUT
  );

  it(
    'should refuse the write to a file opened with no sharing',
    async () => {
      const file = join(box, 'locked.json');

      writeFileSync(file, '{}');

      const locked = await lockedByLocker(file);

      expect(locked, `the lock was not taken: ${stepsOf(box)}`).toBe('locked');
      expect(refusedWrite(file)).toEqual({ code: 'EBUSY', syscall: 'open' });
    },
    CASE_TIMEOUT
  );

  it(
    'should end a PowerShell that reported nothing and take the lock with a second',
    async () => {
      const file = join(box, 'locked.json');

      writeFileSync(file, '{}');

      // the first PowerShell sleeps before the first line of its script, as a hung one does
      const locked = await lockedByLocker(file, { stall: '1', wait: STALL_WAIT });
      const spawned = pidsOf(box, 'spawned');

      expect(locked, `the lock was not taken: ${stepsOf(box)}`).toBe('locked');
      // two were started, only the second ran a line of its script, and the locker saw the first go
      expect(spawned).toHaveLength(2);
      expect(pidsOf(box, 'began')).toEqual([spawned[1]]);
      expect(pidsOf(box, 'ended')).toEqual([spawned[0]]);
      // and the lock is the second's
      expect(refusedWrite(file)).toEqual({ code: 'EBUSY', syscall: 'open' });
    },
    CASE_TIMEOUT
  );
});

describe.runIf(WINDOWS)('a scratch directory a process still holds', () => {
  it(
    'should keep the manager failure, not the removal, and leave the directory for the sweep',
    async () => {
      // the manager started something that outlives it, in the directory it ran in
      holding('npm', { HOLD_CWD: '1', STUB_EXIT: '1' });

      const pack = join(box, 'ext.tgz');

      writeFileSync(pack, tgz(sigilPkg('ext', '1.0.0', { dependencies: { left: '^1' } })));

      const error = await installExtension(pack, { dir }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(CLIError);
      expect((error as Error).message).toMatch(/npm could not install .*\(exit 1\)/);
      expect((error as Error).message).not.toMatch(/EBUSY|EPERM|EACCES|rmdir|\.partial-/);
      // something was started, so what is left is what it holds and not an accident of timing
      expect(readFileSync(pids, 'utf-8').trim()).not.toBe('');
      // left where the sweep of `.partial-*` finds it, and nothing else is: no mount
      expect(leftovers()).toHaveLength(1);
      expect(readdirSync(dir).filter((name) => !name.startsWith('.partial-'))).toEqual([]);
      // and the refusal the install swallowed is a real one
      const refusal = refusedRemoval(join(dir, leftovers()[0] as string));

      expect(refusal).toBeInstanceOf(Error);
      expect(REMOVAL).toContainEqual(
        said('removal of the scratch directory the install left', refusal)
      );
    },
    CASE_TIMEOUT
  );
});

/**
 * A `git` that leaves a process behind in the directory it was run in (SIG-1163).
 *
 * `fetchedGit()` runs every `git` in the scratch repository, so a process that outlives one of
 * them holds that directory as its working directory, as a credential helper or a hook that
 * kept running would. A `.cmd` is not what to use for one: node refuses to start it without a
 * shell, and `fetchedGit()` starts none. So this is a program of its own, a copy of `node` named
 * `git` that a preload turns into the stand-in when it was started the way `git` is (a word where a
 * script would be), as `stubManager()` does for a native manager. `fetch` starts with `-c`, which
 * node reads as its own `--check`; what is wanted of the arguments is only which of `init`, `fetch`,
 * `rev-parse` and `config` was asked (`config` exits 1, as git does for a `core.sshCommand` nobody
 * set), so the preload looks for the word.
 *
 * `init` starts the holder and waits for it to say that it holds the directory, since a handle
 * taken after `git` had returned would be taken after the removal was asked for. `fetch` fails
 * when `GIT_FAIL` says so, and `rev-parse` names a commit, which is all that `resolveGit()` needs
 * of a fetch that worked.
 */
const GIT = `
const { spawn } = require('node:child_process');
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { relative } = require('node:path');
const env = process.env;
const script = process.argv[1];
if (script !== undefined && !existsSync(script)) {
  const args = [relative(process.cwd(), script), ...process.argv.slice(2)];
  if (args.includes('init')) {
    const child = spawn(env.HOLD_NODE, ['-e', env.HOLD_CODE], {
      cwd: process.cwd(),
      detached: true,
      env: { ...env, NODE_OPTIONS: '' },
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    appendFileSync(env.HOLD_PIDS, child.pid + '\\n');
    const until = Date.now() + ${LOCK_WAIT};
    let text = '';
    while (!text && Date.now() < until) {
      if (existsSync(env.HOLD_READY)) text = readFileSync(env.HOLD_READY, 'utf-8').trim();
      if (!text) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
    if (!text) {
      process.stderr.write('the holder never started: nothing wrote ' + env.HOLD_READY);
      process.exit(5);
    }
  } else if (args.includes('fetch') && env.GIT_FAIL) {
    process.stderr.write(env.GIT_FAIL);
    process.exit(128);
  } else if (args.includes('rev-parse')) {
    process.stdout.write('0123456789abcdef0123456789abcdef01234567\\n');
  } else if (args.includes('config')) {
    process.exit(1);
  }
  process.exit(0);
}
`;

/** A `git` on `PATH` that holds the directory it was run in, and fails its fetch with `fail` if it is given one. */
function gitHolding(fail?: string): void {
  const bin = join(box, 'bin-git');
  const preload = join(bin, 'preload.cjs');

  mkdirSync(bin, { recursive: true });
  copyExecutable(process.execPath, join(bin, WINDOWS ? 'git.exe' : 'git'));
  writeFileSync(preload, GIT);
  vi.stubEnv(
    'NODE_OPTIONS',
    `${process.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(preload)}`.trim()
  );
  vi.stubEnv('HOLD_CODE', HOLD);
  vi.stubEnv('HOLD_NODE', process.execPath);
  vi.stubEnv('HOLD_PIDS', pids);
  vi.stubEnv('HOLD_READY', join(box, 'held'));
  vi.stubEnv('GIT_FAIL', fail ?? '');
  vi.stubEnv('PATH', bin);
}

/** A git source for an address nothing is ever sent to, since the `git` that is run is the stand-in. */
function gitSource(): Extract<ParsedSource, { kind: 'git' }> {
  const parsed = parseSource('git+https://example.invalid/acme/ext.git');

  if (parsed.kind !== 'git') {
    throw new Error('not a git source');
  }

  return parsed;
}

describe.runIf(WINDOWS)(
  'a git fetch whose scratch repository a process still holds (SIG-1163)',
  () => {
    /** What the stand-in says when the fetch fails: a line no refusal of a removal could be mistaken for. */
    const SAID = 'fatal: stand-in git: the remote hung up unexpectedly';

    it(
      'should keep the git failure, not the removal, and leave the directory for the sweep',
      async () => {
        gitHolding(SAID);

        const error = await fetchGit(gitSource(), dir, 1024 * 1024).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(CLIError);
        expect((error as Error).message).toMatch(/^git fetch failed for .*the remote hung up/);
        expect((error as Error).message).not.toMatch(REMOVAL_LEAK);
        expect((error as Error).message).not.toMatch(/EBUSY|EPERM|EACCES|rmdir|\.partial-/);
        // something was started, so what is left is what it holds and not an accident of timing
        expect(readFileSync(pids, 'utf-8').trim()).not.toBe('');
        // left where the sweep of `.partial-*` finds it, and nothing else is
        expect(leftovers()).toHaveLength(1);
        expect(readdirSync(dir)).toEqual(leftovers());
        // and the refusal the fetch swallowed is a real one
        const refusal = refusedRemoval(join(dir, leftovers()[0] as string));

        expect(refusal).toBeInstanceOf(Error);
        expect(REMOVAL).toContainEqual(
          said('removal of the scratch repository a git left held', refusal)
        );
      },
      CASE_TIMEOUT
    );

    it(
      'should answer the commit when the removal is refused after a fetch that worked',
      async () => {
        gitHolding();

        // `resolveGit()` is the same body without the archive, so a fetch that worked ends at the removal
        await expect(resolveGit(gitSource(), dir)).resolves.toBe(
          '0123456789abcdef0123456789abcdef01234567'
        );
        expect(readFileSync(pids, 'utf-8').trim()).not.toBe('');
        expect(leftovers()).toHaveLength(1);

        const refusal = refusedRemoval(join(dir, leftovers()[0] as string));

        expect(refusal).toBeInstanceOf(Error);
        expect(REMOVAL).toContainEqual(
          said('removal of the scratch repository after a fetch that worked', refusal)
        );
      },
      CASE_TIMEOUT
    );
  }
);

describe.runIf(WINDOWS)('a package.json a process still holds', () => {
  /** What the manager is told to do: take the file once its own work is done. */
  const lock = (at: string, more: Record<string, string> = {}): Record<string, string> => ({
    ...lockEnv(box, join(at, 'package.json'), { pids }),
    ...more,
  });

  it(
    'should fail the install, and say what, when it cannot be put back',
    async () => {
      const at = bare();

      holding('npm', lock(at));

      const error = await installDependencies(at, { dependencies: { left: '1' } }, SCRIPTS).catch(
        (e: unknown) => e
      );

      expect(error).toBeInstanceOf(CLIError);
      expect((error as Error).message).toMatch(
        /^The package could not be put back as it was shipped after its dependencies' install scripts ran \(EBUSY\), so nothing was installed\.$/
      );
      expect((error as Error).message).not.toContain(basename(at));
      expect(said('put-back of a package.json', (error as Error).cause)).toEqual({
        code: 'EBUSY',
        syscall: 'open',
      });
    },
    CASE_TIMEOUT
  );

  it(
    'should keep the manager failure, not the put-back that failed',
    async () => {
      const at = bare();

      holding('npm', lock(at, { HOLD_FAIL: 'the manager failed: left is not installed' }));

      const error = await installDependencies(at, { dependencies: { left: '1' } }, SCRIPTS).catch(
        (e: unknown) => e
      );

      expect(error).toBeInstanceOf(CLIError);
      expect((error as Error).message).toMatch(/the manager failed: left is not installed/);
      expect((error as Error).message).not.toMatch(/EBUSY|EPERM|EACCES|put back/);
    },
    CASE_TIMEOUT
  );
});

describe('the budget of the cases above (SIG-1216)', () => {
  it('should be twice what the locker is waited for, so that every wait ends with its step named', () => {
    // 2 x (15 s + 5 s) + 5 s is 45 s, and twice that is the 90 s SIG-1131 gave each case
    expect(LOCK_WAIT).toBe(45_000);
    expect(CASE_TIMEOUT).toBe(90_000);
    expect(CASE_TIMEOUT).toBe(2 * LOCK_WAIT);
    // the stall case asks for a shorter window, and its wait is inside that
    expect(lockWait(STALL_WAIT)).toBeLessThanOrEqual(LOCK_WAIT);
  });
});
