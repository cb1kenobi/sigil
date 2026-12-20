import { type Choice, multiselect, select } from '../../src/components/prompt.js';
import { Element } from '../../src/element/index.js';
import { screenSetup, tick } from './helpers.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * SIG-1339: a row of a choice list was five elements, and two of them were
 * `display: none` on every row of a `select()` -- the tick box of a list that
 * cannot tick, and a hint with nothing to say -- each built, restyled and
 * measured to draw nothing. A row is what it draws now. Pinned as the number of
 * text elements one more choice builds, which is independent of whatever else a
 * prompt holds, and never as time.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

/** How many text elements opening a prompt over `choices` built. */
async function built(
  ask: typeof select | typeof multiselect,
  choices: Choice<string>[]
): Promise<number> {
  const ui = screenSetup({ columns: 40, rows: 20 });
  const made = vi.spyOn(Element, 'text');
  const answer = ask({ ansi: ui.ansi, choices, message: 'Pick', terminal: ui.terminal }).catch(
    () => undefined
  );
  await tick();
  const count = made.mock.calls.length;
  made.mockRestore();
  ui.stdin.send('\u0003');
  await answer;
  return count;
}

const plain = (n: number): Choice<string>[] =>
  Array.from({ length: n }, (_, i) => ({ label: `item ${i}`, value: `v${i}` }));

describe('a choice row builds what it draws', () => {
  it('should build a cursor and a label for a choice of a select', async () => {
    expect((await built(select, plain(4))) - (await built(select, plain(3)))).toBe(2);
  });

  it('should build a cursor, a tick box and a label for a choice of a multiselect', async () => {
    expect((await built(multiselect, plain(4))) - (await built(multiselect, plain(3)))).toBe(3);
  });

  it('should build a hint for a choice that has one, and for one that is disabled', async () => {
    const withHint = (extra: Partial<Choice<string>>) => [
      ...plain(3),
      { label: 'item 3', value: 'v3', ...extra },
    ];
    const without = await built(select, plain(4));
    expect((await built(select, withHint({ hint: 'crunchy' }))) - without).toBe(1);
    expect((await built(select, withHint({ disabled: 'sold out' }))) - without).toBe(1);
    expect((await built(select, withHint({ disabled: true }))) - without).toBe(1);
  });
});
