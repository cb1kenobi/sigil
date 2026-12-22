import { writeExecutable } from '../../sigil/test/executable.ts';
import {
  binaryName,
  canBuildSea,
  hostTarget,
  isHostTarget,
  label,
  outputName,
  parseTarget,
  type Target,
} from '../src/build/compile.ts';
import { appFile, bunTriple, displayPath } from '../src/build/index.ts';
import { parseSpec } from '../src/build/runtimes.ts';
import { CONFIG_FILE } from '../src/config.ts';
import { run } from '../src/index.js';
import {
  COMPILES,
  recordingBun,
  REVISIONS,
  runtimeFor,
  serveRuntimes,
  stubBun,
} from './bun-cross.ts';
import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { REMOVAL_TIMEOUT, removeTempDir, tempDir } from './temp.ts';
import { candidates, whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

/**
 * sigil's cache, empty, so that nothing here depends on what this machine has
 * fetched before -- which is the state every CI job starts in.
 *
 * Mocked rather than pointed at by `XDG_CACHE_HOME`, for the reason
 * `runtimes-cache.test.ts` records: macOS ignores the variable for
 * `~/Library/Caches`. Found when a sabotage pass did not fail: with the check
 * that stops `askRuntime()` fetching taken out, the test asserting no fetch
 * still passed, because a listing fetched earlier that day was in the
 * developer's real cache (SIG-304). The directory is made inside the factory
 * because the modules under test are imported statically, which is before
 * anything at the top of this file has run.
 */
vi.mock('@ttylabs/sigil/paths', async (original) => {
  const { tempDir } = await import('./temp.js');
  const { join: joinPath } = await import('node:path');
  const box = tempDir('sigil-pkg-cache-');
  return {
    ...(await original<typeof import('@ttylabs/sigil/paths')>()),
    cache: (...paths: string[]) => joinPath(seams.cacheRoot ?? box, ...paths),
  };
});

/**
 * The two places a test of an error path reaches into the mocks, both unset
 * unless a test sets them and put back by that block's `afterEach` (SIG-554).
 *
 * `cacheRoot` replaces the empty cache above with a path a test chose, which is
 * how a cache that cannot be created is provoked without touching the
 * environment: a runtime fetch that has no cache to write to is `mkdir`'s
 * `ENOTDIR`, which quotes the path. `removing` names a directory whose removal
 * fails, with a real `ENOTEMPTY` from the kernel rather than an error written
 * by hand, which is the one way `clean()`'s `rmSync()` can be made to fail that
 * does not depend on who is running the suite: a permission-based failure is
 * not one under root, and a CI job can be root.
 */
const seams = vi.hoisted(() => ({
  cacheRoot: undefined as string | undefined,
  removing: undefined as string | undefined,
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    rmSync: (
      path: Parameters<typeof actual.rmSync>[0],
      options?: Parameters<typeof actual.rmSync>[1]
    ) => {
      if (seams.removing !== undefined && String(path) === seams.removing) {
        // a directory that holds something cannot be `rmdir`ed, as whoever asks
        actual.rmdirSync(path);
      }

      return actual.rmSync(path, options);
    },
  };
});

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/** Whether Bun is installed, which decides whether its half can be proved. */
const hasBun = Boolean(whichSync('bun'));

/**
 * Whether this node can build a single executable in one step.
 *
 * `canBuildSea()` rather than a copy of its arithmetic, which is what this was
 * for a while: the threshold lives in `compile.ts`, so spelling it again here
 * meant raising it would leave these tests guarding on the old number and
 * asserting against the new one.
 */
const hasBuildSea = canBuildSea();

/**
 * What the fixture's binary is called on this platform.
 *
 * `binaryName()` rather than `'buildable'`, which is the repository's own rule
 * about platform-dependent fixtures: a test never spells a value the subject
 * can be asked for. Spelled by hand it failed every Windows job, where the
 * binary is `buildable.exe`.
 */
const BINARY = binaryName('buildable', hostTarget());

/** Runs the CLI with both streams captured, the way `build-command.test.ts` does. */
async function sigil(...argv: string[]) {
  const chunks: Record<'err' | 'out', string[]> = { err: [], out: [] };
  const spies: { mockRestore: () => void }[] = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks[stream === 'stdout' ? 'out' : 'err'].push(chunk.toString());
      return true;
    }) as typeof process.stdout.write)
  );

  // rolldown logs through `console.warn`, and vitest replaces the console --
  // see `build-command.test.ts` for the sabotage that found this
  for (const level of ['error', 'warn'] as const) {
    spies.push(
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        chunks.err.push(args.map(String).join(' '));
      })
    );
  }

  try {
    await run(argv);
  } finally {
    for (const spy of spies) {
      spy.mockRestore();
    }
  }

  return { err: chunks.err.join(''), out: chunks.out.join('') };
}

/**
 * Targets that are not this machine's and need no signing, which is what a
 * test of a cross build can ask for on every platform.
 *
 * Not `darwin-*`, because signing wants `codesign` and only macOS has it -- the
 * rule is deliberate and these tests are not about it -- and not the host's own,
 * which `sigil package` compiles with the bundler itself rather than with a
 * runtime it fetched. At least two remain whichever host this is.
 */
const CROSS = ['linux-x64', 'linux-arm64', 'windows-x64']
  .map(parseTarget)
  .filter((one) => !isHostTarget(one));

/**
 * Runs `work` with `dir` first on `PATH`, so the `bun` there is the one `sigil
 * package` finds, and puts `PATH` back afterwards.
 */
async function withBun<T>(dir: string, work: () => Promise<T>): Promise<T> {
  const path = process.env.PATH;

  process.env.PATH = `${dir}${delimiter}${path ?? ''}`;

  try {
    return await work();
  } finally {
    process.env.PATH = path;
    vi.unstubAllGlobals();
  }
}

/**
 * `sigil package`: what it refuses, what it bundles, and what it produces.
 *
 * The three layers are deliberately separate. What it refuses needs no tool
 * installed and always runs. The **bundle** is the part that is new and
 * load-bearing -- a flat CommonJS form whose `main()` call is wrapped -- and it
 * is proved by running the bundle under node, with no 138 MB binary involved, so
 * that too always runs. Only the last layer needs a compiler, and each half of
 * it skips with a reason when its runtime is absent.
 */
describe('sigil package', () => {
  let exitCode: typeof process.exitCode;
  let out: string;

  beforeEach(() => {
    exitCode = process.exitCode;
    out = tempDir('sigil-pkg-');
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  /**
   * Removes `out` as soon as the test that called this has finished, with the
   * retries `removeTempDir()` gives `rm` (SIG-1092).
   *
   * Every `out` is made by `tempDir()` and so is removed when the file ends,
   * which is where a directory holding a binary a test **ran** has to go: a
   * freshly run `.exe` is still open to whatever scans it on Windows, and the
   * end of the file is long after (see "A directory holding an executable a
   * test ran is not removed by the test" in `packages/sigil/src/testing/AGENTS.md`).
   * A test that compiles a binary of about 100 MB and never runs it has no such
   * wait to give it, and leaving it would put one more on the disk until the
   * file ends -- so it asks for this, and goes on removing it as it always did.
   */
  const removeOutWhenDone = (): void => {
    onTestFinished(() => removeTempDir(out), REMOVAL_TIMEOUT);
  };

  it('should refuse an entry that exports no schema, before it asks which runtime', async () => {
    // SIG-567. Refused by the same pass `build` runs, so no runtime is needed
    // to see it and none is offered
    const { err } = await sigil('package', join(fixtures, 'discover', 'inline-main'), '--out', out);

    expect(err).toContain('this entry exports none');
    expect(err).not.toContain('--runtime is required');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should refuse it under --commands as well, before it asks which runtime', async () => {
    // SIG-580. `--commands` says where the commands are and not where the schema
    // is, so it is no way past the refusal -- and `package` reaches `inspect()`
    // first of everything, so a shortcut added ahead of it would skip the check
    // without `build`'s own test, which does not go through here, seeing it
    const { err } = await sigil(
      'package',
      join(fixtures, 'discover', 'inline-main'),
      '--commands',
      'src/commands',
      '--out',
      out
    );

    expect(err).toContain('this entry exports none');
    // the only error: a --commands that resolved wrongly would add one of its own
    expect(err).toContain('1 error in inline-main');
    expect(err).not.toContain('--runtime is required');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  describe('choosing a runtime', () => {
    it('should refuse to pick one, naming both and what each costs', async () => {
      // the error *is* the feature: a runtime decides what the app runs on, so
      // inferring one from what happens to be installed would answer a question
      // about the app with a fact about the builder's laptop
      const { err } = await sigil('package', join(fixtures, 'buildable'), '--out', out);

      expect(err).toContain('--runtime is required');
      expect(err).toContain('--runtime bun');
      expect(err).toContain('--runtime node');
      // and where to say it once, which is the thing a reader wants next
      expect(err).toContain('sigil.json');
      expect(process.exitCode).toBeTruthy();
    }, 60_000);

    it('should refuse without fetching the releases it would have offered', async () => {
      // The picker lists both runtimes' releases off npm and nodejs.org, and it
      // used to fetch them before `select()` found there was nobody to ask -- so
      // a CI job reached two registries, and waited on each timeout when
      // offline, to print the refusal above (SIG-304). The suite's setup already
      // fails any test that reaches the network; this says so where the reason
      // is, and counts the attempts rather than leaving it to that guard.
      const fetched = vi.fn(() => Promise.reject(new Error('offline')));
      vi.stubGlobal('fetch', fetched);

      try {
        const { err } = await sigil('package', join(fixtures, 'buildable'), '--out', out);
        expect(err).toContain('--runtime is required');
      } finally {
        vi.unstubAllGlobals();
      }

      expect(fetched).not.toHaveBeenCalled();
    }, 60_000);

    it('should say when the runtime came from the file, and only then', async () => {
      // Asked twice as "why doesn't it prompt me?", both times because a
      // `sigil.json` was deciding this silently. A flag is the caller's own
      // immediate act and needs no echo; an answered prompt is on screen
      // already. The file is the one source that was invisible.
      const app = tempDir('sigil-pkg-app-');

      copyFixture(join(fixtures, 'buildable'), app);
      writeFileSync(
        join(app, 'sigil.json'),
        `${JSON.stringify({ package: { runtime: 'bun' } }, undefined, 2)}\n`,
        'utf-8'
      );

      // a target Bun cannot build, so the run refuses in the pre-flight and
      // this needs no compiler and no download
      const declared = await sigil(
        app ? 'package' : 'package',
        app,
        '--out',
        out,
        '--target',
        'windows-arm64'
      );

      expect(declared.err).toContain(`Using bun from ${CONFIG_FILE}`);
      expect(declared.err).toContain('--runtime');

      // and nothing is said when the flag supplied it
      const flagged = await sigil(
        'package',
        app,
        '--out',
        out,
        '--runtime',
        'bun',
        '--target',
        'windows-arm64'
      );

      expect(flagged.err).not.toContain('Using bun from');
    }, 60_000);

    it('should refuse a spelling the config invented', async () => {
      const app = tempDir('sigil-pkg-app-');

      copyFixture(join(fixtures, 'buildable'), app);
      writeFileSync(
        join(app, 'sigil.json'),
        `${JSON.stringify({ package: { runtime: 'deno' } }, undefined, 2)}\n`,
        'utf-8'
      );

      // refused by the config reader's own `choices`, which is the same
      // vocabulary `--runtime` carries -- so the flag and the file cannot come
      // to mean two different things
      const { err } = await sigil('package', app, '--out', out);

      expect(err).toContain('deno');
      expect(process.exitCode).toBeTruthy();
    }, 60_000);

    it('should take the runtime from sigil.json, and let the flag beat it', async () => {
      const app = tempDir('sigil-pkg-app-');

      copyFixture(join(fixtures, 'buildable'), app);
      writeFileSync(
        join(app, 'sigil.json'),
        `${JSON.stringify({ package: { runtime: 'node' } }, undefined, 2)}\n`,
        'utf-8'
      );

      // Asserted through the **pre-flight**, which is what makes it cheap
      // enough to always run: no compiler, no `node_modules`, no 138 MB of
      // output. The message names which runtime the chooser picked, which is
      // the thing under test.
      //
      // The target has to be one the *node* path refuses on every platform,
      // and a foreign **platform** is not that: this used `linux-arm64`,
      // which is foreign on a Mac and the host on a Linux runner, so the
      // assertion held on the machine it was written on and failed on every
      // ubuntu job. A pinned Node below the `--build-sea` floor is
      // platform-independent -- no Node packages 24 anywhere.
      const declared = await sigil('package', app, '--out', out, '--runtime', 'node@24.22.1');
      expect(declared.err).toMatch(/cannot package itself/);

      // and the file's own `node` is what answers when nothing overrides it,
      // which is the other half: a target Bun cannot build would be refused
      // by the *bun* message if the file had been ignored
      const fromFile = await sigil('package', app, '--out', out, '--target', 'windows-arm64');
      expect(fromFile.err).not.toContain('Bun cannot build');
    }, 120_000);
  });

  describe('which executable compiles', () => {
    /**
     * A `PATH` whose first entry holds a stub `node`.
     *
     * Prepended rather than replacing `PATH`, which is what makes the test
     * reach the compile step at all: `assertToolchain()` locates `codesign` for
     * a darwin target, so an emptied `PATH` would refuse before any of this --
     * the vacuity `compile.test.ts` records for its own stub.
     *
     * The stub answers `--version` above the `--build-sea` floor so that the
     * check it has to pass passes, and fails loudly for `--build-sea` so that
     * **which binary compiled** is visible in the output. Named through
     * `candidates()` rather than spelled, which is this repository's rule about
     * platform-dependent fixtures.
     */
    let fakebin: string;
    let path: string | undefined;

    beforeEach(() => {
      path = process.env.PATH;
      fakebin = tempDir('sigil-stubnode-');

      const name = [...candidates('node', { path: fakebin })].find((one) =>
        one.startsWith(fakebin)
      );

      expect(name, 'candidates() offered nothing inside the fixture directory').toBeDefined();
      writeExecutable(
        name as string,
        '#!/bin/sh\ncase "$1" in\n  --version) echo v99.0.0 ;;\n  --build-sea=*) echo STUB-NODE-RAN >&2; exit 1 ;;\n  *) exit 1 ;;\nesac\n'
      );
      process.env.PATH = `${fakebin}${delimiter}${path ?? ''}`;
    });

    afterEach(() => {
      process.env.PATH = path;
    });

    it.skipIf(process.platform === 'win32')(
      'should compile with the node it checked, not with the one running sigil',
      async () => {
        const { err } = await sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          out,
          '--runtime',
          'node',
          '--target',
          label(hostTarget())
        );

        // the marker only the stub can print, and the whole of the assertion:
        // `resolveExec()` answered `undefined` for a bare runtime, whose
        // fallback is `process.execPath`, so the node whose `--version` passed
        // the check was not the node handed `--build-sea`. Measured as a wrong
        // `Node 25.5 or newer is needed` on a sigil older than the `PATH` node,
        // and as an unnecessary download the other way round.
        //
        // It needs no `hasBuildSea` guard, which is the other thing the stub
        // buys: what this machine's own node can do no longer decides whether
        // the claim is reachable.
        expect(err).toContain('STUB-NODE-RAN');
        expect(process.exitCode).toBeTruthy();
      },
      120_000
    );

    it.skipIf(process.platform === 'win32')(
      'should refuse a node binary of an app that inlines a package that cannot be, before compiling',
      async () => {
        // SIG-1090. @ttylabs/pty reaches node-pty through createRequire() under Node,
        // and a single executable's require resolves builtins and nothing else: the
        // binary was written, reported, and failed on its first spawn(). The stub is
        // what says the refusal came before the compile -- it fails loudly if it runs
        const app = linkedFixture(join(fixtures, 'pty-app'), 'sigil-pkg-pty-', ['sigil', 'pty']);
        const { err } = await sigil(
          'package',
          app,
          '--out',
          out,
          '--runtime',
          'node',
          '--target',
          label(hostTarget())
        );

        expect(err).toContain('Cannot package @ttylabs/pty into a node binary');
        expect(err).toContain('Package with --runtime bun');
        expect(err).toContain('--external @ttylabs/pty');
        expect(err).not.toContain('STUB-NODE-RAN');
        expect(process.exitCode).toBeTruthy();
        expect(readdirSync(out)).toEqual([]);
      },
      120_000
    );

    it.skipIf(process.platform === 'win32')(
      'should not print as it was printed what a too-old node said its version is',
      async () => {
        // the version is whatever the `node` on `PATH` printed, and it is quoted
        // in the refusal when no newer one can be fetched (SIG-510)
        const name = [...candidates('node', { path: fakebin })].find((one) =>
          one.startsWith(fakebin)
        );
        writeExecutable(
          name as string,
          "#!/bin/sh\nprintf 'v1.0.0\\033]0;PWNED\\007\\nforged: error: forged\\n'\n"
        );
        vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));

        let err: string;
        try {
          ({ err } = await sigil(
            'package',
            join(fixtures, 'buildable'),
            '--out',
            out,
            '--runtime',
            'node',
            '--target',
            label(hostTarget())
          ));
        } finally {
          vi.unstubAllGlobals();
        }

        expect(err).toContain('in a version that can package itself -- this is 1.0.0\\x1B]0;PWNED');
        expect(err).toContain('\\x0Aforged: error: forged');
        expect(err).not.toContain(String.fromCharCode(0x1b));
        expect(err.split('\n').some((line) => line.startsWith('forged: error'))).toBe(false);
        expect(process.exitCode).toBeTruthy();
      },
      120_000
    );
  });

  describe.skipIf(process.platform === 'win32')('a bun on PATH that is not a release', () => {
    it('should be what the picker\'s bare "bun" row builds with, and nothing is downloaded', async () => {
      // SIG-553: the picker offers a canary on `PATH` as the row `bun`, and that
      // value goes through `parseSpec()` and `resolveExec()` -- which is the path
      // `--runtime bun` takes. A canary is not a release, so a spec naming one is
      // refused; the bare name has to reach the executable instead of a registry
      const dir = tempDir('sigil-canary-');
      const ran = join(dir, 'ran');
      const downloads: string[] = [];

      writeExecutable(
        join(dir, 'bun'),
        `#!/bin/sh\n[ "$1" = "--version" ] && { echo '1.5.1-canary.5+abc'; exit 0; }\n[ "$1" = "--revision" ] && { echo '1.5.1-canary.5+abc'; exit 0; }\nif [ "$1" = "build" ]; then\n  echo ran > '${ran}'\n  for a in "$@"; do [ "$prev" = "--outfile" ] && out="$a"; prev="$a"; done\n  echo PLACEHOLDER > "$out"; exit 0\nfi\nexit 1\n`
      );
      vi.stubGlobal('fetch', (url: string) => {
        downloads.push(String(url));
        return Promise.reject(new Error('offline'));
      });

      expect(parseSpec('bun')).toEqual({ runtime: 'bun' });
      expect(() => parseSpec('bun@1.5.1-canary.5+abc')).toThrow(/is not a version/);

      await withBun(dir, () =>
        sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          out,
          '--runtime',
          parseSpec('bun').runtime,
          '--target',
          label(hostTarget())
        )
      );

      // the stand-in cannot sign what it writes on macOS, so the run may fail
      // late; what is asked is which executable was used and whether anything
      // was fetched
      expect(existsSync(ran)).toBe(true);
      expect(downloads).toEqual([]);
    }, 60_000);
  });

  describe.skipIf(process.platform === 'win32')('a path a file system error names', () => {
    // `ENOTDIR` and `ENOENT` quote the path they failed on, `main()` prints an
    // error as it stands, and the path is the caller's (SIG-510)
    const hostile = '\u001b]0;PWNED\u0007\nforged: error: forged';

    function expectInert(err: string): void {
      expect(err).toContain('\\x1B]0;PWNED\\x07');
      expect(err).not.toContain(String.fromCharCode(0x1b));
      expect(err).not.toContain(String.fromCharCode(0x07));
      expect(err.split('\n').some((line) => line.startsWith('forged: error'))).toBe(false);
      expect(process.exitCode).toBeTruthy();
    }

    afterEach(() => {
      seams.cacheRoot = undefined;
      seams.removing = undefined;
    });

    it('should escape the runtime cache it could not make, for the executable', async () => {
      // a version nothing on this machine has, so `resolve()` goes to the cache
      // and `download()` makes its directory before it reaches for the network.
      // `bun@1.2.0` is the version that does not do this on a developer's
      // machine: it is in Bun's own download cache, which `local()` reads, so it
      // is resolved without the sigil cache being touched at all
      const file = join(out, `cache-${hostile}`);
      writeFileSync(file, 'not a directory');
      seams.cacheRoot = file;
      // nothing here may reach a registry; `withBun()` puts it back
      vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));

      const { err } = await withBun(stubBun(), () =>
        sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          join(out, 'bins'),
          '--runtime',
          'bun@9.8.7',
          '--target',
          label(hostTarget())
        )
      );

      expect(err).toContain('ENOTDIR');
      expectInert(err);
    }, 60_000);

    it('should escape the runtime cache it could not make, for another platform', async () => {
      // the `bun` is on `PATH`, so `exec` needs no cache, and the target is not
      // this machine's, so the runtime to embed is fetched into one
      const file = join(out, `cache-${hostile}`);
      writeFileSync(file, 'not a directory');
      seams.cacheRoot = file;
      // nothing here may reach a registry; `withBun()` puts it back
      vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));

      const { err } = await withBun(stubBun(), () =>
        sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          join(out, 'bins'),
          '--runtime',
          'bun',
          '--target',
          label(CROSS[0] as Target)
        )
      );

      expect(err).toContain('ENOTDIR');
      expectInert(err);
    }, 60_000);

    it('should escape the output directory it could not empty', async () => {
      // `ENOTEMPTY` from a real `rmdir`, whoever runs this -- see `seams`
      const dirty = join(out, `bins-${hostile}`);
      mkdirSync(dirty);
      writeFileSync(join(dirty, 'stale'), 'left by a previous build');
      seams.removing = resolve(dirty);

      const { err } = await withBun(stubBun(), () =>
        sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          dirty,
          '--runtime',
          'bun',
          '--target',
          label(hostTarget())
        )
      );

      expect(err).toContain('ENOTEMPTY');
      expectInert(err);
    }, 60_000);

    it('should escape the output directory it could not make', async () => {
      const file = join(out, `file-${hostile}`);
      writeFileSync(file, 'not a directory');

      const { err } = await withBun(stubBun(), () =>
        sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          join(file, 'o'),
          '--runtime',
          'bun',
          '--target',
          label(hostTarget())
        )
      );

      expectInert(err);
    }, 60_000);

    it('should escape the scratch directory it could not make, after the binaries before it', async () => {
      const tmp = process.env.TMPDIR;
      process.env.TMPDIR = join(out, `no-such-${hostile}`);

      try {
        const { err } = await withBun(stubBun(), () =>
          sigil(
            'package',
            join(fixtures, 'buildable'),
            '--out',
            join(out, 'bins'),
            '--runtime',
            'bun',
            '--target',
            label(hostTarget())
          )
        );

        expect(err).toContain('Could not package');
        expectInert(err);
      } finally {
        // an unset variable is put back unset: assigning it `undefined` makes the
        // string `'undefined'`, which is a directory nobody has
        if (tmp === undefined) {
          delete process.env.TMPDIR;
        } else {
          process.env.TMPDIR = tmp;
        }
      }
    }, 60_000);
  });

  describe('the bundle it embeds', () => {
    it.skipIf(!hasBuildSea)(
      'should embed one flat CommonJS file, for the node runtime',
      async () => {
        // The claim with teeth. A Node single executable runs its embedded main as
        // CommonJS and cannot `import()` at all, so this form has to be one file,
        // free of top-level await, and still able to reach its commands.
        //
        // Asserted through the **binary** now rather than through the staged
        // bundle, because the staging directory no longer survives the run: a
        // hash per output meant one directory per distinct `--out`, so they
        // accumulated -- 51 of them in this very fixture before anybody looked.
        const { err } = await sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          out,
          '--runtime',
          'node',
          '--target',
          label(hostTarget())
        );

        // Skipped rather than branched on an old host, and the branch is what
        // was wrong: it asserted a refusal or a fetch, and on a Node 24 machine
        // with a cached Node 26 the command simply **worked** -- correct
        // behaviour, and a third outcome the branch did not allow for. On CI it
        // would download ~50 MB instead, which makes a unit test a network test.
        //
        // Where the host can build a SEA there is nothing to fetch and nothing
        // to skip, so this is deterministic on exactly the jobs that run it.
        expect(err).not.toMatch(/^Error:/m);
        expect(process.exitCode).toBeFalsy();

        // the output directory holds binaries and nothing else, which is the whole
        // of why the bundle moved out of it
        expect(readdirSync(out)).toEqual([BINARY]);

        const binary = join(out, BINARY);
        const help = spawnSync(binary, ['--help'], { encoding: 'utf-8' });
        expect(help.status, help.stderr).toBe(0);
        expect(help.stdout).toContain('Usage:');

        // and a command, which is the half that proves the inlined `import()`
        // still resolves -- a flattened bundle whose commands cannot be reached
        // would answer `--help` perfectly well
        const cmd = spawnSync(binary, ['greet', 'Ada'], { encoding: 'utf-8' });
        expect(cmd.status, cmd.stderr).toBe(0);
        expect(cmd.stdout).toBe('hello Ada\n');
      },
      120_000
    );

    // Skipped without Bun rather than branched on it, for the reason the test
    // above gives, and this one was the branch that test's comment describes.
    // It asserted a refusal from when a missing Bun was one -- and once `sigil
    // package` learned to fetch a runtime, the branch downloaded 85 MB of Bun,
    // compiled a binary from it, and passed because `Fetching bun ...` matches
    // `/bun/`, never looking at the output directory. CI installs no Bun, so
    // every Test job did that, for 8 to 30 seconds, and the runner it starved
    // is where the suite's timeouts came from (SIG-303)
    it.skipIf(!hasBun)(
      'should leave only binaries in the output directory',
      async () => {
        removeOutWhenDone();
        // the other half of the same claim, and the user-visible reason the bundle
        // moved: `sigil package` defaulted to `dist/` beside `sigil build`, and
        // `clean()` empties whichever directory it is given -- so each command
        // deleted the other's output, measured in both orders
        //
        // A stale file is put there first, because the clean now waits for the
        // bundle's graph (SIG-350) and this is the test that says it still runs
        writeFileSync(join(out, 'stale.txt'), 'stale\n');

        await sigil('package', join(fixtures, 'buildable'), '--out', out, '--runtime', 'bun');

        expect(readdirSync(out)).toEqual([BINARY]);
        expect(existsSync(join(out, 'buildable.mjs'))).toBe(false);
        expect(existsSync(join(out, 'chunks'))).toBe(false);
      },
      120_000
    );
  });

  // SIG-350: a module only the bundle reads -- here `vendor/lib.mjs`, imported
  // by the entry -- is in nothing the clean guard can name before the bundle,
  // so `--out vendor` emptied it. The clean now waits for the graph. Whichever
  // runtime this host can compile with without fetching one, for the reason
  // the tests above skip rather than branch
  describe.each([
    ['bun', hasBun, ['--runtime', 'bun']],
    ['node', hasBuildSea, ['--runtime', 'node', '--target', label(hostTarget())]],
  ] as const)('a module only the bundle reads, packaged with %s', (_, available, runtime) => {
    it.skipIf(!available)(
      '--out vendor emptied it and then failed, and is refused with the module named',
      async () => {
        const app = join(tempDir('sigil-pkg-into-src-'), 'vapp');
        const lib = "export const t = 'vendored';\n";
        mkdirSync(join(app, 'node_modules', '@ttylabs'), { recursive: true });
        symlinkSync(
          resolve(fixtures, '..', '..', '..', 'sigil'),
          join(app, 'node_modules', '@ttylabs', 'sigil'),
          'junction'
        );
        mkdirSync(join(app, 'src'));
        mkdirSync(join(app, 'vendor'));
        writeFileSync(
          join(app, 'package.json'),
          JSON.stringify({ dependencies: { '@ttylabs/sigil': '*' }, name: 'vapp', type: 'module' })
        );
        writeFileSync(
          join(app, 'src', 'index.mjs'),
          "import { t } from '../vendor/lib.mjs';\nexport default { name: 'x', run() { console.log(t); } };\n"
        );
        writeFileSync(join(app, 'vendor', 'lib.mjs'), lib);

        const { err } = await sigil('package', app, '--out', 'vendor', ...runtime);

        expect(err).toContain(
          `Refusing to empty ${displayPath(join(app, 'vendor'))}, which holds ${displayPath(join('vendor', 'lib.mjs'))}, a module the app is built from`
        );
        expect(process.exitCode).toBeTruthy();
        expect(readFileSync(join(app, 'vendor', 'lib.mjs'), 'utf-8')).toBe(lib);
      },
      120_000
    );
  });

  // the shaker leaves out the directory a bundle is written to, and `package`
  // writes its bundle to a staging directory -- so `--out dist` after a
  // `sigil build` into `dist` read that build's bundle as class evidence and
  // kept 52 rules where 25 are named. `width: 75%` is `w-3/4`, one of the rules
  // that bundle's text admits and the app's own source does not
  describe.each([
    ['bun', hasBun, ['--runtime', 'bun']],
    ['node', hasBuildSea, ['--runtime', 'node', '--target', label(hostTarget())]],
  ] as const)('a package after a build into its out, with %s', (_, available, runtime) => {
    it.skipIf(!available)(
      'should not read the build it is about to replace as evidence for a class',
      async () => {
        const app = join(tempDir('sigil-pkg-into-src-'), 'styled');
        copyFixture(join(fixtures, 'styled'), app);
        mkdirSync(join(app, 'node_modules', '@ttylabs'), { recursive: true });
        symlinkSync(
          resolve(fixtures, '..', '..', '..', 'sigil'),
          join(app, 'node_modules', '@ttylabs', 'sigil'),
          'junction'
        );

        await sigil('build', app);
        expect(process.exitCode).toBeFalsy();
        const { err } = await sigil('package', app, '--out', 'dist', ...runtime);

        expect(err).not.toMatch(/^Error:/m);
        const binary = readFileSync(
          join(app, 'dist', binaryName('styled', hostTarget())),
          'latin1'
        );
        // a boolean rather than `not.toContain()`, which prints its subject on
        // failure -- and the subject is an 89 MB binary
        expect(binary.includes('width: 75%')).toBe(false);
      },
      120_000
    );
  });

  describe('what it refuses before building anything', () => {
    it('should write nothing when a target cannot be built', async () => {
      // the rule `--bin` beside a routed directory already follows: a failure
      // the build can see coming is a build error. Asserted as the *absence of
      // output*, because a refusal that arrives after the bundle is a refusal
      // that charged for a type-check and a bundle first
      await removeTempDir(out);

      const { err } = await sigil(
        'package',
        join(fixtures, 'buildable'),
        '--out',
        out,
        '--runtime',
        'bun',
        '--target',
        'windows-arm64'
      );

      expect(err).toContain('Bun cannot build windows-arm64');
      expect(existsSync(out)).toBe(false);
      expect(process.exitCode).toBeTruthy();
    }, 60_000);

    it('should refuse an app that declared it is not self-contained', async () => {
      // Found by packaging this toolchain, which declares three externals --
      // two of them native bindings nothing can inline. An external means
      // "this must be installed where the app runs" and a binary means
      // "nothing has to be installed", so the two cannot both be true.
      //
      // It is a refusal rather than a warning because of what Node did with
      // it: a 138 MB binary, reported successfully, that died on the first
      // thing anybody typed with `No such built-in module`. That is the
      // build-reported-success-executable-dies class three other gates in this
      // package already exist for.
      await removeTempDir(out);

      const { err } = await sigil(
        'package',
        join(fixtures, 'buildable'),
        '--out',
        out,
        '--runtime',
        'bun',
        '--external',
        'some-native-package'
      );

      expect(err).toContain('Cannot package an app with external packages');
      expect(err).toContain('some-native-package');
      // and it says what to do instead, which is the half a refusal owes
      expect(err).toContain('sigil build');
      // before the bundle, like every other pre-flight here
      expect(existsSync(out)).toBe(false);
      expect(process.exitCode).toBeTruthy();
    }, 60_000);

    it('should refuse an app that declared one in sigil.json', async () => {
      // the flag and the file reach the same check, because `build.external`
      // is where an app with a native dependency actually says so
      const app = tempDir('sigil-pkg-app-');

      copyFixture(join(fixtures, 'buildable'), app);
      writeFileSync(
        join(app, 'sigil.json'),
        `${JSON.stringify(
          { build: { external: ['oxc-parser'] }, package: { runtime: 'bun' } },
          undefined,
          2
        )}\n`,
        'utf-8'
      );

      const { err } = await sigil('package', app, '--out', out);

      expect(err).toContain('Cannot package an app with external packages');
      expect(err).toContain('oxc-parser');
    }, 60_000);

    it('should refuse a signing identity nothing could use, before building', async () => {
      // `codesign` is macOS's, so an identity with no darwin target is a
      // request that cannot be honoured -- and it used to be accepted and
      // dropped in silence, which is the half that matters
      await removeTempDir(out);

      const { err } = await sigil(
        'package',
        join(fixtures, 'buildable'),
        '--out',
        out,
        '--runtime',
        'bun',
        '--target',
        'linux-x64',
        '--sign',
        'Developer ID Application: Example (TEAM123)'
      );

      expect(err).toContain('--sign names a codesigning identity');
      expect(err).toContain('linux-x64');
      expect(existsSync(out)).toBe(false);
      expect(process.exitCode).toBeTruthy();
    }, 60_000);

    it('should not refuse over a missing runtime, but fetch one', async () => {
      // This asserted the opposite, and the opposite was reported as a bug
      // twice: `bun is not installed` is an error about the machine for an
      // instruction that was about the app. Sigil can fetch a runtime, so a
      // missing one is a thing to resolve.
      //
      // Asserted without a download, which is what makes it a test rather than
      // a network call: `PATH` is emptied, so the old check would fire, and the
      // target is one Bun has no runtime for at all -- so the run still refuses,
      // for a reason that is about the target rather than about `PATH`.
      const path = process.env.PATH;
      await removeTempDir(out);

      try {
        process.env.PATH = '';

        const { err } = await sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          out,
          '--runtime',
          'bun',
          '--target',
          'windows-arm64'
        );

        expect(err).not.toContain('bun is not installed');
        expect(err).toContain('Bun cannot build windows-arm64');
        expect(existsSync(out)).toBe(false);
      } finally {
        process.env.PATH = path;
      }
    }, 60_000);

    it.skipIf(process.platform === 'win32')(
      "should refuse a cross target's runtime that is not what npm publishes for it, and ship nothing",
      async () => {
        // SIG-442: `bun build --compile --target=bun-<other>` fetches that
        // platform's runtime itself and embeds it unchecked, so sigil fetches it
        // first, checks it against npm's integrity, and hands it over. Here npm
        // vouches for one archive and the origin serves another
        const calls = serveRuntimes({ lying: true });
        const [other] = CROSS;

        await removeTempDir(out);

        const { err } = await withBun(stubBun(), () =>
          sigil(
            'package',
            join(fixtures, 'buildable'),
            '--out',
            out,
            '--runtime',
            'bun',
            '--target',
            label(other!)
          )
        );

        expect(err).toContain('Refusing bun');
        expect(err).toContain('Nothing was extracted or run');
        expect(calls[0]).toMatch(/^https:\/\/registry\.npmjs\.org\/@oven%2fbun-/);
        expect(existsSync(out)).toBe(false);
        expect(process.exitCode).toBeTruthy();
      },
      60_000
    );

    it('should refuse an empty signing identity before building', async () => {
      // `--sign=` is how a value gets deliberately emptied, and it used to pass
      // all three checks that read an identity -- reaching `codesign` as
      // `: no identity found` after the bundle and an 85 MB compile had run
      await removeTempDir(out);

      const { err } = await sigil(
        'package',
        join(fixtures, 'buildable'),
        '--out',
        out,
        '--runtime',
        'bun',
        '--target',
        'darwin-arm64',
        '--sign='
      );

      expect(err).toContain('empty identity');
      expect(existsSync(out)).toBe(false);
      expect(process.exitCode).toBeTruthy();
    }, 60_000);

    it('should refuse an --out that holds the app itself', async () => {
      // the same refusal and the same message `build` carries, because it is
      // the same function: an `--out` that is the app root is the one way a
      // mistyped path turns a build into data loss
      const { err } = await sigil(
        'package',
        join(fixtures, 'buildable'),
        '--out',
        join(fixtures, 'buildable'),
        '--runtime',
        'bun'
      );

      expect(err).toContain('holds the app itself');
      expect(process.exitCode).toBeTruthy();
    }, 60_000);

    it('should refuse a --no-clean package into the app root whose binary would write over what the build reads', async () => {
      // the escape hatch stays open at the root, so what is refused there is a
      // binary landing on a file the build reads. A binary called
      // `package.json` is the one that lands on a read on every platform: the
      // target is pinned to Linux, which adds no `.exe`
      const app = join(tempDir('sigil-pkg-into-src-'), 'buildable');
      copyFixture(join(fixtures, 'buildable'), app);
      const manifest = readFileSync(join(app, 'package.json'), 'utf-8');

      const { err } = await sigil(
        'package',
        app,
        '--out',
        '.',
        '--no-clean',
        '--name',
        'package.json',
        '--runtime',
        'bun',
        '--target',
        'linux-x64'
      );

      expect(err).toContain(
        `Refusing to write over ${displayPath(join(app, 'package.json'))}, which is package.json`
      );
      expect(process.exitCode).toBeTruthy();
      expect(readFileSync(join(app, 'package.json'), 'utf-8')).toBe(manifest);
    }, 60_000);

    // SIG-350: the guard refused only an `--out` at or above the app, so
    // `--out src` passed it and `clean()` removed the source before the bundle
    // failed on the entry. A copy of the fixture, so a regression removes the
    // copy's source rather than the fixture's
    describe.each([
      [
        '--out src',
        'empty',
        'deleted the app source and then failed, and is refused before anything is removed',
        (app: string) => sigil('package', app, '--out', 'src', '--runtime', 'bun'),
      ],
      [
        '--out src --no-clean',
        'build into',
        'wrote the binary into the source directory, and is refused before anything is written',
        (app: string) => sigil('package', app, '--out', 'src', '--no-clean', '--runtime', 'bun'),
      ],
      [
        'a package.out of src in sigil.json',
        'empty',
        'deleted the app source and then failed, and is refused before anything is removed',
        (app: string) => {
          writeFileSync(
            join(app, CONFIG_FILE),
            `${JSON.stringify({ package: { out: 'src', runtime: 'bun' } })}\n`
          );
          return sigil('package', app);
        },
      ],
    ])('%s', (_, verb, defect, pack) => {
      it(
        defect,
        async () => {
          const app = join(tempDir('sigil-pkg-into-src-'), 'buildable');
          copyFixture(join(fixtures, 'buildable'), app);
          const sources = [
            join(app, 'src', 'index.ts'),
            join(app, 'src', 'commands', 'greet.ts'),
            join(app, 'src', 'commands', 'db', 'migrate.js'),
          ];

          const { err } = await pack(app);

          expect(err).toContain(
            `Refusing to ${verb} ${displayPath(join(app, 'src'))}, which holds ${displayPath(join('src', 'index.ts'))}`
          );
          expect(err).not.toContain('Module not found');
          expect(process.exitCode).toBeTruthy();
          for (const file of sources) {
            expect(existsSync(file), file).toBe(true);
          }
        },
        60_000
      );
    });
  });

  describe('the binary', () => {
    // SIG-1367. `sigil package` bundles the app itself, so it settles a feature exactly as `sigil
    // build` does -- the file, the flag over it name by name, and the same checks -- and the binary
    // does not carry a command a feature settled off gates. The fixture has `secret`, a routed
    // command behind `zqBeta`, and a marker in its module that only that module prints
    describe('features the package settles', () => {
      const MARKER = 'SETTLED_OFF_MODULE_MARKER';
      const settleFixture = join(fixtures, 'discover', 'settled-feature');
      const NAME = binaryName('settled-feature', hostTarget());

      /**
       * What a packaged binary says when asked, with the list variable the schema's name makes.
       * Each package goes to a directory of its own, which this never removes: a directory holding
       * an executable a test ran is not one `rmSync()` can count on on Windows (SIG-1086).
       */
      const ask = (dir: string, argv: string[], features = '') =>
        spawnSync(join(dir, NAME), argv, {
          cwd: tempDir('sigil-pkg-settled-cwd-'),
          encoding: 'utf-8',
          env: { ...process.env, SETTLEAPP_FEATURES: features },
        });

      /** Packages the fixture with `sigil.json` holding `features` and the rest of argv after it. */
      async function settle(
        runtime: string[],
        features: Record<string, boolean> | undefined,
        ...rest: string[]
      ) {
        // the first line of every test here that compiles: nothing below may reach a real cache
        vi.stubEnv('XDG_CACHE_HOME', tempDir('sigil-pkg-settled-xdg-'));
        vi.stubEnv('BUN_INSTALL_CACHE_DIR', tempDir('sigil-pkg-settled-bun-'));
        expect(process.env.XDG_CACHE_HOME?.startsWith(tmpdir())).toBe(true);
        expect(process.env.BUN_INSTALL_CACHE_DIR?.startsWith(tmpdir())).toBe(true);

        const app = linkedFixture(settleFixture, 'sigil-pkg-settled-');
        if (features) {
          writeFileSync(join(app, CONFIG_FILE), JSON.stringify({ features }));
        }

        const dir = tempDir('sigil-pkg-settled-out-');
        const said = await sigil('package', app, '--out', dir, ...runtime, ...rest);

        expect(process.exitCode, said.err).toBeFalsy();

        return { ...said, dir, binary: readFileSync(join(dir, NAME), 'latin1') };
      }

      const node = ['--runtime', 'node', '--target', label(hostTarget())];

      afterEach(() => {
        vi.unstubAllEnvs();
      });

      it.skipIf(!hasBuildSea)(
        'should leave a settled-off routed module out of a CommonJS binary, which a plain package keeps',
        async () => {
          const kept = await settle(node, undefined);

          expect(kept.binary.includes(MARKER)).toBe(true);
          expect(ask(kept.dir, ['secret'], 'zqBeta').stdout).toContain('secret ran');

          const left = await settle(node, { zqBeta: false });

          expect(left.err).toContain('Settled zqBeta off, leaving out 1 command.');
          expect(left.binary.includes(MARKER)).toBe(false);
          // the environment cannot turn it back on, and the command is not there to be named
          const ran = ask(left.dir, ['secret'], 'zqBeta');

          expect(ran.stderr).toContain('Unexpected argument "secret"');
          expect(ran.stdout).toBe('');
          // and what is left still runs
          expect(ask(left.dir, ['open']).stdout).toContain('open ran');
        },
        240_000
      );

      it.skipIf(!hasBun)(
        'should leave a settled-off routed module out of an ESM binary, which a plain package keeps',
        async () => {
          const bun = ['--runtime', 'bun'];
          const kept = await settle(bun, undefined);

          expect(kept.binary.includes(MARKER)).toBe(true);

          const left = await settle(bun, { zqBeta: false });

          expect(left.binary.includes(MARKER)).toBe(false);
          expect(ask(left.dir, ['secret'], 'zqBeta').stderr).toContain(
            'Unexpected argument "secret"'
          );
          // the define reaches this path too: a module reads the settled answer, not the variable's
          expect(ask(left.dir, ['open'], 'zqBeta').stdout).toContain('beta=false');
        },
        240_000
      );

      it.skipIf(!hasBuildSea)(
        'should let --features beat the file, name by name, and the environment lose to both',
        async () => {
          // the file keeps `secret`; the flag takes it out and puts the option's feature on
          const { binary, dir } = await settle(
            node,
            { zqBeta: true, zqTurbo: false },
            '--features',
            '-zqBeta,zqTurbo'
          );

          expect(binary.includes(MARKER)).toBe(false);
          expect(ask(dir, ['secret'], 'zqBeta').stderr).toContain('Unexpected argument "secret"');
          // settled on by the flag over a file that said off: the module reads its own answer
          expect(ask(dir, ['open'], '-zqTurbo').stdout).toContain('turboFeature=true');
        },
        240_000
      );

      it.skipIf(!hasBuildSea)(
        'should answer a feature settled on though the environment says off',
        async () => {
          const { dir } = await settle(node, { zqBeta: true, zqTurbo: true });

          expect(ask(dir, ['secret'], '-zqBeta').stdout).toContain('secret ran');
          // and what a module reads back is the define's answer, which the environment cannot move
          expect(ask(dir, ['open'], '-zqTurbo').stdout).toContain('turboFeature=true');
        },
        240_000
      );

      it('should refuse a settled name the schema does not declare, and package nothing', async () => {
        const app = linkedFixture(settleFixture, 'sigil-pkg-settled-bad-');

        const { err } = await sigil(
          'package',
          app,
          '--out',
          out,
          ...node,
          '--features',
          'zqMissing'
        );

        expect(process.exitCode).toBe(1);
        expect(err).toContain('--features settles "zqMissing"');
        expect(existsSync(out) ? readdirSync(out) : []).toStrictEqual([]);
      });
    });

    // SIG-1368. The binary is made from the bundle the build writes, so a feature settled off is
    // folded out of it by the same two transforms: its name is in no byte of the binary, nor is the
    // module a settled-off command routes to nor the implementation imported behind a read of it.
    // Both module systems, because a CommonJS binary is bundled by a second path
    describe('features the package folds out of the code', () => {
      const NAME = 'zqVioletRelic9';
      const MARKERS = ['VIOLET_INLINE_MARKER', 'VIOLET_MODULE_MARKER', 'VIOLET_HEAVY_MARKER'];
      const foldFixture = join(fixtures, 'discover', 'folded-feature');
      const BINARY = binaryName('folded-feature', hostTarget());

      const ask = (dir: string, argv: string[], features = '') =>
        spawnSync(join(dir, BINARY), argv, {
          cwd: tempDir('sigil-pkg-fold-cwd-'),
          encoding: 'utf-8',
          env: { ...process.env, FOLDAPP_FEATURES: features },
        });

      async function fold(runtime: string[], features: Record<string, boolean> | undefined) {
        // the first line of every test here that compiles: nothing below may reach a real cache
        vi.stubEnv('XDG_CACHE_HOME', tempDir('sigil-pkg-fold-xdg-'));
        vi.stubEnv('BUN_INSTALL_CACHE_DIR', tempDir('sigil-pkg-fold-bun-'));
        expect(process.env.XDG_CACHE_HOME?.startsWith(tmpdir())).toBe(true);
        expect(process.env.BUN_INSTALL_CACHE_DIR?.startsWith(tmpdir())).toBe(true);

        const app = linkedFixture(foldFixture, 'sigil-pkg-fold-');
        if (features) {
          writeFileSync(join(app, CONFIG_FILE), JSON.stringify({ features }));
        }

        const dir = tempDir('sigil-pkg-fold-out-');
        const said = await sigil('package', app, '--out', dir, ...runtime);

        expect(process.exitCode, said.err).toBeFalsy();

        return { dir, binary: readFileSync(join(dir, BINARY), 'latin1') };
      }

      /** What the binary must say, and what it must not hold, for one runtime. */
      async function check(runtime: string[]) {
        const kept = await fold(runtime, undefined);

        // the control: with nothing settled the name and every marker are in the binary
        expect(kept.binary.includes(NAME)).toBe(true);
        for (const marker of MARKERS) {
          expect(kept.binary.includes(marker), marker).toBe(true);
        }

        const left = await fold(runtime, { [NAME]: false });

        expect(left.binary.includes(NAME)).toBe(false);
        for (const marker of MARKERS) {
          expect(left.binary.includes(marker), marker).toBe(false);
        }
        // the environment cannot turn it back on, and what the code reads is what was settled
        expect(ask(left.dir, ['open'], NAME).stdout).toBe(
          'open ran violet=false named=false amber=true cell=false refused=SIGIL_FEATURE_UNKNOWN\n'
        );
        expect(ask(left.dir, ['violet'], NAME).stderr).toContain('Unexpected argument "violet"');
        expect(ask(left.dir, ['inline'], NAME).stderr).toContain('Unexpected argument "inline"');
      }

      afterEach(() => {
        vi.unstubAllEnvs();
      });

      it.skipIf(!hasBuildSea)(
        'should fold a settled-off feature out of a CommonJS binary',
        () => check(['--runtime', 'node', '--target', label(hostTarget())]),
        360_000
      );

      it.skipIf(!hasBun)(
        'should fold a settled-off feature out of an ESM binary',
        () => check(['--runtime', 'bun']),
        360_000
      );
    });

    // SIG-1354. `"compileCache"` is the build's launcher, and a Node single executable embeds one
    // script and cannot import a second -- so `package` writes none, and says it ignored the key
    it.skipIf(!hasBuildSea)(
      'should write no launcher for --runtime node when compileCache is on, and say it ignored it',
      async () => {
        const app = linkedFixture(join(fixtures, 'buildable'), 'sigil-pkg-cache-');
        writeFileSync(join(app, CONFIG_FILE), '{ "compileCache": true }\n');
        const node = ['--runtime', 'node', '--target', label(hostTarget())];

        const { err } = await sigil('package', app, '--out', out, ...node);

        expect(process.exitCode).toBeFalsy();
        expect(err).toContain(
          `${CONFIG_FILE}: warning: "compileCache" is ignored by sigil package`
        );
        expect(err.match(/"compileCache" is ignored/g)).toHaveLength(1);
        expect(err).toContain('1 warning');

        // nothing but the binary, and no launcher inside it: a launcher is a file that imports
        // `buildable.app.mjs`, which a single executable cannot, so it would not start
        expect(readdirSync(out)).toStrictEqual([BINARY]);
        const binary = readFileSync(join(out, BINARY), 'latin1');
        expect(binary.includes(appFile('buildable'))).toBe(false);
        const cmd = spawnSync(join(out, BINARY), ['greet', 'Ada'], { encoding: 'utf-8' });
        expect(cmd.status, cmd.stderr).toBe(0);
        expect(cmd.stdout).toBe('hello Ada\n');

        // and a report that owns the output carries the same warning instead of drawing it
        // into a directory of its own: `out` holds a binary this test ran, which a Windows
        // `rmSync()` may not remove the moment after (SIG-1086)
        const json = await sigil(
          'package',
          app,
          '--out',
          tempDir('sigil-pkg-cache-json-'),
          ...node,
          '--json'
        );
        const body = JSON.parse(json.out) as {
          diagnostics: { message: string; severity: string }[];
        };

        expect(json.err).not.toContain('compileCache');
        expect(body.diagnostics).toStrictEqual([
          expect.objectContaining({
            message: expect.stringContaining('"compileCache" is ignored by sigil package'),
            severity: 'warning',
          }),
        ]);
      },
      180_000
    );

    it.skipIf(!hasBun)(
      'should run, and answer the way the unpackaged app does',
      async () => {
        const { out: stdout } = await sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          out,
          '--runtime',
          'bun'
        );

        // the size table, which is the number nobody guesses right
        expect(stdout).toContain(label(hostTarget()));
        expect(stdout).toMatch(/\d+\.\d MB/);

        const binary = join(out, BINARY);
        expect(existsSync(binary)).toBe(true);

        const help = spawnSync(binary, ['--help'], { encoding: 'utf-8' });
        expect(help.status, help.stderr).toBe(0);
        expect(help.stdout).toContain('Usage:');

        // against a real `sigil build` rather than against a literal or against
        // this run's own intermediate: what is claimed is that packaging changed
        // nothing about what the app says, so the comparison should be with the
        // canonical unpackaged output
        const built = tempDir('sigil-pkg-built-');

        await sigil('build', join(fixtures, 'buildable'), '--out', built);

        const unpackaged = spawnSync(process.execPath, [join(built, 'buildable.mjs'), '--help'], {
          encoding: 'utf-8',
        });

        expect(unpackaged.status, unpackaged.stderr).toBe(0);
        expect(help.stdout).toBe(unpackaged.stdout);

        // and a lazily loaded command, which is the thing a flattened or
        // mis-chunked bundle gets wrong while answering `--help` correctly
        const cmd = spawnSync(binary, ['greet', 'Ada'], { encoding: 'utf-8' });
        expect(cmd.status, cmd.stderr).toBe(0);
        expect(cmd.stdout).toBe('hello Ada\n');
      },
      180_000
    );

    it.skipIf(!hasBun)(
      'should run a child under a pty from a bun binary, with @ttylabs/pty inlined',
      async () => {
        // SIG-1090's other half: the package names only node, because under Bun it
        // uses Bun's own pty and loads nothing -- so the binary takes it inlined, and
        // runs from a directory with no node_modules anywhere near it
        const app = linkedFixture(join(fixtures, 'pty-app'), 'sigil-pkg-pty-bun-', [
          'sigil',
          'pty',
        ]);
        const { err } = await sigil('package', app, '--out', out, '--runtime', 'bun');

        expect(err).not.toMatch(/^Error:/m);
        expect(process.exitCode).toBeFalsy();

        const ran = spawnSync(join(out, binaryName('pty-app', hostTarget())), ['run'], {
          cwd: tempDir('sigil-pkg-pty-cwd-'),
          encoding: 'utf-8',
        });
        expect(ran.stdout, ran.stderr).toBe('{"code":3,"signal":null}\n');
      },
      180_000
    );

    it.skipIf(!hasBuildSea)(
      'should run on the node runtime, signed where the platform needs it',
      async () => {
        const { out: stdout } = await sigil(
          'package',
          join(fixtures, 'buildable'),
          '--out',
          out,
          '--runtime',
          'node'
        );

        const binary = join(out, BINARY);
        expect(existsSync(binary)).toBe(true);

        // the reported size against the file on disk, which is what pins the
        // figure being taken **after** signing. It used to be one object
        // literal with `sizeOf(out)` written before `sign(...)`, and properties
        // evaluate in order -- so every signed Node binary was reported about
        // 0.3 MB light: 138.6 MB printed for a 138.8 MB file.
        // to the printed precision rather than approximately: the defect was
        // 0.28 MB, which a `toBeCloseTo(..., 0)` tolerance of 0.5 waves through.
        //
        // Worth knowing what this can and cannot catch, because it is
        // platform-scoped and the comment above used to imply otherwise. The
        // figure matching the file is true everywhere and asserted everywhere;
        // the **ordering** defect it was written for was a signing one, so only
        // a platform that signs can see it -- reintroduce it on Linux and the
        // bytes are identical either way. On this matrix that is the macOS legs.
        const printed = /(\d+\.\d) MB/.exec(stdout)?.[1];
        expect(printed).toBeDefined();
        expect(printed).toBe((statSync(binary).size / 1048576).toFixed(1));

        // on Apple Silicon this is not a finishing touch: `--build-sea` strips
        // the signature node ships with, and an unsigned binary is killed with
        // SIGKILL before it runs a line -- exit 137, no output. So the
        // assertion that it *runs* is the assertion that it was signed
        if (process.platform === 'darwin') {
          expect(stdout).toContain('ad-hoc');
        }

        const help = spawnSync(binary, ['--help'], { encoding: 'utf-8' });
        expect(help.status, help.stderr).toBe(0);
        expect(help.stdout).toContain('Usage:');

        // against a real `sigil build`, which is the canonical unpackaged
        // output: what is claimed is that wrapping the entry and flattening the
        // chunks changed nothing about what the app says
        const built = tempDir('sigil-pkg-built-');

        await sigil('build', join(fixtures, 'buildable'), '--out', built);

        const unpackaged = spawnSync(process.execPath, [join(built, 'buildable.mjs'), '--help'], {
          encoding: 'utf-8',
        });

        expect(unpackaged.status, unpackaged.stderr).toBe(0);
        expect(help.stdout).toBe(unpackaged.stdout);

        const cmd = spawnSync(binary, ['greet', 'Ada'], { encoding: 'utf-8' });
        expect(cmd.status, cmd.stderr).toBe(0);
        expect(cmd.stdout).toBe('hello Ada\n');
      },
      300_000
    );

    it.skipIf(process.platform === 'win32')(
      'should name a binary after its target only when there is more than one',
      async () => {
        // one target is the ordinary case and `myapp` is what its users type.
        // Several at once is a release, where every one would otherwise be
        // written to the same path and the last would be the only survivor --
        // reported as several binaries, which is the quiet version of this bug
        //
        // Through a stand-in npm and a `bun` that embeds what it is handed: a
        // platform's runtime is fetched and verified first (SIG-442), and no
        // test reaches the network
        serveRuntimes();

        const [one, two] = CROSS as [Target, Target];
        const among = [one, two];
        const bun = stubBun();
        rmSync(join(bun, REVISIONS), { force: true });

        await withBun(bun, () =>
          sigil(
            'package',
            join(fixtures, 'buildable'),
            '--out',
            out,
            '--runtime',
            'bun',
            '--target',
            label(one),
            '--target',
            label(two)
          )
        );

        // the bundler's version is the same for every target, so it is asked
        // once for the run and not once for each
        expect(readFileSync(join(bun, REVISIONS), 'utf-8').trim().split('\n')).toHaveLength(1);

        for (const target of among) {
          expect(existsSync(join(out, outputName('buildable', target, among)))).toBe(true);
        }

        expect(existsSync(join(out, BINARY))).toBe(false);

        // and they really are different files rather than one written twice --
        // each holding the runtime of its own platform, which is what the
        // stand-in `bun` writes
        for (const target of among) {
          expect(readFileSync(join(out, outputName('buildable', target, among)), 'utf-8')).toBe(
            runtimeFor(bunTriple(target))
          );
        }
      },
      60_000
    );

    it.skipIf(!hasBun || label(hostTarget()) !== 'darwin-arm64')(
      'should sign the darwin member of a mixed set and build the rest unsigned',
      async () => {
        removeOutWhenDone();
        // The severe regression round 3 found. Moving the identity refusal down
        // to the per-target compile layer turned a per-SET decision into a
        // per-target one: this invocation built the darwin binary, signed it,
        // refused `linux-x64`, and **deleted the darwin binary** on the way
        // out -- where the commit before produced both correctly.
        //
        // The darwin binary is a real compile, which is what is signed; the
        // other platform's is a stand-in, through the `bun` that embeds what it
        // is handed (SIG-442), so nothing here reaches the network
        serveRuntimes();

        const { out: stdout } = await withBun(stubBun(whichSync('bun')), () =>
          sigil(
            'package',
            join(fixtures, 'buildable'),
            '--out',
            out,
            '--runtime',
            'bun',
            '--target',
            'darwin-arm64',
            '--target',
            'linux-x64',
            '--sign',
            '-'
          )
        );

        expect(existsSync(join(out, 'buildable-darwin-arm64'))).toBe(true);
        expect(existsSync(join(out, 'buildable-linux-x64'))).toBe(true);

        // and the table says which of them was signed, since only one could be
        expect(stdout).toMatch(/buildable-darwin-arm64.*ad-hoc/);
        expect(stdout).toMatch(/buildable-linux-x64\s+linux-x64\s+\S+ MB\s*$/m);
      },
      300_000
    );

    it('should leave a previous release alone when it refuses, under --no-clean', async () => {
      // This is the case that found the bug -- the cleanup removed the failing
      // target's path unconditionally, so a refused rerun destroyed the
      // previous release's binary sitting there under `--no-clean`, whose
      // documented promise is to keep what is already there.
      //
      // What it pins *now* is the pre-flight, not the cleanup, and the
      // distinction is worth stating: once every pre-write failure site moved
      // into the pre-flight over all targets, this invocation stopped reaching
      // the compile loop at all. So this asserts the outer guarantee -- a
      // refusal leaves the directory as it found it -- and the `stamp()` guard
      // inside the loop is defensive against a race, which its own comment
      // says rather than implying a test covers it.
      writeFileSync(join(out, 'buildable-linux-x64'), 'PREVIOUS GOOD RELEASE', 'utf-8');
      writeFileSync(join(out, 'keepme.txt'), 'bystander', 'utf-8');

      // `windows-arm64` is refused by `assertCompilable()` inside the compile
      // function, which is a failure site reached before anything is written
      const { err } = await sigil(
        'package',
        join(fixtures, 'buildable'),
        '--out',
        out,
        '--no-clean',
        '--runtime',
        'bun',
        '--target',
        'linux-x64',
        '--target',
        'windows-arm64'
      );

      expect(err).toContain('Bun cannot build windows-arm64');
      expect(readFileSync(join(out, 'buildable-linux-x64'), 'utf-8')).toBe('PREVIOUS GOOD RELEASE');
      expect(readFileSync(join(out, 'keepme.txt'), 'utf-8')).toBe('bystander');
    }, 120_000);

    it.skipIf(process.platform === 'win32')(
      'should ask the bundler for its revision once even when every target is the host',
      async () => {
        // a Bun below the floor writes a binary that reads .env and runs bunfig.toml's preload
        // from wherever it is run, and takes the flags meant to stop that without complaint
        // (SIG-1387), so the version is needed with nothing to fetch
        serveRuntimes();

        const bun = stubBun();
        rmSync(join(bun, REVISIONS), { force: true });

        await withBun(bun, () =>
          sigil(
            'package',
            join(fixtures, 'buildable'),
            '--out',
            out,
            '--runtime',
            'bun',
            '--target',
            label(hostTarget())
          )
        );

        // the stand-in cannot sign what it writes on macOS, so the run may
        // fail late; what is asked is whether it asked
        expect(readFileSync(join(bun, REVISIONS), 'utf-8').trim().split('\n')).toHaveLength(1);
      },
      60_000
    );

    it.skipIf(process.platform === 'win32')(
      'should refuse a bundler that ignores the opt-outs, before writing anything (SIG-1387)',
      async () => {
        const dir = tempDir('sigil-old-bun-');
        const ran = join(dir, 'ran');

        // 1.3.3 takes --no-compile-autoload-dotenv and honours it, and has no way to refuse a
        // tsconfig.json or a package.json; 1.2.23 takes every flag and honours none
        writeExecutable(
          join(dir, 'bun'),
          `#!/bin/sh\n[ "$1" = "--version" ] && { echo 1.3.3; exit 0; }\n[ "$1" = "--revision" ] && { echo '1.3.3+abc'; exit 0; }\necho ran > '${ran}'\nexit 1\n`
        );

        const { err } = await withBun(dir, () =>
          sigil(
            'package',
            join(fixtures, 'buildable'),
            '--out',
            out,
            '--runtime',
            'bun',
            '--target',
            label(hostTarget())
          )
        );

        expect(err).toContain('is Bun 1.3.3');
        expect(err).toContain('Use 1.3.4 or newer');
        // the compile was never run
        expect(existsSync(ran)).toBe(false);
        expect(existsSync(join(out, BINARY))).toBe(false);
      },
      60_000
    );

    describe.skipIf(process.platform === 'win32')(
      'bytecode, which is asked of every Bun binary',
      () => {
        // the stand-in cannot sign what it writes on macOS, so a host-target run may fail late;
        // what is read is the compile it was asked for, and the notes said before it
        const compiles = (bun: string): string[] =>
          existsSync(join(bun, COMPILES))
            ? readFileSync(join(bun, COMPILES), 'utf-8').trim().split('\n')
            : [];

        it('should compile a host target to bytecode, as an ES module', async () => {
          const bun = recordingBun('9.9.9');

          const { err } = await withBun(bun, () =>
            sigil(
              'package',
              join(fixtures, 'buildable'),
              '--out',
              out,
              '--runtime',
              'bun',
              '--target',
              label(hostTarget())
            )
          );

          // both flags: the entry has a top-level await, which the default format refuses with it
          expect(compiles(bun)).toHaveLength(1);
          expect(compiles(bun)[0]).toMatch(/^build --compile .* --bytecode --format=esm /);
          expect(err).not.toContain('without bytecode');
        }, 60_000);

        it('should compile without it, and say so, when the bundler is older than 1.4.1', async () => {
          const bun = recordingBun('1.3.14');

          const { err } = await withBun(bun, () =>
            sigil(
              'package',
              join(fixtures, 'buildable'),
              '--out',
              out,
              '--runtime',
              'bun',
              '--target',
              label(hostTarget())
            )
          );

          expect(compiles(bun)).toHaveLength(1);
          expect(compiles(bun)[0]).not.toContain('bytecode');
          // not refused: a Bun this old compiled a host target before, and still does
          expect(err).toContain('Compiling without bytecode');
          expect(err).toContain('needs Bun 1.4.1 or newer');
          expect(err).toContain('is 1.3.14');
        }, 60_000);

        it('should hand the script that embeds a runtime the same answer, for every target', async () => {
          serveRuntimes();

          const [one, two] = CROSS as [Target, Target];
          const bun = recordingBun('9.9.9');

          await withBun(bun, () =>
            sigil(
              'package',
              join(fixtures, 'buildable'),
              '--out',
              out,
              '--runtime',
              'bun',
              '--target',
              label(one),
              '--target',
              label(two)
            )
          );

          expect(compiles(bun)).toHaveLength(2);

          for (const line of compiles(bun)) {
            // the script is given the choice as its last argument, and builds the option from it
            expect(line).toMatch(/^--no-install -e /);
            expect(line).toMatch(/ bytecode\s*$/);
            expect(line).toMatch(/bytecode === 'bytecode'/);
          }
        }, 60_000);

        it('should compile a target of another platform to bytecode, for a bundler that has it', async () => {
          serveRuntimes();

          const [one] = CROSS as [Target];
          const bun = recordingBun('1.4.4');

          const { err } = await withBun(bun, () =>
            sigil(
              'package',
              join(fixtures, 'buildable'),
              '--out',
              out,
              '--runtime',
              'bun',
              '--target',
              label(one)
            )
          );

          expect(compiles(bun)).toHaveLength(1);
          expect(compiles(bun)[0]).toMatch(/ bytecode$/);
          expect(err).not.toContain('without bytecode');
        }, 60_000);

        it('should leave bytecode out of an embedding compile for a bundler older than 1.4.1', async () => {
          serveRuntimes();

          const [one] = CROSS as [Target];
          const bun = recordingBun('1.3.14');

          const { err } = await withBun(bun, () =>
            sigil(
              'package',
              join(fixtures, 'buildable'),
              '--out',
              out,
              '--runtime',
              'bun',
              '--target',
              label(one)
            )
          );

          expect(compiles(bun)).toHaveLength(1);
          expect(compiles(bun)[0]).toMatch(/ no-bytecode$/);
          expect(err).toContain('Compiling without bytecode');
        }, 60_000);
      }
    );

    it.skipIf(process.platform === 'win32')(
      'should build one binary per target named once, however often it was named',
      async () => {
        // two spellings of one target would compile twice to one path, the
        // second overwriting the first, and be reported as two binaries
        serveRuntimes();

        const { out: stdout } = await withBun(stubBun(), () =>
          sigil(
            'package',
            join(fixtures, 'buildable'),
            '--out',
            out,
            '--runtime',
            'bun',
            '--target',
            'linux-x64',
            '--target',
            'linux-x64'
          )
        );

        expect(stdout.match(/linux-x64/g)).toHaveLength(1);
        // one target after deduplication, so it keeps the unsuffixed name
        expect(existsSync(join(out, BINARY))).toBe(true);
      },
      60_000
    );
  });

  describe.skipIf(process.platform === 'win32')(
    'what the utility shake says about an app (SIG-645, SIG-655)',
    () => {
      // the same fixtures `sigil build` is tested with, through the same
      // functions: 513 unbalanced `(` inside strings is past the shake's ceiling
      // by the naive count and is nothing the parser is ever given, so nothing
      // here can segfault `oxc-parser` (SIG-639). A stub `node` answers
      // `--version` and fails `--build-sea`, which is after the note and means
      // no compiler is needed -- the shape of `should compile with the node it
      // checked`, and skipped on Windows for the same reason: a shell script
      const deep = `export const a = [${Array.from({ length: 513 }, () => `':('`).join(', ')}];\n`;
      let fakebin: string;
      let path: string | undefined;

      beforeEach(() => {
        path = process.env.PATH;
        fakebin = tempDir('sigil-stubnode-deep-');

        const name = [...candidates('node', { path: fakebin })].find((one) =>
          one.startsWith(fakebin)
        );

        expect(name, 'candidates() offered nothing inside the fixture directory').toBeDefined();
        writeExecutable(
          name as string,
          '#!/bin/sh\ncase "$1" in\n  --version) echo v99.0.0 ;;\n  *) exit 1 ;;\nesac\n'
        );
        process.env.PATH = `${fakebin}${delimiter}${path ?? ''}`;
      });

      afterEach(() => {
        process.env.PATH = path;
      });

      const pack = (app: string, ...rest: string[]) =>
        sigil(
          'package',
          app,
          '--out',
          out,
          '--runtime',
          'node',
          '--target',
          label(hostTarget()),
          ...rest
        );

      it('should say so when the shake kept no rules, as sigil build does (SIG-655)', async () => {
        // the `opaque` app names no utility class, so a packaged binary would
        // carry an empty sheet and nothing said why
        const app = linkedFixture(join(fixtures, 'opaque'), 'sigil-pkg-empty-shake-');

        const { err } = await pack(app);

        expect(err).toMatch(/No\s+utility\s+class\s+is\s+named\s+anywhere\s+in\s+this\s+app/);
        expect(err).toMatch(/all\s+383\s+rules\s+were\s+dropped/);
        expect(err).toContain('build.safelist');
        expect(err).toContain('--no-shake');
        // the run got as far as the compiler, so the note was not an early exit
        expect(err).toContain('--build-sea');
      }, 120_000);

      it('should say nothing of an empty shake when it kept something (SIG-655)', async () => {
        const app = linkedFixture(join(fixtures, 'styled'), 'sigil-pkg-kept-shake-');

        const { err } = await pack(app);

        expect(err).not.toContain('No utility class is named');
        expect(err).toContain('--build-sea');
      }, 120_000);

      it('should say nothing of an empty shake under --quiet (SIG-655)', async () => {
        const app = linkedFixture(join(fixtures, 'opaque'), 'sigil-pkg-empty-quiet-');

        const { err } = await pack(app, '--quiet');

        expect(err).toContain('--build-sea');
        expect(err).not.toContain('No utility class is named');
      }, 120_000);

      it('should name the file and what it keeps, as sigil build does', async () => {
        const app = linkedFixture(join(fixtures, 'styled'), 'sigil-pkg-deep-');
        writeFileSync(join(app, 'src', 'deep.ts'), deep);

        const { err } = await pack(app);

        expect(err).toMatch(/src\/deep\.ts\s+was\s+read\s+without\s+parsing/);
        expect(err).toMatch(/keeps\s+\d+\s+of\s+383\s+utility\s+rules/);
        expect(err).toContain('--no-shake');
      }, 120_000);

      it('should say nothing about a file under the ceiling', async () => {
        const app = linkedFixture(join(fixtures, 'styled'), 'sigil-pkg-shallow-');
        writeFileSync(
          join(app, 'src', 'shallow.ts'),
          `export const data = [${Array.from({ length: 400 }, () => `':('`).join(', ')}];\n`
        );

        const { err } = await pack(app);

        // the run got as far as the compiler, so a silence is not an early exit
        expect(err).not.toContain('read without parsing');
        expect(err).toContain('--build-sea');
      }, 120_000);

      it('should escape what a file is called', async () => {
        const app = linkedFixture(join(fixtures, 'styled'), 'sigil-pkg-deep-name-');
        writeFileSync(join(app, 'src', 'a\nforged line.ts'), deep);

        const { err } = await pack(app);

        expect(err).toContain('src/a\\x0Aforged line.ts was read without parsing');
        expect(err).not.toContain('a\nforged line');
      }, 120_000);

      it('should say nothing under --quiet', async () => {
        const app = linkedFixture(join(fixtures, 'styled'), 'sigil-pkg-deep-quiet-');
        writeFileSync(join(app, 'src', 'deep.ts'), deep);

        const { err } = await pack(app, '--quiet');

        // as far as the compiler, so the silence is not an option refused
        expect(err).toContain('--build-sea');
        expect(err).not.toContain('read without parsing');
      }, 120_000);
    }
  );

  describe('the utility sheet it embeds', () => {
    // either compiler proves it, and both are skipped where neither can run, as
    // the rest of this file's compiling tests are: CI installs no Bun, and
    // `bundle.test.ts` asks the same question of `bundleApp()` everywhere
    it.skipIf(!hasBun && !hasBuildSea)(
      'should count the same utility rules with no dist/, a shaken one and an unshaken one',
      async () => {
        removeOutWhenDone();
        // SIG-354. The package's bundle goes into a staging directory under
        // `node_modules/.sigil`, so the only directory the style shake left out
        // was one it would never have entered -- and the `dist/` an earlier
        // `sigil build` left was read as source. Its copy of the utility sheet
        // is evidence for every rule it kept, so what went into the binary
        // depended on whether `build` had run first, with no count printed to
        // show it
        const app = linkedFixture(join(fixtures, 'styled'), 'sigil-pkg-stale-dist-');
        const runtime = hasBun ? 'bun' : 'node';
        const count = async (): Promise<string | undefined> => {
          const { err } = await sigil('package', app, '--out', out, '--runtime', runtime);
          return /(\d+) of 383 utility rules/.exec(err)?.[1];
        };

        const none = await count();

        await sigil('build', app);
        expect(existsSync(join(app, 'dist', 'styled.mjs'))).toBe(true);
        const shaken = await count();

        await sigil('build', app, '--no-shake');
        const unshaken = await count();

        // the summary says it at all, which it did not before
        expect(none).toBeDefined();
        expect(Number(none)).toBeLessThan(383);
        expect([shaken, unshaken]).toStrictEqual([none, none]);
      },
      300_000
    );
  });

  /**
   * `--json` and `--format`, over what `run()` returns (SIG-1286).
   *
   * The shape `check` settled in SIG-1267: the report is what `run()` returns, a selected format
   * owns stdout, and what the text form draws -- the table, the summary, a download line, a note
   * -- is carried by the report instead, so stderr is empty when the run succeeds.
   */
  describe('--json', () => {
    /** The body `package --json` wrote, parsed. */
    interface Body {
      binaries: { file: string; signed: string | null; size: number; target: string }[];
      diagnostics: { code: string | null; severity: string }[];
      notes: string[];
      ok: boolean;
      out: string | null;
      runtime: string | null;
      styles: { kept: number; total: number; variants: number } | null;
      types: { checked: boolean; skipped: string | null };
    }

    /** How the report names a file, which is how a diagnostic names one. */
    const shown = (app: string, file: string): string => displayPath(relative(app, file));

    /**
     * What a run has to be given to fetch a runtime for another platform with nothing real
     * behind it: a stand-in npm, a stand-in `bun`, and a runtime cache that starts empty, so
     * that what is said about the fetch does not depend on what an earlier test left in it.
     */
    async function crossRun(app: string, ...argv: string[]) {
      serveRuntimes();
      seams.cacheRoot = tempDir('sigil-pkg-json-cache-');

      try {
        return await withBun(stubBun(), () =>
          sigil('package', app, '--out', out, ...argv, '--target', label(CROSS[0] as Target))
        );
      } finally {
        seams.cacheRoot = undefined;
      }
    }

    it.skipIf(process.platform === 'win32')(
      'should write the binaries, the runtime and what it fetched as one document, with stderr empty',
      async () => {
        const app = join(fixtures, 'buildable');
        const target = CROSS[0] as Target;
        const { err, out: stdout } = await crossRun(app, '--runtime', 'bun', '--json');
        const body: Body = JSON.parse(stdout);

        expect(body.ok).toBe(true);
        expect(body.runtime).toBe('bun');
        expect(body.out).toBe(shown(app, out));
        // one target, so it keeps the unsuffixed name
        expect(body.binaries).toStrictEqual([
          {
            file: shown(app, join(out, outputName('buildable', target, [target]))),
            // a binary for another platform is signed by nothing, and says nothing
            signed: null,
            size: statSync(join(out, outputName('buildable', target, [target]))).size,
            target: label(target),
          },
        ]);
        // the download line, which is the one thing a text run says before it fetches
        expect(body.notes).toStrictEqual([expect.stringContaining('Fetching bun')]);
        expect(body.notes[0]).toContain('which is not on this machine');
        // the table, the note and the summary are all the report's now
        expect(err).toBe('');
        expect(process.exitCode).toBeFalsy();
      },
      60_000
    );

    it.skipIf(process.platform === 'win32')(
      'should leave the text form as it was, with the table on stdout and the note on stderr',
      async () => {
        const { err, out: stdout } = await crossRun(
          join(fixtures, 'buildable'),
          '--runtime',
          'bun'
        );

        expect(stdout).toContain(label(CROSS[0] as Target));
        expect(stdout).toMatch(/\d+\.\d MB/);
        expect(err).toContain('Fetching bun');
        expect(() => JSON.parse(stdout)).toThrow();
      },
      60_000
    );

    it.skipIf(process.platform === 'win32')(
      'should carry the note that sigil.json chose the runtime, and only then',
      async () => {
        const app = linkedFixture(join(fixtures, 'buildable'), 'sigil-pkg-json-app-');

        writeFileSync(join(app, 'sigil.json'), JSON.stringify({ package: { runtime: 'bun' } }));

        const declared = await crossRun(app, '--json');
        const body: Body = JSON.parse(declared.out);

        expect(body.ok).toBe(true);
        expect(body.notes[0]).toBe(`Using bun from ${CONFIG_FILE}. Pass --runtime to override.`);
        expect(declared.err).toBe('');

        const flagged: Body = JSON.parse((await crossRun(app, '--json', '--runtime', 'bun')).out);

        expect(flagged.notes.some((note) => note.startsWith('Using bun from'))).toBe(false);
      },
      60_000
    );

    it('should write errors as diagnostics with ok false, build nothing, and exit 1', async () => {
      const { err, out: stdout } = await sigil(
        'package',
        join(fixtures, 'typecheck', 'broken'),
        '--out',
        out,
        '--runtime',
        'bun',
        '--json'
      );
      const body: Body = JSON.parse(stdout);

      expect(body.ok).toBe(false);
      expect(body.diagnostics[0]).toMatchObject({ code: 'TS2322', severity: 'error' });
      // nothing was packaged, so there is nothing to name: present and empty, not absent
      expect(body).toMatchObject({ binaries: [], out: null, runtime: null, styles: null });
      expect(err).toBe('');
      expect(process.exitCode).toBe(1);
      expect(readdirSync(out)).toStrictEqual([]);
    }, 60_000);

    it.skipIf(process.platform === 'win32')(
      'should write a template the bundle refused as a diagnostic, and exit 1',
      async () => {
        // `check` reads the command module and not what it imports, so the bundle is what finds
        // this one -- and the report carries it where the text form writes it
        const app = linkedFixture(join(fixtures, 'templated'), 'sigil-pkg-json-bad-tpl-');
        writeFileSync(
          join(app, 'src', 'helper.ts'),
          [
            "import { ui } from '@ttylabs/sigil/template';",
            '',
            'export const one = () => ui`<text class="a ${\'b\'} c">x</text>`;',
            '',
          ].join('\n')
        );
        writeFileSync(
          join(app, 'src', 'commands', 'greet.ts'),
          [
            "import { command, type AnyCommand } from '@ttylabs/sigil';",
            "import { one } from '../helper.ts';",
            '',
            'const greet: AnyCommand = command({',
            "  desc: 'Greet with a template that does not compile',",
            '  run() {',
            '    one();',
            '  },',
            '});',
            '',
            'export default greet;',
            '',
          ].join('\n')
        );

        const { err, out: stdout } = await withBun(stubBun(), () =>
          sigil(
            'package',
            app,
            '--out',
            out,
            '--runtime',
            'bun',
            '--target',
            label(hostTarget()),
            '--json'
          )
        );
        const body: Body = JSON.parse(stdout);

        expect(body.ok).toBe(false);
        expect(body.diagnostics).toContainEqual(
          expect.objectContaining({ code: 'SIGIL_TEMPLATE_SYNTAX', severity: 'error' })
        );
        expect(body.binaries).toStrictEqual([]);
        expect(err).toBe('');
        expect(process.exitCode).toBe(1);
        expect(readdirSync(out)).toStrictEqual([]);
      },
      60_000
    );

    it('should refuse what it refused before as an error, in the serialized form on stderr', async () => {
      // a refusal is a verdict about the request and not about a file, as `check` records
      const { err, out: stdout } = await sigil(
        'package',
        join(fixtures, 'buildable'),
        '--out',
        out,
        '--runtime',
        'bun',
        '--target',
        'windows-arm64',
        '--json'
      );

      expect(stdout).toBe('');
      expect(JSON.parse(err).error.message).toContain('Bun cannot build windows-arm64');
      expect(process.exitCode).toBe(1);
    }, 60_000);

    it('should refuse to choose a runtime where nobody can be asked, as an error', async () => {
      const { err, out: stdout } = await sigil(
        'package',
        join(fixtures, 'buildable'),
        '--out',
        out,
        '--json'
      );

      expect(stdout).toBe('');
      expect(JSON.parse(err).error.message).toContain('--runtime is required');
      expect(process.exitCode).toBe(1);
    }, 60_000);

    it('should name its own options, --json and --format among them', async () => {
      const { out: stdout } = await sigil('package', '--help');

      expect(stdout).toContain('--json');
      expect(stdout).toContain('--format');
    });

    it.skipIf(!hasBun)(
      'should write a real binary, its size, and how it was signed',
      async () => {
        removeOutWhenDone();
        // a real compile writes under Bun's own cache, which belongs to this test
        vi.stubEnv('BUN_INSTALL_CACHE_DIR', tempDir('sigil-pkg-json-bun-'));
        vi.stubEnv('XDG_CACHE_HOME', tempDir('sigil-pkg-json-xdg-'));

        try {
          const app = join(fixtures, 'buildable');
          const { err, out: stdout } = await sigil(
            'package',
            app,
            '--out',
            out,
            '--runtime',
            'bun',
            '--json'
          );
          const body: Body = JSON.parse(stdout);
          const file = join(out, BINARY);

          expect(body.ok).toBe(true);
          expect(body.binaries).toStrictEqual([
            {
              file: shown(app, file),
              // macOS signs every binary this command writes, ad hoc unless told otherwise
              signed: process.platform === 'darwin' ? 'ad-hoc' : null,
              size: statSync(file).size,
              target: label(hostTarget()),
            },
          ]);
          expect(err).toBe('');
          expect(process.exitCode).toBeFalsy();
        } finally {
          vi.unstubAllEnvs();
        }
      },
      180_000
    );
  });

  describe('the note that sigil.json chose the runtime', () => {
    /** The note's words, from the stderr the text form drew or from the report's `notes`. */
    async function declared(...argv: string[]) {
      const app = linkedFixture(join(fixtures, 'buildable'), 'sigil-pkg-note-app-');

      writeFileSync(join(app, 'sigil.json'), JSON.stringify({ package: { runtime: 'bun' } }));
      serveRuntimes();
      seams.cacheRoot = tempDir('sigil-pkg-note-cache-');

      try {
        return await withBun(stubBun(), () =>
          sigil('package', app, '--out', out, ...argv, '--target', label(CROSS[0] as Target))
        );
      } finally {
        seams.cacheRoot = undefined;
      }
    }

    it.skipIf(process.platform === 'win32')(
      'should still say that removing the key is how to be asked, in the text form',
      async () => {
        const { err } = await declared();

        // the text form wraps a long note to the terminal's width, so compare the words
        expect(err.replaceAll(/\s+/g, ' ')).toContain(
          `Using bun from ${CONFIG_FILE}. Pass --runtime to override, or remove "package.runtime" to be asked.`
        );
      },
      60_000
    );

    it.skipIf(process.platform === 'win32')(
      'should promise no question under a format, which is never asked',
      async () => {
        for (const flag of [['--json'], ['--format', 'json']]) {
          const { err, out: stdout } = await declared(...flag);
          const notes: string[] = JSON.parse(stdout).notes;

          expect(notes[0]).toBe(`Using bun from ${CONFIG_FILE}. Pass --runtime to override.`);
          expect(notes.join('\n')).not.toContain('to be asked');
          expect(err).toBe('');
        }
      },
      60_000
    );
  });
});
