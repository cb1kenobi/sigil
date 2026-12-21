/**
 * A confirm before a destructive command, with `--yes` and the annotations an agent reads.
 *
 *   node demos/guides/06-confirm.js                 # every line below, in order
 *   node demos/guides/06-confirm.js clean --yes
 *   node demos/guides/06-confirm.js schema clean
 *
 * On a terminal `clean` asks "Delete 3 files?" and a `y` goes ahead, where an Enter
 * declines: the default of a destructive question is no. Piped there is nobody to ask, so `--yes` is the answer and a run
 * without it fails saying so, with exit code 2, instead of waiting or guessing.
 */
import { main } from '@ttylabs/sigil';
import { confirm } from '@ttylabs/sigil/components/prompt';

const files = ['dist/a.mjs', 'dist/b.mjs', 'dist/c.mjs'];

export const schema = {
  name: 'tool',
  completion: false,
  commands: {
    clean: {
      desc: 'Delete the build output',
      // what running it does, for an agent reading `schema` and the skill built from it
      destructive: true,
      idempotent: true,
      format: true,
      options: {
        '--yes': { desc: 'Do not ask first' },
      },

      async run(state) {
        // `option` names what answers the question where nobody can: without a
        // terminal and without `--yes` this throws a usage error that says to pass it
        const sure = await confirm({
          message: `Delete ${files.length} files?`,
          option: '--yes',
          // an Enter alone is no, where `confirm()` would otherwise take it as yes
          default: false,
          state,
        });
        if (!sure) {
          return { deleted: [] };
        }
        // the deleting is where the command's own work goes
        return { deleted: files };
      },
    },
  },
};

/** What a bare run walks, and why each one is worth seeing. */
const tour = [
  [['clean', '--yes', '--json'], 'the option answers the question, so it goes ahead'],
  [['clean'], 'no option and no terminal: refused, with exit code 2'],
  [['schema', 'clean'], 'what an agent reads before it decides to ask first'],
];

if (process.argv.length > 2) {
  await main({ schema });
} else {
  for (const [argv, why] of tour) {
    console.log(`\n--- tool ${argv.join(' ')}\n    ${why}`);
    await main({ argv, schema });
    if (process.exitCode) {
      console.log(`    (exit code ${process.exitCode})`);
      process.exitCode = 0;
    }
  }
}
