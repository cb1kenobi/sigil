import { assertBuildsCurrent, LINKED_PACKAGES, newestFile, staleBuilds } from './build-check.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * A repository with one package, whose files have the times given, in seconds.
 *
 * @param {{ src?: number, dist?: number | null }} times
 */
function repository({ src = 1000, dist = 2000 }) {
  const root = mkdtempSync(join(tmpdir(), 'bench-build-'));
  dirs.push(root);
  const file = (path, seconds) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), 'x');
    utimesSync(join(root, path), seconds, seconds);
  };
  file('packages/sigil/src/index.ts', src);
  file('packages/sigil/src/deep/more/leaf.ts', src - 100);
  if (dist !== null) {
    file('packages/sigil/dist/index.mjs', dist);
  }
  return root;
}

describe('staleBuilds', () => {
  it('should accept a dist that is newer than its src', () => {
    expect(staleBuilds({ root: repository({}), packages: ['sigil'] })).toStrictEqual([]);
  });

  it('should accept a dist built in the same second as the last edit', () => {
    expect(staleBuilds({ root: repository({ dist: 1000 }), packages: ['sigil'] })).toStrictEqual(
      []
    );
  });

  it('should refuse a dist that is older than a file deep in src, and name the file', () => {
    const root = repository({ dist: 500 });
    // only the nested file is newer than the build, so the walk has to go down to it
    utimesSync(join(root, 'packages/sigil/src/deep/more/leaf.ts'), 3000, 3000);

    const [problem, ...rest] = staleBuilds({ root, packages: ['sigil'] });

    expect(rest).toStrictEqual([]);
    expect(problem).toMatch(/^packages\/sigil\/dist is older than packages\/sigil\/src: /);
    expect(problem).toContain(join('deep', 'more', 'leaf.ts'));
  });

  it('should refuse a package with no dist', () => {
    expect(staleBuilds({ root: repository({ dist: null }), packages: ['sigil'] })).toStrictEqual([
      'packages/sigil/dist is missing or empty',
    ]);
  });

  it('should say what to do about it, and what to do when that does not work', () => {
    expect(() =>
      assertBuildsCurrent({ root: repository({ dist: 500 }), packages: ['sigil'] })
    ).toThrow(
      /Refusing to benchmark a stale build[\s\S]*Run `pnpm build` at the repository root[\s\S]*delete the dist directory/
    );
  });

  it('should find no file in a directory that is not there', () => {
    expect(newestFile(join(tmpdir(), 'bench-no-such-directory-xyz')).time).toBe(0);
  });
});

describe('LINKED_PACKAGES', () => {
  it('should be exactly the packages package.json links', () => {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const linked = Object.values({ ...manifest.dependencies, ...manifest.devDependencies })
      .filter((spec) => spec.startsWith('link:../packages/'))
      .map((spec) => spec.slice('link:../packages/'.length))
      .sort();

    expect([...LINKED_PACKAGES].sort()).toStrictEqual(linked);
  });
});
