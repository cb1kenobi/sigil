import { wideBooleans, wideNames, wideValued } from '../scenarios.mjs';
/**
 * cac, written as its README shows: `cac()`, `cli.option()`, `cli.command()`,
 * then `cli.parse()`.
 *
 * Timed entry point: `cli.parse(['node', 'app', ...argv], { run: false })`,
 * which parses and matches a command and returns `{ args, options }` without
 * calling the action. cac's argv is `process.argv`'s shape, so the two leading
 * entries are the ones `process.argv` would hold; they are part of the
 * argument to the call and not something the benchmark prepares.
 *
 * What cac cannot say is in `na`. It has no nested commands, no `choices`, and
 * no error for an unknown command (it dispatches a `command:*` event), and none
 * of the three is emulated.
 */
import cac from 'cac';

export const name = 'cac';
export const packageName = 'cac';
export const entry = 'cli.parse(["node", "app", ...argv], { run: false })';

const prefix = ['node', 'app'];

function parse(cli, argv) {
  return cli.parse([...prefix, ...argv], { run: false });
}

export const scenarios = {
  flags: {
    build() {
      const cli = cac('app');
      cli
        .option('--alpha', 'Alpha')
        .option('--beta', 'Beta')
        .option('--gamma', 'Gamma')
        .option('--delta', 'Delta')
        .option('--epsilon', 'Epsilon')
        .option('--host <host>', 'Host')
        .option('--name <name>', 'Port');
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
      cli.command('[...files]', 'Do the thing').option('--force', 'Force');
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
