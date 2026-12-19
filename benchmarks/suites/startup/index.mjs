import { createResult, describeMachine } from '../../lib/results.mjs';
/**
 * The startup suite: what a user feels, which is the time from pressing Enter to
 * the first output of a CLI with sixty commands, in a spawned process.
 *
 * Eleven ways of writing the app, from five frameworks, and a bare `node -e ''`
 * under all of them. See `tree.mjs` for the app, `variants.mjs` for the eleven
 * and `generate.mjs` for how each is written.
 */
import { measureSpawn } from '../../lib/spawn.mjs';
import { commandsFor, loadedModules, setupRun, verify } from './setup.mjs';
import { STANDIN_BYTES } from './standin.mjs';
import { groups, leaves } from './tree.mjs';
import { FLOOR, VARIANTS } from './variants.mjs';

export const name = 'startup';

/**
 * What the suite cannot do, said in every result so a table is not read as the
 * whole field.
 */
export const NOTES = [
  'cac is not measured: it matches the first word of the command line against a command name, so a tree of three levels (db migrate create) cannot be declared in it. The eleven apps are the frameworks that can express this tree.',
  'Every number includes node starting, which is the floor row. What a framework adds is the difference.',
  "Commander's executableDir (a subcommand per executable, spawned) is not measured: it is a different shape from the rest, a process per level.",
];

/**
 * @param {object} options
 * @param {boolean} [options.quick] - A short run, to see that it works.
 * @returns {Promise<import('../../lib/results.mjs').Result[]>}
 */
export async function run({ quick = false } = {}) {
  const settings = quick
    ? { rounds: 2, runs: 1, warmup: 1, rssRuns: 1 }
    : { rounds: 12, runs: 3, warmup: 2, rssRuns: 3 };
  const session = await setupRun();
  try {
    await verify(session);
    const tree = session.tree;
    const results = [];
    for (const scenario of session.scenarios) {
      const machine = describeMachine();
      const startedAt = new Date().toISOString();
      const commands = commandsFor(session, scenario);
      const loaded = new Map();
      for (const variant of VARIANTS) {
        loaded.set(variant.name, await loadedModules(variant, session, scenario));
      }
      const measured = await measureSpawn({ commands, ...settings });
      const byName = new Map(measured.map((m) => [m.name, m]));
      const count = leaves(tree).length;
      results.push(
        createResult({
          suite: name,
          scenario: scenario.id,
          description: `${scenario.description} In an app of ${count} commands.`,
          kind: 'spawn',
          settings: {
            ...settings,
            commands: count,
            groups: groups(tree).length - 1,
            standinBytes: STANDIN_BYTES,
            argv: scenario.argv.join(' '),
          },
          startedAt,
          machine,
          notes: NOTES,
          competitors: [
            { ...FLOOR, ...byName.get(FLOOR.name) },
            ...VARIANTS.map((variant) => ({
              name: variant.name,
              package: variant.package,
              notes: `${variant.notes} Loads ${loaded.get(variant.name)} of ${count} command modules on this run.`,
              ...byName.get(variant.name),
            })),
          ],
        })
      );
    }
    return results;
  } finally {
    session.cleanup();
  }
}
