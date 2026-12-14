import { GIT_TEST_TIMEOUT } from './helpers.js';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The budget a test that runs `git` is given (SIG-1214).
 *
 * `GIT_TEST_TIMEOUT` is below what the installer gives one `git` command, so that a `git` that
 * hangs fails the test before the installer's own timeout would end it. The installer's constant
 * is not exported, and exporting it for a test would put a production export in the published
 * package for this one comparison, so the number is read out of the source text -- the way
 * `test/config/readme.test.ts` reads the barrel it checks. The pattern is anchored to the
 * declaration and to its use as the spawn's `timeout`, so a renamed or unused constant fails here
 * rather than comparing against a number nothing applies.
 */
describe('the budget of a test that runs git', () => {
  const here = import.meta.dirname;
  const installer = readFileSync(join(here, '../../../src/extensions/install/git.ts'), 'utf8');

  it('should be below the time the installer gives one git command', () => {
    const declared = /^const GIT_TIMEOUT = ([\d_]+);$/m.exec(installer);

    expect(declared, 'the installer declares GIT_TIMEOUT as a number').not.toBeNull();
    expect(installer, 'the installer spawns git with it').toMatch(/^\s+timeout: GIT_TIMEOUT,$/m);

    const production = Number(declared![1]!.replaceAll('_', ''));

    expect(Number.isInteger(production)).toBe(true);
    expect(GIT_TEST_TIMEOUT).toBeLessThan(production);
  });

  it('should be defined once, by helpers.ts, and by no test file beside it', () => {
    const spelled = readdirSync(here)
      .filter((name) => name.endsWith('.ts') && name !== 'helpers.ts')
      .filter((name) => /^const \w+ = 90_000;$/m.test(readFileSync(join(here, name), 'utf8')));

    expect(spelled).toEqual([]);
  });
});
