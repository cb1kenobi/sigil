import type { Declarations } from '../../src/style/declare.js';

/**
 * Random trees for the layout engine, and a shrinker to cut a failing one down.
 *
 * A picture test checks the cases somebody thought of. This checks the cases
 * nobody did, against `checkInvariants()` rather than against an oracle -- there
 * is no second flexbox implementation here to disagree with, so what is asserted
 * is what a layout has to keep whatever it was asked for: no negative boxes,
 * children inside their parent, siblings clear of each other, and a child's box
 * filling the hole its parent reserved for it.
 *
 * This lives beside the tests rather than inside one so that a triage script can
 * drive the same generator the suite does. `graph-stress.test.ts` is the same
 * idea for the reactive graph. `scripts/layout-measure.mjs` is that script, and
 * it reads this file with node's own type stripping, so it carries **type-only**
 * imports: a runtime one of a `.js` specifier would not resolve there.
 */

/** The sizes every generated tree is laid out at, degenerate ones included. */
export const CORPUS_SIZES: [number, number][] = [
  [0, 0],
  [1, 1],
  [3, 2],
  [7, 4],
  [13, 6],
  [40, 12],
  [80, 24],
];

/** The shape of tree the suite and the sweeps draw. */
export const CORPUS_SHAPE: Options = { breadth: 4, depth: 3, relative: true };

/** A seeded generator, so a failure names a seed that reproduces it. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    // xorshift32, as in the signals stress tests
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0x1_0000_0000;
  };
}

/**
 * A tree as plain data.
 *
 * The generator produces these rather than `LayoutNode`s so that a failing tree
 * can be printed, shrunk, and pasted back into a test. A `Style` is fifty-odd
 * resolved properties and says nothing about what was declared; these are the
 * declarations, which is what a regression test wants to be written in.
 */
export interface Spec {
  children: Spec[];
  declarations: Declarations;
  /** Text content, for a leaf that measures rather than placing children. */
  text?: string;
}

const DIRECTIONS = ['row', 'row-reverse', 'column', 'column-reverse'];
const WRAPS = ['nowrap', 'wrap', 'wrap-reverse'];
const JUSTIFY = [
  'flex-start',
  'flex-end',
  'center',
  'space-between',
  'space-around',
  'space-evenly',
];
const ALIGN_ITEMS = ['flex-start', 'flex-end', 'center', 'stretch'];
const ALIGN_SELF = ['auto', 'flex-start', 'flex-end', 'center', 'stretch'];
const ALIGN_CONTENT = [
  'flex-start',
  'flex-end',
  'center',
  'stretch',
  'space-between',
  'space-around',
];
const SIZES = ['0', '1', '2', '3', '5', '8', '13'];
const PERCENTS = ['10%', '25%', '33%', '50%', '75%', '100%'];
const COUNTS = ['0', '1', '2'];
const FACTORS = ['0', '0.25', '0.5', '1', '2', '3'];
/**
 * Words with something in them a cell grid has an opinion about: a wide cluster
 * is two columns, a combining mark is none, and the longest word is the
 * automatic minimum that stops an item shrinking.
 */
const WORDS = ['a', 'to', 'the', 'lorem', 'ipsum', 'dolor', '漢字', 'éte', 'x'.repeat(12)];

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)];
}

function chance(random: () => number, probability: number): boolean {
  return random() < probability;
}

/** A length, drawn from the three kinds the engine reads differently. */
function length(random: () => number): string {
  return chance(random, 0.7) ? pick(random, SIZES) : pick(random, PERCENTS);
}

/** What a node says about itself as an item in its parent's line. */
function itemDeclarations(random: () => number, opts: Options): Declarations {
  const out: Declarations = {};

  if (chance(random, 0.35)) {
    out.width = length(random);
  }
  if (chance(random, 0.35)) {
    out.height = length(random);
  }
  if (chance(random, 0.2)) {
    out['min-width'] = length(random);
  }
  if (chance(random, 0.2)) {
    out['min-height'] = length(random);
  }
  if (chance(random, 0.2)) {
    out['max-width'] = length(random);
  }
  if (chance(random, 0.2)) {
    out['max-height'] = length(random);
  }
  if (chance(random, 0.4)) {
    out['flex-grow'] = pick(random, FACTORS);
  }
  if (chance(random, 0.3)) {
    out['flex-shrink'] = pick(random, FACTORS);
  }
  if (chance(random, 0.2)) {
    out['flex-basis'] = length(random);
  }
  if (chance(random, 0.25)) {
    out['align-self'] = pick(random, ALIGN_SELF);
  }
  if (chance(random, 0.15)) {
    out.order = pick(random, ['-1', '0', '1', '2']);
  }

  for (const edge of ['top', 'right', 'bottom', 'left']) {
    if (chance(random, 0.15)) {
      out[`margin-${edge}`] = chance(random, 0.2)
        ? 'auto'
        : chance(random, 0.8)
          ? pick(random, COUNTS)
          : pick(random, PERCENTS);
    }
  }

  if (opts.relative && chance(random, 0.15)) {
    // `absolute` and `fixed` are placed against a containing block rather than
    // among their siblings, which is what `unplaced()` excuses -- they are in
    // the corpus because the arithmetic that places them is new, not because
    // the invariants can say much about where they land
    out.position = pick(random, ['relative', 'relative', 'absolute', 'fixed']);
    for (const edge of ['top', 'right', 'bottom', 'left']) {
      if (chance(random, 0.4)) {
        out[edge] = pick(random, ['0', '1', '2', '-1', '25%']);
      }
    }
  }

  if (chance(random, 0.1)) {
    out['z-index'] = pick(random, ['-1', '0', '1', '2']);
  }

  return out;
}

/** What a node says about the line it lays its own children out on. */
function containerDeclarations(random: () => number): Declarations {
  const out: Declarations = {};

  if (chance(random, 0.8)) {
    out['flex-direction'] = pick(random, DIRECTIONS);
  }
  if (chance(random, 0.5)) {
    out['flex-wrap'] = pick(random, WRAPS);
  }
  if (chance(random, 0.5)) {
    out['justify-content'] = pick(random, JUSTIFY);
  }
  if (chance(random, 0.4)) {
    out['align-items'] = pick(random, ALIGN_ITEMS);
  }
  if (chance(random, 0.3)) {
    out['align-content'] = pick(random, ALIGN_CONTENT);
  }
  if (chance(random, 0.3)) {
    out.gap = pick(random, COUNTS);
  }
  if (chance(random, 0.25)) {
    out.padding = pick(random, COUNTS);
  }
  if (chance(random, 0.2)) {
    out.border = 'single';
  }
  if (chance(random, 0.2)) {
    out['box-sizing'] = 'content-box';
  }
  if (chance(random, 0.15)) {
    out.overflow = pick(random, ['hidden', 'scroll', 'auto']);
  }

  return out;
}

/**
 * What a node declares, drawn on its own: how it sits in its parent's line, and how it lays its
 * own children out. For a style *edit*, which has to put a new declaration on a node that is
 * already in a tree (SIG-771) -- `generate()` draws a whole tree and a changed style is one node.
 *
 * @param random - The seeded source.
 * @param opts - How wild.
 * @param container - Whether to include what a container declares.
 * @returns The declarations.
 */
export function randomDeclarations(
  random: () => number,
  opts: Options,
  container: boolean
): Declarations {
  return { ...(container ? containerDeclarations(random) : {}), ...itemDeclarations(random, opts) };
}

/** Words for a text edit: the same ones a generated text is made of. */
export function randomText(random: () => number): string {
  return Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(random, WORDS)).join(' ');
}

export interface Options {
  /** The most children a node may have. */
  breadth: number;
  /** How many levels below the root the generator may go. */
  depth: number;
  /**
   * Whether to declare `position: relative`.
   *
   * An offset box is excused containment and overlap by design, so switching
   * this off is how a run asks for trees where every box is still checked.
   */
  relative: boolean;
}

/**
 * A random tree.
 *
 * @param random - The seeded source.
 * @param opts - How big and how wild.
 * @returns The tree, as data.
 */
export function generate(random: () => number, opts: Options): Spec {
  const node = (depth: number, root: boolean): Spec => {
    // a leaf is a box or a text; text is what makes measurement part of the
    // space, and an empty box is what makes a zero-size one part of it
    if (depth <= 0) {
      const leaf: Spec = { children: [], declarations: itemDeclarations(random, opts) };
      if (chance(random, 0.45)) {
        leaf.text = Array.from({ length: 1 + Math.floor(random() * 4) }, () =>
          pick(random, WORDS)
        ).join(' ');
        if (chance(random, 0.2)) {
          leaf.declarations['white-space'] = pick(random, ['normal', 'nowrap']);
        }
      }
      return leaf;
    }

    const count = 1 + Math.floor(random() * opts.breadth);
    return {
      children: Array.from({ length: count }, () => node(depth - 1, false)),
      declarations: {
        ...containerDeclarations(random),
        ...(root ? {} : itemDeclarations(random, opts)),
      },
    };
  };

  return node(opts.depth, true);
}

/**
 * The words of a text in the wrapping-column class: short ones, so that a column a few cells
 * wide wraps its texts onto two and three lines and not each onto one unbroken word.
 */
const COLUMN_WORDS = ['a', 'b', 'cc', 'ddd', 'to', 'lorem'];

/** A text in a wrapping column, with the declarations that change how it is measured or placed. */
function columnText(random: () => number): Spec {
  const declarations: Declarations = {};
  if (chance(random, 0.15)) {
    declarations['margin-top'] = pick(random, ['1', '2']);
  }
  if (chance(random, 0.1)) {
    declarations['margin-left'] = '1';
  }
  if (chance(random, 0.1)) {
    declarations['flex-grow'] = '1';
  }
  if (chance(random, 0.15)) {
    declarations['flex-shrink'] = '0';
  }
  if (chance(random, 0.1)) {
    declarations.width = pick(random, ['2', '4', '50%']);
  }
  if (chance(random, 0.1)) {
    declarations['max-width'] = pick(random, ['2', '3', '5']);
  }
  if (chance(random, 0.1)) {
    declarations['min-height'] = pick(random, ['1', '2', '3']);
  }
  if (chance(random, 0.08)) {
    declarations['max-height'] = pick(random, ['1', '2']);
  }
  if (chance(random, 0.08)) {
    declarations['flex-basis'] = pick(random, ['0', '1', '3']);
  }
  if (chance(random, 0.08)) {
    declarations['align-self'] = pick(random, ['flex-start', 'center', 'flex-end', 'stretch']);
  }
  if (chance(random, 0.05)) {
    declarations.order = pick(random, ['-1', '1']);
  }
  const words = 1 + Math.floor(random() * 5);
  return {
    children: [],
    declarations,
    text: Array.from({ length: words }, () => pick(random, COLUMN_WORDS)).join(' '),
  };
}

/** A box with a size of its own, which is what a column of texts sits among. */
function columnBox(random: () => number): Spec {
  const declarations: Declarations = {
    height: pick(random, ['1', '2', '3']),
    width: pick(random, ['1', '2', '3']),
  };
  if (chance(random, 0.2)) {
    declarations['flex-shrink'] = '0';
  }
  if (chance(random, 0.1)) {
    delete declarations.height;
  }
  return { children: [], declarations };
}

/** The wrapping column itself: texts and boxes in a column that wraps. */
function wrappingColumn(random: () => number): Spec {
  const declarations: Declarations = {
    'flex-direction': pick(random, ['column', 'column', 'column-reverse']),
    'flex-wrap': pick(random, ['wrap', 'wrap', 'wrap-reverse']),
  };
  if (chance(random, 0.3)) {
    declarations['align-items'] = pick(random, ALIGN_ITEMS);
  }
  if (chance(random, 0.15)) {
    declarations.gap = '1';
  }
  if (chance(random, 0.1)) {
    declarations.padding = '1';
  }
  if (chance(random, 0.1)) {
    declarations.border = 'single';
  }
  if (chance(random, 0.15)) {
    declarations['flex-shrink'] = pick(random, ['0', '2', '0.5']);
  }
  if (chance(random, 0.1)) {
    declarations['max-height'] = pick(random, ['2', '3', '5']);
  }
  if (chance(random, 0.1)) {
    declarations['min-height'] = pick(random, ['0', '1', '3']);
  }
  if (chance(random, 0.1)) {
    declarations['flex-basis'] = pick(random, ['0', '2', '4', 'auto']);
  }
  if (chance(random, 0.1)) {
    declarations['flex-grow'] = '1';
  }
  if (chance(random, 0.08)) {
    declarations.width = pick(random, ['3', '5', '50%']);
  }
  if (chance(random, 0.08)) {
    declarations['align-self'] = pick(random, ['flex-start', 'center']);
  }
  if (chance(random, 0.05)) {
    declarations['align-content'] = pick(random, [
      'flex-start',
      'center',
      'space-between',
      'stretch',
    ]);
  }
  const count = 2 + Math.floor(random() * 4);
  const children = Array.from({ length: count }, () =>
    chance(random, 0.7)
      ? columnText(random)
      : chance(random, 0.85)
        ? columnBox(random)
        : { children: [columnText(random)], declarations: {} }
  );
  return { children, declarations };
}

/**
 * A tree of a wrapping column of texts among siblings, most of which can shrink.
 *
 * The shape SIG-983 changed and `generate()` all but never draws: a `flex-wrap` column
 * whose children are mostly texts, so that its height depends on the width it wraps at,
 * in a parent that may be too short for it, beside boxes that can give up cells.
 * `generate()` draws all three together in so few of its 140,000 layouts that a change to
 * a wrapping column's minimum moved five of them, and an earlier reading of it was mostly
 * one degenerate tree. This draws them together in every tree.
 *
 * The root is mostly a column, and holds two or three children: one wrapping column (now
 * and then a level down, in a box that is a column or a row), and for each of the others a
 * plain box of a size of its own, a third of which do not shrink, or now and then a second
 * wrapping column.
 *
 * It is narrow by design, which is why it is a function of its own and not a second shape
 * for `generate()`: it is read **beside** the corpus and never in place of it.
 *
 * @param random - The seeded source.
 * @returns The tree, as data.
 */
export function generateColumn(random: () => number): Spec {
  const declarations: Declarations = {
    'flex-direction': pick(random, ['column', 'column', 'column', 'column-reverse', 'row']),
  };
  if (chance(random, 0.1)) {
    declarations['align-items'] = pick(random, ['flex-start', 'center']);
  }
  if (chance(random, 0.1)) {
    declarations.gap = '1';
  }
  const count = 2 + Math.floor(random() * 2);
  const column = Math.floor(random() * count);
  const children: Spec[] = [];
  for (let index = 0; index < count; index++) {
    if (index === column) {
      children.push(
        chance(random, 0.15)
          ? {
              children: [wrappingColumn(random)],
              declarations: chance(random, 0.5) ? {} : { 'flex-direction': 'row' },
            }
          : wrappingColumn(random)
      );
    } else if (chance(random, 0.15)) {
      children.push(wrappingColumn(random));
    } else {
      const sibling: Declarations = {
        height: pick(random, ['1', '2', '3', '5', '8']),
        width: pick(random, ['1', '3', '5']),
      };
      if (chance(random, 0.35)) {
        sibling['flex-shrink'] = '0';
      }
      children.push({ children: [], declarations: sibling });
    }
  }
  return { children, declarations };
}

/**
 * The classes of tree a sweep can draw, by name.
 *
 * `corpus` is `generate()` at `CORPUS_SHAPE`, which is every tree the figures in
 * `src/layout/AGENTS.md` were taken over, and it is the default: a seed draws what it
 * always drew. `column` is `generateColumn()`, a class of its own and not a mixture, so
 * that the two are reported apart and neither moves the other's figures.
 */
export const TREE_CLASSES: Record<string, (random: () => number) => Spec> = {
  column: generateColumn,
  corpus: (random) => generate(random, CORPUS_SHAPE),
};

/** Every node in a tree, as the path of child indices that reaches it. */
function paths(spec: Spec, prefix: number[] = []): number[][] {
  const out: number[][] = [prefix];
  for (const [index, child] of spec.children.entries()) {
    out.push(...paths(child, [...prefix, index]));
  }
  return out;
}

/** A copy of `spec` with `fn` applied to the node at `path`. */
function replace(
  spec: Spec,
  path: number[],
  fn: (node: Spec) => Spec | undefined
): Spec | undefined {
  if (path.length === 0) {
    return fn(spec);
  }
  const [index, ...rest] = path;
  const child = replace(spec.children[index], rest, fn);
  const children = [...spec.children];
  if (child === undefined) {
    children.splice(index, 1);
  } else {
    children[index] = child;
  }
  return { ...spec, children };
}

/**
 * Cuts a failing tree down to the smallest one that still fails.
 *
 * A generated tree is forty nodes carrying two hundred declarations, of which
 * three matter. Reporting the whole of it is reporting noise, and the reader
 * then does this by hand.
 *
 * Greedy and repeated to a fixed point: every candidate is strictly smaller, so
 * this ends. Each candidate is re-checked with the same predicate that failed,
 * which is what keeps the result a real repro rather than a guess at one.
 *
 * @param spec - The tree that failed.
 * @param fails - Whether a tree still fails. Called many times, so it should
 * lay out and check and nothing else.
 * @returns The smallest failing tree found.
 */
export function shrink(spec: Spec, fails: (candidate: Spec) => boolean): Spec {
  let best = spec;

  for (let pass = 0; pass < 50; pass++) {
    let improved = false;

    for (const path of paths(best)) {
      // a whole subtree, which is the cut that shrinks a tree fastest
      if (path.length > 0) {
        const without = replace(best, path, () => undefined);
        if (without && fails(without)) {
          best = without;
          improved = true;
          break;
        }
      }

      const node = path.reduce((current, index) => current.children[index], best);

      // this node's children, which keeps the node and drops its subtree
      if (node.children.length > 0) {
        const flattened = replace(best, path, (target) => ({ ...target, children: [] }));
        if (flattened && fails(flattened)) {
          best = flattened;
          improved = true;
          break;
        }
      }

      // one declaration at a time, which is what says which one matters
      for (const key of Object.keys(node.declarations)) {
        const dropped = replace(best, path, (target) => {
          const declarations = { ...target.declarations };
          delete declarations[key];
          return { ...target, declarations };
        });
        if (dropped && fails(dropped)) {
          best = dropped;
          improved = true;
          break;
        }
      }
      if (improved) {
        break;
      }

      // the text, which is a leaf's whole measurement
      if (node.text !== undefined && node.text !== 'x') {
        const shorter = replace(best, path, (target) => ({ ...target, text: 'x' }));
        if (shorter && fails(shorter)) {
          best = shorter;
          improved = true;
          break;
        }
      }
    }

    if (!improved) {
      break;
    }
  }

  return best;
}

/**
 * A tree written as the `box()` and `text()` calls that build it, so a failure
 * prints something that can be pasted into `layout.test.ts` as a regression
 * test.
 *
 * @param spec - The tree.
 * @param indent - How far in to start.
 * @returns The source.
 */
export function source(spec: Spec, indent = ''): string {
  const declarations = Object.entries(spec.declarations)
    .map(([key, value]) => `${/^[a-z]+$/.test(key) ? key : `'${key}'`}: '${value}'`)
    .join(', ');
  const braces = declarations ? `{ ${declarations} }` : '{}';

  if (spec.text !== undefined) {
    return `${indent}text('${spec.text}', ${braces})`;
  }
  if (spec.children.length === 0) {
    return `${indent}box(${braces})`;
  }

  const children = spec.children.map((child) => source(child, `${indent}\t`)).join(',\n');
  return `${indent}box(${braces},\n${children}\n${indent})`;
}
