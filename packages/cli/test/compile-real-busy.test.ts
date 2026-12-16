import { copyExecutable, HOLD, releaseHolders } from '../../sigil/test/executable.ts';
import { compileWithBun, hostTarget } from '../src/build/compile.ts';
import { tempDir } from './temp.ts';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A real refusal under `compile.ts`'s temporary directory, on Windows (SIG-1131).
 *
 * `compile-cleanup.test.ts` replaces `rmSync` with `refusedRemoval()`, the error this node gives
 * for a directory that will not go, which proves SIG-1125's decision on every platform and
 * nothing about what Windows answers. Nothing here is replaced: the `bun` is a copy of `node.exe`
 * that, told to `build`, starts a process that outlives it and has the directory it ran in -- the
 * `sigil-compile-*` one `scratch()` made -- as its working directory, which is what refuses the
 * removal of that directory. Both halves of the decision are then asked of the real answer: the
 * error the compile threw is the error the caller gets, and a binary that was built is the result,
 * with the directory left where the operating system's own cleanup of its temporary directory will
 * find it.
 *
 * Windows only, and only CI runs it. What the refusal looked like is printed, which is what the
 * mock could not say.
 */
const WINDOWS = process.platform === 'win32';

/**
 * What `node.exe` runs, as a preload, when it is started as `bun build ...`: `build` is a word
 * where a script would be, and no file by that name is there.
 */
// how long it waits for its holder, half the test's 60 s, so the test's own assertion and not
// vitest's bare timeout says what went wrong
const HOLD_WAIT = 30_000;

const PRELOAD = `
const { appendFileSync, existsSync, writeFileSync } = require('node:fs');
const { spawn } = require('node:child_process');
const env = process.env;
if (process.argv[1] && require('node:path').basename(process.argv[1]) === 'build' && !existsSync(process.argv[1])) {
  const child = spawn(env.HOLD_NODE, ['-e', env.HOLD_CODE], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  appendFileSync(env.HOLD_PIDS, child.pid + '\\n');
  // the directory is held once the process has started, and not before
  const until = Date.now() + ${HOLD_WAIT};
  while (!existsSync(env.HOLD_READY) && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  if (!existsSync(env.HOLD_READY)) { process.stderr.write('the holder never started: nothing wrote ' + env.HOLD_READY + ' in ${HOLD_WAIT} ms'); process.exit(5); }
  appendFileSync(env.HOLD_CWDS, process.cwd() + '\\n');
  if (env.HOLD_FAIL) { process.stderr.write(env.HOLD_FAIL); process.exit(1); }
  writeFileSync(process.argv[process.argv.indexOf('--outfile') + 1], Buffer.alloc(1000));
  process.exit(0);
}
`;

// made in a hook, since a directory made at the top of a file that skips is never removed
let box: string;
let pids: string;
let cwds: string;

/** Every directory the stand-in ran in, which is each `sigil-compile-*` the compile made. */
function ran(): string[] {
  return existsSync(cwds)
    ? readFileSync(cwds, 'utf-8')
        .split('\n')
        .filter((line) => line !== '')
    : [];
}

/** The `bun` stand-in, made once: a copy of node, which a preload turns into the stub. */
function bun(): string {
  const exe = join(box, 'bun.exe');
  const preload = join(box, 'preload.cjs');

  copyExecutable(process.execPath, exe);
  writeFileSync(preload, PRELOAD);
  vi.stubEnv(
    'NODE_OPTIONS',
    `${process.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(preload)}`.trim()
  );

  return exe;
}

beforeEach(() => {
  box = tempDir('sigil-real-busy-');
  pids = join(box, 'holders.log');
  cwds = join(box, 'cwds.log');
  writeFileSync(pids, '');
  writeFileSync(cwds, '');
  vi.stubEnv('HOLD_CODE', HOLD);
  vi.stubEnv('HOLD_CWDS', cwds);
  vi.stubEnv('HOLD_NODE', process.execPath);
  vi.stubEnv('HOLD_PIDS', pids);
  vi.stubEnv('HOLD_READY', join(box, `held-${Date.now()}`));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  // the directories are the operating system's temporary directory's, so the test removes them
  // once nothing is in them
  await releaseHolders(pids);

  for (const path of ran()) {
    try {
      rmSync(path, { force: true, maxRetries: 10, recursive: true, retryDelay: 100 });
    } catch (error) {
      // the operating system's to reclaim, which is the point of the test: said, and not failed
      console.info(`could not remove ${path} after its holders ended: ${(error as Error).message}`);
    }
  }
});

describe.runIf(WINDOWS)('a compile whose temporary directory a process still holds', () => {
  it('should fail with the error of a bun that failed when the directory cannot be removed', async () => {
    vi.stubEnv('HOLD_FAIL', 'bun refused');

    const exec = bun();
    const caught = (() => {
      try {
        compileWithBun({
          entry: 'entry.js',
          exec,
          out: join(box, 'never.exe'),
          target: hostTarget(),
        });
      } catch (error) {
        return error as Error;
      }

      return undefined;
    })();

    expect(caught?.message).toMatch(/^bun build --compile failed for /);
    expect(caught?.message).toContain('bun refused');
    expect(caught?.message).not.toMatch(/EBUSY|EPERM|EACCES|rmdir/);
    expect(ran()).toHaveLength(1);
    // left, where the operating system reclaims it
    expect(existsSync(ran()[0] as string)).toBe(true);
    expect(existsSync(join(box, 'never.exe'))).toBe(false);
  }, 60_000);

  it('should keep the binary it built, and leave the directory', async () => {
    const exec = bun();
    const out = join(box, 'built.exe');
    const result = compileWithBun({ entry: 'entry.js', exec, out, target: hostTarget() });

    expect(result.size).toBe(1000);
    expect(readFileSync(out)).toHaveLength(1000);
    expect(ran()).toHaveLength(1);
    expect(existsSync(ran()[0] as string)).toBe(true);

    // and the refusal is real, which is what the two cases above stand on
    let refusal: unknown;

    try {
      rmSync(ran()[0] as string, { maxRetries: 5, recursive: true, retryDelay: 100 });
    } catch (error) {
      refusal = error;
    }

    const { code, errno, message, syscall } = (refusal ?? {}) as NodeJS.ErrnoException;

    console.info(
      `real removal of the directory: ${JSON.stringify({ code, errno, syscall, message })}`
    );
    expect(refusal).toBeInstanceOf(Error);
    expect([
      { code: 'EBUSY', syscall: 'rmdir' },
      { code: 'EPERM', syscall: 'rm' },
    ]).toContainEqual({ code, syscall });
  }, 60_000);
});
