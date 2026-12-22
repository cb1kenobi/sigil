import { component, tuiTest } from '../src/scaffold/tui.ts';
import { root } from './guides.ts';
import {
  BLOCK_SPECIFIERS,
  guideBlock,
  importBlocks,
  imports,
  skill,
  type Import,
} from './import-block.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The import block a full-screen app starts from (SIG-1270).
 *
 * One definition: the block in `docs/full-screen-apps.md`. The skill carries the same
 * text, and everything else that writes a full-screen app's imports -- `sigil new --tui`
 * and the example the guide quotes -- may take names from those four subpaths only
 * that the block lists, from the subpath the block lists them under. The test reads the
 * block out of the guide rather than holding a copy, so a name that moves is one edit in
 * the guide and a failure here naming whichever place did not follow.
 */

/** What the block lists, by subpath. */
function listed(source: string): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const { names, specifier } of imports(source)) {
    found.set(specifier, new Set([...(found.get(specifier) ?? []), ...names]));
  }
  return found;
}

/**
 * The names a source takes from the four subpaths that the block does not list there.
 *
 * @param source - A file's text.
 * @returns `specifier: name` for each, in source order.
 */
function unlisted(source: string): string[] {
  const block = listed(guideBlock());
  const strays: string[] = [];
  for (const { names, specifier } of imports(source)) {
    if (!BLOCK_SPECIFIERS.includes(specifier)) {
      continue;
    }
    for (const name of names) {
      if (!block.get(specifier)?.has(name)) {
        strays.push(`${specifier}: ${name}`);
      }
    }
  }
  return strays;
}

describe('the import block', () => {
  it('should be one block of four imports, one for each of the four subpaths', () => {
    const found: Import[] = imports(guideBlock());
    expect(found.map(({ specifier }) => specifier)).toEqual(BLOCK_SPECIFIERS);
    // a block that kept only one name a subpath would be a hello world with no way to grow
    for (const { names } of found) {
      expect(names.length).toBeGreaterThan(1);
    }
  });

  it('should list only names the four built subpaths export', async () => {
    const missing: string[] = [];
    for (const { specifier, values } of imports(guideBlock())) {
      const built = (await import(specifier)) as Record<string, unknown>;
      for (const name of values) {
        if (!Object.hasOwn(built, name)) {
          missing.push(`${specifier}: ${name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('should be the same text in the skill as in the guide', () => {
    expect(importBlocks(skill())).toEqual([guideBlock()]);
  });

  it('should be what every app sigil new --tui writes takes its names from', () => {
    const strays: string[] = [];
    for (const language of ['ts', 'js'] as const) {
      for (const syntax of ['jsx', 'ui'] as const) {
        const app = {
          language,
          layout: 'multi',
          linter: 'oxlint',
          manager: 'npm',
          name: 'demo',
          syntax,
          tui: { at: 'root' },
        } as const;
        const files = {
          component: component(app),
          test: tuiTest({ language, name: 'demo', syntax, tui: app.tui }),
        };
        for (const [file, source] of Object.entries(files)) {
          // the scaffold has to import something from the subpaths for this to say anything
          expect(
            imports(source).some(({ specifier }) => BLOCK_SPECIFIERS.includes(specifier))
          ).toBe(true);
          strays.push(...unlisted(source).map((stray) => `${language}/${syntax} ${file} ${stray}`));
        }
      }
    }
    expect(strays).toEqual([]);
  });

  it('should be what the example the guide quotes takes its names from', () => {
    const strays: string[] = [];
    for (const file of ['src/index.ts', 'src/root.tsx', 'src/root.ui.ts', 'src/ui.ts']) {
      const source = readFileSync(join(root, 'examples/hello', file), 'utf-8');
      // and it has to take something from the four, or this has read nothing
      expect(imports(source).some(({ specifier }) => BLOCK_SPECIFIERS.includes(specifier))).toBe(
        true
      );
      strays.push(...unlisted(source).map((stray) => `${file} ${stray}`));
    }
    expect(strays).toEqual([]);
  });
});
