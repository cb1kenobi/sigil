import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * An emptied `bun-targets/<triple>` directory is removed once it has been dormant, and a build
 * that finds its directory gone makes it again (SIG-1183).
 *
 * `cache()` is mocked into a directory of this file's own, as the other `runtimes-*` files do, so
 * nothing here reads or writes the user's real runtime cache, and `fetch` is stubbed. The race is
 * made on purpose through the `node:fs` seam: the hook runs at the moment a build makes its
 * scratch directory, which is the one place another build's removal of the triple would hurt.
 */

const box = tempDir('sigil-triples-');

const DAY = 24 * 60 * 60 * 1000;
const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;

const seam = vi.hoisted(() => ({
  /** Runs when a scratch directory is about to be made, with the prefix it is made under. */
  making: undefined as ((prefix: string) => void) | undefined,
  /** Every directory `rmdirSync()` was asked to remove. */
  removed: [] as string[],
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    rmdirSync: (...args: Parameters<typeof actual.rmdirSync>) => {
      seam.removed.push(String(args[0]));

      return actual.rmdirSync(...args);
    },
    mkdtempSync: (...args: Parameters<typeof actual.mkdtempSync>) => {
      seam.making?.(String(args[0]));

      return actual.mkdtempSync(...args);
    },
  };
});

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { bunTargetRuntime, resolve } = await import('../src/build/runtimes.ts');

const EXE = process.platform === 'win32' ? 'node.exe' : 'node';
const targets = (...more: string[]): string =>
  join(box, 'cache', 'sigil/runtimes', 'bun-targets', ...more);

/** Makes a triple directory, last changed `days` ago, holding nothing. */
function triple(name: string, days: number): string {
  const at = targets(name);
  mkdirSync(at, { recursive: true });
  const when = new Date(Date.now() - days * DAY);
  utimesSync(at, when, when);

  return at;
}

/** A Bun target's origin: npm's document for it, and its package. */
function npm(): void {
  const bytes = tgz([{ data: 'REAL', path: './package/bin/bun' }]);
  const integrity = createHash('sha512').update(bytes).digest('base64');

  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(
      url.startsWith('https://registry.npmjs.org/@oven%2f')
        ? Response.json({ dist: { integrity: `sha512-${integrity}` } })
        : new Response(new Uint8Array(bytes))
    )
  );
}

/** Serves a real Node archive for `VERSION`, so a host download goes through to its sweep. */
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

describe('an emptied bun-targets triple directory (SIG-1183)', () => {
  const COLD = { timeout: 30_000 };

  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    seam.making = undefined;
    seam.removed = [];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('the sweep', () => {
    it(
      'should remove an empty triple that nothing has changed in for thirty days',
      COLD,
      async () => {
        const dormant = triple('bun-darwin-arm64', 31);
        origin();

        await resolve('node', VERSION, TARGET);

        expect(existsSync(dormant)).toBe(false);
      }
    );

    it('should keep an empty triple that changed within thirty days', COLD, async () => {
      const recent = triple('bun-darwin-arm64', 29);
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(recent)).toBe(true);
    });

    it('should not remove the triple the sweep emptied in the same run', COLD, async () => {
      // the removal of the last entry is a change to the directory, which is what starts its
      // thirty days: a build reviving the target is most likely right after it was tidied
      const old = join(triple('bun-darwin-arm64', 90), '9.9.1');
      mkdirSync(old);
      writeFileSync(join(old, '.sigil-used'), '');
      const when = new Date(Date.now() - 90 * DAY);
      utimesSync(join(old, '.sigil-used'), when, when);
      utimesSync(old, when, when);
      utimesSync(join(old, '..'), when, when);
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(old)).toBe(false);
      expect(existsSync(join(old, '..'))).toBe(true);
    });

    it('should never remove a triple that holds anything, however old it is', COLD, async () => {
      const held = triple('bun-darwin-arm64', 90);
      // something this sweep does not take for a stale entry: not a version, so not its to remove
      writeFileSync(join(held, 'README'), 'mine');
      utimesSync(held, new Date(Date.now() - 90 * DAY), new Date(Date.now() - 90 * DAY));
      origin();

      await resolve('node', VERSION, TARGET);

      expect(readdirSync(held)).toEqual(['README']);
    });

    it('should not remove the triple it is downloading into', COLD, async () => {
      const own = triple('bun-linux-x64', 90);
      npm();

      const path = await bunTargetRuntime(VERSION, TARGET);

      expect(path).toBe(join(own, VERSION, 'bun'));
      expect(existsSync(path)).toBe(true);
      // it would be made again and the path would still be right, so the removal is what is asked
      expect(seam.removed).not.toContain(own);
    });
  });

  describe('a build that finds its directory gone', () => {
    it(
      'should make it again and download, once another build removed the dormant triple',
      COLD,
      async () => {
        // what a second build's sweep does between this one's `mkdirSync()` of the triple and the
        // directory it makes inside it
        const own = triple('bun-linux-x64', 90);
        const removals: string[] = [];
        seam.making = () => {
          if (removals.length === 0) {
            removals.push(own);
            rmSync(own, { recursive: true });
          }
        };
        npm();

        const path = await bunTargetRuntime(VERSION, TARGET);

        expect(removals).toEqual([own]);
        expect(path).toBe(join(own, VERSION, 'bun'));
        expect(existsSync(path)).toBe(true);
      }
    );

    it('should name what happened when the directory is removed twice', COLD, async () => {
      const own = triple('bun-linux-x64', 90);
      let removed = 0;
      seam.making = () => {
        removed++;
        rmSync(own, { recursive: true });
      };
      npm();

      await expect(bunTargetRuntime(VERSION, TARGET)).rejects.toThrow(
        /another build removed its cache directory twice/
      );
      expect(removed).toBe(2);
    });

    it('should not retry an error that is not an absence', COLD, async () => {
      let made = 0;
      seam.making = () => {
        made++;
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
      };
      npm();

      await expect(bunTargetRuntime(VERSION, TARGET)).rejects.toThrow(/EACCES/);
      expect(made).toBe(1);
    });
  });
});
