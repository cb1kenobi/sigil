import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Every test that reads an app's package manager, lockfile or workspace root by
 * walking up from a directory (SIG-1179).
 *
 * SIG-1150 stopped the walk at a boundary and planted one in the tests it was
 * looking at. The rest of the suite was not audited. The readers are
 * `packageManagerOf`, `detectedManager`, `installCommand`, `pnpFileOf` and
 * `checkRuntime`, which calls the others only when it refuses. A test file that
 * calls one is listed here, and it plants `bounded()` so a lockfile above the
 * temp directory is not the answer.
 *
 * A spawned `sigil check` or `sigil build` from this checkout's toolchain is not
 * a reader either: the peer range is `workspace:^`, and `checkRuntime` returns
 * before the walk. The only spawned toolchain with a real range is
 * `toolchainWith()` in `runtime-range.test.ts`.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** A call, as source writes it. The names are separate so this file is not a reader. */
const READERS = [
  'packageManagerOf',
  'detectedManager',
  'installCommand',
  'pnpFileOf',
  'checkRuntime',
].map((name) => new RegExp(`\\b${name}\\s*\\(`, 'u'));

/**
 * Every test file that calls a reader, and why a lockfile above its temp directory
 * is not the result.
 */
const READS: Readonly<Record<string, string>> = {
  'packages/cli/test/runtime-range.test.ts':
    'bounded() on every app whose refusal prints an install line, including a hoisted runtime reached through a symlink',
  'packages/cli/test/runtime-range-followups.test.ts':
    'bounded(), and home mocked to the temp directory unless a test names another',
};

/** Tracked and untracked test files, so a new reader fails before it is committed. */
function testFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    maxBuffer: 1 << 24,
  })
    .toString('utf8')
    .split('\0')
    .filter((name) => /\.test\.tsx?$/u.test(name));
}

function readsManager(source: string): boolean {
  return READERS.some((pattern) => pattern.test(source));
}

describe('a lockfile above the temp directory', () => {
  it('should list every test that reads a package manager from a temp directory', () => {
    const found = testFiles().filter((name) =>
      readsManager(readFileSync(join(root, name), 'utf8'))
    );

    expect(found.sort()).toEqual(Object.keys(READS).sort());

    for (const [name, why] of Object.entries(READS)) {
      expect(why.length, name).toBeGreaterThan(0);
      expect(readFileSync(join(root, name), 'utf8'), name).toContain('bounded(');
    }
  });
});
