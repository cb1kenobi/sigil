import { layoutTree } from '../../src/layout/index.js';
import { box, boxes, engine, text } from './helpers.js';
import { tally } from './measure.js';
import { describe, expect, it } from 'vitest';

/**
 * A row's minimum height counts a child the row does not stretch at the size it is
 * placed at (SIG-911).
 *
 * SIG-900 lowered a column's minimum where its basis is its content, so a row
 * holding one reported how short that column could be made -- and a row that does
 * not stretch its child never makes it that short: the child is placed at the
 * height its content asked for. A parent that squeezed the row to the minimum then
 * drew the child over whatever followed it.
 */

/** A column of three one-row boxes: three tall, and no automatic minimum at all. */
const stack = (declarations = {}) =>
  box(
    { 'flex-direction': 'column', ...declarations },
    box({ height: '1', width: '3' }),
    box({ height: '1', width: '3' }),
    box({ height: '1', width: '3' })
  );

/** What follows the row, which cannot shrink and so must not be drawn over. */
const after = () => box({ height: '1', 'flex-shrink': '0', width: '9' });

/** The row and the box after it, in a column `height` rows tall. */
function around(row: ReturnType<typeof box>, height: number) {
  const tree = box({ 'flex-direction': 'column' }, row, after());
  const result = layoutTree(tree, { height, width: 12 });
  return { result, tops: result.children.map((child) => [child.box.y, child.box.height]) };
}

describe('a row that does not stretch its child (SIG-911)', () => {
  for (const align of ['flex-start', 'flex-end', 'center']) {
    it(`should be as tall as its ${align} child where the screen is shorter`, () => {
      const { result, tops } = around(
        box({ 'align-items': align, 'flex-direction': 'row' }, stack()),
        2
      );

      // the row keeps its three rows and the box after it goes past the screen,
      // which is overflow, rather than the third row being drawn over it
      expect(tops).toEqual([
        [0, 3],
        [3, 1],
      ]);
      expect(tally(result, engine).collisions).toBe(0);
    });
  }

  it('should be as tall as a child that says align-self: flex-start of its own', () => {
    const { tops } = around(
      box({ 'flex-direction': 'row' }, stack({ 'align-self': 'flex-start' })),
      2
    );

    expect(tops[0]).toEqual([0, 3]);
  });

  it('should be as tall as a child whose height it was given, which is not stretched either', () => {
    // `height: 8` is placed at eight rows whatever the row is squeezed to; this is
    // the smallest tree the fuzzer found that drew it over the box after it
    const { tops } = around(box({ 'flex-direction': 'row' }, text('x', { height: '8' })), 3);

    expect(tops[0]).toEqual([0, 8]);
  });

  it('should still be squeezed to what a stretched child can be made', () => {
    // the guard for what stays: a child the row stretches takes the row's height,
    // so the row can be as short as that child can be made
    const { result, tops } = around(box({ 'flex-direction': 'row' }, stack()), 2);

    expect(tops).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(boxes(result)).toBeDefined();
  });

  it('should be as tall as the line it is on, for every line of a wrapping row', () => {
    const { tops } = around(
      box(
        { 'align-items': 'flex-start', 'flex-direction': 'row', 'flex-wrap': 'wrap' },
        stack({ 'flex-shrink': '0', width: '8' }),
        stack({ 'flex-shrink': '0', width: '8' })
      ),
      2
    );

    expect(tops[0]).toEqual([0, 6]);
  });
});
