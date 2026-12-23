import { cacheResponse, type UpdateCache } from '../src/updates/worker.js';
import { tempDir } from './temp.js';
import {
  chmodSync,
  chownSync,
  existsSync,
  linkSync,
  readdirSync,
  readFileSync,
  statSync,
  lstatSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** The errnos `renameSync()` answers with, one per call, before it really renames. */
const refusals = vi.hoisted(() => ({ rename: [] as string[], renames: 0, chowns: 0 }));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return {
    ...real,
    fchownSync(fd: number, uid: number, gid: number): void {
      refusals.chowns++;
      real.fchownSync(fd, uid, gid);
    },
    renameSync(from: string, to: string): void {
      refusals.renames++;
      const code = refusals.rename.shift();
      if (code) {
        throw Object.assign(new Error(`${code}: rename refused`), { code });
      }
      real.renameSync(from, to);
    },
  };
});

const posix = process.platform !== 'win32';

afterEach(() => {
  refusals.rename = [];
  refusals.renames = 0;
  refusals.chowns = 0;
  vi.restoreAllMocks();
});

/** A cache directory, and a file outside it that nothing should write. */
function setup(): { cacheFile: string; dir: string; victim: string } {
  const dir = tempDir('sigil-upd-write-');
  const victim = join(tempDir('sigil-upd-victim-'), 'victim.json');
  writeFileSync(victim, '{"secret":"keep"}');
  return { cacheFile: join(dir, 'pkg@latest'), dir, victim };
}

function read(file: string): UpdateCache {
  return JSON.parse(readFileSync(file, 'utf-8')) as UpdateCache;
}

function onWindows(): void {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  vi.spyOn(Atomics, 'wait').mockReturnValue('timed-out');
  restorePlatform = () => Object.defineProperty(process, 'platform', platform);
}

let restorePlatform: (() => void) | undefined;
afterEach(() => {
  restorePlatform?.();
  restorePlatform = undefined;
});

// SIG-1416: `writeFileSync()` followed a link planted at the cache's name, so
// root running an app over another user's cache directory overwrote whatever
// that user pointed it at
describe('an update cache written through a link', () => {
  it.skipIf(!posix)('should replace a symlink and leave what it points at', () => {
    const { cacheFile, dir, victim } = setup();
    chmodSync(victim, 0o600);
    symlinkSync(victim, cacheFile);

    cacheResponse(cacheFile, { latest: '2.0.0' });

    expect(readFileSync(victim, 'utf-8')).toBe('{"secret":"keep"}');
    expect(lstatSync(cacheFile).isFile()).toBe(true);
    // nothing of the linked file's, neither its keys nor its mode
    expect(read(cacheFile)).toEqual({ body: { latest: '2.0.0' }, ts: expect.any(Number) });
    const plain = join(dir, 'plain');
    writeFileSync(plain, '');
    expect(statSync(cacheFile).mode).toBe(statSync(plain).mode);
  });

  it.skipIf(!posix)('should create nothing at the end of a dangling symlink', () => {
    const { cacheFile, victim } = setup();
    const target = `${victim}.missing`;
    symlinkSync(target, cacheFile);

    cacheResponse(cacheFile, 1);

    expect(existsSync(target)).toBe(false);
    expect(read(cacheFile).body).toBe(1);
  });

  it('should leave the other name of a hard link alone', () => {
    const { cacheFile, victim } = setup();
    linkSync(victim, cacheFile);

    cacheResponse(cacheFile, 1);

    expect(readFileSync(victim, 'utf-8')).toBe('{"secret":"keep"}');
    expect(read(cacheFile).body).toBe(1);
  });
});

describe('what a rewritten update cache keeps', () => {
  it.skipIf(!posix)('should keep the mode of the cache it replaces', () => {
    const { cacheFile } = setup();
    writeFileSync(cacheFile, '{}');
    chmodSync(cacheFile, 0o640);

    cacheResponse(cacheFile, 1);

    expect(statSync(cacheFile).mode & 0o7777).toBe(0o640);
    expect(refusals.chowns, 'not root, so no owner to set').toBe(0);
  });

  // a group this process is in and the directory is not in, which is an owner it
  // can set without being root
  const other = process.getgroups?.() ?? [];

  it.skipIf(!posix || other.length < 2)(
    'should keep the owner of the cache it replaces where the process is root',
    () => {
      const { cacheFile, dir } = setup();
      const gid = other.find((it) => it !== statSync(dir).gid)!;
      writeFileSync(cacheFile, '{}');
      chownSync(cacheFile, process.getuid!(), gid);
      vi.spyOn(process as { getuid(): number }, 'getuid').mockReturnValue(0);

      cacheResponse(cacheFile, 1);

      expect(statSync(cacheFile).gid).toBe(gid);
      expect(refusals.chowns).toBe(1);
    }
  );

  it.skipIf(!posix)('should set no owner on a new cache, root or not', () => {
    const { cacheFile } = setup();
    vi.spyOn(process as { getuid(): number }, 'getuid').mockReturnValue(0);

    cacheResponse(cacheFile, 1);

    expect(refusals.chowns).toBe(0);
  });
});

describe('an update cache that cannot be renamed into place', () => {
  it('should remove the temporary file and keep the old cache', () => {
    const { cacheFile, dir } = setup();
    writeFileSync(cacheFile, '{"body":0}');
    refusals.rename = ['EIO'];

    expect(() => cacheResponse(cacheFile, 1)).toThrow('rename refused');

    expect(readdirSync(dir)).toEqual(['pkg@latest']);
    expect(read(cacheFile).body).toBe(0);
  });

  it('should try again where Windows says the cache is busy', () => {
    const { cacheFile } = setup();
    onWindows();
    refusals.rename = ['EPERM', 'EBUSY', 'EACCES'];

    cacheResponse(cacheFile, 1);

    expect(read(cacheFile).body).toBe(1);
    expect(refusals.renames).toBe(4);
  });

  it('should give up on a cache that stays busy', () => {
    const { cacheFile, dir } = setup();
    onWindows();
    refusals.rename = Array.from({ length: 10 }, () => 'EPERM');

    expect(() => cacheResponse(cacheFile, 1)).toThrow('rename refused');

    expect(refusals.renames).toBe(6);
    expect(readdirSync(dir)).toEqual([]);
  });
});
