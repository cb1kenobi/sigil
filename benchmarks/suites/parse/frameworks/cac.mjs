import { wideBooleans, wideNames, wideValued } from '../scenarios.mjs';
/**
 * cac, written as its README shows: `cac()`, `cli.option()`, `cli.command()`,
 * then `cli.parse()`.
 *
 * Timed entry point: `cli.parse(['node', 'app', ...argv])`, which parses,
 * matches a command, validates it (an unknown option, a missing value, a
 * missing argument) and calls the command's action, which here does nothing.
 * `{ run: false }` was tried first and skips that validation (the checks are in
 * cac's `runMatchedCommand()`), which would have timed cac doing less than the
 * frameworks that validate. The flags scenario is a default command, `cli.command('')`,
 * so that it has an action to validate for; cac's README shows global options and
 * bracketed default commands, and a default command makes cac tokenize twice,
 * which is its real cost for one. cac's argv is `process.argv`'s shape, so the two
 * leading entries are the ones `process.argv` would hold; they are part of the
 * argument to the call and not something the benchmark prepares.
 *
 * What cac cannot say is in `na`. It has no nested commands, no `choices`, and
 * no error for an unknown command (it dispatches a `command:*` event), and none
 * of the three is emulated.
 */
import cac from 'cac';

export const name = 'cac';
export const packageName = 'cac';
export const entry = 'cli.parse(["node", "app", ...argv])';

const prefix = ['node', 'app'];

function noop() {}

function parse(cli, argv) {
  return cli.parse([...prefix, ...argv]);
}

export const scenarios = {
  flags: {
    build() {
      const cli = cac('app');
      cli
        .command('', 'The app')
        .option('--alpha', 'Alpha')
        .option('--beta', 'Beta')
        .option('--gamma', 'Gamma')
        .option('--delta', 'Delta')
        .option('--epsilon', 'Epsilon')
        .option('--host <host>', 'Host')
        .option('--name <name>', 'Name')
        .action(noop);
      return cli;
    },
    parse,
    shape: ({ options }) => ({
      alpha: options.alpha ?? false,
      beta: options.beta ?? false,
      gamma: options.gamma ?? false,
      delta: options.delta ?? false,
      epsilon: options.epsilon ?? false,
      host: options.host ?? null,
      name: options.name ?? null,
    }),
  },

  'wide-tree': {
    build() {
      const cli = cac('app');
      for (const commandName of wideNames) {
        const command = cli.command(commandName, `The ${commandName} command`);
        for (const option of wideBooleans) {
          command.option(`--${option}`, option);
        }
        for (const option of wideValued) {
          command.option(`--${option} <value>`, option);
        }
        command.action(noop);
      }
      return cli;
    },
    parse,
    shape: ({ options }, cli) => ({
      command: cli.matchedCommandName,
      ...Object.fromEntries(wideBooleans.map((option) => [option, options[option] ?? false])),
      ...Object.fromEntries(wideValued.map((option) => [option, options[option] ?? null])),
    }),
  },

  variadic: {
    build() {
      const cli = cac('app');
      cli.command('[...files]', 'Do the thing').option('--force', 'Force').action(noop);
      return cli;
    },
    parse,
    shape: ({ args, options }) => ({ force: options.force ?? false, files: args }),
  },
};

export const na = {
  typed:
    'cac has no choices list to validate against, and its option types are casts and not checks.',
  subcommands: 'cac commands do not nest.',
  inherited: 'cac commands do not nest.',
  errors:
    'cac has no error for an unknown command: it dispatches a `command:*` event, and what a program does there is its own.',
};
