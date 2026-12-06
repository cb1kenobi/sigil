import { box, type Element } from '../../src/element/index.js';
import { createBranch, createEffect, createRoot, onCleanup } from '../../src/renderer/index.js';
import { disposeOwner, getOwner, runWithOwner } from '../../src/renderer/owner.js';
import { ui } from '../../src/template/index.js';
import { describe, expect, it } from 'vitest';

/**
 * The order an owner tree is torn down in, now that every component has an owner
 * (SIG-902). See "The owner path on a coded diagnostic" in `src/renderer/AGENTS.md`.
 *
 * Before, a component's effects and cleanups were registered with whatever owner
 * enclosed it, so a root's cleanups ran as one list in the reverse of the order
 * they were registered in, components interleaved with everything else. A
 * component's own owner is a child, and an owner disposes its children, last
 * built first, and only then its own cleanups in reverse.
 */

describe('disposing an owner tree of components', () => {
  it('should undo siblings last-built first, each with its own cleanups reversed', () => {
    const log: string[] = [];
    const Leaf = (props: { id: string }): Element => {
      onCleanup(() => log.push(props.id));
      createEffect(() => () => log.push(`${props.id}-effect`));
      return box();
    };

    createRoot((dispose) => {
      void ui`<box><${Leaf} id="A" /><${Leaf} id="B" /><${Leaf} id="C" /></box>`;
      dispose();
    });

    expect(log).toEqual(['C-effect', 'C', 'B-effect', 'B', 'A-effect', 'A']);
  });

  it('should run a component before the cleanups of the owner it was built in, however they were registered', () => {
    const log: string[] = [];
    const Child = (): Element => {
      onCleanup(() => log.push('child'));
      return box();
    };

    createRoot((dispose) => {
      onCleanup(() => log.push('root-first'));
      void ui`<${Child} />`;
      onCleanup(() => log.push('root-last'));
      dispose();
    });

    // registered after the child, so it used to run before it: a child's cleanup
    // may read what its parent's is about to tear down, which is the order here
    expect(log).toEqual(['child', 'root-last', 'root-first']);
  });

  it('should skip a sibling a cleanup disposed before the walk reached it, and run the rest once', () => {
    const log: string[] = [];
    createRoot((dispose) => {
      const owners = ['a', 'b', 'c', 'd'].map((id) => {
        const branch = createBranch();
        runWithOwner(branch.owner, () => onCleanup(() => log.push(id)));
        return branch;
      });
      // d is reached first, and disposing it takes c out from under the walk
      runWithOwner(owners[3]!.owner, () =>
        onCleanup(() => {
          log.push('d-disposes-c');
          owners[2]!.dispose();
        })
      );
      dispose();
    });

    expect(log).toEqual(['d-disposes-c', 'c', 'd', 'b', 'a']);
  });

  it('should leave the siblings of a child that was disposed on its own in order', () => {
    const log: string[] = [];
    createRoot((dispose) => {
      const branches = ['a', 'b', 'c'].map((id) => {
        const branch = createBranch();
        runWithOwner(branch.owner, () => onCleanup(() => log.push(id)));
        return branch;
      });
      branches[1]!.dispose();
      expect(log).toEqual(['b']);
      dispose();
    });

    expect(log).toEqual(['b', 'c', 'a']);
  });

  it('should not dispose an owner twice', () => {
    let runs = 0;
    createRoot(() => {
      const branch = createBranch();
      runWithOwner(branch.owner, () => onCleanup(() => runs++));
      const root = getOwner()!;
      disposeOwner(root, false);
      disposeOwner(root, false);
      branch.dispose();
    });

    expect(runs).toBe(1);
  });
});

describe('a dead owner somebody still holds', () => {
  it('should not keep the siblings that were disposed after it alive', () => {
    createRoot(() => {
      const branches = Array.from({ length: 4 }, () => createBranch());
      for (const branch of branches) {
        branch.dispose();
      }

      // a list that appends a row and drops the oldest, with the first row's owner
      // captured, would otherwise reach every row ever built through these
      for (const { owner } of branches) {
        expect((owner as unknown as { nextSibling: unknown }).nextSibling).toBeUndefined();
      }
    });
  });
});
