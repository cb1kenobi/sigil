import { installDependencies } from '../../../src/extensions/install/dependencies.js';
import { installExtension } from '../../../src/extensions/install/index.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { HOLD, releaseHolders } from '../../executable.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { sigilPkg, stubManager } from './helpers.js';
import { spawn } from 'node:child_process';
import {
  appendFileSync,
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
 * A real `EBUSY`, on Windows (SIG-1131).
 *
 * `scratch-removal.test.ts` and `dependencies-restore.test.ts` replace `node:fs` with a function
 * that throws an `EBUSY`-shaped error, which proves the decisions on every platform and nothing
 * about what Windows says. These hold something real: a process that has a directory as its
 * working directory, which is what refuses the removal of that directory, and a file opened
 * with no sharing, which is what refuses a write to it. Nothing here is mocked, so each test
 * proves the same claim as its sibling against the answer the file system gives.
 *
 * Windows only, and only CI runs it. A handle opened by `openSync()` would hold nothing: node
 * opens every file with `FILE_SHARE_DELETE`, so it neither stops a removal nor a rename, and a
 * file opened with no sharing can only be had from a program that asks for it, which is
 * PowerShell here. What each premise answered is printed, so that a CI log says what a real
 * refusal looked like.
 */
const WINDOWS = process.platform === 'win32';

/** Opens the file named by the environment with no sharing, says so, and waits to be ended. */
const LOCK =
  "$f = [IO.File]::Open($env:HOLD_FILE, 'Open', 'Read', 'None'); Set-Content -LiteralPath $env:HOLD_READY -Value 1; Start-Sleep -Seconds 600";

/** Where Windows PowerShell is, which a manager's `PATH` of its own directory cannot find. */
const POWERSHELL = join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
);

/**
 * A package manager that holds something after it has done what the stub does: the working
 * directory it was started in (a process that outlives it, as a build it started would), or
 * `package.json` with no sharing. `HOLD_FAIL` makes it fail once it holds the file.
 */
const WRAPPER = `
const { spawn } = require('node:child_process');
const { appendFileSync, existsSync } = require('node:fs');
const env = process.env;
const argv = process.argv.slice(2);
const runs = !argv.includes('--version') && argv[0] !== 'config';
const note = (pid) => appendFileSync(env.HOLD_PIDS, pid + '\\n');
const hold = (command, args) => {
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  note(child.pid);
};

if (runs && env.HOLD_CWD) hold(env.HOLD_NODE, ['-e', env.HOLD_CODE]);
require(env.HOLD_STUB);
if (runs && env.HOLD_LOCK && !argv.includes('--ignore-scripts')) {
  hold(env.HOLD_SHELL, ['-NoProfile', '-NonInteractive', '-Command', env.HOLD_LOCK]);
  const until = Date.now() + 60000;
  while (!existsSync(env.HOLD_READY) && Date.now() < until) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
  if (!existsSync(env.HOLD_READY)) { process.stderr.write('the lock was never taken'); process.exit(4); }
  if (env.HOLD_FAIL) { process.stderr.write(env.HOLD_FAIL); process.exit(3); }
}
`;

let box: string;
let dir: string;
let pids: string;

/** What a refusal looked like, which is the thing CI is asked to show. */
function said(what: string, error: unknown): void {
  const { code, errno, message, syscall } = error as NodeJS.ErrnoException;

  console.info(`real ${what}: ${JSON.stringify({ code, errno, syscall, message })}`);
}

/**
 * A package manager called `name` that holds what `env` says, on a `PATH` of its own directory.
 *
 * @param env - `HOLD_CWD` to keep a process in the directory it ran in, `HOLD_LOCK` to take a
 *   file, and whatever the stub reads besides.
 */
function holding(name: string, env: Record<string, string>): void {
  const bin = stubManager(box, name, {
    env: {
      HOLD_CODE: HOLD,
      HOLD_NODE: process.execPath,
      HOLD_PIDS: pids,
      HOLD_READY: join(box, 'ready'),
      HOLD_SHELL: POWERSHELL,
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

describe.runIf(WINDOWS)('what Windows answers to a removal and a write it refuses', () => {
  it('should refuse the removal of a directory a process is in, after the retries', async () => {
    const held = join(box, 'held');

    mkdirSync(held);
    // not through `holding()`: the premise is about the file system and nothing of ours
    const child = spawn(process.execPath, ['-e', HOLD], {
      cwd: held,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });

    child.unref();
    appendFileSync(pids, `${child.pid}\n`);

    let caught: unknown;

    try {
      rmSync(held, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    said('removal of a directory a process is in', caught);
    expect(existsSync(held)).toBe(true);
  });

  it('should refuse the write to a file opened with no sharing', async () => {
    const file = join(box, 'locked.json');

    writeFileSync(file, '{}');

    const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', LOCK], {
      detached: true,
      env: { ...process.env, HOLD_FILE: file, HOLD_READY: join(box, 'ready') },
      stdio: 'ignore',
      windowsHide: true,
    });

    child.unref();
    appendFileSync(pids, `${child.pid}\n`);

    const until = Date.now() + 60_000;

    while (!existsSync(join(box, 'ready')) && Date.now() < until) {
      await new Promise((done) => setTimeout(done, 100));
    }

    expect(existsSync(join(box, 'ready'))).toBe(true);

    let caught: unknown;

    try {
      writeFileSync(file, 'x');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    said('write to a file opened with no sharing', caught);
  }, 90_000);
});

describe.runIf(WINDOWS)('a scratch directory a process still holds', () => {
  it('should keep the manager failure, not the removal, and leave the directory for the sweep', async () => {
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
  }, 60_000);
});

describe.runIf(WINDOWS)('a package.json a process still holds', () => {
  /** What the manager is told to do: take the file once its own work is done. */
  const lock = (more: Record<string, string> = {}): Record<string, string> => ({
    HOLD_FILE: '',
    HOLD_LOCK: LOCK,
    ...more,
  });

  it('should fail the install, and say what, when it cannot be put back', async () => {
    const at = bare();

    holding('npm', lock({ HOLD_FILE: join(at, 'package.json') }));

    const error = await installDependencies(at, { dependencies: { left: '1' } }, SCRIPTS).catch(
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toMatch(
      /^The package could not be put back as it was shipped after its dependencies' install scripts ran \(\w+\), so nothing was installed\.$/
    );
    expect((error as Error).message).not.toContain(basename(at));
    said('put-back of a package.json', (error as Error).cause);
  }, 90_000);

  it('should keep the manager failure, not the put-back that failed', async () => {
    const at = bare();

    holding(
      'npm',
      lock({
        HOLD_FAIL: 'the manager failed: left is not installed',
        HOLD_FILE: join(at, 'package.json'),
      })
    );

    const error = await installDependencies(at, { dependencies: { left: '1' } }, SCRIPTS).catch(
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toMatch(/the manager failed: left is not installed/);
    expect((error as Error).message).not.toMatch(/EBUSY|EPERM|EACCES|put back/);
  }, 90_000);
});
