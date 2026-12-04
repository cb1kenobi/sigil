import { createBranch, createRoot, onCleanup, runWithOwner } from '../../src/renderer/index.js';
import { describe, expect, it } from 'vitest';

/**
 * A chain of owners `depth` deep, each with a cleanup that says which level it is.
 *
 * Built a level at a time under `runWithOwner()`, which is how a tree gets deeper than
 * the call stack that built it: each level is a branch of the one before, made by a
 * later call and not by one nested in another.
 */
function chain(depth: number, ran: number[]): () => void {
  let dispose = (): void => {};
  createRoot((disposeRoot) => {
    dispose = disposeRoot;
    onCleanup(() => ran.push(0));
    let at = createBranch();
    for (let level = 1; level < depth; level++) {
      const parent = at;
      runWithOwner(parent.owner, () => onCleanup(() => ran.push(level)));
      at = runWithOwner(parent.owner, () => createBranch());
    }
  });
  return dispose;
}

describe('disposing a deep owner tree', () => {
  it('should dispose a chain far deeper than the stack without overflowing', () => {
    // a recursive walk gave out at about 4,000 owners cold and 8,000 or more warm (SIG-863);
    // layout refuses the elements of a tree at about 600, so an owner tree is the one
    // that can be deeper than anything a frame draws
    const ran: number[] = [];
    const dispose = chain(100_000, ran);

    expect(() => dispose()).not.toThrow();
    expect(ran).toHaveLength(100_000);
  });

  it('should run the deepest level first, as the recursion did', () => {
    const ran: number[] = [];
    const dispose = chain(6, ran);

    dispose();

    expect(ran).toEqual([5, 4, 3, 2, 1, 0]);
  });
});
