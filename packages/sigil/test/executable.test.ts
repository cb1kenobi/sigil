import { writeExecutable } from './executable.js';
import { tempDir } from './temp.js';
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * `writeExecutable()`, which every stub a test runs is written with (SIG-482).
 *
 * The stubs are shell scripts, so running one is POSIX only; what it writes is
 * checked everywhere.
 */

const POSIX = process.platform !== 'win32';

/** A stub that says it ran, so a test can tell it ran rather than merely exited. */
const SAYS = (word: string): string => `#!/bin/sh\necho ${word}\n`;

describe('writeExecutable()', () => {
  it('should write the bytes it was given and nothing else', () => {
    const dir = tempDir('sigil-executable-');
    const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));

    writeExecutable(join(dir, 'binary'), bytes);
    writeExecutable(join(dir, 'text'), SAYS('é'));

    expect(readFileSync(join(dir, 'binary')).equals(bytes)).toBe(true);
    expect(readFileSync(join(dir, 'text'), 'utf-8')).toBe(SAYS('é'));
  });

  it('should replace a file that is already there', () => {
    const dir = tempDir('sigil-executable-');
    const path = join(dir, 'stub');
    writeFileSync(path, 'a much longer file than the one that replaces it');

    writeExecutable(path, SAYS('second'));

    expect(readFileSync(path, 'utf-8')).toBe(SAYS('second'));
  });

  it('should say which file it could not write', () => {
    const dir = tempDir('sigil-executable-');

    expect(() => writeExecutable(join(dir, 'no-such-dir', 'stub'), SAYS('x'))).toThrow(
      /no-such-dir/
    );
  });

  it('should say which file it could not write when the stub outlasts the shell', () => {
    const dir = tempDir('sigil-executable-');
    // more than any pipe holds, so `sh` has always exited, without reading a
    // byte, before the write is done: the EPIPE the stub above meets only when
    // it loses a race (SIG-531)
    const big = `#!/bin/sh\n${'#'.repeat(4 * 1024 * 1024)}\n`;

    expect(() => writeExecutable(join(dir, 'no-such-dir', 'stub'), big)).toThrow(/no-such-dir/);
  });

  it.skipIf(!POSIX)('should end with the mode it was asked for, and run', () => {
    const dir = tempDir('sigil-executable-');

    writeExecutable(join(dir, 'default'), SAYS('default'));
    writeExecutable(join(dir, 'owner'), SAYS('owner'), 0o700);

    expect(statSync(join(dir, 'default')).mode & 0o777).toBe(0o755);
    expect(statSync(join(dir, 'owner')).mode & 0o777).toBe(0o700);
    expect(spawnSync(join(dir, 'default'), { encoding: 'utf-8' }).stdout).toBe('default\n');
    expect(spawnSync(join(dir, 'owner'), { encoding: 'utf-8' }).stdout).toBe('owner\n');
  });
});

describe('writing an executable', () => {
  /**
   * Every test file that could write one: the tests of every package, the
   * examples, and the website's tests -- tracked or merely not ignored, as
   * `copy-fixture.test.ts` reads them for the same kind of rule.
   */
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const sources = spawnSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      'packages/*/test/**',
      'examples/**',
      'website/test/**',
    ],
    { cwd: repo, encoding: 'utf-8' }
  )
    .stdout.split('\n')
    .filter((path) => /\.[cm]?[jt]sx?$/.test(path))
    .filter((path) => !path.includes('/fixtures/'));

  /**
   * The modes with an execute bit set that are not a stub somebody runs, and
   * why. Counted rather than exempted wholesale, so that a new mode in one of
   * these files is a decision somebody makes. What the count cannot see is a
   * second call to a helper already counted -- `which.test.ts`'s `exe()` and
   * `editor.test.ts`'s `bin()` each set their one mode -- so a test that runs
   * what one of those wrote is a stub this does not catch.
   */
  const exempt: Record<string, { count: number; why: string }> = {
    'packages/cli/test/bundle-escape.test.ts': {
      count: 8,
      why: 'a directory made unwritable so that a build cannot empty it or write to it, and given back',
    },
    'packages/cli/test/clean-guard.test.ts': {
      count: 1,
      why: 'a directory made unsearchable and given its mode back',
    },
    'packages/cli/test/copy-fixture.test.ts': {
      count: 1,
      why: 'gives a directory back the mode it took away',
    },
    'packages/sigil/test/executable.ts': {
      count: 1,
      why: 'the helper itself, in the comment that says what it replaces',
    },
    'packages/pty/test/spawn.test.ts': {
      count: 1,
      why: 'a program on the parent PATH that a pty is asked to look up and refuses, never run',
    },
    'packages/sigil/test/completion-install.test.ts': {
      count: 4,
      why:
        'directories made unwritable and given back, and one file a route gate ' +
        'checks for access and never runs',
    },
    'packages/sigil/test/components/editor.test.ts': {
      count: 1,
      why: 'an empty `vi` on a stub PATH that is looked up and never run',
    },
    'packages/sigil/test/extensions/install/install.test.ts': {
      count: 2,
      why: 'a directory made unremovable so that an uninstall fails, and given its mode back',
    },
    'packages/sigil/test/extensions/install/lock.test.ts': {
      count: 2,
      why: 'a directory made unwritable so that taking a lock fails at once, and given its mode back',
    },
    'packages/sigil/test/extensions/install/scratch-advice.test.ts': {
      count: 2,
      why: 'the extensions directory made unwritable so that its scratch directory cannot be made, and given its mode back',
    },
    'packages/sigil/test/extensions/install/tar.test.ts': {
      count: 2,
      why: 'the mode field of archive members a reader is asked to normalize, never written to disk as such or run',
    },
    'packages/sigil/test/extensions/install/upgrade-options.test.ts': {
      count: 2,
      why: 'the extensions directory made unwritable so that a dry run cannot make its scratch directory, and given its mode back',
    },
    'packages/sigil/test/mkdir-owner-sync-mode.test.ts': {
      count: 2,
      why: 'directories, which is what the file is about',
    },
    'packages/sigil/test/mkdir-owner-sync.test.ts': {
      count: 3,
      why: 'the mode a mocked `mkdirSync` was asked for',
    },
    'packages/sigil/test/scripts/base-checkout.test.ts': {
      count: 2,
      why: 'a directory made unremovable so that a clean-up fails, and given its mode back',
    },
    'packages/sigil/test/trash-restore.test.ts': {
      count: 1,
      why: 'a sticky `.Trash` at the top of a mount, as an administrator makes one',
    },
    'packages/sigil/test/trash.test.ts': {
      count: 5,
      why: 'trash directories and the mounts they sit on',
    },
    'packages/sigil/test/which.test.ts': {
      count: 1,
      why: 'files `which` is asked to find, which it never runs',
    },
  };

  /**
   * A `mode:` option, or a `chmod`, `fchmod` or `lchmod` call's mode, spelled
   * as an octal literal. Which of them has an execute bit is decided below
   * rather than in the pattern. A mode in a variable or an expression, or one
   * set some other way -- `openSync()`'s third argument, a shell `chmod +x` --
   * is out of its reach.
   */
  const mode = /\bmode:\s*0o([0-7]+)|\b[fl]?chmod(?:Sync)?\([^;]*?,\s*0o([0-7]+)\s*\)/g;

  const executables = Object.fromEntries(
    sources
      .map((path): [string, number] => [
        path,
        [...readFileSync(join(repo, path), 'utf-8').matchAll(mode)].filter(
          ([, option, chmod]) => Number.parseInt((option ?? chmod) as string, 8) & 0o111
        ).length,
      ])
      .filter(([, count]) => count)
  );

  it('should find the sources it means to check', () => {
    // a listing that came back empty would pass the test below by checking
    // nothing -- git missing, or a pathspec that stopped matching
    expect(sources).toContain('packages/cli/test/runtimes-target.test.ts');
    expect(sources).toContain('packages/sigil/test/which.test.ts');
    expect(sources.length).toBeGreaterThan(100);
  });

  it('should go through writeExecutable() everywhere else', () => {
    // a stub given its execute bit by a write or a `chmod` in this process and
    // then run is the race this file is about: a fork in another thread of the
    // pool can still hold it open for writing when it is executed, which Linux
    // refuses
    expect(executables).toStrictEqual(
      Object.fromEntries(Object.entries(exempt).map(([path, { count }]) => [path, count]))
    );
  });
});
