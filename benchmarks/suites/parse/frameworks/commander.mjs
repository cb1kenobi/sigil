import { tree, typed, wideBooleans, wideNames, wideValued } from '../scenarios.mjs';
/**
 * Commander, written as its README shows: a `Command`, `.option()`,
 * `.argument()`, `.command()` and an action, then `parse()`.
 *
 * Timed entry point: `program.parse(argv, { from: 'user' })`, which parses and
 * then calls the matched command's action. The action here only records what it
 * was handed, because that is how Commander says which command matched.
 */
import { InvalidArgumentError, Command, Option } from 'commander';

export const name = 'commander';
export const packageName = 'commander';
export const entry = 'program.parse(argv, { from: "user" })';

/** An int, as Commander's README writes a custom parser. */
function parseInteger(value) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    throw new InvalidArgumentError('Not a number.');
  }
  return parsed;
}

/** A number, the same way. */
function parseNumber(value) {
  const parsed = Number.parseFloat(value);
  if (Number.isNaN(parsed)) {
    throw new InvalidArgumentError('Not a number.');
  }
  return parsed;
}

/** A repeatable option, as the README collects one. */
function collect(value, previous) {
  return previous.concat([value]);
}

/**
 * @param {Command} command
 * @param {{ value: unknown }} out
 */
function record(command, out) {
  command.action((...received) => {
    const cmd = received.at(-1);
    out.value = { command: cmd.name(), options: cmd.optsWithGlobals(), args: cmd.processedArgs };
  });
}

/** The three-level tree. `verbose` is declared on the root when asked. */
function buildTree(out, withVerbose) {
  const program = new Command(tree.name);
  if (withVerbose) {
    program.option('--verbose', 'Say more');
  }
  const add = (parent, node) => {
    const command = parent.command(node.name);
    if (node.options) {
      command.option('--dry-run', 'Do not write').option('--env <name>', 'Where');
    }
    if (node.commands) {
      for (const child of node.commands) {
        add(command, child);
      }
    } else {
      record(command, out);
    }
  };
  for (const node of tree.commands) {
    add(program, node);
  }
  return { program, out };
}

function shapeTree({ value }, withVerbose) {
  const { command, options } = /** @type {any} */ (value);
  return {
    command,
    dryRun: options.dryRun ?? false,
    env: options.env ?? null,
    ...(withVerbose ? { verbose: options.verbose ?? false } : {}),
  };
}

/** Parses and returns what the action recorded. */
function run({ program, out }, argv) {
  program.parse(argv, { from: 'user' });
  return out;
}

export const scenarios = {
  flags: {
    /** @param {{ rejecting?: boolean }} [options] - Throw instead of exiting, for the check on an undeclared option. */
    build({ rejecting = false } = {}) {
      const out = { value: undefined };
      const program = new Command('app')
        .option('--alpha')
        .option('--beta')
        .option('--gamma')
        .option('--delta')
        .option('--epsilon')
        .option('--host <host>')
        .option('--name <name>');
      if (rejecting) {
        program.exitOverride().configureOutput({ writeErr() {}, outputError() {} });
      }
      record(program, out);
      return { program, out };
    },
    parse: run,
    shape: ({ value }) => {
      const { options } = /** @type {any} */ (value);
      return {
        alpha: options.alpha ?? false,
        beta: options.beta ?? false,
        gamma: options.gamma ?? false,
        delta: options.delta ?? false,
        epsilon: options.epsilon ?? false,
        host: options.host ?? null,
        name: options.name ?? null,
      };
    },
  },

  typed: {
    /** @param {{ rejecting?: boolean }} [options] - Throw instead of exiting, for the check that `choices` refuses. */
    build({ rejecting = false } = {}) {
      const out = { value: undefined };
      const program = new Command('app')
        .option('--port <n>', 'An int', parseInteger)
        .option('--ratio <n>', 'A number', parseNumber)
        .addOption(new Option('--mode <mode>', 'A mode').choices(typed.modes))
        .option('--tag <tag>', 'Repeatable', collect, []);
      if (rejecting) {
        // an error exits the process, which a test cannot see
        program.exitOverride().configureOutput({ writeErr() {}, outputError() {} });
      }
      record(program, out);
      return { program, out };
    },
    parse: run,
    shape: ({ value }) => {
      const { options } = /** @type {any} */ (value);
      return { port: options.port, ratio: options.ratio, mode: options.mode, tag: options.tag };
    },
  },

  subcommands: {
    build: () => buildTree({ value: undefined }, false),
    parse: run,
    shape: (raw) => shapeTree(raw, false),
  },

  inherited: {
    build: () => buildTree({ value: undefined }, true),
    parse: run,
    shape: (raw) => shapeTree(raw, true),
  },

  'wide-tree': {
    build() {
      const out = { value: undefined };
      const program = new Command('app');
      for (const commandName of wideNames) {
        const command = program.command(commandName);
        for (const option of wideBooleans) {
          command.option(`--${option}`);
        }
        for (const option of wideValued) {
          command.option(`--${option} <value>`);
        }
        record(command, out);
      }
      return { program, out };
    },
    parse: run,
    shape: ({ value }) => {
      const { command, options } = /** @type {any} */ (value);
      return {
        command,
        ...Object.fromEntries(wideBooleans.map((option) => [option, options[option] ?? false])),
        ...Object.fromEntries(wideValued.map((option) => [option, options[option] ?? null])),
      };
    },
  },

  variadic: {
    build() {
      const out = { value: undefined };
      const program = new Command('app').argument('<files...>').option('--force');
      record(program, out);
      return { program, out };
    },
    parse: run,
    shape: ({ value }) => {
      const { options, args } = /** @type {any} */ (value);
      return { force: options.force ?? false, files: args[0] };
    },
  },

  errors: {
    build() {
      const built = buildTree({ value: undefined }, false);
      // throw instead of exiting, and write nothing: what is timed is the point
      // where the error exists, which is the CommanderError being thrown
      built.program.exitOverride().configureOutput({ writeErr() {}, outputError() {} });
      return built;
    },
    parse: run,
  },
};

/** Why a scenario is not here, for the result's notes. */
export const na = {};
