import { links } from '../../sigil/test/markdown-reader.ts';
import { packList } from './pack-list.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Every relative link in the markdown a tarball carries lands in that tarball
 * (SIG-1111).
 *
 * `docs/full-screen-apps.md` linked `../src/components/panel.ts` and a dozen
 * more, `examples/hello` and the rest of `examples/`, and `getting-started.md`
 * linked the toolchain's README as `../../cli/README.md`. Each resolves in the
 * repository and in no install: `src/` is not in `files`, the other packages are
 * somebody else's tarball, and `examples/` and `demos/` are not published at
 * all. npmjs.com rewrites a README's relative links, and nothing rewrites
 * `docs/` -- which is what an agent reads out of `node_modules`, where a link
 * that goes nowhere is a misleading one. 39 of them were found, in five
 * packages, by resolving every link in each packed tarball.
 *
 * A link that leaves its package is the repository's own address on `main`, so
 * `markdown-links.test.ts` reads it back into the repository and holds it to a
 * file, a form and a heading; this is the other half, that what stays relative
 * stays inside. What it is read against is `pnpm pack --dry-run --json`, which
 * is the publisher's own list, and not the manifests' `files`: `skills.test.ts`
 * does that for the skills, and `files` is not the only way a file stays out.
 *
 * What is read is what `markdown-links.test.ts` reads: inline links, images and
 * reference definitions outside code. An HTML `href` or `src` is not, since
 * nothing shipped uses one (`docs/errors.md` has one inside a code sample).
 *
 * The limit is `main`. A link pinned to a release would need the version at
 * pack time and there is no tag scheme to name one by, so a link written here
 * describes the file as it is on the default branch rather than as it was in
 * the version installed. That is recorded under "A tarball's markdown links
 * only to what the tarball holds" in `packages/cli/AGENTS.md`.
 *
 * The markdown and manifests it reads are in no turbo `inputs`, and need not be: turbo runs `build`
 * and `type-check` only, and this file runs under vitest, which nothing caches, so a broken link
 * fails the next run. Listing them would make a README edit move `@ttylabs/cli#build`, which the
 * root `AGENTS.md` records as moving no task hash. `../sigil/test/markdown-reader.ts` is in that
 * package's inputs because `tsc` compiles it, not because this test reads it.
 */

const packagesDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * What is wrong with each link in one packed markdown file.
 *
 * @param file - The file's path inside the tarball.
 * @param text - Its contents.
 * @param packed - Every path in the tarball.
 * @returns One line per link that does not land, naming the line.
 */
function broken(file: string, text: string, packed: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  for (const { line, target } of links(text.replace(/\r\n/g, '\n'))) {
    // a scheme is another site's, and a fragment alone is this file's own
    if (/^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith('#')) {
      continue;
    }
    let path: string;
    try {
      const hash = target.indexOf('#');
      path = decodeURI(hash === -1 ? target : target.slice(0, hash));
    } catch {
      problems.push(`${file}:${line}: (${target}) is not a well-formed URL`);
      continue;
    }
    if (posix.isAbsolute(path)) {
      problems.push(
        `${file}:${line}: (${target}) is absolute, which npm and GitHub read differently`
      );
      continue;
    }
    // `.` is the package's own root, which is the tarball itself
    const resolved = posix.join(posix.dirname(file), path).replace(/\/$/, '');
    // a directory is in the tarball if anything under it is
    const lands =
      resolved === '.' ||
      packed.has(resolved) ||
      [...packed].some((name) => name.startsWith(`${resolved}/`));
    if (!lands) {
      problems.push(`${file}:${line}: (${target}) points at ${resolved}, which the tarball lacks`);
    }
  }
  return problems;
}

describe('the links in what a package publishes', () => {
  const published = readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = join(packagesDir, entry.name);
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as {
        name: string;
        private?: boolean;
      };
      return { dir, name: manifest.name, private: manifest.private === true };
    })
    .filter(({ private: hidden }) => !hidden);

  it('should find every package it means to check', () => {
    // a scan that stopped finding them would pass everything below by checking nothing
    expect(published.map(({ name }) => name).sort()).toStrictEqual([
      '@ttylabs/cli',
      '@ttylabs/config-xml',
      '@ttylabs/config-yaml',
      '@ttylabs/create-sigil',
      '@ttylabs/highlight-tree-sitter',
      '@ttylabs/mcp',
      '@ttylabs/pty',
      '@ttylabs/screenshot',
      '@ttylabs/sigil',
    ]);
  });

  it.each(published.map(({ dir, name }) => [name, dir] as const))(
    'should link only to files it ships, or to the repository: %s',
    (_name, dir) => {
      const packed = new Set(packList(dir));
      const markdown = [...packed].filter((name) => name.endsWith('.md'));
      expect(markdown, 'a README at least').toContain('README.md');

      const dead = markdown.flatMap((name) =>
        broken(name, readFileSync(join(dir, name), 'utf-8'), packed)
      );
      expect(dead, dead.join('\n')).toStrictEqual([]);
    }
  );

  it('should read the guides, so that the check above is testing something', () => {
    const dir = join(packagesDir, 'sigil');
    const packed = packList(dir);
    const guides = packed.filter((name) => /^docs\/[^/]+\.md$/.test(name));
    expect(guides).toContain('docs/full-screen-apps.md');
    expect(guides).toContain('docs/getting-started.md');

    // links that stay inside the tarball and links that leave it, both: a reader
    // that found only one kind would pass the test above for the wrong reason
    let inside = 0;
    let outside = 0;
    for (const name of guides) {
      for (const { target } of links(readFileSync(join(dir, name), 'utf-8'))) {
        if (target.startsWith('https://github.com/cb1kenobi/sigil/')) {
          outside++;
        } else if (!/^[a-z][a-z\d+.-]*:/i.test(target) && !target.startsWith('#')) {
          inside++;
        }
      }
    }
    expect(inside).toBeGreaterThan(20);
    expect(outside).toBeGreaterThan(20);
  });

  it('should name a link the tarball lacks', () => {
    const packed = new Set(['README.md', 'docs/a.md', 'docs/b.md', 'dist/index.mjs']);
    const text = [
      '[sibling](./b.md#top) and [up](../README.md) and [dir](../dist/) and [out](https://example.com)',
      '[counted](../src/panel.ts) is not in `[code](../src/code.ts)`:',
      '```md',
      '[fenced](../src/fenced.ts)',
      '```',
      '[missing](../src/panel.ts)',
      '[above](../../cli/README.md#x)',
      '[rooted](/docs/a.md)',
      '[external](https://github.com/cb1kenobi/sigil/blob/main/packages/cli/README.md)',
      '[here](#heading)',
      '[root](./)',
    ].join('\n');

    expect(broken('docs/a.md', text, packed)).toStrictEqual([
      'docs/a.md:2: (../src/panel.ts) points at src/panel.ts, which the tarball lacks',
      'docs/a.md:6: (../src/panel.ts) points at src/panel.ts, which the tarball lacks',
      'docs/a.md:7: (../../cli/README.md#x) points at ../cli/README.md, which the tarball lacks',
      'docs/a.md:8: (/docs/a.md) is absolute, which npm and GitHub read differently',
    ]);
  });
});
