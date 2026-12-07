import { COMPONENT_NAMES } from '../src/renderer/component-names.js';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The list a bundler reserves is the components the source declares (SIG-940).
 *
 * `COMPONENT_NAMES` is written out because a published package has no `src/` to
 * scan, which makes this the half that keeps it right as components are added:
 * a component is an exported function whose name is capitalized, so a new one
 * that is not in the list fails here and the message says which.
 */

const src = join(import.meta.dirname, '..', 'src');

/** Every exported function whose name is capitalized, which is what a component is. */
function sourceComponents(): string[] {
  const names = new Set<string>();
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf-8' })) {
    if (file.endsWith('.ts') && !file.endsWith('.d.ts')) {
      for (const match of readFileSync(join(src, file), 'utf-8').matchAll(
        /^export function ([A-Z][A-Za-z0-9_]*)/gm
      )) {
        names.add(match[1]!);
      }
    }
  }
  return [...names].sort();
}

describe('COMPONENT_NAMES', () => {
  it('should name every component the source exports, and nothing else', () => {
    const source = sourceComponents();
    const listed = new Set<string>(COMPONENT_NAMES);

    expect(
      source.filter((name) => !listed.has(name)),
      'a component the list does not reserve: add it to COMPONENT_NAMES'
    ).toEqual([]);
    expect(
      COMPONENT_NAMES.filter((name) => !source.includes(name)),
      'a name in the list that the source no longer exports: remove it'
    ).toEqual([]);
  });

  it('should be sorted, so a merge conflict has one right answer', () => {
    expect([...COMPONENT_NAMES]).toEqual([...COMPONENT_NAMES].sort());
  });

  it('should be frozen, because a bundler is handed the one list', () => {
    expect(Object.isFrozen(COMPONENT_NAMES)).toBe(true);
  });
});
