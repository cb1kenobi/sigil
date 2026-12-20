import { tree, typed, wideBooleans, wideNames, wideValued } from '../scenarios.mjs';
/**
 * yargs, written as its README shows: `yargs()`, `.option()`, `.command()` with
 * a builder, then `.parse()`.
 *
 * Timed entry point: `instance.parseSync(argv)`. A yargs command's builder runs
 * when the command is reached, so a nested tree is built by the parse itself,
 * and "prebuilt" below means the instance and the declarations that sit outside
 * a builder. yargs coerces numbers on its own, so every string option here
 * says `type: 'string'`.
 */
import yargs from 'yargs';

export const name = 'yargs';
export const packageName = 'yargs';
export const entry = 'yargs().parseSync(argv)';

/** @param {string[]} argv */
function parse(instance, argv) {
  return instance.parseSync(argv);
}

/**
 * The tree, built the way yargs writes one: a command's builder declares its
 * children.
 *
 * @param {import('yargs').Argv} y
 * @param {typeof tree.commands} nodes
 */
function addCommands(y, nodes, out) {
  for (const node of nodes) {
    y.command(node.name, `The ${node.name} command`, (child) => {
      // a builder runs only for a command that was reached: the last one to run is the match
      out.value = node.name;
      if (node.options) {
        child.option('dry-run', { type: 'boolean' }).option('env', { type: 'string' });
      }
      if (node.commands) {
        addCommands(child, node.commands, out);
      }
      return child;
    });
  }
}

/** @param {boolean} withVerbose */
function buildTree(withVerbose, strict = false) {
  const y = yargs();
  const out = { value: undefined };
  y.matched = out;
  if (strict) {
    y.strictCommands().fail(false);
  }
  if (withVerbose) {
    y.option('verbose', { type: 'boolean' });
  }
  addCommands(y, tree.commands, out);
  return y;
}

function shapeTree(argv, program, withVerbose) {
  return {
    command: program.matched.value,
    dryRun: argv.dryRun ?? false,
    env: argv.env ?? null,
    ...(withVerbose ? { verbose: argv.verbose ?? false } : {}),
  };
}

export const scenarios = {
  flags: {
    build: () =>
      yargs()
        .option('alpha', { type: 'boolean' })
        .option('beta', { type: 'boolean' })
        .option('gamma', { type: 'boolean' })
        .option('delta', { type: 'boolean' })
        .option('epsilon', { type: 'boolean' })
        .option('host', { type: 'string' })
        .option('name', { type: 'string' }),
    parse,
    shape: (argv) => ({
      alpha: argv.alpha ?? false,
      beta: argv.beta ?? false,
      gamma: argv.gamma ?? false,
      delta: argv.delta ?? false,
      epsilon: argv.epsilon ?? false,
      host: argv.host ?? null,
      name: argv.name ?? null,
    }),
  },

  typed: {
    build({ rejecting = false } = {}) {
      const y = yargs()
        .option('port', { type: 'number' })
        .option('ratio', { type: 'number' })
        .option('mode', { type: 'string', choices: typed.modes })
        .option('tag', { type: 'array', string: true });
      if (rejecting) {
        y.fail(false);
      }
      return y;
    },
    parse,
    shape: (argv) => ({ port: argv.port, ratio: argv.ratio, mode: argv.mode, tag: argv.tag }),
  },

  subcommands: {
    build: () => buildTree(false),
    parse,
    shape: (raw, program) => shapeTree(raw, program, false),
  },
  inherited: {
    build: () => buildTree(true),
    parse,
    shape: (raw, program) => shapeTree(raw, program, true),
  },

  'wide-tree': {
    build() {
      const y = yargs();
      const out = { value: undefined };
      y.matched = out;
      for (const commandName of wideNames) {
        y.command(commandName, `The ${commandName} command`, (child) => {
          out.value = commandName;
          for (const option of wideBooleans) {
            child.option(option, { type: 'boolean' });
          }
          for (const option of wideValued) {
            child.option(option, { type: 'string' });
          }
          return child;
        });
      }
      return y;
    },
    parse,
    shape: (argv, program) => ({
      command: program.matched.value,
      ...Object.fromEntries(wideBooleans.map((option) => [option, argv[option] ?? false])),
      ...Object.fromEntries(wideValued.map((option) => [option, argv[option] ?? null])),
    }),
  },

  variadic: {
    build: () =>
      yargs().command('$0 <files..>', 'Do the thing', (y) =>
        y.positional('files', { type: 'string' }).option('force', { type: 'boolean' })
      ),
    parse,
    shape: (argv) => ({ force: argv.force ?? false, files: argv.files }),
  },

  errors: {
    build: () => buildTree(false, true),
    parse,
  },
};

export const na = {};
