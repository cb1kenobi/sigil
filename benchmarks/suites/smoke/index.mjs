/**
 * The smoke suite: one scenario, `util.parseArgs` against sigil, small enough
 * that the harness is proven end to end before a real suite depends on it.
 */
import { measureInProcess } from '../../lib/bench.mjs';
import { createResult, describeMachine } from '../../lib/results.mjs';
import { argv, runParseArgs, runSigil, verify } from './scenario.mjs';

export const name = 'smoke';

/**
 * @param {object} options
 * @param {boolean} [options.quick] - A short run, to see that it works.
 * @returns {Promise<import('../../lib/results.mjs').Result[]>}
 */
export async function run({ quick = false } = {}) {
  const settings = quick
    ? { rounds: 2, timeMs: 100, warmupMs: 50 }
    : { rounds: 5, timeMs: 300, warmupMs: 200 };
  const machine = describeMachine();
  const startedAt = new Date().toISOString();
  const measured = await measureInProcess({
    contenders: [
      {
        name: 'util.parseArgs',
        run: () => {
          runParseArgs(argv);
        },
      },
      { name: 'sigil main()', run: () => runSigil(argv) },
    ],
    verify,
    ...settings,
  });
  return [
    createResult({
      suite: name,
      scenario: 'three-flags',
      description: 'Parse --verbose --port 8080 --name widget into three values.',
      kind: 'in-process',
      settings,
      startedAt,
      machine,
      competitors: [
        { package: 'node:util', ...measured[0] },
        {
          package: '@ttylabs/sigil',
          notes:
            'main() also builds the schema, dispatches a command and resolves with a result; parseArgs only parses.',
          ...measured[1],
        },
      ],
    }),
  ];
}
