import * as choice from '../../src/components/prompt-choice.js';
import * as prompt from '../../src/components/prompt.js';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** A component's source, read off disk. */
function source(name: string): string {
  return readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'components', `${name}.ts`),
    'utf-8'
  );
}

describe('the glyphs and the choice helpers', () => {
  it.each([
    'listWindow',
    'PROMPT_SYMBOLS',
    'promptChoice',
    'promptSameValue',
    'promptSeek',
    'promptValue',
    'separator',
  ] as const)(
    'should publish %s from the prompt module as the very binding it moved to',
    (name) => {
      // SIG-399 moved them out of `prompt.ts`; a copy there would be a second frozen object,
      // and a pointer one component changed its mind about would not be the other's
      expect(prompt[name]).toBe(choice[name]);
    }
  );

  it('should keep the glyphs frozen and the choice walk where it was', () => {
    expect(Object.isFrozen(choice.PROMPT_SYMBOLS)).toBe(true);
    expect(choice.promptChoice('a')).toEqual({ label: 'a', value: 'a' });
    expect(choice.promptValue({ label: 'a' })).toBe('a');
    expect(choice.promptSameValue(Number.NaN, Number.NaN)).toBe(true);
    expect(
      choice.promptSeek(
        [
          { kind: 'choice', offered: true },
          { kind: 'separator' },
          { kind: 'choice', offered: true },
        ],
        0,
        { direction: 1, loop: false }
      )
    ).toBe(2);
  });

  it.each(['checkbox', 'dropdown', 'log', 'menu', 'radio-set', 'switch', 'text-field'])(
    'should have %s read from the module it wants and never through prompt.ts',
    (name) => {
      // `prompt.ts` re-exports every name and the bundler sees through that, so the dist
      // graph would stay small -- but an ejected copy's import is rewritten to
      // `@ttylabs/sigil/components/prompt`, which is the whole stack again (SIG-399)
      expect(source(name)).not.toMatch(/from '\.\/prompt\.js'/);
    }
  );
});
