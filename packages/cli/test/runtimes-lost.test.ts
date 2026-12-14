import { writeExecutable } from '../../sigil/test/executable.ts';
import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { CLIError } from '@ttylabs/sigil/error-handler';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A cached runtime that is gone by the time it is used (SIG-1156).
 *
 * `resolve()` answers with a path it has just checked, and a build uses that path after the bundle:
 * seconds later, in which another build can remove the entry. This is `holding()`, which looks
 * again at the moment of use. The window itself, between two real processes, is in
 * `runtimes-two-process.test.ts`; what is asked here is what a build does when it is in it.
 *
 * `cache()` is mocked into a directory of this file's own, as the other `runtimes-*` files do, so
 * nothing here reads or writes the user's real runtime cache, and `fetch` is a stand-in origin that
 * counts the archives it serves.
 */

const box = tempDir('sigil-lost-');

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { holding, resolve } = await import('../src/build/runtimes.ts');
type Lease = import('../src/build/runtimes.ts').Lease;

const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';
const ENTRY = join(box, 'cache', 'sigil/runtimes', 'node', VERSION);

/** How many archives the stand-in origin served. */
let archives = 0;

/** Serves a real Node archive for `VERSION`, and counts the downloads. */
function origin(): void {
  const bytes = tgz([{ data: 'REAL', path: `./node-v${VERSION}-x/bin/${EXE}` }]);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const names = ['darwin', 'linux', 'win'].flatMap((os) =>
    ['x64', 'arm64'].flatMap((arch) =>
      ['tar.gz', 'zip'].map((ext) => `node-v${VERSION}-${os}-${arch}.${ext}`)
    )
  );

  vi.stubGlobal('fetch', (url: string) => {
    if (url.endsWith('/SHASUMS256.txt')) {
      return Promise.resolve(
        new Response(`${names.map((name) => `${digest}  ${name}`).join('\n')}\n`)
      );
    }

    archives += 1;

    return Promise.resolve(new Response(new Uint8Array(bytes)));
  });
}

/** Puts a verified runtime in the cache, the way a download leaves one. */
function entry(): string {
  mkdirSync(ENTRY, { recursive: true });
  writeExecutable(join(ENTRY, EXE), 'REAL');
  writeFileSync(
    join(ENTRY, 'sigil-verified.json'),
    JSON.stringify({
      binary: `sha256:${createHash('sha256').update('REAL').digest('hex')}`,
      runtime: 'node',
      version: VERSION,
    })
  );

  return join(ENTRY, EXE);
}

/** What another build does to the entry: removes it, whole. */
function remove(): void {
  rmSync(ENTRY, { force: true, recursive: true });
}

/**
 * A lease on the cached runtime, resolved the way a build resolves it. `after` runs once the
 * runtime has been fetched again, which is where a test makes it go a second time.
 */
async function lease(after?: () => void): Promise<Lease & { asked: number }> {
  const held = {
    again: async () => {
      held.asked += 1;

      const path = await resolve('node', VERSION, TARGET);

      after?.();

      return path;
    },
    asked: 0,
    name: `node ${VERSION}`,
    path: await resolve('node', VERSION, TARGET),
  };

  held.asked = 0;

  return held;
}

/** A use of the file: what a compile does first, and what fails with `ENOENT` when it is gone. */
const open = (held: Lease): string => readFileSync(held.path, 'utf-8');

describe('a cached runtime that is gone by the time it is used (SIG-1156)', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    archives = 0;
    origin();
    entry();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should use the runtime as it is, and fetch nothing, when it is still there', async () => {
    const held = await lease();
    let runs = 0;

    expect(
      await holding([held], () => {
        runs += 1;

        return open(held);
      })
    ).toBe('REAL');
    expect([runs, held.asked, archives]).toEqual([1, 0, 0]);
  });

  it('should resolve it again before the use when it was removed after it was handed out', async () => {
    const held = await lease();
    const was = held.path;
    let runs = 0;

    remove();

    // the whole of what a user saw before: the use itself met a path that was not there
    expect(() => open(held)).toThrow(/ENOENT/);

    const content = await holding([held], () => {
      runs += 1;

      return open(held);
    });

    expect(content).toBe('REAL');
    expect([runs, held.asked, archives]).toEqual([1, 1, 1]);
    expect(held.path).toBe(was);
  });

  it('should resolve it again, and use it once more, when it goes during the use', async () => {
    const held = await lease();
    let runs = 0;

    const content = await holding([held], () => {
      runs += 1;

      if (runs === 1) {
        remove();
      }

      return open(held);
    });

    expect(content).toBe('REAL');
    expect([runs, held.asked, archives]).toEqual([2, 1, 1]);
  });

  it('should say which runtime was lost, and that the entry was removed while in use, the second time', async () => {
    // the entry goes again right after it was fetched again, which is what a second loss is
    const held = await lease(remove);

    remove();

    const error = await holding([held], () => open(held)).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toContain(`node ${VERSION} runtime was removed`);
    expect((error as Error).message).toContain("sigil's runtime cache while it was in use");
    expect((error as Error).message).toContain(held.path);
    // once, and not in a loop
    expect(held.asked).toBe(1);
    expect(archives).toBe(1);
  });

  it('should say the same when the use finds it gone again after the refetch', async () => {
    const held = await lease();
    let runs = 0;

    const error = await holding([held], () => {
      runs += 1;
      remove();

      return open(held);
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toContain(`node ${VERSION} runtime was removed`);
    expect([runs, held.asked, archives]).toEqual([2, 1, 1]);
  });

  it('should spend the one refetch on a failed use whose entry is back before the next look', async () => {
    // another build removes the entry and renames a fresh download back in: gone when the failed
    // use is looked at, and back by the next look. Each look is a read of the path, so the lease
    // puts the entry back on the read after one that found it gone. Counting only a loss found
    // before a use ran this with no limit; the cap turns that into a plain error to fail on.
    const held = await lease();
    let at = held.path;
    let back = false;
    let runs = 0;
    const flicker: Lease = {
      again: held.again,
      name: held.name,
      get path() {
        if (back) {
          entry();
          back = false;
        }

        back = !existsSync(at);

        return at;
      },
      set path(next: string) {
        at = next;
      },
    };

    const error = await holding([flicker], () => {
      runs += 1;

      if (runs > 5) {
        throw new Error('run again with no limit');
      }

      remove();

      return readFileSync(at, 'utf-8');
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toContain(`node ${VERSION} runtime was removed`);
    expect([runs, held.asked]).toEqual([2, 1]);
  });

  it('should fetch every lease that is gone in one round, and spend the one refetch on the call', async () => {
    const one = await lease();
    const other = await lease();
    let runs = 0;

    remove();

    await holding([one, other], () => {
      runs += 1;

      return open(one) + open(other);
    });

    // both leases name one entry here, and each is asked for once
    expect([runs, one.asked, other.asked]).toEqual([1, 1, 1]);

    // a second lease that goes after the first was fetched again has no refetch left: they are
    // two entries, and only the first is gone when the call starts. With a refetch for each
    // lease the second would be fetched again and the use would pass.
    const first = await lease();
    const elsewhere = join(ENTRY, '..', 'other', EXE);
    const second: Lease & { asked: number } = {
      again: () => {
        second.asked += 1;
        mkdirSync(dirname(elsewhere), { recursive: true });
        writeExecutable(elsewhere, 'REAL');

        return Promise.resolve(elsewhere);
      },
      asked: 0,
      name: 'node other',
      path: elsewhere,
    };

    mkdirSync(dirname(elsewhere), { recursive: true });
    writeExecutable(elsewhere, 'REAL');
    remove();
    runs = 0;

    const error = await holding([first, second], () => {
      runs += 1;

      if (runs === 1) {
        rmSync(dirname(elsewhere), { force: true, recursive: true });
      }

      return open(first) + open(second);
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toContain('The node other runtime was removed');
    expect([runs, first.asked, second.asked]).toEqual([1, 1, 0]);
  });

  it("should leave a failure of the use alone when the runtime is still there, and a runtime that is not sigil's", async () => {
    const held = await lease();
    const failure = new Error('compile failed');

    await expect(
      holding([held], () => {
        throw failure;
      })
    ).rejects.toBe(failure);
    expect(held.asked).toBe(0);

    // a `node` on `PATH` that went is not the cache's to speak for
    const elsewhere: Lease = {
      again: () => Promise.reject(new Error('must not be asked')),
      name: 'node 1.2.3',
      path: join(box, 'elsewhere', EXE),
    };

    expect(existsSync(elsewhere.path)).toBe(false);
    await expect(
      holding([elsewhere], () => {
        throw failure;
      })
    ).rejects.toBe(failure);
  });
});
