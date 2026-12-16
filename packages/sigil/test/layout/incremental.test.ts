import { run } from './incremental.js';
import { generate, rng, CORPUS_SHAPE } from './random.js';
import { describe, expect, it } from 'vitest';

describe('an incremental layout, against a whole one', () => {
  for (const seed of [1, 2, 3]) {
    it(`should agree with a whole layout over random edits (seed ${seed})`, () => {
      const random = rng(seed);
      const counts = { cold: 0, partial: 0, whole: 0 };
      let reused = 0;
      for (let tree = 0; tree < 60; tree++) {
        const spec = generate(random, CORPUS_SHAPE);
        const done = run(spec, random, { height: 12, width: 40 }, 12);
        expect(done.failure, `tree ${tree}`).toBeUndefined();
        reused += done.reused;
        for (const took of done.took) {
          counts[took]++;
        }
      }
      expect(counts.partial).toBeGreaterThan(0);
      // the part that hands back what it laid out last time is the part that can go wrong, so a
      // sweep that never reached it would say nothing about it
      expect(reused).toBeGreaterThan(0);
    });
  }
});
