/**
 * The in-process runner: how long a function takes to call, for several
 * functions taken in turns.
 *
 * It is tinybench driven by hand and not `vitest bench`, and that is a
 * measured decision rather than a preference (see `AGENTS.md`). Vitest's
 * module runner rewrites every `import` into a property read on a module
 * object, so a hot call to an imported function costs more than it does in
 * node, and on the smoke scenario that read both sides lower, by 12 to 17 percent at
 * the median over eight paired runs. A runner that changes the number is one
 * the number cannot be quoted from.
 *
 * What it does and what that means:
 *
 * - **Each call is timed by itself** with `performance.now()`, so the figures
 *   are a distribution (median, 95th percentile) and not one mean. The timer's
 *   own cost, about 0.04 microseconds, is in every sample of every competitor.
 * - **Interleaved.** A round runs every competitor for `timeMs` each, in an
 *   order that rotates, so drift in the machine falls on all of them. Warmup
 *   runs first, per competitor, and is discarded. tinybench's own default is to
 *   run until the time budget **and** 64 iterations are both met, so a function
 *   slower than `timeMs / 64` would be given a longer window than a fast one;
 *   the minimum is set to one iteration here, so the budget is the time. It is the
 *   sum of the sampled latencies, not the wall clock: the loop between two samples
 *   is outside it, so a function of a few nanoseconds runs for longer than
 *   `timeMs` of wall time and has millions of samples. A function slower than
 *   `timeMs` gets one sample per round. A suite
 *   whose functions take milliseconds raises `timeMs` rather than relying on a
 *   count.
 * - **Checked first.** `verify()` runs before anything is timed, so a suite
 *   that times two functions which disagree fails instead of reporting a
 *   speed for work that was not the same work.
 */
import { summarize } from './stats.mjs';
import { Bench } from 'tinybench';

/**
 * @typedef {import('./stats.mjs').Summary} Summary
 *
 * @typedef {object} Contender
 * @property {string} name - What the result calls it. Unique in one call.
 * @property {() => unknown} run - One iteration. It may be async.
 *
 * @typedef {object} InProcessOptions
 * @property {Contender[]} contenders - What to time.
 * @property {() => unknown} [verify] - Runs first and throws when the contenders do
 *   not produce the same thing. It may be async.
 * @property {number} [rounds] - Timed rounds. Default 5.
 * @property {number} [timeMs] - How long each contender runs in a round. Default 300.
 * @property {number} [warmupMs] - How long each contender is warmed up for. Default 200.
 *
 * @typedef {object} InProcessMeasurement
 * @property {string} name - The contender's name.
 * @property {Summary} timing - Every sample of every round, in milliseconds.
 * @property {number[]} rounds - The median of each round, in milliseconds.
 */

/**
 * Runs one contender for a while and returns what each call took.
 *
 * @param {Contender} contender
 * @param {number} timeMs
 * @param {number} warmupMs
 * @returns {Promise<Float64Array>} Milliseconds per call.
 */
async function sample({ name, run }, timeMs, warmupMs) {
  const bench = new Bench({
    time: timeMs,
    warmup: warmupMs > 0,
    warmupTime: warmupMs,
    // one iteration is the least tinybench takes: the budget is then the time
    // and only the time, for a function of any speed
    iterations: 1,
    warmupIterations: 1,
    retainSamples: true,
    // a contender that throws fails the run, with what it threw, and not as a
    // task in the `errored` state with the error left on the result
    throws: true,
  });
  bench.add(name, run);
  await bench.run();
  const result = bench.tasks[0].result;
  if (result === undefined || result.state !== 'completed') {
    throw new Error(`${name} did not complete: ${result?.state}`);
  }
  return Float64Array.from(result.latency.samples);
}

/**
 * Times several functions, interleaved.
 *
 * @param {InProcessOptions} options
 * @returns {Promise<InProcessMeasurement[]>} One per contender, in the order given.
 */
export async function measureInProcess({
  contenders,
  verify,
  rounds = 5,
  timeMs = 300,
  warmupMs = 200,
}) {
  for (const [label, value, min] of [
    ['rounds', rounds, 1],
    ['timeMs', timeMs, 1],
    ['warmupMs', warmupMs, 0],
  ]) {
    if (!Number.isInteger(value) || value < min) {
      throw new RangeError(`${label} must be an integer of at least ${min}`);
    }
  }
  if (contenders.length < 2) {
    throw new RangeError('A benchmark compares: give at least two contenders');
  }
  if (new Set(contenders.map((c) => c.name)).size !== contenders.length) {
    throw new RangeError('Every contender needs its own name');
  }
  await verify?.();

  // warm each one up on its own and throw the samples away, so the first timed
  // round is not the one that pays for the optimizer
  for (const contender of contenders) {
    await sample(contender, Math.min(timeMs, 50), warmupMs);
  }

  /** @type {Map<string, Float64Array[]>} */
  const perRound = new Map(contenders.map((c) => [c.name, []]));
  for (let round = 0; round < rounds; round++) {
    const start = round % contenders.length;
    for (const contender of [...contenders.slice(start), ...contenders.slice(0, start)]) {
      perRound.get(contender.name)?.push(await sample(contender, timeMs, 0));
    }
  }

  return contenders.map(({ name }) => {
    const chunks = perRound.get(name) ?? [];
    const pooled = new Float64Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      pooled.set(chunk, offset);
      offset += chunk.length;
    }
    return {
      name,
      timing: summarize(pooled),
      rounds: chunks.map((chunk) => summarize(chunk).median),
    };
  });
}
