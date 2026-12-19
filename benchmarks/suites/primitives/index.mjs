/**
 * The primitives suite: the terminal's small operations, in process, against
 * the packages that do them for everyone else. Styling, stripping, display
 * width, wrapping and truncating, each on a corpus that includes the inputs
 * where the packages disagree.
 *
 * What is compared, why each scenario counts as the same work, and where the
 * packages differ is in `scenarios.mjs`, `DISAGREEMENTS.md` and the suite's
 * section of `AGENTS.md`.
 */
import { measureInProcess } from '../../lib/bench.mjs';
import { createResult, describeMachine } from '../../lib/results.mjs';
import { batchOf, footnote, groups, inputOf, runOnce, scenarios, verify } from './scenarios.mjs';

export const name = 'primitives';

/** Where the last call's answer goes, so that no call is one the engine may drop. */
let sink;

/**
 * A measurement with every figure divided back to one call.
 *
 * @param {{ name: string, timing: import('../../lib/stats.mjs').Summary, rounds: number[] }} measured
 * @param {number} batch
 */
export function perCall(measured, batch) {
  const { n, min, median, mean, p95, max } = measured.timing;
  return {
    name: measured.name,
    timing: {
      n,
      min: min / batch,
      median: median / batch,
      mean: mean / batch,
      p95: p95 / batch,
      max: max / batch,
    },
    rounds: measured.rounds.map((round) => round / batch),
  };
}

/**
 * Runs some scenarios and returns one result for each.
 *
 * @param {import('./scenarios.mjs').Scenario[]} list
 * @param {object} options
 * @param {boolean} [options.quick] - A short run, to see that it works.
 * @returns {Promise<import('../../lib/results.mjs').Result[]>}
 */
export async function runScenarios(list, { quick = false } = {}) {
  const settings = quick
    ? { rounds: 2, timeMs: 50, warmupMs: 20 }
    : { rounds: 5, timeMs: 200, warmupMs: 100 };
  const results = [];
  for (const scenario of list) {
    const batch = batchOf(scenario);
    const value = inputOf(scenario);
    const machine = describeMachine();
    const startedAt = new Date().toISOString();
    const measured = await measureInProcess({
      contenders: scenario.adapters.map((adapter) => ({
        name: adapter.name,
        run: scenario.lines
          ? () => {
              sink = runOnce(scenario, adapter);
            }
          : () => {
              for (let i = 0; i < batch; i++) {
                sink = adapter.run(value);
              }
            },
      })),
      verify: () => verify(scenario),
      ...settings,
    });

    const ours = new Set(groups(scenario).find((names) => names.includes('sigil')));
    const differs = footnote(scenario);
    results.push(
      createResult({
        suite: name,
        scenario: scenario.id,
        description: scenario.description,
        kind: 'in-process',
        settings: {
          ...settings,
          batch,
          ...(scenario.operation === 'style' ? { colorLevel: 3 } : {}),
        },
        startedAt,
        machine,
        competitors: scenario.adapters.map((adapter, i) => ({
          package: adapter.package,
          ...perCall(measured[i], batch),
          ...(!scenario.agree && !ours.has(adapter.name)
            ? { notes: "Output is not sigil's for this input: see the result's notes." }
            : {}),
        })),
        notes: [
          ...(batch > 1
            ? [
                `Each sample is ${batch} calls, and every figure is divided back to one call: min, p95 and max are over those batches, and n counts them.`,
              ]
            : []),
          ...(scenario.note ? [scenario.note] : []),
          ...(differs ? [differs] : []),
          'The input is held in memory and the answer is kept, so no call is one the engine can skip.',
        ],
      })
    );
  }
  return results;
}

/**
 * @param {object} options
 * @param {boolean} [options.quick] - A short run, to see that it works.
 * @returns {Promise<import('../../lib/results.mjs').Result[]>}
 */
export function run({ quick = false } = {}) {
  return runScenarios(scenarios, { quick });
}

/** Whatever was last returned, read so that a bundler or a linter sees the sink used. */
export function lastAnswer() {
  return sink;
}
