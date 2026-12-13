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
 * PowerShell here. A process has its working directory only once it has started, so whoever
 * starts a holder waits for it to say that it does. What each premise answered is printed, so
 * that a CI log says what a real refusal looked like, and the premise tests assert it.
 */
const WINDOWS = process.platform === 'win32';

/**
 * What PowerShell runs to take the lock: the file with no sharing, and a sentence in the file the
 * environment names, whether it worked or why it did not.
 */
const PS1 = `$ErrorActionPreference = 'Stop'
try {
  $f = [IO.File]::Open($env:HOLD_FILE, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::None)
  Set-Content -LiteralPath $env:HOLD_SAID -Value 'locked'
  Start-Sleep -Seconds 600
} catch {
  Set-Content -LiteralPath $env:HOLD_SAID -Value ('failed: ' + $_)
}
`;

/**
 * A program that starts PowerShell to take the lock, and says so in `HOLD_LOCKED` once PowerShell
 * has. It is a process of its own so that ending it ends PowerShell too (`taskkill /T`), which a
 * kill of PowerShell's parent alone does not. PowerShell's own output goes to `HOLD_LOG`.
 *
 * Not detached, with its output in a file. Started detached with no output of its own, as a holder
 * of a directory is, PowerShell wrote nothing and held nothing on all three of CI's Windows jobs
 * (`-Command` and `-File` alike); this is the change that made it work, and why it does is not known.
 */
const LOCKER = `
const { spawn } = require('node:child_process');
const { openSync, readFileSync, existsSync, writeFileSync } = require('node:fs');
const env = process.env;
const out = openSync(env.HOLD_LOG, 'a');
const child = spawn(env.HOLD_POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', env.HOLD_PS1], {
  env: { ...env, HOLD_SAID: env.HOLD_LOCKED + '.said' },
  stdio: ['ignore', out, out],
  windowsHide: true,
});
child.once('error', (error) => writeFileSync(env.HOLD_LOCKED, 'failed: ' + error.message));
const told = () => existsSync(env.HOLD_LOCKED + '.said') ? readFileSync(env.HOLD_LOCKED + '.said', 'utf-8').trim() : '';
const look = setInterval(() => {
  const said = told();
  if (said) { clearInterval(look); writeFileSync(env.HOLD_LOCKED, said); }
}, 100);
// what the script said, which the interval may not have copied yet, before the bare exit code:
// a lock that failed writes its reason and then ends with 0
child.once('exit', (code) => {
  clearInterval(look);
  if (!existsSync(env.HOLD_LOCKED)) writeFileSync(env.HOLD_LOCKED, told() || 'failed: PowerShell ended with ' + code);
});
setTimeout(() => {}, 600000);
`;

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
 *
 * It waits until what it started says it holds, since a handle taken after the manager has
 * returned would be taken after the install has asked for the removal.
 */
// how long it waits for that, which is half the test's 90 s: a wait as long as the test's
// own timeout loses to it, and vitest's bare timeout replaces "the lock was not taken"
const HOLD_WAIT = 45_000;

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
  const until = Date.now() + ${HOLD_WAIT};
  let text = '';
  while (!text && Date.now() < until) {
    if (existsSync(path)) text = readFileSync(path, 'utf-8').trim();
    if (!text) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
  return text;
};

if (runs && env.HOLD_CWD) {
  hold(env.HOLD_NODE, ['-e', env.HOLD_CODE]);
  waited(env.HOLD_READY);
}
require(env.HOLD_STUB);
if (runs && env.HOLD_FILE && !argv.includes('--ignore-scripts')) {
  hold(env.HOLD_NODE, [env.HOLD_LOCKER]);
  const said = waited(env.HOLD_LOCKED);
  if (said !== 'locked') { process.stderr.write('the lock was not taken: ' + (said || 'nothing was said')); process.exit(4); }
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
 * What the program that takes a lock is told: the file, and where it says what it did. Writes the
 * scripts it runs, which are the same for every lock.
 *
 * @param file - What is to be held with no sharing.
 */
function lockEnv(file: string): Record<string, string> {
  writeFileSync(join(box, 'lock.ps1'), PS1);
  writeFileSync(join(box, 'locker.cjs'), LOCKER);

  return {
    HOLD_FILE: file,
    HOLD_LOCKED: join(box, 'locked'),
    HOLD_LOCKER: join(box, 'locker.cjs'),
    HOLD_LOG: join(box, 'locker.log'),
    HOLD_POWERSHELL: POWERSHELL,
    HOLD_PS1: join(box, 'lock.ps1'),
  };
}

/** What PowerShell printed while it took the lock, which is nothing when it went well. */
function lockedBy(): string {
  const log = join(box, 'locker.log');

  return existsSync(log) ? readFileSync(log, 'utf-8').trim() : '';
}

/**
 * A package manager called `name` that holds what `env` says, on a `PATH` of its own directory.
 *
 * @param env - `HOLD_CWD` to keep a process in the directory it ran in, `lockEnv()` to take a
 *   file, and whatever the stub reads besides.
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
  it('should refuse the removal of a directory a process is in', async () => {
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
  }, 90_000);

  it('should refuse the write to a file opened with no sharing', async () => {
    const file = join(box, 'locked.json');

    writeFileSync(file, '{}');

    const child = spawn(process.execPath, [join(box, 'locker.cjs')], {
      detached: true,
      env: { ...process.env, ...lockEnv(file) },
      stdio: 'ignore',
      windowsHide: true,
    });

    child.unref();
    appendFileSync(pids, `${child.pid}\n`);

    const locked = await told(join(box, 'locked'));

    console.info(`the lock: ${locked}; PowerShell said: ${lockedBy().replace(/\n/gu, ' | ')}`);
    expect(locked).toBe('locked');

    let caught: unknown;

    try {
      writeFileSync(file, 'x');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(said('write to a file opened with no sharing', caught)).toEqual({
      code: 'EBUSY',
      syscall: 'open',
    });
  }, 120_000);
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
    // and the refusal the install swallowed is a real one
    const refusal = refusedRemoval(join(dir, leftovers()[0] as string));

    expect(refusal).toBeInstanceOf(Error);
    expect(REMOVAL).toContainEqual(
      said('removal of the scratch directory the install left', refusal)
    );
  }, 90_000);
});

describe.runIf(WINDOWS)('a package.json a process still holds', () => {
  /** What the manager is told to do: take the file once its own work is done. */
  const lock = (at: string, more: Record<string, string> = {}): Record<string, string> => ({
    ...lockEnv(join(at, 'package.json')),
    ...more,
  });

  it('should fail the install, and say what, when it cannot be put back', async () => {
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
  }, 90_000);

  it('should keep the manager failure, not the put-back that failed', async () => {
    const at = bare();

    holding('npm', lock(at, { HOLD_FAIL: 'the manager failed: left is not installed' }));

    const error = await installDependencies(at, { dependencies: { left: '1' } }, SCRIPTS).catch(
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toMatch(/the manager failed: left is not installed/);
    expect((error as Error).message).not.toMatch(/EBUSY|EPERM|EACCES|put back/);
  }, 90_000);
});
