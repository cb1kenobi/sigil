import {
  installExtension,
  linkExtension,
  uninstallExtension,
} from '../../../src/extensions/install/index.js';
import { lockPath, withMountLock } from '../../../src/extensions/install/lock.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { until } from '../../until.js';
import { readRecords, sigilPkg } from './helpers.js';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Two installs of one mount at once, which used to be unlocked: each moved its
 * own version in, each wrote its record, and the sweep after the first record's
 * write removed the directory the second one named.
 */

let box: string;
let dir: string;

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  box = tempDir('sigil-ext-lock-');
  dir = join(box, 'extensions');
  mkdirSync(dir, { recursive: true });
});

/** A promise and the function that settles it. */
function gate(): { open: () => void; opened: Promise<void> } {
  let open!: () => void;
  const opened = new Promise<void>((done) => {
    open = done;
  });

  return { open, opened };
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * Resolves once a holder has the lock on `mount`, which the lock file says.
 *
 * What the tests below were waiting for with `sleep(30)`: the first holder has to be in before
 * the second one asks, and a delay is a guess at when that is (SIG-1172). The sleeps that are
 * left are the ones asserting that a second holder has **not** got in, where a wait is the point.
 */
const taken = (mount = 'deploy'): Promise<void> =>
  until(() => expect(existsSync(lockPath(dir, mount))).toBe(true));

/**
 * Has the system say no process has this pid, as it does for one that exited.
 *
 * A real exited process's pid would do, and is what `lock-processes.test.ts` uses,
 * but a platform that reuses pids quickly could hand it to another process between
 * the exit and the look -- which is no failure of the lock and would fail the test.
 */
function noSuchProcess(pid: number): void {
  vi.spyOn(process, 'kill').mockImplementation(() => {
    throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
  });
  writeFileSync(lockPath(dir, 'deploy'), `${pid}:left-behind`);
}

/** Writes a tarball for a version of `deploy` and returns its path. */
function pack(version: string): string {
  const at = join(box, `deploy-${version}.tgz`);

  writeFileSync(at, tgz(sigilPkg('deploy', version)));

  return at;
}

describe('a lock on one mount', () => {
  it('should run two holders of one mount one after the other', async () => {
    const events: string[] = [];
    const first = gate();

    const one = withMountLock(dir, 'deploy', async () => {
      events.push('one in');
      await first.opened;
      events.push('one out');
    });

    await taken();

    const two = withMountLock(dir, 'deploy', () => {
      events.push('two in');
    });

    await sleep(200);
    expect(events).toEqual(['one in']);

    first.open();
    await Promise.all([one, two]);
    expect(events).toEqual(['one in', 'one out', 'two in']);
  });

  it('should not make two different mounts wait for each other', async () => {
    const first = gate();
    const held = withMountLock(dir, 'a', () => first.opened);
    let ran = false;

    await taken('a');
    await withMountLock(dir, 'b', () => {
      ran = true;
    });
    expect(ran).toBe(true);
    first.open();
    await held;
  });

  it('should release the lock when its holder throws', async () => {
    await expect(
      withMountLock(dir, 'deploy', () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(existsSync(lockPath(dir, 'deploy'))).toBe(false);
    await expect(withMountLock(dir, 'deploy', () => 'again')).resolves.toBe('again');
  });

  it('should take over a lock that has stood too long', async () => {
    const file = lockPath(dir, 'deploy');
    const old = new Date(Date.now() - 120_000);

    writeFileSync(file, '99999:left-behind');
    utimesSync(file, old, old);
    await expect(withMountLock(dir, 'deploy', () => 'taken', { wait: 5000 })).resolves.toBe(
      'taken'
    );
    expect(existsSync(file)).toBe(false);
  });

  it('should run, and not give up, when clearing a stale lock was the last thing the wait allowed', async () => {
    const file = lockPath(dir, 'deploy');
    const old = new Date(Date.now() - 10_000);

    writeFileSync(file, 'left-behind');
    utimesSync(file, old, old);
    // the wait is over before the first look, so the only chance is the stale one
    await expect(withMountLock(dir, 'deploy', () => 'ran', { stale: 1000, wait: 0 })).resolves.toBe(
      'ran'
    );
  });

  // a mode is no obstacle to root or on Windows
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'should take over a stale lock this process cannot read',
    async () => {
      const file = lockPath(dir, 'deploy');
      const old = new Date(Date.now() - 120_000);

      writeFileSync(file, '99999:left-behind');
      chmodSync(file, 0o000);
      utimesSync(file, old, old);
      await expect(withMountLock(dir, 'deploy', () => 'taken', { wait: 5000 })).resolves.toBe(
        'taken'
      );
    }
  );

  it('should refuse, saying what to remove, when the lock is not free in time', async () => {
    const first = gate();
    const held = withMountLock(dir, 'deploy', () => first.opened);

    await taken();

    const error = await withMountLock(dir, 'deploy', () => 'never', { wait: 150 }).catch(
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(CLIError);
    expect((error as CLIError).message).toContain('"deploy"');
    expect((error as CLIError).message).toContain(lockPath(dir, 'deploy'));
    first.open();
    await held;
  });

  // root and Windows are not stopped by a mode, so there is nothing to provoke
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'should fail at once, and not wait, when the directory cannot be written',
    async () => {
      chmodSync(dir, 0o555);

      try {
        const started = Date.now();
        const error = await withMountLock(dir, 'deploy', () => 'never', { wait: 5000 }).catch(
          (e: unknown) => e
        );

        expect(error).not.toBeInstanceOf(CLIError);
        expect((error as { code?: string }).code).toMatch(/^(EACCES|EPERM)$/);
        expect(Date.now() - started).toBeLessThan(2000);
      } finally {
        chmodSync(dir, 0o755);
      }
    }
  );

  it('should leave alone a lock that a holder taken over from still has to release', async () => {
    const file = lockPath(dir, 'deploy');
    const first = gate();
    const held = withMountLock(dir, 'deploy', () => first.opened);

    await taken();
    // somebody else's lock is in the file now, as after a takeover
    writeFileSync(file, 'someone-else');
    first.open();
    await held;
    expect(existsSync(file)).toBe(true);
  });
});

describe('a lock whose holder may be gone', () => {
  it('should take over a fresh lock at once when the process it names has exited', async () => {
    const file = lockPath(dir, 'deploy');

    // the lock was made just now, so by age it is 30 seconds from being anybody's to take
    noSuchProcess(4242);
    await expect(withMountLock(dir, 'deploy', () => 'taken', { wait: 5000 })).resolves.toBe(
      'taken'
    );
    expect(existsSync(file)).toBe(false);
  });

  it('should run, and not give up, when the holder being gone was the last thing the wait allowed', async () => {
    noSuchProcess(4242);
    await expect(withMountLock(dir, 'deploy', () => 'ran', { wait: 0 })).resolves.toBe('ran');
  });

  it('should leave a fresh lock alone while the process it names is running', async () => {
    const file = lockPath(dir, 'deploy');

    writeFileSync(file, `${process.pid}:another-holder`);
    await expect(withMountLock(dir, 'deploy', () => 'never', { wait: 150 })).rejects.toBeInstanceOf(
      CLIError
    );
    expect(existsSync(file)).toBe(true);
  });

  it('should read a process it may not signal as running', async () => {
    const file = lockPath(dir, 'deploy');
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
    });

    writeFileSync(file, '4242:another-user');
    await expect(withMountLock(dir, 'deploy', () => 'never', { wait: 150 })).rejects.toBeInstanceOf(
      CLIError
    );
    expect(kill).toHaveBeenCalledWith(4242, 0);
    expect(existsSync(file)).toBe(true);
  });

  it('should ask nothing of a token that is not a pid and a colon', async () => {
    const kill = vi.spyOn(process, 'kill');

    for (const token of ['left-behind', '', ':x', '0:x', '-1:x', '1e3:x', ' 12:x', '12', 'x:12']) {
      const file = lockPath(dir, 'deploy');

      writeFileSync(file, token);
      await expect(
        withMountLock(dir, 'deploy', () => 'never', { wait: 30 }),
        JSON.stringify(token)
      ).rejects.toBeInstanceOf(CLIError);
      unlinkSync(file);
    }

    expect(kill).not.toHaveBeenCalled();
  });

  it('should still take over by age a lock whose pid is running, since a pid is reused', async () => {
    const file = lockPath(dir, 'deploy');
    const old = new Date(Date.now() - 120_000);

    writeFileSync(file, `${process.pid}:somebody-else-by-now`);
    utimesSync(file, old, old);
    await expect(withMountLock(dir, 'deploy', () => 'taken', { wait: 5000 })).resolves.toBe(
      'taken'
    );
  });
});

describe('an install under the lock', () => {
  it('should wait for a lock held on its mount, and not before', async () => {
    const first = gate();
    const held = withMountLock(dir, 'deploy', () => first.opened);

    await taken();

    const done = installExtension(pack('1.0.0'), { dir });

    await sleep(300);
    expect(readRecords(dir)).toEqual({});
    first.open();
    await held;
    await done;
    expect(readRecords(dir).deploy!.version).toBe('1.0.0');
  });

  it('should make an uninstall wait for it too', async () => {
    await installExtension(pack('1.0.0'), { dir });

    const first = gate();
    const held = withMountLock(dir, 'deploy', () => first.opened);

    await taken();

    const done = uninstallExtension('deploy', { dir });

    await sleep(300);
    expect(readRecords(dir).deploy).toBeDefined();
    first.open();
    await held;
    await done;
    expect(readRecords(dir)).toEqual({});
  });

  it('should make a link wait for it too', async () => {
    const source = join(box, 'linked');

    for (const [path, text] of [
      ['package.json', JSON.stringify({ name: 'deploy', sigil: { extension: './ext.mjs' } })],
      ['ext.mjs', 'export default { desc: "linked" };\n'],
    ] as const) {
      mkdirSync(source, { recursive: true });
      writeFileSync(join(source, path), text);
    }

    const first = gate();
    const held = withMountLock(dir, 'deploy', () => first.opened);

    await taken();

    const done = linkExtension(source, { dir });

    await sleep(300);
    expect(readRecords(dir)).toEqual({});
    first.open();
    await held;
    await done;
    expect(readRecords(dir).deploy!.linked).toBe(true);
  });

  it('should leave the record naming a directory that is there, whichever of many wins', async () => {
    const versions = ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '2.0.0'];

    await Promise.all(versions.map((version) => installExtension(pack(version), { dir })));

    const record = readRecords(dir).deploy!;
    const mount = join(dir, 'deploy');

    expect(versions).toContain(record.version);
    expect(existsSync(join(mount, record.path as string, 'package.json'))).toBe(true);
    // each install's own sweep ran after the other's record was written, and
    // what is left is the one directory the record names
    expect(readdirSync(mount).sort()).toEqual(['extension.json', record.path as string].sort());
    expect(readdirSync(dir).filter((entry) => entry.startsWith('.'))).toEqual([]);
  });
});
