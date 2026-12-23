import { bunPty } from '../../sigil/test/bun-pty.ts';
import { writeExecutable } from '../../sigil/test/executable.ts';
import {
  assertAot,
  BUN_AOT_FROM,
  BUN_NO_AUTOLOAD_FLAGS,
  compileWithBun,
  compileWithNode,
  hostTarget,
  isHostTarget,
  label,
  parseTarget,
  type Target,
} from '../src/build/compile.ts';
import { assertAotVersion } from '../src/build/runtimes.ts';
import { CONFIG_FILE, readSigilConfig } from '../src/config.ts';
import { run } from '../src/index.js';
import { aotBun } from './aot-bun.ts';
import { linkedFixture } from './copy-fixture.ts';
import { removeTempDir, tempDir } from './temp.ts';
import { CLIError } from '@ttylabs/sigil';
import { whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `sigil package --aot`: Bun's ahead-of-time compiler, for the host only (SIG-1389).
 *
 * Three layers, as `package-command.test.ts` has them. What is refused is read with nothing
 * installed and always runs: the runtime, the targets, the version, and a setting in the file that
 * a flag would have been refused for. What reaches `bun` is pinned through a stand-in that records
 * its arguments, because a real `bun` that is too old **accepts** `--aot` and writes a JIT binary
 * (measured on 1.4.5), so the arguments are the only place a regression shows. And a real binary
 * is built and driven where this machine has a Bun that can: smaller than the same app on the JIT,
 * and a full-screen app that draws, counts a key and quits on a real pty.
 *
 * Nothing here writes to a cache of this machine's. The runtime cache is a directory made for the
 * file, and every build that reaches a real `bun` has `BUN_INSTALL_CACHE_DIR`, `XDG_CACHE_HOME` and
 * `TMPDIR` set to directories of its own, asserted before it starts.
 */

vi.mock('@ttylabs/sigil/paths', async (original) => {
  const { tempDir } = await import('./temp.js');
  const { join: joinPath } = await import('node:path');
  const box = tempDir('sigil-aot-cache-');
  return {
    ...(await original<typeof import('@ttylabs/sigil/paths')>()),
    cache: (...paths: string[]) => joinPath(box, ...paths),
  };
});

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, 'fixtures');
const hello = resolve(here, '..', '..', '..', 'examples', 'hello');

const POSIX = process.platform !== 'win32';

/** A target that is not the host's and needs no signing, for a set that must be refused. */
const other: Target = ['linux-x64', 'linux-arm64', 'windows-x64']
  .map(parseTarget)
  .find((one) => !isHostTarget(one)) as Target;

const bun = whichSync('bun');

/** Runs the CLI with both streams captured, as `package-command.test.ts` does. */
async function sigil(...argv: string[]) {
  const chunks: Record<'err' | 'out', string[]> = { err: [], out: [] };
  const spies: { mockRestore: () => void }[] = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks[stream === 'stdout' ? 'out' : 'err'].push(chunk.toString());
      return true;
    }) as typeof process.stdout.write)
  );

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

/** Runs `work` with `dir` first on `PATH`, and puts it back. */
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
 * A directory holding a `bun` of the version it is told, which records how it was asked to build.
 *
 * Run as `bun build ...` it writes every argument to `ran` and a placeholder where `--outfile`
 * said; asked for a version it answers. What it writes is not a binary, so a macOS run fails in
 * `codesign` afterwards, and what the test reads is the record that was made before it.
 */
function recordingBun(root: string, version: string): { dir: string; ran: string } {
  const dir = join(root, `bin-${version}`);
  const ran = join(dir, 'ran');

  mkdirSync(dir, { recursive: true });
  writeExecutable(
    join(dir, 'bun'),
    `#!/bin/sh
[ "$1" = "--version" ] && { echo ${version}; exit 0; }
[ "$1" = "--revision" ] && { echo ${version}+abcdef123; exit 0; }
if [ "$1" = "build" ]; then
  for a in "$@"; do echo "$a"; done > '${ran}'
  for a in "$@"; do [ "$prev" = "--outfile" ] && out="$a"; prev="$a"; done
  echo PLACEHOLDER > "$out"; exit 0
fi
exit 1
`
  );

  return { dir, ran };
}

describe('refusing an AOT build from what is known before anything is read', () => {
  it('should refuse the node runtime', () => {
    expect(() => assertAot('node', [hostTarget()])).toThrow(
      /applies only to --runtime bun, not node/
    );
  });

  it('should take the host alone, and none at all', () => {
    expect(() => assertAot('bun', [hostTarget()])).not.toThrow();
    expect(() => assertAot('bun', [])).not.toThrow();
  });

  it('should refuse a set with one target that is not the host, and name it', () => {
    expect(() => assertAot('bun', [hostTarget(), other])).toThrow(
      new RegExp(`cannot build ${label(other)}`)
    );
    expect(() => assertAot('bun', [hostTarget(), other])).toThrow(/cannot cross-compile/);
  });

  it('should refuse a Bun before the first one that compiles ahead of time', () => {
    for (const old of ['1.2.23', '1.3.14', '1.4.4', '1.4.5']) {
      expect(() => assertAotVersion(old)).toThrow(new RegExp(`needs Bun ${BUN_AOT_FROM}`));
    }
  });

  it('should take that Bun and every later one, with 1.10 after 1.5 rather than before it', () => {
    for (const fine of [BUN_AOT_FROM, '1.5.1', '1.10.0', '2.0.0']) {
      expect(() => assertAotVersion(fine)).not.toThrow();
    }
  });

  it('should name what was refused, escaped, when it is an executable', () => {
    let said = '';

    try {
      assertAotVersion('1.4.4', 'forged\u001b]0;x\u0007 (Bun 1.4.4)');
    } catch (error) {
      said = (error as Error).message;
    }

    expect(said).toContain('forged');
    expect(said).not.toContain('\u001b');
    expect(said).not.toContain('\u0007');
  });

  it('should refuse a version that could not be read with a message, not a TypeError', () => {
    let error: unknown;

    try {
      assertAotVersion(undefined, '/opt/bun/bin/bun');
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toMatch(
      new RegExp(`needs Bun ${BUN_AOT_FROM}.*/opt/bun/bin/bun could not be read`)
    );
  });

  it('should hold a prerelease to a version past the floor, as bytecode does', () => {
    expect(() => assertAotVersion('1.5.0-canary.1')).toThrow(/needs Bun/);
    expect(() => assertAotVersion('1.5.1-canary.1')).not.toThrow();
    expect(() => assertAotVersion('1.4.9-canary.1')).toThrow(/needs Bun/);
  });
});

describe('compileWithBun with aot', () => {
  let box: string;

  beforeEach(() => {
    box = tempDir('sigil-aot-compile-');
  });

  it.skipIf(!POSIX)(
    'should ask bun for an ahead-of-time compile that may load code from disk',
    () => {
      const { dir, ran } = recordingBun(box, BUN_AOT_FROM);

      try {
        compileWithBun({
          aot: true,
          // asked for, and a binary that has no bytecode to cache must not say so
          bytecode: true,
          entry: 'entry.js',
          exec: join(dir, 'bun'),
          out: join(box, 'binary'),
          target: hostTarget(),
        });
      } catch {
        // a placeholder is not a binary, so signing it fails on macOS; the record was made first
      }

      const args = readFileSync(ran, 'utf-8').trimEnd().split('\n');

      expect(args.slice(0, 2)).toEqual(['build', '--compile']);
      expect(args).toContain('--aot');
      // an extension is `import()`ed from disk, and without this it is `it isn't in this executable`
      expect(args).toContain('--aot-allow-code-from-disk');
      expect(args).toContain(`--target=bun-${label(hostTarget())}`);
      // what the working directory holds is not the app's to read, on this path as on every other
      expect(args).toEqual(expect.arrayContaining([...BUN_NO_AUTOLOAD_FLAGS]));
      // bytecode is a JIT cache, and `--obfuscate` empties every function name
      expect(args).not.toContain('--bytecode');
      expect(args).not.toContain('--obfuscate');
      expect(args).not.toContain('--trim');
    }
  );

  it.skipIf(!POSIX)('should not say --aot when it was not asked for', () => {
    const { dir, ran } = recordingBun(box, BUN_AOT_FROM);

    try {
      compileWithBun({
        entry: 'entry.js',
        exec: join(dir, 'bun'),
        out: join(box, 'binary'),
        target: hostTarget(),
      });
    } catch {
      // as above
    }

    const args = readFileSync(ran, 'utf-8').trimEnd().split('\n');

    expect(args).not.toContain('--aot');
    expect(args).not.toContain('--aot-allow-code-from-disk');
  });

  it('should refuse a target that is not the host, and leave what is at the output alone', () => {
    const out = join(box, 'previous-release');
    writeFileSync(out, 'PREVIOUS GOOD RELEASE');

    expect(() =>
      compileWithBun({ aot: true, entry: 'unused', exec: 'unused-bun', out, target: other })
    ).toThrow(/cannot cross-compile/);
    expect(readFileSync(out, 'utf-8')).toBe('PREVIOUS GOOD RELEASE');
  });

  it('should refuse a runtime to embed, which is the bundler own', () => {
    const out = join(box, 'previous-release');
    writeFileSync(out, 'PREVIOUS GOOD RELEASE');

    expect(() =>
      compileWithBun({
        aot: true,
        embed: join(box, 'runtime'),
        entry: 'unused',
        exec: 'unused-bun',
        out,
        target: hostTarget(),
      })
    ).toThrow(/embeds the runtime of the bun that compiles it/);
    expect(readFileSync(out, 'utf-8')).toBe('PREVIOUS GOOD RELEASE');
  });
});

describe('sigil package --aot', () => {
  let exitCode: typeof process.exitCode;
  let out: string;
  let app: string;

  beforeEach(() => {
    exitCode = process.exitCode;
    out = tempDir('sigil-aot-out-');
    app = linkedFixture(join(fixtures, 'buildable'), 'sigil-aot-app-');
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  /** A fetch that fails the test: every refusal here is made before anything is downloaded. */
  function noFetch() {
    const fetch = vi.fn(() => Promise.reject(new Error('offline')));
    vi.stubGlobal('fetch', fetch);

    return fetch;
  }

  it('should refuse the node runtime, and write nothing', async () => {
    const fetch = noFetch();
    const { err } = await sigil('package', app, '--out', out, '--runtime', 'node', '--aot');

    expect(err).toContain('applies only to --runtime bun, not node');
    expect(process.exitCode).toBe(1);
    expect(readdirSync(out)).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  }, 60_000);

  it('should refuse a set holding a target that is not the host, before building the host', async () => {
    const fetch = noFetch();
    const { err } = await sigil(
      'package',
      app,
      '--out',
      out,
      '--runtime',
      'bun',
      '--aot',
      '--target',
      label(hostTarget()),
      '--target',
      label(other)
    );

    expect(err).toContain(`cannot build ${label(other)}`);
    expect(process.exitCode).toBe(1);
    // not the host's binary, and not the other's runtime fetched either
    expect(readdirSync(out)).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  }, 60_000);

  it('should refuse a pinned Bun that is too old, without downloading it', async () => {
    const fetch = noFetch();
    const { err } = await sigil('package', app, '--out', out, '--runtime', 'bun@1.4.4', '--aot');

    expect(err).toContain(`needs Bun ${BUN_AOT_FROM}`);
    expect(err).toContain('Bun 1.4.4');
    expect(process.exitCode).toBe(1);
    expect(readdirSync(out)).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  }, 60_000);

  it.skipIf(!POSIX)(
    'should refuse the bun on PATH when it is too old, before building',
    async () => {
      const old = recordingBun(out, '1.4.5');
      const { err } = await withBun(old.dir, () =>
        sigil('package', app, '--out', join(out, 'bins'), '--runtime', 'bun', '--aot')
      );

      expect(err).toContain(`needs Bun ${BUN_AOT_FROM}`);
      expect(err).toContain('1.4.5');
      expect(process.exitCode).toBe(1);
      // the bundler was never asked to build, so there is no record of it
      expect(existsSync(old.ran)).toBe(false);
      expect(existsSync(join(out, 'bins'))).toBe(false);
    },
    60_000
  );

  it.skipIf(!POSIX)(
    'should pass --aot to bun when the flag says so',
    async () => {
      const stub = recordingBun(out, BUN_AOT_FROM);

      await withBun(stub.dir, () =>
        sigil('package', app, '--out', join(out, 'bins'), '--runtime', 'bun', '--aot')
      );

      const args = readFileSync(stub.ran, 'utf-8').trimEnd().split('\n');

      expect(args).toContain('--aot');
      expect(args).toContain('--aot-allow-code-from-disk');
      // sigil package asks for bytecode of a Bun that has it, and not of an ahead-of-time build
      expect(args).not.toContain('--bytecode');
    },
    60_000
  );

  it.skipIf(!POSIX)(
    'should pass --aot to bun when sigil.json says so, and not otherwise',
    async () => {
      const stub = recordingBun(out, BUN_AOT_FROM);

      writeFileSync(
        join(app, CONFIG_FILE),
        JSON.stringify({ package: { aot: true, runtime: 'bun' } })
      );
      expect(readSigilConfig(app).package?.aot).toBe(true);

      await withBun(stub.dir, () => sigil('package', app, '--out', join(out, 'bins')));
      expect(readFileSync(stub.ran, 'utf-8')).toContain('--aot\n');

      // the file is the only thing that can say it is off: a flag that is declared always has a value
      writeFileSync(
        join(app, CONFIG_FILE),
        JSON.stringify({ package: { aot: false, runtime: 'bun' } })
      );
      await withBun(stub.dir, () => sigil('package', app, '--out', join(out, 'bins')));
      const jit = readFileSync(stub.ran, 'utf-8');
      expect(jit).not.toContain('--aot');
      // the same Bun, so this is what the other path says and the one above did not
      expect(jit).toContain('--bytecode');
    },
    120_000
  );

  it('should refuse "aot" in the file beside the node runtime, as package and check both do', async () => {
    writeFileSync(
      join(app, CONFIG_FILE),
      JSON.stringify({ package: { aot: true, runtime: 'node' } })
    );
    const fetch = noFetch();

    const packaged = await sigil('package', app, '--out', out);
    expect(packaged.err).toContain('applies only to --runtime bun, not node');
    expect(readdirSync(out)).toEqual([]);

    process.exitCode = undefined;
    const checked = await sigil('check', app);
    expect(checked.err + checked.out).toContain('applies only to --runtime bun, not node');
    expect(process.exitCode).toBe(1);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  }, 60_000);

  it('should have check refuse a pinned Bun in the file that is too old', async () => {
    writeFileSync(
      join(app, CONFIG_FILE),
      JSON.stringify({ package: { aot: true, runtime: 'bun@1.4.4' } })
    );

    const checked = await sigil('check', app);

    expect(checked.err + checked.out).toContain(`needs Bun ${BUN_AOT_FROM}`);
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should not have check refuse a target that is not the host, which only package knows', async () => {
    // the answer would otherwise depend on which machine ran `check`: a file written on one platform
    // for another would be clean there and refused on CI
    writeFileSync(
      join(app, CONFIG_FILE),
      JSON.stringify({ package: { aot: true, runtime: 'bun', target: [label(other)] } })
    );

    const checked = await sigil('check', app);

    expect(checked.err + checked.out).not.toContain('cannot cross-compile');
    expect(process.exitCode ?? 0).toBe(0);
  }, 60_000);

  it('should refuse a target that is not the host before it asks which runtime', async () => {
    // no --runtime and nobody to ask: the runtime refusal would have come first
    const fetch = noFetch();
    const { err } = await sigil('package', app, '--out', out, '--aot', '--target', label(other));

    expect(err).toContain(`cannot build ${label(other)}`);
    expect(err).not.toContain('--runtime is required');
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  }, 60_000);

  it.skipIf(!POSIX)(
    'should let --aot beat "aot": false in the file',
    async () => {
      const stub = recordingBun(out, BUN_AOT_FROM);

      writeFileSync(
        join(app, CONFIG_FILE),
        JSON.stringify({ package: { aot: false, runtime: 'bun' } })
      );
      await withBun(stub.dir, () => sigil('package', app, '--out', join(out, 'bins'), '--aot'));

      expect(readFileSync(stub.ran, 'utf-8')).toContain('--aot\n');
    },
    60_000
  );

  it('should refuse aot from a direct caller of compileWithNode, not write the JIT binary', () => {
    expect(() =>
      compileWithNode({
        aot: true,
        entry: 'unused',
        out: join(tempDir('sigil-aot-node-'), 'binary'),
        target: hostTarget(),
      })
    ).toThrow(/applies only to --runtime bun, not node/);
  });
});

/**
 * The claim itself, with a real Bun: a binary that is smaller than the JIT's for the same app, and
 * that is a full-screen app on a real pty.
 *
 * It needs a Bun of 1.5.0 or newer, and **on CI it must have one**: a gate that only skips is a
 * gate that goes quiet, and the workflows install a Bun for exactly this.
 */
describe.skipIf(aotBun === undefined && process.env.CI === undefined)(
  'a real binary made with --aot',
  () => {
    const root = tempDir('sigil-aot-real-');
    const aot = join(root, 'aot');
    const jit = join(root, 'jit');

    /** The app's binary in an output directory, as this platform spells it. */
    const binary = (dir: string): string => join(dir, readdirSync(dir)[0] as string);

    beforeAll(async () => {
      if (aotBun === undefined) {
        return;
      }

      const dir = join(root, 'build');
      mkdirSync(dir, { recursive: true });
      const cache = join(dir, 'cache');
      const tmp = join(dir, 'tmp');
      mkdirSync(cache);
      mkdirSync(tmp);

      // a build writes to the caches of whatever it is told, and Bun's install cache is one
      vi.stubEnv('BUN_INSTALL_CACHE_DIR', join(cache, 'bun-install'));
      vi.stubEnv('XDG_CACHE_HOME', cache);
      vi.stubEnv('TMPDIR', tmp);
      expect(process.env.BUN_INSTALL_CACHE_DIR?.startsWith(root)).toBe(true);

      for (const [dest, flag] of [
        [aot, ['--aot']],
        [jit, []],
      ] as const) {
        const { err } = await sigil('package', hello, '--out', dest, '--runtime', 'bun', ...flag);

        expect(err).not.toMatch(/^Error:/m);
        expect(readdirSync(dest), err).toHaveLength(1);
      }
    }, 300_000);

    afterAll(async () => {
      vi.unstubAllEnvs();
      await removeTempDir(root);
    }, 60_000);

    it('should have a bun that compiles ahead of time where CI is what runs this', () => {
      expect(aotBun, `no bun of ${BUN_AOT_FROM} or newer on PATH`).toBeDefined();
    });

    it.skipIf(aotBun === undefined)(
      'should be smaller than the same app compiled for the JIT',
      () => {
        // it is a different thing in the file and not a flag the runtime ignored: a Bun that takes
        // --aot and does nothing with it writes the JIT's binary, which is the same size to the byte
        const small = statSync(binary(aot)).size;
        const large = statSync(binary(jit)).size;

        expect(small).toBeLessThan(large * 0.8);
      }
    );

    it.skipIf(aotBun === undefined)('should run, and be signed where the platform signs', () => {
      const ran = spawnSync(binary(aot), ['--version'], { encoding: 'utf-8', timeout: 60_000 });

      expect(ran.stderr).toBe('');
      expect(ran.status).toBe(0);
      expect(ran.stdout).toMatch(/^\d+\.\d+\.\d+/);

      if (process.platform === 'darwin') {
        const signature = spawnSync('codesign', ['--verify', '--verbose', binary(aot)], {
          encoding: 'utf-8',
        });

        expect(signature.status, signature.stderr).toBe(0);
      }
    });

    const pty = bunPty(bun);

    it.skipIf(aotBun === undefined || pty.skip)(
      'should draw a full-screen app, take a key and quit on q, on a pty',
      () => {
        const sandbox = join(root, 'run');
        mkdirSync(join(sandbox, 'home'), { recursive: true });
        mkdirSync(join(sandbox, 'tmp'), { recursive: true });
        mkdirSync(join(sandbox, 'cache'), { recursive: true });

        // the harness runs under Bun, and the app it starts is the binary: every variable that names
        // a home, a cache or a temp directory is the sandbox's, so nothing it writes is this
        // machine's
        const driven = spawnSync(
          pty.bun as string,
          [
            join(fixtures, 'aot-drive.mjs'),
            binary(aot),
            '60',
            '16',
            'hello, full screen',
            '1 press',
            'q',
          ],
          {
            encoding: 'utf-8',
            env: {
              ...process.env,
              HOME: join(sandbox, 'home'),
              TMPDIR: join(sandbox, 'tmp'),
              XDG_CACHE_HOME: join(sandbox, 'cache'),
            },
            timeout: 60_000,
          }
        );
        const report = JSON.parse(driven.stdout) as Record<string, unknown>;

        expect(report.error, driven.stderr).toBeUndefined();
        // the screen was taken, a key reached the app, and q ended it with 0
        expect(report).toMatchObject({
          alternate: true,
          alternateAfter: false,
          code: 0,
          counted: true,
          cursorHiddenAfter: false,
          drew: true,
        });
      },
      90_000
    );
  }
);
