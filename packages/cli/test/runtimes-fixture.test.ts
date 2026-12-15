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
 * says the copy is gone.
 */

const here = dirname(fileURLToPath(import.meta.url));

describe('the runtime-cache fixture (SIG-1186)', () => {
  it('should keep the runtime archive, the origin and the read seam in one module', () => {
    // the module the files import is the one that holds the helpers, not a barrel that
    // re-exports a copy still sitting beside it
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

      if (!source.includes("from './runtimes-fixture.js'")) {
        copies.push(`${name} does not import the fixture`);
      }

      // this file names the list in order to forbid it; the forbid is about the other files
      if (name === 'runtimes-fixture.test.ts') {
        continue;
      }

      // the name list is the sentence every copied origin spelled for itself
      if (source.includes("['darwin', 'linux', 'win']")) {
        copies.push(`${name} spells the Node archive names`);
      }

      if (/function archive\(/.test(source) || /function origin\(/.test(source)) {
        copies.push(`${name} defines archive() or origin()`);
      }

      if (/function land\(/.test(source) || /function failing\(/.test(source)) {
        copies.push(`${name} defines land() or failing()`);
      }
    }

    expect(copies).toEqual([]);
  });
});
