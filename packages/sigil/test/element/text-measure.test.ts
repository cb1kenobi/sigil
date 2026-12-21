import {
  arrange,
  box,
  createTree,
  type Element,
  type ElementProps,
  type Marks,
  resolveStyles,
  text,
} from '../../src/element/index.js';
import { stringWidth } from '../../src/width/index.js';
import { words } from '../../src/wrap/breaks.js';
import { wrap } from '../../src/wrap/index.js';
import { describe, expect, it } from 'vitest';

/**
 * How a text is measured and wrapped, and when editing one is a layout (SIG-1338).
 *
 * Three shortcuts sit in front of `wrap()`: a text that fits and has nothing to
 * break is returned as itself, a line that fit at one width is the answer at every
 * width above it, and an edit that leaves every measurement a layout took where it
 * was is a paint. Each is held to the general path rather than to a figure: the
 * reference here is the algorithm they replaced, written out again, over a corpus of
 * what `wrap()` has a rule about.
 */

/** The texts the corpus is made of: each one a rule `wrap()` keeps. */
const TEXTS = [
  'Step 1',
  'Step 1000',
  'a',
  'one two three four five six seven eight nine ten',
  '  indented',
  '    }',
  '\te',
  '  ab',
  '\u3000ab cd',
  '\u00AD    \u00E9',
  'trailing  ',
  'two  spaces',
  ' ',
  '   ',
  '',
  'line one\nline two',
  'ends with newline\n',
  '\nstarts with newline',
  'tab\there',
  'a\tb',
  'cr\r\nlf',
  'a very long unbreakable-word-that-does-not-fit-anywhere-reasonable end',
  '日本語のテキスト',
  'mixed 日本語 and words',
  '👨\u200D👩\u200D👧\u200D👦 family',
  '🙂 smile',
  'é combining',
  'a ́b',
  'a\u00A0b non-breaking',
  'a\u200Bb zero width',
  '⠋',
  '████░░░░░░',
  'Download',
  '50%',
  'esc \u001b[31mred\u001b[39m seq',
  'bell \u0007 and nul \u0000',
  '✔ Done after 1000 steps',
];

/** Every width worth asking: none, one, the ends of a word, a screen, more than any line, and not numbers. */
const WIDTHS = [0, 1, 2, 3, 5, 6, 8, 9, 10, 13, 40, 80, 1000, Infinity, Number.NaN, -3, 7.5];

/** What the element layer decided before these shortcuts: a text, wrapped and measured. */
function reference(content: string, width: number, normal = true) {
  const lines = !normal || width <= 0 ? content.split('\n') : wrap(content, { width }).split('\n');
  const widths = lines.map((line) => stringWidth(line));
  const widest = Math.max(0, ...widths);
  let longest = 0;
  for (const word of words(content)) {
    longest = Math.max(longest, stringWidth(word));
  }
  return {
    lines,
    measurement: {
      height: lines.length,
      minHeight: lines.length,
      minWidth: normal ? longest : widest,
      width: widest,
    },
    widths,
  };
}

/** A text whose style has been resolved, so its measure reads the style it was given. */
function resolved(value: string, props: ElementProps = {}): Element {
  const el = text(value, props);
  resolveStyles(el);
  return el;
}

/** What control characters a text draws as, which is what it is wrapped as. */
function drawn(value: string): string {
  return resolved(value).displayText;
}

/** A small seeded shuffle, so the order widths are asked in is not the order they are listed in. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  let state = seed;
  const random = (): number => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

describe('a text that opens with blanks', () => {
  it('should keep its indent at a wide width after a narrow one dropped it', () => {
    // `wrap()` drops the blanks that open a line it had to break before, so one line at a
    // narrow width is not the one line at a wide width
    const el = resolved('  ab');
    expect(el.wrapped(2).lines).toEqual(['ab']);
    expect(el.wrapped(10).lines).toEqual(['  ab']);
    expect(el.wrapped(10).measurement.width).toBe(4);
  });

  it('should lay out as a fresh text does after the width it was given grew', () => {
    const place = (widths: number[]) => {
      const el = resolved('    }');
      const root = box({ 'flex-direction': 'column', width: 3 }, text('if (x) {'), el);
      resolveStyles(root);
      for (const width of widths) {
        arrange(root, { height: 10, width });
      }
      return el.wrapped(el.box?.width ?? 0).lines;
    };
    expect(place([3, 40])).toEqual(place([40]));
  });

  it('should be a layout when an edit changes what a wider width draws', () => {
    // the same at 1 and at 80 as far as the first word goes, but a tab opens the line
    const { el, tree } = laidOut('e', [1, 80]);
    el.setText(`\te`);
    expect(marked(tree).layout).toBe(true);
  });
});

describe('a text wrapped at a width', () => {
  const orders: [string, number[]][] = [
    ['ascending', [...WIDTHS].sort((a, b) => a - b)],
    ['descending', [...WIDTHS].sort((a, b) => b - a)],
    ['listed', WIDTHS],
    ['shuffled', shuffled(WIDTHS, 7)],
    ['shuffled again', shuffled(WIDTHS, 99)],
  ];

  for (const [name, order] of orders) {
    it(`should come to what wrap() says at every width, asked ${name}`, () => {
      for (const value of TEXTS) {
        const el = resolved(value);
        const content = drawn(value);
        for (const width of order) {
          // the question is the width a layout offers, and a text keys on the whole
          // numbers it is given; a fraction or a NaN is asked as it comes
          expect(el.wrapped(width), `${JSON.stringify(value)} at ${width}`).toEqual(
            reference(content, width)
          );
        }
      }
    });
  }

  it('should come to what the text says, not what an earlier text said at a narrower width', () => {
    // a one-line answer is reused for every wider width, and an edit takes it away
    const el = resolved('Step 1');
    expect(el.wrapped(10).lines).toEqual(['Step 1']);
    expect(el.wrapped(40).lines).toEqual(['Step 1']);
    el.setText('Step 1 and a good deal more than it was');
    expect(el.wrapped(40).lines).toEqual(['Step 1 and a good deal more than it was']);
    expect(el.wrapped(10).lines).toEqual(['Step 1 and', 'a good', 'deal more', 'than it', 'was']);
  });

  it('should still wrap a one-line text at a width narrower than the line was measured at', () => {
    const el = resolved('Step 1000');
    expect(el.wrapped(80).lines).toEqual(['Step 1000']);
    expect(el.wrapped(6).lines).toEqual(['Step', '1000']);
    expect(el.wrapped(9).lines).toEqual(['Step 1000']);
    expect(el.wrapped(8).lines).toEqual(['Step', '1000']);
  });

  it('should keep a nowrap text as it is at any width', () => {
    for (const value of TEXTS) {
      const el = resolved(value, { 'white-space': 'nowrap' });
      const content = drawn(value);
      for (const width of shuffled(WIDTHS, 3)) {
        expect(el.wrapped(width), `${JSON.stringify(value)} at ${width}`).toEqual(
          reference(content, width, false)
        );
      }
    }
  });

  it('should treat a text-transform as part of what is wrapped', () => {
    const el = resolved('step one', { 'text-transform': 'uppercase' });
    expect(el.wrapped(80).lines).toEqual(['STEP ONE']);
    expect(el.wrapped(4).lines).toEqual(['STEP', 'ONE']);
  });
});

/** What a frame would be told about, which is what an edit marks. */
function marked(tree: ReturnType<typeof createTree>): { layout: boolean; paint: boolean } {
  const taken = tree.take();
  return { layout: taken.layout.size > 0, paint: taken.paint.size > 0 };
}

/** A laid-out text in a tree: asked the widths a layout asks, and its marks drained. */
function laidOut(value: string, widths: number[] = [80, 8, 6]) {
  const el = resolved(value);
  const root = box({}, el);
  const tree = createTree(root);
  for (const width of widths) {
    el.wrapped(width);
  }
  tree.take();
  return { el, tree };
}

describe('editing a text', () => {
  it('should be a paint where every width a layout asked about measures as it did', () => {
    const { el, tree } = laidOut('Step 123');
    el.setText('Step 124');
    expect(marked(tree)).toEqual({ layout: false, paint: true });
    // and what it holds now is what a text of that content would say
    expect(el.wrapped(80).lines).toEqual(['Step 124']);
  });

  it('should be a layout where a width answers a different size', () => {
    const { el, tree } = laidOut('Step 99');
    el.setText('Step 100');
    expect(marked(tree)).toEqual({ layout: true, paint: false });
  });

  it('should be a layout where the text wraps differently at a width it was asked', () => {
    // as wide as eight, so a width of eight holds both and a width of six holds neither on
    // one line -- but a different split, which is the same height and a different widest line
    const { el, tree } = laidOut('ab cdef', [6]);
    el.setText('abc def');
    expect(marked(tree).layout).toBe(true);
  });

  it('should be a paint where the longest word is what it was, and a layout where it moved', () => {
    const same = laidOut('aaaa bb', [20]);
    same.el.setText('aa bbbb');
    expect(marked(same.tree)).toEqual({ layout: false, paint: true });
    const moved = laidOut('aaaaa b', [20]);
    moved.el.setText('aa bbbb');
    expect(marked(moved.tree).layout).toBe(true);
  });

  it('should be a layout for a text nothing has measured', () => {
    const el = resolved('Step 1');
    const tree = createTree(box({}, el));
    tree.take();
    el.setText('Step 2');
    expect(marked(tree)).toEqual({ layout: true, paint: false });
  });

  it('should be a layout for a text whose measurements were dropped and not taken again', () => {
    // nothing is held for it to compare against, which is a text nothing has measured
    const { el, tree } = laidOut('Step 123');
    el.invalidateMeasure();
    tree.take();
    el.setText('Step 124');
    expect(marked(tree).layout).toBe(true);
  });

  it('should be a layout where the style has moved on since it was measured', () => {
    const { el, tree } = laidOut('Step 123');
    el.setProp('text-transform', 'uppercase');
    resolveStyles(el);
    tree.take();
    el.setText('Step 124');
    expect(marked(tree).layout).toBe(true);
  });

  it('should be a layout when a layout hook was put on an element already placed', () => {
    // the next layout owes that hook a call, and an edit that lays nothing out would not
    // give it one
    const placed = (hook: 'after' | 'before') => {
      const el = resolved('Step 123');
      const target = box({ height: 1, width: 4 });
      const root = box({ 'flex-direction': 'column', width: 20 }, el, target);
      const tree = createTree(root);
      if (hook === 'before') {
        target.onLayout = () => false;
      }
      arrange(root, { height: 5, width: 20 });
      if (hook === 'after') {
        target.onLayout = () => false;
      }
      tree.take();
      el.setText('Step 124');
      return marked(tree);
    };
    expect(placed('after')).toEqual({ layout: true, paint: false });
    // a hook the layout found is not owed anything the layout did not already give it
    expect(placed('before')).toEqual({ layout: false, paint: true });
  });

  it('should be a layout past the widths it will work out again', () => {
    // a text in a pane being dragged has been asked about a great many widths, and
    // the edit would work every one of them out again
    const { el, tree } = laidOut('Step 123', [80, 70, 60, 50, 40, 30, 20, 10, 9]);
    el.setText('Step 124');
    expect(marked(tree).layout).toBe(true);
  });

  it('should hold what every edit in a row came to, so that a chain of equal edits is as equal as one', () => {
    const { el, tree } = laidOut('Step 100');
    for (const next of ['Step 101', 'Step 102', 'Step 103']) {
      el.setText(next);
    }
    expect(marked(tree)).toEqual({ layout: false, paint: true });
    expect(el.wrapped(80).lines).toEqual(['Step 103']);
    expect(el.wrapped(6).lines).toEqual(['Step', '103']);
  });
});

describe('taking the marks of a tree nothing marked (SIG-1338)', () => {
  it('should hand back the same empty answer each time, and refuse a write to it', () => {
    const tree = createTree(box({}, text('a')));
    tree.take();
    const idle = tree.take();
    expect(tree.take()).toBe(idle);
    // and the object itself, whose fields are what a caller would swap
    expect(() => {
      idle.layout = new Set();
    }).toThrow(TypeError);
    for (const set of Object.values(idle)) {
      expect(set.size).toBe(0);
      expect(() => set.add(tree.root)).toThrow(TypeError);
    }
  });

  it('should hand back a mark of any one kind, which is not an idle tree', () => {
    const kinds = Object.keys(createTree(box({})).take()) as (keyof Marks)[];
    expect(kinds).toHaveLength(8);
    for (const kind of kinds) {
      const el = resolved('a');
      const tree = createTree(box({}, el));
      tree.take();
      // the way the element layer says it, which the interface a caller has does not
      (tree as unknown as { record(kind: keyof Marks, element: Element): void }).record(kind, el);
      const taken = tree.take();
      expect(taken[kind].has(el), kind).toBe(true);
    }
  });

  it('should still hand back what was marked, once, and then an empty answer', () => {
    const el = resolved('a');
    const tree = createTree(box({}, el));
    tree.take();
    el.setText('b');
    expect(tree.take().layout.size).toBe(1);
    expect(tree.take().layout.size).toBe(0);
    // and a mark made after the shared answer was handed out is recorded
    el.setText('cc');
    expect(tree.take().layout.size).toBe(1);
  });
});
