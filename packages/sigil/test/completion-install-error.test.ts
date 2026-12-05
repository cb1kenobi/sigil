import { runCommand } from '../src/testing/command.js';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A file system error out of the completion installer, through `main()`, to what
 * the person sees (SIG-884).
 *
 * The installer used to convert one itself, into a `CLIError`; SIG-819 removed
 * that and left the framework's rule -- a Node system error is a report -- to do
 * the job. This is the one test that goes the whole way: `runInstaller()` throws
 * what the file system said, `main()` catches it, and the handler decides whether
 * a built app prints the message or the generic line over it.
 */

/** A home directory nothing here can escape, for the reason `completion-install.test.ts` gives. */
const FAKE_HOME = join(tmpdir(), `sigil-completion-error-home-${process.pid}`);

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  homedir: () => FAKE_HOME,
}));

// the two questions the installer asks before it writes anything, answered: both
// refuse where stdin and stderr are not terminals, which a test worker's are not,
// and the write is the thing under test. Everything else in the module is real
vi.mock('../src/components/prompt.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/components/prompt.js')>()),
  confirm: async () => true,
  select: async () => 'zsh',
}));

/** Where each case's own files go. */
let box: string;

beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), 'sigil-completion-error-'));
  rmSync(FAKE_HOME, { force: true, recursive: true });
  mkdirSync(FAKE_HOME, { recursive: true });
  vi.stubEnv('HOME', FAKE_HOME);
  vi.stubEnv('USERPROFILE', FAKE_HOME);
  // emptied, which is read as unset: a developer's own `ZDOTDIR` would put the plan on their real `.zshrc`
  vi.stubEnv('ZDOTDIR', '');
  vi.stubEnv('XDG_DATA_HOME', join(box, 'data'));
});

afterEach(() => {
  rmSync(box, { force: true, recursive: true });
  rmSync(FAKE_HOME, { force: true, recursive: true });
  vi.unstubAllEnvs();
});

/**
 * A program name the installer can plan for and cannot write.
 *
 * `_` and the name are 241 bytes, under the 255 a file name may be, so the plan
 * reads the path as absent and goes on to the question. The temp file
 * `writeAtomic()` opens beside it adds a dot, sixteen hex digits and `.tmp`,
 * which is 262 and is refused by `open()` (`ENAMETOOLONG` on POSIX; the assertion takes any code).
 *
 * Not a directory where the file goes, which is the obvious way to make a write
 * fail and does not get here: `readOr()` reads the target first and turns
 * `EISDIR` into a `CLIError` of its own, so that road is already covered by a
 * sentence and never reaches a system error. What reaches one is what only the
 * write can find out, and a mode bit is not portable to the Windows jobs.
 */
const UNWRITABLE_NAME = 'p'.repeat(240);

describe('a system error out of the completion installer', () => {
  it.each(['message', 'stack'] as const)(
    'should print the message alone and exit 1 when crashes is %s',
    async (crashes) => {
      const ran = await runCommand({
        argv: ['completion'],
        schema: {
          commands: { build: { run(): void {} } },
          name: UNWRITABLE_NAME,
          settings: { crashes },
        },
      });

      // the plan went to stderr first, so what is asserted is the last line
      const line = ran.err.trimEnd().split('\n').at(-1);

      expect(line).toMatch(/^Error: [A-Z]+: .*, open '.*\.tmp'$/);
      expect(ran.err).not.toMatch(/Something went wrong|\n\s+at /);
      expect(ran.code).toBe(1);
    }
  );
});
