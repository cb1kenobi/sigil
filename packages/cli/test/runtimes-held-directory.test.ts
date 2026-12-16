import { HOLD, releaseHolders } from '../../sigil/test/executable.ts';
import { tempDir } from './temp.ts';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * What Windows answers for a directory whose removal has **finished** while another process still
 * holds it, and what is then made inside it (SIG-1197).
 *
 * This is the settled state only. A removal **in progress** -- another build's `rmdirSync()` landing
 * while `scratch()` makes something inside -- answers differently, `EPERM` where this answers
 * `ENOENT`, and is what `whileBeingRemoved()` in `src/build/runtimes.ts` waits out; it was
 * measured with two processes in a loop and is recorded in `packages/cli/AGENTS.md`, not pinned
 * here, since a real race is not a test that can be asked to happen. Nothing in this file is
 * replaced: a second process holds the directory, the directory is removed, and what each step
 * answers is asserted. It never touches a runtime cache: every path is under this file's own
 * temporary directory.
 *
 * Windows only, and only CI runs it. Measured on the three Windows jobs (node 22, 24 and 26 on
 * the GitHub-hosted `windows-latest` image), identically:
 *
 * - A process whose working directory it is refuses the removal (`EBUSY` from `rmdir`) and the
 *   directory stays, usable. `compile-real-busy.test.ts` pins the refusal for a directory a
 *   compile made; what is added here is that the directory is still usable.
 * - A process that holds it with `fs.opendirSync()` or `fs.watch()` does not refuse: `rmdir`
 *   succeeds, the name is gone at once (`stat` and `existsSync()` say so), a make inside answers
 *   `ENOENT`, and making the directory again with `recursive` succeeds and is then usable, while
 *   the holder still has the old one open.
 */
const WINDOWS = process.platform === 'win32';

type Hold = 'cwd' | 'opendir' | 'watch';

/** Starts a process that holds `dir` and waits until it says it does. */
async function hold(dir: string, kind: Hold, box: string, pids: string): Promise<void> {
  const ready = join(box, `ready-${kind}`);
  const open =
    kind === 'opendir'
      ? `globalThis.held = require('node:fs').opendirSync(process.env.DIR);`
      : kind === 'watch'
        ? `globalThis.held = require('node:fs').watch(process.env.DIR, () => {});`
        : '';
  const child = spawn(process.execPath, ['-e', `${open} ${HOLD}`], {
    // a process has its working directory only once it has started, which is what `ready` waits for
    cwd: kind === 'cwd' ? dir : box,
    detached: true,
    env: { ...process.env, DIR: dir, HOLD_READY: ready },
    stdio: 'ignore',
    windowsHide: true,
  });

  child.unref();
  writeFileSync(pids, `${readFileSync(pids, 'utf-8')}${child.pid}\n`);

  const until = Date.now() + 30_000;

  while (!existsSync(ready) && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 50));
  }

  expect(existsSync(ready), `the holder never wrote ${ready}`).toBe(true);
}

/** What `fn` answers: `ok`, or the error code it threw. */
function answer(fn: () => unknown): string {
  try {
    fn();

    return 'ok';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code ?? String(error);
  }
}

let box: string;
let pids: string;

beforeEach(() => {
  box = tempDir('sigil-held-');
  // the first line after the directory is made: nothing here touches a runtime cache
  expect(box.startsWith(tmpdir())).toBe(true);
  pids = join(box, 'holders.log');
  writeFileSync(pids, '');
});

afterEach(async () => {
  await releaseHolders(pids);
});

describe.runIf(WINDOWS)('a directory removed while another process holds it (SIG-1197)', () => {
  for (const kind of ['opendir', 'watch'] as const) {
    it(`should answer ENOENT to a make inside a directory a ${kind} handle holds, once it is removed`, async () => {
      const dir = join(box, 'root', 'triple');

      mkdirSync(dir, { recursive: true });
      await hold(dir, kind, box, pids);

      expect(answer(() => rmdirSync(dir))).toBe('ok');
      expect(existsSync(dir)).toBe(false);
      expect(answer(() => statSync(dir))).toBe('ENOENT');
      expect(answer(() => mkdirSync(join(dir, 'x')))).toBe('ENOENT');
      expect(answer(() => mkdtempSync(join(dir, 'p-')))).toBe('ENOENT');

      // and `scratch()`'s answer to that, making the directory again, works while it is held
      expect(answer(() => mkdirSync(dir, { recursive: true }))).toBe('ok');
      expect(answer(() => mkdtempSync(join(dir, 'q-')))).toBe('ok');
    }, 90_000);
  }

  it('should refuse the removal of a directory that is a process working directory', async () => {
    const dir = join(box, 'root', 'triple');

    mkdirSync(dir, { recursive: true });
    await hold(dir, 'cwd', box, pids);

    expect(answer(() => rmdirSync(dir))).toBe('EBUSY');
    expect(existsSync(dir)).toBe(true);
    expect(answer(() => mkdtempSync(join(dir, 'p-')))).toBe('ok');
  }, 90_000);
});
