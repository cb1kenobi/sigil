import { dist } from './static-graph.js';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * What each export is called and where it lives, as built (SIG-1226).
 *
 * SIG-1115 settled three things about the shape of the exports map that are cheap to hold
 * and breaking to change after 1.0: no subpath has a default export, `./themes` is
 * `./theme/presets`, and a name is exported from one subpath rather than two. Reads
 * `dist/`, so it needs a build first, like `dist.test.ts`.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')) as {
  exports: Record<string, { default: string }>;
};

/** Every published subpath but `package.json`, which is not a module. */
const subpaths = Object.keys(pkg.exports).filter((key) => key !== './package.json');

/** A built entry's exports, by its subpath. */
async function load(subpath: string): Promise<Record<string, unknown>> {
  const file = join(root, pkg.exports[subpath]!.default);
  return (await import(pathToFileURL(file).href)) as Record<string, unknown>;
}

describe('no default export', () => {
  it.each(subpaths)('should export nothing as default from %s', async (subpath) => {
    // every importer uses the named export, and no other subpath has a default: a
    // default is a second spelling of a name the entry already exports, and the one an
    // `import x from` writes is not the one a `{ x }` does
    expect(Object.keys(await load(subpath))).not.toContain('default');
  });
});

describe('the themes the framework ships', () => {
  it('should live at ./theme/presets and nowhere else', async () => {
    expect(Object.keys(pkg.exports)).toContain('./theme/presets');
    expect(Object.keys(pkg.exports)).not.toContain('./themes');
    expect(existsSync(join(dist, 'themes.mjs'))).toBe(false);
    expect(await load('./theme/presets')).toHaveProperty('VIOLET');
  });
});

/** A name, the one subpath that exports it, and the ones that must not. */
const HOMES: ReadonlyArray<readonly [name: string, home: string, elsewhere: readonly string[]]> = [
  ['FRAMEWORK_CSS', './theme', ['./components']],
  ['frameworkSheet', './theme', ['./components']],
  ['parseTheme', './theme', ['./components']],
  ['themedCascade', './theme', ['./components']],
  ['TOKEN_ROLE', './theme', ['./components', './components/prompt']],
  ['ESCAPE_TIMEOUT', './input', ['./components', './components/prompt']],
  ['seeded', './canvas', ['./components', './components/decrypt']],
  // `./components/keys` is also a home for `isAbort`, because the menu and the modal
  // `sigil add` copies import it from there; the barrel is the one that is not
  ['isAbort', './input', ['./components']],
  ['isStreamGone', './output', ['./terminal']],
];

describe('one home per export', () => {
  it.each(HOMES)('should export %s from %s alone', async (name, home, elsewhere) => {
    expect(await load(home), `${home} lacks ${name}`).toHaveProperty(name);
    for (const subpath of elsewhere) {
      expect(await load(subpath), `${subpath} exports ${name}`).not.toHaveProperty(name);
    }
  });
});
