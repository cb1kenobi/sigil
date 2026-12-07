import {
  arrange,
  box as element,
  renderToLines,
  resolveStyles,
  text as words,
} from '../../src/element/index.js';
import { layoutTree } from '../../src/layout/index.js';
import { box, engine } from './helpers.js';
import { compare, tally } from './measure.js';
import { describe, expect, it } from 'vitest';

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

    // SIG-945. CSS would not clip an absolute or fixed box by an ancestor that is not its
    // containing block, and the renderer does: `arrange()` hands every child the clip of its
    // tree ancestors, whatever `position` it has, so a box placed against a block outside the
    // clip is cut by it all the same. The measure follows the renderer, which is what it is
    // counting for, and this is the test that says so by asking the renderer: the cells it
    // draws of a fourteen-wide word are the cells `tally()` counts of the leaf
    describe('clipping an out-of-flow box, as the renderer does', () => {
      const WORD = 'ABCDEFGHIJKLMN';
      const word = () => words(WORD, { 'white-space': 'nowrap' });
      // a frame of 20x6, with a clip of 6x2 in it that the word is placed over
      const trees: Record<string, () => ReturnType<typeof element>> = {
        'an absolute box whose containing block is inside the clip': () =>
          element(
            { height: 6, width: 20 },
            element(
              { height: 2, overflow: 'hidden', position: 'relative', width: 6 },
              element({ height: 1, left: 0, position: 'absolute', top: 0, width: 14 }, word())
            )
          ),
        'an absolute box whose containing block is outside the clip': () =>
          element(
            { height: 6, position: 'relative', width: 20 },
            element(
              { height: 2, overflow: 'hidden', width: 6 },
              element({ height: 1, left: 0, position: 'absolute', top: 0, width: 14 }, word())
            )
          ),
        'an absolute box outside the clip, placed beyond it': () =>
          element(
            { height: 6, position: 'relative', width: 20 },
            element(
              { height: 2, overflow: 'hidden', width: 6 },
              element({ height: 1, left: 0, position: 'absolute', top: 3, width: 14 }, word())
            )
          ),
        'a fixed box, whose containing block is the screen': () =>
          element(
            { height: 6, width: 20 },
            element(
              { height: 2, overflow: 'hidden', width: 6 },
              element({ height: 1, left: 0, position: 'fixed', top: 0, width: 14 }, word())
            )
          ),
      };

      it.each(Object.entries(trees))(
        'should count the cells of %s that the renderer draws',
        (_name, make) => {
          const tree = make();
          resolveStyles(tree);
          const counted = tally(arrange(tree, { height: 6, width: 20 }), engine).content;

          const drawn = renderToLines(make(), { colorLevel: 0, height: 6, width: 20 })
            .join('')
            .replaceAll(' ', '').length;

          expect(counted).toBe(drawn);
        }
      );

      it('should draw less than the word where the clip is in the way, so that the check is not vacuous', () => {
        const drawn = (name: string) =>
          renderToLines(trees[name](), { colorLevel: 0, height: 6, width: 20 })
            .join('')
            .replaceAll(' ', '').length;
        expect(drawn('an absolute box whose containing block is outside the clip')).toBe(6);
        expect(drawn('an absolute box outside the clip, placed beyond it')).toBe(0);
        expect(drawn('a fixed box, whose containing block is the screen')).toBe(6);
      });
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
