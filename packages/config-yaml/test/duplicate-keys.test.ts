import { growthOf } from '../../sigil/test/growth.js';
import { yaml } from '../src/index.js';
import { file, read } from './helpers.js';
import { describe, expect, it } from 'vitest';

/**
 * SIG-1410: duplicate keys were found by `yaml`'s `uniqueKeys`, which compares
 * every pair of keys in a mapping, so reading a large one took quadratic time.
 */

/** A mapping of `keys` distinct keys. */
function mapping(keys: number): string {
  return Array.from({ length: keys }, (_, i) => `setting_${i}: 1\n`).join('');
}

/** A file, and where `yaml`'s own check reported its repeated key. */
const DUPLICATES: [string, string, number, number][] = [
  ['the same key', 'a: 1\na: 2\n', 2, 1],
  ['a number and a string', '1: a\n"1": b\n', 2, 1],
  ['two spellings of a number', '16: a\n0x10: b\n', 2, 1],
  ['NaN and the string', '.nan: a\n"NaN": b\n', 2, 1],
  ['two null keys', 'null: a\n~: b\n', 2, 1],
  ['two empty keys', ': a\n: b\n', 2, 1],
  ['two explicit empty keys', '?\n: a\n?\n: b\n', 4, 1],
  ['two empty keys in a flow map', '{: a, : b}\n', 1, 7],
  ['an anchored key', 'a: 1\n&z a: 2\n', 2, 4],
  ['a tagged key', 'a: 1\n!!str a: 2\n', 2, 7],
  ['a flow map', '{a: 1, b: 2, a: 3}\n', 1, 14],
  // `yaml` reports these at the end of what precedes the key, not at the key
  ['after an empty value', 'b:\nb: 1\n', 1, 3],
  ['after a nested empty value', 'o:\n  b:\n  b: 1\n', 2, 5],
  ['after a key with no value', 'a: x\n? b\nb: 1\n', 3, 1],
  // which of two is first: a flow map checks a key after its value, a block map
  // before it
  ['in a flow value of a repeat', 'true: {~: {a: 1}, ~: {: 1, : 2}}\n', 1, 28],
  ['before the outer repeat', 'a:\n  k: 1\n  k: 2\na: 3\n', 3, 3],
  ['after the outer repeat', 'a: 1\na:\n  k: 1\n  k: 2\n', 2, 1],
  ['in a sequence', '- a: 1\n  a: 2\n', 2, 3],
  ['inside a !!pairs value', '!!pairs\n- a: {k: 1, k: 2}\n', 2, 13],
  ['inside a key', '? {k: 1, k: 2}\n: v\n', 1, 10],
  ['before a syntax error', 'b: 1\nb: 2\na: "\\q"\n', 2, 1],
  ['before a key with no colon', 'a: 1\na\n', 2, 1],
  ['with CRLF and comments', '# c\r\na: 1\r\n\r\na: 2\r\n', 4, 1],
];

describe('a repeated key', () => {
  it.each(DUPLICATES)('should be refused by a read and a write: %s', (_, text, line, column) => {
    const path = file(text);
    const message = `Failed to parse ${path}: Map keys must be unique at line ${line}, column ${column}:`;

    expect(() => yaml(path).readSync()).toThrow(message);
    expect(() => yaml(path).writeSync({ z: 1 }, { lossy: true })).toThrow(message);
    expect(read(path)).toBe(text);
  });

  it('should come after a syntax error that is earlier in the file', () => {
    const path = file('a: "\\q"\nb: 1\nb: 2\n');

    expect(() => yaml(path).readSync()).toThrow('Invalid escape sequence');
  });

  // a timeout of its own, since seven samples of a 16,000 key file can come near
  // the default on a slow runner under coverage
  it('should be found in a mapping in time linear in its keys', { timeout: 60_000 }, () => {
    const one = (path: string): void => {
      yaml(path).readSync();
    };

    expect(
      growthOf(one, file(mapping(2_000)), file(mapping(16_000)), 8, 'keys', undefined, 24)
    ).toBeLessThan(24);
  });
});
