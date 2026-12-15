import { NESTED_VITEST_CACHE, OWN_SUITE } from './own-suite.ts';
import { tempDir } from './temp.ts';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

/**
 * Every test that reads an app's package manager, lockfile or workspace root by
 * walking up from a directory (SIG-1179).
 *
 * SIG-1150 stopped the walk at a boundary and planted one in the tests it was
 * looking at. The rest of the suite was not audited. The readers live in
 * `build/package-manager` and `build/runtime-range` (`checkRuntime` calls the
 * walk only when it refuses). A file under a `test/` directory that imports
 * either module is listed here. Matching the import, rather than a call written
 * `name(`, is what sees a renamed import and a helper that is not a `*.test.ts`.
 * Each listed file plants `bounded()` so a lockfile above the temp directory is
 * not the answer; the reason says what closes a workspace root above it.
 *
 * A spawned `sigil check` or `sigil build` from this checkout's toolchain is not
 * a reader either: the peer range is `workspace:^`, and `checkRuntime` returns
 * before the walk. The only spawned toolchain with a real range is
 * `toolchainWith()` in `runtime-range.test.ts`.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/**
 * An import of a module that walks. Written so this file, which names the modules
 * in prose, is not itself a reader.
 */
const WALKS =
  /(?:from\s+|import\s*\(\s*)['"][^'"]*\/build\/(?:package-manager|runtime-range)(?:\.tsx?)?['"]/u;

/**
 * Every test file that imports a reader, and why a lockfile or a workspace root
 * above its temp directory is not the result.
 */
const READS: Readonly<Record<string, string>> = {
  'packages/cli/test/runtime-range.test.ts':
    'capped() on every app whose refusal walks, so a workspace root above the temp directory cannot reopen a planted .git; bounded() as well, including a hoisted runtime reached through a symlink',
  'packages/cli/test/runtime-range-followups.test.ts':
    'bounded(), and home mocked to the temp directory unless a test names another',
};

/** The nested vitest runs whose module cache used to follow a workspace root above `TMPDIR`. */
const NESTED_SUITES = [
  'packages/cli/test/guides.test.ts',
  'packages/cli/test/new-tui.test.ts',
] as const;

/** Tracked and untracked TypeScript under a `test/` directory, so a new reader fails before it is committed. */
function testSources(): string[] {
  return (
    execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      cwd: root,
      maxBuffer: 1 << 24,
    })
      .toString('utf8')
      .split('\0')
      .filter((name) => /(?:^|\/)test\/.*\.tsx?$/u.test(name))
      // the index still lists a tracked file deleted from disk but not staged
      .filter((name) => existsSync(join(root, name)))
  );
}

describe('a lockfile above the temp directory', () => {
  it('should list every test that reads a package manager from a temp directory', () => {
    const found = testSources().filter((name) =>
      WALKS.test(readFileSync(join(root, name), 'utf8'))
    );

    expect(found.sort()).toEqual(Object.keys(READS).sort());

    for (const [name, why] of Object.entries(READS)) {
      expect(why.length, name).toBeGreaterThan(0);
      expect(readFileSync(join(root, name), 'utf8'), name).toContain('bounded(');
    }
  });

  it('should pin a nested vitest cache inside the temp app', () => {
    for (const name of NESTED_SUITES) {
      expect(readFileSync(join(root, name), 'utf8'), name).toContain('NESTED_VITEST_CACHE');
    }
  });
});

describe('a workspace root above the temp directory', () => {
  it('should keep a nested vitest cache inside the temp app when a workspace root is above it', () => {
    const outer = tempDir('sigil-nested-cache-outer-');
    writeFileSync(join(outer, 'pnpm-workspace.yaml'), 'packages:\n  - "**"\n');
    writeFileSync(
      join(outer, 'package.json'),
      `${JSON.stringify({ private: true, workspaces: ['app'] })}\n`
    );
    const app = join(outer, 'app');
    mkdirSync(join(app, 'node_modules'), { recursive: true });
    writeFileSync(
      join(app, 'package.json'),
      `${JSON.stringify({ name: 'app', type: 'module' })}\n`
    );
    writeFileSync(
      join(app, 'ok.test.ts'),
      "import { expect, it } from 'vitest';\nit('should pass', () => { expect(true).toBe(true); });\n"
    );
    symlinkSync(
      dirname(require.resolve('vitest/package.json')),
      join(app, 'node_modules', 'vitest'),
      'junction'
    );

    const env: NodeJS.ProcessEnv = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !key.toUpperCase().startsWith('VITEST')) {
        env[key] = value;
      }
    }
    // after the copy, so a worker's own cache path cannot replace the app's
    env.NO_COLOR = '1';
    Object.assign(env, NESTED_VITEST_CACHE);

    // a synchronous spawn blocks the worker, so the test's own limit cannot fire:
    // the child gets one below it, and a hang fails here with what it printed
    const ran = spawnSync(process.execPath, [...OWN_SUITE], {
      cwd: app,
      encoding: 'utf8',
      env,
      timeout: 50_000,
    });
    const cacheDir = NESTED_VITEST_CACHE.VITEST_FS_MODULE_CACHE_PATH ?? '';

    expect(ran.status, `${ran.error ?? ''}\n${ran.stdout}\n${ran.stderr}`).toBe(0);
    expect(cacheDir).not.toBe('');
    expect(existsSync(join(outer, 'node_modules', '.vitest-cache'))).toBe(false);
    expect(existsSync(join(app, cacheDir))).toBe(true);
  }, 60_000);
});
