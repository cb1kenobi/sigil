import { CORPUS_SHAPE, generate, rng, TREE_CLASSES, type Spec } from './random.js';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

/**
 * The classes of tree `scripts/layout-measure.mjs --class` draws (SIG-987).
 *
 * Every figure in `src/layout/AGENTS.md` was taken over the corpus's trees, so what a seed
 * draws is pinned here rather than left to whoever next edits `random.ts`; and the new
 * class is asserted to build the shape it exists for, at a density the corpus does not
 * have, because a generator that stopped building it would sweep to zero differences and
 * read as a change that does nothing.
 */

const direction = (spec: Spec) => spec.declarations['flex-direction'] ?? '';

/** A column that wraps and holds two texts or more, which is what SIG-983 measures. */
const wrappingColumn = (spec: Spec) =>
  direction(spec).startsWith('column') &&
  (spec.declarations['flex-wrap'] ?? '').startsWith('wrap') &&
  spec.children.filter((child) => child.text !== undefined).length >= 2;

/** Whether a tree has one inside a column, beside a sibling that is not held at its size. */
const among = (spec: Spec): boolean =>
  (direction(spec).startsWith('column') &&
    spec.children.some(
      (child) =>
        wrappingColumn(child) &&
        spec.children.some((other) => other !== child && other.declarations['flex-shrink'] !== '0')
    )) ||
  spec.children.some(among);

function share(draw: (random: () => number) => Spec, trees: number): number {
  const random = rng(7);
  let found = 0;
  for (let tree = 0; tree < trees; tree++) {
    found += among(draw(random)) ? 1 : 0;
  }
  return found / trees;
}

const digest = (draw: (random: () => number) => Spec) => {
  const hash = createHash('sha256');
  for (const seed of [1, 2, 3, 200]) {
    const random = rng(seed);
    for (let tree = 0; tree < 100; tree++) {
      hash.update(JSON.stringify(draw(random)));
    }
  }
  return hash.digest('hex');
};

describe('the tree classes of the layout sweeps (SIG-987)', () => {
  it('should draw the corpus class exactly as the fuzzer always has', () => {
    // taken over `generate()` before the class existed: a change to it moves every seed of
    // every figure recorded in `src/layout/AGENTS.md`, and is made on purpose or not at all
    expect(digest((random) => generate(random, CORPUS_SHAPE))).toBe(
      '4254ecee6c3afcf1854b596d79f2c5dd5e6ade4ec5d5581261a7362de66d16e9'
    );
    expect(digest(TREE_CLASSES.corpus)).toBe(digest((random) => generate(random, CORPUS_SHAPE)));
  });

  it('should draw the column class as the figures recorded for it were taken', () => {
    // the figures under "A class of tree beside the corpus" in `src/layout/AGENTS.md` are over
    // these trees: a change to `generateColumn()` makes them unreproducible, so it is made on
    // purpose, with the figures taken again and this hash with them
    expect(digest(TREE_CLASSES.column)).toBe(
      'd4c3ca333b80687b57bb8bddb2c33388c7e8fbf8d3592181d056304a61744d51'
    );
  });

  it('should draw the same column trees from the same seed, and other ones from another', () => {
    const draw = (seed: number) => {
      const random = rng(seed);
      return JSON.stringify(Array.from({ length: 5 }, () => TREE_CLASSES.column(random)));
    };

    expect(draw(1)).toBe(draw(1));
    expect(draw(1)).not.toBe(draw(2));
  });

  it('should build a wrapping column beside a sibling that shrinks in many column trees and few corpus ones', () => {
    const column = share(TREE_CLASSES.column, 2000);
    const corpus = share(TREE_CLASSES.corpus, 2000);

    expect(column).toBeGreaterThan(0.4);
    expect(corpus).toBeLessThan(0.15);
  });
});
