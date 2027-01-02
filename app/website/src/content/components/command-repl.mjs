import { commandRepl } from '@ttylabs/sigil/components/command-repl';

await commandRepl({
  schema: {
    name: 'ops',
    commands: {
      deploy: {
        desc: 'Ship a build',
        args: [{ name: '<env>', choices: ['dev', 'staging', 'prod'], desc: 'Where to ship it' }],
        options: { '--dry-run': { desc: 'Say what would happen' } },
        run: ({ argv }) => console.log(`deploying to ${argv.env}`),
      },
      status: { desc: 'What is running', run: () => console.log('2 services running') },
    },
  },
});
