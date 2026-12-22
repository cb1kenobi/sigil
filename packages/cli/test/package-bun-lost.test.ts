import { tgz } from '../../sigil/test/tar.ts';
import { linkedFixture } from './copy-fixture.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What `sigil package` does when a Bun runtime is removed while it is in use (SIG-1188).
 *
 * `package-runtime-lost.test.ts` is the Node path through `holding()`, SIG-1156's. Bun has two uses
 * of its own that go through it, and neither is Node's: the **cross-target runtime** that is
 * embedded, which is a second lease beside the `bun` that bundles, and `bunVersion()` in
 * `resolveEmbeds()`, which is the first thing to execute the `bun` just fetched. Both need a
 * `bun`, so there is one here: a stand-in executable. For the embed it is a file that is never run
 * -- `bunVersion()` is answered by the plan -- so those cases run on every platform; for
 * `bunVersion()` it is a shell script that prints what a real `bun` prints for `--revision`, or
 * removes its own cache entry as another build would, and that half is POSIX only, as
 * `runtimes-target.test.ts`'s stand-in is: a version is a fact about an executable, and a `.exe`
 * cannot be written as text.
 *
 * Both runtimes are fetched, not written: the stand-in origin serves real `.tgz` archives with the
 * integrity npm would publish, and the cache is seeded by the same `resolve()` and
 * `bunTargetRuntime()` the command uses, so the record each entry carries is the real one. The
 * bundle and the compile are stand-ins, as in the Node file; the compile opens what it was handed,
 * as the real one does, and the bundle is where another build removes an entry.
 *
 * SIG-1194 is that embed removed in the same window, after `resolveEmbeds()` and before the look
 * that precedes `clean()`, with `fetch` then refusing. The other embed cases still have a serving
 * origin, so the refetch succeeds and a compile runs; this one has to leave the previous `--out`
 * alone and never compile.
 *
 * `cache()` is mocked into a directory of this file's own, so nothing here reads or writes the
 * user's real runtime cache. A file of its own, because `vi.mock` is hoisted and module-wide.
 */

const box = tempDir('sigil-package-bun-lost-');

const VERSION = '9.9.9';
const POSIX = process.platform !== 'win32';

/** What the stand-ins do, set by each test. */
const plan = vi.hoisted(() => ({
  /** Runs inside the bundle: where another build gets to act before the compile. */
  afterBundle: undefined as (() => void) | undefined,
  /** Runs inside each compile, with how many there have been. */
  compiling: undefined as ((call: number) => void) | undefined,
  /** What every compile was handed, and whether it was there. */
  compiles: [] as { embed: string | undefined; embedThere: boolean }[],
  /** What `bunVersion()` answers, or `undefined` to run the executable it was handed. */
  version: undefined as string | undefined,
  /** Every executable `bunVersion()` was handed, in order: how many times it was run, and on what. */
  versions: [] as string[],
  /** Runs once `resolve()` has answered with an executable, before the command looks at it. */
  afterResolve: undefined as ((exec: string) => void) | undefined,
  /** Runs when `bunVersion()` is called, before the executable it was handed is run. */
  beforeVersion: undefined as ((exec: string) => void) | undefined,
}));

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

vi.mock('../src/build/runtimes.ts', async (original) => {
  const actual = await original<typeof import('../src/build/runtimes.ts')>();

  return {
    ...actual,
    bunVersion: (exec: string, options?: { readonly canary?: boolean }) => {
      plan.versions.push(exec);
      plan.beforeVersion?.(exec);

      return plan.version ?? actual.bunVersion(exec, options);
    },
    resolve: async (...args: Parameters<typeof actual.resolve>) => {
      const found = await actual.resolve(...args);

      plan.afterResolve?.(found);

      return found;
    },
  };
});

vi.mock('../src/build/bundle.ts', async (original) => ({
  ...(await original<typeof import('../src/build/bundle.ts')>()),
  bundleApp: (options: { out: string }) => {
    plan.afterBundle?.();

    return Promise.resolve({
      addons: [],
      bin: join(options.out, 'bin.cjs'),
      chunks: [],
      external: [],
      importsCheck: false,
      inlined: [],
      modules: [],
      styles: undefined,
      usesUpdateCheck: false,
    });
  },
}));

vi.mock('../src/build/compile.ts', async (original) => {
  const actual = await original<typeof import('../src/build/compile.ts')>();

  return {
    ...actual,
    compileWithBun: (options: { embed?: string }) => {
      plan.compiles.push({
        embed: options.embed,
        embedThere: existsSync(options.embed ?? ''),
      });
      plan.compiling?.(plan.compiles.length);
      // what the compile does first, and what a removed runtime fails: opening it
      readFileSync(options.embed ?? '');

      return { size: 1 };
    },
  };
});

const { hostTarget } = await import('../src/build/compile.ts');
const { bunTargetRuntime, bunTriple, resolve } = await import('../src/build/runtimes.ts');
const { run } = await import('../src/index.js');

const fixtures = resolvePath(dirname(fileURLToPath(import.meta.url)), 'fixtures');

const HOST = hostTarget();
/** A target that is not this machine's, so its runtime is the embedded one and not `exec`. */
const CROSS = HOST.platform === 'linux' && HOST.arch === 'x64' ? 'linux-arm64' : 'linux-x64';
const CROSS_TARGET = {
  arch: CROSS.endsWith('arm64') ? 'arm64' : 'x64',
  platform: 'linux',
} as const;

const sha512 = (bytes: Buffer): string => createHash('sha512').update(bytes).digest('base64');

/** What the stand-in `bun` does when asked for its revision, as a release would answer. */
const GOOD = `#!/bin/sh\ncase "$1" in --revision) echo '${VERSION}+abcdef';; esac\n`;

/**
 * A `bun` that is removed by another build the moment it is run: it takes its own cache entry
 * with it and says nothing, which is what `bunVersion()` sees as a version that was never
 * reported.
 */
const VANISHES = `#!/bin/sh\nrm -rf "$(dirname "$0")"\n`;

/**
 * What the stand-in origin serves for the host's `bun` package, by how many archives of it have
 * been sent: the last entry repeats. The first one is the seed, so a refetch is the second.
 */
let served: string[] = [GOOD];

/** How many archives each `@oven/bun-<triple>` package has been sent. */
const sent: Record<string, number> = {};

/** Stubs `fetch` as npm: the document with the integrity, then the archive it describes. */
function origin(): void {
  const bytesFor = (triple: string): Buffer => {
    const content =
      triple === bunTriple(HOST)
        ? (served[Math.min(sent[triple] ?? 0, served.length - 1)] ?? '')
        : 'EMBEDDED';

    return tgz([
      {
        data: content,
        path: `./package/bin/${triple.includes('windows') ? 'bun.exe' : 'bun'}`,
      },
    ]);
  };

  vi.stubGlobal('fetch', (url: string) => {
    const document = /\/@oven%2f(bun-[^/]+)\//.exec(url);

    if (document) {
      // the archive this package would be sent next, whose digest is what npm publishes
      return Promise.resolve(
        Response.json({ dist: { integrity: `sha512-${sha512(bytesFor(document[1] as string))}` } })
      );
    }

    const triple = /\/@oven\/(bun-[^/]+)\/-\//.exec(url)?.[1] as string;
    const bytes = bytesFor(triple);

    sent[triple] = (sent[triple] ?? 0) + 1;

    return Promise.resolve(new Response(new Uint8Array(bytes)));
  });
}

/** How many archives of one target's package the origin has sent. */
const archives = (target: { arch: string; platform: string }): number =>
  sent[bunTriple(target as typeof HOST)] ?? 0;

/** Runs the CLI with stderr captured. */
async function sigil(...argv: string[]): Promise<string> {
  const err: string[] = [];
  const spies = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      if (stream === 'stderr') {
        err.push(chunk.toString());
      }
      return true;
    }) as typeof process.stdout.write)
  );

  try {
    await run(argv);
  } finally {
    for (const spy of spies) {
      spy.mockRestore();
    }
  }

  return err.join('');
}

describe('sigil package, with a Bun runtime removed while it is in use (SIG-1188)', () => {
  let exitCode: typeof process.exitCode;
  let app: string;
  /** The host's `bun`, which bundles, and the runtime embedded for the cross target. */
  let exec: string;
  let embed: string;

  /** The command, for the one cross target and the one `bun` this file serves. */
  const pack = (): Promise<string> =>
    sigil(
      'package',
      app,
      '--out',
      join(app, 'binaries'),
      '--runtime',
      `bun@${VERSION}`,
      '--target',
      CROSS
    );

  /** What another build does to a cache entry: removes the directory the runtime is in. */
  const remove = (path: string): void => rmSync(dirname(path), { force: true, recursive: true });

  /** Seeds both entries as a finished build would have left them. */
  async function seed(): Promise<void> {
    exec = await resolve('bun', VERSION, HOST);
    embed = await bunTargetRuntime(VERSION, CROSS_TARGET);
  }

  beforeEach(() => {
    exitCode = process.exitCode;
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    for (const key of Object.keys(sent)) {
      delete sent[key];
    }
    served = [GOOD];
    plan.afterBundle = undefined;
    plan.compiling = undefined;
    plan.compiles.length = 0;
    plan.afterResolve = undefined;
    plan.beforeVersion = undefined;
    plan.versions.length = 0;
    plan.version = VERSION;
    origin();
    app = linkedFixture(join(fixtures, 'buildable'), 'sigil-package-bun-lost-app-');
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('the runtime embedded for another platform', () => {
    it('should fetch it again when it went while the app was being bundled', async () => {
      await seed();
      plan.afterBundle = () => remove(embed);

      const err = await pack();

      expect(err).not.toContain('ENOENT');
      expect(process.exitCode).toBe(exitCode);
      // handed one that was there, from one download more than the seed
      expect(plan.compiles).toHaveLength(1);
      expect(plan.compiles[0]?.embedThere).toBe(true);
      expect(archives(CROSS_TARGET)).toBe(2);
      // the host's `bun` was not the one that went, and was not fetched again
      expect(archives(HOST)).toBe(1);
    }, 60_000);

    it('should leave the previous output as it was when a cross-target embed went after it was resolved and cannot be fetched again', async () => {
      await seed();
      // the stand-in bundle runs after resolveEmbeds() and before the look that precedes clean()
      plan.afterBundle = () => remove(embed);
      mkdirSync(join(app, 'binaries'), { recursive: true });
      const previous = join(app, 'binaries', 'previous-release');
      writeFileSync(previous, 'RELEASE 1');
      // the seed already filled the cache; the refetch is what has to fail
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));

      const err = await pack();

      expect(process.exitCode).toBe(1);
      // the registry document for that target: only the error names the download.
      // the progress note says the triple, with no URL, before the fetch is tried
      expect(err).toContain(
        `Could not download bun ${VERSION}: https://registry.npmjs.org/@oven%2f${bunTriple(CROSS_TARGET)}/${VERSION}`
      );
      // compileAll() wraps a failure of its own look; this one is the look before clean()
      expect(err).not.toContain('Could not package');
      expect(err).not.toContain('ENOENT');
      expect(readFileSync(previous, 'utf-8')).toBe('RELEASE 1');
      expect(plan.compiles).toHaveLength(0);
    }, 60_000);

    it('should fetch it again, and compile once more, when it went during the compile', async () => {
      await seed();
      plan.compiling = (call) => {
        if (call === 1) {
          remove(embed);
        }
      };

      const err = await pack();

      expect(err).not.toContain('ENOENT');
      expect(process.exitCode).toBe(exitCode);
      expect(plan.compiles).toHaveLength(2);
      expect(plan.compiles[1]?.embedThere).toBe(true);
      expect(archives(CROSS_TARGET)).toBe(2);
      expect(readFileSync(embed, 'utf-8')).toBe('EMBEDDED');
    }, 60_000);

    it('should name the runtime, and say the entry was removed while in use, when it goes twice', async () => {
      await seed();
      plan.compiling = () => remove(embed);

      const err = await pack();

      expect(err).toContain(`bun ${VERSION} for ${CROSS} runtime was removed`);
      expect(err).toContain("from sigil's runtime cache while it was in use");
      expect(err).not.toContain('ENOENT');
      expect(process.exitCode).toBe(1);
      // fetched again once, and not in a loop
      expect(plan.compiles).toHaveLength(2);
      expect(archives(CROSS_TARGET)).toBe(2);
    }, 60_000);
  });

  describe.skipIf(!POSIX)("bunVersion()'s use of the bun that bundles", () => {
    beforeEach(() => {
      // run the executable it was handed, which is the stand-in
      plan.version = undefined;
    });

    it('should fetch the bun again, and ask it again, when it removed itself as it was asked', async () => {
      served = [VANISHES, GOOD];
      await seed();

      const err = await pack();

      // what a user would have read without `holding()`: the version the removed bun never reported
      expect(err).not.toContain('did not report a release version');
      expect(err).not.toContain('Failed to run bun');
      expect(process.exitCode).toBe(exitCode);
      expect(archives(HOST)).toBe(2);
      expect(readFileSync(exec, 'utf-8')).toBe(GOOD);
      // the build went on to compile for the target, with the embed it resolved
      expect(plan.compiles).toHaveLength(1);
      expect(plan.compiles[0]?.embedThere).toBe(true);
    }, 60_000);

    it('should fetch the bun again, before asking it, when it went as the command resolved it', async () => {
      await seed();
      // after the fetch of the `bun` and before the first use of it, which is the one in `resolveEmbeds()`
      plan.afterResolve = (found) => {
        plan.afterResolve = undefined;
        remove(found);
      };

      const err = await pack();

      expect(err).not.toContain('Failed to run bun');
      expect(err).not.toContain('ENOENT');
      expect(process.exitCode).toBe(exitCode);
      expect(archives(HOST)).toBe(2);
      expect(plan.compiles).toHaveLength(1);
      // asked once, and on the refetched entry: without the check before `run` the first ask would
      // be on the removed path, fail to spawn, and be recovered by the `catch` with the same counts
      expect(plan.versions).toEqual([exec]);
    }, 60_000);

    it('should fetch the bun again when it could not even be started, because it went as it was asked', async () => {
      await seed();
      // the path is gone when it is spawned, so the spawn itself fails: a different error from a
      // `bun` that ran and said nothing, and the same recovery
      plan.beforeVersion = (found) => {
        plan.beforeVersion = undefined;
        remove(found);
      };

      const err = await pack();

      expect(err).not.toContain('Failed to run bun');
      expect(err).not.toContain('ENOENT');
      expect(process.exitCode).toBe(exitCode);
      expect(archives(HOST)).toBe(2);
      expect(plan.compiles).toHaveLength(1);
    }, 60_000);

    it('should name the runtime, and say the entry was removed while in use, when it goes twice', async () => {
      served = [VANISHES, VANISHES];
      await seed();

      const err = await pack();

      expect(err).toContain(`bun ${VERSION} runtime was removed from sigil's runtime cache`);
      expect(err).toContain('while it was in use');
      expect(err).not.toContain('did not report a release version');
      expect(process.exitCode).toBe(1);
      // fetched again once, and not in a loop
      expect(archives(HOST)).toBe(2);
      expect(plan.compiles).toHaveLength(0);
    }, 60_000);
  });
});
