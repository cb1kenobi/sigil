import { runOnce } from '../../lib/spawn.mjs';
/**
 * Runs a scenario's contenders in processes of their own, round after round, and
 * collects the samples each wrote.
 *
 * A round runs every contender once and the order rotates, so a machine that slows
 * down halfway slows all of them and no contender is always the one that runs after
 * a pause. What a process returns is what its frames cost (`child.mjs`), so a round
 * is a few hundred samples of each.
 */
import { summarize } from '../../lib/stats.mjs';
import { MARK } from './scenario.mjs';
import { fileURLToPath } from 'node:url';

const child = fileURLToPath(new URL('./child.mjs', import.meta.url));

/** React, Ink's chalk and sigil are all asked for the same colour: truecolor. */
export const COLOR_ENV = { FORCE_COLOR: '3', NO_COLOR: undefined, COLORTERM: 'truecolor' };

/**
 * @typedef {object} Contender
 * @property {string} name - What the result calls it.
 * @property {'sigil' | 'ink'} framework
 * @property {boolean} [incremental] - Ink's `incrementalRendering`.
 * @property {'production' | 'development'} [build] - `NODE_ENV`, which picks React's build.
 *
 * @typedef {{ ms: number[], bytes: number[], allocated: number[] }} Samples
 */

/**
 * The arguments and environment of one contender's process.
 *
 * @param {string} scenario
 * @param {Contender} contender
 * @param {string[]} [extra] - More arguments: `--frames`, `--screen`.
 */
export function commandFor(scenario, contender, extra = []) {
  return {
    name: contender.name,
    command: process.execPath,
    args: [
      child,
      scenario,
      contender.framework,
      ...(contender.incremental ? ['--incremental'] : []),
      ...extra,
    ],
    env: { ...COLOR_ENV, NODE_ENV: contender.build ?? 'production' },
  };
}

/**
 * Runs one contender's process and reads what it wrote.
 *
 * @param {string} scenario
 * @param {Contender} contender
 * @param {string[]} [extra]
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
export async function runChild(scenario, contender, extra = [], timeoutMs = 300_000) {
  const spec = commandFor(scenario, contender, extra);
  const { code, signal, stdout, stderr } = await runOnce(spec, { stdio: 'pipe', timeoutMs });
  const at = stdout.lastIndexOf(MARK);
  if (code !== 0 || at === -1) {
    throw new Error(
      `${contender.name} (${scenario}) exited ${code ?? signal}${at === -1 ? ' without a result' : ''}:\n${(stderr || stdout).trim().slice(-2000)}`
    );
  }
  return JSON.parse(stdout.slice(at + MARK.length));
}

/**
 * @template T
 * @param {T[]} list
 * @param {number} offset
 * @returns {T[]}
 */
function rotate(list, offset) {
  const start = offset % list.length;
  return [...list.slice(start), ...list.slice(0, start)];
}

/**
 * Measures contenders over rounds.
 *
 * @param {object} options
 * @param {string} options.scenario
 * @param {Contender[]} options.contenders
 * @param {number} options.rounds
 * @param {string[]} [options.extra] - Arguments for every process.
 * @returns {Promise<{ name: string, timing: import('../../lib/stats.mjs').Summary, rounds: number[], bytes: import('../../lib/stats.mjs').Summary, allocated: import('../../lib/stats.mjs').Summary }[]>}
 */
export async function measureRounds({ scenario, contenders, rounds, extra = [] }) {
  /** @type {Map<string, Samples[]>} */
  const taken = new Map(contenders.map((c) => [c.name, []]));
  for (let round = 0; round < rounds; round++) {
    for (const contender of rotate(contenders, round)) {
      taken.get(contender.name)?.push(await runChild(scenario, contender, extra));
    }
  }
  return contenders.map(({ name }) => {
    const samples = taken.get(name) ?? [];
    const pooled = (/** @type {keyof Samples} */ key) => samples.flatMap((s) => s[key]);
    return {
      name,
      timing: summarize(pooled('ms')),
      rounds: samples.map((s) => summarize(s.ms).median),
      bytes: summarize(pooled('bytes')),
      allocated: summarize(pooled('allocated')),
    };
  });
}
