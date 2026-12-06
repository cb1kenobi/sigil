import { borderCells, layoutTree, resolveLength } from '../../src/layout/index.js';
import { declare } from '../../src/style/index.js';
import { stringWidth } from '../../src/width/index.js';
import { wrap } from '../../src/wrap/index.js';
import { box } from './helpers.js';
import { compare, type Engine, tally } from './measure.js';
import { describe, expect, it } from 'vitest';

const engine: Engine = { borderCells, declare, layoutTree, resolveLength, stringWidth, wrap };

/** Collisions in a tree laid out at 20x6, which is room for everything below. */
function collisions(tree: ReturnType<typeof box>): number {
  return tally(layoutTree(tree, { height: 6, width: 20 }), engine).collisions;
}

/** A leaf `width` wide that will not be squeezed, and one row tall. */
const leaf = (width: number) => box({ height: '1', width: `${width}`, 'flex-shrink': '0' });

/** A box `width` wide that holds a leaf wider than itself, so the leaf escapes it. */
const spill = (width: number, inner: number, extra = {}) =>
  box({ height: '1', width: `${width}`, 'flex-shrink': '0', ...extra }, leaf(inner));

describe('the layout measure (SIG-910)', () => {
  describe('tally()', () => {
    it('should count nothing where every leaf has a cell of its own', () => {
      expect(collisions(box({ 'flex-direction': 'row' }, leaf(3), leaf(4), leaf(2)))).toBe(0);
    });

    it('should count the cells a leaf shares with the leaf of a cousin', () => {
      // a five-wide leaf in a box two wide spills over the three-wide leaf beside
      // that box, and neither is the other's sibling: it is the cells x=2..4
      const tree = box({ 'flex-direction': 'row' }, spill(2, 5), box({}, leaf(3)));
      expect(collisions(tree)).toBe(3);
    });

    it('should not charge a leaf for the cells a clipping box hides', () => {
      const tree = box(
        { 'flex-direction': 'row' },
        spill(2, 5, { overflow: 'hidden' }),
        box({}, leaf(3))
      );
      expect(collisions(tree)).toBe(0);
    });

    it('should not charge a box the insets moved, and should charge one they did not', () => {
      // a three-wide box sits where the five-wide leaf spilling out of its
      // neighbour lands. Moved by an inset it was put somewhere on purpose; with
      // an inset that moves nothing it is an ordinary sibling in the way
      const beside = (declarations: Record<string, string>) =>
        box(
          { 'flex-direction': 'row' },
          spill(2, 5),
          box({
            height: '1',
            'flex-shrink': '0',
            position: 'relative',
            width: '3',
            ...declarations,
          })
        );
      expect(collisions(beside({ left: '0' }))).toBe(3);
      expect(collisions(beside({ left: '1' }))).toBe(0);
    });

    it('should not charge an out-of-flow box for floating over the flow', () => {
      const tree = box(
        { position: 'relative' },
        leaf(5),
        box({ height: '1', left: '1', position: 'absolute', top: '0', width: '3' })
      );
      expect(collisions(tree)).toBe(0);
    });

    it('should still check what is inside an out-of-flow box', () => {
      const tree = box(
        { position: 'relative' },
        box(
          { height: '2', left: '0', position: 'absolute', top: '0', width: '10' },
          box({ 'flex-direction': 'row' }, spill(2, 5), box({}, leaf(3)))
        )
      );
      expect(collisions(tree)).toBe(3);
    });

    it('should report what the leaves take, so that a change cannot hide by shrinking them', () => {
      const result = layoutTree(box({}, leaf(3), leaf(4)), { height: 6, width: 20 });
      expect(tally(result, engine).content).toBe(7);
    });
  });

  describe('compare()', () => {
    it('should count a layout better when the head has fewer collisions, by layout and by cell', () => {
      expect(compare([5, 0, 2, 4], [1, 0, 3, 4])).toEqual({
        better: 1,
        cellsBetter: 4,
        cellsWorse: 1,
        failed: 0,
        layouts: 4,
        totals: { base: 11, head: 8 },
        worse: 1,
      });
    });

    it('should leave out a layout either engine threw on, and say so', () => {
      const result = compare([3, -1, 2], [1, 4, -1]);
      expect(result.failed).toBe(2);
      expect(result.layouts).toBe(1);
      expect(result.totals).toEqual({ base: 3, head: 1 });
    });
  });
});
