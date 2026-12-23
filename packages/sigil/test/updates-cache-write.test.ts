import { check, customChecker } from '../src/updates/index.js';
import { cacheFileName } from '../src/updates/registry.js';
import { cacheResponse, type UpdateCache } from '../src/updates/worker.js';
import { tempDir } from './temp.js';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  chmodSync,
  chownSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import https from 'node:https';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** The errnos `renameSync()` answers with, one per call, before it really renames. */
const refusals = vi.hoisted(() => ({ rename: [] as string[], renames: 0 }));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return {
    ...real,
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

/**
 * Runs the worker's `main()` in a process of its own that believes it is root,
 * with the request answered in that process. Root changes directory, which a
 * vitest worker thread cannot.
 *
 * @param cacheFile - Where the cache lives.
 * @param atRename - Run in the child before each rename.
 * @returns How the child ended.
 */
function workerAsRoot(cacheFile: string, atRename = ''): { status: number | null; stderr: string } {
  const worker = new URL('../src/updates/worker.ts', import.meta.url).href;
  const script = `
    import { EventEmitter } from 'node:events';
    import fs from 'node:fs';
    import https from 'node:https';
    import { syncBuiltinESMExports } from 'node:module';
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      ${atRename}
      rename(from, to);
    };
    syncBuiltinESMExports();
    https.get = (url, opts, answer) => Object.assign(new EventEmitter(), {
      setTimeout() {},
      end() {
        const res = Object.assign(new EventEmitter(), { statusCode: 200 });
        answer(res);
        res.emit('data', Buffer.from('1'));
        res.emit('end');
      },
    });
    process.getuid = () => 0;
    const { main } = await import(${JSON.stringify(worker)});
    await main({ CACHE_FILE: ${JSON.stringify(cacheFile)}, CHECK_URL: 'https://example.invalid/' });
  `;
  const { NODE_OPTIONS: _ignored, ...env } = process.env;
  const { status, stderr } = spawnSync(process.execPath, ['--input-type=module'], {
    encoding: 'utf-8',
    env,
    input: script,
  });
  return { status, stderr };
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

// the owner and mode came from one look at the path and the temporary file was
// opened through another, so the directory's owner could swap it in between and
// be handed a file they could write, wherever they pointed it
describe('what a rewritten update cache takes from the old one', () => {
  it.skipIf(!posix)('should not take its mode', () => {
    const { cacheFile, dir } = setup();
    writeFileSync(cacheFile, '{}');
    chmodSync(cacheFile, 0o620);

    cacheResponse(cacheFile, 1);

    const plain = join(dir, 'plain');
    writeFileSync(plain, '');
    expect(statSync(cacheFile).mode).toBe(statSync(plain).mode);
  });

  // a group this process is in, which is an owner it can set without being root
  const groups = process.getgroups?.() ?? [];

  it.skipIf(!posix || new Set(groups).size < 2)('should not take its owner, root or not', () => {
    const { cacheFile, dir } = setup();
    const plain = join(dir, 'plain');
    writeFileSync(plain, '');
    const gid = groups.find((id) => id !== statSync(plain).gid)!;
    writeFileSync(cacheFile, '{}');
    chownSync(cacheFile, process.getuid!(), gid);

    expect(workerAsRoot(cacheFile)).toMatchObject({ status: 0 });

    expect(statSync(cacheFile).gid).toBe(statSync(plain).gid);
  });
});

// `rename()` looks its two paths up one after the other, so a directory flipped
// between them moved a file its owner had put at the temporary name into wherever
// they pointed it. That instant cannot be hit on purpose, so the flip here is
// made just before the rename, which the same entering of the directory covers
describe('an update cache directory swapped while a root worker writes it', () => {
  it.skipIf(!posix)('should finish in the directory it started in', () => {
    const { dir } = setup();
    const other = tempDir('sigil-upd-other-');
    const link = join(tempDir('sigil-upd-link-'), 'cache');
    symlinkSync(dir, link);

    const result = workerAsRoot(
      join(link, 'pkg@latest'),
      `fs.unlinkSync(${JSON.stringify(link)});
      fs.symlinkSync(${JSON.stringify(other)}, ${JSON.stringify(link)});`
    );

    expect(result).toMatchObject({ status: 0 });
    expect(read(join(dir, 'pkg@latest')).body).toBe(1);
    expect(readdirSync(dir)).toEqual(['pkg@latest']);
    expect(readdirSync(other)).toEqual([]);
  });
});

// the working directory is the whole process's, and libuv resolves a relative
// path when it runs the operation: entering the cache directory in the app sent
// the app's own reads in flight into it, a directory somebody else controls
describe('an update cache written by root in the app itself', () => {
  it.skipIf(!process.getuid)('should never change the working directory', async () => {
    const { dir } = setup();
    vi.stubGlobal('__SIGIL_UPDATE_CHECK__', JSON.stringify({ compiled: true }));
    vi.spyOn(https, 'get').mockImplementation(((
      _url: string,
      _opts: unknown,
      answer: (res: EventEmitter) => void
    ) =>
      Object.assign(new EventEmitter(), {
        end() {
          const res = Object.assign(new EventEmitter(), { statusCode: 200 });
          answer(res);
          res.emit('data', Buffer.from('{"latest":"2.0.0"}'));
          res.emit('end');
        },
        setTimeout() {},
      })) as never);
    vi.spyOn(process as { getuid(): number }, 'getuid').mockReturnValue(0);
    // it throws, so that a write that did ask could not go on to put its
    // relative names in whatever directory the tests run in
    const chdir = vi.spyOn(process, 'chdir').mockImplementation(() => {
      throw new Error('chdir in the app');
    });
    try {
      await check({
        cacheDir: dir,
        checker: customChecker({ path: ['latest'], url: 'https://example.invalid/' }),
        force: true,
        packageName: 'pkg',
        packageVersion: '1.0.0',
        wait: true,
      });
    } finally {
      vi.unstubAllGlobals();
    }

    expect(read(join(dir, cacheFileName('pkg', 'latest'))).body).toEqual({ latest: '2.0.0' });
    expect(chdir).not.toHaveBeenCalled();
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

describe('an update cache whose temporary file cannot take its place', () => {
  it('should remove it where the cache name is a directory', () => {
    const { cacheFile, dir } = setup();
    mkdirSync(cacheFile);

    expect(() => cacheResponse(cacheFile, 1)).toThrow();

    expect(readdirSync(dir)).toEqual(['pkg@latest']);
  });
});
