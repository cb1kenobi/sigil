/**
 * An app's own commands as a REPL: `commandRepl()` over a small schema.
 *
 *   node demos/components/69-command-repl.js          <- a prompt, in a terminal
 *   node demos/components/69-command-repl.js | cat    <- plays the keys itself, and prints the screen
 *
 * Where `68-repl.js` completes a word list and checks its commands' arguments by
 * hand, this is the same prompt over a schema, so the parser does both. A line is
 * split the way a shell would and run through `main()`; Tab and the popup offer the
 * subcommands, the options -- once a `-` is typed -- and an argument's or an
 * option's `choices` at its value; and the footer is the usage of the command being
 * typed, with the argument or option the cursor is on picked out and described. A
 * mistake is the parser's message, and the prompt comes back. `help`, `exit` (or
 * `quit`) and `history` are commands too, so they complete and answer `--help`.
 *
 * `stats` is declared with `load`, the way a lazily loaded command module is: its
 * options are in a module nobody has read, so it is read only once a line names it
 * and has rested there a moment, and `db seed` beside `db migrate` never is.
 *
 * Piped there is nobody to type, so the demo plays the keys through
 * `createTestTerminal()` and prints the screen after each step. What a command
 * prints goes to that screen too, and so does a failed command's message: the piped
 * run sets `errorHandler: false`, so `main()` hands the error to the REPL, which
 * writes it to the faked terminal rather than to this process's stderr.
 */
import { commandRepl } from '@ttylabs/sigil/components/command-repl';
import { createTestTerminal, ctrl, KEYS, tick } from '@ttylabs/sigil/testing';

/** Where a command writes: the console, or the faked terminal in the piped run. */
let print = (text) => console.log(text);

/** What `load` has read, in order. */
const loaded = [];

const schema = {
  commands: {
    db: {
      commands: {
        migrate: {
          args: [{ desc: 'How many to run, all of them if none', name: '[steps]', type: 'int' }],
          desc: 'Run the migrations',
          run: ({ argv }) => print(`migrated ${argv.steps ?? 'all'}`),
        },
        seed: { desc: 'Fill it with test data', run: () => print('seeded') },
      },
      desc: 'The database',
    },
    deploy: {
      args: [{ choices: ['dev', 'staging', 'prod'], desc: 'Where to ship it', name: '<env>' }],
      desc: 'Ship a build',
      options: {
        '--dry-run': { desc: 'Say what would happen' },
        '--region <name>': { choices: ['us', 'eu'], desc: 'Which region' },
      },
      run: ({ argv }) =>
        print(
          `deploying to ${argv.env}${argv.region ? ` in ${argv.region}` : ''}${argv.dryRun ? ' (dry run)' : ''}`
        ),
    },
    'remove, rm': {
      args: [{ name: '<name>' }],
      desc: 'Remove a release',
      run: ({ argv }) => print(`removed ${argv.name}`),
    },
    stats: {
      desc: 'Usage numbers',
      load: async () => {
        loaded.push('stats');
        return {
          default: {
            options: { '--since <days>': { desc: 'How far back', type: 'int' } },
            run: ({ argv }) => print(`12 deploys in ${argv.since ?? 7} days`),
          },
        };
      },
    },
  },
  completion: false,
  name: 'ops',
  schema: false,
};

/**
 * Prints the bottom of the screen as it is now.
 *
 * @param {string} title
 * @param {import('@ttylabs/sigil/testing').TestTerminal} ui
 */
function show(title, ui) {
  // not `console.log()`: the REPL has the console while its line is up
  process.stdout.write(`\n-- ${title}\n`);
  const lines = ui.lines.map((line) => line.trimEnd());
  while (lines.length > 0 && lines.at(-1) === '') {
    lines.pop();
  }
  for (const line of lines.slice(-12)) {
    process.stdout.write(`${line}\n`);
  }
}

if (process.stdin.isTTY && process.stdout.isTTY) {
  const { exitCode } = await commandRepl({ help: true, schema });
  console.log(`(the last command exited ${exitCode})`);
} else {
  process.stdout.write('No terminal, so the keys are played through createTestTerminal().\n');

  const ui = createTestTerminal({ columns: 60, rows: 18 });
  print = (text) => void ui.terminal.write(`${text}\n`);
  const session = commandRepl({
    frameMs: 0,
    schema,
    settings: { errorHandler: false },
    terminal: ui.terminal,
  });
  const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
  await settle();
  show('opened', ui);

  await ui.press('d', KEYS.tab);
  await tick();
  show('"d" and Tab: db and deploy both begin with it, so the popup stays', ui);

  await ui.press('e', 'p', KEYS.tab);
  await settle();
  show('"dep" and Tab is "deploy": the footer is its usage, <env> picked out', ui);

  await ui.press('p', 'r', KEYS.tab, '-');
  await settle();
  show('"pr" and Tab is "prod", and a dash offers the options', ui);

  await ui.press('-', 'r', KEYS.tab, KEYS.tab);
  await settle();
  show('"--r" and Tab is "--region", whose choices the popup lists', ui);

  await ui.press('e', KEYS.tab, KEYS.enter);
  await settle();
  show('run: the parser read the line, and the command printed', ui);

  await ui.press(...'deploy mars', KEYS.enter);
  await settle();
  show('"deploy mars": the parser refused it, and the prompt is back', ui);

  await ui.press(...'db ');
  await settle();
  show('"db ": a namespace, so the usage says <command> and the popup lists them', ui);

  // Ctrl-C clears the line: `db` alone would print its help, to this process's stdout
  await ui.press(ctrl('c'));
  await ui.press(...'stats ');
  await settle(150);
  show(`"stats ": read once named and rested on -- loaded: ${loaded.join(', ')}`, ui);

  await ui.press(...'-', '-', 's', KEYS.tab, '3', KEYS.enter);
  await settle();
  show('its option completed from the module it was read from', ui);

  await ui.press(...'exit', KEYS.enter);
  const { exitCode } = await session;
  show(`exit: the session is over, and the last command exited ${exitCode}`, ui);
}
