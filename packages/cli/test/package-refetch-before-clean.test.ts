import { writeExecutable } from '../../sigil/test/executable.ts';
import { displayPath, landsAt } from '../src/build/index.ts';
import { linkedFixture } from './copy-fixture.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What `sigil package` does to `--out` when the runtime it must fetch again cannot be fetched
 * (SIG-1190).
 *
 * The runtime is resolved before the bundle, and another build can remove it while the bundle is
 * being made. SIG-1156 fetches it again at the use; the use is after `clean()` has emptied `--out`,
 * so a fetch that failed -- offline -- failed over a directory the build never refilled. It is
 * looked at again before `clean()` now. The bundle and the compile are stand-ins, as in
 * `package-runtime-lost.test.ts`, and the network is `fetch` refusing: the previous release is a
 * file the command has to leave alone. The runtime cache is mocked into a directory of this
 * file's own, so nothing here reads or writes the user's real one.
 *
 * SIG-1193 is the other order. `clean()` also refuses an `--out` that holds a module from the
 * graph, and that refusal has to come before the look: otherwise a lost runtime and such an
 * `--out` fail the download instead of naming the module. The stand-in bundle returns whatever
 * `plan.modules` says, so one test can put a module under `--out`.
 */

const box = tempDir('sigil-package-refetch-');

const VERSION = '99.9.9';
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';
const ENTRY = join(box, 'cache', 'sigil/runtimes', 'node', VERSION);

/** What the stand-ins do, set by each test. */
const plan = vi.hoisted(() => ({
  /** Runs where another build gets to act: after the bundle, and inside each compile. */
  afterBundle: undefined as (() => void) | undefined,
  compiling: undefined as (() => void) | undefined,
  /** How many compiles started. */
  compiles: 0,
  /** Physical paths the stand-in bundle reports. Empty unless a test puts one under `--out`. */
  modules: [] as string[],
}));

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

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
      modules: plan.modules,
      styles: undefined,
      usesUpdateCheck: false,
    });
  },
}));

vi.mock('../src/build/compile.ts', async (original) => {
  const actual = await original<typeof import('../src/build/compile.ts')>();

  return {
    ...actual,
    compileWithNode: (options: { exec?: string }) => {
      plan.compiles += 1;
      plan.compiling?.();
      // what the compile does first, and what a removed runtime fails: opening it
      readFileSync(options.exec ?? '');

      return { size: 1 };
    },
  };
});

const { hostTarget, label } = await import('../src/build/compile.ts');
const { run } = await import('../src/index.js');

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/** A verified runtime in the cache, so that the command finds it rather than fetching. */
function entry(): void {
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
}

/** What another build does to the entry. */
const remove = (): void => rmSync(ENTRY, { force: true, recursive: true });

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

describe('sigil package, with a runtime that has to be fetched again and cannot be (SIG-1190)', () => {
  let exitCode: typeof process.exitCode;
  let app: string;
  let previous: string;

  /** The command, for the host target with the one runtime this file serves. */
  const pack = (...more: string[]): Promise<string> =>
    sigil(
      'package',
      app,
      '--out',
      join(app, 'binaries'),
      '--runtime',
      `node@${VERSION}`,
      '--target',
      label(hostTarget()),
      ...more
    );

  beforeEach(() => {
    exitCode = process.exitCode;
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    plan.afterBundle = undefined;
    plan.compiling = undefined;
    plan.compiles = 0;
    plan.modules = [];
    entry();
    app = linkedFixture(join(fixtures, 'buildable'), 'sigil-package-refetch-app-');
    // the user's previous release, which this build never replaces
    mkdirSync(join(app, 'binaries'), { recursive: true });
    previous = join(app, 'binaries', 'previous-release');
    writeFileSync(previous, 'RELEASE 1');
    // offline: every request fails, as it does with no network
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should leave the previous output as it was when the runtime went while bundling and cannot be fetched again', async () => {
    plan.afterBundle = remove;

    const err = await pack();

    expect(process.exitCode).toBe(1);
    expect(err).toContain(`Could not download node ${VERSION}`);
    expect(err).not.toContain('ENOENT');
    expect(readFileSync(previous, 'utf-8')).toBe('RELEASE 1');
    // refused before the compile began, not by it
    expect(plan.compiles).toBe(0);
  }, 60_000);

  it('should still empty the output when the runtime is there and the compile follows', async () => {
    const err = await pack();

    expect(err).not.toContain('error');
    expect(plan.compiles).toBe(1);
    // the clean is what this ticket moved the fetch ahead of, not what it removed
    expect(existsSync(previous)).toBe(false);
  }, 60_000);

  it('should refuse an --out that holds a bundled module before fetching a runtime lost while bundling', async () => {
    // the look used to run first, so this was `Could not download` rather than the refusal
    plan.afterBundle = remove;
    plan.modules = [landsAt(previous)];
    let fetches = 0;
    vi.stubGlobal('fetch', () => {
      fetches += 1;
      return Promise.reject(new TypeError('fetch failed'));
    });

    const err = await pack();

    expect(process.exitCode).toBe(1);
    expect(err).toContain(
      `Refusing to empty ${displayPath(join(app, 'binaries'))}, which holds ${displayPath(join('binaries', 'previous-release'))}, a module the app is built from`
    );
    expect(err).not.toContain('Could not download');
    expect(err).not.toContain('ENOENT');
    expect(readFileSync(previous, 'utf-8')).toBe('RELEASE 1');
    expect(plan.compiles).toBe(0);
    // refused before the refetch, not by it failing
    expect(fetches).toBe(0);
  }, 60_000);

  it('should leave the output emptied when the runtime goes during the compile and cannot be fetched again', async () => {
    // the limit SIG-1190 records: a loss after `clean()` is fetched again over an emptied `out`
    plan.compiling = remove;

    const err = await pack();

    expect(process.exitCode).toBe(1);
    expect(err).toContain(`Could not download node ${VERSION}`);
    expect(err).not.toContain('ENOENT');
    expect(plan.compiles).toBe(1);
    expect(existsSync(previous)).toBe(false);
  }, 60_000);
});
