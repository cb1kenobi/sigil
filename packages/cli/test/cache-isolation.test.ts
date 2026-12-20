import { guardSpawns, unsafeCache } from './cache-guard.ts';
import { tempDir } from './temp.ts';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it, vi } from 'vitest';

/**
 * The runtime cache a test reaches is never the developer's (SIG-1298).
 *
 * `package-prompt-tty.test.ts` spawned `sigil package` with `{ ...process.env }`, and the child
 * read the cache from `XDG_CACHE_HOME` or, with none, from `~/Library/Caches`: it moved the
 * last-use marker of a Bun the machine had cached, and fetched one the machine did not have. So
 * `test/setup.ts` sets a cache of the file's own, and these pin that, and the check that stops a
 * test from taking it away.
 */

const here = dirname(fileURLToPath(import.meta.url));

describe('the runtime cache a test reaches', () => {
  it('should be inside the temporary directory, for a child given process.env unchanged', () => {
    // the spawn every test here writes first, which is what the defect was: nothing is set on
    // top of `process.env`, so whatever `test/setup.ts` made of it is all the child has
    const said = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        "import { cache } from '@ttylabs/sigil/paths'; process.stdout.write(cache() ?? '');",
      ],
      { cwd: resolve(here, '..'), encoding: 'utf-8', env: { ...process.env } }
    );

    expect(said).not.toBe('');
    expect(unsafeCache({ XDG_CACHE_HOME: said })).toBeUndefined();
  });

  it('should be a path this file owns, which setup.ts chose for it', () => {
    expect(unsafeCache(process.env)).toBeUndefined();
    expect(process.env.XDG_CACHE_HOME).toContain('sigil-xdg-cache-');
  });
});

describe('unsafeCache()', () => {
  const base = join(tmpdir(), 'base');

  it('should accept a cache inside the base', () => {
    expect(unsafeCache({ XDG_CACHE_HOME: join(base, 'cache') }, base)).toBeUndefined();
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
  ])('should refuse a cache that is %s, which is the platform default', (_name, value) => {
    expect(unsafeCache({ XDG_CACHE_HOME: value }, base)).toContain('not set');
  });

  it('should refuse a cache outside the base, and the base itself', () => {
    expect(unsafeCache({ XDG_CACHE_HOME: join(dirname(base), 'elsewhere') }, base)).toContain(
      'not an absolute path inside'
    );
    expect(unsafeCache({ XDG_CACHE_HOME: base }, base)).toContain('not an absolute path inside');
  });

  it('should refuse a relative cache, which the paths module would ignore', () => {
    expect(unsafeCache({ XDG_CACHE_HOME: 'cache' }, base)).toContain('not an absolute path inside');
  });

  describe('the name of the variable', () => {
    const cache = join(base, 'cache');

    it('should be read in any case on Windows, where a child sees the variable by any of them', () => {
      expect(unsafeCache({ xdg_cache_home: cache }, base, 'win32')).toBeUndefined();
      expect(unsafeCache({ Xdg_Cache_Home: cache }, base, 'win32')).toBeUndefined();
    });

    it('should refuse a cache outside the base for what it says, in any case on Windows', () => {
      const elsewhere = join(dirname(base), 'elsewhere');

      expect(unsafeCache({ xdg_cache_home: elsewhere }, base, 'win32')).toContain(
        'not an absolute path inside'
      );
    });

    it.each(['linux', 'darwin'] as const)(
      'should be exact on %s, where another case is a variable nothing reads',
      (platform) => {
        expect(unsafeCache({ xdg_cache_home: cache }, base, platform)).toContain('not set');
        expect(unsafeCache({ xdg_cache_home: cache, PATH: '/bin' }, base, platform)).toContain(
          'not set'
        );
      }
    );

    it('should take the name node would take when an environment spells it twice, on Windows', () => {
      // node sorts the names and uses the first that matches ignoring case, and 'XDG_CACHE_HOME'
      // sorts before 'xdg_cache_home'
      const elsewhere = join(dirname(base), 'elsewhere');

      expect(
        unsafeCache({ xdg_cache_home: elsewhere, XDG_CACHE_HOME: cache }, base, 'win32')
      ).toBeUndefined();
      expect(
        unsafeCache({ XDG_CACHE_HOME: elsewhere, xdg_cache_home: cache }, base, 'win32')
      ).toContain('not an absolute path inside');
    });

    it('should still say not set on Windows when no case of it is there', () => {
      expect(unsafeCache({ PATH: 'x' }, base, 'win32')).toContain('not set');
    });
  });
});

describe('a child that can resolve a runtime', () => {
  const elsewhere = join(dirname(tmpdir()), 'a-cache-that-is-not-ours');

  // a script that leaves proof it ran, so that "refused" can be told from "ran and was fine"
  const marker = (): { dir: string; script: string } => {
    const dir = tempDir('sigil-spawn-guard-');
    return {
      dir,
      script: `require('node:fs').writeFileSync(${JSON.stringify(join(dir, 'ran'))}, '')`,
    };
  };

  it('should be refused, before it starts, an environment built from nothing', () => {
    const { dir, script } = marker();

    expect(() =>
      spawnSync(process.execPath, ['-e', script], { env: { PATH: process.env.PATH } })
    ).toThrow(/Refusing to start .*XDG_CACHE_HOME is not set/s);
    expect(existsSync(join(dir, 'ran'))).toBe(false);
  });

  it('should be refused a cache that was stubbed somewhere real for one spawn and put back', () => {
    const { dir, script } = marker();
    const before = process.env.XDG_CACHE_HOME;

    vi.stubEnv('XDG_CACHE_HOME', elsewhere);
    try {
      // no `env`, so the child would inherit this process's, which is the stubbed one
      expect(() => spawnSync(process.execPath, ['-e', script])).toThrow(
        /Refusing to start .*XDG_CACHE_HOME is .*a-cache-that-is-not-ours/s
      );
    } finally {
      vi.unstubAllEnvs();
    }

    expect(process.env.XDG_CACHE_HOME).toBe(before);
    expect(existsSync(join(dir, 'ran'))).toBe(false);
  });

  it('should run when the environment it is given names a cache inside the temporary directory', () => {
    const { dir, script } = marker();
    const ran = spawnSync(process.execPath, ['-e', script], {
      env: { PATH: process.env.PATH, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME },
    });

    expect(ran.status).toBe(0);
    expect(existsSync(join(dir, 'ran'))).toBe(true);
  });

  it('should be asked about the environment it is given and not the one this process has', () => {
    // process.env is safe here, and the child's own is not
    expect(() =>
      spawnSync(process.execPath, ['-e', ''], { env: { XDG_CACHE_HOME: elsewhere } })
    ).toThrow(/a-cache-that-is-not-ours/);
  });

  it('should not be asked about a program that cannot reach the cache', () => {
    // the point of naming what is checked: `git` has no runtime to resolve, and a check that
    // refused it would be noise
    const ran = spawnSync('git', ['--version'], { env: { PATH: process.env.PATH } });

    expect(ran.status).toBe(0);
  });
});

describe('guardSpawns()', () => {
  const base = join(tmpdir(), 'base');
  const safe = { XDG_CACHE_HOME: join(base, 'cache') };
  const unsafe = { XDG_CACHE_HOME: join(dirname(base), 'elsewhere') };

  /** A `child_process` that records what reached it, and starts nothing. */
  function fake(): { calls: unknown[][]; guarded: typeof import('node:child_process') } {
    const calls: unknown[][] = [];
    const record = (...args: unknown[]): unknown => {
      calls.push(args);
      return undefined;
    };
    const execFile = Object.assign((...args: unknown[]) => record(...args), {
      [promisify.custom]: (...args: unknown[]) => record(...args),
    });
    const real = {
      execFile,
      execFileSync: record,
      fork: record,
      spawn: record,
      spawnSync: record,
    } as unknown as typeof import('node:child_process');

    return { calls, guarded: guardSpawns(real, base) };
  }

  it.each(['spawn', 'spawnSync', 'execFileSync'] as const)(
    'should read the options of %s wherever they are in the call',
    (name) => {
      const { calls, guarded } = fake();

      expect(() => guarded[name](process.execPath, { env: unsafe })).toThrow(
        /not an absolute path/
      );
      expect(() => guarded[name](process.execPath, ['a'], { env: unsafe })).toThrow(
        /not an absolute path/
      );
      guarded[name](process.execPath, ['a'], { env: safe });
      expect(calls).toHaveLength(1);
    }
  );

  it('should guard execFile with a callback, and the promisified form of it', async () => {
    const { calls, guarded } = fake();
    const callback = (): void => {};

    expect(() => guarded.execFile(process.execPath, ['a'], { env: unsafe }, callback)).toThrow(
      /not an absolute path/
    );
    await expect(
      (
        promisify(guarded.execFile) as (file: string, args: string[], o: object) => Promise<unknown>
      )(process.execPath, ['a'], { env: unsafe })
    ).rejects.toThrow(/not an absolute path/);
    expect(calls).toHaveLength(0);
  });

  it('should guard fork, which always runs this node', () => {
    const { guarded } = fake();

    expect(() => guarded.fork('child.js', [], { env: unsafe })).toThrow(/not an absolute path/);
  });

  it('should guard a program named node or bun by its name, with or without an extension', () => {
    const { calls, guarded } = fake();

    for (const name of ['node', 'bun', 'Bun.exe', join('some', 'where', 'node.exe')]) {
      expect(() => guarded.spawn(name, [], { env: unsafe }), name).toThrow(/Refusing to start/);
    }
    for (const name of ['git', 'tar', 'sh', 'codesign', 'bunx', 'my-app']) {
      guarded.spawn(name, [], { env: unsafe });
    }
    expect(calls).toHaveLength(6);
  });

  it('should leave alone a call that goes through a shell, which has no program to name', () => {
    const { calls, guarded } = fake();

    guarded.spawn('node -e 1', { env: unsafe, shell: true });
    expect(calls).toHaveLength(1);
  });

  it('should hand the same module back as its default, so a default import is guarded', () => {
    const { guarded } = fake();
    const { default: again } = guarded as unknown as { default: typeof guarded };

    expect(() => again.spawn(process.execPath, [], { env: unsafe })).toThrow(/Refusing/);
  });
});
