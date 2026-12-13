import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The record's first move into a cache entry is retried like the executable's (SIG-1159).
 *
 * A download puts the record down, and then the executable, and another build's removal of the
 * entry -- or a sweep's -- can land before either of them: SIG-1133 retried the second and left
 * the first, so the same race there failed the build with the rename's own `ENOENT`.
 *
 * `cache()` is mocked into a directory of this file's own, as the other `runtimes-*` files do,
 * so nothing here reads or writes the user's real runtime cache, and `fetch` is stubbed, so
 * nothing here is the network. The removal is made by the test, at the one rename it is about,
 * through the `node:fs` seam: that is the moment between the entry being made and the record
 * being moved into it.
 */

const box = tempDir('sigil-first-lay-');

const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';
const RECORD = 'sigil-verified.json';

/** What runs when something is renamed to `to`, so a test can act at that moment. */
const seam = vi.hoisted(() => ({ renaming: undefined as ((to: string) => void) | undefined }));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      seam.renaming?.(String(to));

      return actual.renameSync(from, to);
    },
  };
});

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { resolve } = await import('../src/build/runtimes.ts');

/** The entry for `VERSION`, which is what a removal takes. */
const entry = (): string => join(box, 'cache', 'sigil/runtimes', 'node', VERSION);

/** Serves a real Node archive for `VERSION`. */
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

describe('an entry removed before the first record is moved in (SIG-1159)', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    seam.renaming = undefined;
    origin();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should put the record down again and end with the verified runtime when the entry was removed once', async () => {
    let removed = 0;

    seam.renaming = (to) => {
      if (to === join(entry(), RECORD) && removed === 0) {
        removed += 1;
        rmSync(entry(), { force: true, recursive: true });
      }
    };

    const path = await resolve('node', VERSION, TARGET);

    expect(removed).toBe(1);
    expect(path).toBe(join(entry(), EXE));
    expect(readFileSync(path, 'utf-8')).toBe('REAL');
    expect(JSON.parse(readFileSync(join(entry(), RECORD), 'utf-8'))).toMatchObject({
      runtime: 'node',
      version: VERSION,
    });
  });

  it('should leave nothing of its scratch directory behind', async () => {
    let removed = 0;

    seam.renaming = (to) => {
      if (to === join(entry(), RECORD) && removed === 0) {
        removed += 1;
        rmSync(entry(), { force: true, recursive: true });
      }
    };

    await resolve('node', VERSION, TARGET);

    expect(removed).toBe(1);
    expect(readdirSync(dirname(entry())).filter((name) => name.includes('.partial-'))).toEqual([]);
  });

  it('should fail with a clear error, and cache nothing, when the entry is removed again', async () => {
    seam.renaming = (to) => {
      if (to === join(entry(), RECORD)) {
        rmSync(entry(), { force: true, recursive: true });
      }
    };

    const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/another build removed its cache entry twice/);
    expect((failure as Error).message).not.toMatch(/ENOENT/);
    expect(existsSync(join(entry(), EXE))).toBe(false);
  });
});
