/**
 * A feature: a boolean the app declares, and a command, an option or an argument
 * that is absent until it is on.
 *
 *   node demos/parser/15-features.js --help
 *   node demos/parser/15-features.js ship                      # not there
 *   DEPLOYER_FEATURES=newShip node demos/parser/15-features.js ship --turbo
 *   DEPLOYER_FEATURES=newShip,-dryRuns node demos/parser/15-features.js ship --dry-run   # refused
 *
 * A feature name is an identifier, and the environment spells it the way the
 * schema does. `-name` turns one off, and a name nothing declares is ignored.
 */
import { getFeature, main } from '@ttylabs/sigil';

const schema = {
  // the list variable is DEPLOYER_FEATURES, from the name
  name: 'deployer',
  desc: 'Ship things',

  // what can be turned on, and what it is for. `default` is where a feature starts
  features: {
    newShip: { desc: 'The v2 pipeline' },
    dryRuns: { default: true, desc: 'Say what would happen' },
  },

  commands: {
    build: { desc: 'Build it', run: () => console.log('built') },

    // absent from help, from completion, from "did you mean", and an error
    // to name, until the feature is on
    ship: {
      desc: 'Ship the build',
      feature: 'newShip',
      options: {
        '--turbo': { desc: 'Skip the checks', feature: 'newShip' },
        '--dry-run': { desc: 'Only print the plan', feature: 'dryRuns' },
      },
      run: ({ argv }) => {
        console.log('shipped', argv.turbo ? 'turbo' : 'normally', argv.dryRun ? '(dry run)' : '');
        // the one place a feature is read as a value rather than declared
        console.log('v2 is', getFeature('newShip'));
      },
    },
  },
};

await main({
  argv: process.argv.length > 2 ? undefined : ['--help'],
  schema,
});
