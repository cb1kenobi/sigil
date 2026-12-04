import * as accessible from '../../src/components/accessible.js';
import * as back from '../../src/components/prompt-back.js';
import * as choice from '../../src/components/prompt-choice.js';
import * as keys from '../../src/components/prompt-keys.js';
import * as prompt from '../../src/components/prompt.js';
import * as treeChoice from '../../src/components/tree-choice.js';
import * as tree from '../../src/components/tree.js';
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

describe('what a component that asks no question reads', () => {
  it.each([
    ['forcedAccessible', accessible, prompt],
    ['promptAsLines', accessible, prompt],
    ['promptKeys', keys, prompt],
    ['PromptBack', back, prompt],
    ['listWindow', choice, prompt],
    ['treeChoiceOf', treeChoice, tree],
    ['treeGlyphs', treeChoice, tree],
    ['TREE_FIXED', treeChoice, tree],
  ] as const)(
    'should publish %s from where it was as the very binding it moved to',
    (name, moved, was) => {
      // SIG-774 moved them out of `prompt.ts` and `tree.ts`; a copy there would be a
      // second class or a second frozen object, and an `instanceof PromptBack` in
      // `group()` would not see one a prompt threw
      expect((was as Record<string, unknown>)[name]).toBe((moved as Record<string, unknown>)[name]);
      expect((moved as Record<string, unknown>)[name]).toBeDefined();
    }
  );

  it('should have a PromptBack that is one class from the prompt and from its own module', () => {
    expect(new prompt.PromptBack()).toBeInstanceOf(back.PromptBack);
    expect(new back.PromptBack().message).toBe('Went back');
    expect(new back.PromptBack().name).toBe('PromptBack');
    expect(new back.PromptBack('Earlier').message).toBe('Earlier');
  });

  it('should keep the list window on screen and where it was', () => {
    expect(choice.listWindow(10, 0, 3, 0)).toBe(0);
    expect(choice.listWindow(10, 5, 3, 0)).toBe(3);
    expect(choice.listWindow(10, 1, 3, 4)).toBe(1);
    expect(choice.listWindow(2, 1, 5, 9)).toBe(0);
  });

  it('should read the environment for line mode, and the option over it', () => {
    expect(accessible.forcedAccessible({ SIGIL_ACCESSIBLE: 'yes' })).toBe(true);
    expect(accessible.forcedAccessible({ SIGIL_ACCESSIBLE: 'off' })).toBe(false);
    expect(accessible.forcedAccessible({ SIGIL_ACCESSIBLE: '' })).toBeUndefined();
    expect(accessible.promptAsLines({ accessible: true })).toBe(true);
    expect(accessible.promptAsLines({ accessible: false })).toBe(false);
  });

  it.each([
    ['tree-list-view', /from '\.\/(?:tree|prompt)\.js'/],
    ['group', /from '\.\/prompt\.js'/],
    ['repl', /from '\.\/(?:prompt|tree)\.js'/],
    ['command-repl', /from '\.\/(?:prompt|tree)\.js'/],
  ] as const)('should have %s read nothing through the prompt or the tree prompt', (name, ban) => {
    // `prompt.ts` and `tree.ts` re-export every name and the bundler sees through that, so the
    // dist graph would stay small -- but an ejected copy's import is rewritten to
    // `@ttylabs/sigil/components/prompt`, which is the whole stack again (SIG-774)
    expect(source(name)).not.toMatch(ban);
  });
});
