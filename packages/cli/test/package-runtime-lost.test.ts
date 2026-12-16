import { writeExecutable } from '../../sigil/test/executable.ts';
import { tgz } from '../../sigil/test/tar.ts';
import { linkedFixture } from './copy-fixture.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What `sigil package` does when the runtime it fetched is removed before it compiles (SIG-1156).
 *
 * The runtime is resolved before the bundle and used by the compile, seconds apart, and another
 * build can remove the cache entry in between. `holding()` is proved on its own in
 * `runtimes-lost.test.ts`; this is that the command goes through it -- the half a deleted line
 * would lose. The bundle and the compile are stand-ins, so nothing is bundled or compiled: the
 * bundle stand-in is where another build removes the entry, and the compile stand-in is what opens
 * the executable, as the real one does, and reports what it was handed.
 *
 * `cache()` is mocked into a directory of this file's own, as the other `runtimes-*` files do, so
 * nothing here reads or writes the user's real runtime cache. A file of its own, because `vi.mock`
 * is hoisted and module-wide.
 */

const box = tempDir('sigil-package-lost-');

const VERSION = '99.9.9';
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';
const ENTRY = join(box, 'cache', 'sigil/runtimes', 'node', VERSION);

/** What the stand-ins do, set by each test. */
const plan = vi.hoisted(() => ({
  /** Runs where another build gets to act: after the bundle, and inside each compile. */
  afterBundle: undefined as (() => void) | undefined,
  compiling: undefined as ((call: number) => void) | undefined,
  /** What every compile was handed, and whether it was there. */
  compiles: [] as { exec: string | undefined; there: boolean }[],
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
    compileWithNode: (options: { exec?: string }) => {
      plan.compiles.push({ exec: options.exec, there: existsSync(options.exec ?? '') });
      plan.compiling?.(plan.compiles.length);
      // what the compile does first, and what a removed runtime fails: opening it
      readFileSync(options.exec ?? '');

      return { size: 1 };
    },
  };
});

const { hostTarget, label } = await import('../src/build/compile.ts');
const { run } = await import('../src/index.js');

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');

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

describe('sigil package, with its runtime removed before the compile (SIG-1156)', () => {
  let exitCode: typeof process.exitCode;
  let app: string;

  /** The command, for the host target with the one runtime this file serves. */
  const pack = (): Promise<string> =>
    sigil(
      'package',
      app,
      '--out',
      join(app, 'binaries'),
      '--runtime',
      `node@${VERSION}`,
      '--target',
      label(hostTarget())
    );

  beforeEach(() => {
    exitCode = process.exitCode;
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    archives = 0;
    plan.afterBundle = undefined;
    plan.compiling = undefined;
    plan.compiles.length = 0;
    origin();
    entry();
    app = linkedFixture(join(fixtures, 'buildable'), 'sigil-package-lost-app-');
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should fetch the runtime again when it went while the app was being bundled', async () => {
    plan.afterBundle = remove;

    const err = await pack();

    expect(err).not.toContain('ENOENT');
    expect(process.exitCode).toBe(exitCode);
    // handed a runtime that was there, from one download more than the build began with
    expect(plan.compiles).toHaveLength(1);
    expect(plan.compiles[0]?.there).toBe(true);
    expect(archives).toBe(1);
  }, 60_000);

  it('should fetch it again, and compile once more, when it went during the compile', async () => {
    plan.compiling = (call) => {
      if (call === 1) {
        remove();
      }
    };

    const err = await pack();

    expect(err).not.toContain('ENOENT');
    expect(plan.compiles).toHaveLength(2);
    expect(plan.compiles[1]?.there).toBe(true);
    expect(archives).toBe(1);
    expect(existsSync(join(ENTRY, EXE))).toBe(true);
    expect(readFileSync(join(ENTRY, EXE), 'utf-8')).toBe('REAL');
  }, 60_000);

  it('should name the runtime, and say the entry was removed while in use, when it goes twice', async () => {
    plan.compiling = remove;

    const err = await pack();

    expect(err).toContain(`node ${VERSION} runtime was removed from sigil's runtime cache`);
    expect(err).toContain('while it was in use');
    expect(err).not.toContain('ENOENT');
    expect(process.exitCode).toBe(1);
    // fetched again once, and not in a loop
    expect(plan.compiles).toHaveLength(2);
    expect(archives).toBe(1);
  }, 60_000);
});
