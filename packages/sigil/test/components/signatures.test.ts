/**
 * The helpers a copied component imports take their flags in an options object
 * (SIG-1225), so an app that copies one calls it the way `wrap` is called.
 */

import { outlineMarkers } from '../../src/components/outline.js';
import { promptSeek } from '../../src/components/prompt-choice.js';
import { tableWidths } from '../../src/components/table.js';
import { describe, expect, it } from 'vitest';

describe('outlineMarkers()', () => {
  const entries = [
    { items: [], text: 'a' },
    { items: [], text: 'b' },
  ];

  it('should read ascii from the options, and draw unicode when it is left out', () => {
    expect(outlineMarkers(entries, 0, { enumerator: 'bullet' }).drawn).toEqual(['•', '•']);
    expect(outlineMarkers(entries, 0, { ascii: false, enumerator: 'bullet' }).drawn).toEqual([
      '•',
      '•',
    ]);
    expect(outlineMarkers(entries, 0, { ascii: true, enumerator: 'bullet' }).drawn).toEqual([
      '*',
      '*',
    ]);
  });
});

describe('tableWidths()', () => {
  const cells = [[{ text: 'ab', width: 2 }], [{ text: 'abcd', width: 4 }]];

  it('should count the heading only when `head` says it is shown', () => {
    const columns = [{}];
    expect(tableWidths(['a longer heading'], cells, { columns, head: false })).toEqual([4]);
    expect(tableWidths(['a longer heading'], cells, { columns, head: true })).toEqual([16]);
    expect(
      tableWidths(['a longer heading'], cells, { columns: [{ maxWidth: 6 }], head: true })
    ).toEqual([6]);
  });
});

describe('promptSeek()', () => {
  const items = [
    { kind: 'choice', offered: true },
    { kind: 'separator' },
    { kind: 'choice', offered: true },
  ];

  it('should read the direction and the loop from the options', () => {
    expect(promptSeek(items, 0, { direction: 1, loop: false })).toBe(2);
    expect(promptSeek(items, 2, { direction: 1, loop: false })).toBe(2);
    expect(promptSeek(items, 2, { direction: 1, loop: true })).toBe(0);
    expect(promptSeek(items, 0, { direction: -1, loop: true })).toBe(2);
  });
});
