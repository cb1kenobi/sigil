import { layoutTree, measureSubtree } from '../../src/layout/index.js';
import { box, engine, text } from './helpers.js';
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
    const { tops } = around(box({ 'flex-direction': 'row' }, stack()), 2);

    expect(tops).toEqual([
      [0, 1],
      [1, 1],
    ]);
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

  it('should still be squeezed around a child whose height is a percentage of the row', () => {
    // a percentage is read against the height the row ends up at, so it follows the
    // row down where a number of cells does not: holding the row open at what it
    // measured as would push the box after it off the screen for nothing
    const { tops } = around(box({ 'flex-direction': 'row' }, stack({ height: '100%' })), 2);

    expect(tops).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });

  it('should leave a row its own max-height no matter what the child is, as min beats max', () => {
    // the automatic minimum is not capped by a max-height (SIG-896), and a child the
    // row does not stretch is its content's size: the row is as tall as the child
    const { tops } = around(
      box({ 'align-items': 'flex-start', 'flex-direction': 'row', 'max-height': '1' }, stack()),
      10
    );

    expect(tops[0]).toEqual([0, 3]);
  });
});

describe('a wrapping row of stretched children (SIG-944)', () => {
  const wrapped = (count: number, declarations = {}) =>
    box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap', ...declarations },
      ...Array.from({ length: count }, () => stack({ 'flex-shrink': '0', width: '8' }))
    );

  it('should be as tall as its lines where it is on several, which are not squeezed', () => {
    // the stretched children could each be made one row, but the placement gives a
    // line of several only its own height, so the row that was squeezed to a row or two
    // drew both lines out of itself and over the box after it
    const { result, tops } = around(wrapped(2), 2);

    expect(tops).toEqual([
      [0, 6],
      [6, 1],
    ]);
    expect(tally(result, engine).collisions).toBe(0);
  });

  it('should count the gap between its lines', () => {
    const { tops } = around(wrapped(2, { 'row-gap': '2' }), 2);

    expect(tops[0]).toEqual([0, 8]);
  });

  it('should report its lines as its minimum, so a parent that squeezes it sees them', () => {
    expect(measureSubtree(wrapped(2), 12)).toMatchObject({ height: 6, minHeight: 6 });
  });

  it('should still be squeezed where it holds one line', () => {
    // a single line takes the whole cross space, so its stretched child is squeezed
    // to it and the row can be as short as that child can be made
    expect(measureSubtree(wrapped(1), 12)).toMatchObject({ height: 3, minHeight: 0 });
    expect(around(wrapped(1), 2).tops).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });

  it('should still be squeezed around lines whose height is a percentage of the row', () => {
    // a percentage follows the row down, as it does on one line, so holding the row
    // open at what it measured as would push the box after it off the screen
    const lines = box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap' },
      stack({ 'flex-shrink': '0', height: '25%', width: '8' }),
      stack({ 'flex-shrink': '0', height: '25%', width: '8' })
    );
    const { tops } = around(lines, 4);

    expect(tops[1]?.[0]).toBeLessThan(4);
  });

  it('should leave the lines to a min-height: 0 of its own, which is how a row opts in to giving them up', () => {
    // the row is a box like any other: a declared minimum is the row's to give up
    const { tops } = around(wrapped(2, { 'min-height': '0' }), 2);

    expect(tops[0]).toEqual([0, 1]);
  });
});

/** A row of three one-column boxes: three wide, and no automatic minimum at all. */
const strip = (declarations = {}) =>
  box(
    { 'flex-direction': 'row', ...declarations },
    box({ height: '1', width: '1' }),
    box({ height: '1', width: '1' }),
    box({ height: '1', width: '1' })
  );

/** What follows a column in a row, which cannot shrink and so must not be drawn over. */
const beside = () => box({ height: '1', 'flex-shrink': '0', width: '3' });

describe('a wrapping column of stretched children (SIG-959)', () => {
  const wrapped = (count: number, declarations = {}) =>
    box(
      { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '10', ...declarations },
      ...Array.from({ length: count }, () => strip({ 'flex-shrink': '0', height: '8' }))
    );

  /** The column and the box beside it, in a row `width` columns wide. */
  function within(column: ReturnType<typeof box>, width: number) {
    const result = layoutTree(box({ 'flex-direction': 'row' }, column, beside()), {
      height: 10,
      width,
    });
    return { result, lefts: result.children.map((child) => [child.box.x, child.box.width]) };
  }

  it('should be as wide as its lines where it is on several, which are not squeezed', () => {
    // the stretched strips could each be made no wider, but the placement gives a
    // line of several only its own width, so the column that was squeezed to three
    // drew its second line out of itself and over the box beside it
    const { result, lefts } = within(wrapped(2), 6);

    expect(lefts).toEqual([
      [0, 6],
      [6, 3],
    ]);
    expect(tally(result, engine).collisions).toBe(0);
  });

  it('should count the gap between its lines', () => {
    expect(within(wrapped(2, { 'column-gap': '2' }), 6).lefts[0]).toEqual([0, 8]);
  });

  it('should report its lines as its minimum, so a parent that squeezes it sees them', () => {
    expect(measureSubtree(wrapped(2), 20)).toMatchObject({ minWidth: 6, width: 6 });
  });

  it('should still be squeezed where it holds one line of a column', () => {
    expect(measureSubtree(wrapped(1), 20)).toMatchObject({ minWidth: 0, width: 3 });
    expect(within(wrapped(1), 3).lefts[0]).toEqual([0, 0]);
  });

  it('should still be squeezed around lines whose width is a percentage of the column', () => {
    const lines = box(
      { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '10' },
      strip({ 'flex-shrink': '0', height: '8', width: '25%' }),
      strip({ 'flex-shrink': '0', height: '8', width: '25%' })
    );

    // each is a quarter of the column, which the column is squeezed to five around
    expect(within(lines, 8).lefts).toEqual([
      [0, 5],
      [5, 3],
    ]);
  });

  it('should not hold a text at the width it was measured at, which wraps to the room it is given', () => {
    // a column's widths answer to the room offered, where a row's heights do not:
    // holding these two at their unwrapped seven would refuse a squeeze the text takes
    // by wrapping, and the column would be as wide as it was never going to need to be
    const words = box(
      { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '1' },
      text('aaa bbb'),
      text('ccc ddd')
    );

    expect(measureSubtree(words, 20)).toMatchObject({ minWidth: 6, width: 14 });
  });

  describe('a text on a line is wrapped to the share of the room its line was given (SIG-971)', () => {
    // `a b cc` is six wide on one row and two wide at its narrowest, which is the width
    // the minimum counts it at; in a room of four, two of them were three wide each
    const words = (declarations = {}, ...children: ReturnType<typeof text>[]) =>
      box(
        { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '1', ...declarations },
        ...(children.length > 0 ? children : [text('a b cc'), text('a b cc')])
      );

    /** The column and the box beside it, in a row `width` columns wide. */
    function placed(column: ReturnType<typeof box>, width: number) {
      const result = layoutTree(box({ 'flex-direction': 'row' }, column, beside()), {
        height: 10,
        width,
      });
      return { collisions: tally(result, engine).collisions, column: result.children[0] };
    }

    it('should not draw a text line over its neighbour at the minimum', () => {
      expect(measureSubtree(words(), 7).minWidth).toBe(4);

      const { collisions, column } = placed(words(), 7);

      expect(column?.children.map((child) => child.box.width)).toEqual([2, 2]);
      expect(collisions).toBe(0);
    });

    it('should keep the rows a text gained from being narrower', () => {
      // three rows at two wide, where it was two at three: the rows past the bottom of a
      // box are lost, so its box is as tall as it now is
      const { column } = placed(words(), 7);

      expect(column?.children.map((child) => child.box.height)).toEqual([3, 3]);
    });

    it('should not add rows to a text that was grown or given a basis that already holds them', () => {
      // it needs three rows at two wide and had three or four: the rows are not counted
      // twice, and the box after it stays where it was
      const rows = (column: ReturnType<typeof box>) =>
        placed(column, 7).column?.children.map((child) => [child.box.y, child.box.height]);

      expect(
        rows(
          words(
            { height: '6' },
            text('a b cc', { 'flex-grow': '1' }),
            box({ height: '3' }),
            text('a b cc')
          )
        )
      ).toEqual([
        [0, 3],
        [3, 3],
        [0, 3],
      ]);
      expect(
        rows(
          words(
            { height: '6' },
            text('a b cc', { 'flex-basis': '4' }),
            text('a b cc', { 'flex-basis': '4' })
          )
        )
      ).toEqual([
        [0, 4],
        [0, 4],
      ]);
    });

    it('should not grow a text past its own max-height', () => {
      const column = words(
        { height: '3' },
        text('a b cc', { 'max-height': '2' }),
        text('a b cc', { 'max-height': '2' })
      );

      expect(placed(column, 7).column?.children.map((child) => child.box.height)).toEqual([2, 2]);
    });

    it('should give each line what it can give up in proportion, and no less than its minimum', () => {
      // seven wide each at the room of ten, and three wide at the least: each could give four,
      // and four is what is over, so two come from each
      const long = [text('aaa bbb'), text('aaa bbb')];
      const { collisions, column } = placed(words({}, ...long), 13);

      expect(column?.children.map((child) => [child.box.x, child.box.width])).toEqual([
        [0, 5],
        [5, 5],
      ]);
      expect(collisions).toBe(0);
    });

    it('should take it from the lines in proportion to what each can give, which is more where the words are short', () => {
      // nine wide with a word of six, and eleven wide with words of one: eight to take
      // off the twenty in a room of twelve, of which the first can give three and the
      // second ten, so the first keeps eight where an even split would leave it six
      const column = words({}, text('aaaaaa bb'), text('c d e f g h'));
      const { collisions, column: result } = placed(column, 15);

      expect(result?.children.map((child) => [child.box.x, child.box.width])).toEqual([
        [0, 8],
        [8, 4],
      ]);
      expect(collisions).toBe(0);
    });

    it('should take it from the line that can give it, where another is held', () => {
      // a box three wide cannot be made narrower, so the text beside it gives up all of it
      const held = box({ height: '1', 'flex-shrink': '0', width: '3' });
      const column = box(
        { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '1' },
        text('a b cc'),
        held
      );
      const { collisions, column: result } = placed(column, 8);

      expect(result?.children.map((child) => [child.box.x, child.box.width])).toEqual([
        [0, 2],
        [2, 3],
      ]);
      expect(collisions).toBe(0);
    });

    it('should wrap a text that is not stretched too', () => {
      const { collisions, column } = placed(words({ 'align-items': 'flex-start' }), 7);

      expect(column?.children.map((child) => child.box.width)).toEqual([2, 2]);
      expect(collisions).toBe(0);
    });

    it('should not squeeze a line under a width that is a percentage of the column', () => {
      // the minimum leaves a percentage to follow the column down, but it is not going
      // down here: the box is seven wide whatever its line is, so a line squeezed to the
      // text's share drew the text over it
      const column = box(
        { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '1' },
        box({ height: '1', 'flex-shrink': '0', width: '100%' }),
        text('a b cc')
      );
      const result = layoutTree(column, { height: 10, width: 7 });

      expect(result.children.map((child) => [child.box.x, child.box.width])).toEqual([
        [0, 7],
        [7, 2],
      ]);
      expect(tally(result, engine).collisions).toBe(0);
    });

    it('should leave lines that fit the room as they were', () => {
      const { column } = placed(words(), 20);

      expect(column?.children.map((child) => [child.box.x, child.box.width])).toEqual([
        [0, 6],
        [6, 6],
      ]);
    });

    it('should not take a line below its minimum where the room has less', () => {
      // two cells for two lines that are two wide each: they overflow, they are not crushed
      const { column } = placed(words(), 5);

      expect(column?.children.map((child) => child.box.width)).toEqual([2, 2]);
    });

    it('should keep the width an item had where it comes out wider at its share', () => {
      // a percentage margin is a share of the room an item is offered, so the row is no
      // narrower for being offered less: measured again at the 14 its line is given it is
      // 18 wide, where it was placed 17 wide, and the wider answer is not the one it takes
      const row = box(
        {},
        box({ width: '3' }),
        text('漢字 a éte', { 'margin-left': '50%' }),
        box({ width: '1' })
      );
      const column = box(
        { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '4' },
        box({ height: '4' }),
        row
      );
      const result = layoutTree(box({}, column, box({ width: '5' })), { height: 24, width: 80 });

      expect(result.children[0]?.children[1]?.box.width).toBe(17);
    });

    it('should make a line as wide as its widest item, where that is more than its share', () => {
      // a row two wide and a box that is three quarters of the room it is offered, which
      // is four wide where the room is two: the line is given two, the row is four, and
      // the line after it is placed where the row ends and not where the share did
      const column = box(
        { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '3' },
        box(
          { 'align-self': 'flex-start' },
          box({ width: '2' }),
          box({ height: '5', width: '75%' })
        ),
        box({ height: '2', width: '2' })
      );
      const result = layoutTree(box({}, column), { height: 24, width: 80 });
      const [first, second] = result.children[0]?.children ?? [];

      expect(first?.box.width).toBe(4);
      expect(second?.box.x).toBe(4);
      expect(tally(result, engine).collisions).toBe(0);
    });
  });

  describe('a wrapping column is as tall as the rows its texts gain at their share (SIG-975)', () => {
    // two lines of a text one row tall beside a box two rows tall, in a room four rows
    // high: three rows a line, and a text that wraps to two where its line is given a
    // share is four
    const column = (declarations = {}) =>
      box(
        { 'flex-direction': 'column', 'flex-wrap': 'wrap', 'max-height': '4', ...declarations },
        text('a b cc'),
        box({ height: '2', width: '1' }),
        box({ height: '2', width: '1' }),
        text('a b cc')
      );

    /** The column above a box that cannot shrink, in a room `width` wide. */
    function above(wrapping: ReturnType<typeof box>, width: number) {
      const result = layoutTree(
        box(
          { 'flex-direction': 'column' },
          wrapping,
          box({ height: '1', 'flex-shrink': '0', width: '9' })
        ),
        { height: 12, width }
      );
      return { collisions: tally(result, engine).collisions, result };
    }

    it('should be as tall as the rows the placement draws, so what follows is not drawn over', () => {
      const { collisions, result } = above(column(), 7);

      expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
        [0, 4],
        [4, 1],
      ]);
      expect(collisions).toBe(0);
    });

    it('should be as tall as it was where the lines fit the room', () => {
      const { result } = above(column(), 20);

      expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
        [0, 3],
        [3, 1],
      ]);
    });

    it('should be as tall as its content where the column is not stretched to the room it measured at (SIG-988)', () => {
      // a parent that does not stretch the column places it at the width it asked for,
      // where the lines fit and no text wraps. This was a row too many while the measure
      // shared the lines at the room it was offered; SIG-970's widerLayout() measures the
      // column again at the width it reported, which is the width it is placed at, so the
      // share is taken there and the column is as tall as what it draws
      const result = layoutTree(
        box(
          { 'align-items': 'flex-start', 'flex-direction': 'column' },
          column(),
          box({ height: '1', 'flex-shrink': '0', width: '9' })
        ),
        { height: 12, width: 7 }
      );

      expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
        [0, 3],
        [3, 1],
      ]);
      expect(result.children[0]?.children.map((child) => child.box.width)).toEqual([6, 1, 1, 6]);
      expect(tally(result, engine).collisions).toBe(0);
    });

    describe('and is not stretched by its parent (SIG-977)', () => {
      // a parent that does not stretch the column places it at the width it asks for,
      // where the lines fit and no text wraps, so it is as tall as the lines at the
      // room it was offered and not a row more. SIG-977 measured such a child again at its
      // own width; SIG-970 landed the same second measure first, as widerLayout(), and these
      // pin it for the alignments, an align-self and a box between the two
      const unstretched = (declarations = {}, own = {}) =>
        layoutTree(
          box(
            { 'flex-direction': 'column', ...declarations },
            column(own),
            box({ height: '1', 'flex-shrink': '0', width: '9' })
          ),
          { height: 12, width: 7 }
        );

      for (const align of ['flex-start', 'center', 'flex-end']) {
        it(`should be no taller than its content where the parent says align-items: ${align}`, () => {
          const result = unstretched({ 'align-items': align });

          expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
            [0, 3],
            [3, 1],
          ]);
          expect(result.children[0]?.children.map((child) => child.box.width)).toEqual([
            6, 1, 1, 6,
          ]);
          expect(tally(result, engine).collisions).toBe(0);
        });
      }

      it('should be no taller than its content where it says align-self: flex-start of its own', () => {
        const result = unstretched({}, { 'align-self': 'flex-start' });

        expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
          [0, 3],
          [3, 1],
        ]);
      });

      it('should still be as tall as the rows its texts gain where align-self: stretch overrides the parent', () => {
        const result = unstretched({ 'align-items': 'flex-start' }, { 'align-self': 'stretch' });

        expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
          [0, 4],
          [4, 1],
        ]);
        expect(tally(result, engine).collisions).toBe(0);
      });

      it('should be no taller than its content where a box between the two is not stretched', () => {
        const result = layoutTree(
          box(
            { 'align-items': 'flex-start', 'flex-direction': 'column' },
            box({ 'flex-direction': 'column' }, column()),
            box({ height: '1', 'flex-shrink': '0', width: '9' })
          ),
          { height: 12, width: 7 }
        );

        expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
          [0, 3],
          [3, 1],
        ]);
      });

      describe('and the column is measured again where its lines pack another way (SIG-982)', () => {
        // a text that is shorter at the wider room lets a third item onto the first line,
        // so the lines the second measure counted are not the ones the placement draws
        // unless the placement asks again at the width it gives the column
        const hello = () => text('hello wide world', { 'margin-bottom': '1' });
        const wrapping = () =>
          box(
            { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
            hello(),
            box({ height: '3', width: '2' }),
            hello(),
            box({ height: '1', width: '3' }),
            box({ height: '1', width: '2' })
          );

        it('should not draw a text over what follows', () => {
          const result = layoutTree(
            box(
              { 'align-items': 'flex-start', 'flex-direction': 'column' },
              wrapping(),
              box({ height: '1', 'flex-shrink': '0', width: '9' })
            ),
            { height: 10, width: 9 }
          );

          // placed at the lines it was first measured in: asked at the wider width it reports a
          // wider one again, so widerLayout() (SIG-970) keeps the first answer, and the lines
          // drawn are the lines counted. Before SIG-970 it was nine rows and thirteen wide
          expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
            [0, 7],
            [7, 1],
          ]);
          expect(result.children[0]?.box.width).toBe(10);
          expect(tally(result, engine).collisions).toBe(0);
        });

        it('should keep the lines it had where the wider width is not one it answers again', () => {
          // the same tree in a room two wide: asked at the wider width the column answers
          // a wider one still (twelve, then twenty, then thirty-two), so there are no lines
          // to count at it, and placing it at the first of those drew its texts over the
          // box beside them where the lines it had drew over nothing
          const result = layoutTree(
            box(
              { 'align-items': 'flex-start', 'flex-direction': 'column' },
              wrapping(),
              box({ height: '1', 'flex-shrink': '0', width: '9' })
            ),
            { height: 7, width: 2 }
          );

          expect(tally(result, engine).collisions).toBe(0);
        });

        it('should be placed as it was measured with a box between it and its parent', () => {
          const result = layoutTree(
            box(
              { 'align-items': 'flex-start', 'flex-direction': 'column' },
              box({ 'flex-direction': 'column' }, wrapping()),
              box({ height: '1', 'flex-shrink': '0', width: '9' })
            ),
            { height: 9, width: 12 }
          );

          expect(tally(result, engine).collisions).toBe(0);
        });

        it('should be as narrow as it was at the room where a parent squeezes it', () => {
          // the narrowest it is placed at is its answer at the room: the wider one is what
          // it asks for, not what a column squeezed to its minimum gives it, and a row
          // that took it for the minimum drew its sibling over the column
          const result = layoutTree(
            box(
              { 'align-items': 'flex-start', 'flex-direction': 'row' },
              box(
                { 'align-items': 'flex-start', 'flex-direction': 'column', height: '10' },
                wrapping(),
                box({ height: '1', 'flex-shrink': '0', width: '9' })
              ),
              box({ height: '2', width: '2' })
            ),
            { height: 10, width: 9 }
          );

          // ten wide: the box beside it is squeezed to nothing past the screen, which is
          // overflow and draws over nothing. This tree holds the same either way the minimum
          // is read, so it is not what pins that (`should be no narrower than its answer at the room`, below, is)
          expect(result.children[0]?.box.width).toBe(10);
          expect(tally(result, engine).collisions).toBe(0);
        });

        it('should count the lines at the width the column is placed at, not the one it first answered', () => {
          // two texts and a box of three: asked at the room the column answers eleven wide
          // with its texts eight wide and three rows each, and the placement shares out the
          // lines of the width it gives it. The second answer is thirteen, where each text is
          // ten wide and two rows -- placed at eleven the second text was drawn one row past
          // the column and over the box that follows it
          const result = layoutTree(
            box(
              { 'align-items': 'flex-start', 'flex-direction': 'column' },
              box(
                { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
                hello(),
                hello(),
                box({ height: '1', width: '3' })
              ),
              box({ height: '1', 'flex-shrink': '0', width: '1' })
            ),
            { height: 3, width: 4 }
          );

          expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
            [0, 6],
            [6, 1],
          ]);
          expect(result.children[0]?.box.width).toBe(13);
          expect(tally(result, engine).collisions).toBe(0);
        });

        it('should count them in a column of five items too, in a room as wide as one box', () => {
          // a box of one between the texts instead of three, in a room three wide: the
          // second answer is again thirteen, with each text two rows, where the first has
          // them seven wide and three rows each, the second one row past the column
          const result = layoutTree(
            box(
              { 'align-items': 'flex-start', 'flex-direction': 'column' },
              box(
                { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
                hello(),
                box({ height: '1', width: '1' }),
                hello(),
                box({ height: '1', width: '3' }),
                box({ height: '1', width: '2' })
              ),
              box({ height: '1', 'flex-shrink': '0', width: '1' })
            ),
            { height: 3, width: 3 }
          );

          expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
            [0, 7],
            [7, 1],
          ]);
          expect(tally(result, engine).collisions).toBe(0);
        });

        it('should be no narrower than its answer at the room where a row squeezes it', () => {
          // the minimum a row squeezes the column to is how narrow it goes at the room, which
          // is ten: read from the answer at the wider width instead, the row squeezed it to
          // six and drew the box beside it over the column. At ten the box is squeezed to
          // nothing past the screen, which is overflow and draws over nothing
          const result = layoutTree(
            box(
              { 'align-items': 'flex-start', 'flex-direction': 'row' },
              box(
                { 'align-items': 'flex-start', 'flex-direction': 'column' },
                box({ 'flex-direction': 'column', 'flex-wrap': 'wrap' }, hello(), hello())
              ),
              box({ height: '1', width: '2' })
            ),
            { height: 7, width: 7 }
          );

          expect(result.children.map((child) => child.box.width)).toEqual([10, 0]);
          expect(tally(result, engine).collisions).toBe(0);
        });

        it('should leave a column its parent stretches as it was placed', () => {
          // a stretched column is placed at the room it was given whatever it would ask
          // for, and the line it is on is as wide as the lines it packs there: asking
          // again at the wider width is the unstretched column's rule (SIG-977). Whether
          // a stretched one should is a measure of its own -- it made 151 fewer cells collide over
          // the corpus (300 against the merged parent) -- and not this rule's to take
          const result = layoutTree(
            box(
              { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '9' },
              wrapping(),
              box({ height: '9', width: '2' })
            ),
            { height: 10, width: 1 }
          );

          // in a room one wide the column answers a wider width and then a wider one still;
          // a stretched column asked at the first of them would be five wide and not seven
          expect(result.children.map((child) => child.box.width)).toEqual([7, 2]);
        });
      });
    });

    describe('and its minimum counts them too (SIG-978)', () => {
      // the same two lines of text beside two boxes, with no height of its own: a parent
      // that has less room than it asks for squeezes it to the least it can be, which was
      // its tallest item and not the rows its texts need once the lines share the width
      const plain = () =>
        box(
          { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
          text('a b cc'),
          box({ height: '2', width: '1' }),
          box({ height: '2', width: '1' }),
          text('a b cc')
        );

      /** The column above a box that cannot shrink, on a screen `height` rows tall. */
      function squeezed(height: number, width: number, column = plain()) {
        const result = layoutTree(
          box(
            { 'flex-direction': 'column' },
            column,
            box({ height: '1', 'flex-shrink': '0', width: '9' })
          ),
          { height, width }
        );
        return { collisions: tally(result, engine).collisions, result };
      }

      it('should be as tall as the rows the texts need when the parent squeezes it to its minimum', () => {
        const { collisions, result } = squeezed(3, 7);

        // four rows and not two: the lines are 6 wide each in a room of 7, so each text is
        // given three or four and is two rows, beside a box of two. The box that cannot
        // shrink is pushed past the screen, which is overflow and draws over nothing
        expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
          [0, 4],
          [4, 1],
        ]);
        expect(collisions).toBe(0);
      });

      it('should be as short as its tallest item where the lines fit the room', () => {
        const { collisions, result } = squeezed(3, 12);

        expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
          [0, 2],
          [2, 1],
        ]);
        expect(collisions).toBe(0);
      });

      it('should hold at the height a squeeze to it asks again, where the first is not enough', () => {
        // the lines at two rows are four and share three cells to a text that is three
        // rows tall; at three rows they are two and each is two rows of text beside a box,
        // which is four. The minimum is the first height that holds what it draws
        const { result } = squeezed(2, 7);

        expect(result.children[0]?.box.height).toBe(4);
      });

      it('should count the margins of the texts on the way down, which the placement advances by', () => {
        // two rows of margin above each text: the lines are no taller for it in the sum the
        // check used, and it stopped one round in with a height that holds neither
        const { collisions, result } = squeezed(
          3,
          7,
          box(
            { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
            text('a b cc', { 'margin-top': '2' }),
            box({ height: '2', width: '1' }),
            box({ height: '2', width: '1' }),
            text('a b cc', { 'margin-top': '2' })
          )
        );

        expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
          [0, 6],
          [6, 1],
        ]);
        expect(collisions).toBe(0);
      });

      it('should be no taller than its one line, where the room it was offered breaks it into several (SIG-985)', () => {
        // a text that is five wide at its share needs four rows, over a line of three: at a
        // screen one or two rows tall the column breaks into a line to an item, and its minimum
        // was the four the texts need squeezed -- more than the three it is anywhere the room
        // lets it be one line, so a parent that cannot shrink it placed it a blank row taller
        const column = () =>
          box(
            { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
            text('lorem to b cc ddd'),
            box({ height: '1', width: '3' })
          );
        for (const height of [1, 2, 3, 24]) {
          const { collisions, result } = squeezed(height, 8, column());

          expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
            [0, 3],
            [3, 1],
          ]);
          expect(collisions).toBe(0);
        }
      });

      it('should not be held to a one line that a row measured at a width it did not keep (SIG-985)', () => {
        // a row's child is measured at a width flexing has not settled: two texts that are
        // five wide fit a line of three there and need four at the eight they are given, so the
        // one line the cap would hold the minimum to is short of the real one
        const column = box(
          { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
          text('b b lorem'),
          text('to lorem lorem a')
        );
        for (const height of [1, 2, 3, 10]) {
          const result = layoutTree(
            box(
              { 'flex-direction': 'column' },
              box({ 'flex-direction': 'row' }, column, box({ height: '1', width: '2' })),
              box({ 'flex-shrink': '0', height: '2', width: '3' })
            ),
            { height, width: 9 }
          );

          expect(result.children[0]?.box.height).toBe(4);
          expect(tally(result, engine).collisions).toBe(0);
        }
      });

      it('should not count the rows flexing could not take back as rows a text gained', () => {
        // a text that declares thirteen rows and gives back half of what it is over by
        // (`flex-shrink: 0.5`) is over the height flexing is given however its line is
        // shared: the one row of text it holds gains nothing at its share. The loop took
        // the size flexing stopped at for what the lines need and raised the minimum to
        // it, ten rows for a column whose floor is one, so a parent that had two rows to
        // give it was left with a column ten tall and the box after it pushed past the screen
        const column = box(
          { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
          text('x', { height: '13', 'flex-shrink': '0.5' }),
          box({ width: '3' })
        );
        const result = layoutTree(
          box(
            { 'flex-direction': 'column' },
            column,
            box({ height: '1', 'flex-shrink': '0', width: '9' })
          ),
          { height: 3, width: 2 }
        );

        expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
          [0, 2],
          [2, 1],
        ]);
      });

      it('should draw a text over what follows where the parent squeezes a sibling that may shrink instead', () => {
        // the limit, and the commonest of what the corpus calls worse: the column fits one line at
        // its room and is asked because a text of its own could be narrower (SIG-983), and its
        // minimum is met, so the deficit goes to the box above, which declares a `min-height` of one and gives
        // up one of its rows -- and its text draws over the column. Without the minimum
        // the deficit went to the column, whose lines drew off the bottom of the screen, where
        // nothing is. Overflow is the same overflow either way and a measure of cells two
        // leaves share counts it where it lands on something, which is why a change to a
        // minimum cannot be judged by the corpus alone (the class it is for is
        // `layout-measure.mjs --class column`)
        const result = layoutTree(
          box(
            { 'flex-direction': 'column' },
            box({ 'min-height': '1' }, text('a lorem ddd cc ddd')),
            box(
              { 'flex-direction': 'column', 'flex-wrap': 'wrap-reverse' },
              text('to cc'),
              text('ddd b')
            )
          ),
          { height: 4, width: 7 }
        );

        expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
          [0, 2],
          [2, 2],
        ]);
        expect(tally(result, engine).collisions).toBeGreaterThan(0);
      });

      it('should draw a text over what follows where a row leaves a column that fits one line only its longest word', () => {
        // the limit: what the column reports as its minimum width is its longest word, and
        // at that width the second text is three rows and no longer sits in the one line its
        // minimum height holds, so the lines it breaks into need a sixth column that the row
        // took away. The width of a column that fits is counted at the height it is given,
        // and a height that holds one line says nothing of the width the texts keep it in.
        // Before SIG-978 the minimum height was one, which broke it into lines and counted six
        const result = layoutTree(
          box(
            {},
            box(
              { 'flex-direction': 'column' },
              box(
                { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
                text('x'),
                text('to lorem lorem')
              )
            ),
            box({ width: '5', 'flex-shrink': '0' })
          ),
          { height: 2, width: 8 }
        );

        expect(result.children[0]?.box.width).toBe(5);
        expect(tally(result, engine).collisions).toBeGreaterThan(0);
      });

      it('should climb to the bound where an item that grows shares a line with a text, which is a limit', () => {
        // the limit: a line with an item that grows is flexed to exactly the height it is
        // given, so the rows its text gains at the share are over it at every height and no
        // height holds. The loop then stops at its bound, the number of items, and the
        // minimum is the floor plus however many of them there are: five zero-width boxes
        // more is five rows taller for the same overflow. Stopping where the lines stop
        // moving was tried and costs the class the minimum is for 248 of 14,612 cells
        // (`--class column`, 100 seeds) while taking 62 cells off the corpus
        const heightWith = (extra: number) => {
          const column = box(
            { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
            text('a b cc'),
            box({ height: '1', 'flex-grow': '1', width: '2' }),
            box({ height: '30', width: '3' }),
            ...Array.from({ length: extra }, () => box({ height: '30', width: '0' }))
          );
          const result = layoutTree(
            box(
              { 'flex-direction': 'column' },
              column,
              box({ height: '1', 'flex-shrink': '0', width: '9' })
            ),
            { height: 4, width: 7 }
          );
          return result.children[0]?.box.height;
        };

        expect(heightWith(5)).toBeGreaterThan(heightWith(0) as number);
      });

      describe('and a column that fits one line at its room has one too (SIG-983)', () => {
        // the same column in a room it fits: six rows are its texts' one line each and the
        // two boxes, so it breaks into nothing at six and a sibling that can give up all of
        // its height leaves it all of the screen. What squeezes it is the parent's flexing,
        // which takes back from both until they fit, and the lines it is placed in then are
        // the ones at the height it was left
        /** The column above a sibling that shrinks, on a screen `height` rows tall. */
        function beside(column: ReturnType<typeof box>, height: number, rows = 8) {
          const result = layoutTree(
            box({ 'flex-direction': 'column' }, column, box({ height: String(rows), width: '3' })),
            {
              height,
              width: 7,
            }
          );
          return { collisions: tally(result, engine).collisions, result };
        }

        it('should be as tall as the rows the texts need, where the sibling is what squeezes it', () => {
          const { collisions, result } = beside(plain(), 6);

          expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
            [0, 4],
            [4, 2],
          ]);
          expect(collisions).toBe(0);
        });

        it('should still be one line, and as tall as its items, where the screen has the room', () => {
          const { collisions, result } = beside(plain(), 14);

          expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
            [0, 6],
            [6, 8],
          ]);
          expect(collisions).toBe(0);
        });

        it('should let the grown minimum win over a max-height on the column, as a minimum does', () => {
          // a max-height of three makes the column wrap, and its texts then need four rows
          // beside the boxes: the maximum is what it is given to wrap against, and not a
          // number the rows its texts gain are held to
          for (const maxHeight of ['2', '3']) {
            const { collisions, result } = squeezed(
              3,
              7,
              box(
                { 'flex-direction': 'column', 'flex-wrap': 'wrap', 'max-height': maxHeight },
                text('a b cc'),
                box({ height: '2', width: '1' }),
                box({ height: '2', width: '1' }),
                text('a b cc')
              )
            );

            expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
              [0, 4],
              [4, 1],
            ]);
            expect(collisions).toBe(0);
          }
        });

        it('should be no taller than its one line, where what it gains narrower is more than that', () => {
          // a text that is five wide at its share needs four rows, over a line of three: the
          // grown minimum is more than the column is anywhere, and was reported as it, so a
          // column nothing squeezes was drawn a blank row taller than its items
          const column = () =>
            box(
              { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
              text('lorem to b cc ddd'),
              box({ height: '1', width: '3' })
            );
          for (const height of [24, 200]) {
            const result = layoutTree(
              box({ 'flex-direction': 'column' }, column(), box({ height: '1', width: '3' })),
              { height, width: 8 }
            );

            expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
              [0, 3],
              [3, 1],
            ]);
          }
        });

        it('should be no taller than its one line in a row, which reports it too (SIG-989)', () => {
          // the same cap, under a row parent: the row measures the column at the width flexing
          // gave it, which is a width the column may not be placed at, and the cap would then
          // place it short, and it does where the row has to shrink the column (one wider than
          // the room the row has): 92 layouts better and 28 worse than none in 600,000. Where
          // the row holds it, as here, none was worse, and without the cap the row is a blank
          // row taller. At two
          // rows this is the wrapped branch, which has no cap in a row and shows no overshoot. Two
          // texts that wrap to three rows beside a box of three
          const column = () =>
            box(
              { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
              text('lorem to b cc ddd'),
              text('ddd')
            );
          for (const height of [2, 14]) {
            const result = layoutTree(
              box(
                { 'flex-direction': 'column' },
                box({ 'flex-direction': 'row' }, column(), box({ height: '3', width: '4' })),
                box({ 'flex-shrink': '0', height: '1', width: '3' })
              ),
              { height, width: 11 }
            );

            expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
              [0, 3],
              [3, 1],
            ]);
            expect(tally(result, engine).collisions).toBe(0);
          }
        });

        describe('and so has a column of boxes that hold texts (SIG-986)', () => {
          // the monitor's cores are this shape: a text in a box of its own, which the first
          // version of SIG-983 did not ask and left squeezed and drawn over what follows
          const held = () => box({}, text('a b cc'));
          const cores = (...extra: ReturnType<typeof box>[]) =>
            box(
              { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
              held(),
              box({ height: '2', width: '1' }),
              box({ height: '2', width: '1' }),
              held(),
              ...extra
            );

          it('should be as tall as the rows the texts need, where the sibling is what squeezes it', () => {
            const { collisions, result } = beside(cores(), 6);

            expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
              [0, 4],
              [4, 2],
            ]);
            expect(collisions).toBe(0);
          });

          it('should find a text however many boxes it is in', () => {
            const deep = () => box({}, box({}, box({}, text('a b cc'))));
            const { collisions, result } = beside(
              box(
                { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
                deep(),
                box({ height: '2', width: '1' }),
                box({ height: '2', width: '1' }),
                deep()
              ),
              6
            );

            expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
              [0, 4],
              [4, 2],
            ]);
            expect(collisions).toBe(0);
          });

          it('should be asked in a row where it declares its own min-height, which is read as a floor only by a column', () => {
            // a row takes the cross minimum of its child as the larger of what the child
            // reports and what it declares, so the declaration is no reason not to report it
            for (const minHeight of ['0', '1']) {
              const result = layoutTree(
                box(
                  { 'flex-direction': 'column' },
                  box(
                    { 'flex-direction': 'row' },
                    box(
                      { 'flex-direction': 'column', 'flex-wrap': 'wrap', 'min-height': minHeight },
                      held(),
                      box({ height: '2', width: '1' }),
                      box({ height: '2', width: '1' }),
                      held()
                    )
                  ),
                  box({ height: '8', width: '3' })
                ),
                { height: 6, width: 7 }
              );

              expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
                [0, 4],
                [4, 2],
              ]);
              expect(tally(result, engine).collisions).toBe(0);
            }
          });

          it('should still be one line, and as tall as its items, where the screen has the room', () => {
            const { collisions, result } = beside(cores(), 14);

            expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
              [0, 6],
              [6, 8],
            ]);
            expect(collisions).toBe(0);
          });
        });

        describe('and so has one whose boxes are taller for being narrower with no text read for it (SIG-990)', () => {
          // the two shapes the flag of SIG-986 left out, in the cores' own column: a box that
          // wraps as a row of boxes that cannot shrink, which has the lines it breaks into
          // where a text has its rows, and a text a declared `min-width` holds below its longest
          // word. Neither says it by the content's own minimum width, which is what the flag reads
          const cores = (held: () => ReturnType<typeof box>) =>
            box(
              { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
              held(),
              box({ height: '2', width: '1' }),
              box({ height: '2', width: '1' }),
              held()
            );
          const fixed = () => box({ height: '1', 'flex-shrink': '0', width: '2' });
          const wrappingRow = () =>
            box({ 'flex-direction': 'row', 'flex-wrap': 'wrap' }, fixed(), fixed(), fixed());
          const heldBelowItsWord = () =>
            box({ 'flex-direction': 'row' }, text('abcdef', { 'min-width': '1' }));
          const beside = (column: ReturnType<typeof box>, height: number, width: number) => {
            const result = layoutTree(
              box({ 'flex-direction': 'column' }, column, box({ height: '8', width: '3' })),
              { height, width }
            );
            return { collisions: tally(result, engine).collisions, result };
          };

          it('should be as tall as the lines a wrapping row of fixed boxes breaks into', () => {
            const { collisions, result } = beside(
              cores(() => box({}, wrappingRow())),
              6,
              7
            );

            expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
              [0, 6],
              [6, 0],
            ]);
            expect(collisions).toBe(0);
          });

          it('should find the row however many boxes it is in, and where it is the item itself', () => {
            for (const held of [() => box({}, box({}, box({}, wrappingRow()))), wrappingRow]) {
              const { collisions, result } = beside(cores(held), 6, 7);

              expect(result.children[0]?.box.height).toBe(6);
              expect(collisions).toBe(0);
            }
          });

          it('should be as tall as the rows a text held below its longest word by min-width needs', () => {
            const { collisions, result } = beside(cores(heldBelowItsWord), 6, 6);

            expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
              [0, 4],
              [4, 2],
            ]);
            expect(collisions).toBe(0);
          });

          it('should still be one line, and as tall as its items, where the screen has the room', () => {
            for (const held of [wrappingRow, heldBelowItsWord]) {
              const { collisions, result } = beside(cores(held), 14, 12);

              expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
                [0, 6],
                [6, 8],
              ]);
              expect(collisions).toBe(0);
            }
          });
        });
      });

      it('should draw a text over what follows where a height between the minimum and the room packs the lines another way', () => {
        // the limit (SIG-984): what a column needs is not steady in the height it is given. At
        // four rows the lines are two and the texts two rows beside a box of two; at five the
        // first line takes a text and both boxes and shares the width with the second, so a
        // text is two rows there too and the line is six -- and the minimum is the first
        // height that holds, four, so a sibling that gives up one row of two places the
        // column at five. Raising the minimum to the last height that does not hold (the
        // packing changes only where a line takes the next item, so it is one round for
        // each) was tried: it is a minimum of six here, and over the corpus 79 layouts are
        // better and 72 worse, net 13 cells fewer colliding against 101 without it
        const result = layoutTree(
          box({ 'flex-direction': 'column' }, plain(), box({ height: '2', width: '3' })),
          { height: 6, width: 7 }
        );
        const collisions = tally(result, engine).collisions;

        expect(result.children.map((child) => [child.box.y, child.box.height])).toEqual([
          [0, 5],
          [5, 1],
        ]);
        expect(collisions).toBeGreaterThan(0);
      });
    });
  });

  it('should leave the lines to a min-width: 0 of its own, which is how a column opts in to giving them up', () => {
    expect(within(wrapped(2, { 'min-width': '0' }), 6).lefts[0]).toEqual([0, 3]);
  });
});

describe('what a wrapping column does not ask about its lines (SIG-973)', () => {
  /** A strip of three one-column boxes that counts how often its children are read, which is how often it is measured. */
  const counted = (declarations = {}, rigid = false) => {
    const item = box(
      { 'flex-direction': 'row', 'flex-shrink': '0', height: '8', ...declarations },
      ...[0, 1, 2].map(() => box({ 'flex-shrink': rigid ? '0' : '1', height: '1', width: '1' }))
    );
    const children = item.children;
    let reads = 0;
    Object.defineProperty(item, 'children', {
      get() {
        reads++;
        return children;
      },
    });
    return { item, reads: () => reads };
  };

  /** Two lines of one strip each, and the strip that was counted. */
  const lines = (counter: ReturnType<typeof counted>) => {
    const column = box(
      { 'flex-direction': 'column', 'flex-wrap': 'wrap', height: '10' },
      counter.item,
      strip({ 'flex-shrink': '0', height: '8' })
    );
    return measureSubtree(column, 20);
  };

  it('should not ask an item that declares a width how narrow it goes, which is the width it declared', () => {
    // six wide whatever the room, and a minimum of nothing: it is held at the six, which a
    // measure at its minimum would only have said again
    const declared = counted({ width: '6' });

    expect(lines(declared)).toMatchObject({ minWidth: 9, width: 9 });
    expect(declared.reads()).toBe(4);
  });

  it('should not ask an item that is already as narrow as it goes', () => {
    // three boxes that cannot shrink: its minimum is the three it was measured at, and what
    // could be asked is never wider than that
    const rigid = counted({}, true);

    expect(lines(rigid)).toMatchObject({ minWidth: 6, width: 6 });
    expect(rigid.reads()).toBe(4);
  });

  it('should still ask an item whose width answers to the room', () => {
    // boxes that can shrink make a strip that could be narrower than it is, and how much is
    // a measure and not a guess: here it answers the three it was, so nothing is saved
    const open = counted();

    expect(lines(open)).toMatchObject({ minWidth: 6, width: 6 });
    expect(open.reads()).toBe(6);
  });
});

describe('the lines a wrapping row counts are the ones at the width it is placed at (SIG-961, SIG-970)', () => {
  // three rigid boxes, three and two and five wide, in a column four wide: the five is
  // wider than the room and nothing packs beside it, but the three and the two fit a
  // line of five
  const row = (declarations = {}) =>
    box(
      { 'flex-direction': 'row', 'flex-wrap': 'wrap', ...declarations },
      box({ height: '1', 'flex-shrink': '0', width: '3' }),
      box({ height: '1', 'flex-shrink': '0', width: '2' }),
      box({ height: '1', 'flex-shrink': '0', width: '5' })
    );

  it('should count three lines at the room it was offered, and report the width it asks for', () => {
    expect(measureSubtree(row(), 4)).toMatchObject({ height: 3, minHeight: 3, width: 5 });
  });

  it('should be placed at the room where the column stretches it, which is the lines it counted', () => {
    const tree = box({ 'flex-direction': 'column' }, row());
    const kid = layoutTree(tree, { height: 10, width: 4 }).children[0];

    expect(kid?.box).toMatchObject({ height: 3, width: 4 });
    expect(kid?.children.map((child) => child.box.y)).toEqual([0, 1, 2]);
  });

  for (const align of ['flex-start', 'flex-end', 'center']) {
    it(`should count the lines at the width it asked for where the column is ${align}, which is two`, () => {
      const tree = box({ 'align-items': align, 'flex-direction': 'column' }, row());
      const kid = layoutTree(tree, { height: 10, width: 4 }).children[0];

      expect(kid?.box).toMatchObject({ height: 2, width: 5 });
      expect(kid?.children.map((child) => child.box.y)).toEqual([0, 0, 1]);
    });
  }

  it('should report the height it is placed at, so the column around it is no taller', () => {
    const tree = box({ 'align-items': 'flex-start', 'flex-direction': 'column' }, row());

    expect(measureSubtree(tree, 4)).toMatchObject({ height: 2, minHeight: 2 });
  });

  it('should count the lines at the width it asked for where its own align-self says so', () => {
    const tree = box({ 'flex-direction': 'column' }, row({ 'align-self': 'flex-start' }));
    const kid = layoutTree(tree, { height: 10, width: 4 }).children[0];

    expect(kid?.box).toMatchObject({ height: 2, width: 5 });
  });

  it('should keep the room it was offered where its own align-self stretches it', () => {
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'column' },
      row({ 'align-self': 'stretch' })
    );
    const kid = layoutTree(tree, { height: 10, width: 4 }).children[0];

    expect(kid?.box).toMatchObject({ height: 3, width: 4 });
  });

  it('should count the lines at the width an out-of-flow box asked for', () => {
    const tree = box(
      { 'flex-direction': 'column', position: 'relative' },
      row({ left: '0', position: 'absolute', top: '0' })
    );
    const kid = layoutTree(tree, { height: 10, width: 4 }).children[0];

    expect(kid?.box).toMatchObject({ height: 2, width: 5 });
    expect(kid?.children.map((child) => child.box.y)).toEqual([0, 0, 1]);
  });

  it('should keep the room two insets gave an out-of-flow box, which is the lines it counted', () => {
    const tree = box(
      { 'flex-direction': 'column', position: 'relative' },
      row({ left: '0', position: 'absolute', right: '0', top: '0' })
    );
    const kid = layoutTree(tree, { height: 10, width: 4 }).children[0];

    expect(kid?.box).toMatchObject({ height: 3, width: 4 });
  });

  it('should keep the width it reported where a wider room only widens it', () => {
    // a margin that is half the room grows with it: at four the row is twelve wide, and
    // given twelve it is sixteen, so no room settles it and the first measure stands
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'column' },
      box(
        { 'flex-direction': 'row' },
        box({ height: '1', 'flex-shrink': '0', width: '6' }),
        box({ height: '1', 'flex-shrink': '0', 'margin-left': '50%', width: '4' })
      )
    );
    const kid = layoutTree(tree, { height: 10, width: 4 }).children[0];

    expect(kid?.box.width).toBe(12);
  });

  it('should leave a width it declared alone, which the measure already laid it out at', () => {
    const tree = box(
      { 'align-items': 'flex-start', 'flex-direction': 'column' },
      row({ width: '5' })
    );
    const kid = layoutTree(tree, { height: 10, width: 4 }).children[0];

    expect(kid?.box).toMatchObject({ height: 2, width: 5 });
    expect(kid?.children.map((child) => child.box.y)).toEqual([0, 0, 1]);
  });
});

describe('a wrapping column holds each line to the room it was offered (SIG-979)', () => {
  // the room is the height measureSubtree() is given, with no parent between it and the
  // column to limit it first: a parent's own max-height would stand in front of the clamp
  // and a test of it would pass without it

  it('should be the room where the rows a text gains at its share are more than the room', () => {
    // a box three tall and a text two rows tall fill a line of five, which is the room, and the
    // box two tall is a line of its own. Three wide cannot hold both lines, so each is given a
    // share and the row the text gains brings the line to six, in a room of five
    const column = box(
      { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
      box({ height: '3', width: '1' }),
      text('a b cc'),
      box({ height: '2', width: '1' })
    );

    expect(measureSubtree(column, 3, 5)).toMatchObject({ height: 5, width: 4 });
  });

  it('should hold a line that asks for more than the room to it, and take the sum where the room is more or there is none', () => {
    const column = () =>
      box(
        { 'flex-direction': 'column', 'flex-wrap': 'wrap' },
        box({ height: '5', width: '3' }),
        box({ height: '4', width: '2' })
      );

    expect(measureSubtree(column(), 9, 3)).toMatchObject({ height: 3, width: 5 });
    expect(measureSubtree(column(), 9, 9)).toMatchObject({ height: 9, width: 3 });
    expect(measureSubtree(column(), 9)).toMatchObject({ height: 9, width: 3 });
  });
});

describe('a percentage height on the measured node resolves against the room (SIG-980)', () => {
  // the node is the root of the measure, so the room is the only block it has: it is what
  // layoutTree() resolves the root's own percentage against, and the two answers agree

  const half = (declarations = {}) =>
    box({ height: '50%', 'flex-direction': 'column', ...declarations }, text('a'), text('b'));

  it('should report the share of the room, as layoutTree() places it', () => {
    expect(measureSubtree(half(), 10, 10)).toMatchObject({ height: 5, minHeight: 2 });
    expect(layoutTree(half(), { height: 10, width: 10 }).box.height).toBe(5);
  });

  it('should round a share the way the placement does', () => {
    expect(measureSubtree(half(), 10, 5).height).toBe(3);
    expect(layoutTree(half(), { height: 5, width: 10 }).box.height).toBe(3);
  });

  it('should add the insets of a content-box node to the share', () => {
    const padded = () => half({ 'box-sizing': 'content-box', 'padding-top': '1' });

    expect(measureSubtree(padded(), 10, 10).height).toBe(6);
    expect(layoutTree(padded(), { height: 10, width: 10 }).box.height).toBe(6);
  });

  it('should be what the content asks for where there is no room to be a share of', () => {
    expect(measureSubtree(half(), 10)).toMatchObject({ height: 2, minHeight: 2 });
  });

  it('should be the content where the height is not a percentage', () => {
    expect(measureSubtree(half({ height: 'auto' }), 10, 10).height).toBe(2);
  });
});
