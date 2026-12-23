import { writeExecutable } from '../../sigil/test/executable.ts';
import { LINUX as TARGET, VERSION, bunOrigin, nodeOrigin } from './runtimes-fixture.js';
import { tempDir } from './temp.js';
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

const seam = vi.hoisted(() => ({
  /** Runs when a scratch directory is about to be made, with the prefix it is made under. */
  making: undefined as ((prefix: string) => void) | undefined,
  /** Runs when a directory is about to be made, with its path. */
  makingDir: undefined as ((path: string) => void) | undefined,
  /** Every directory `rmdirSync()` was asked to remove. */
  removed: [] as string[],
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    mkdirSync: (...args: Parameters<typeof actual.mkdirSync>) => {
      seam.makingDir?.(String(args[0]));

      return actual.mkdirSync(...args);
    },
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

const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor;

const eperm = (): Error =>
  Object.assign(new Error('EPERM: operation not permitted, mkdtemp'), { code: 'EPERM' });

describe('an emptied bun-targets triple directory (SIG-1183)', () => {
  const COLD = { timeout: 30_000 };

  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    seam.making = undefined;
    seam.makingDir = undefined;
    seam.removed = [];
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', origPlatform);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('the sweep', () => {
    it(
      'should remove an empty triple that nothing has changed in for thirty days',
      COLD,
      async () => {
        const dormant = triple('bun-darwin-arm64', 31);
        nodeOrigin();

        await resolve('node', VERSION, TARGET);

        expect(existsSync(dormant)).toBe(false);
      }
    );

    it('should keep an empty triple that changed within thirty days', COLD, async () => {
      const recent = triple('bun-darwin-arm64', 29);
      nodeOrigin();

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
      nodeOrigin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(old)).toBe(false);
      expect(existsSync(join(old, '..'))).toBe(true);
    });

    it('should never remove a triple that holds anything, however old it is', COLD, async () => {
      const held = triple('bun-darwin-arm64', 90);
      // something this sweep does not take for a stale entry: not a version, so not its to remove
      writeFileSync(join(held, 'README'), 'mine');
      utimesSync(held, new Date(Date.now() - 90 * DAY), new Date(Date.now() - 90 * DAY));
      nodeOrigin();

      await resolve('node', VERSION, TARGET);

      expect(readdirSync(held)).toEqual(['README']);
    });

    it('should not remove the triple it is downloading into', COLD, async () => {
      const own = triple('bun-linux-x64', 90);
      bunOrigin();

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
        bunOrigin();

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
      bunOrigin();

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
      bunOrigin();

      await expect(bunTargetRuntime(VERSION, TARGET)).rejects.toThrow(/EACCES/);
      expect(made).toBe(1);
    });
  });

  describe('a build that meets a removal in progress (SIG-1197)', () => {
    /** Makes the platform Windows, and records how long each wait was asked for. */
    function onWindows(): number[] {
      // Windows extracts with the `tar.exe` under `System32`, which only Windows has. Written
      // before the platform is faked, or it is written as Windows would and is not executable
      if (origPlatform.value !== 'win32') {
        const root = join(box, 'windows');
        mkdirSync(join(root, 'System32'), { recursive: true });
        writeExecutable(join(root, 'System32', 'tar.exe'), '#!/bin/sh\nexec tar "$@"\n');
        vi.stubEnv('SystemRoot', root);
      }
      Object.defineProperty(process, 'platform', { ...origPlatform, value: 'win32' });
      const waits: number[] = [];
      vi.spyOn(Atomics, 'wait').mockImplementation((_a, _i, _v, ms) => {
        waits.push(ms as number);

        return 'ok';
      });

      return waits;
    }

    it(
      'should wait and make the scratch directory again when the make answers EPERM',
      COLD,
      async () => {
        const own = triple('bun-linux-x64', 1);
        const waits = onWindows();
        let refused = 0;
        seam.making = () => {
          if (refused++ < 2) {
            throw eperm();
          }
        };
        bunOrigin();

        const path = await bunTargetRuntime(VERSION, TARGET);

        expect(refused).toBe(3);
        expect(waits).toEqual([10, 20]);
        expect(path).toBe(join(own, VERSION, 'bun'));
        expect(existsSync(path)).toBe(true);
      }
    );

    it('should wait and make the cache directory again when that answers EPERM', COLD, async () => {
      const own = targets('bun-linux-x64');
      const waits = onWindows();
      let refused = 0;
      seam.makingDir = (path) => {
        if (path === own && refused++ < 1) {
          throw eperm();
        }
      };
      bunOrigin();

      const path = await bunTargetRuntime(VERSION, TARGET);

      expect(refused).toBe(2);
      expect(waits).toEqual([10]);
      expect(existsSync(path)).toBe(true);
    });

    it('should make the cache directory again when its own make answers ENOENT', COLD, async () => {
      const own = targets('bun-linux-x64');
      let lost = 0;
      seam.makingDir = (path) => {
        if (path === own && lost++ < 1) {
          throw Object.assign(new Error('ENOENT: no such file or directory, mkdir'), {
            code: 'ENOENT',
          });
        }
      };
      bunOrigin();

      const path = await bunTargetRuntime(VERSION, TARGET);

      expect(lost).toBe(2);
      expect(existsSync(path)).toBe(true);
    });

    it('should name what happened when the cache directory is lost twice', COLD, async () => {
      const own = targets('bun-linux-x64');
      seam.makingDir = (path) => {
        if (path === own) {
          throw Object.assign(new Error('ENOENT: no such file or directory, mkdir'), {
            code: 'ENOENT',
          });
        }
      };
      bunOrigin();

      await expect(bunTargetRuntime(VERSION, TARGET)).rejects.toThrow(
        /another build removed its cache directory twice/
      );
    });

    it('should give up with the EPERM it was given once the backoff is spent', COLD, async () => {
      const waits = onWindows();
      let made = 0;
      seam.making = () => {
        made++;
        throw eperm();
      };
      bunOrigin();

      await expect(bunTargetRuntime(VERSION, TARGET)).rejects.toThrow(/EPERM/);
      expect(made).toBe(6);
      expect(waits).toEqual([10, 20, 40, 80, 160]);
    });

    it('should not wait for an EPERM anywhere else', COLD, async () => {
      Object.defineProperty(process, 'platform', { ...origPlatform, value: 'linux' });
      const waited = vi.spyOn(Atomics, 'wait');
      let made = 0;
      seam.making = () => {
        made++;
        throw eperm();
      };
      bunOrigin();

      await expect(bunTargetRuntime(VERSION, TARGET)).rejects.toThrow(/EPERM/);
      expect(made).toBe(1);
      expect(waited).not.toHaveBeenCalled();
    });
  });
});
