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
 * Constants a file imports, or never mentions. A local declaration of either is still a copy.
 *
 * The version listing spells `'9.9.9'` beside a literal `major: 9` and does not import the
 * fixture, so a use of the name does not demand one.
 */
const CONSTANTS: readonly string[] = ['LINUX', 'VERSION'];

/** Value exports. An `export interface` is a type, and a local interface is not a second helper. */
const fixtureExports = (source: string): string[] => {
  const names = [
    ...source.matchAll(/^export (?:async )?function (\w+)/gm),
    ...source.matchAll(/^export const (\w+)/gm),
  ].flatMap((hit) => (hit[1] === undefined ? [] : [hit[1]]));

  if (names.length === 0) {
    throw new Error('runtimes-fixture.ts exports nothing the guard can see');
  }

  return names;
};

/**
 * One list, two patterns. The declaration pattern is every export. The use pattern is that list
 * without the two constants.
 *
 * `const calls = origin(...)` does not match: the name after `const` is `calls`. `function npm`
 * does not match either. `sha256:` in a record is not a declaration of `sha256`.
 */
const patterns = (names: readonly string[]): { declared: RegExp; used: RegExp } => {
  const used = names.filter((name) => !CONSTANTS.includes(name));

  if (used.length === 0) {
    throw new Error('runtimes-fixture.ts has no helper the use check can see');
  }

  return {
    declared: new RegExp(`\\b(?:function|const|let|var)\\s+(?:${names.join('|')})\\b`, 'g'),
    used: new RegExp(`\\b(?:${used.join('|')})\\b`),
  };
};

const fixture = readFileSync(join(here, 'runtimes-fixture.ts'), 'utf-8');
const exported = fixtureExports(fixture);
const { declared: DECLARED, used: USED } = patterns(exported);

/** The old read seam optional-chained its hook. `hookedRead` calls `afterRead.current`. */
const SEAM = ['afterRead', '?.('].join('');

/**
 * The keyword and the name stay apart in this file. The guard reads the file back, and a
 * declaration written out in full would be a copy of the helper it is describing.
 */
const spelled = (keyword: string, name: string, gap = ' '): string => [keyword, name].join(gap);

describe('the runtime-cache fixture (SIG-1186)', () => {
  it('should keep the runtime archive, the origin and the read seam in one module', () => {
    // fails when an export stops being a function. A rename fails at the import above.
    expect(typeof archive).toBe('function');
    expect(typeof origin).toBe('function');
    expect(typeof land).toBe('function');
    expect(typeof failing).toBe('function');
    expect(typeof hookedRead).toBe('function');
    expect(typeof packageBin).toBe('function');

    const unrecognized = (fixture.match(/^export .+$/gm) ?? []).filter(
      (line) => !/^export (?:(?:async )?function |const |interface )/.test(line)
    );

    expect(unrecognized).toEqual([]);
    expect(exported).toEqual(
      expect.arrayContaining([
        'LINUX',
        'VERSION',
        'afterRead',
        'archive',
        'archivesServed',
        'bunOrigin',
        'failing',
        'hookedRead',
        'hostFile',
        'hostsOrigin',
        'land',
        'nodeOrigin',
        'origin',
        'packageBin',
        'runtimeName',
        'sha256',
        'sha512',
        'shasums',
      ])
    );

    const files = readdirSync(here).filter((name) => /^runtimes-.*\.test\.ts$/.test(name));

    // a filter that matched nothing would pass over an empty list
    expect(files.length).toBeGreaterThan(10);

    const copies: string[] = [];

    for (const name of files) {
      const source = readFileSync(join(here, name), 'utf-8');
      // `sha256:` is stripped first, so a digest field is not a use
      const uses = USED.test(source.replace(/\bsha(?:256|512):/g, ''));

      if (uses && !source.includes("from './runtimes-fixture.js'")) {
        copies.push(`${name} uses a fixture helper without importing it`);
      }

      // the name list is the sentence every copied origin spelled for itself
      if (name !== 'runtimes-fixture.test.ts' && source.includes("['darwin', 'linux', 'win']")) {
        copies.push(`${name} spells the Node archive names`);
      }

      const found = source.match(DECLARED);

      if (found) {
        copies.push(`${name} defines ${found.join(', ')}`);
      }

      if (source.includes(SEAM)) {
        copies.push(`${name} keeps its own read seam`);
      }
    }

    expect(copies).toEqual([]);
  });

  it('should refuse a local declaration of every fixture export, including a var', () => {
    const hit = (keyword: string, name: string, gap = ' '): string[] | null =>
      spelled(keyword, name, gap).match(DECLARED);

    expect(hit('const', 'runtimeName')).toEqual([spelled('const', 'runtimeName')]);
    expect(hit('function', 'packageBin')).toEqual([spelled('function', 'packageBin')]);
    expect(hit('function', 'nodeOrigin')).toEqual([spelled('function', 'nodeOrigin')]);
    expect(hit('const', 'VERSION')).toEqual([spelled('const', 'VERSION')]);
    expect(hit('const', 'LINUX')).toEqual([spelled('const', 'LINUX')]);
    expect(hit('var', 'archivesServed')).toEqual([spelled('var', 'archivesServed')]);
    expect(hit('let', 'bunOrigin')).toEqual([spelled('let', 'bunOrigin')]);
    expect(hit('function', 'origin', '  ')).toEqual([spelled('function', 'origin', '  ')]);

    const asyncFailing = ['export async', spelled('function', 'failing')].join(' ');

    expect(asyncFailing.match(DECLARED)).toEqual([spelled('function', 'failing')]);
    expect(spelled('const', 'calls').match(DECLARED)).toBeNull();
    expect(spelled('function', 'npm').match(DECLARED)).toBeNull();

    // a destructure names the helper, so the use check counts it and the declaration check does not
    expect('const { land } = x'.match(DECLARED)).toBeNull();
    expect(USED.test('const { land } = x')).toBe(true);
    expect(USED.test('VERSION')).toBe(false);
    expect(USED.test('LINUX')).toBe(false);
  });
});
