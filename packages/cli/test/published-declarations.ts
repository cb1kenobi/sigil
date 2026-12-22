import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';

/**
 * Every declaration the published packages ship, found the way a consumer finds it: through
 * each package's `exports` map and its `types` condition (SIG-1233, SIG-1355).
 *
 * Two tests compile a consumer of all of them, one with TypeScript 7 (`declarations.test.ts`)
 * and one with the lowest TypeScript the peer range accepts (`typescript-5.4.test.ts`), and the
 * list of what a consumer can import has one definition so that the two cannot come to
 * disagree about it -- a package or a subpath one of them missed is one nothing compiled.
 */

const here = dirname(fileURLToPath(import.meta.url));

/** The directory holding every package. */
const packagesDir = resolve(here, '../..');

/** A published package, as its manifest describes it. */
export interface PublishedPackage {
  readonly dir: string;
  readonly name: string;
}

/** What a consumer can import from the published packages. */
export interface PublishedDeclarations {
  /** Every package that is not `private`, sorted by directory. */
  readonly published: readonly PublishedPackage[];
  /** A `paths` map: each specifier to the one `.d.mts` its `types` condition names. */
  readonly paths: Record<string, string[]>;
  /** Every specifier, sorted. */
  readonly specifiers: readonly string[];
  /** The packages that contributed at least one specifier, sorted. */
  readonly typed: readonly string[];
}

/**
 * Every declaration path an `exports` value names, under `types`.
 *
 * The map nests: a condition holds another, an array is a fallback list, and
 * `types` is the condition this check reads. A string condition is a runtime
 * path and names no declaration.
 *
 * @param value - An `exports` entry.
 * @returns The distinct declaration paths, relative to the package.
 */
function typeTargets(value: unknown): string[] {
  const found: string[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry);
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (key === 'types' && typeof child === 'string') found.push(child);
      else visit(child);
    }
  };
  visit(value);
  return [...new Set(found)];
}

/**
 * Reads every published package's manifest and says what it lets a consumer import.
 *
 * Asserts as it reads, because each of these is a way for a compile to be green over less than
 * it says: a subpath with two declarations, one that is not built, or one specifier named twice.
 *
 * @returns What the published packages ship.
 */
export function publishedDeclarations(): PublishedDeclarations {
  const published = readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = join(packagesDir, entry.name);
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
        exports?: unknown;
        name: string;
        private?: boolean;
      };
      return { dir, manifest, name: manifest.name };
    })
    .filter(({ manifest }) => manifest.private !== true);

  const paths: Record<string, string[]> = {};
  const specifiers: string[] = [];
  const typed: string[] = [];
  for (const { dir, manifest, name } of published) {
    const exports = manifest.exports;
    if (!exports || typeof exports !== 'object' || Array.isArray(exports)) continue;
    let contributed = false;
    for (const [key, value] of Object.entries(exports)) {
      if (key !== '.' && !key.startsWith('./')) continue;
      const targets = typeTargets(value);
      if (targets.length === 0) continue;
      // `paths` uses the first file that exists, so a second declaration for
      // the same specifier would be compiled as if it were not there
      expect(targets, `${name} ${key}`).toHaveLength(1);
      const file = join(dir, targets[0]!);
      expect(existsSync(file), `${file} is missing; run \`pnpm build\``).toBe(true);
      const specifier = key === '.' ? name : `${name}/${key.slice(2)}`;
      expect(paths[specifier], specifier).toBeUndefined();
      paths[specifier] = [file];
      specifiers.push(specifier);
      contributed = true;
    }
    if (contributed) typed.push(name);
  }
  return {
    published: published.map(({ dir, name }) => ({ dir, name })),
    paths,
    specifiers: specifiers.sort(),
    typed: typed.sort(),
  };
}
