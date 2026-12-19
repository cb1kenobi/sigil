import { unsafeCache } from './cache-guard.ts';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The runtime cache a test reaches is never the developer's (SIG-1298).
 *
 * `package-prompt-tty.test.ts` spawned `sigil package` with `{ ...process.env }`, and the child
 * read the cache from `XDG_CACHE_HOME` or, with none, from `~/Library/Caches`: it moved the
 * last-use marker of a Bun the machine had cached, and fetched one the machine did not have. So
 * `test/setup.ts` sets a cache of the file's own, and these pin that, and the check that stops a
 * test from taking it away.
 */

const here = dirname(fileURLToPath(import.meta.url));

describe('the runtime cache a test reaches', () => {
  it('should be inside the temporary directory, for a child given process.env unchanged', () => {
    // the spawn every test here writes first, which is what the defect was: nothing is set on
    // top of `process.env`, so whatever `test/setup.ts` made of it is all the child has
    const said = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        "import { cache } from '@ttylabs/sigil/paths'; process.stdout.write(cache() ?? '');",
      ],
      { cwd: resolve(here, '..'), encoding: 'utf-8', env: { ...process.env } }
    );

    expect(said).not.toBe('');
    expect(unsafeCache({ XDG_CACHE_HOME: said })).toBeUndefined();
  });

  it('should be a directory this file owns, which setup.ts made for it', () => {
    expect(unsafeCache(process.env)).toBeUndefined();
    expect(process.env.XDG_CACHE_HOME).toContain('sigil-xdg-cache-');
  });
});

describe('unsafeCache()', () => {
  const base = join(tmpdir(), 'base');

  it('should accept a cache inside the base', () => {
    expect(unsafeCache({ XDG_CACHE_HOME: join(base, 'cache') }, base)).toBeUndefined();
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
  ])('should refuse a cache that is %s, which is the platform default', (_name, value) => {
    expect(unsafeCache({ XDG_CACHE_HOME: value }, base)).toContain('not set');
  });

  it('should refuse a cache outside the base, and the base itself', () => {
    expect(unsafeCache({ XDG_CACHE_HOME: join(dirname(base), 'elsewhere') }, base)).toContain(
      'not an absolute path inside'
    );
    expect(unsafeCache({ XDG_CACHE_HOME: base }, base)).toContain('not an absolute path inside');
  });

  it('should refuse a relative cache, which the paths module would ignore', () => {
    expect(unsafeCache({ XDG_CACHE_HOME: 'cache' }, base)).toContain('not an absolute path inside');
  });
});
