import {
  distributeCells,
  layoutTree,
  type LayoutNode,
  measureSubtree,
} from '../../src/layout/index.js';
import { declare, type Declarations } from '../../src/style/declare.js';
import { box, boxes, checkInvariants, picture, text } from './helpers.js';
import { describe, expect, it } from 'vitest';

describe('distributeCells', () => {
  it('should hand out whole cells that add up to the total', () => {
    // the spare cell moves forward, so it lands on the last column rather than
    // in the middle of the row
    expect(distributeCells(7, [1, 1, 1])).toEqual([2, 2, 3]);
    expect(distributeCells(10, [1, 1])).toEqual([5, 5]);
    // exactly 7.5 and 2.5: the half carried forward is what makes it 7 and 3
    expect(distributeCells(10, [3, 1])).toEqual([7, 3]);
  });

  it('should always add up, whatever the weights', () => {
    for (const total of [0, 1, 7, 13, 100]) {
      for (const weights of [[1], [1, 1], [1, 2, 3], [5, 1, 1, 1], [0, 1, 0, 1]]) {
        const parts = distributeCells(total, weights);
        expect(
          parts.reduce((a, b) => a + b, 0),
          `${total} across ${weights.join(',')}`
        ).toBe(total);
        expect(parts.every((n) => Number.isInteger(n))).toBe(true);
      }
    }
  });

  it('should give nothing to a zero weight', () => {
    expect(distributeCells(10, [0, 1, 0])).toEqual([0, 10, 0]);
  });

  it('should be stable, so a layout does not shimmer between frames', () => {
    const first = distributeCells(7, [1, 1, 1]);
    const again = distributeCells(7, [1, 1, 1]);
    expect(first).toEqual(again);
  });

  it('should hand out nothing when there is nothing to hand out', () => {
    expect(distributeCells(0, [1, 2])).toEqual([0, 0]);
    expect(distributeCells(10, [])).toEqual([]);
    expect(distributeCells(10, [0, 0])).toEqual([0, 0]);
  });
});

describe('a tree nested deeper than the stack', () => {
  // far past any limit, so the answer does not depend on how warm the engine is or
  // how big a stack the test runs on: a cold main thread gave out near 630 levels,
  // a warm one past a thousand and a vitest worker thread near 3,200
  const deep = (depth: number): LayoutNode => {
    let node: LayoutNode = box({ height: '1', width: '1' });
    for (let level = 0; level < depth; level++) {
      node = box({}, node);
    }
    return node;
  };

  it('should say the tree is too deep rather than that the call stack is exceeded', () => {
    let caught: unknown;
    try {
      layoutTree(deep(20_000), { height: 5, width: 5 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(RangeError);
    expect((caught as RangeError).message).toMatch(/nested too deeply/);
    expect(((caught as RangeError).cause as Error).message).toMatch(/call stack/i);
  });

  it('should say so from measureSubtree() as well', () => {
    expect(() => measureSubtree(deep(20_000), 5)).toThrow(/nested too deeply/);
  });

  it('should lay a tree a couple of hundred deep out, which is deeper than any real one', () => {
    const result = layoutTree(deep(200), { height: 5, width: 5 });
    expect(result.box.width).toBe(5);
  });

  it('should leave a RangeError that is not a stack overflow alone', () => {
    const node: LayoutNode = {
      children: [],
      measure: () => {
        throw new RangeError('Invalid array length');
      },
      style: declare({}),
    };
    expect(() => layoutTree(box({}, node), { height: 5, width: 5 })).toThrow(
      'Invalid array length'
    );
  });
});

describe('a row', () => {
  it('should place children left to right', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '3', height: '2' }),
      box({ width: '4', height: '2' })
    );

    expect(picture(tree, 10, 2)).toBe(['bbbccccaaa', 'bbbccccaaa'].join('\n'));
  });

  it('should separate children by the gap', () => {
    const tree = box(
      { 'flex-direction': 'row', gap: '2' },
      box({ width: '2', height: '1' }),
      box({ width: '2', height: '1' })
    );

    expect(picture(tree, 8, 1)).toBe('bbaaccaa');
  });

  it('should grow a child into the space left over', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '3', height: '1' }),
      box({ 'flex-grow': '1', height: '1' })
    );

    expect(picture(tree, 10, 1)).toBe('bbbccccccc');
  });

  it('should share leftover space between two growing children', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ 'flex-grow': '1', height: '1' }),
      box({ 'flex-grow': '1', height: '1' })
    );

    expect(picture(tree, 10, 1)).toBe('bbbbbccccc');
  });

  it('should split an odd remainder without losing a cell', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ 'flex-grow': '1', height: '1' }),
      box({ 'flex-grow': '1', height: '1' }),
      box({ 'flex-grow': '1', height: '1' })
    );

    // seven across three: nobody gets two and a third, and no column is left
    // unaccounted for
    const picture7 = picture(tree, 7, 1);
    expect(picture7).not.toContain('.');
    expect(picture7.length).toBe(7);
  });

  it('should weight growth by flex-grow', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ 'flex-grow': '1', height: '1' }),
      box({ 'flex-grow': '3', height: '1' })
    );

    expect(picture(tree, 8, 1)).toBe('bbcccccc');
  });

  describe('a flex factor below one', () => {
    // CSS §9.7: where the unfrozen factors sum to less than one only that fraction
    // of the free space is handed out. The engine parsed `flex-grow: 0.5` and then
    // gave the box all of it, which is the one thing worse than a property it does
    // not know (SIG-393)
    const widths = (children: LayoutNode[], width = 20): number[] =>
      layoutTree(box({ 'flex-direction': 'row' }, ...children), { height: 1, width }).children.map(
        (child) => child.box.width
      );
    const grows = (factor: string, rest: Record<string, string> = {}): LayoutNode =>
      box({ 'flex-grow': factor, width: '0', height: '1', ...rest });

    it('should hand out only half the free space to a lone flex-grow of 0.5', () => {
      expect(widths([grows('0.5')])).toEqual([10]);
    });

    it('should give a lone flex-grow of exactly 1 all of it', () => {
      expect(widths([grows('1')])).toEqual([20]);
    });

    it('should hand out the whole of it where the factors sum to exactly 1', () => {
      expect(widths([grows('0.5'), grows('0.5')])).toEqual([10, 10]);
      // 0.7 + 0.2 + 0.1 is 0.9999999999999999 in a double, which is still one
      expect(widths([grows('0.7'), grows('0.2'), grows('0.1')])).toEqual([14, 4, 2]);
    });

    it('should hand out the floor of free x sum where the factors sum to just below 1', () => {
      expect(widths([grows('0.99')], 10)).toEqual([9]);
      expect(widths([grows('0.95')], 20)).toEqual([19]);
    });

    it('should split the fraction by weight and hand out whole cells that add up', () => {
      // 18 free across a quarter and a quarter: 9, shared 4 and 5, beside a fixed 2
      const parts = widths([grows('0.25'), grows('0.25'), box({ width: '2', height: '1' })]);
      expect(parts).toEqual([4, 5, 2]);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(11);

      // 0.3 across 0.1 and 0.2 of 10 free is 3: one and two
      expect(widths([grows('0.1'), grows('0.2')], 10)).toEqual([1, 2]);
    });

    it('should leave the rest of the space to the siblings that cannot grow', () => {
      const tree = box(
        { 'flex-direction': 'row' },
        box({ width: '4', height: '1' }),
        grows('0.5'),
        box({ width: '2', height: '1' })
      );
      const result = layoutTree(tree, { height: 1, width: 20 });
      expect(result.children.map((child) => [child.box.x, child.box.width])).toEqual([
        [0, 4],
        [4, 7],
        [11, 2],
      ]);
    });

    it('should not hand the fraction out twice when a clamp starts another pass', () => {
      // the first pass gives each of two quarters 5 of a 10 share and freezes the one
      // capped at 2; the pass after it still has the unfrozen quarter's 5 to count
      // against what it is allowed, or it would be topped up to 10
      expect(widths([grows('0.25', { 'max-width': '2' }), grows('0.25')])).toEqual([2, 5]);
    });

    it('should keep a basis, and grow from it by the fraction', () => {
      expect(widths([grows('0.5', { width: '4' })])).toEqual([12]);
    });

    it('should apply the same fraction to flex-shrink, unscaled by the basis', () => {
      const shrinks = (factor: string, width: string): LayoutNode =>
        box({ 'flex-shrink': factor, width, height: '1' });

      // 10 over: 0.5 of it comes back, so the box is left five too wide, as in CSS
      expect(widths([shrinks('0.5', '30')])).toEqual([25]);
      // a sum of exactly 1 takes all of it
      expect(widths([shrinks('0.5', '15'), shrinks('0.5', '15')], 20)).toEqual([10, 10]);
      // 0.75 of 10 is 7.5, floored to 7, shared by the factor-scaled basis
      expect(widths([shrinks('0.5', '15'), shrinks('0.25', '15')])).toEqual([11, 12]);
    });

    it('should not change what a whole-number factor does', () => {
      expect(widths([grows('1'), grows('3')], 8)).toEqual([2, 6]);
      expect(widths([grows('2')], 7)).toEqual([7]);
    });
  });

  it('should shrink children that do not fit', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '8', height: '1' }),
      box({ width: '8', height: '1' })
    );

    const result = picture(tree, 10, 1);
    expect(result.length).toBe(10);
    expect(result).not.toContain('.');
  });

  it('should not shrink a child below its min-width', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '8', 'min-width': '6', height: '1' }),
      box({ width: '8', height: '1' })
    );

    const [, first] = boxes(layoutTree(tree, { height: 1, width: 10 }));
    expect(first.width).toBeGreaterThanOrEqual(6);
  });

  it('should not grow a child past its max-width', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ 'flex-grow': '1', 'max-width': '4', height: '1' })
    );

    const [, first] = boxes(layoutTree(tree, { height: 1, width: 10 }));
    expect(first.width).toBe(4);
  });
});

describe('a column', () => {
  it('should place children top to bottom', () => {
    const tree = box(
      { 'flex-direction': 'column' },
      box({ height: '1', width: '4' }),
      box({ height: '2', width: '4' })
    );

    expect(picture(tree, 4, 3)).toBe(['bbbb', 'cccc', 'cccc'].join('\n'));
  });

  it('should grow a child down the page', () => {
    const tree = box(
      { 'flex-direction': 'column' },
      box({ height: '1', width: '3' }),
      box({ 'flex-grow': '1', width: '3' })
    );

    expect(picture(tree, 3, 4)).toBe(['bbb', 'ccc', 'ccc', 'ccc'].join('\n'));
  });
});

describe('padding and border', () => {
  it('should inset children by the padding', () => {
    const tree = box({ padding: '1' }, box({ 'flex-grow': '1', height: '1' }));

    expect(picture(tree, 5, 3)).toBe(['aaaaa', 'abbba', 'aaaaa'].join('\n'));
  });

  it('should take a cell on each edge for a border', () => {
    const tree = box({ border: 'single' }, box({ 'flex-grow': '1', height: '1' }));

    expect(picture(tree, 5, 3)).toBe(['aaaaa', 'abbba', 'aaaaa'].join('\n'));
  });

  it('should add the border to the padding', () => {
    const tree = box({ border: 'single', padding: '1' }, box({ 'flex-grow': '1', height: '1' }));

    expect(picture(tree, 7, 5)).toBe(
      ['aaaaaaa', 'aaaaaaa', 'aabbbaa', 'aaaaaaa', 'aaaaaaa'].join('\n')
    );
  });
});

describe('margins', () => {
  it('should push a child away from its neighbours', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '2', height: '1', 'margin-right': '2' }),
      box({ width: '2', height: '1' })
    );

    expect(picture(tree, 8, 1)).toBe('bbaaccaa');
  });

  it('should push a child to the far end with an auto margin', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '2', height: '1', 'margin-left': 'auto' })
    );

    expect(picture(tree, 6, 1)).toBe('aaaabb');
  });
});

describe('justify-content', () => {
  const two = () =>
    box(
      { 'flex-direction': 'row' },
      box({ width: '2', height: '1' }),
      box({ width: '2', height: '1' })
    );

  it('should start at the beginning by default', () => {
    expect(picture(two(), 8, 1)).toBe('bbccaaaa');
  });

  it('should push to the end', () => {
    const tree = two();
    tree.style = declare({ 'flex-direction': 'row', 'justify-content': 'flex-end' });
    expect(picture(tree, 8, 1)).toBe('aaaabbcc');
  });

  it('should center', () => {
    const tree = two();
    tree.style = declare({ 'flex-direction': 'row', 'justify-content': 'center' });
    expect(picture(tree, 8, 1)).toBe('aabbccaa');
  });

  it('should space between', () => {
    const tree = two();
    tree.style = declare({ 'flex-direction': 'row', 'justify-content': 'space-between' });
    expect(picture(tree, 8, 1)).toBe('bbaaaacc');
  });
});

describe('align-items', () => {
  it('should stretch a child across the cross axis by default', () => {
    const tree = box({ 'flex-direction': 'row' }, box({ width: '2' }));
    expect(picture(tree, 4, 3)).toBe(['bbaa', 'bbaa', 'bbaa'].join('\n'));
  });

  it('should put a child at the start', () => {
    const tree = box(
      { 'flex-direction': 'row', 'align-items': 'flex-start' },
      box({ width: '2', height: '1' })
    );
    expect(picture(tree, 4, 3)).toBe(['bbaa', 'aaaa', 'aaaa'].join('\n'));
  });

  it('should put a child at the end', () => {
    const tree = box(
      { 'flex-direction': 'row', 'align-items': 'flex-end' },
      box({ width: '2', height: '1' })
    );
    expect(picture(tree, 4, 3)).toBe(['aaaa', 'aaaa', 'bbaa'].join('\n'));
  });

  it('should center a child', () => {
    const tree = box(
      { 'flex-direction': 'row', 'align-items': 'center' },
      box({ width: '2', height: '1' })
    );
    expect(picture(tree, 4, 3)).toBe(['aaaa', 'bbaa', 'aaaa'].join('\n'));
  });

  it('should let a child override with align-self', () => {
    const tree = box(
      { 'flex-direction': 'row', 'align-items': 'flex-start' },
      box({ width: '2', height: '1', 'align-self': 'flex-end' })
    );
    expect(picture(tree, 4, 3)).toBe(['aaaa', 'aaaa', 'bbaa'].join('\n'));
  });
});

describe('display: none', () => {
  it('should take no space', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '3', height: '1', display: 'none' }),
      box({ width: '3', height: '1' })
    );

    // the hidden child is `b` and paints nothing; the visible one is `c` and
    // starts at column zero
    expect(picture(tree, 6, 1)).toBe('cccaaa');
  });

  it('should still get a result, so the children line up with the tree', () => {
    const hidden = box({ width: '3', height: '1', display: 'none' });
    const shown = box({ width: '3', height: '1' });
    const tree = box({ 'flex-direction': 'row' }, hidden, shown);

    // everything above this matches a box back to its element by index, and a
    // gap in that correspondence is a caveat nobody will remember
    const result = layoutTree(tree, { height: 1, width: 6 });
    expect(result.children).toHaveLength(2);
    expect(result.children[0].node).toBe(hidden);
    expect(result.children[0].box).toMatchObject({ height: 0, width: 0 });
    expect(result.children[1].node).toBe(shown);
  });
});

describe('text', () => {
  it('should take the width of its content', () => {
    const tree = box({ 'flex-direction': 'row' }, text('hello'));
    const [, content] = boxes(layoutTree(tree, { height: 1, width: 20 }));
    expect(content.width).toBe(5);
  });

  it('should grow taller when it has to wrap', () => {
    const tree = box({ 'flex-direction': 'column' }, text('one two three four five'));
    const result = layoutTree(tree, { width: 10 });
    expect(result.children[0].box.height).toBeGreaterThan(1);
  });

  it('should not shrink below its longest word', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      text('antidisestablishmentarianism'),
      box({ width: '20', height: '1' })
    );

    const [, content] = boxes(layoutTree(tree, { height: 1, width: 10 }));
    // shrinking text past its longest word only makes it taller, and in a row
    // that has no height to give
    expect(content.width).toBeGreaterThan(0);
  });

  it('should measure a wide character as two columns', () => {
    const tree = box({ 'flex-direction': 'row' }, text('漢字'));
    const [, content] = boxes(layoutTree(tree, { height: 1, width: 20 }));
    expect(content.width).toBe(4);
  });
});

describe('wrapping', () => {
  it('should break onto a second line when children do not fit', () => {
    const tree = box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap' },
      box({ width: '3', height: '1' }),
      box({ width: '3', height: '1' }),
      box({ width: '3', height: '1' })
    );

    const result = picture(tree, 7, 2);
    const [first, second] = result.split('\n');
    expect(first).toContain('b');
    expect(first).toContain('c');
    expect(second).toContain('d');
  });

  it('should keep everything on one line when it says nowrap', () => {
    const tree = box(
      { 'flex-direction': 'row', 'flex-wrap': 'nowrap' },
      box({ width: '3', height: '1' }),
      box({ width: '3', height: '1' }),
      box({ width: '3', height: '1' })
    );

    const [, second] = picture(tree, 7, 2).split('\n');
    expect(second).toBe('aaaaaaa');
  });

  // the property was honoured when a line was packed and ignored when the box
  // was measured, so an auto-height wrapping row came out one line deep with
  // every line after the first drawn outside it
  it('should be as tall as the lines it wraps into', () => {
    const tree = box(
      { 'flex-direction': 'column' },
      box(
        { 'flex-direction': 'row', 'flex-wrap': 'wrap' },
        box({ width: '3', height: '1' }),
        box({ width: '3', height: '1' }),
        box({ width: '3', height: '1' })
      ),
      box({ width: '7', height: '1' })
    );

    // `b` is the wrapping row and `f` the sibling under it: two rows of wrapped
    // children, with `f` below them rather than on top of the second one
    expect(picture(tree, 7, 3)).toBe('cccdddb\neeebbbb\nfffffff');
  });

  // the gap between one line and the next is reserved by the placement, so it
  // has to be reserved by the measure: a wrapping row with a `row-gap` came out
  // a row short per line break and the block under it was drawn on
  it('should count the gap between its lines', () => {
    const tree = box(
      { 'flex-direction': 'column' },
      box(
        { 'flex-direction': 'row', 'flex-wrap': 'wrap', 'row-gap': '1' },
        box({ width: '3', height: '1' }),
        box({ width: '3', height: '1' }),
        box({ width: '3', height: '1' })
      ),
      box({ width: '7', height: '1' })
    );

    const result = layoutTree(tree, { height: 10, width: 7 });
    expect(result.children[0].box).toMatchObject({ height: 3 });
    expect(result.children[1].box).toMatchObject({ y: 3 });
  });

  // a line is packed with the basis, which is what the placement packs with: a
  // child with `flex-basis: 40` and three columns of content takes forty on the
  // line it is placed on
  it('should pack its lines with the basis rather than the content', () => {
    const tree = box(
      { 'flex-direction': 'column' },
      box(
        { 'column-gap': '1', 'flex-direction': 'row', 'flex-wrap': 'wrap' },
        box({ 'flex-basis': '40', height: '1' }),
        box({ 'flex-basis': '40', height: '1' })
      ),
      box({ width: '5', height: '1' })
    );

    const result = layoutTree(tree, { height: 10, width: 50 });
    expect(result.children[0].box).toMatchObject({ height: 2 });
    expect(result.children[1].box).toMatchObject({ y: 2 });
  });

  // and in the order it is placed in, which is what `order` moves: the same
  // three children in two orders wrap into different lines
  it('should pack its lines in placement order', () => {
    const tree = box(
      { 'flex-direction': 'column' },
      box(
        { 'column-gap': '1', 'flex-direction': 'row', 'flex-wrap': 'wrap' },
        box({ width: '5', height: '1', order: '0' }),
        box({ width: '5', height: '1', order: '2' }),
        box({ width: '9', height: '1', order: '1' })
      ),
      box({ width: '5', height: '1' })
    );

    const result = layoutTree(tree, { height: 10, width: 12 });
    expect(result.children[0].box).toMatchObject({ height: 3 });
    expect(result.children[1].box).toMatchObject({ y: 3 });
  });

  // `declared ?? automatic`, which is what the placement reads, and not the
  // larger of the two: a `min-width: 0` is a declaration the automatic minimum
  // does not get a say in, and taking the larger packed a long word at its own
  // width where the placement shrinks it to the line
  it('should pack with the minimum the placement uses', () => {
    const tree = box(
      { 'flex-direction': 'column' },
      box(
        { 'flex-direction': 'row', 'flex-wrap': 'wrap' },
        text('a'.repeat(30), { 'flex-basis': '10', 'min-width': '0', 'white-space': 'nowrap' }),
        text('b'.repeat(30), { 'flex-basis': '10', 'min-width': '0', 'white-space': 'nowrap' })
      ),
      box({ width: '5', height: '1' })
    );

    const result = layoutTree(tree, { height: 10, width: 25 });
    expect(result.children[0].box).toMatchObject({ height: 1 });
    expect(result.children[1].box).toMatchObject({ y: 1 });
  });

  // the smallest a wrapping row can be is its widest single item, because
  // everything else can be pushed onto a line of its own
  it('should report its widest item as its minimum, not the sum', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box(
        { 'flex-direction': 'row', 'flex-wrap': 'wrap' },
        box({ width: '4', height: '1' }),
        box({ width: '4', height: '1' })
      ),
      box({ 'flex-grow': '1', height: '1' })
    );

    // the wrapping box shrinks to four and takes two rows rather than holding
    // the whole eight and pushing its sibling off the edge
    const [first] = picture(tree, 6, 2).split('\n');
    expect(first).toBe('ccccee');
  });
});

describe('order', () => {
  it('should change where a child is placed', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '2', height: '1', order: '2' }),
      box({ width: '2', height: '1', order: '1' })
    );

    // `b` is first in the tree and second on screen
    expect(picture(tree, 4, 1)).toBe('ccbb');
  });

  it('should leave the results in tree order', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '2', height: '1', order: '2' }),
      box({ width: '2', height: '1', order: '1' })
    );

    // `result.children[i]` still answers for `node.children[i]`, whatever the
    // placement did -- otherwise nothing above can match a box to its element
    const result = layoutTree(tree, { height: 1, width: 4 });
    expect(result.children[0].node).toBe(tree.children?.[0]);
    expect(result.children[0].box.x).toBe(2);
    expect(result.children[1].box.x).toBe(0);
  });

  it('should be stable for equal orders', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '1', height: '1' }),
      box({ width: '1', height: '1' }),
      box({ width: '1', height: '1' })
    );

    expect(picture(tree, 3, 1)).toBe('bcd');
  });

  // a node built by hand is the one way a string reaches `order`, and the sort
  // subtracts, so `'10'` comes after `'2'`. Deciding whether to sort at all has
  // to read it the same way, or a `>` that compares strings skips it (SIG-381)
  it('should place by the order the sort reads, for a hand-built node', () => {
    const ordered = (order: string): LayoutNode => {
      const node = box({ width: '2', height: '1' });
      return { ...node, style: { ...node.style, order: order as unknown as number } };
    };
    const tree = box({ 'flex-direction': 'row' }, ordered('10'), ordered('2'));

    expect(picture(tree, 4, 1)).toBe('ccbb');
  });
});

describe('align-content', () => {
  const wrapped = (declarations: Record<string, string>) =>
    box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap', ...declarations },
      box({ width: '3', height: '1' }),
      box({ width: '3', height: '1' })
    );

  it('should stretch the lines to fill the cross space by default', () => {
    const result = layoutTree(wrapped({}), { height: 4, width: 4 });
    // the *lines* share the four rows, two each, so the second starts halfway
    // down. The items keep their declared height -- stretching a line is not
    // stretching what is on it
    expect(result.children[0].box.y).toBe(0);
    expect(result.children[1].box.y).toBe(2);
    expect(result.children.map((child) => child.box.height)).toEqual([1, 1]);
  });

  it('should stretch an item with no declared cross size to its line', () => {
    const tall = box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap' },
      box({ width: '3' }),
      box({ width: '3' })
    );
    const result = layoutTree(tall, { height: 4, width: 4 });
    expect(result.children.map((child) => child.box.height)).toEqual([2, 2]);
  });

  it('should pack the lines at the start', () => {
    const result = layoutTree(wrapped({ 'align-content': 'flex-start' }), { height: 4, width: 4 });
    expect(result.children[0].box.y).toBe(0);
    expect(result.children[1].box.y).toBe(1);
  });

  it('should pack the lines at the end', () => {
    const result = layoutTree(wrapped({ 'align-content': 'flex-end' }), { height: 4, width: 4 });
    expect(result.children[1].box.y).toBe(3);
  });

  it('should center the lines', () => {
    const result = layoutTree(wrapped({ 'align-content': 'center' }), { height: 4, width: 4 });
    expect(result.children[0].box.y).toBe(1);
  });
});

describe('box-sizing', () => {
  it('should take a declared width as the outer box by default', () => {
    const tree = box({ 'flex-direction': 'row' }, box({ width: '6', padding: '1', height: '3' }));
    const result = layoutTree(tree, { height: 3, width: 10 });
    // six columns on screen, which is what `width: 6` means in a terminal
    expect(result.children[0].box.width).toBe(6);
    expect(result.children[0].content.width).toBe(4);
  });

  it('should add the padding on for content-box', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '6', padding: '1', height: '3', 'box-sizing': 'content-box' })
    );
    const result = layoutTree(tree, { height: 3, width: 10 });
    expect(result.children[0].box.width).toBe(8);
    expect(result.children[0].content.width).toBe(6);
  });
});

describe('nesting', () => {
  it('should lay out a tree several levels deep', () => {
    const tree = box(
      { 'flex-direction': 'column', padding: '1' },
      box({ 'flex-direction': 'row', height: '1' }, box({ width: '2' }), box({ 'flex-grow': '1' })),
      box({ 'flex-grow': '1' })
    );

    // depth-first: the root is `a`, the row is `b`, its two children are `c`
    // and `d`, and the second top-level child is `e`. The row is covered
    // completely by its own children, so no `b` shows
    expect(picture(tree, 8, 4)).toBe(['aaaaaaaa', 'accdddda', 'aeeeeeea', 'aaaaaaaa'].join('\n'));
  });

  it('should give a child the space its parent padding left', () => {
    const tree = box({ padding: '2' }, box({ 'flex-grow': '1' }));
    const result = layoutTree(tree, { height: 6, width: 10 });
    expect(result.children[0].box).toEqual({ height: 2, width: 6, x: 2, y: 2 });
  });
});

describe('degenerate sizes', () => {
  it('should survive a canvas with no room', () => {
    const tree = box({ 'flex-direction': 'row' }, box({ width: '3', height: '1' }));
    expect(() => layoutTree(tree, { height: 0, width: 0 })).not.toThrow();
  });

  it('should survive a box larger than the space it was given', () => {
    const tree = box({ 'flex-direction': 'row' }, box({ width: '100', height: '100' }));
    const result = layoutTree(tree, { height: 2, width: 4 });
    expect(result.box).toEqual({ height: 2, width: 4, x: 0, y: 0 });
  });

  it('should never produce a negative size', () => {
    const tree = box({ padding: '5' }, box({ 'flex-grow': '1' }));
    for (const region of boxes(layoutTree(tree, { height: 2, width: 2 }))) {
      expect(region.width).toBeGreaterThanOrEqual(0);
      expect(region.height).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('invariants', () => {
  it('should keep a min-width sibling inside the container', () => {
    // the flexible resolution started from the raw basis rather than the basis
    // already clamped to the item's own limits, so a sibling's `min-width` was
    // not accounted for while the space was handed to everyone else -- and the
    // trailing clamp then pushed it past the edge with the space already spent
    const tree = box(
      { 'flex-direction': 'row' },
      box({ 'flex-grow': '1', height: '1' }),
      box({ 'min-width': '4', 'flex-grow': '0', height: '1' })
    );

    const result = layoutTree(tree, { height: 1, width: 10 });
    expect(result.children.map((child) => child.box.width)).toEqual([6, 4]);
    checkInvariants(result);
  });

  it('should size a shrink-to-fit parent around its child min-width', () => {
    // a container with no declared size computed itself from its child's
    // *content* minimum and ignored the child's declared one, so it came out
    // zero wide with a six-wide child sitting outside it
    const tree = box(
      { 'flex-direction': 'row' },
      box(
        { 'flex-direction': 'row', 'flex-grow': '0', 'flex-shrink': '0', height: '1' },
        box({ 'min-width': '6', 'flex-grow': '0', 'flex-shrink': '0', height: '1' })
      )
    );

    const result = layoutTree(tree, { height: 1, width: 40 });
    expect(result.children[0].box.width).toBeGreaterThanOrEqual(6);
    checkInvariants(result);
  });

  it('should hold a column of text at the height it needs', () => {
    // the automatic minimum size existed on the row axis and not the column
    // one, so text in a column was crushed to a single row while the same text
    // in a row was correctly held at its longest word
    const tree = box({ 'flex-direction': 'column', width: '3' }, text('one two three'));
    const result = layoutTree(tree, { height: 1, width: 3 });
    expect(result.children[0].box.height).toBeGreaterThan(1);
  });

  it('should honor a declared size on the node it was handed', () => {
    // every other node's declared size is resolved by its parent, and the root
    // has no parent -- so `layoutTree(panel, { width: 80 })` gave the panel eighty
    // columns however wide it said it was
    const panel = box({ width: '5', height: '2', 'flex-direction': 'row' });
    expect(layoutTree(panel, { height: 10, width: 20 }).box).toEqual({
      height: 2,
      width: 5,
      x: 0,
      y: 0,
    });
  });

  it('should hold the invariants across a spread of trees', () => {
    const trees = [
      box({ 'flex-direction': 'row', gap: '1' }, box({ width: '3' }), box({ 'flex-grow': '1' })),
      box(
        { 'flex-direction': 'column', padding: '1' },
        box({ height: '2' }),
        box({ 'flex-grow': '1' })
      ),
      box(
        { 'flex-direction': 'row', 'justify-content': 'space-evenly' },
        box({ width: '1' }),
        box({ width: '1' }),
        box({ width: '1' })
      ),
      box(
        { 'flex-direction': 'row', 'flex-wrap': 'wrap' },
        box({ width: '4' }),
        box({ width: '4' }),
        box({ width: '4' })
      ),
      box({ 'flex-direction': 'row', border: 'single' }, box({ 'flex-grow': '1' })),
    ];

    for (const [index, tree] of trees.entries()) {
      for (const [width, height] of [
        [0, 0],
        [1, 1],
        [10, 3],
        [40, 8],
      ]) {
        const result = layoutTree(tree, { height, width });
        expect(() => checkInvariants(result), `tree ${index} at ${width}x${height}`).not.toThrow();
      }
    }
  });

  it('should lay the same tree out identically twice', () => {
    const tree = box(
      { 'flex-direction': 'row', 'justify-content': 'space-around' },
      box({ 'flex-grow': '1' }),
      box({ width: '3' }),
      box({ 'flex-grow': '2' })
    );

    expect(boxes(layoutTree(tree, { height: 3, width: 17 }))).toEqual(
      boxes(layoutTree(tree, { height: 3, width: 17 }))
    );
  });
});

describe('justify-content shares its remainder', () => {
  const three = (justify: string) =>
    box(
      { 'flex-direction': 'row', 'justify-content': justify },
      box({ width: '1', height: '1' }),
      box({ width: '1', height: '1' }),
      box({ width: '1', height: '1' })
    );

  it('should keep space-evenly gaps within a cell of each other', () => {
    // seven cells over four slots used to give three gaps of one and a trailing
    // gap of four, because a constant `Math.floor()` cannot hold a remainder
    const result = layoutTree(three('space-evenly'), { height: 1, width: 10 });
    const xs = result.children.map((child) => child.box.x);
    const gaps = [xs[0], xs[1] - xs[0] - 1, xs[2] - xs[1] - 1, 10 - xs[2] - 1];
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
  });

  it('should put the last item flush to the edge for space-between', () => {
    // the defining property of space-between, and it held only when the free
    // space happened to divide exactly
    const tree = box(
      { 'flex-direction': 'row', 'justify-content': 'space-between' },
      box({ width: '1', height: '1' }),
      box({ width: '1', height: '1' }),
      box({ width: '1', height: '1' }),
      box({ width: '1', height: '1' })
    );
    const result = layoutTree(tree, { height: 1, width: 14 });
    const last = result.children[3].box;
    expect(last.x + last.width).toBe(14);
  });
});

describe('auto margins', () => {
  it('should share the free space between two adjacent auto margins', () => {
    // only the following item's leading margin was honoured; a preceding item's
    // own trailing auto counted towards the denominator and then did nothing
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '2', height: '1', 'margin-right': 'auto' }),
      box({ width: '2', height: '1', 'margin-left': 'auto' })
    );

    expect(picture(tree, 12, 1)).toBe('bbaaaaaaaacc');
  });

  it('should still center a single item with auto on both sides', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '2', height: '1', 'margin-left': 'auto', 'margin-right': 'auto' })
    );
    expect(picture(tree, 10, 1)).toBe('aaaabbaaaa');
  });
});

describe('flexing from the basis', () => {
  it('should give two flex:1 columns the same width whatever their minimums', () => {
    // growing from the *clamped* size pays the minimum twice: the last fix
    // started there, so a column with a bigger min-content came out wider than
    // its equal-flex sibling
    const tree = box(
      { 'flex-direction': 'row' },
      box({ flex: '1', 'min-width': '2', height: '1' }),
      box({ flex: '1', 'min-width': '6', height: '1' })
    );

    expect(layoutTree(tree, { height: 1, width: 20 }).children.map((c) => c.box.width)).toEqual([
      10, 10,
    ]);
  });

  it('should still keep an inflexible min-width sibling inside the container', () => {
    // the case the last fix was for, which the correct version also has to keep
    const tree = box(
      { 'flex-direction': 'row' },
      box({ 'flex-grow': '1', height: '1' }),
      box({ 'min-width': '4', 'flex-grow': '0', height: '1' })
    );

    const result = layoutTree(tree, { height: 1, width: 10 });
    expect(result.children.map((c) => c.box.width)).toEqual([6, 4]);
    checkInvariants(result);
  });

  it('should let a declared-size box with children shrink', () => {
    // the automatic minimum is `min(content-based, specified)`. Reporting the
    // declared size flat meant every real panel -- one with children -- could
    // not shrink at all
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '8', height: '1' }, box({ width: '1', height: '1' })),
      box({ width: '8', height: '1' }, box({ width: '1', height: '1' }))
    );

    const result = layoutTree(tree, { height: 1, width: 10 });
    expect(result.children.map((c) => c.box.width)).toEqual([5, 5]);
    checkInvariants(result);
  });
});

describe('reversed directions', () => {
  it('should pack a row-reverse from the right', () => {
    const tree = box(
      { 'flex-direction': 'row-reverse' },
      box({ width: '2', height: '1' }),
      box({ width: '2', height: '1' })
    );

    // reversing the items moves main-start to the other edge, and the
    // justification has to move with it
    expect(picture(tree, 8, 1)).toBe('aaaaccbb');
  });

  it('should send flex-end to the left in a row-reverse', () => {
    const tree = box(
      { 'flex-direction': 'row-reverse', 'justify-content': 'flex-end' },
      box({ width: '2', height: '1' }),
      box({ width: '2', height: '1' })
    );
    expect(picture(tree, 8, 1)).toBe('ccbbaaaa');
  });

  it('should pack wrap-reverse lines from the bottom', () => {
    const tree = box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap-reverse', 'align-content': 'flex-start' },
      box({ width: '3', height: '1' }),
      box({ width: '3', height: '1' })
    );

    const result = layoutTree(tree, { height: 4, width: 4 });
    const ys = result.children.map((c) => c.box.y).sort((a, b) => a - b);
    expect(ys[1]).toBe(3);
  });
});

describe('align-content shares its remainder', () => {
  it('should put the last line flush to the far edge for space-between', () => {
    const tree = box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap', 'align-content': 'space-between' },
      box({ width: '3', height: '1' }),
      box({ width: '3', height: '1' }),
      box({ width: '3', height: '1' })
    );

    const result = layoutTree(tree, { height: 8, width: 4 });
    const last = result.children[2].box;
    expect(last.y + last.height).toBe(8);
  });
});

describe('measurement', () => {
  it('should not count a border twice when measuring an empty box', () => {
    // `declaredWidth` is already the border box, and the empty branch added the
    // insets again -- so a bordered `width: 17` measured nineteen
    expect(measureSubtree(box({ width: '17', border: 'single', height: '3' }), 40)).toMatchObject({
      height: 3,
      width: 17,
    });
  });

  it('should measure a content-box declaration as its outer size', () => {
    expect(
      measureSubtree(
        box({ width: '10', height: '3', padding: '2', 'box-sizing': 'content-box' }),
        40
      )
    ).toMatchObject({ height: 7, width: 14 });
  });

  it('should apply padding to the axis it belongs to', () => {
    // `insets()` already answers for the axis and `makeItem()` swapped them
    // again, so a row container read the vertical inset as its main one
    const tree = box(
      { 'flex-direction': 'row', 'align-items': 'flex-start' },
      box({ width: '6', height: '1', 'padding-left': '2', 'box-sizing': 'content-box' })
    );
    expect(layoutTree(tree, { height: 5, width: 20 }).children[0].box).toMatchObject({
      height: 1,
      width: 8,
    });
  });

  it('should give text the height its resolved width needs', () => {
    // the first measure happens at the whole content box, before any flexing --
    // two texts sharing twenty columns each measured twenty wide and one row
    // tall, then got ten each and stayed one row
    const tree = box(
      { 'flex-direction': 'row', 'align-items': 'flex-start' },
      text('aaaa bbbb cccc dddd'),
      text('eeee ffff gggg hhhh')
    );

    const result = layoutTree(tree, { height: 5, width: 20 });
    expect(result.children.map((c) => c.box.height)).toEqual([2, 2]);
  });

  it('should measure a column child at the width its own max-width leaves it', () => {
    // a column's width is its *cross* size, so the post-flex re-measure in
    // `placeLine()` is a row's alone -- and a `max-width` decides the column
    // child's width outright. Measured at the container's twenty this text
    // wrapped to two rows, and was then placed six wide, where it needs six
    const tree = box(
      { 'flex-direction': 'column', width: '20' },
      text('one two three four five six', { 'max-width': '6' })
    );

    const result = layoutTree(tree, { height: 10, width: 20 });
    expect(result.children[0].box).toMatchObject({ height: 6, width: 6 });
    checkInvariants(result);
  });

  it('should size an auto column around what its max-width child really needs', () => {
    // the same width has to reach the *intrinsic* measure, or the fix above only
    // moves the error: the column asked how tall its child was at twenty columns,
    // got two, and was drawn two rows around a child six rows tall
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row', width: '20' },
      box({ 'flex-direction': 'column' }, text('one two three four five six', { 'max-width': '6' }))
    );

    const result = layoutTree(tree, { height: 10, width: 20 });
    expect(result.children[0].box.height).toBe(6);
    checkInvariants(result);
  });

  it('should lay a text out at the width its own limit leaves it', () => {
    // `measure()` had one argument doing two jobs: the width to lay the content
    // out in, and the block a percentage resolves against. A declared `width`
    // won over the clamp so that the second job stayed correct, and the text was
    // then wrapped for a width the box never had -- six wide, three rows, around
    // six rows of text, so half of it was simply gone. The two jobs are two
    // arguments now, so the declaration is resolved against the containing block
    // and the content is laid out at what the limit left
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row', width: '20' },
      text('one two three four five six', { 'max-width': '6', width: '10' })
    );

    expect(layoutTree(tree, { height: 10, width: 20 }).children[0].box).toMatchObject({
      height: 6,
      width: 6,
    });
  });

  it('should resolve a percentage width against the block, not the room left by a margin', () => {
    // the same argument doing two jobs, one level along: `makeItem()` resolved
    // this child's `50%` against the content box and handed `measure()` the room
    // left after its margin, which resolved the same declaration against
    // sixteen. So the box was placed ten wide with its text wrapped for eight,
    // and one declaration meant two things four lines apart
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row', width: '20' },
      text('aa bb cc', { 'margin-left': '4', width: '50%' })
    );

    expect(layoutTree(tree, { height: 10, width: 20 }).children[0].box).toMatchObject({
      height: 1,
      width: 10,
    });
  });

  it('should lay a percentage-limited text out at the width it is placed at', () => {
    // a percentage of a containing block that is not settled is `auto`, which is
    // CSS's rule -- so the column first sizes itself around a child measured
    // without the limit, eighteen wide and two rows. What closes the gap is the
    // re-measure: once flexing has settled the column's own width, its subtree
    // is measured again with that width as a definite containing block, the
    // `50%` resolves to nine, and the column comes out as tall as the four rows
    // the text needs there.
    //
    // This used to overflow -- a two-row box around a four-row text -- and the
    // entry recording it said that closing it needed the containing block known
    // before the subtree was measured, which is iteration. It is: one round of
    // it, taken where the width stops being a guess.
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row', width: '20' },
      box(
        { 'flex-direction': 'column' },
        text('one two three four five six', { 'max-width': '50%' })
      )
    );

    const result = layoutTree(tree, { height: 10, width: 20 });
    expect(result.children[0].box).toMatchObject({ height: 4, width: 18 });
    expect(result.children[0].children[0].box).toMatchObject({ height: 4, width: 9 });
    checkInvariants(result);
  });

  it('should measure a declared size on a text as the size it will be placed at', () => {
    // the `measure` branch reported the content's own size and ignored the
    // declaration the two branches below it honour, so an auto-width column
    // around a `width: 10` text whose content wraps to five measured itself five
    // and drew the child outside its own box
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row' },
      box({ 'flex-direction': 'column' }, text('aa bb', { width: '10' }))
    );

    const result = layoutTree(tree, { height: 10, width: 20 });
    expect(result.children[0].box.width).toBe(10);
    checkInvariants(result);
  });

  it('should leave a row child measured at the width flexing gave it', () => {
    // the mirror of the two above, pinned so the column fix stays the column's:
    // a row's main axis is the width, so the basis has to stay the unclamped
    // content size for the flex algorithm to do the clamping -- a `max-width: 6`
    // item is still six wide, not the five its content wraps to at six
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row', width: '20' },
      text('one two three four five six', { 'max-width': '6' })
    );

    expect(layoutTree(tree, { height: 10, width: 20 }).children[0].box).toMatchObject({
      height: 6,
      width: 6,
    });
  });
});

describe('wrapping counts margins', () => {
  it('should break a line when a margin is what makes it too wide', () => {
    const tree = box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap' },
      box({ width: '5', height: '1', 'margin-left': '2', 'flex-shrink': '0' }),
      box({ width: '5', height: '1', 'margin-left': '2', 'flex-shrink': '0' })
    );

    const result = layoutTree(tree, { height: 4, width: 10 });
    // on a second line, wherever `align-content` put it -- the point is that
    // seven and seven do not share a ten-wide line
    expect(result.children[1].box.y).toBeGreaterThan(0);
    checkInvariants(result);
  });
});

describe('a line is as tall as its items can be', () => {
  it('should take a min-height into account when sizing a line', () => {
    // a line took the *unclamped* cross size, so it came out too short for an
    // item with a min-height and the next line started on top of it
    const tree = box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap', 'max-width': '6' },
      box({ 'min-height': '5', flex: '1' }),
      box({ width: '6', height: '2' })
    );

    checkInvariants(layoutTree(tree, { height: 10, width: 6 }));
  });
});

describe('the same node used twice', () => {
  it('should get a result each', () => {
    // the results were rebuilt by node identity, so two appearances of one node
    // collapsed into a single entry
    const shared = box({ width: '2', height: '1' });
    const tree = box({ 'flex-direction': 'row' }, shared, box({ width: '1', height: '1' }), shared);

    const result = layoutTree(tree, { height: 1, width: 8 });
    expect(result.children).toHaveLength(3);
    expect(result.children.map((c) => c.box.x)).toEqual([0, 2, 3]);
  });
});

describe('the measure cache is keyed on everything that changes an answer', () => {
  // `measure()` returns a stored answer when `available`, `containing`, `definite`
  // and `crossWidth` all match, and each of the four was a field the suite passed
  // without (SIG-453): deleting any of them from the comparison left every test
  // green, and for the last three 3,000 generated trees laid out identically. Each test below is the
  // smallest tree found in which two asks differ in that field alone, and each
  // was checked by removing the field from the comparison and watching it fail.

  it('should not hand a column child the answer it gave the same node in a row', () => {
    // `crossWidth` says whether the width is the container's cross axis, which
    // does not flex -- so a `max-width: 6` text in a column is six wide and wraps
    // at six, and in a row it reports the width its content takes at the room it
    // was offered. One node reached from both is the one place the two asks meet,
    // and the row's answer (27 wide) must not become the column's (5 wide). Both
    // parents have no width of their own, so the text is measured in each at the
    // same room, against the same unsettled block, and only the axis differs
    const shared = text('one two three four five six', { 'max-width': '6' });
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row', width: '40' },
      box({ 'flex-direction': 'row' }, shared),
      box({ 'flex-direction': 'column' }, shared)
    );

    const result = layoutTree(tree, { height: 10, width: 40 });
    expect(result.children[0].box).toMatchObject({ height: 6, width: 6 });
    expect(result.children[1].box).toMatchObject({ height: 6, width: 5 });
  });

  it('should measure a subtree again once its width is the one it will be placed at', () => {
    // `definite` is what turns the containing block from a guess into a base a
    // percentage resolves against. A `flex-grow` row child is offered the whole
    // row and given the whole row, so the two asks have the same room and the same
    // containing block and differ only in whether the room is final -- and the
    // `50%` is `auto` in the first and ten cells in the second. Answered from the
    // first, the box was sized around a text that wrapped at twenty and drawn two
    // rows tall around a text placed three rows tall
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row', width: '20' },
      box(
        { 'flex-direction': 'column', 'flex-grow': '1' },
        text('one two three four five six', { 'max-width': '50%' })
      )
    );

    const result = layoutTree(tree, { height: 10, width: 20 });
    expect(result.children[0].box).toMatchObject({ height: 3, width: 20 });
    expect(result.children[0].children[0].box).toMatchObject({ height: 3, width: 10 });
    checkInvariants(result);
  });

  it('should measure the children of a row child against the containing block they end up with', () => {
    // `containing` is what a percentage resolves against, and `undefined` is a
    // different answer from a number even where `definite` and the room agree.
    // A row's child is always asked `definite: false`, so while the inner row is
    // measured its own content box is not settled and the text's `width: 50%` is
    // `auto`; `remeasureLine()` then asks again with the room final, and it is
    // forty. The text's automatic minimum is `min(longest
    // word, declaration)`, so the `50%` is what keeps it at twenty rather than
    // thirty -- and answered from the first measure it was thirty wide, pushing
    // the fixed sibling to ten
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row', width: '40' },
      box(
        { 'flex-direction': 'row', 'flex-grow': '1' },
        text('x'.repeat(30), { width: '50%' }),
        box({ height: '1', width: '30' })
      )
    );

    const result = layoutTree(tree, { height: 10, width: 40 });
    const [wide, fixed] = result.children[0].children;
    expect(wide.box).toMatchObject({ height: 2, width: 20, x: 0 });
    expect(fixed.box).toMatchObject({ height: 1, width: 20, x: 20 });
  });

  it('should measure a node at the width it was given, not the one it was last given', () => {
    // `available` differs in the two asks of one shared text, and nothing else
    // does: the first row's fixed sibling leaves the text ten cells, the second
    // row's leaves it all twenty, and both rows are settled and ask through
    // `remeasureLine()`. Answered from the first row's ask the second wrapped at
    // ten and was two rows tall
    const shared = text('one two three four');
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'column', width: '20' },
      box(
        { 'flex-direction': 'row', width: '20' },
        shared,
        box({ 'flex-shrink': '0', height: '1', width: '10' })
      ),
      box({ 'flex-direction': 'row', width: '20' }, shared)
    );

    const result = layoutTree(tree, { height: 10, width: 20 });
    expect(result.children[0].children[0].box).toMatchObject({ height: 2, width: 10 });
    expect(result.children[1].children[0].box).toMatchObject({ height: 1, width: 18 });
    expect(result.children[1].box.height).toBe(1);
  });
});

describe('percentage sizes round per box', () => {
  it('should round each box on its own, so two 50% siblings ask for more than there is', () => {
    // `resolveLength()` rounds a percentage rather than truncating it, and it rounds
    // one box at a time: 50% of five is 2.5 twice, and each answers 3. Nothing
    // here is a partition to hand out, so `distributeCells()` is not what this is --
    // the row is put back to exactly full by the shrink pass, which *is*
    // `distributeCells()`, and 3 + 3 becomes 3 + 2
    const tree = box(
      { 'flex-direction': 'row' },
      box({ height: '1', width: '50%' }),
      box({ height: '1', width: '50%' })
    );

    const result = layoutTree(tree, { height: 1, width: 5 });
    expect(result.children.map((c) => c.box.width)).toEqual([3, 2]);
    checkInvariants(result);
  });

  it('should overflow when the boxes that rounded up cannot shrink', () => {
    // with nothing to give back, the two threes stay three and the second one
    // leaves the container. That is the price of whole cells: CSS keeps the
    // halves and paints them, and there is no half cell to paint
    const tree = box(
      { 'flex-direction': 'row' },
      box({ 'flex-shrink': '0', height: '1', width: '50%' }),
      box({ 'flex-shrink': '0', height: '1', width: '50%' })
    );

    const result = layoutTree(tree, { height: 1, width: 5 });
    expect(result.children.map((c) => c.box.width)).toEqual([3, 3]);
    expect(() => checkInvariants(result)).toThrow(/escapes content/);
  });

  it('should not round a small percentage away', () => {
    // the half that rounding buys: 50% of five is three rather than the two
    // truncation gives, and 10% of five is a cell rather than nothing at all
    const half = box(
      { 'flex-direction': 'row' },
      box({ 'flex-shrink': '0', height: '1', width: '50%' })
    );
    const tenth = box(
      { 'flex-direction': 'row' },
      box({ 'flex-shrink': '0', height: '1', width: '10%' })
    );

    expect(layoutTree(half, { height: 1, width: 5 }).children[0].box.width).toBe(3);
    expect(layoutTree(tenth, { height: 1, width: 5 }).children[0].box.width).toBe(1);
  });
});

describe('percentage margins', () => {
  it('should resolve against the width on both axes', () => {
    // CSS resolves every percentage margin against the containing block's
    // width. Using the main axis made one declaration mean two things -- one at
    // measure time and another at placement
    const tree = box(
      { 'flex-direction': 'column', width: '10' },
      box({ height: '2', 'margin-top': '50%' })
    );

    expect(layoutTree(tree, { height: 20, width: 10 }).children[0].box.y).toBe(5);
  });
});

describe('position: relative', () => {
  it('should offset a box by its insets', () => {
    // `position` and the four insets parsed, marked layout dirty, and were
    // never read: the box laid out in flow at the origin and `top`/`left` did
    // nothing at all
    const tree = box(
      { 'flex-direction': 'row' },
      box({ position: 'relative', top: '2', left: '2', width: '3', height: '1' })
    );

    expect(picture(tree, 10, 3)).toBe(['aaaaaaaaaa', 'aaaaaaaaaa', 'aabbbaaaaa'].join('\n'));
  });

  it('should leave the flow where it was', () => {
    // the space stays reserved at the un-offset position, which is what
    // separates `relative` from taking the box out of flow: the sibling is
    // placed as though nothing moved
    const tree = box(
      { 'flex-direction': 'row' },
      box({ position: 'relative', top: '1', left: '3', width: '2', height: '1' }),
      box({ width: '2', height: '1' })
    );

    const result = layoutTree(tree, { height: 3, width: 10 });
    expect(result.children[0].box).toMatchObject({ x: 3, y: 1 });
    expect(result.children[1].box).toMatchObject({ x: 2, y: 0 });
  });

  it('should keep an inset physical when the direction is reversed', () => {
    // `top` is down the screen and `left` is across it, whatever the main axis
    // is doing. Reading them as main-start and cross-start would make one
    // declaration mean two things depending on the container it landed in
    // one across and two down, so reading them as main and cross would move the
    // box somewhere else rather than to the same place by arithmetic accident
    const child = { height: '1', left: '1', position: 'relative', top: '2', width: '2' };
    const at = (direction: string) =>
      layoutTree(box({ 'flex-direction': direction }, box(child)), { height: 3, width: 10 })
        .children[0].box;

    // the flow puts each of these somewhere different, and every one of them
    // then moves one cell right and two cells down from wherever that was
    expect(at('row')).toMatchObject({ x: 0 + 1, y: 0 + 2 });
    expect(at('row-reverse')).toMatchObject({ x: 10 - 2 + 1, y: 0 + 2 });
    expect(at('column')).toMatchObject({ x: 0 + 1, y: 0 + 2 });
    expect(at('column-reverse')).toMatchObject({ x: 0 + 1, y: 3 - 1 + 2 });
  });

  it('should ignore an inset on a static box', () => {
    // what CSS does, and the reason `position` starts at `static`: a stray
    // `top` in a stylesheet moves nothing until something says it may
    const tree = box({ 'flex-direction': 'row' }, box({ top: '2', left: '2', width: '3' }));
    expect(layoutTree(tree, { height: 3, width: 10 }).children[0].box).toEqual({
      height: 3,
      width: 3,
      x: 0,
      y: 0,
    });
  });

  it('should read bottom and right as a push the other way', () => {
    // the padding is two and the push is one, so neither an ignored offset nor
    // an ignored padding lands on the same answer
    const tree = box(
      { 'flex-direction': 'column', padding: '2' },
      box({ position: 'relative', bottom: '1', right: '1', width: '2', height: '1' })
    );

    expect(layoutTree(tree, { height: 6, width: 8 }).children[0].box).toEqual({
      height: 1,
      width: 2,
      x: 1,
      y: 1,
    });
  });

  it('should let top beat bottom and left beat right', () => {
    // over-constrained, and CSS picks a winner rather than averaging the two
    // into a compromise neither declaration asked for
    const tree = box(
      { 'flex-direction': 'row' },
      box({ position: 'relative', top: '2', bottom: '1', left: '2', right: '1', width: '2' })
    );

    const { box: placed } = layoutTree(tree, { height: 4, width: 10 }).children[0];
    expect(placed.x).toBe(2);
    expect(placed.y).toBe(2);
  });

  it('should let a zero top beat a bottom', () => {
    // the winner is whichever inset was *declared*, so a `top: 0` is an answer
    // rather than a falsy value the other edge gets to overrule
    const tree = box(
      { 'flex-direction': 'column', padding: '2' },
      box({ position: 'relative', top: '0', bottom: '2', left: '0', right: '2', height: '1' })
    );

    const { box: placed } = layoutTree(tree, { height: 6, width: 8 }).children[0];
    expect(placed.x).toBe(2);
    expect(placed.y).toBe(2);
  });

  it('should resolve a percentage inset per axis', () => {
    // `top` against the containing block's height, which is CSS and is *not*
    // what the margins do -- those resolve against the width on both axes
    const tree = box(
      { 'flex-direction': 'row' },
      box({ position: 'relative', top: '50%', left: '50%', width: '2', height: '1' })
    );

    const { box: placed } = layoutTree(tree, { height: 4, width: 10 }).children[0];
    expect(placed.x).toBe(5);
    expect(placed.y).toBe(2);
  });

  it('should resolve a percentage inset against the content box, not the border box', () => {
    // the containing block is what is inside the padding and border, so a
    // padded parent answers for less than it is wide
    const tree = box(
      { 'flex-direction': 'row', padding: '1', border: 'single' },
      box({ position: 'relative', left: '50%', width: '2', height: '1' })
    );

    // twelve wide, four of that border and padding, so the containing block is
    // eight and half of it is four -- against the border box it would be six
    const { box: placed } = layoutTree(tree, { height: 5, width: 12 }).children[0];
    expect(placed.x).toBe(2 + 4);
  });

  it('should carry the children of an offset box with it', () => {
    // the offset is applied where the box is placed, so everything inside it is
    // placed relative to a box that has already moved
    const tree = box(
      { 'flex-direction': 'row' },
      box(
        { position: 'relative', top: '1', left: '1', width: '4', height: '3', padding: '1' },
        box({ width: '2', height: '1' })
      )
    );

    const result = layoutTree(tree, { height: 5, width: 10 });
    expect(result.children[0].box).toMatchObject({ x: 1, y: 1 });
    // one for the offset and one for the padding, where an unmoved box would
    // have put it at (1, 1)
    expect(result.children[0].children[0].box).toMatchObject({ x: 2, y: 2 });
  });

  it('should offset the root it was handed', () => {
    // every other node's offset is applied by the parent that places it, and
    // the root has no parent -- the same gap its declared size had
    const root = box({ position: 'relative', top: '1', left: '1', width: '2', height: '1' });
    expect(layoutTree(root, { height: 4, width: 10 }).box).toEqual({
      height: 1,
      width: 2,
      x: 1,
      y: 1,
    });
  });

  it('should hold the invariants while overlapping a sibling', () => {
    // an offset box landing on a sibling or leaving its parent is the point of
    // the property rather than a failure of the engine, so `checkInvariants()`
    // excuses it -- and excuses nothing else on the tree
    const tree = box(
      { 'flex-direction': 'row' },
      box({ width: '4', height: '2' }),
      box({ position: 'relative', left: '-4', top: '1', width: '4', height: '2' })
    );

    const result = layoutTree(tree, { height: 4, width: 10 });
    // the overlap is asserted rather than assumed: an exemption that is never
    // exercised would pass this test with the offset never applied at all
    expect(result.children[1].box).toEqual({ height: 2, width: 4, x: 0, y: 1 });
    expect(() => checkInvariants(result)).not.toThrow();
  });

  it('should still catch a relative box that overflows without having moved', () => {
    // the exemption is keyed on the box having moved, not on the keyword and
    // not on the declaration: a `top: 0` is declared and moves nothing, and a
    // placement bug under either box must not hide behind the property
    const nowhere: Record<string, string>[] = [{}, { top: '0' }, { left: '0%' }];

    for (const declared of nowhere) {
      const tree = box(
        { 'flex-direction': 'row' },
        box({ position: 'relative', width: '20', 'flex-shrink': '0', height: '1', ...declared })
      );

      expect(
        () => checkInvariants(layoutTree(tree, { height: 1, width: 10 })),
        JSON.stringify(declared)
      ).toThrow(/escapes/);
    }
  });
});

describe('min and max are applied once, by whoever sized the node', () => {
  it('should resolve a percentage against the containing block and not the size allocated', () => {
    // `max-width: 50%` was read twice: once against the row's ten columns, which
    // clamped each growing item to five, and again against the five it had just
    // been given, which clamped it to three. The siblings' positions still came
    // from the first answer, so each box came back two columns short of the hole
    // reserved for it
    const tree = box(
      { 'flex-direction': 'row' },
      box({ 'flex-grow': '1', 'max-width': '50%' }),
      box({ 'flex-grow': '1', 'max-width': '50%' })
    );

    expect(picture(tree, 10, 2)).toBe(['bbbbbccccc', 'bbbbbccccc'].join('\n'));
    checkInvariants(layoutTree(tree, { height: 2, width: 10 }));
  });

  it('should resolve a cross-axis maximum against the containing block', () => {
    // the same defect on the other axis: stretched to eight rows, clamped to
    // four by `max-height: 50%`, then clamped to two by reading the four back
    const tree = box(
      { 'flex-direction': 'row', height: '8', width: '4' },
      box({ 'flex-grow': '1', 'max-height': '50%' })
    );

    expect(picture(tree, 4, 8)).toBe(
      ['bbbb', 'bbbb', 'bbbb', 'bbbb', 'aaaa', 'aaaa', 'aaaa', 'aaaa'].join('\n')
    );
  });

  it('should resolve down a column against the containing block', () => {
    const tree = box(
      { 'flex-direction': 'column', height: '8', width: '3' },
      box({ 'flex-grow': '1', 'max-height': '50%' }),
      box({ 'flex-grow': '1', 'max-height': '50%' })
    );

    expect(picture(tree, 3, 8)).toBe(
      ['bbb', 'bbb', 'bbb', 'bbb', 'ccc', 'ccc', 'ccc', 'ccc'].join('\n')
    );
    checkInvariants(layoutTree(tree, { height: 8, width: 3 }));
  });

  it('should resolve the root against the space it was given', () => {
    // the root has no parent, so its containing block is `opts` -- not the width
    // its own declaration asked for, which is what the second resolution read
    const panel = box({ width: '20', 'max-width': '50%', height: '2' });

    expect(layoutTree(panel, { height: 4, width: 40 }).box.width).toBe(20);
  });

  it('should resolve a nested percentage against its own parent', () => {
    // three levels, each half the one above: 40, then 20, then 10
    const tree = box(
      { 'flex-direction': 'row', height: '1' },
      box(
        { 'flex-direction': 'row', 'flex-grow': '1', 'max-width': '50%' },
        box({ 'flex-grow': '1', 'max-width': '50%' })
      )
    );

    const result = layoutTree(tree, { height: 1, width: 40 });
    expect(result.children[0].box.width).toBe(20);
    expect(result.children[0].children[0].box.width).toBe(10);
  });

  it('should not measure the root at the width its own limits clamped it to', () => {
    // moving the root's clamp into `layoutTree()` made it tempting to measure at the
    // clamped width, and `measure()` reads the node's own `width` back off that
    // argument: `50%` of the eight the `max-width` left it is four, so the text
    // wrapped six rows deep inside a box eight columns wide. Two rows is what it
    // needs at eight, and what measuring at the declared twenty also gives
    const root = text('aa bb cc dd ee ff', { width: '50%', 'max-width': '8' });

    expect(layoutTree(root, { width: 40 }).box).toEqual({ height: 2, width: 8, x: 0, y: 0 });
  });

  it('should not re-clamp a size against an automatic minimum it cannot see', () => {
    // the other half of the same defect, with nothing percentage about it. The
    // parent held this text at the three rows it needs -- `min` wins over `max`
    // -- and the second clamp read `min-height: auto` as no minimum at all,
    // because the content-based one lives in a measurement only the parent takes.
    // So the text came back one row tall into a three-row hole
    const tree = box(
      { 'flex-direction': 'column', height: '6', width: '5' },
      text('one two three', { 'max-height': '1' }),
      box({ height: '1' })
    );

    expect(picture(tree, 5, 6)).toBe(
      ['bbbbb', 'bbbbb', 'bbbbb', 'ccccc', 'aaaaa', 'aaaaa'].join('\n')
    );
    checkInvariants(layoutTree(tree, { height: 6, width: 5 }));
  });
});

describe('a wrapped line is as tall as its text turned out to be', () => {
  it('should size a line from the height its text re-measured to', () => {
    // a line's cross size was taken from `item.crossSize`, which is the height
    // the item measured at the whole content box -- and the re-measure that
    // makes a narrowed text taller ran later, in `placeLine()`. So the line
    // stayed one row tall around a text that had wrapped to two, and the next
    // line was placed on top of the first one's second row. The picture shows
    // it: `c` is painted after `b`, so the overlap reads as `b` losing a row
    const tree = box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap', 'align-content': 'flex-start' },
      text('hello world', { 'flex-basis': '6' }),
      text('again', { 'flex-basis': '6' })
    );

    expect(picture(tree, 11, 4)).toBe(
      ['bbbbbbaaaaa', 'bbbbbbaaaaa', 'ccccccaaaaa', 'aaaaaaaaaaa'].join('\n')
    );
    checkInvariants(layoutTree(tree, { height: 4, width: 11 }));
  });

  it('should still let a stretched line grow a text to fill it', () => {
    // the re-measure moving out of `placeLine()` left it reading the height
    // back off the item, and `stretch` has to keep taking the larger of the
    // room and that height: a text's rows past the bottom of its box are lost,
    // while a box crushed by `stretch` merely overflows with its children
    const tree = box(
      { 'flex-direction': 'row', 'align-items': 'stretch' },
      text('hello there world', { 'flex-basis': '5' })
    );

    expect(layoutTree(tree, { height: 6, width: 11 }).children[0].box.height).toBe(6);
    expect(layoutTree(tree, { height: 1, width: 11 }).children[0].box.height).toBe(3);
  });
});

describe('a row is as tall as the widths flexing hands out', () => {
  // SIG-125. A label-and-description row is what a CLI is made of, and its
  // intrinsic height was taken with every child offered the *whole* content box
  // while placement hands each one a share -- so the description measured two
  // lines in the room it was offered, was placed in the column flexing gave it
  // where it needs three, and the row reserved one row too few
  const labelAndDescription = () =>
    box(
      { 'column-gap': '1', 'flex-direction': 'row' },
      text('label', { 'flex-shrink': '0', 'white-space': 'nowrap' }),
      text('one two three four five six seven', { 'flex-basis': '0', 'flex-grow': '1' })
    );

  it('should measure the row at the height its own placement comes to', () => {
    // the claim in one line: what the measure says and what the layout does are
    // the same number. It said two
    expect(measureSubtree(labelAndDescription(), 20).height).toBe(3);
    expect(layoutTree(labelAndDescription(), { width: 20 }).children[1].box.height).toBe(3);
  });

  it('should give the block after it the rows it was promised', () => {
    // the picture is the point: `c` is the label, `d` the description, and `e`
    // the block after. `e` used to be painted over `d`'s third row, because the
    // row reserved two and its child took three
    const tree = box({ 'flex-direction': 'column' }, labelAndDescription(), text('after'));

    expect(picture(tree, 19, 4)).toBe(
      [
        'cccccbddddddddddddd',
        'cccccbddddddddddddd',
        'cccccbddddddddddddd',
        'eeeeeeeeeeeeeeeeeee',
      ].join('\n')
    );
    checkInvariants(layoutTree(tree, { height: 4, width: 19 }));
  });

  it('should not draw through a border it is inside', () => {
    // the same defect one layer in: the bordered box's own cross size comes from
    // this measure, so the third line was drawn over the bottom border
    const tree = box({ border: 'single' }, labelAndDescription());

    expect(layoutTree(tree, { width: 24 }).box.height).toBe(5);
    checkInvariants(layoutTree(tree, { height: 5, width: 24 }));
  });

  it('should re-measure an item whose basis was its own content', () => {
    // every other test in this block gives the description a `flex-basis`, and that
    // leaves the commonest shape of all uncovered: two plain texts in a row, each
    // with `flex-basis: auto`, so each basis *is* its content width and flexing
    // only ever shrinks it. Found by asking for a mutation that survives the suite
    // -- skipping the re-measure for a content-sized item that shrank reads as a
    // width-only change and passed every assertion here, because none of them had
    // one. It is SIG-125 with the default basis
    const inner = () =>
      box({ 'flex-direction': 'row' }, text('aaaa bbbb cccc dddd'), text('eeee ffff gggg hhhh'));
    const tree = box({ 'flex-direction': 'column' }, inner(), text('after'));

    // each text is one line at twenty and two lines at the ten flexing gives it, so
    // the row is two rows and `after` starts on the third
    expect(measureSubtree(tree, 20).height).toBe(3);
    // and the row itself reports two rows as its *minimum* as well as its height.
    // It reported one: the minimum was read at the pre-flex width, where each text
    // is a single line, so a column parent -- which clamps a child's basis up to
    // its automatic minimum and no further -- squeezed the row to one row around
    // two rows of text
    expect(measureSubtree(inner(), 20)).toMatchObject({ height: 2, minHeight: 2 });
    expect(
      layoutTree(box({ 'flex-direction': 'column', height: '1', width: '20' }, inner()), {
        height: 1,
        width: 20,
      }).children[0].box.height
    ).toBe(2);
    expect(picture(tree, 19, 3)).toBe(
      ['ccccccccccddddddddd', 'ccccccccccddddddddd', 'eeeeeeeeeeeeeeeeeee'].join('\n')
    );
    checkInvariants(layoutTree(tree, { height: 3, width: 19 }));
  });

  it('should re-measure every item on a line, not just the first two', () => {
    // three children on one line, and the middle one is the only one that re-wraps.
    // Asked for as a mutation that survives the suite: skipping `remeasureLine()`
    // for a line of more than two items left every assertion in this block green,
    // because each of them puts one or two items on the line that matters
    const tree = () =>
      box(
        { 'column-gap': '1', 'flex-direction': 'row' },
        text('L', { 'flex-shrink': '0', 'white-space': 'nowrap' }),
        text('one two three four five six seven eight', {
          'flex-basis': '0',
          'flex-grow': '1',
        }),
        text('R', { 'flex-shrink': '0', 'white-space': 'nowrap' })
      );

    // the middle text gets eighteen of twenty-two and wraps to three rows there,
    // where the whole content box would have been two
    expect(measureSubtree(tree(), 22)).toMatchObject({ height: 3, minHeight: 3 });
    expect(layoutTree(tree(), { width: 22 }).children[1].box.height).toBe(3);
  });

  it('should keep a one-line wrapping row squeezable', () => {
    // `wrapping` is true whenever `flex-wrap` is not `nowrap` and there are two
    // children, whether or not they land on two lines -- so the wrapping branch
    // used to overwrite the minimum with the flexed cross size even for a row that
    // packed onto one line, and a column parent could no longer squeeze it. The
    // inner box is five rows around two rows of text and a box that can give its
    // three up, so its own minimum is two: that is what this row can be squeezed
    // to, and reporting five refuses a squeeze the placement allows. It is built
    // from content and not given a `height` of five, because a child the row does
    // not stretch is held at the size it is placed at (SIG-911) and that fixture
    // would then be five either way
    const tree = box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap' },
      box({ 'flex-direction': 'column' }, box({ height: '3' }), text('a'), text('b')),
      text('c')
    );

    expect(measureSubtree(tree, 20)).toMatchObject({ height: 5, minHeight: 2 });
  });

  it('should not let a multi-line wrapping row claim it can be one line tall', () => {
    // the other half of the same expression, and it was unguarded when it was
    // written: replacing it with a bare `Math.min(minCrossMax, cross)` failed no
    // test at all. The loop's minimum is a per-*child* maximum, so three one-row
    // items report one however many lines they pack into -- and a column parent
    // clamps a row's basis to that minimum, so it could squeeze this row to one row
    // and cut the other two
    const tree = box(
      { 'align-content': 'flex-start', 'flex-direction': 'row', 'flex-wrap': 'wrap' },
      text('aa', { 'flex-basis': '5' }),
      text('bb', { 'flex-basis': '5' }),
      text('cc', { 'flex-basis': '5' })
    );

    expect(measureSubtree(tree, 11)).toMatchObject({ height: 2, minHeight: 2 });
    expect(measureSubtree(tree, 5)).toMatchObject({ height: 3, minHeight: 3 });
  });

  it('should size a wrapping row from the lines it really packs into', () => {
    // the wrapping half of it, which had the same bug in the same shape: each
    // line's cross size was the unflexed height of its tallest item, so a line
    // whose text grew when flexing narrowed it came out a row short and the line
    // after it started inside it.
    //
    // The height is asserted as a number rather than against
    // `layoutTree(...).box.height`, which would say nothing: `layoutTree()` takes the
    // root's height from this very measure when the caller names none, so the two
    // are equal by construction whatever the measure said. The picture is what
    // shows the second line landing below the first rather than on it
    const tree = () =>
      box(
        { 'align-content': 'flex-start', 'flex-direction': 'row', 'flex-wrap': 'wrap' },
        text('aa bb cc', { 'flex-basis': '5', 'flex-grow': '1' }),
        text('dd ee ff', { 'flex-basis': '5', 'flex-grow': '1' }),
        text('gg hh ii', { 'flex-basis': '5', 'flex-grow': '1' })
      );

    // the first two items grow to five and six and wrap to two rows each; the
    // third takes a line of its own
    expect(measureSubtree(tree(), 11).height).toBe(3);
    expect(picture(tree(), 11, 3)).toBe(['bbbbbcccccc', 'bbbbbcccccc', 'ddddddddddd'].join('\n'));
    checkInvariants(layoutTree(tree(), { width: 11 }));
  });

  it('should honour a max-height the placement honours rather than measuring past it', () => {
    // the flexed cross size *replaces* what the loop found rather than being a
    // floor over it, and this is the case that says which: the text wraps to six
    // rows and `max-height: 1` is what it is placed at, so a `Math.max` of the two
    // would measure the row six rows tall around a one-row box
    const tree = () =>
      box({ 'flex-direction': 'row' }, text('one two three four five six', { 'max-height': '1' }));

    expect(measureSubtree(tree(), 6)).toMatchObject({ height: 1, minHeight: 1 });

    // and the minimum is asserted beside the height rather than left implicit,
    // because the height alone is not the answer anything downstream reads: a
    // column parent clamps a child's basis up to its automatic minimum, so an
    // unclamped `minHeight: 6` placed this row six rows tall while its own measure
    // said one. That is the defect this whole block is about, reintroduced one
    // number along
    const column = box({ 'flex-direction': 'column', width: '6' }, tree(), text('after'));
    const placed = layoutTree(column, { width: 6 });
    expect(placed.children[0].box.height).toBe(1);
    expect(placed.children[1].box.y).toBe(1);
  });
});

describe('a nowrap row is as wide as the basis its children flex from', () => {
  // SIG-126. The height half of this is the block above; the width was left on the
  // other arithmetic. The per-child loop sums each child's measured *content*
  // width, while the placement starts each item from its `flex-basis` -- so a
  // `flex-basis` wider than the content is a width the measure never saw
  const row = (declarations: Parameters<typeof box>[0], ...children: ReturnType<typeof box>[]) =>
    box({ 'flex-direction': 'row', 'flex-wrap': 'nowrap' }, box(declarations, ...children));

  it('should read a flex-basis the placement will read', () => {
    // zero, because an empty box measures nothing and the basis was never asked
    // about. The placement gives that child forty
    expect(measureSubtree(row({ 'flex-basis': '40' }), 100).width).toBe(40);
    // and the same with content in it, which is the shape that says the loop is
    // reading the content rather than merely missing an empty child: it said two
    expect(
      measureSubtree(row({ 'flex-basis': '40' }, text('hi', { 'white-space': 'nowrap' })), 100)
        .width
    ).toBe(40);
  });

  it('should not let the child vanish, which is what the shrinkable case did', () => {
    // the report src/layout/AGENTS.md had wrong. `flex-shrink` defaults to 1, so
    // the row measured zero, `resolveFlexible()` shrank the child to fit the zero
    // it had been given, and the content was simply not on screen -- no overflow
    // for `checkInvariants()` to catch and nothing to point at
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'column' },
      row({ 'flex-basis': '40', height: '1' })
    );
    const placed = layoutTree(tree, { height: 3, width: 100 });

    expect(placed.children[0].box.width).toBe(40);
    expect(placed.children[0].children[0].box.width).toBe(40);
  });

  it('should not draw a frozen child outside its own parent', () => {
    // and the report it had right, which needs `flex-shrink: 0`: the row measured
    // zero and the child could not give anything up, so forty columns were drawn
    // outside a parent zero wide
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'column' },
      row({ 'flex-basis': '40', 'flex-shrink': '0', height: '1' })
    );

    expect(layoutTree(tree, { height: 3, width: 100 }).children[0].box.width).toBe(40);
    checkInvariants(layoutTree(tree, { height: 3, width: 100 }));
  });

  it('should floor a frozen child in the minimum as well as in the width', () => {
    // the half a narrower fix drops. An item that cannot shrink is frozen at its
    // hypothetical size, so the row cannot be made narrower than it -- and a
    // minimum that summed only each item's clamped floor would report zero here,
    // which squeezes the row back to nothing and draws the child outside it again.
    // Asserted through a parent too narrow to hold it, which is the only place a
    // minimum is read
    const inner = () => row({ 'flex-basis': '40', 'flex-shrink': '0', height: '1' });

    expect(measureSubtree(inner(), 100)).toMatchObject({ minWidth: 40, width: 40 });

    const squeezed = layoutTree(
      box({ 'flex-direction': 'row', 'flex-wrap': 'nowrap', width: '10' }, inner()),
      { height: 3, width: 10 }
    );
    expect(squeezed.children[0].box.width).toBe(40);
    expect(squeezed.children[0].children[0].box.width).toBe(40);
  });

  it('should let a declared minimum of zero mean zero', () => {
    // the second divergence, and the same rule the wrapping branch already keeps:
    // the minimum is the placement's `declared ?? automatic`, not the larger of the
    // two. `min-width: 0` on a long word is a declaration the automatic minimum
    // does not get a say in
    const inner = () => row({ 'min-width': '0' }, text('supercalifragilistic'));

    expect(measureSubtree(inner(), 100)).toMatchObject({ minWidth: 0, width: 20 });

    // what the lie cost: the row reported a minimum of twenty, so a ten-wide
    // parent placed it twenty wide rather than at the ten its child had said it
    // could take
    const tree = box({ 'flex-direction': 'row', 'flex-wrap': 'nowrap', width: '10' }, inner());
    const placed = layoutTree(tree, { height: 6, width: 10 });
    expect(placed.children[0].box.width).toBe(10);
    checkInvariants(layoutTree(tree, { height: 6, width: 10 }), { overflow: true });
  });

  it('should floor a growable item under its own basis', () => {
    // the other half of `maxContentMain()`, and it survived a sabotage before this
    // test existed: an item that can grow takes the larger of its content and its
    // basis, and reading the content alone makes a `flex-grow: 1; flex-basis: 40`
    // box vanish exactly the way the default `flex-grow: 0` one did. Two branches,
    // two ways to reach one bug
    const tree = () => row({ 'flex-basis': '40', 'flex-grow': '1', height: '1' });

    expect(measureSubtree(tree(), 100).width).toBe(40);

    const placed = layoutTree(
      box({ 'align-items': 'flex-start', 'flex-direction': 'column' }, tree()),
      { height: 3, width: 100 }
    );
    expect(placed.children[0].children[0].box.width).toBe(40);
  });

  it('should not offer a content size to an item that cannot grow', () => {
    // which is what makes the two branches two branches, and it survived a sabotage
    // too: an item with no `flex-grow` ends at its hypothetical size whatever room
    // there is, so its contribution is that and never its content. Handing it the
    // larger of the two would measure this row at the twenty its text wants and
    // place the child at the five its basis says -- a fifteen-column hole in a row
    // that shrank to fit. A `min-width: 0` is what lets the basis win, since the
    // automatic minimum is otherwise the word's own width
    const tree = () =>
      row(
        { 'flex-basis': '5', 'min-width': '0' },
        text('supercalifragilistic', { 'white-space': 'nowrap' })
      );

    expect(measureSubtree(tree(), 100).width).toBe(5);

    const placed = layoutTree(
      box({ 'align-items': 'flex-start', 'flex-direction': 'column' }, tree()),
      { height: 3, width: 100 }
    );
    expect(placed.children[0].box.width).toBe(5);
    expect(placed.children[0].children[0].box.width).toBe(5);
  });

  it('should clamp a growable item to a max-width its minimum does not beat', () => {
    // and the clamp, which also survived a sabotage. `max-width` is unreachable as a
    // divergence while the automatic minimum is the content's own width, because
    // `min` beats `max` -- so it takes a `min-width: 0` to let the max bind, and
    // then the contribution really is the ten the item is placed at rather than the
    // twenty its content wants. Which is why the test above this one is about the
    // case where they agree and this one is about the case where they do not
    const tree = () =>
      row(
        { 'flex-grow': '1', 'max-width': '10', 'min-width': '0' },
        text('supercalifragilistic', { 'white-space': 'nowrap' })
      );

    expect(measureSubtree(tree(), 100).width).toBe(10);

    const placed = layoutTree(
      box({ 'align-items': 'flex-start', 'flex-direction': 'column' }, tree()),
      { height: 3, width: 100 }
    );
    expect(placed.children[0].box.width).toBe(10);
    // `overflow` allowed, because the text really does escape: a nowrap twenty-column
    // string in the ten columns `max-width` clamps its box to is what
    // `text-overflow` is for, and the box being ten is the assertion above
    checkInvariants(
      layoutTree(box({ 'align-items': 'flex-start', 'flex-direction': 'column' }, tree()), {
        height: 3,
        width: 100,
      }),
      { overflow: true }
    );
  });

  it('should leave a max-width to the placement, which already agrees', () => {
    // the third candidate, which is *not* a divergence and is asserted so that
    // nobody adds it to the fix. `measureUncached()` lays a child's content out at
    // the width its own limits clamp it to, so the measured width is already
    // inside the max; and where the content cannot shrink that far -- a long word
    // -- `min` beats `max`, which is CSS. Both spellings measure what they place
    expect(
      measureSubtree(row({ 'max-width': '10' }, text('aa bb cc dd ee ff gg')), 100).width
    ).toBe(8);
    expect(
      measureSubtree(
        row({ 'max-width': '10' }, text('supercalifragilistic', { 'white-space': 'nowrap' })),
        100
      ).width
    ).toBe(20);
  });

  it('should count the gaps it counted before', () => {
    // the sum moved, so the thing added to it has to be asserted with it: two
    // basis-10 children with a gap of three is twenty-three, not twenty
    const tree = box(
      { 'column-gap': '3', 'flex-direction': 'row', 'flex-wrap': 'nowrap' },
      box({ 'flex-basis': '10' }),
      box({ 'flex-basis': '10' })
    );

    expect(measureSubtree(tree, 100).width).toBe(23);
  });

  it('should count a margin the way the line does', () => {
    // `hypotheticalMain()` gives the margins back outside the clamp, which is what
    // the loop's own `+ extraH` did -- so this is the one part of the arithmetic
    // that must not change. A basis of ten with two columns each side is fourteen
    const tree = box(
      { 'flex-direction': 'row', 'flex-wrap': 'nowrap' },
      box({ 'flex-basis': '10', margin: '0 2' })
    );

    expect(measureSubtree(tree, 100).width).toBe(14);
  });
});

describe('an auto-height column is as tall as the basis its children flex from', () => {
  // SIG-277. SIG-126 for the other axis. The per-child loop sums each child's
  // measured *content* height, and `measureUncached()` reports a declared `height`
  // and never a `flex-basis` -- so a `flex-basis: 3` child holding one row measured
  // one, and the column around it was a row short of the three its child was placed
  // at. A declared `height: 3` did not have the problem, which is how it went
  // unseen: it is the same size said in the one way the measure reads
  const column = (declarations: Parameters<typeof box>[0], ...children: ReturnType<typeof box>[]) =>
    box({ 'flex-direction': 'column' }, box(declarations, ...children));

  it('should read a flex-basis the placement will read', () => {
    expect(
      measureSubtree(column({ 'flex-basis': '3', 'flex-shrink': '0' }, text('a')), 10).height
    ).toBe(3);
    // the same size said as a height, which is what the measure already knew
    expect(measureSubtree(column({ height: '3', 'flex-shrink': '0' }, text('a')), 10).height).toBe(
      3
    );
  });

  it('should draw the column the height its child is placed at', () => {
    // the shape the pane hit: an auto-height column with a basis-sized child above a
    // child that grows. The column was two rows, so the pane drew at two whatever it
    // was asked for
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row' },
      box(
        { 'flex-direction': 'column' },
        box({ 'flex-basis': '3', 'flex-grow': '0', 'flex-shrink': '0', width: '4' }, text('a')),
        box({ 'flex-grow': '1', width: '4' }, text('b'))
      )
    );
    const placed = layoutTree(tree, { height: 8, width: 8 });

    const column = placed.children[0];

    expect(column.box).toMatchObject({ height: 4, width: 4 });
    expect(column.children.map((child) => child.box)).toEqual([
      { height: 3, width: 4, x: 0, y: 0 },
      { height: 1, width: 4, x: 0, y: 3 },
    ]);
  });

  it('should floor a growable item under its own basis', () => {
    expect(
      measureSubtree(
        column({ 'flex-basis': '3', 'flex-grow': '1', 'flex-shrink': '0' }, text('a')),
        10
      ).height
    ).toBe(3);
  });

  it('should not offer a content size to an item that cannot grow', () => {
    // a basis smaller than the content, held there: the column is the basis
    const tree = column(
      { 'flex-basis': '1', 'flex-shrink': '0', 'min-height': '0' },
      text('a\nb\nc')
    );

    expect(measureSubtree(tree, 10).height).toBe(1);
  });

  it('should honour a max-height the placement honours rather than measuring past it', () => {
    // the one thing besides the basis that moves, and it moves because it was the
    // same disagreement: the loop read a child's height unclamped, so a column
    // measured thirteen rows around a box the placement puts at none. Over 42,000
    // random layouts with neither `flex-basis` nor `max-height` declared, the
    // old arithmetic and this one agree on every box
    const tree = column({ height: '13', 'max-height': '2', 'flex-shrink': '0' });

    expect(measureSubtree(tree, 10).height).toBe(2);
    expect(
      layoutTree(box({}, tree), { height: 20, width: 10 }).children[0].children[0].box.height
    ).toBe(2);
  });

  it('should add the gaps between the children once', () => {
    const tree = box(
      { 'flex-direction': 'column', 'row-gap': '2' },
      box({ 'flex-basis': '3', 'flex-shrink': '0' }),
      box({ 'flex-basis': '4', 'flex-shrink': '0' })
    );

    expect(measureSubtree(tree, 10).height).toBe(9);
  });
});

describe("a column's automatic minimum is what the placement can squeeze its items to (SIG-891)", () => {
  /** Thirty one-row texts, which is far more than any room these trees have. */
  const rows = (): LayoutNode[] => Array.from({ length: 30 }, (_, i) => text(`row ${i}`));

  /** A column with no height of its own around `child`, in a column twenty rows tall. */
  const around = (child: LayoutNode): LayoutNode =>
    box(
      { 'flex-direction': 'column', height: '20', width: '20' },
      box({ 'flex-direction': 'column' }, child)
    );

  it('should honour a child min-height: 0 under a max-height, so the column is no taller than the cap', () => {
    // the cloud shell's F1 help: a scroll box capped at `max-height` and told it
    // may shrink. The loop read its content minimum, thirty rows, past both
    // declarations, so the column around it was thirty rows tall in a screen of
    // twenty and ran off the bottom of it
    const capped = box(
      { 'flex-direction': 'column', 'max-height': '5', 'min-height': '0', overflow: 'scroll' },
      ...rows()
    );
    const result = layoutTree(around(capped), { height: 20, width: 20 });
    const [column] = result.children;

    expect(column?.box.height).toBe(5);
    expect(column?.children[0]?.box.height).toBe(5);
  });

  it('should honour a child min-height: 0 where nothing caps it, so the column fits the room', () => {
    const shrinkable = box({ 'flex-direction': 'column', 'min-height': '0' }, ...rows());
    const result = layoutTree(around(shrinkable), { height: 20, width: 20 });

    expect(result.children[0]?.box.height).toBe(20);
  });

  it('should keep the automatic minimum where the child declared none, even under a max-height', () => {
    // `min` wins over `max`, and the automatic minimum is the one this file's
    // other entry says beats a cap: a box that was not told it may shrink does
    // not, so the column still holds all of it. `min-height: 0` is how a box says
    // so, and the first test is the one that says it
    const capped = box({ 'flex-direction': 'column', 'max-height': '5' }, ...rows());
    const result = layoutTree(around(capped), { height: 20, width: 20 });

    expect(result.children[0]?.box.height).toBe(30);
  });

  it('should hold the column at the size of a flex-shrink: 0 box with nothing in it', () => {
    // the placement freezes such a box at its height, so the column cannot be
    // squeezed below it -- and the loop reported the empty box's own minimum,
    // which is nothing. The column was drawn four rows tall around eight
    const tree = box(
      { 'flex-direction': 'column', height: '5', width: '10' },
      box(
        { 'flex-direction': 'column' },
        box({ 'flex-shrink': '0', height: '4' }),
        box({ 'flex-shrink': '0', height: '4' })
      )
    );
    const result = layoutTree(tree, { height: 5, width: 10 });
    const [column] = result.children;

    expect(column?.box.height).toBe(8);
    expect(column?.children.map((child) => child.box.y)).toEqual([0, 4]);
  });

  it('should report the smaller minimum to a parent that measures around it', () => {
    const capped = box(
      { 'flex-direction': 'column', 'max-height': '5', 'min-height': '0', overflow: 'scroll' },
      ...rows()
    );

    expect(measureSubtree(box({ 'flex-direction': 'column' }, capped), 20).minHeight).toBe(0);
  });
});

describe('a wrapping column wraps against the height it has (SIG-895)', () => {
  const wrapping = { 'flex-direction': 'column', 'flex-wrap': 'wrap' } as const;

  /** Five one-row, two-column texts: three to a line in a three-row room. */
  const words = (): LayoutNode[] => Array.from({ length: 5 }, (_, i) => text(`w${i}`));

  it('should be as wide as the lines it wraps into, in a row of a definite height', () => {
    // the measure was never told the three rows its parent has, so it reported the
    // width of one line -- two -- and the second line was drawn over the sibling
    const tree = box({ 'flex-direction': 'row' }, box(wrapping, ...words()), box({ width: '3' }));
    const result = layoutTree(tree, { height: 3, width: 12 });
    const [column, sibling] = result.children;

    expect(column?.box).toMatchObject({ height: 3, width: 4, x: 0 });
    expect(sibling?.box.x).toBe(4);
  });

  it('should be as tall as the room in a column, not as tall as the sum of its items', () => {
    // each text's automatic minimum is its one row, so a measure that took the
    // sum held the column at five rows in a screen of three
    const tree = box({ 'flex-direction': 'column' }, box(wrapping, ...words()));
    const result = layoutTree(tree, { height: 3, width: 12 });

    expect(result.children[0]?.box.height).toBe(3);
    expect(result.children[0]?.children.map((child) => [child.box.x, child.box.y])).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [6, 0],
      [6, 1],
    ]);
  });

  it('should wrap against a height of its own, and report the width that makes', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ ...wrapping, height: '3' }, ...words()),
      box({ width: '3' })
    );
    const result = layoutTree(tree, { height: 8, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
    expect(result.children[1]?.box.x).toBe(4);
  });

  it('should wrap against a percentage of the parent, as it does against a cell count', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ ...wrapping, height: '50%' }, ...words()),
      box({ width: '3' })
    );
    const result = layoutTree(tree, { height: 6, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
  });

  it('should settle the height of a wrapping column that a row does not stretch', () => {
    // the row measures its items again at the width flexing gave them, and that
    // second question has the height in it too: asked without one, the column
    // came back five rows tall in a row that is three
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row' },
      box(wrapping, ...words())
    );
    const result = layoutTree(tree, { height: 3, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
  });

  it('should wrap against the height a box in between declared', () => {
    // an auto-height box is no height for its content to wrap against, so what
    // reaches the column is the nearest declaration
    const tree = box(
      { 'flex-direction': 'row' },
      box({ height: '3' }, box(wrapping, ...words())),
      box({ width: '3' })
    );
    const result = layoutTree(tree, { height: 8, width: 12 });

    expect(result.children[0]?.box.width).toBe(4);
    expect(result.children[1]?.box.x).toBe(4);
  });

  it('should be measured again at the height it is placed at, not at the one it was first asked about', () => {
    // the box around it is auto-height, so it is measured with no height to wrap
    // against while the box sizes itself, and again with three once the box is
    // placed. One answer for both is the column drawn two wide around four. The
    // box is as wide as the column since SIG-900, which hands the room down to it
    const tree = box({ 'flex-direction': 'row' }, box({}, box(wrapping, ...words())));
    const result = layoutTree(tree, { height: 3, width: 12 });

    expect(result.children[0]?.children[0]?.box).toMatchObject({ height: 3, width: 4 });
    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
  });

  it('should report the minimum that wrapping gives it to a row that declares a height', () => {
    // squeezed to two rows, a declared three-row box may go as short as its column
    // can wrap to: one row. The minimum it reported was the column's sum, five, held
    // to the three it declares
    const tree = box(
      { 'flex-direction': 'column' },
      box({ 'flex-direction': 'row', height: '3' }, box(wrapping, ...words()))
    );
    const result = layoutTree(tree, { height: 2, width: 12 });

    expect(result.children[0]?.box.height).toBe(2);
  });

  it('should wrap against the room its own margins leave', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ ...wrapping, 'margin-bottom': '1', 'margin-top': '1' }, ...words())
    );
    const result = layoutTree(tree, { height: 5, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4, y: 1 });
  });

  it('should respect its own max-height as the height it wraps at', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ ...wrapping, 'max-height': '2' }, ...words()),
      box({ width: '3' })
    );
    const result = layoutTree(tree, { height: 8, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 2, width: 6 });
  });

  it('should overflow where nothing is settled, which is what CSS does', () => {
    // no height handed to `layoutTree()`, and none declared: there is nothing to
    // wrap against, so it is one line of five, and the width is one line's
    const tree = box({ 'flex-direction': 'row' }, box(wrapping, ...words()));
    const result = layoutTree(tree, { width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 5, width: 2 });
    expect(measureSubtree(box(wrapping, ...words()), 12)).toMatchObject({ height: 5, width: 2 });
  });

  it('should be squeezable to its tallest item, where a single item can shrink to the room', () => {
    // the item asks for 26 rows and can give up to 13 of them, so it is a line of
    // its own that the placement squeezes to the room. Reporting the 26 held the
    // column past the 24 it had
    const tall = box(
      { 'flex-direction': 'column' },
      box({ height: '13' }),
      box({ 'min-height': '13' })
    );
    const tree = box({ 'flex-direction': 'column' }, box(wrapping, box({}), tall));
    const result = layoutTree(tree, { height: 24, width: 20 });

    expect(result.children[0]?.box.height).toBe(24);
    // and in a row that does not stretch it, the height it reports is the 24 it can
    // be given rather than the 26 it asked for, no lower than the 13 it cannot be
    // squeezed past
    const aside = layoutTree(
      box({ 'align-items': 'flex-start', 'flex-direction': 'row' }, box(wrapping, box({}), tall)),
      { height: 24, width: 20 }
    );
    expect(aside.children[0]?.box.height).toBe(24);
  });

  it('should hold a column that fits open at its sum, which is what a basis of nothing is held by', () => {
    // squeezed to one row it would wrap into lines the column's width never counted,
    // and its second line would be drawn outside it: a column that fits has no reason
    // to give up the minimum SIG-891 gave it
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'column' },
      box({ ...wrapping, 'flex-basis': '0' }, text('one'), text('two')),
      text('below')
    );
    const result = layoutTree(tree, { height: 8, width: 20 });
    const [column] = result.children;

    expect(column?.box).toMatchObject({ height: 2, width: 3 });
  });

  it('should wrap an out-of-flow column against the height its top and bottom stretch it to', () => {
    const tree = box(
      { height: '5', position: 'relative', width: '30' },
      box({ ...wrapping, bottom: '1', left: '0', position: 'absolute', top: '1' }, ...words())
    );
    const result = layoutTree(tree, { height: 5, width: 30 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4, y: 1 });
  });

  it('should wrap an out-of-flow column against the room one inset leaves (SIG-900)', () => {
    // `top: 2` in five rows leaves three: it used to be wrapped against all five and
    // run past the block from the third
    const tree = box(
      { height: '5', position: 'relative', width: '30' },
      box({ ...wrapping, left: '0', position: 'absolute', top: '2' }, ...words())
    );
    const result = layoutTree(tree, { height: 5, width: 30 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4, y: 2 });
  });

  it('should hold a line at its floor when the room is less than that', () => {
    // a box that cannot shrink is five rows in a three-row room, and the column
    // that holds it is five rows, not the three it was offered
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row' },
      box(wrapping, box({ 'flex-shrink': '0', height: '5' }), box({ height: '1' }))
    );
    const result = layoutTree(tree, { height: 3, width: 12 });

    expect(result.children[0]?.box.height).toBe(5);
  });

  it('should wrap against a percentage height on the box around it', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ height: '50%' }, box(wrapping, ...words())),
      box({ width: '3' })
    );
    const result = layoutTree(tree, { height: 6, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
  });

  it('should pack lines in the order it places them in', () => {
    // by source, the lines are the first item and then the other two, and the
    // widths 2 and 5; by `order`, the narrow one goes first and joins the first
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row' },
      box(
        wrapping,
        box({ height: '2', width: '2' }),
        box({ height: '2', width: '5' }),
        box({ height: '1', order: '-1', width: '3' })
      )
    );
    const result = layoutTree(tree, { height: 3, width: 20 });

    expect(result.children[0]?.box.width).toBe(8);
  });

  it('should count the gaps between its lines and between the items on one', () => {
    const across = box(
      { 'flex-direction': 'row' },
      box({ ...wrapping, 'column-gap': '1' }, ...words()),
      box({ width: '3' })
    );
    expect(layoutTree(across, { height: 3, width: 12 }).children[0]?.box.width).toBe(5);

    // three rows with a gap between them: two items to a line, and the line is three
    const down = box(
      { 'align-items': 'flex-start', 'flex-direction': 'row' },
      // boxes that can shrink to nothing, so that the gap is not hidden by a floor
      box(
        { ...wrapping, 'row-gap': '1' },
        ...Array.from({ length: 5 }, () => box({ height: '1', width: '2' }))
      )
    );
    expect(layoutTree(down, { height: 3, width: 12 }).children[0]?.box.height).toBe(3);
  });

  it('should leave room for its own padding, and for the padding of the box that declared the height', () => {
    const padded = { 'padding-bottom': '1', 'padding-top': '1' } as const;
    const own = box({ 'flex-direction': 'row' }, box({ ...wrapping, ...padded }, ...words()));
    expect(layoutTree(own, { height: 5, width: 12 }).children[0]?.box).toMatchObject({
      height: 5,
      width: 4,
    });

    const around = box(
      { 'flex-direction': 'row' },
      box({ ...padded, height: '5' }, box(wrapping, ...words()))
    );
    expect(layoutTree(around, { height: 8, width: 12 }).children[0]?.box.width).toBe(4);
  });

  it('should wrap against a declared height that its own min-height raises', () => {
    const tree = box(
      { 'flex-direction': 'row' },
      box({ ...wrapping, height: '2', 'min-height': '3' }, ...words())
    );
    const result = layoutTree(tree, { height: 8, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
  });

  it('should leave a column that fits as the sum of its items', () => {
    // one line is what the measure always answered, and a column that fits has no
    // reason to answer differently
    const tree = box({ 'flex-direction': 'row' }, box(wrapping, ...words().slice(0, 3)));
    const result = layoutTree(tree, { height: 3, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 2 });
  });
});

describe('what a wrapping column left open (SIG-900)', () => {
  const wrapping = { 'flex-direction': 'column', 'flex-wrap': 'wrap' } as const;

  /** `n` one-row, two-column texts: three to a line in a three-row room. */
  const words = (n = 5): LayoutNode[] => Array.from({ length: n }, (_, i) => text(`w${i}`));

  describe('a box with no height between a definite parent and the column', () => {
    it('should be as wide as the lines its column wraps into', () => {
      // the box was measured around a column nobody had told the three rows, so it was
      // two wide and the column then wrapped to four at its placement
      const tree = box(
        { 'flex-direction': 'row' },
        box({}, box(wrapping, ...words())),
        box({ width: '3' })
      );
      const result = layoutTree(tree, { height: 3, width: 12 });
      const [around, sibling] = result.children;

      expect(around?.box).toMatchObject({ height: 3, width: 4, x: 0 });
      expect(around?.children[0]?.box).toMatchObject({ height: 3, width: 4 });
      expect(sibling?.box.x).toBe(4);
    });

    it('should pass the room through every box in between', () => {
      const tree = box(
        { 'flex-direction': 'row' },
        box({}, box({}, box({}, box(wrapping, ...words())))),
        box({ width: '3' })
      );
      const result = layoutTree(tree, { height: 3, width: 12 });

      expect(result.children[0]?.box.width).toBe(4);
      expect(result.children[1]?.box.x).toBe(4);
    });

    it('should leave its own margins out of the room', () => {
      const tree = box(
        { 'flex-direction': 'row' },
        box({ 'margin-bottom': '1', 'margin-top': '1' }, box(wrapping, ...words())),
        box({ width: '3' })
      );
      const result = layoutTree(tree, { height: 5, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4, y: 1 });
      expect(result.children[1]?.box.x).toBe(4);
    });

    it('should be as wide as its lines in a column that does not stretch it', () => {
      // the box is the column parent's main axis, whose room is the parent's height
      const tree = box(
        { 'align-items': 'flex-start', 'flex-direction': 'column' },
        box({}, box(wrapping, ...words()))
      );
      const result = layoutTree(tree, { height: 3, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
    });

    it('should keep the room off a box that declares a height of its own', () => {
      // a box of three rows holds the column to three whatever its parent has
      const tree = box(
        { 'flex-direction': 'row' },
        box({ height: '3' }, box(wrapping, ...words())),
        box({ width: '3' })
      );
      const result = layoutTree(tree, { height: 8, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
    });
  });

  describe('a column that fits, beside a sibling that needs its room', () => {
    const fixed = { 'flex-shrink': '0', height: '4', width: '2' } as const;

    it('should be squeezed to what is left and be as wide as the lines it wraps into', () => {
      // five rows in six, beside four that cannot give any up: two rows are left, and
      // five items in two rows are three lines. It was held at its sum of five and the
      // sibling was drawn below the screen
      const tree = box(
        { 'align-items': 'flex-start', 'flex-direction': 'column' },
        box(wrapping, ...words()),
        box(fixed)
      );
      const result = layoutTree(tree, { height: 6, width: 12 });
      const [column, sibling] = result.children;

      expect(column?.box).toMatchObject({ height: 2, width: 6, y: 0 });
      expect(column?.children.map((child) => [child.box.x, child.box.y])).toEqual([
        [0, 0],
        [0, 1],
        [2, 0],
        [2, 1],
        [4, 0],
      ]);
      expect(sibling?.box).toMatchObject({ height: 4, y: 2 });
    });

    it('should count the lines it wraps into in the width of a box around it', () => {
      // and a row beside it is pushed along by that width rather than drawn over
      const tree = box(
        { 'flex-direction': 'row' },
        box({ 'flex-direction': 'column' }, box(wrapping, ...words()), box(fixed)),
        box({ width: '3' })
      );
      const result = layoutTree(tree, { height: 6, width: 14 });

      expect(result.children[0]?.box.width).toBe(6);
      expect(result.children[1]?.box.x).toBe(6);
    });

    it('should hold a column whose basis is below its content open', () => {
      // a declared basis is how a column is held at what it said, and flexing only
      // takes room back from one whose basis is its content
      const tree = box(
        { 'align-items': 'flex-start', 'flex-direction': 'column' },
        box({ ...wrapping, 'flex-basis': '0' }, text('one'), text('two')),
        text('below')
      );
      const result = layoutTree(tree, { height: 8, width: 20 });

      expect(result.children[0]?.box).toMatchObject({ height: 2, width: 3 });
    });

    it('should leave a column alone where there is room for the sibling too', () => {
      const tree = box(
        { 'align-items': 'flex-start', 'flex-direction': 'column' },
        box(wrapping, ...words()),
        box(fixed)
      );
      const result = layoutTree(tree, { height: 9, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ height: 5, width: 2 });
    });
  });

  describe('a declared height that then flexes', () => {
    it('should wrap against the height it grew to, not the one it declared', () => {
      // three rows declared and ten placed: five items are one line of two columns, and
      // were four wide around two lines wrapped against the three
      const tree = box(
        { 'align-items': 'flex-start', 'flex-direction': 'column' },
        box({ ...wrapping, 'flex-grow': '1', height: '3' }, ...words())
      );
      const result = layoutTree(tree, { height: 10, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ height: 10, width: 2 });
    });

    it('should wrap against the height it shrank to', () => {
      const tree = box(
        { 'align-items': 'flex-start', 'flex-direction': 'column' },
        box({ ...wrapping, height: '8' }, ...words()),
        box({ 'flex-shrink': '0', height: '6', width: '2' })
      );
      const result = layoutTree(tree, { height: 9, width: 12 });

      // eight rows declared and three left: five items in three rows are two lines
      expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
    });
  });

  describe('a column that wraps into several lines, and what flexes around one', () => {
    const t = () => text('ww');

    it('should wrap a column in a box whose declared height was squeezed, and push its neighbour along', () => {
      // the box declares six rows and is left two by a sibling that cannot give any up,
      // so the column in it is two lines of two: four wide. A height in cells is no room a
      // parent offers, but the box was asked again at the two it got
      const tree = box(
        { 'flex-direction': 'row' },
        box(
          { 'align-items': 'flex-start', 'flex-direction': 'column' },
          box({ height: '6' }, box(wrapping, t(), t(), t(), t())),
          box({ 'flex-shrink': '0', height: '2', width: '2' })
        ),
        t()
      );
      const result = layoutTree(tree, { height: 4, width: 30 });

      expect(result.children[0]?.box).toMatchObject({ height: 4, width: 4 });
      expect(result.children[0]?.children[0]?.children[0]?.box).toMatchObject({
        height: 2,
        width: 4,
      });
      expect(result.children[1]?.box.x).toBe(4);
    });

    it('should still count what a sibling overflows by, beside a column that was asked again', () => {
      // a box capped at two wide holds a box six wide, which is six columns of content
      // the row has to leave room for; counting only the answers of the items asked again
      // dropped it as soon as a sibling held a wrapping column
      const tree = box(
        { 'align-items': 'flex-start', 'flex-direction': 'row' },
        box(
          { 'flex-direction': 'column' },
          box(
            { 'flex-direction': 'row', 'max-width': '2' },
            box({ 'flex-shrink': '0', height: '1', width: '6' })
          ),
          box(wrapping, text('b'), text('b'))
        ),
        text('SS')
      );
      const result = layoutTree(tree, { height: 6, width: 30 });

      expect(result.children[0]?.box.width).toBe(6);
      expect(result.children[1]?.box.x).toBe(6);
    });

    it('should flex every line of a column that wraps, not only the first', () => {
      // the second line holds a column of two rows that grows to six where there is
      // room, and a one-line measure of the first line made the outer column four wide
      const tree = box(
        { 'align-items': 'flex-start', 'flex-direction': 'row' },
        box(
          wrapping,
          t(),
          t(),
          box({ 'flex-shrink': '0', height: '4', width: '2' }),
          box(wrapping, box({ ...wrapping, 'flex-grow': '1', height: '2' }, t(), t(), t()))
        ),
        t()
      );
      const result = layoutTree(tree, { height: 6, width: 30 });

      expect(result.children[0]?.box.width).toBe(6);
      expect(result.children[1]?.box.x).toBe(6);
    });
  });

  describe('a wrapping row', () => {
    it('should be as narrow as its least squeezable item, not its widest at the size it asks for', () => {
      // an empty box eight wide can be squeezed to nothing, so the row can be four in a
      // row of ten that holds six that cannot give any up
      const tree = box(
        { 'flex-direction': 'row' },
        box({ 'flex-wrap': 'wrap' }, box({ width: '8' }), box({ width: '8' })),
        box({ 'flex-shrink': '0', width: '6' })
      );
      const result = layoutTree(tree, { height: 3, width: 10 });

      expect(result.children[0]?.box.width).toBe(4);
      expect(result.children[1]?.box.x).toBe(4);
    });

    it('should still hold a word at its own width', () => {
      // a text's automatic minimum is its longest word, which is not something to squeeze
      const tree = box(
        { 'flex-direction': 'row' },
        box({ 'flex-wrap': 'wrap' }, text('abcdefgh'), text('abcdefgh')),
        box({ 'flex-shrink': '0', width: '6' })
      );
      const result = layoutTree(tree, { height: 3, width: 10 });

      expect(result.children[0]?.box.width).toBe(8);
    });
  });

  describe('an out-of-flow box', () => {
    const block = (...children: LayoutNode[]) =>
      box({ height: '5', position: 'relative', width: '30' }, ...children);

    it('should wrap against the room a bottom inset leaves', () => {
      const result = layoutTree(
        block(box({ ...wrapping, bottom: '2', left: '0', position: 'absolute' }, ...words())),
        { height: 5, width: 30 }
      );

      expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4, y: 0 });
    });

    it('should read a percentage limit against the block where it is measured and where it is placed', () => {
      // 40% of ten rows is four, and the box is stretched to eight: it is placed at four
      // and its seven items are two lines. Measured against the eight it was stretched to,
      // the limit was three, and seven items in three rows are three lines
      const tree = box(
        { height: '10', position: 'relative', width: '30' },
        box(
          {
            ...wrapping,
            bottom: '1',
            left: '0',
            'max-height': '40%',
            position: 'absolute',
            top: '1',
          },
          ...words(7)
        )
      );
      const result = layoutTree(tree, { height: 10, width: 30 });

      expect(result.children[0]?.box).toMatchObject({ height: 4, width: 4 });
    });

    it('should take its own margins off the room it wraps against, as the placement does', () => {
      // five rows less a row above and a row below is three, so the column wraps into two
      // lines, and it is placed one row down. Measured against the five, it was one line
      // two wide, and the placement took no margin off either
      const result = layoutTree(
        block(
          box(
            {
              ...wrapping,
              left: '0',
              'margin-bottom': '1',
              'margin-top': '1',
              position: 'absolute',
            },
            ...words()
          )
        ),
        { height: 5, width: 30 }
      );

      expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4, y: 1 });
    });

    it('should pass its stretched height to a column inside a row that is not the column', () => {
      // an absolute row with `top` and `bottom` around a wrapping column: measured around
      // the column unwrapped it was two wide, and the column was then four
      const result = layoutTree(
        block(
          box({ bottom: '1', left: '0', position: 'absolute', top: '1' }, box(wrapping, ...words()))
        ),
        { height: 5, width: 30 }
      );

      expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
    });

    describe('margins (SIG-912)', () => {
      const at = (
        style: Record<string, string>,
        size: Record<string, string> = { height: '2', width: '4' }
      ) =>
        layoutTree(block(box({ position: 'absolute', ...size, ...style })), {
          height: 5,
          width: 30,
        }).children[0]?.box;

      it('should place the box that far inside the insets it is anchored to', () => {
        expect(at({ left: '2', 'margin-left': '3', 'margin-top': '1', top: '1' })).toMatchObject({
          x: 5,
          y: 2,
        });
      });

      it('should place a box anchored to the right and the bottom that far inside them', () => {
        // 30 - 2 - 1 - 4 across, 5 - 1 - 1 - 2 down
        expect(
          at({ bottom: '1', 'margin-bottom': '1', 'margin-right': '1', right: '2' })
        ).toMatchObject({ x: 23, y: 1 });
      });

      it('should shorten what two insets stretch it to by its margins', () => {
        const placed = layoutTree(
          block(
            box({
              bottom: '1',
              left: '1',
              'margin-bottom': '1',
              'margin-left': '2',
              'margin-right': '3',
              'margin-top': '0',
              position: 'absolute',
              right: '1',
              top: '0',
            })
          ),
          { height: 5, width: 30 }
        ).children[0]?.box;

        // 30 less two insets and five of margin; 5 less one inset and one margin
        expect(placed).toMatchObject({ height: 3, width: 23, x: 3, y: 0 });
      });

      it('should wrap what it shrinks to fit against the width its margins leave', () => {
        // four ten-wide items in thirty less four of margin: two to a line, not three
        const cell = () => box({ height: '1', width: '10' });
        const result = layoutTree(
          block(
            box(
              {
                'flex-direction': 'row',
                'flex-wrap': 'wrap',
                left: '0',
                'margin-left': '2',
                'margin-right': '2',
                position: 'absolute',
              },
              cell(),
              cell(),
              cell(),
              cell()
            )
          ),
          { height: 5, width: 30 }
        );

        expect(result.children[0]?.box).toMatchObject({ height: 2, width: 20, x: 2 });
      });

      it('should start a box with no inset at its margin, from where the flow would have', () => {
        expect(at({ 'margin-left': '2', 'margin-top': '1' })).toMatchObject({ x: 2, y: 1 });
      });

      it('should resolve a percentage margin against the width on both axes', () => {
        // ten percent of thirty is three, down as well as across
        expect(
          at({ left: '0', 'margin-left': '10%', 'margin-top': '10%', top: '0' })
        ).toMatchObject({
          x: 3,
          y: 3,
        });
      });

      it('should take a fixed box margins from the root, not from a positioned ancestor', () => {
        const tree = box(
          { height: '10', width: '40' },
          box(
            { height: '5', left: '4', position: 'relative', top: '2', width: '30' },
            box({
              height: '1',
              left: '1',
              'margin-left': '10%',
              position: 'fixed',
              top: '1',
              width: '1',
            })
          )
        );
        const result = layoutTree(tree, { height: 10, width: 40 });

        expect(result.children[0]?.children[0]?.box).toMatchObject({ x: 5, y: 1 });
      });

      it('should center a box between two insets that has auto margins', () => {
        // thirty less ten leaves twenty, ten on each side; five less one leaves four, two each
        expect(
          at(
            {
              bottom: '0',
              left: '0',
              'margin-bottom': 'auto',
              'margin-left': 'auto',
              'margin-right': 'auto',
              'margin-top': 'auto',
              right: '0',
              top: '0',
            },
            { height: '1', width: '10' }
          )
        ).toMatchObject({ x: 10, y: 2 });
      });

      it('should hand the odd cell of an auto pair to the trailing margin, as the flow does', () => {
        const result = at(
          { left: '0', 'margin-left': 'auto', 'margin-right': 'auto', right: '0' },
          { height: '1', width: '9' }
        );

        // 30 - 9 = 21: ten before, eleven after
        expect(result).toMatchObject({ width: 9, x: 10 });
      });

      it('should give one auto margin all of the room, which pushes the box to the far inset', () => {
        expect(
          at({ left: '0', 'margin-left': 'auto', right: '0' }, { height: '1', width: '10' })
        ).toMatchObject({ x: 20 });
      });

      it('should give an auto margin nothing where the box does not have two insets', () => {
        // anchored to the right alone: 30 - 3 - 2 - 10, with the auto margin as zero
        expect(
          at(
            { 'margin-left': 'auto', 'margin-right': '2', right: '3' },
            { height: '1', width: '10' }
          )
        ).toMatchObject({ x: 15 });
      });

      it('should take a fixed margin off what an auto margin beside it shares', () => {
        // thirty less ten less four: sixteen, all of it before the box. Down: five less
        // one less one is three
        expect(
          at(
            {
              bottom: '0',
              left: '0',
              'margin-left': 'auto',
              'margin-bottom': '1',
              'margin-right': '4',
              'margin-top': 'auto',
              right: '0',
              top: '0',
            },
            { height: '1', width: '10' }
          )
        ).toMatchObject({ x: 16, y: 3 });
      });

      it('should not push a box that is too big for its block out of it with an auto margin', () => {
        expect(
          at(
            { left: '0', 'margin-left': 'auto', 'margin-right': 'auto', right: '0' },
            { height: '1', width: '40' }
          )
        ).toMatchObject({ width: 40, x: 0 });
      });

      it('should center a box that two insets stretched and a maximum cut short', () => {
        expect(
          at(
            {
              left: '0',
              'margin-left': 'auto',
              'margin-right': 'auto',
              'max-width': '10',
              right: '0',
            },
            { height: '2' }
          )
        ).toMatchObject({ width: 10, x: 10 });
      });

      it('should give an auto margin nothing where the box fills the room', () => {
        // two insets and no size: it takes the whole room less the fixed margin
        expect(
          at({ left: '0', 'margin-left': 'auto', 'margin-right': '2', right: '0' }, { height: '1' })
        ).toMatchObject({ width: 28, x: 0 });
      });
    });

    describe('negative margins (SIG-919)', () => {
      const cell = () => box({ height: '1', width: '11' });
      const tenCell = () => box({ height: '1', width: '10' });
      const row = { 'flex-direction': 'row', 'flex-wrap': 'wrap' } as const;

      it('should fit its margin box in the block, so a negative margin widens what it wraps against', () => {
        // three eleven-wide cells are thirty-three: two to a line in thirty, three in the
        // thirty-three that a margin of -3 leaves once the margin box is what fits
        const result = layoutTree(
          block(
            box(
              { ...row, left: '0', 'margin-right': '-3', position: 'absolute' },
              cell(),
              cell(),
              cell()
            )
          ),
          { height: 5, width: 30 }
        );

        expect(result.children[0]?.box).toMatchObject({ height: 1, width: 33, x: 0 });
      });

      it('should start before its inset by a negative margin on the leading side', () => {
        const result = layoutTree(
          block(
            box(
              { ...row, left: '3', 'margin-left': '-3', position: 'absolute' },
              tenCell(),
              tenCell(),
              tenCell()
            )
          ),
          { height: 5, width: 30 }
        );

        // the margin box is the twenty-seven cells from the inset to the block, and a box of
        // thirty that starts three cells before it ends there: three ten-wide cells fit,
        // where twenty-seven holds two
        expect(result.children[0]?.box).toMatchObject({ height: 1, width: 30, x: 0 });
      });

      it('should widen the room a wrapping column wraps against by a negative margin', () => {
        // seven words in five rows are two lines; in the seven that a margin of -2 leaves
        // they are one, and the box overhangs the block by the margin
        const result = layoutTree(
          block(
            box(
              { ...wrapping, left: '0', 'margin-bottom': '-2', position: 'absolute', top: '0' },
              ...words(7)
            )
          ),
          { height: 5, width: 30 }
        );

        expect(result.children[0]?.box).toMatchObject({ height: 7, width: 2, y: 0 });
      });

      it('should anchor a box too big for its block at its start, whatever its auto margins', () => {
        // CSS 2.1 (10.3.7, across) sets the leading auto margin to zero where
        // the share is negative, and the clamp is that, and is applied down as well: the box overhangs the trailing edge and its start stays readable
        expect(
          layoutTree(
            block(
              box({
                bottom: '0',
                height: '8',
                left: '0',
                'margin-bottom': 'auto',
                'margin-left': 'auto',
                'margin-right': 'auto',
                'margin-top': 'auto',
                position: 'absolute',
                right: '0',
                top: '0',
                width: '40',
              })
            ),
            { height: 5, width: 30 }
          ).children[0]?.box
        ).toMatchObject({ height: 8, width: 40, x: 0, y: 0 });
      });
    });

    describe('a static position (SIG-920)', () => {
      const parentStyle = {
        height: '9',
        padding: '1',
        width: '20',
      };
      const placed = (parent: Record<string, string>, own: Record<string, string> = {}) =>
        layoutTree(
          box(
            { ...parentStyle, ...parent },
            box({ height: '2', position: 'absolute', width: '4', ...own })
          ),
          { height: 9, width: 20 }
        ).children[0]?.box;

      it('should start where the flow would, with no justification and no alignment', () => {
        expect(placed({})).toMatchObject({ x: 1, y: 1 });
      });

      it('should sit as the only item of its parent, which centers it where the parent does', () => {
        // eighteen by seven of content, four by two of box
        expect(placed({ 'align-items': 'center', 'justify-content': 'center' })).toMatchObject({
          x: 8,
          y: 3,
        });
      });

      it('should sit after none of its siblings, which CSS does not place it after either', () => {
        const result = layoutTree(
          box(
            { ...parentStyle, 'flex-direction': 'column' },
            box({ height: '2', width: '3' }),
            box({ height: '2', width: '3' }),
            box({ height: '2', position: 'absolute', width: '4' })
          ),
          { height: 9, width: 20 }
        );

        expect(result.children[2]?.box).toMatchObject({ x: 1, y: 1 });
      });

      it('should align itself by its own align-self over the parent align-items', () => {
        expect(placed({ 'align-items': 'flex-start' }, { 'align-self': 'flex-end' })).toMatchObject(
          { y: 6 }
        );
      });

      it('should end at the far edge of a reversed axis for flex-start, as an item in flow does', () => {
        expect(placed({ 'flex-direction': 'row-reverse' })).toMatchObject({ x: 15, y: 1 });
        expect(placed({ 'flex-direction': 'column-reverse' })).toMatchObject({ x: 1, y: 6 });
      });

      it('should read the static position only on an axis with no inset', () => {
        // `left` is given, so across it is the inset; down is still centered
        expect(
          placed({ 'align-items': 'center', 'justify-content': 'flex-end' }, { left: '2' })
        ).toMatchObject({ x: 2, y: 3 });
        // `top` is given, so down it is the inset; across is still at the end
        expect(
          placed({ 'align-items': 'center', 'justify-content': 'flex-end' }, { top: '2' })
        ).toMatchObject({ x: 15, y: 2 });
      });

      it('should add its margin to the static position', () => {
        expect(
          placed(
            { 'align-items': 'center', 'justify-content': 'center' },
            { 'margin-left': '2', 'margin-top': '1' }
          )
        ).toMatchObject({ x: 9, y: 4 });
      });

      it('should start at the start where the box is bigger than the room', () => {
        expect(placed({ 'justify-content': 'center' }, { width: '30' })).toMatchObject({ x: 1 });
      });

      it('should land where a lone item in flow lands, for every justification and alignment', () => {
        const directions = ['row', 'row-reverse', 'column', 'column-reverse'];
        const wraps = ['nowrap', 'wrap', 'wrap-reverse'];
        const justifies = [
          'flex-start',
          'flex-end',
          'center',
          'space-between',
          'space-around',
          'space-evenly',
        ];
        const aligns = ['flex-start', 'flex-end', 'center', 'stretch'];
        const mismatches: string[] = [];
        // one that fits, and one that is too tall and too wide for the room on each axis,
        // which the main axis clamps and the cross axis does not
        const sizes = [
          { height: '2', width: '4' },
          { height: '12', width: '25' },
        ];

        for (const size of sizes) {
          for (const direction of directions) {
            for (const wrap of wraps) {
              for (const justify of justifies) {
                for (const align of aligns) {
                  const parent = {
                    'align-items': align,
                    'flex-direction': direction,
                    'flex-wrap': wrap,
                    height: '9',
                    'justify-content': justify,
                    padding: '1',
                    width: '20',
                  };
                  const sole = size;
                  const inFlow = layoutTree(box(parent, box(sole)), { height: 9, width: 20 })
                    .children[0]?.box;
                  const outOfFlow = layoutTree(
                    box(parent, box({ ...sole, position: 'absolute' })),
                    {
                      height: 9,
                      width: 20,
                    }
                  ).children[0]?.box;
                  if (inFlow?.x !== outOfFlow?.x || inFlow?.y !== outOfFlow?.y) {
                    mismatches.push(
                      `${size.width}x${size.height} ${direction} ${wrap} ${justify} ${align}: flow ${inFlow?.x},${inFlow?.y}` +
                        ` static ${outOfFlow?.x},${outOfFlow?.y}`
                    );
                  }
                }
              }
            }
          }
        }

        expect(mismatches).toEqual([]);
      });
    });
  });
});

describe('a wrapping column among siblings (SIG-914)', () => {
  const wrapping = { 'flex-direction': 'column', 'flex-wrap': 'wrap' } as const;
  const words = (n = 5): LayoutNode[] => Array.from({ length: n }, (_, i) => text(`w${i}`));
  /** A box that cannot be squeezed, around a column that wraps against what it is given. */
  const around = (n = 5, declarations: Declarations = {}): LayoutNode =>
    box({ 'flex-shrink': '0', ...declarations }, box(wrapping, ...words(n)));
  const fixed = (declarations: Declarations = {}): LayoutNode =>
    box({ 'flex-shrink': '0', height: '4', width: '2', ...declarations });
  const stack = { 'align-items': 'flex-start', 'flex-direction': 'column' } as const;

  it('should wrap against what its siblings leave, not the whole of the parent', () => {
    // five rows of words in six, beside four that cannot give any up: two rows are left.
    // The box was measured at all six, so it was one line five tall, and it cannot be
    // squeezed, so it was placed five tall and its sibling below the screen
    const result = layoutTree(box(stack, around(), fixed()), { height: 6, width: 12 });
    const [column, sibling] = result.children;

    expect(column?.box).toMatchObject({ height: 2, width: 6, y: 0 });
    expect(sibling?.box).toMatchObject({ height: 4, y: 2 });
  });

  it('should be as wide as the lines it wraps into where a row sizes itself around it', () => {
    const result = layoutTree(
      box(
        { 'flex-direction': 'row' },
        box({ 'flex-direction': 'column', 'flex-shrink': '0' }, around(), fixed()),
        box({ width: '3' })
      ),
      { height: 6, width: 12 }
    );
    const [holder, beside] = result.children;

    expect(holder?.box).toMatchObject({ height: 6, width: 6 });
    expect(beside?.box.x).toBe(6);
  });

  it('should count the gaps between its siblings', () => {
    const result = layoutTree(box({ ...stack, 'row-gap': '1' }, around(), fixed()), {
      height: 7,
      width: 12,
    });
    const [column, sibling] = result.children;

    expect(column?.box).toMatchObject({ height: 2, width: 6 });
    expect(sibling?.box.y).toBe(3);
  });

  it('should count the margins of its siblings', () => {
    const result = layoutTree(box(stack, around(), fixed({ height: '3', 'margin-top': '1' })), {
      height: 6,
      width: 12,
    });

    expect(result.children[0]?.box).toMatchObject({ height: 2, width: 6 });
  });

  it('should not depend on which side of its sibling it is on', () => {
    const result = layoutTree(box(stack, fixed(), around()), { height: 6, width: 12 });

    expect(result.children[1]?.box).toMatchObject({ height: 2, width: 6, y: 4 });
  });

  it('should leave two boxes that can both shrink as they were', () => {
    // two boxes that can each shrink: either can be given the whole screen less the
    // other's floor, and the placement splits it, so five rows each as on `main`.
    // Counting the other at the size it asked for took four of the eight words' room
    // away and drew each one eight wide
    const result = layoutTree(
      box(stack, box({}, box(wrapping, ...words(8))), box({}, box(wrapping, ...words(8)))),
      { height: 10, width: 20 }
    );

    expect(result.children[0]?.box).toMatchObject({ height: 5, width: 4 });
    expect(result.children[1]?.box).toMatchObject({ height: 5, width: 4, y: 5 });
  });

  it('should count a sibling that can give room up at its floor', () => {
    // a sibling of four rows that may shrink to none leaves the box all of the screen:
    // five rows fit in six, and the placement takes one row from the sibling. Counted
    // at its four rows the box was offered two and was drawn six wide
    const result = layoutTree(
      box(stack, around(), box({ height: '4', 'min-height': '0', width: '2' })),
      { height: 6, width: 12 }
    );

    expect(result.children[0]?.box).toMatchObject({ height: 5, width: 2 });
    expect(result.children[1]?.box).toMatchObject({ height: 1, y: 5 });
  });

  it('should count the margins of the box when it asks whether it fits', () => {
    // five rows and a margin above are six, in the five a fixed row leaves: it asks
    // again at four, the room less its own margin, and is two lines of four and three
    const result = layoutTree(
      box(stack, around(5, { 'margin-top': '1' }), fixed({ height: '1' })),
      { height: 6, width: 12 }
    );

    expect(result.children[0]?.box).toMatchObject({ height: 4, width: 4, y: 1 });
  });

  it('should keep a box that declares a width, which hides how wide its column is', () => {
    // four wide, with one row left: the column's eight lines are sixteen wide inside it
    // and outside the parent, where `main` overflowed below and kept it four
    const result = layoutTree(box(stack, fixed({ height: '5' }), around(8, { width: '4' })), {
      height: 6,
      width: 12,
    });

    expect(result.children[1]?.box).toMatchObject({ height: 6, width: 4, y: 5 });
  });

  it('should keep the column it had where the siblings leave no room at all', () => {
    // six rows that cannot give any up in a screen of six: no room is left, and eight
    // words in no rows are eight lines side by side, sixteen wide in a twelve-wide
    // parent. The column overflows below the screen instead, which a scroll box scrolls
    const result = layoutTree(box(stack, fixed({ height: '6' }), around(8)), {
      height: 6,
      width: 12,
    });

    expect(result.children[1]?.box).toMatchObject({ height: 6, width: 4, y: 6 });
  });

  it('should not wrap against more than the parent is wide', () => {
    // one row is left, and eight words in one row are eight lines: sixteen wide
    const result = layoutTree(box(stack, fixed({ height: '5' }), around(8)), {
      height: 6,
      width: 12,
    });

    expect(result.children[1]?.box).toMatchObject({ height: 6, width: 4 });
  });

  it('should share the room between two siblings that hold a wrapping column', () => {
    // two boxes that cannot be squeezed, each as tall as the screen as one line. Counting
    // the other at that size took the whole of it away and drew each one row tall and ten
    // wide (SIG-914); counting neither offered each the whole screen and drew two of five
    // rows in a screen of six (SIG-967). Each is offered half, three rows, and wraps in two
    // lines of three and two
    const result = layoutTree(box(stack, around(), around()), { height: 6, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4, y: 0 });
    expect(result.children[1]?.box).toMatchObject({ height: 3, width: 4, y: 3 });
  });

  it('should ask again only where the siblings squeeze the column', () => {
    // five rows in a screen of nine beside four: the column has the rows it needs
    const result = layoutTree(box(stack, around(), fixed()), { height: 9, width: 12 });

    expect(result.children[0]?.box).toMatchObject({ height: 5, width: 2 });
  });

  it('should keep to a height of its own', () => {
    const result = layoutTree(box(stack, around(5, { height: '3' }), fixed()), {
      height: 6,
      width: 12,
    });

    expect(result.children[0]?.box).toMatchObject({ height: 3, width: 4 });
  });

  it('should not take siblings off the room of a line they are not on', () => {
    // a wrapping parent puts the box on a line of its own: nothing shares its room
    const result = layoutTree(box({ ...stack, 'flex-wrap': 'wrap' }, around(), fixed()), {
      height: 6,
      width: 12,
    });

    expect(result.children[0]?.box).toMatchObject({ height: 5, width: 2 });
  });

  it('should keep a box that declares a width further down, which hides how wide its column is', () => {
    // the same escape one box deeper: the holder has no width of its own and reports what
    // the box inside it declares, so the sixteen the column came to was nobody's to see.
    // The box and the column stay inside it as they were on `main`
    const result = layoutTree(
      box(
        stack,
        fixed({ height: '5' }),
        box({ 'flex-shrink': '0' }, box({ width: '4' }, box(wrapping, ...words(8))))
      ),
      { height: 6, width: 12 }
    );
    const [, holder] = result.children;

    expect(holder?.box).toMatchObject({ height: 6, width: 4, y: 5 });
    expect(holder?.children[0]?.children[0]?.box).toMatchObject({ height: 6, width: 4 });
  });

  it('should reach through every box that declares a width on the way down', () => {
    // two declarations deep, the second wider than the first: the outer one is what the
    // holder reports and the column escapes both
    const result = layoutTree(
      box(
        stack,
        fixed({ height: '5' }),
        box(
          { 'flex-shrink': '0' },
          box({ width: '5' }, box({ width: '6' }, box(wrapping, ...words(8))))
        )
      ),
      { height: 6, width: 12 }
    );

    expect(result.children[1]?.box).toMatchObject({ height: 6, width: 5, y: 5 });
  });

  it('should wrap a box that declares a width wide enough for its column, which it can hold', () => {
    // five rows in six beside four, in a box declared six wide: three lines of two are six,
    // inside it. It is excluded neither as the holder nor one box down, and was drawn five
    // tall with its sibling below the screen where it was left alone
    const direct = layoutTree(box(stack, around(5, { width: '6' }), fixed()), {
      height: 6,
      width: 12,
    });
    const nested = layoutTree(
      box(
        stack,
        box({ 'flex-shrink': '0' }, box({ width: '6' }, box(wrapping, ...words(5)))),
        fixed()
      ),
      { height: 6, width: 12 }
    );

    expect(direct.children[0]?.box).toMatchObject({ height: 2, width: 6 });
    expect(nested.children[0]?.box).toMatchObject({ height: 2, width: 6 });
    expect(nested.children[1]?.box.y).toBe(2);
  });

  it('should not let a column escape the box that declared its width where the parent is wider', () => {
    // three wide, around a column that is six wide in the two rows its sibling leaves,
    // which the twelve-wide container holds without complaint: the box is escaped by
    // three, where it was not, so the column keeps the one line it had
    const result = layoutTree(box(stack, around(5, { width: '3' }), fixed()), {
      height: 6,
      width: 12,
    });

    expect(result.children[0]?.box).toMatchObject({ height: 5, width: 3 });
    expect(result.children[0]?.children[0]?.box.width).toBe(2);
  });

  describe('beside a sibling in a row', () => {
    const rowOf = (...children: LayoutNode[]): LayoutNode =>
      box({ 'flex-direction': 'row' }, ...children);
    /** A container of a column, whose column wraps against what its sibling leaves. */
    const container = (declarations: Declarations = {}, n = 5): LayoutNode =>
      box({ 'flex-direction': 'column', 'flex-shrink': '0', ...declarations }, around(n), fixed());
    const rigid = (width = '10'): LayoutNode => box({ 'flex-shrink': '0', width });

    it('should not push a sibling that cannot give up room past the row', () => {
      // ten of twelve are the sibling's. The column container was six wide, wrapping its
      // five rows into three lines, which is the room a sibling that could give some up
      // would leave; the sibling was drawn from six to sixteen. It keeps the one line it
      // had, and the overflow goes down where `main` put it
      const result = layoutTree(rowOf(container(), rigid()), { height: 6, width: 12 });
      const [holder, sibling] = result.children;

      expect(holder?.box).toMatchObject({ width: 2, x: 0 });
      expect(sibling?.box).toMatchObject({ width: 10, x: 2 });
    });

    it('should hold a container a box further down, which hands the limit on (SIG-965)', () => {
      // the box between the row and the container has one child and is asked like the
      // container was: the limit goes through it, and the sibling is not pushed
      const result = layoutTree(
        rowOf(box({ 'flex-direction': 'column', 'flex-shrink': '0' }, container()), rigid()),
        { height: 6, width: 12 }
      );

      expect(result.children[0]?.box.width).toBe(2);
      expect(result.children[1]?.box.x).toBe(2);
    });

    it('should hand the limit through every box that has one child (SIG-965)', () => {
      const through = (inner: LayoutNode, i: number): LayoutNode =>
        box({ 'flex-direction': i % 2 ? 'row' : 'column', 'flex-shrink': '0' }, inner);
      const result = layoutTree(
        rowOf(
          [0, 1, 2, 3].reduce((inner, i) => through(inner, i), container()),
          rigid()
        ),
        { height: 6, width: 12 }
      );

      expect(result.children[0]?.box.width).toBe(2);
      expect(result.children[1]?.box.x).toBe(2);
    });

    it('should not hand the limit through a box that has more than one child (SIG-965)', () => {
      // a box with two children would ask each of them, and a chain of them is what made
      // handing the limit on cost thirteen times as much at thirty levels: it stops
      // there, and the sibling is pushed as it was on `main`
      const result = layoutTree(
        rowOf(
          box(
            { 'flex-direction': 'column', 'flex-shrink': '0' },
            container(),
            box({ height: '1' })
          ),
          rigid()
        ),
        { height: 6, width: 12 }
      );

      expect(result.children[0]?.box.width).toBe(6);
      expect(result.children[1]?.box.x).toBe(6);
    });

    it('should keep the width a box in between declares (SIG-965)', () => {
      // a box that declares a width is that wide, and the column inside it wraps in it. The
      // limit is not handed on past it, which saves a measure and changes nothing drawn: the
      // width it declares is what the row sees whatever the container beneath it is
      const result = layoutTree(
        rowOf(
          box(
            { 'flex-direction': 'column', 'flex-shrink': '0' },
            box({ 'flex-direction': 'column', 'flex-shrink': '0', width: '8' }, container())
          ),
          rigid()
        ),
        { height: 6, width: 12 }
      );

      expect(result.children[0]?.box.width).toBe(8);
      expect(result.children[1]?.box.x).toBe(8);
      expect(result.children[0]?.children[0]?.children[0]?.children[0]?.box.height).toBe(2);
    });

    it('should hand the limit through a column box whose child declares a flex-basis, a height there (SIG-965)', () => {
      const result = layoutTree(
        rowOf(
          box({ 'flex-direction': 'column', 'flex-shrink': '0' }, container({ 'flex-basis': '6' })),
          rigid()
        ),
        { height: 6, width: 12 }
      );

      expect(result.children[0]?.box.width).toBe(2);
      expect(result.children[1]?.box.x).toBe(2);
    });

    it('should take the margins of a box on the way down off what its container is held to (SIG-965)', () => {
      // eight of twelve are the sibling's and the container has a cell each side: four
      // words in two rows are two lines of two, four wide, which is two too many
      const result = layoutTree(
        rowOf(
          box(
            { 'flex-direction': 'column', 'flex-shrink': '0' },
            container({ 'margin-left': '1', 'margin-right': '1' }, 4)
          ),
          rigid('8')
        ),
        { height: 6, width: 12 }
      );

      expect(result.children[0]?.box.width).toBe(4);
      expect(result.children[1]?.box.x).toBe(4);
    });

    it('should hold a column to its limit in a container that is wider than it (SIG-966, SIG-969)', () => {
      // a sibling nine wide in the container, in a limit of two: the container is nine
      // wide whatever its column does. The placement used to ask the column again at the
      // container's width, two rows of three lines; it is held to the limit it was measured
      // at since SIG-969, so it is the one line of five, which is what the measure drew and
      // what `should not push a sibling that cannot give up room past the row` draws. Not
      // holding it here was measured, and is worse: see "A container wider than its limit
      // for another reason" in AGENTS.md
      const wide = box(
        { 'flex-direction': 'column', 'flex-shrink': '0' },
        around(5),
        fixed({ width: '9' })
      );
      const result = layoutTree(rowOf(wide, rigid()), { height: 6, width: 12 });
      const [holder] = result.children;

      expect(holder?.box).toMatchObject({ height: 6, width: 9 });
      expect(holder?.children[0]?.box.height).toBe(5);
      expect(holder?.children[0]?.children[0]?.box).toMatchObject({ height: 5, width: 2 });
    });

    it('should count the gap between the items against what is left', () => {
      // five of twelve are the sibling's and two the gap: five are left for lines that
      // are six wide
      const result = layoutTree(
        box({ 'column-gap': '2', 'flex-direction': 'row' }, container(), rigid('5')),
        { height: 6, width: 12 }
      );

      expect(result.children[0]?.box.width).toBe(2);
      expect(result.children[1]?.box.x).toBe(4);
    });

    it("should take the container's own padding off what its column is held to", () => {
      // eight of twelve are the sibling's, so four are left and two of them are padding:
      // four words in two rows are two lines of two, four wide, which is two too many
      const result = layoutTree(
        rowOf(container({ 'padding-left': '1', 'padding-right': '1' }, 4), rigid('8')),
        { height: 6, width: 12 }
      );

      expect(result.children[0]?.box.width).toBe(4);
      expect(result.children[1]?.box.x).toBe(4);
    });

    it('should count the margins of the container against what is left', () => {
      // eight of twelve are the sibling's and the container's own margins take two more:
      // four words in the two rows the box has are two lines of two, which is four wide
      // and fits the four that are left, but not beside its own margins
      const result = layoutTree(
        rowOf(container({ 'margin-left': '1', 'margin-right': '1' }, 4), rigid('8')),
        { height: 6, width: 12 }
      );

      expect(result.children[0]?.box).toMatchObject({ width: 2, x: 1 });
      expect(result.children[1]?.box.x).toBe(4);
    });

    it('should still wrap against what is left where the lines fit beside the sibling', () => {
      // the sibling takes six, and six are left for the three lines of two
      const result = layoutTree(rowOf(container(), rigid('6')), { height: 6, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ width: 6, x: 0 });
      expect(result.children[1]?.box.x).toBe(6);
    });

    describe('a column inside that can shrink (SIG-969)', () => {
      // the holder cannot shrink and the column inside it can: the limit holds the column
      // before it flexes, and flexing squeezes it to the two rows its sibling leaves and
      // wraps it again there, three lines of two, six wide
      const holder = (declarations: Declarations = {}): LayoutNode =>
        box(
          { 'flex-direction': 'column', 'flex-shrink': '0' },
          box(declarations, box(wrapping, ...words())),
          fixed()
        );

      it('should hold the column to the limit it was measured at, and not squeeze it past it', () => {
        const result = layoutTree(rowOf(holder(), rigid()), { height: 6, width: 12 });
        const [box1, sibling] = result.children;

        expect(box1?.box).toMatchObject({ width: 2, x: 0 });
        expect(sibling?.box).toMatchObject({ width: 10, x: 2 });
      });

      it('should place the column in the lines it was held to, and not over its sibling', () => {
        // the measure said two wide and the placement drew three lines of two, at
        // 0, 2 and 4, so what was held was a box and not what is drawn in it
        const result = layoutTree(rowOf(holder(), rigid()), { height: 6, width: 12 });
        const [box1] = result.children;
        const leaves = box1?.children[0]?.children[0]?.children ?? [];

        expect(leaves.map((leaf) => leaf.box.x)).toEqual([0, 0, 0, 0, 0]);
        expect(box1?.children[0]?.box).toMatchObject({ height: 5, width: 2 });
      });

      it('should size the row around the column it holds open, and not draw it over what follows', () => {
        // the row's height is read after flexing, which asked the column without the limit
        // and found it squeezable: nine for the box and its column, and what follows
        // started at seven, under the box
        const result = layoutTree(
          box(
            { 'align-items': 'flex-start', 'flex-direction': 'column' },
            rowOf(holder(), rigid()),
            text('after')
          ),
          { height: 8, width: 12 }
        );
        const [row, after] = result.children;

        expect(row?.box.height).toBe(9);
        expect(after?.box.y).toBe(9);
      });

      it("should take the holder's margins off the limit it holds the column to", () => {
        // a sibling eight wide in twelve and a cell of margin each side of the holder leave
        // two for the column, and the holder is nine wide for another reason: the column
        // is held to the two and not to the four the row offered, margins included, which
        // would let the squeeze through -- two lines of two, drawn over the sibling
        const result = layoutTree(
          rowOf(
            box(
              {
                'flex-direction': 'column',
                'flex-shrink': '0',
                'margin-left': '1',
                'margin-right': '1',
              },
              box({}, box(wrapping, ...words(4))),
              fixed({ width: '9' })
            ),
            rigid('8')
          ),
          { height: 6, width: 12 }
        );

        expect(result.children[0]?.children[0]?.children[0]?.box).toMatchObject({
          height: 4,
          width: 2,
        });
      });

      it("should take the holder's padding off the limit it holds the column to", () => {
        // the margins test's twin: a cell of padding each side leaves two for the column
        // of the four the row offered, and the holder is nine wide for another reason
        const result = layoutTree(
          rowOf(
            box(
              {
                'flex-direction': 'column',
                'flex-shrink': '0',
                'padding-left': '1',
                'padding-right': '1',
              },
              box({}, box(wrapping, ...words(4))),
              fixed({ width: '9' })
            ),
            rigid('8')
          ),
          { height: 6, width: 12 }
        );

        expect(result.children[0]?.children[0]?.children[0]?.box).toMatchObject({
          height: 4,
          width: 2,
        });
      });

      it('should hold a column a box away that a column container squeezes, as one beside it', () => {
        // the box around the container hands the limit on, and the column container asks its
        // item again at the height flexing gave it: without the limit it was counted
        // squeezed and wide, and placed held open and tall -- past the row's edge and the
        // fixed box below the container's own
        const result = layoutTree(
          rowOf(
            box(
              { 'flex-direction': 'column', 'flex-shrink': '0' },
              box(
                { 'flex-direction': 'column', 'min-height': '0' },
                box({}, box(wrapping, ...words(5))),
                fixed()
              )
            ),
            rigid()
          ),
          { height: 6, width: 12 }
        );

        expect(result.children[0]?.box.width).toBe(2);
        expect(result.children[1]?.box.x).toBe(2);
      });

      it('should still squeeze a column that declares a minimum height, which is the opt-in', () => {
        const result = layoutTree(rowOf(holder({ 'min-height': '0' }), rigid()), {
          height: 6,
          width: 12,
        });

        expect(result.children[0]?.box.width).toBe(6);
      });

      it('should leave a column squeezed wider than its container where no row held it', () => {
        // the limit is what holds it: with none, flexing takes the room back and the
        // column is sixteen wide in a twelve-wide container, as it was. Holding it open
        // here as well was measured and is worse over the fuzzer's trees
        const result = layoutTree(
          box(
            stack,
            fixed({ height: '5' }),
            box({ 'flex-shrink': '1' }, box(wrapping, ...words(8)))
          ),
          { height: 6, width: 12 }
        );

        expect(result.children[1]?.box).toMatchObject({ height: 1, width: 16 });
      });
    });

    it('should not hold a container to a sibling that can give up its room', () => {
      // a sibling that may shrink to nothing leaves the container all twelve
      const result = layoutTree(rowOf(container(), box({ width: '10' })), {
        height: 6,
        width: 12,
      });

      expect(result.children[0]?.box.width).toBe(6);
    });
  });

  describe('what asking again is skipped for', () => {
    /** The holder's column, which counts how many times it is measured by how often it is read. */
    const counted = (n: number): { column: LayoutNode; reads: () => number } => {
      const column = box(wrapping, ...words(n));
      const children = column.children;
      let reads = 0;
      Object.defineProperty(column, 'children', {
        get() {
          reads++;
          return children;
        },
      });
      return { column, reads: () => reads };
    };

    it('should not ask a column again that fits the room its siblings leave', () => {
      // five rows in a screen of nine beside four: it fits, and it breaks where it broke
      // against the whole screen, so its answer is not asked for a second time. Six leaves
      // it a row short, and asking costs the column's children being read once more
      const fits = counted(5);
      layoutTree(box(stack, box({ 'flex-shrink': '0' }, fits.column), fixed()), {
        height: 9,
        width: 12,
      });
      const squeezed = counted(5);
      layoutTree(box(stack, box({ 'flex-shrink': '0' }, squeezed.column), fixed()), {
        height: 6,
        width: 12,
      });

      expect(squeezed.reads()).toBeGreaterThan(fits.reads());
    });

    it('should ask a column again that fits where a percentage height beneath it moves with the room', () => {
      // `50%` of the screen is five in ten, and of the six its sibling leaves it is three:
      // four rows fit in the first and wrap into two lines of three and one in the second.
      // Skipped, the box kept the one line it had measured against the screen, four tall,
      // where the column is placed in lines of three
      const result = layoutTree(
        box(
          stack,
          fixed(),
          box({ 'flex-shrink': '0' }, box({ height: '50%' }, box(wrapping, ...words(4))))
        ),
        { height: 10, width: 12 }
      );

      expect(result.children[1]?.box).toMatchObject({ height: 3, width: 4, y: 4 });
    });
  });
});

describe('holders that share a room (SIG-967)', () => {
  const wrapping = { 'flex-direction': 'column', 'flex-wrap': 'wrap' } as const;
  const words = (n = 5): LayoutNode[] => Array.from({ length: n }, (_, i) => text(`w${i}`));
  /** A box that cannot be squeezed, around a column that wraps against what it is given. */
  const around = (n = 5): LayoutNode => box({ 'flex-shrink': '0' }, box(wrapping, ...words(n)));
  const fixed = (declarations: Declarations = {}): LayoutNode =>
    box({ 'flex-shrink': '0', height: '4', width: '2', ...declarations });
  const stack = { 'align-items': 'flex-start', 'flex-direction': 'column' } as const;

  describe('in a column', () => {
    it('should hand a holder that wants less what it wants, and divide the rest', () => {
      // two rows and eight in a screen of eight: an equal share is four, which the first
      // does not need, so the second is offered the six that are left, two lines of six and
      // two. Four each would have wrapped the second into two lines of four
      const result = layoutTree(box(stack, around(2), around(8)), { height: 8, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ height: 2, width: 2, y: 0 });
      expect(result.children[1]?.box).toMatchObject({ height: 6, width: 4, y: 2 });
    });

    it('should not depend on which side of its sibling a holder is on', () => {
      const result = layoutTree(box(stack, around(8), around(2)), { height: 8, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ height: 6, width: 4, y: 0 });
      expect(result.children[1]?.box).toMatchObject({ height: 2, width: 2, y: 6 });
    });

    it('should take what the other siblings cannot give up off what the holders share', () => {
      // two rows of a box that cannot shrink leave six, three to each
      const result = layoutTree(box(stack, fixed({ height: '2' }), around(), around()), {
        height: 8,
        width: 12,
      });

      expect(result.children[1]?.box).toMatchObject({ height: 3, width: 4, y: 2 });
      expect(result.children[2]?.box).toMatchObject({ height: 3, width: 4, y: 5 });
    });

    it('should share the room between three, and leave the one that fits alone', () => {
      // one row, and two of six: eleven rows are left for the two, five each, wrapped in
      // two lines of five and one
      const result = layoutTree(box(stack, around(1), around(6), around(6)), {
        height: 12,
        width: 12,
      });

      expect(result.children[0]?.box).toMatchObject({ height: 1, width: 2 });
      expect(result.children[1]?.box).toMatchObject({ height: 5, width: 4, y: 1 });
      expect(result.children[2]?.box).toMatchObject({ height: 5, width: 4, y: 6 });
    });

    it('should leave two holders that both fit as they were', () => {
      const result = layoutTree(box(stack, around(), around()), { height: 10, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ height: 5, width: 2, y: 0 });
      expect(result.children[1]?.box).toMatchObject({ height: 5, width: 2, y: 5 });
    });
  });

  describe('in a column, beside a percentage height', () => {
    it('should leave two holders that fit as they were where a percentage height is beneath them', () => {
      // half of the screen is four rows and four words in them fit: a holder that fits is
      // offered the whole room, as it was. Offered what the other leaves it was asked at
      // four of eight, and both came out half the height and twice the width
      const percent = (): LayoutNode =>
        box({ 'flex-shrink': '0' }, box({ ...wrapping, height: '50%' }, ...words(4)));
      const result = layoutTree(box(stack, percent(), percent()), { height: 8, width: 6 });

      expect(result.children[0]?.box).toMatchObject({ height: 4, width: 4, y: 0 });
      expect(result.children[1]?.box).toMatchObject({ height: 4, width: 4, y: 4 });
    });
  });

  describe('in a row', () => {
    const rowOf = (...children: LayoutNode[]): LayoutNode =>
      box({ 'flex-direction': 'row' }, ...children);
    /** A container of a column, whose column wraps against what its sibling leaves. */
    const container = (): LayoutNode =>
      box({ 'flex-direction': 'column', 'flex-shrink': '0' }, around(), fixed());
    const rigid = (width: string): LayoutNode => box({ 'flex-shrink': '0', width });

    it('should hold two containers to a share of the row, and not push the second past it', () => {
      // each is six wide where its column wraps in the two rows its box leaves, and twelve
      // in ten. Each is held to five, which is less than six, so each keeps the one line
      // it had, two wide, and the overflow goes down where `main` put it
      const result = layoutTree(rowOf(container(), container()), { height: 6, width: 10 });

      expect(result.children[0]?.box).toMatchObject({ width: 2, x: 0 });
      expect(result.children[1]?.box).toMatchObject({ width: 2, x: 2 });
    });

    it('should leave two containers that fit side by side as they were', () => {
      const result = layoutTree(rowOf(container(), container()), { height: 6, width: 12 });

      expect(result.children[0]?.box).toMatchObject({ width: 6, x: 0 });
      expect(result.children[1]?.box).toMatchObject({ width: 6, x: 6 });
    });

    it('should share what a sibling that cannot give up room leaves', () => {
      // eight of twelve are left by a box of four, and each container is offered four of
      // them: the one that was offered the eight on its own fitted, and the pair were
      // sixteen wide with the box pushed to the edge and past it
      const result = layoutTree(rowOf(container(), container(), rigid('4')), {
        height: 6,
        width: 12,
      });
      const [first, second, sibling] = result.children;

      expect(first?.box).toMatchObject({ width: 2, x: 0 });
      expect(second?.box).toMatchObject({ width: 2, x: 2 });
      expect(sibling?.box).toMatchObject({ width: 4, x: 4 });
    });
  });
});

describe('a wrapping row among holders (SIG-968)', () => {
  const wrapping = { 'flex-direction': 'column', 'flex-wrap': 'wrap' } as const;
  const words = (n = 5): LayoutNode[] => Array.from({ length: n }, (_, i) => text(`w${i}`));
  const around = (): LayoutNode => box({ 'flex-shrink': '0' }, box(wrapping, ...words()));
  const fixed = (): LayoutNode => box({ 'flex-shrink': '0', height: '4', width: '2' });
  /** A container of a column, whose column wraps against the two rows its box leaves. */
  const container = (): LayoutNode =>
    box({ 'flex-direction': 'column', 'flex-shrink': '0' }, around(), fixed());
  const rigid = (width: string): LayoutNode => box({ 'flex-shrink': '0', width });
  const wrapRow = (...children: LayoutNode[]): LayoutNode =>
    box({ 'flex-direction': 'row', 'flex-wrap': 'wrap' }, ...children);

  it('should move a sibling that does not fit to the next line, which is the limit', () => {
    // six wide for the three lines its column wraps into, and ten for the sibling, in a
    // row of twelve. A row that does not wrap holds the container to the two the sibling
    // leaves (SIG-946); here the sibling is what yields, on a line of its own, and the
    // container is measured at what it needs
    const result = layoutTree(wrapRow(container(), rigid('10')), { height: 6, width: 12 });
    const [holder, sibling] = result.children;

    expect(holder?.box).toMatchObject({ width: 6, x: 0, y: 0 });
    expect(sibling?.box).toMatchObject({ width: 10, x: 0, y: 6 });
  });

  it('should keep two containers on one line where they fit, and break where they do not', () => {
    const fits = layoutTree(wrapRow(container(), container()), { height: 6, width: 12 });
    const breaks = layoutTree(wrapRow(container(), container()), { height: 6, width: 10 });

    expect(fits.children.map((child) => child.box.y)).toEqual([0, 0]);
    expect(breaks.children.map((child) => child.box.y)).toEqual([0, 6]);
  });

  it('should never put a sibling past the edge of a line it shares with a container', () => {
    // every width of the row and of the sibling, over three shapes: a wrapping row packs
    // by what each item asks for, so what shares a line fits it, and nothing needs a limit
    const pushed: string[] = [];
    for (let width = 6; width <= 14; width++) {
      for (let height = 4; height <= 8; height++) {
        for (let sibling = 1; sibling <= 12; sibling++) {
          const shapes = {
            alone: wrapRow(container(), rigid(String(sibling))),
            pair: wrapRow(container(), container(), rigid(String(sibling))),
            shrinks: wrapRow(
              box({ 'flex-direction': 'column' }, box(wrapping, ...words()), fixed()),
              rigid(String(sibling))
            ),
          };
          for (const [name, tree] of Object.entries(shapes)) {
            const lines = new Map<number, number[]>();
            for (const child of layoutTree(tree, { height, width }).children) {
              lines.set(child.box.y, [
                ...(lines.get(child.box.y) ?? []),
                child.box.x + child.box.width,
              ]);
            }
            for (const ends of lines.values()) {
              if (ends.length > 1 && Math.max(...ends) > width) {
                pushed.push(`${name} ${width}x${height} beside ${sibling}`);
              }
            }
          }
        }
      }
    }

    expect(pushed).toEqual([]);
  });
});
