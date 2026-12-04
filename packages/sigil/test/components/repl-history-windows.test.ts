import { createHistory } from '../../src/components/repl-history.js';
import { tempDir } from '../temp.js';
import { existsSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * What Windows answers where POSIX says `EEXIST`, forced on a machine that does not.
 *
 * Creating a lock file another process has just unlinked and not yet let go of is
 * `EPERM` there, opening a file for a moment under a scanner is `EBUSY`, and unlinking
 * one somebody is opening is `EPERM` too. None is a fault, and the first draft of the
 * history treated them as one: the lock threw, the append was never made, and four
 * writers on the Windows jobs lost between one and a dozen of 150 lines each
 * (`packages/cli/test/repl-history.test.ts`). The real thing is that test; this is the
 * answers, so a regression is found on the machine it is written on.
 */

const failures = vi.hoisted(() => ({
  append: 0,
  appendCode: 'EBUSY',
  lock: 0,
  lockForever: false,
  /** How many links to a lock are refused with `linkCode` and nothing else is. */
  link: 0,
  linkCode: 'EPERM',
  /** How many links to a lock have been asked for. */
  links: 0,
  /** Called, and then the link is answered `EEXIST`, once: somebody else's lock is in the way. */
  taken: undefined as (() => void) | undefined,
  unlink: 0,
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  const busy = (code: string): Error => Object.assign(new Error(code), { code });
  return {
    ...actual,
    appendFileSync: ((...args: Parameters<typeof actual.appendFileSync>) => {
      if (failures.append > 0) {
        failures.append -= 1;
        throw busy(failures.appendCode);
      }
      return actual.appendFileSync(...args);
    }) as typeof actual.appendFileSync,
    linkSync: ((...args: Parameters<typeof actual.linkSync>) => {
      if (String(args[1]).endsWith('.lock')) {
        failures.links += 1;
        if (failures.taken !== undefined) {
          const taken = failures.taken;
          failures.taken = undefined;
          taken();
          throw busy('EEXIST');
        }
        if (failures.link > 0) {
          failures.link -= 1;
          throw busy(failures.linkCode);
        }
        if (failures.lockForever || failures.lock > 0) {
          failures.lock -= 1;
          throw busy('EPERM');
        }
      }
      return actual.linkSync(...args);
    }) as typeof actual.linkSync,
    openSync: ((...args: Parameters<typeof actual.openSync>) => {
      if (String(args[0]).endsWith('.lock') && (failures.lockForever || failures.lock > 0)) {
        failures.lock -= 1;
        throw busy('EPERM');
      }
      return actual.openSync(...args);
    }) as typeof actual.openSync,
    unlinkSync: ((...args: Parameters<typeof actual.unlinkSync>) => {
      if (String(args[0]).endsWith('.lock') && failures.unlink > 0) {
        failures.unlink -= 1;
        throw busy('EPERM');
      }
      return actual.unlinkSync(...args);
    }) as typeof actual.unlinkSync,
  };
});

const real = process.platform;

/** Makes `process.platform` say what Windows would. */
function asWindows(): void {
  Object.defineProperty(process, 'platform', { value: 'win32' });
}

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: real });
  failures.append = 0;
  failures.appendCode = 'EBUSY';
  failures.lockForever = false;
  failures.lock = 0;
  failures.link = 0;
  failures.linkCode = 'EPERM';
  failures.links = 0;
  failures.taken = undefined;
  failures.unlink = 0;
});

describe('a history on Windows', () => {
  it('should wait out a lock it is refused with EPERM, and write the line', () => {
    asWindows();
    const file = join(tempDir('sigil-history-eperm-'), 'history');
    const history = createHistory({ file });
    failures.lock = 5;

    history.add('one');

    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
    expect(failures.lock).toBe(0);
  });

  it('should write the line again when the append is refused for a moment', () => {
    asWindows();
    const file = join(tempDir('sigil-history-ebusy-'), 'history');
    const history = createHistory({ file });
    failures.append = 3;

    history.add('one');

    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
  });

  it('should not leave the lock behind when it cannot be removed at once', () => {
    asWindows();
    const dir = tempDir('sigil-history-unlink-');
    const file = join(dir, 'history');
    const history = createHistory({ file });
    failures.unlink = 4;

    history.add('one');
    // a lock left standing would make the second wait for it to be stale
    const started = Date.now();
    history.add('two');

    expect(Date.now() - started).toBeLessThan(2000);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n"two"\n');
  });

  it('should give up on a lock that is refused for good, and not spin on it', () => {
    asWindows();
    const dir = tempDir('sigil-history-forever-');
    const file = join(dir, 'history');
    writeFileSync(
      file,
      `${Array.from({ length: 40 }, (_, i) => JSON.stringify(`n${i}`)).join('\n')}\n`
    );
    failures.lockForever = true;

    // an over-cap file is trimmed on load, which asks for the lock without waiting:
    // refused for good, it is not trimmed and the load comes back
    const started = Date.now();
    const history = createHistory({ file, max: 10 });

    expect(Date.now() - started).toBeLessThan(2000);
    expect(history.entries).toHaveLength(10);
    expect(readFileSync(file, 'utf8').split('\n').filter(Boolean)).toHaveLength(40);
  });

  it('should report a write that fails once, and not as a lock that could not be had', () => {
    asWindows();
    const file = join(tempDir('sigil-history-enospc-'), 'history');
    const errors: unknown[] = [];
    const history = createHistory({ file, onError: (error) => errors.push(error) });
    failures.append = 1;
    failures.appendCode = 'ENOSPC';

    history.add('one');
    history.add('two');

    // the failure is the write's: one report, the line kept in memory, and the next
    // entry written -- where a lock failure would have made it wait for less
    expect(errors).toHaveLength(1);
    expect((errors[0] as NodeJS.ErrnoException).code).toBe('ENOSPC');
    expect(history.entries).toEqual(['one', 'two']);
    expect(readFileSync(file, 'utf8')).toBe('"two"\n');
  });

  it('should still answer such a refusal as a fault anywhere but Windows', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const file = join(tempDir('sigil-history-posix-'), 'history');
    const errors: unknown[] = [];
    const history = createHistory({ file, onError: (error) => errors.push(error) });
    // the link and the create after it are both refused, and neither is somebody being in the way
    failures.lock = 2;

    // the lock throws, which is reported and does not stop the line being written
    history.add('one');

    expect(errors.length).toBeGreaterThan(0);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
  });

  it.each([
    ['windows', 'EPERM'],
    ['windows', 'EBUSY'],
    ['windows', 'EACCES'],
    ['linux', 'EPERM'],
    ['linux', 'ENOTSUP'],
    ['linux', 'EXDEV'],
  ])(
    'should lock the old way where a hard link is refused for good (%s, %s), and leave nothing behind',
    (platform, code) => {
      Object.defineProperty(process, 'platform', {
        value: platform === 'windows' ? 'win32' : 'linux',
      });
      const dir = tempDir('sigil-history-nolink-');
      const file = join(dir, 'history');
      const errors: unknown[] = [];
      failures.link = 1000;
      failures.linkCode = code;
      const history = createHistory({ file, onError: (error) => errors.push(error) });

      history.add('one');
      history.add('two');

      // a file system with no hard links is not a fault and not a lock that is held
      expect(errors).toEqual([]);
      expect(readFileSync(file, 'utf8')).toBe('"one"\n"two"\n');
      expect(existsSync(`${file}.lock`)).toBe(false);
      expect(readdirSync(dir)).toEqual([basename(file)]);
    }
  );
});

describe('a history on a file system without hard links', () => {
  it.each(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'])(
    'should ask for the link once for a file, and not for every line (SIG-780, %s)',
    (code) => {
      Object.defineProperty(process, 'platform', { value: 'linux' });
      const dir = tempDir('sigil-history-nolink-once-');
      const file = join(dir, 'history');
      failures.link = 1000;
      failures.linkCode = code;
      const history = createHistory({ file });

      history.add('one');
      history.add('two');
      history.add('three');

      expect(failures.links).toBe(1);
      expect(readFileSync(file, 'utf8')).toBe('"one"\n"two"\n"three"\n');
      expect(readdirSync(dir)).toEqual([basename(file)]);
    }
  );

  it('should not take EPERM on Windows for a file system without links, where it is a lock mid-delete', () => {
    asWindows();
    const file = join(tempDir('sigil-history-win-eperm-'), 'history');
    // refused once, as a lock that is being deleted answers, and gone by the create
    failures.link = 1;
    failures.linkCode = 'EPERM';
    const history = createHistory({ file });

    history.add('one');
    history.add('two');
    history.add('three');

    expect(failures.links).toBe(3);
  });

  it('should remember it for the file and not for the directory', () => {
    failures.link = 1000;
    failures.linkCode = 'ENOTSUP';
    const dir = tempDir('sigil-history-nolink-file-');
    createHistory({ file: join(dir, 'one') }).add('a');
    createHistory({ file: join(dir, 'two') }).add('b');

    expect(failures.links).toBe(2);
  });

  it.each(['EBUSY', 'EACCES'])(
    'should not take %s for a file system without links, which is somebody holding the lock',
    (code) => {
      failures.link = 1000;
      failures.linkCode = code;
      const history = createHistory({ file: join(tempDir('sigil-history-busy-'), 'history') });

      history.add('one');
      history.add('two');

      expect(failures.links).toBe(2);
    }
  );

  it('should not remember a refusal where the lock was held and so was not made', () => {
    asWindows();
    const file = join(tempDir('sigil-history-held-'), 'history');
    // a lock that is in the way answers the link with `EPERM` and the create too
    failures.link = 1;
    failures.linkCode = 'EPERM';
    failures.lock = 1;
    const history = createHistory({ file });

    history.add('one');
    history.add('two');

    // the first try was refused by the link and by the create, the second linked, and so
    // did the next line's: a link that works here is still asked for
    expect(failures.links).toBe(3);
  });

  it('should leave a staged file of its own alone when another history sweeps (SIG-780)', () => {
    const dir = tempDir('sigil-history-inflight-');
    const file = join(dir, 'history');
    const history = createHistory({ file });
    let sweptWith: string[] = [];
    // the lock is taken, so this call is waiting with its staged file made: a second
    // history over the same file loads, which is the sweep, and the file is as old as a
    // dead process's
    failures.taken = () => {
      const long = new Date(Date.now() - 60_000);
      for (const name of readdirSync(dir)) {
        if (name.endsWith('.tmp')) {
          utimesSync(join(dir, name), long, long);
        }
      }
      createHistory({ file });
      sweptWith = readdirSync(dir).filter((name) => name.endsWith('.tmp'));
    };

    history.add('one');

    expect(sweptWith).toHaveLength(1);
    expect(readFileSync(file, 'utf8')).toBe('"one"\n');
    expect(readdirSync(dir)).toEqual([basename(file)]);
  });
});
