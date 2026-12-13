import { writeExecutable } from '../../sigil/test/executable.ts';
import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A runtime nothing has used for thirty days is removed, the next time anything is downloaded
 * into the same cache (SIG-1134).
 *
 * `cache()` is mocked into a directory of this file's own, as the other `runtimes-*` files do,
 * so nothing here reads or writes the user's real runtime cache -- and `fetch` is stubbed, so
 * nothing here is the network. Entries are written by hand, with the last use each test wants,
 * and a real download is what runs the sweep.
 */

const box = tempDir('sigil-sweep-');

const DAY = 24 * 60 * 60 * 1000;
const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';

/** Which removals and which marks fail, as a file system that refuses them would. */
const refuse = vi.hoisted(() => ({
  /** Runs when a file is read or a rename is made, so a test can look at the entry at that moment. */
  reading: undefined as ((path: string) => void) | undefined,
  renaming: undefined as ((to: string) => void) | undefined,
  marking: false,
  removing: (_path: string): boolean => false,
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    readFileSync: (...args: Parameters<typeof actual.readFileSync>) => {
      refuse.reading?.(String(args[0]));

      return actual.readFileSync(...args);
    },
    renameSync: (from: string, to: string) => {
      refuse.renaming?.(String(to));

      return actual.renameSync(from, to);
    },
    rmSync: (path: string, options?: Parameters<typeof actual.rmSync>[1]) => {
      if (refuse.removing(String(path))) {
        throw Object.assign(new Error(`EBUSY: resource busy or locked, rmdir '${path}'`), {
          code: 'EBUSY',
        });
      }

      return actual.rmSync(path, options);
    },
    utimesSync: (...args: Parameters<typeof actual.utimesSync>) => {
      if (refuse.marking) {
        throw Object.assign(new Error(`EPERM: operation not permitted, utime '${args[0]}'`), {
          code: 'EPERM',
        });
      }

      return actual.utimesSync(...args);
    },
    writeFileSync: (...args: Parameters<typeof actual.writeFileSync>) => {
      if (refuse.marking && basename(String(args[0])) === '.sigil-used') {
        throw Object.assign(new Error(`EPERM: operation not permitted, open '${args[0]}'`), {
          code: 'EPERM',
        });
      }

      return actual.writeFileSync(...args);
    },
  };
});

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { bunTargetRuntime, resolve } = await import('../src/build/runtimes.ts');

const root = (...more: string[]): string => join(box, 'cache', 'sigil/runtimes', 'node', ...more);
const MARKER = '.sigil-used';

/** When the marker in an entry says it was last used. */
const usedAt = (entry: string): number => statSync(join(entry, MARKER)).mtimeMs;

interface Entry {
  /** Days since a build last used it, for the marker; `undefined` writes none. */
  readonly used?: number;
  /** Days since the directory itself last changed. Defaults to the same as `used`. */
  readonly changed?: number;
  /** The cache directory to put it in. */
  readonly under?: string;
}

/** A cached runtime that passes its check, last used as asked. */
function entry(version: string, { changed, under = root(), used }: Entry = {}): string {
  const at = join(under, version);
  const bytes = 'REAL';

  mkdirSync(at, { recursive: true });
  writeExecutable(join(at, EXE), bytes);
  writeFileSync(
    join(at, 'sigil-verified.json'),
    JSON.stringify({
      binary: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
      runtime: 'node',
      version,
    })
  );

  if (used !== undefined) {
    writeFileSync(join(at, MARKER), '');
    const when = new Date(Date.now() - used * DAY);
    utimesSync(join(at, MARKER), when, when);
  }

  const dir = new Date(Date.now() - (changed ?? used ?? 365) * DAY);
  utimesSync(at, dir, dir);

  return at;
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

/** Stubs `fetch` to fail the test that reaches it, for what must be answered from the cache. */
function offline(): void {
  vi.stubGlobal('fetch', () => Promise.reject(new Error('the cache should have answered')));
}

describe('a runtime nothing has used for thirty days (SIG-1134)', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    refuse.marking = false;
    refuse.removing = () => false;
    refuse.reading = undefined;
    refuse.renaming = undefined;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('using a cached runtime', () => {
    it('should record the use in the entry it hands out', async () => {
      const at = entry('9.9.1', { used: 10 });
      offline();

      expect(await resolve('node', '9.9.1', TARGET)).toBe(join(at, EXE));

      expect(Date.now() - usedAt(at)).toBeLessThan(60_000);
    });

    it('should start the clock of an entry from before the marker, rather than leave none', async () => {
      const at = entry('9.9.1');
      offline();

      await resolve('node', '9.9.1', TARGET);

      expect(Date.now() - usedAt(at)).toBeLessThan(60_000);
    });

    it('should record the use before it hashes the entry, which is as long as the entry looks stale', async () => {
      // the check reads the whole executable, and another build's sweep landing in that time must
      // already find the entry used
      const at = entry('9.9.1', { used: 40 });
      const ages: number[] = [];
      refuse.reading = (path) => {
        if (path === join(at, EXE)) {
          ages.push(Date.now() - usedAt(at));
        }
      };
      offline();

      await resolve('node', '9.9.1', TARGET);

      expect(ages).toHaveLength(1);
      expect(ages[0]).toBeLessThan(60_000);
    });

    it("should record the use of a Bun cross target's runtime too", async () => {
      const under = join(box, 'cache', 'sigil/runtimes', 'bun-targets', 'bun-linux-x64');
      const at = join(under, '9.9.1');
      const bytes = 'REAL';

      mkdirSync(at, { recursive: true });
      writeExecutable(join(at, 'bun'), bytes);
      writeFileSync(
        join(at, 'sigil-verified.json'),
        JSON.stringify({
          binary: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
          runtime: 'bun',
          target: 'bun-linux-x64',
          version: '9.9.1',
        })
      );
      writeFileSync(join(at, MARKER), '');
      const when = new Date(Date.now() - 10 * DAY);
      utimesSync(join(at, MARKER), when, when);
      offline();

      const ages: number[] = [];
      refuse.reading = (path) => {
        if (path === join(at, 'bun')) {
          ages.push(Date.now() - usedAt(at));
        }
      };

      expect(await bunTargetRuntime('9.9.1', TARGET)).toBe(join(at, 'bun'));

      // and before it was hashed
      expect(ages).toHaveLength(1);
      expect(ages[0]).toBeLessThan(60_000);

      expect(Date.now() - usedAt(at)).toBeLessThan(60_000);
    });

    it('should not fail the build when the use cannot be recorded', async () => {
      const at = entry('9.9.1', { used: 10 });
      offline();
      refuse.marking = true;

      expect(await resolve('node', '9.9.1', TARGET)).toBe(join(at, EXE));
    });
  });

  describe('the sweep, which a download runs', () => {
    const COLD = { timeout: 30_000 };

    it(
      'should remove an entry unused for more than thirty days and keep a recent one',
      COLD,
      async () => {
        const old = entry('9.9.1', { used: 31 });
        const recent = entry('9.9.2', { used: 29 });
        const fresh = entry('9.9.3', { used: 0 });
        origin();

        const path = await resolve('node', VERSION, TARGET);

        expect(existsSync(old)).toBe(false);
        expect(existsSync(recent)).toBe(true);
        expect(existsSync(fresh)).toBe(true);
        // the one it fetched is kept, and is marked as used
        expect(existsSync(path)).toBe(true);
        expect(Date.now() - usedAt(join(root(), VERSION))).toBeLessThan(60_000);
      }
    );

    it('should mark the entry it fills before the record is moved into it', COLD, async () => {
      const marked: boolean[] = [];
      refuse.renaming = (to) => {
        if (basename(to) === 'sigil-verified.json') {
          marked.push(existsSync(join(root(), VERSION, MARKER)));
        }
      };
      origin();

      await resolve('node', VERSION, TARGET);

      expect(marked).toEqual([true]);
    });

    it('should keep an entry with no marker and start its thirty days', COLD, async () => {
      const unmarked = entry('9.9.1');
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(unmarked)).toBe(true);
      expect(Date.now() - usedAt(unmarked)).toBeLessThan(60_000);
    });

    it(
      'should keep an entry somebody is writing into, whatever its marker says',
      COLD,
      async () => {
        // a leftover entry a download is renaming into: the directory changed a moment ago
        const writing = entry('9.9.1', { changed: 0, used: 90 });
        origin();

        await resolve('node', VERSION, TARGET);

        expect(existsSync(writing)).toBe(true);
      }
    );

    it('should leave what is not a version directory alone', COLD, async () => {
      const other = join(root(), 'not-a-version');
      mkdirSync(other, { recursive: true });
      writeFileSync(join(other, MARKER), '');
      const when = new Date(Date.now() - 90 * DAY);
      utimesSync(join(other, MARKER), when, when);
      utimesSync(other, when, when);
      const file = join(root(), '9.9.0');
      writeFileSync(file, 'a file where a directory belongs');
      utimesSync(file, when, when);
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(other)).toBe(true);
      expect(existsSync(file)).toBe(true);
    });

    it(
      'should go on to the entries after one it cannot remove, and still download',
      COLD,
      async () => {
        const stuck = entry('9.9.0', { used: 40 });
        const next = entry('9.9.1', { used: 40 });
        refuse.removing = (path) => path === stuck;
        origin();

        const path = await resolve('node', VERSION, TARGET);

        expect(existsSync(stuck)).toBe(true);
        expect(existsSync(next)).toBe(false);
        expect(existsSync(path)).toBe(true);
      }
    );

    it('should sweep only the runtime it is downloading into', COLD, async () => {
      const bun = entry('9.9.1', { under: join(box, 'cache', 'sigil/runtimes', 'bun'), used: 90 });
      origin();

      await resolve('node', VERSION, TARGET);

      expect(readdirSync(join(bun, '..'))).toEqual(['9.9.1']);
    });
  });
  describe('a Bun cross target nobody builds for any more (SIG-1158)', () => {
    const COLD = { timeout: 30_000 };
    const targets = (...more: string[]): string =>
      join(box, 'cache', 'sigil/runtimes', 'bun-targets', ...more);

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

    it("should be swept by a download into another target's directory", COLD, async () => {
      const old = entry('9.9.1', { under: targets('bun-darwin-arm64'), used: 31 });
      const recent = entry('9.9.2', { under: targets('bun-darwin-arm64'), used: 29 });
      const older = entry('9.9.3', { under: targets('bun-windows-x64'), used: 90 });
      npm();

      const path = await bunTargetRuntime(VERSION, TARGET);

      expect(path).toBe(join(targets('bun-linux-x64'), VERSION, 'bun'));
      expect(existsSync(old)).toBe(false);
      expect(existsSync(older)).toBe(false);
      expect(existsSync(recent)).toBe(true);
      expect(existsSync(path)).toBe(true);
    });

    it('should be swept by a download of the host runtime too', COLD, async () => {
      const old = entry('9.9.1', { under: targets('bun-darwin-arm64'), used: 31 });
      const recent = entry('9.9.2', { under: targets('bun-darwin-arm64'), used: 29 });
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(old)).toBe(false);
      expect(existsSync(recent)).toBe(true);
    });

    it('should keep an entry with no marker and start its thirty days', COLD, async () => {
      const unmarked = entry('9.9.1', { under: targets('bun-darwin-arm64') });
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(unmarked)).toBe(true);
      expect(Date.now() - usedAt(unmarked)).toBeLessThan(60_000);
    });

    it('should remove what an interrupted run left in it', COLD, async () => {
      const left = join(targets('bun-darwin-arm64'), '9.9.1.partial-abc123');
      mkdirSync(left, { recursive: true });
      const when = new Date(Date.now() - 2 * 60 * 60 * 1000);
      utimesSync(left, when, when);
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(left)).toBe(false);
    });

    it(
      'should go on past a triple it cannot sweep, leave what is not a triple, and still download',
      COLD,
      async () => {
        const stuck = entry('9.9.1', { under: targets('bun-darwin-arm64'), used: 40 });
        const next = entry('9.9.2', { under: targets('bun-windows-x64'), used: 40 });
        const file = targets('a-file');
        writeFileSync(file, 'a file where a triple belongs');
        refuse.removing = (path) => path === stuck;
        origin();

        const path = await resolve('node', VERSION, TARGET);

        expect(existsSync(stuck)).toBe(true);
        expect(existsSync(next)).toBe(false);
        expect(existsSync(file)).toBe(true);
        expect(existsSync(path)).toBe(true);
      }
    );

    it('should not follow a link in bun-targets out of the cache', COLD, async () => {
      const outside = join(box, 'outside');
      const kept = entry('9.9.1', { under: outside, used: 90 });
      mkdirSync(targets(), { recursive: true });
      symlinkSync(outside, targets('bun-darwin-arm64'), 'junction');
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(kept)).toBe(true);
      expect(existsSync(join(kept, MARKER))).toBe(true);
      expect(statSync(join(kept, MARKER)).mtimeMs).toBeLessThan(Date.now() - 80 * DAY);
    });

    it('should not sweep anything when there is no download', async () => {
      const old = entry('9.9.1', { under: targets('bun-darwin-arm64'), used: 90 });
      const at = entry('9.9.2', { used: 1 });
      offline();

      await resolve('node', '9.9.2', TARGET);

      expect(existsSync(old)).toBe(true);
      expect(existsSync(at)).toBe(true);
    });
  });
});
