import { writeExecutable } from '../../sigil/test/executable.ts';
import { REMOVAL_LEAK } from '../../sigil/test/refused-removal.ts';
import {
  compileWithBun,
  compileWithNode,
  hostTarget,
  isHostTarget,
  parseTarget,
  type Target,
} from '../src/build/compile.ts';
import { tempDir } from './temp.ts';
import { existsSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A temporary directory that cannot be removed never decides how a compile ends (SIG-1125).
 *
 * `scratch()` and `compileWithNode()` made a directory under the operating system's temporary one
 * and removed it in a `finally`, so a removal that threw -- on Windows, a directory a scanner
 * holds, after the retries -- replaced what the compile was throwing, and failed one that had
 * written a working binary. Nothing else makes `rmSync` fail the same way on every platform, so
 * it is replaced here by `refusedRemoval()`, the error this node gives, which refuses these
 * directories and records that it did, and the directories it refused are removed by the test.
 *
 * POSIX only: the stand-ins for `bun` and `node` are shell scripts.
 */

const POSIX = process.platform !== 'win32';

/** The directories whose removal was refused, which a test removes by hand. */
const refused = vi.hoisted(() => ({ on: false, paths: [] as string[], tried: [] as string[] }));

vi.mock('node:fs', async (original) => {
  const { refusedRemoval } = await import('../../sigil/test/refused-removal.ts');
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    rmSync(path: string, options?: Parameters<typeof actual.rmSync>[1]): void {
      const name = String(path).split(/[\\/]/u).at(-1) ?? '';

      if (/^sigil-(?:compile|sea)-/u.test(name)) {
        refused.tried.push(String(path));
      }

      if (refused.on && /^sigil-(?:compile|sea)-/u.test(name)) {
        refused.paths.push(String(path));

        throw refusedRemoval(String(path));
      }

      actual.rmSync(path, options);
    },
  };
});

// not made where nothing runs: a file whose tests are all skipped runs none of its
// hooks either, so a directory made here on Windows was never removed (SIG-1164)
const box = POSIX ? tempDir('sigil-cleanup-') : '';
const { PATH } = process.env;

/** A runtime to embed and a target that is not this machine's, which needs no signing. */
const other = ['linux-x64', 'linux-arm64', 'windows-x64']
  .map(parseTarget)
  .find((one) => !isHostTarget(one)) as Target;

/** A `bun` that writes a binary where `--outfile` or `$5` says, as the two forms do. */
const BUN = `#!/bin/sh
if [ "$1" = "--no-install" ]; then head -c 1000 /dev/zero > "$5"; exit 0; fi
while [ $# -gt 0 ]; do
  if [ "$1" = "--outfile" ]; then head -c 1000 /dev/zero > "$2"; fi
  shift
done
`;

/** A `node` that answers `--version` and builds what `--build-sea` is configured to, or fails. */
const NODE = `#!/bin/sh
case "$1" in
  --version) echo v99.0.0 ;;
  --build-sea=*)
    [ -n "$STUB_FAIL" ] && { echo "build-sea refused" >&2; exit 1; }
    out=$(sed -n 's/.*"output": *"\\([^"]*\\)".*/\\1/p' "\${1#--build-sea=}")
    head -c 1000 /dev/zero > "$out"
    ;;
esac
`;

beforeEach(() => {
  refused.on = true;
  refused.paths = [];
  refused.tried = [];
  // `codesign` is macOS's, and a binary of zeros is not one it would sign
  writeExecutable(join(box, 'codesign'), '#!/bin/sh\nexit 0\n');
  vi.stubEnv('PATH', [box, PATH ?? ''].join(delimiter));
});

afterEach(() => {
  refused.on = false;
  vi.unstubAllEnvs();

  for (const path of refused.paths) {
    rmSync(path, { force: true, recursive: true });
  }
});

/** The stand-in `bun` or `node`, written once per name. */
function stub(name: string, body: string): string {
  const at = join(box, name);

  writeExecutable(at, body);

  return at;
}

describe.skipIf(!POSIX)('a compile whose temporary directory cannot be removed', () => {
  it('should keep the error the compile threw, not the removal that failed', () => {
    // a path with a NUL in it is refused by `spawnSync()` itself, from inside the scratch directory
    const caught = (() => {
      try {
        compileWithBun({
          entry: 'entry.js',
          exec: `${stub('bun-ok', BUN)}\u0000`,
          out: join(box, 'never'),
          target: hostTarget(),
        });
      } catch (error) {
        return error as Error & { code?: string };
      }

      return undefined;
    })();

    expect(caught?.code).toBe('ERR_INVALID_ARG_VALUE');
    expect(caught?.message).not.toMatch(REMOVAL_LEAK);
    // the directory was tried, and left for the operating system's temporary directory
    expect(refused.paths).toHaveLength(1);
    expect(existsSync(refused.paths[0] as string)).toBe(true);
  });

  it('should keep the binary it built, and leave the directory', () => {
    const out = join(box, 'built-with-bun');
    const result = compileWithBun({
      entry: 'entry.js',
      exec: stub('bun-ok', BUN),
      out,
      target: hostTarget(),
    });

    expect(result.size).toBe(1000);
    expect(statSync(out).size).toBe(1000);
    expect(refused.paths).toHaveLength(1);
    expect(existsSync(refused.paths[0] as string)).toBe(true);
  });

  it('should keep the binary it built with a runtime embedded, and leave the directory', () => {
    const embed = join(box, 'runtime');
    const out = join(box, 'built-embedding');

    writeFileSync(embed, 'x'.repeat(500));

    const result = compileWithBun({
      embed,
      entry: 'entry.js',
      exec: stub('bun-ok', BUN),
      out,
      target: other,
    });

    expect(result.size).toBe(1000);
    expect(refused.paths).toHaveLength(1);
    expect(basename(refused.paths[0] as string)).toMatch(/^sigil-compile-/);
  });

  it('should keep the error of a --build-sea that failed, not the removal that failed', () => {
    vi.stubEnv('STUB_FAIL', '1');

    const caught = (() => {
      try {
        compileWithNode({
          entry: 'entry.js',
          exec: stub('node-sea', NODE),
          out: join(box, 'never-sea'),
          target: hostTarget(),
        });
      } catch (error) {
        return error as Error;
      }

      return undefined;
    })();

    expect(caught?.message).toMatch(/^node --build-sea failed:/);
    expect(caught?.message).toContain('build-sea refused');
    expect(caught?.message).not.toMatch(REMOVAL_LEAK);
    expect(refused.paths).toHaveLength(1);
    expect(basename(refused.paths[0] as string)).toMatch(/^sigil-sea-/);
  });

  it('should keep the binary --build-sea wrote, and leave the directory', () => {
    const out = join(box, 'built-with-sea');
    const result = compileWithNode({
      entry: 'entry.js',
      exec: stub('node-sea', NODE),
      out,
      target: hostTarget(),
    });

    expect(result.size).toBe(1000);
    expect(refused.paths).toHaveLength(1);
    expect(basename(refused.paths[0] as string)).toMatch(/^sigil-sea-/);
  });

  it('should leave nothing behind when nothing refuses, which is what the cases above leave out', () => {
    refused.on = false;

    compileWithBun({
      entry: 'entry.js',
      exec: stub('bun-ok', BUN),
      out: join(box, 'built-clean'),
      target: hostTarget(),
    });
    compileWithNode({
      entry: 'entry.js',
      exec: stub('node-sea', NODE),
      out: join(box, 'built-clean-sea'),
      target: hostTarget(),
    });

    // both directories were removed, which is asked of the paths and not of a listing of the
    // temporary directory, where other files of this suite are making theirs
    expect(refused.tried.map((path) => basename(path).split('-').slice(0, 2).join('-'))).toEqual([
      'sigil-compile',
      'sigil-sea',
    ]);
    expect(refused.tried.filter((path) => existsSync(path))).toEqual([]);
  });
});
