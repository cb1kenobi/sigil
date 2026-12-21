/**
 * The statistics every result reports, and the one way they are computed.
 *
 * A mean hides what a benchmark on a shared machine is mostly made of: a few
 * slow samples. So a result carries the minimum, the median, the 95th
 * percentile and the maximum beside the mean, and the median and the 95th are
 * the figures a report quotes.
 */

/**
 * @typedef {object} Summary
 * @property {number} n - How many samples.
 * @property {number} min - The smallest.
 * @property {number} median - The 50th percentile.
 * @property {number} mean - The arithmetic mean, held within `[min, max]`.
 * @property {number} p95 - The 95th percentile, nearest rank.
 * @property {number} max - The largest.
 */

/**
 * The value at percentile `p` of an ascending list, by nearest rank: the
 * smallest sample that at least `p` percent of the samples are at or below.
 * It always returns a sample that was measured, and never an interpolation
 * between two of them.
 *
 * @param {ArrayLike<number>} sorted - Samples, ascending.
 * @param {number} p - A percentile, 0 to 100.
 * @returns {number} The sample.
 */
export function percentile(sorted, p) {
  if (sorted.length === 0) {
    throw new RangeError('Cannot take a percentile of no samples');
  }
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

/**
 * Reduces samples to the statistics a result reports. The input is not
 * changed. Every sample has to be a finite number, because one `NaN` would
 * sort to an arbitrary place and poison the order statistics without a word.
 *
 * @param {Iterable<number>} samples - Measurements, in one unit.
 * @returns {Summary} Their summary, in the same unit.
 */
export function summarize(samples) {
  const sorted = Float64Array.from(samples);
  if (sorted.length === 0) {
    throw new RangeError('Cannot summarize no samples');
  }
  let sum = 0;
  for (const sample of sorted) {
    if (!Number.isFinite(sample)) {
      throw new RangeError(`Cannot summarize a sample that is ${sample}`);
    }
    sum += sample;
  }
  sorted.sort();
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  return {
    n: sorted.length,
    min,
    median: percentile(sorted, 50),
    // Adding in order rounds, so ten samples of 0.1 sum to 0.9999999999999999
    // and their mean is below their minimum. A mean is never outside the
    // samples it is the mean of, so the rounding is taken back into the range;
    // when every sample is equal, min and max are that sample and so is this.
    mean: Math.min(max, Math.max(min, sum / sorted.length)),
    p95: percentile(sorted, 95),
    max,
  };
}
