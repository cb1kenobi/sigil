import { copyExecutable, copyInChild, writeExecutable } from './executable.js';
import { tempDir } from './temp.js';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What this process asked `node:fs` to open for writing, by path. The wrappers
 * pass straight through; they only note the target of a call that could leave a
 * write descriptor on it, which is what `copyExecutable()` exists to avoid.
 */
const opened = vi.hoisted(() => ({ writes: [] as string[] }));

/**
 * A stand-in for `spawnSync`, so a test can hand back the `ENOTCONN` a macOS
 * runner returned and this machine did not (SIG-1201). Unset, the real one runs.
 */
const shell = vi.hoisted(() => ({
  spawnSync: undefined as ((...args: unknown[]) => unknown) | undefined,
}));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  /** Wraps `name`, noting the argument that is its target path. */
  const noting =
    <Name extends keyof typeof real>(name: Name, at: number) =>
    (...args: unknown[]): unknown => {
      opened.writes.push(String(args[at]));
      return (real[name] as (...rest: unknown[]) => unknown)(...args);
    };
  const flagged = (flags: unknown): boolean =>
    typeof flags === 'string'
      ? /[wa+]/.test(flags)
      : typeof flags === 'number' &&
        (flags & (real.constants.O_WRONLY | real.constants.O_RDWR)) !== 0;

  const wrapped = {
    ...real,
    appendFileSync: noting('appendFileSync', 0),
    copyFileSync: noting('copyFileSync', 1),
    cpSync: noting('cpSync', 1),
    createWriteStream: noting('createWriteStream', 0),
    openSync: (...args: Parameters<typeof real.openSync>) => {
      if (flagged(args[1])) opened.writes.push(String(args[0]));
      return real.openSync(...args);
    },
    writeFileSync: noting('writeFileSync', 0),
  };

  // `default` too: `import fs from "node:fs"` reaches the same functions by another name
  return { ...wrapped, default: wrapped };
});

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>();
  // `spawnSync` is overloaded, so the wrapper is cast back to its type. The
  // stand-in is what the ENOTCONN tests hand `writeExecutable()`; every other
  // call is real.
  const spawnSync = ((...args: unknown[]) =>
    shell.spawnSync
      ? shell.spawnSync(...args)
      : (real.spawnSync as (...forwarded: unknown[]) => unknown)(...args)) as typeof real.spawnSync;
  return { ...real, spawnSync };
});

beforeEach(() => {
  opened.writes.length = 0;
  shell.spawnSync = undefined;
});

/**
 * `writeExecutable()`, which every stub a test runs is written with (SIG-482), and
 * `copyExecutable()`, which every executable a test copies and runs is (SIG-1089).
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

  it.skipIf(!POSIX)('should end a shell that never finishes, and say which file (SIG-1254)', () => {
    const dir = tempDir('sigil-executable-');
    const fifo = join(dir, 'fifo');

    // a write to a FIFO nobody reads blocks in `open()` for ever, which is a `sh` that
    // does not exit. Without the limit this call never returns, and nothing a test sets
    // can end it: it is a synchronous call in the thread that would have to
    expect(spawnSync('mkfifo', [fifo]).status).toBe(0);

    const began = Date.now();

    expect(() => writeExecutable(fifo, SAYS('x'), 0o755, 300)).toThrow(
      new RegExp(`Could not write .*fifo: sh did not finish in 300 ms`)
    );
    expect(Date.now() - began).toBeLessThan(10_000);

    // killing a `sh` that had forked left its child blocked on the pipe for ever, one
    // more on every run of this test (SIG-1540)
    const listed = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,args='], { encoding: 'utf-8' });
    expect(listed.status).toBe(0);
    expect(listed.stdout).toContain('ps -A -ww');
    const left = listed.stdout.split('\n').filter((line) => line.includes(fifo));

    for (const line of left) {
      process.kill(Number.parseInt(line, 10), 'SIGKILL');
    }

    expect(left).toEqual([]);
  });

  it('should say which file it could not write when the stub outlasts the shell', () => {
    const dir = tempDir('sigil-executable-');
    // more than a pipe or the socket pair's buffer holds, so `sh` has always
    // exited, without reading a byte, before the write is done. The write then
    // meets `EPIPE`, or `ENOTCONN` when that socket's peer has gone (macOS).
    // The short stub above meets either only when it loses a race (SIG-531, SIG-1201)
    const big = `#!/bin/sh\n${'#'.repeat(4 * 1024 * 1024)}\n`;

    expect(() => writeExecutable(join(dir, 'no-such-dir', 'stub'), big)).toThrow(/no-such-dir/);
  });

  it.skipIf(!POSIX)(
    'should say which file it could not write when the write meets ENOTCONN',
    () => {
      const dir = tempDir('sigil-executable-');
      const path = join(dir, 'no-such-dir', 'stub');
      // 200 writes of 4 MiB on this machine came back `EPIPE`, so the test above
      // did not meet the errno the macOS runner threw. This is that result.
      shell.spawnSync = () => ({
        pid: 12345,
        output: [],
        stdout: '',
        stderr: `stand-in ${path}\n`,
        status: 1,
        signal: null,
        error: Object.assign(new Error('spawnSync /bin/sh ENOTCONN'), { code: 'ENOTCONN' }),
      });

      expect(() => writeExecutable(path, SAYS('x'))).toThrow(
        /Could not write .*no-such-dir.*stand-in/
      );
    }
  );

  it.skipIf(!POSIX)('should rethrow ENOTCONN when the shell exited zero', () => {
    const dir = tempDir('sigil-executable-');
    // a non-zero exit is what says the shell has left. The same errno from a
    // shell that exited zero is still the write's own failure
    shell.spawnSync = () => ({
      pid: 12345,
      output: [],
      stdout: '',
      stderr: '',
      status: 0,
      signal: null,
      error: Object.assign(new Error('spawnSync /bin/sh ENOTCONN'), { code: 'ENOTCONN' }),
    });

    expect(() => writeExecutable(join(dir, 'stub'), SAYS('x'))).toThrow(
      /spawnSync \/bin\/sh ENOTCONN/
    );
  });

  it('should copy in a child process, and name both files when it cannot (SIG-1165)', () => {
    // the copy Windows makes when it is given a limit, which runs on every platform
    const dir = tempDir('sigil-executable-');
    const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));

    writeFileSync(join(dir, 'binary'), bytes);
    copyInChild(join(dir, 'binary'), join(dir, 'copy'), 30_000);

    expect(readFileSync(join(dir, 'copy')).equals(bytes)).toBe(true);
    expect(() => copyInChild(join(dir, 'no-such-source'), join(dir, 'copy'), 30_000)).toThrow(
      /^Could not copy .*no-such-source.* to .*copy: ENOENT[^\n]*$/
    );
  });

  it.skipIf(!POSIX)(
    'should end a copy made in a child process that takes longer than its timeout (SIG-1165)',
    () => {
      const dir = tempDir('sigil-executable-');
      const fifo = join(dir, 'fifo');

      // `copyFileSync()` blocks opening a named pipe until something writes to it, which is a
      // hung copy that nothing in the process making it can end. The writer is what ends one
      // that was given no limit, so that a copy that ignores its timeout fails here instead of
      // hanging this worker
      expect(spawnSync('mkfifo', [fifo]).status).toBe(0);

      const writer = spawn(process.execPath, [
        '-e',
        `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(fifo)}, 'late'), 3000)`,
      ]);
      const started = Date.now();

      try {
        expect(() => copyInChild(fifo, join(dir, 'copy'), 500)).toThrow(/ETIMEDOUT/);
        expect(Date.now() - started).toBeLessThan(2500);
      } finally {
        writer.kill('SIGKILL');
      }
    }
  );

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

describe('copyExecutable()', () => {
  /** A stub that says it ran, copied under another name. */
  function source(dir: string): string {
    const from = join(dir, 'source');
    writeFileSync(from, SAYS('copied'));
    return from;
  }

  it('should copy the bytes it was given and nothing else', () => {
    const dir = tempDir('sigil-executable-');
    const from = join(dir, 'binary');
    const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
    writeFileSync(from, bytes);

    copyExecutable(from, join(dir, 'copy'));

    expect(readFileSync(join(dir, 'copy')).equals(bytes)).toBe(true);
    expect(readFileSync(from).equals(bytes)).toBe(true);
  });

  it('should replace a file that is already there', () => {
    const dir = tempDir('sigil-executable-');
    const to = join(dir, 'copy');
    writeFileSync(to, 'a much longer file than the one that replaces it');

    copyExecutable(source(dir), to);

    expect(readFileSync(to, 'utf-8')).toBe(SAYS('copied'));
  });

  it('should name both files when it could not copy', () => {
    const dir = tempDir('sigil-executable-');
    const missing = join(dir, 'no-such-source');

    expect(() => copyExecutable(missing, join(dir, 'copy'))).toThrow(
      new RegExp(`${basename(missing)}.*${basename(join(dir, 'copy'))}`)
    );
    expect(() => copyExecutable(source(dir), join(dir, 'no-such-dir', 'copy'))).toThrow(
      /no-such-dir/
    );
  });

  it.skipIf(!POSIX)(
    'should end a copy that takes longer than the timeout it was given (SIG-1149)',
    () => {
      const dir = tempDir('sigil-executable-');
      const fifo = join(dir, 'fifo');

      // `cp` blocks opening a named pipe until something writes to it, so this one does not
      // finish for three seconds: a millisecond would be a race against how fast `cp` starts,
      // and that is won sometimes. The writer is what ends a `cp` that was given no limit, so
      // that a copy that ignores its timeout fails here instead of hanging this worker
      expect(spawnSync('mkfifo', [fifo]).status).toBe(0);

      const writer = spawn(process.execPath, [
        '-e',
        `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(fifo)}, 'late'), 3000)`,
      ]);

      try {
        expect(() => copyExecutable(fifo, join(dir, 'copy'), 0o755, 300)).toThrow(/ETIMEDOUT/);
      } finally {
        writer.kill('SIGKILL');
      }

      // and a timeout that is long enough changes nothing
      copyExecutable(source(dir), join(dir, 'copy'), 0o755, 30_000);
      expect(readFileSync(join(dir, 'copy'), 'utf-8')).toBe(SAYS('copied'));
    }
  );

  it.skipIf(!POSIX)('should end with the mode it was asked for, and run', () => {
    const dir = tempDir('sigil-executable-');
    const from = source(dir);

    copyExecutable(from, join(dir, 'default'));
    copyExecutable(from, join(dir, 'owner'), 0o700);

    expect(statSync(join(dir, 'default')).mode & 0o777).toBe(0o755);
    expect(statSync(join(dir, 'owner')).mode & 0o777).toBe(0o700);
    expect(spawnSync(join(dir, 'default'), { encoding: 'utf-8' }).stdout).toBe('copied\n');
  });

  it('should see a write through this process, so that the test below can mean something', () => {
    // the spy on `node:fs` is what that test asserts through, and a spy that
    // saw nothing would let it pass over any implementation
    const dir = tempDir('sigil-executable-');

    writeFileSync(join(dir, 'written'), 'x');

    expect(opened.writes).toContain(join(dir, 'written'));
  });

  it.skipIf(!POSIX)('should open no write descriptor on the copy in this process', () => {
    // the whole of the fix: a copy this process opened for writing can be
    // carried into a sibling thread's fork, and Linux refuses to run it until
    // that child has exec'd (SIG-1089). The race itself cannot be had on demand
    // -- only Linux refuses -- so this asserts the cause rather than the symptom
    const dir = tempDir('sigil-executable-');
    const to = join(dir, 'copy');

    copyExecutable(source(dir), to);
    writeExecutable(join(dir, 'written'), SAYS('written'));

    expect(readFileSync(to, 'utf-8')).toBe(SAYS('copied'));
    expect(opened.writes.filter((path) => path === to || path === join(dir, 'written'))).toEqual(
      []
    );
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
    'packages/cli/test/compile-cache-launcher.test.ts': {
      count: 5,
      why: 'compile cache directories given the modes the launcher is asked about',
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
