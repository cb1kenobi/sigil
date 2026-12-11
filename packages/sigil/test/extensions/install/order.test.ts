import { installExtension } from '../../../src/extensions/install/index.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { readRecords, sigilPkg } from './helpers.js';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * An upgrade is extract, move the record, remove the old one -- in that order,
 * so that at every instant the record names a directory that is whole.
 *
 * Observed at the one instant that matters: when the record is written. The
 * real `writeAtomic()` still runs; the wrapper only looks at the store first.
 */
const seen: { listing: string[]; whole: boolean }[] = [];

vi.mock('../../../src/config/atomic.js', async (original) => {
  const actual = await original<typeof import('../../../src/config/atomic.js')>();

  return {
    ...actual,
    async writeAtomic(path: string, text: string) {
      const mount = join(path, '..');
      const next = JSON.parse(text) as { path: string };

      seen.push({
        listing: readdirSync(mount).sort(),
        // the directory the new record names is complete when it is named
        whole: existsSync(join(mount, next.path, 'package.json')),
      });

      return actual.writeAtomic(path, text);
    },
  };
});

describe('an upgrade', () => {
  it('should have the new version whole and the old one still there when the record moves', async () => {
    const box = tempDir('sigil-ext-order-');
    const dir = join(box, 'extensions');

    for (const version of ['1.0.0', '1.1.0']) {
      const file = join(box, `${version}.tgz`);

      writeFileSync(file, tgz(sigilPkg('deploy', version)));
      await installExtension(file, { dir });
    }

    expect(seen).toEqual([
      // a first install: nothing before it, and what it names is whole
      { listing: ['1.0.0'], whole: true },
      // an upgrade: both versions, the new one whole, and the record not yet moved
      { listing: ['1.0.0', '1.1.0', 'extension.json'], whole: true },
    ]);
    expect(readdirSync(join(dir, 'deploy')).sort()).toEqual(['1.1.0', 'extension.json']);
    expect(readRecords(dir).deploy!.path).toBe('1.1.0');
  });
});
