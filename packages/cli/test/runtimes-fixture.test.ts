import { archive, failing, hookedRead, land, origin, packageBin } from './runtimes-fixture.js';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The runtime-cache helpers are one module (SIG-1186).
 *
 * They were copied into each `runtimes-*.test.ts` so the branches that wrote them would not
 * edit one file. A copy is how a digest or a path comes to be spelled twice, and this is what
 * says the copy is gone. A file that names none of them -- the version listing -- is not asked
 * to import the module.
 */

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Helpers a test file must not declare for itself.
 *
 * `const calls = origin(...)` does not match: the name after `const` is `calls`. `function npm`
 * does not match either. `sha256:` in a record is not a declaration of `sha256`.
 */
const DECLARED =
  /\b(?:function|const|let)\s+(?:afterRead|archive|failing|hookedRead|hostFile|land|origin|sha256|sha512|shasums)\b/g;

/**
 * A use of a shared helper. A digest field (`sha256:`, `sha512:`) is stripped first, so a record
 * does not count as a call. The version-listing file names none of these, so it is not required
 * to import the fixture.
 */
const USED =
  /\b(?:afterRead|archive|archivesServed|bunOrigin|failing|hookedRead|hostFile|hostsOrigin|land|nodeOrigin|origin|packageBin|runtimeName|sha256|sha512|shasums)\b/;

/** The old read seam optional-chained its hook. `hookedRead` calls `afterRead.current` instead. */
const SEAM = ['afterRead', '?.('].join('');

describe('the runtime-cache fixture (SIG-1186)', () => {
  it('should keep the runtime archive, the origin and the read seam in one module', () => {
    // fails when an export stops being a function. A rename fails at the import above.
    expect(typeof archive).toBe('function');
    expect(typeof origin).toBe('function');
    expect(typeof land).toBe('function');
    expect(typeof failing).toBe('function');
    expect(typeof hookedRead).toBe('function');
    expect(typeof packageBin).toBe('function');

    const files = readdirSync(here).filter((name) => /^runtimes-.*\.test\.ts$/.test(name));

    // a filter that matched nothing would pass over an empty list
    expect(files.length).toBeGreaterThan(10);

    const copies: string[] = [];

    for (const name of files) {
      const source = readFileSync(join(here, name), 'utf-8');
      const uses = USED.test(source.replace(/\bsha(?:256|512):/g, ''));

      if (uses && !source.includes("from './runtimes-fixture.js'")) {
        copies.push(`${name} uses a fixture helper without importing it`);
      }

      // the name list is the sentence every copied origin spelled for itself
      if (name !== 'runtimes-fixture.test.ts' && source.includes("['darwin', 'linux', 'win']")) {
        copies.push(`${name} spells the Node archive names`);
      }

      const declared = source.match(DECLARED);

      if (declared) {
        copies.push(`${name} defines ${declared.join(', ')}`);
      }

      if (source.includes(SEAM)) {
        copies.push(`${name} keeps its own read seam`);
      }
    }

    expect(copies).toEqual([]);
  });
});
