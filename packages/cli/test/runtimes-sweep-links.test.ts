import { writeExecutable } from '../../sigil/test/executable.ts';
import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The sweep never follows a link inside a runtime's cache (SIG-1182).
 *
 * SIG-1158 closed it for a link directly under `bun-targets/`; this is the level below, where a
 * version directory -- or the marker inside one -- is a link. The sweep writes a marker into a
 * version directory and removes one that has gone stale, so a link followed there would have a
 * marker written into a directory that is not the cache's. (Measured: `rmSync()` removes a link and
 * not its target, so the removal after thirty days takes the link and never the target -- which is
 * a link lost rather than a directory.) `cache()` is mocked into a directory of this file's own, so nothing here reads or writes
 * the user's real runtime cache.
 */

const box = tempDir('sigil-sweep-links-');

const DAY = 24 * 60 * 60 * 1000;
const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';
const MARKER = '.sigil-used';

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { resolve } = await import('../src/build/runtimes.ts');

const root = (...more: string[]): string => join(box, 'cache', 'sigil/runtimes', 'node', ...more);

/** Where a link in the cache points: outside it, with something in it to lose. */
const outside = (): string => join(box, 'outside');

/** Makes a directory outside the cache holding a runtime-shaped entry, last used `used` days ago. */
function target(used?: number): string {
  const at = outside();

  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, 'precious'), "not the cache's");

  if (used !== undefined) {
    writeFileSync(join(at, MARKER), '');
    age(join(at, MARKER), used);
  }

  age(at, used ?? 365);

  return at;
}

function age(path: string, days: number): void {
  const when = new Date(Date.now() - days * DAY);

  utimesSync(path, when, when);
}

/** A link where `root()` expects a directory, as `junction` so Windows makes one without privilege. */
function link(to: string, at: string): void {
  mkdirSync(join(at, '..'), { recursive: true });
  symlinkSync(to, at, 'junction');
}

/** Serves a real Node archive for `VERSION`, so a download goes through to its sweep. */
function origin(): void {
  const bytes = tgz([{ data: 'REAL', path: `./node-v9.9.9-x/bin/${EXE}` }]);
  const digest = createHash('sha256').update(bytes).digest('hex');

  const names = ['darwin', 'linux', 'win'].flatMap((os) =>
    ['x64', 'arm64'].flatMap((arch) =>
      ['tar.gz', 'zip'].map((ext) => `node-v${VERSION}-${os}-${arch}.${ext}`)
    )
  );

  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(
      url.endsWith('/SHASUMS256.txt')
        ? new Response(`${names.map((name) => `${digest}  ${name}`).join('\n')}\n`)
        : new Response(new Uint8Array(bytes))
    )
  );
}

describe('a link in a runtime cache (SIG-1182)', () => {
  const COLD = { timeout: 30_000 };

  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    rmSync(outside(), { force: true, recursive: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it(
    'should leave a version directory that is a link to a stale directory alone',
    COLD,
    async () => {
      const kept = target(90);
      const marker = statSync(join(kept, MARKER)).mtimeMs;
      link(kept, root('9.9.1'));
      origin();

      await resolve('node', VERSION, TARGET);

      expect(lstatSync(root('9.9.1')).isSymbolicLink()).toBe(true);
      expect(readdirSync(kept).sort()).toEqual([MARKER, 'precious']);
      expect(statSync(join(kept, MARKER)).mtimeMs).toBe(marker);
    }
  );

  it('should not write a marker through a version directory that is a link', COLD, async () => {
    const kept = target();
    link(kept, root('9.9.1'));
    origin();

    await resolve('node', VERSION, TARGET);

    expect(readdirSync(kept)).toEqual(['precious']);
  });

  it(
    'should leave a version directory that is a link in a Bun target alone too',
    COLD,
    async () => {
      const kept = target();
      link(kept, join(box, 'cache', 'sigil/runtimes', 'bun-targets', 'bun-darwin-arm64', '9.9.1'));
      origin();

      await resolve('node', VERSION, TARGET);

      expect(readdirSync(kept)).toEqual(['precious']);
    }
  );

  // a file link needs a privilege on Windows that a directory junction does not
  it.skipIf(process.platform === 'win32')(
    'should not create what a marker that is a dangling link points at',
    COLD,
    async () => {
      const at = root('9.9.1');
      const elsewhere = join(box, 'outside', 'created-by-a-marker');
      mkdirSync(at, { recursive: true });
      mkdirSync(outside(), { recursive: true });
      symlinkSync(elsewhere, join(at, MARKER));
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(elsewhere)).toBe(false);
      expect(existsSync(at)).toBe(true);
    }
  );

  it('should keep an entry whose marker is not a regular file, however stale', COLD, async () => {
    const at = root('9.9.1');
    mkdirSync(join(at, MARKER), { recursive: true });
    age(join(at, MARKER), 90);
    age(at, 90);
    origin();

    await resolve('node', VERSION, TARGET);

    expect(existsSync(join(at, MARKER))).toBe(true);
  });

  // the sweep skips a dangling marker, and then the download that fills the entry marks it
  it.skipIf(process.platform === 'win32')(
    'should not create what the marker of an entry being filled points at',
    COLD,
    async () => {
      const at = root(VERSION);
      const elsewhere = join(outside(), 'created-by-a-marker');
      mkdirSync(at, { recursive: true });
      mkdirSync(outside(), { recursive: true });
      symlinkSync(elsewhere, join(at, MARKER));
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(elsewhere)).toBe(false);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should not move the time of what the marker of a cached entry points at',
    COLD,
    async () => {
      const at = root('9.9.1');
      const bytes = 'REAL';
      const file = join(outside(), 'a-file');
      mkdirSync(at, { recursive: true });
      mkdirSync(outside(), { recursive: true });
      writeExecutable(join(at, EXE), bytes);
      writeFileSync(
        join(at, 'sigil-verified.json'),
        JSON.stringify({
          binary: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
          runtime: 'node',
          version: '9.9.1',
        })
      );
      writeFileSync(file, '');
      age(file, 90);
      const before = statSync(file).mtimeMs;
      symlinkSync(file, join(at, MARKER));
      vi.stubGlobal('fetch', () => Promise.reject(new Error('the cache should have answered')));

      expect(await resolve('node', '9.9.1', TARGET)).toBe(join(at, EXE));

      expect(statSync(file).mtimeMs).toBe(before);
    }
  );
});
