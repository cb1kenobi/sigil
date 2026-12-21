import { percentile, summarize } from './stats.mjs';
import { describe, expect, it } from 'vitest';

describe('summarize', () => {
  it('should report the order statistics of the samples it was given', () => {
    const summary = summarize([5, 1, 4, 2, 3]);

    expect(summary).toStrictEqual({ n: 5, min: 1, median: 3, mean: 3, p95: 5, max: 5 });
  });

  it('should take the 95th percentile by nearest rank, which is always a measured sample', () => {
    // 1..100: the 95th of a hundred is the 95th smallest, with no interpolation
    const summary = summarize(Array.from({ length: 100 }, (_, i) => i + 1));

    expect(summary.p95).toBe(95);
    expect(summary.median).toBe(50);
  });

  it('should not change the array it was given', () => {
    const samples = [3, 1, 2];
    summarize(samples);

    expect(samples).toStrictEqual([3, 1, 2]);
  });

  it('should report the sample as the mean of equal samples, and never a mean outside min and max', () => {
    // each of these summed in order and divided is one rounding step off the sample
    for (const [value, count] of [
      [0.1, 3],
      [0.7, 7],
      [0.1, 10],
    ]) {
      const summary = summarize(Array.from({ length: count }, () => value));

      expect(summary.mean).toBe(value);
      expect(summary.min).toBe(value);
      expect(summary.max).toBe(value);
    }
  });

  it('should keep min <= mean <= max for random samples, equal runs included', () => {
    // a small deterministic generator, so a failure is the same failure on every run
    let seed = 12345;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    for (let round = 0; round < 2000; round++) {
      const count = 1 + Math.floor(random() * 40);
      const scale = 10 ** Math.floor(random() * 12 - 4);
      // half the rounds repeat one value, which is where the sum rounds out of range
      const equal = round % 2 === 0;
      const first = random() * scale;
      const samples = Array.from({ length: count }, () => (equal ? first : random() * scale));
      const { min, mean, max } = summarize(samples);

      expect(mean).toBeGreaterThanOrEqual(min);
      expect(mean).toBeLessThanOrEqual(max);
    }
  });

  it('should refuse no samples, and a sample that is not a number', () => {
    expect(() => summarize([])).toThrow('no samples');
    // one NaN would sort to wherever it liked and quietly move every percentile
    expect(() => summarize([1, Number.NaN, 3])).toThrow('NaN');
    expect(() => summarize([1, Infinity])).toThrow('Infinity');
  });
});

describe('percentile', () => {
  it('should answer the only sample whatever the percentile', () => {
    expect(percentile([7], 0)).toBe(7);
    expect(percentile([7], 100)).toBe(7);
  });
});
