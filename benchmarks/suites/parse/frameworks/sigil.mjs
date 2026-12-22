import { tree, typed, wideBooleans, wideNames, wideValued } from '../scenarios.mjs';
/**
 * sigil, written as its README shows: a schema of `commands`, `options` and
 * `args`, handed to `main()`.
 *
 * Timed entry point: `main({ argv, schema })`. `parse()` is not exported (the
 * README says so: "`parse()` is internal -- `main()` is the entry point") and
 * there is no public entry that parses against a schema that was built once, so
 * **every sigil row is "build + parse"** and there is no "prebuilt" row for it.
 * `main()` also does more than the others: it initializes the schema (the part
 * Commander does in `.option()` and `.command()`), parses, dispatches to the
 * matched command's `run()` and resolves with a `RunResult`, and for an error it
 * runs the `beforeError` hooks and, with `errorHandler: false`, rethrows. The
 * schema object is built in `build()` and `init`ed by `main()` on every call;
 * that is why its "build" cannot be separated from the parse. Since SIG-1345 that
 * build still reads and refuses every declaration in the tree, but locks a declared
 * child only when something asks for it, so in `wide-tree` the commands argv does
 * not name are checked and never locked. SIG-1345 also declined a public entry that
 * parses against a schema built once, so there is still no "prebuilt" row.
 *
 * `completion`, `schema` and `updates` are off because no benchmark here is
 * about the commands and the checks `main()` would otherwise add to an app that
 * did not ask for them.
 */
import { main } from '@ttylabs/sigil';

export const name = 'sigil main()';
export const packageName = '@ttylabs/sigil';
export const entry = 'main({ argv, schema })';

const base = { completion: false, schema: false, updates: false };

/** Every handler returns the command that ran and the values it was handed. */
function run({ argv, cmd }) {
  return { command: cmd?.name, argv };
}

/**
 * @param {{ argv: string[], settings?: object }} program
 * @param {string[]} argv
 */
async function parse(program, argv) {
  const result = await main({ argv, schema: program.schema, settings: program.settings });
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}

function treeCommands(nodes) {
  return Object.fromEntries(
    nodes.map((node) => [
      node.name,
      {
        ...(node.options
          ? { options: { '--dry-run': 'Do not write', '--env [name]': 'Where' } }
          : {}),
        ...(node.commands ? { commands: treeCommands(node.commands) } : { run }),
      },
    ])
  );
}

function buildTree(withVerbose, errors = false) {
  return {
    schema: {
      name: tree.name,
      ...base,
      ...(withVerbose ? { options: { '--verbose': 'Say more' } } : {}),
      commands: treeCommands(tree.commands),
    },
    ...(errors ? { settings: { errorHandler: false } } : {}),
  };
}

function shapeTree({ command, argv }, withVerbose) {
  return {
    command,
    dryRun: argv.dryRun ?? false,
    env: argv.env ?? null,
    ...(withVerbose ? { verbose: argv.verbose ?? false } : {}),
  };
}

export const scenarios = {
  flags: {
    build: () => ({
      schema: {
        name: 'app',
        ...base,
        options: {
          '--alpha': 'Alpha',
          '--beta': 'Beta',
          '--gamma': 'Gamma',
          '--delta': 'Delta',
          '--epsilon': 'Epsilon',
          '--host [host]': 'Host',
          '--name [name]': 'Name',
        },
        run,
      },
    }),
    parse,
    shape: ({ argv }) => ({
      alpha: argv.alpha,
      beta: argv.beta,
      gamma: argv.gamma,
      delta: argv.delta,
      epsilon: argv.epsilon,
      host: argv.host ?? null,
      name: argv.name ?? null,
    }),
  },

  typed: {
    /** @param {{ rejecting?: boolean }} [options] */
    build: ({ rejecting = false } = {}) => ({
      schema: {
        name: 'app',
        ...base,
        options: {
          '--port [n]': { desc: 'An int', type: 'int' },
          '--ratio [n]': { desc: 'A number', type: 'number' },
          '--mode [mode]': { desc: 'A mode', choices: typed.modes },
          '--tag [tag]': { desc: 'Repeatable', multiple: true },
        },
        run,
      },
      ...(rejecting ? { settings: { errorHandler: false } } : {}),
    }),
    parse,
    shape: ({ argv }) => ({ port: argv.port, ratio: argv.ratio, mode: argv.mode, tag: argv.tag }),
  },

  subcommands: { build: () => buildTree(false), parse, shape: (raw) => shapeTree(raw, false) },
  inherited: { build: () => buildTree(true), parse, shape: (raw) => shapeTree(raw, true) },

  'wide-tree': {
    build: () => ({
      schema: {
        name: 'app',
        ...base,
        commands: Object.fromEntries(
          wideNames.map((commandName) => [
            commandName,
            {
              options: Object.fromEntries([
                ...wideBooleans.map((option) => [`--${option}`, option]),
                ...wideValued.map((option) => [`--${option} [value]`, option]),
              ]),
              run,
            },
          ])
        ),
      },
    }),
    parse,
    shape: ({ command, argv }) => ({
      command,
      ...Object.fromEntries(wideBooleans.map((option) => [option, argv[option] ?? false])),
      ...Object.fromEntries(wideValued.map((option) => [option, argv[option] ?? null])),
    }),
  },

  variadic: {
    build: () => ({
      schema: {
        name: 'app',
        ...base,
        options: { '--force': 'Force' },
        args: ['<files...>'],
        run,
      },
    }),
    parse,
    shape: ({ argv }) => ({ force: argv.force ?? false, files: argv.files }),
  },

  errors: { build: () => buildTree(false, true), parse },
};

export const na = {};

/** No public entry parses against a schema built once: see the file comment. */
export const prebuilt = false;
