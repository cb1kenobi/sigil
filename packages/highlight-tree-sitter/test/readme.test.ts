import { BUILT_IN_LANGUAGES } from '../src/index.js';
import { everything } from './helpers.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The README, asserted rather than described: what it says about the languages and
 * the options is read back out of it and held against the package, so that a language
 * added without a row and an alias listed that does nothing both fail here.
 */
const readme = readFileSync(join(import.meta.dirname, '..', 'README.md'), 'utf8').replaceAll(
  '\r\n',
  '\n'
);

/** The rows of the first table under `heading`, as lists of cells. */
function table(heading: string): string[][] {
  const section = readme.split(`## ${heading}`)[1]?.split('\n## ')[0] ?? '';
  const rows = section
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2);
  expect(rows.length, `no table under "${heading}"`).toBeGreaterThan(0);
  return rows.map((row) =>
    row
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim())
  );
}

describe("the README's own claims", () => {
  it('should name every export', () => {
    const barrel = readFileSync(join(import.meta.dirname, '../src/index.ts'), 'utf8');
    const names = new Set<string>();
    for (const block of barrel.matchAll(/^export (?:type )?\{([^}]*)\}/gm)) {
      for (const name of (block[1] as string).split(',')) {
        if (name.trim()) {
          names.add(name.trim());
        }
      }
    }

    expect(names.size).toBeGreaterThan(5);
    expect([...names].filter((name) => !readme.includes(name))).toStrictEqual([]);
  });

  it('should list every built-in language, and every name it gives one', async () => {
    const highlight = await everything();
    const rows = table('Languages');
    const grammars = rows.map(([, grammar]) => (grammar as string).replaceAll('`', ''));

    expect(grammars.toSorted()).toStrictEqual(BUILT_IN_LANGUAGES.toSorted());
    for (const [names, grammar] of rows) {
      for (const name of (names as string)
        .split(',')
        .map((cell) => cell.trim().replaceAll('`', ''))) {
        // the name is the grammar's, which is the one thing a name can be checked by
        expect(highlight.languages, name).toContain(name);
        expect(highlight.languages, grammar).toContain((grammar as string).replaceAll('`', ''));
      }
    }
  });

  it('should list every option', () => {
    const source = readFileSync(join(import.meta.dirname, '../src/highlighter.ts'), 'utf8');
    const block = source.split('export interface TreeSitterOptions {')[1]?.split('\n}')[0] ?? '';
    const options = [...block.matchAll(/^ {2}(\w+)\??:/gm)].map((match) => match[1]);

    expect(options.toSorted()).toStrictEqual(['captures', 'grammars', 'languages', 'runtime']);
    const documented = table('Options').map(([option]) => (option as string).replaceAll('`', ''));
    expect(documented.toSorted()).toStrictEqual(options.toSorted());
  });
});
