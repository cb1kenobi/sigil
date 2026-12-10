import { dist, graphBytes, staticBuiltins, staticGraph } from '../../static-graph.js';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * What `@ttylabs/sigil/extensions/install` costs to import, read off `dist/`.
 *
 * The subpath exists so that **mounting** an extension never loads a fetch, a
 * tar reader or zlib, and the property worth a test is the one a careless
 * `import` breaks: `index.ts` loads the installer through `import()`, and a
 * static import of it -- from the command, from a re-export -- would put all of
 * it behind every program that mounts the commands. The size ceiling in
 * `test/dist.test.ts` would catch that eventually; this says what it is.
 */
describe('the extensions/install entry', () => {
  const entry = 'extensions/install.mjs';

  /** Every shipped chunk that carries a marker, which is how a module is found without a name. */
  function carriers(marker: string): string[] {
    return readdirSync(dist)
      .filter(
        (name) => name.endsWith('.mjs') && readFileSync(join(dist, name), 'utf8').includes(marker)
      )
      .sort();
  }

  it('should load no tar reader, no zlib and no fetch at import', () => {
    const graph = staticGraph(entry);

    // the markers are a refusal's own words and a call that is the installer's: the
    // reader's, the store's and the fetch's, none of which may be in what loads
    for (const marker of [
      'is a symbolic link',
      'node:zlib',
      'No extension is installed',
      'registry has no package',
    ]) {
      expect(
        [...graph].filter((name) => readFileSync(join(dist, name), 'utf8').includes(marker)),
        marker
      ).toEqual([]);
    }

    expect(staticBuiltins(graph)).toEqual(['node:crypto', 'node:fs']);
  });

  it('should have the installer in a chunk of its own, one `import()` away', () => {
    const graph = staticGraph(entry);

    // presence: a test that finds nothing proves nothing, and the installer is shipped
    const reader = carriers('is a symbolic link');

    expect(reader).not.toEqual([]);
    expect(reader.filter((name) => graph.has(name))).toEqual([]);
    expect(readFileSync(join(dist, entry), 'utf8')).toMatch(/import\(`\.\.\/install-[^`]*\.mjs`\)/);
  });

  it('should not be on the root entry or the mount path', () => {
    expect([...staticGraph('index.mjs')].filter((name) => name.includes('install-'))).toEqual([]);
    expect(
      carriers('is a symbolic link').filter((name) => staticGraph('index.mjs').has(name))
    ).toEqual([]);
  });

  it('should stay small, since it is only the commands and the kernel', () => {
    // 17,416 B as of SIG-1013, which exports the range reader here for the build; the installer
    // behind the `import()` is 79,913 B, so 24 KiB still fails the day it is pulled on
    expect(graphBytes(staticGraph(entry))).toBeLessThan(24 * 1024);
  });
});
