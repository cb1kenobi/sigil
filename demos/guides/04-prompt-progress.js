/**
 * A command that prompts, shows progress, then prints a summary or `--json`.
 *
 *   node demos/guides/04-prompt-progress.js                 # every line below, in order
 *   node demos/guides/04-prompt-progress.js install
 *   node demos/guides/04-prompt-progress.js install --set core
 *   node demos/guides/04-prompt-progress.js install --set all --json
 *
 * On a terminal `install` asks which set, draws a bar, and ends on a summary. Piped it
 * asks nothing, because `--set` answers the prompt, and the bar is one line per ten
 * percent. `--json` selects the data the command returns, and the bar is not drawn at
 * all, because stdout belongs to the data.
 */
import { main } from '@ttylabs/sigil';
import { createProgress } from '@ttylabs/sigil/components/progress';
import { select } from '@ttylabs/sigil/components/prompt';

const SETS = {
  all: ['@ttylabs/sigil', '@ttylabs/cli', '@ttylabs/mcp', '@ttylabs/pty'],
  core: ['@ttylabs/sigil', '@ttylabs/cli'],
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const schema = {
  name: 'tool',
  completion: false,
  schema: false,
  commands: {
    install: {
      desc: 'Install a set of packages',
      // `--json`: what `run()` returns is what is printed
      format: true,
      options: {
        '--set [name]': { choices: Object.keys(SETS), desc: 'Which packages to install' },
      },

      async run(state) {
        // asks on a terminal; where there is none, `--set` is the answer, and a
        // run without it fails saying so, instead of waiting for a key
        const set = await select({
          choices: Object.keys(SETS),
          message: 'Which set?',
          option: '--set',
          state,
        });
        const packages = SETS[set];

        const bar = createProgress({ text: 'Installing', total: packages.length });
        for (const _ of packages) {
          await sleep(60);
          bar.tick();
        }
        bar.done(`Installed ${packages.length} packages`);

        // one answer, whatever was asked for: the summary is for a person, so it
        // is skipped when a format was selected and the data is what is printed
        if (state.format === undefined) {
          console.log(`${set}: ${packages.join(', ')}`);
        }
        return { installed: packages, set };
      },
    },
  },
};

/** What a bare run walks, and why each one is worth seeing. */
const tour = [
  [['install', '--set', 'core'], 'a prompt answered by its option, a bar, a summary'],
  [['install', '--set', 'all', '--json'], 'the same run as data, for a script'],
  [['install'], 'no option and no terminal: a usage error naming what to pass'],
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
