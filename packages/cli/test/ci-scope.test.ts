import { walk } from '../src/build/walk.ts';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'oxc-parser';
import { describe, expect, it } from 'vitest';

/**
 * `scripts/ci-scope.mjs` decides whether a pull request runs the nine-job
 * package matrix. Run as CI runs it: changed paths on stdin, `packages=...`
 * on stdout.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const script = resolve(root, 'scripts/ci-scope.mjs');

function scope(files: string[]): string {
  const result = spawnSync(process.execPath, [script], {
    input: files.join('\n') + '\n',
    encoding: 'utf8',
  });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return result.stdout;
}

describe('the CI scope', () => {
  it('should skip the package matrix for a PR that changes only the website', () => {
    expect(
      scope([
        'website/src/app/page.tsx',
        'website/src/components/site-header.tsx',
        'website/README.md',
      ])
    ).toBe('packages=false\n');
  });

  it('should run the package matrix when a package changes', () => {
    expect(scope(['website/src/app/page.tsx', 'packages/sigil/src/index.ts'])).toBe(
      'packages=true\n'
    );
  });

  it('should run the package matrix for a change outside both', () => {
    for (const file of ['pnpm-lock.yaml', '.github/workflows/test.yml', 'demos/README.md']) {
      expect(scope([file])).toBe('packages=true\n');
    }
  });

  it('should run the package matrix for the website files the package suite reads', () => {
    for (const file of [
      'website/src/reference/build.md',
      'website/package.json',
      'website/turbo.json',
      'website/public/recordings/chat.cast',
      'website/public/brand/sigil-lockup-dark.svg',
      'website/src/lib/site.ts',
      'website/src/content/home/hero-app.mjs',
      'website/public/home/hero.cast',
    ]) {
      expect(scope([file])).toBe('packages=true\n');
    }
  });

  it('should not mistake a sibling of a website file the suite reads for it', () => {
    expect(scope(['website/src/reference-page.tsx', 'website/package.json.bak'])).toBe(
      'packages=false\n'
    );
  });

  it('should skip the package matrix when nothing changed', () => {
    expect(scope([])).toBe('packages=false\n');
  });

  it('should be what the workflow gates the package matrix on', () => {
    const workflow = readFileSync(resolve(root, '.github/workflows/test.yml'), 'utf8');
    expect(workflow).toContain('node scripts/ci-scope.mjs >> "$GITHUB_OUTPUT"');
    expect(workflow).toContain("if: needs.changes.outputs.packages == 'true'");
    // The package tests that read all of the site run outside the matrix.
    expect(workflow).toContain('vitest run packages/sigil/test/sources.test.ts');
  });

  it('should run the tests that read all of the website in the check job', () => {
    const workflow = readFileSync(resolve(root, '.github/workflows/test.yml'), 'utf8');
    const job = workflow.slice(workflow.indexOf('\n  check:'), workflow.indexOf('\n  test:'));

    for (const [file, read] of Object.entries(READERS)) {
      if (read === 'check') {
        expect(job, file).toContain(file);
      }
    }

    // `vitest -t` with a name that matches no test skips them all and passes
    const name = 'should hash every file that a type-check task compiles';
    expect(job).toContain(`cli.test.ts -t '${name}'`);
    expect(readFileSync(resolve(root, 'packages/cli/test/cli.test.ts'), 'utf8')).toContain(
      `it('${name}'`
    );
  });
});

/**
 * What each package test file holds that can reach the website: the string
 * literals that name `website` as a path segment or run `git ls-files`, read off
 * the syntax tree so that a comment or a sentence about the site is not one.
 *
 * A file that is `'check'` runs whole in the `check` job, so what it reads does
 * not matter. Any other has its literals written out, and a new file or a new
 * literal fails `should know every test that can read the website`. The answer is
 * one of three: list the file it reads in `PACKAGE_READS`, run the test in the
 * `check` job, or say here why a website change cannot break it.
 *
 * What this cannot see is a walk down from the repository root that neither
 * names the site nor asks git, or a path built from a literal already here.
 */
const READERS: Readonly<Record<string, 'check' | readonly string[]>> = {
  'packages/cli/test/agents-index.test.ts': 'check',
  // `PACKAGE_READS` has it
  'packages/cli/test/agents.test.ts': ['website/src/lib/site.ts'],
  // `website/package.json` and `turbo.json` are in `PACKAGE_READS`, the `check`
  // job runs its type-check hash test by name, and the rest is about other files
  'packages/cli/test/cli.test.ts': [
    'git ls-files',
    'git ls-files -z --others --exclude-standard',
    "git ls-files -z --others --ignored --exclude-standard | grep -zvE '^packages/[^/]+/(dist|registry)/'",
    'website',
    'website/package.json',
  ],
  // `website/src/reference/` is in `PACKAGE_READS`
  'packages/cli/test/command-surface.test.ts': ['website'],
  'packages/cli/test/copy-fixture.test.ts': 'check',
  'packages/cli/test/implicit-any.test.ts': 'check',
  'packages/cli/test/latch-across-await.test.ts': 'check',
  'packages/cli/test/mcp-setup.test.ts': 'check',
  // `website/public/recordings/` is in `PACKAGE_READS`
  'packages/cli/test/recordings.test.ts': ['website/public/recordings'],
  // a made-up home directory that a recording draws, not a read
  'packages/cli/test/recordings/disk-usage.ts': [
    '/Projects/website/.next/cache/webpack.pack',
    '/Projects/website/.next/server/app.js',
    '/Projects/website/node_modules/',
    '/Projects/website/node_modules/',
    '/Projects/website/src/index.tsx',
  ],
  // both are in `PACKAGE_READS`
  'packages/cli/test/recordings/home-hero.ts': [
    '../../../../website/public/home/hero.cast',
    '../../../../website/src/content/home/hero-app.mjs',
  ],
  'packages/cli/test/temp-manager.test.ts': 'check',
  // `website/public/recordings/` is in `PACKAGE_READS`
  'packages/screenshot/test/readme-image.ts': ['website/public/recordings'],
  'packages/sigil/test/executable.test.ts': 'check',
  'packages/sigil/test/markdown-links.test.ts': 'check',
  'packages/sigil/test/sources.test.ts': 'check',
};

/** `website` as a whole segment of a path, or a `git ls-files`. */
const REACHES = /(?:^|\/)website(?:\/|$)|\bls-files\b/u;

function reaching(): Record<string, string[]> {
  const found: Record<string, string[]> = {};

  for (const pkg of readdirSync(join(root, 'packages'))) {
    let names: string[];
    try {
      names = readdirSync(join(root, 'packages', pkg, 'test'), {
        recursive: true,
        encoding: 'utf8',
      });
    } catch {
      continue;
    }

    for (const name of names) {
      const path = join(root, 'packages', pkg, 'test', name);
      const file = relative(root, path).split(sep).join('/');

      if (
        !/\.[cm]?[jt]sx?$/u.test(file) ||
        file.includes('/node_modules/') ||
        path === fileURLToPath(import.meta.url)
      ) {
        continue;
      }

      const source = readFileSync(path, 'utf8');
      // parsing every test file would take most of a second
      if (!/website|ls-files/u.test(source)) {
        continue;
      }

      const literals: string[] = [];
      walk(parseSync(path, source).program, (node) => {
        const value =
          node.type === 'Literal'
            ? node.value
            : node.type === 'TemplateElement'
              ? node.value.cooked
              : undefined;
        if (typeof value === 'string' && REACHES.test(value)) {
          literals.push(value);
        }
        return true;
      });

      if (literals.length > 0) {
        found[file] = literals.sort();
      }
    }
  }

  return found;
}

describe('the package tests that read the website', () => {
  it('should know every test that can read the website', () => {
    const found = Object.entries(reaching()).map(([file, literals]) => [
      file,
      READERS[file] === 'check' ? 'check' : literals,
    ]);

    expect(Object.fromEntries(found)).toStrictEqual(READERS);
  });
});
