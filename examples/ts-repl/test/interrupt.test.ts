import { whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Ctrl-C over a real terminal, which `runOnTerminal()` cannot give: its child's stdin is a
 * pipe, so a Ctrl-C there is a byte and never the signal a kernel makes of it.
 *
 * Bun is what can open a pty from a script (`test/pty.mjs`), and Bun's pty is POSIX only,
 * so this is skipped on Windows and where there is no `bun`. What it asserts is the one
 * thing a pipe cannot say -- that after `repl()` has given the terminal back, Ctrl-C is
 * `SIGINT` and the line waiting on an `await` hears it -- and `entry.test.ts` covers the
 * rest of the same path with a signal, on every platform that has one.
 */

const dir = resolve(import.meta.dirname, '..');
const bun = whichSync('bun');

const state = mkdtempSync(join(tmpdir(), 'sigil-ts-repl-pty-'));
afterAll(() => {
  rmSync(state, { force: true, maxRetries: 5, recursive: true });
});

describe('Ctrl-C on a real terminal', () => {
  it.skipIf(process.platform === 'win32' || bun === undefined)(
    'should abandon an await that never settles, with the process still alive to be asked',
    () => {
      const ran = spawnSync(
        bun as string,
        [join(dir, 'test', 'pty.mjs'), join(dir, 'src', 'index.ts'), state, process.execPath],
        { encoding: 'utf-8', timeout: 60_000 }
      );

      // a run that was killed has said nothing: name that, and not the JSON that is not there
      expect(ran.error).toBeUndefined();
      expect(ran.stderr).toBe('');
      expect(JSON.parse(ran.stdout)).toEqual({ aliveWhileWaiting: true, code: 0 });
    },
    90_000
  );
});
