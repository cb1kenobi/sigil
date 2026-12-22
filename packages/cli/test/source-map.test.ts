import { originalPosition } from '../src/build/source-map.ts';
import MagicString from 'magic-string';
import { describe, expect, it } from 'vitest';

describe('originalPosition', () => {
  /** A map from `source` with `from`..`to` removed, as a fold writes one. */
  function removing(source: string, from: number, to: number) {
    const edited = new MagicString(source);
    edited.remove(from, to);
    return {
      code: edited.toString(),
      map: edited.generateMap({ hires: true, includeContent: true, source: 'mod.js' }),
    };
  }

  it('should put a position below deleted lines back on the line it was written on', () => {
    const source = 'const a = [\n  1,\n  2,\n];\nconst read = getFeature;\n';
    const { code, map } = removing(source, source.indexOf('  1,'), source.indexOf('];'));

    expect(code.split('\n')[2]).toBe('const read = getFeature;');
    expect(originalPosition(map, { column: 14, line: 3 })).toEqual({ column: 14, line: 5 });
  });

  it('should put a column after a deletion on the same line back where it was', () => {
    const source = 'f({ a: 1 }, { b: 2 }); g;\n';
    const { map } = removing(source, source.indexOf('{ a'), source.indexOf('{ b'));

    // `g` is at column 14 of what is left and column 24 of the source
    expect(originalPosition(map, { column: 14, line: 1 })).toEqual({ column: 24, line: 1 });
  });

  it('should say nothing of a line the map has no segment for', () => {
    expect(originalPosition({ mappings: 'AAAA;;AACA' }, { column: 1, line: 2 })).toBeUndefined();
    expect(originalPosition({ mappings: '' }, { column: 1, line: 1 })).toBeUndefined();
  });
});
