import { tree, typed, wideBooleans, wideNames, wideValued } from '../scenarios.mjs';
/**
 * Clipanion, written as its README shows: a class per command, `Option.*()`
 * declarations on it, and a `Cli` the classes are registered with.
 *
 * Timed entry point: `cli.process(argv)`, which parses, resolves the command and
 * returns an instance of its class with the options filled in. It does not call
 * `execute()`. The README shows `runExit()` and `run()`, which also execute; the
 * `Cli#process()` method they call is the one that stops before. It compiles the
 * registered commands into a state machine **on every call** (`builder.compile()`
 * in `Cli.js`), so a "prebuilt" Clipanion program is recompiled by each parse and
 * `register()` is not where its build cost is.
 * Building is defining the classes and registering them on a `Cli`; a program
 * does that once at load, and the "build + parse" rows do it every call. The
 * README declares options as class fields, and a field initializer is a
 * constructor assignment, so the classes here are made by a function (fifty of
 * them in the wide tree) with the same declarations in the constructor.
 *
 * Clipanion has no inherited options (a base class declares them again on each
 * command) and so is not given the `inherited` scenario.
 */
import { Cli, Command, Option } from 'clipanion';
import * as t from 'typanion';

export const name = 'clipanion';
export const packageName = 'clipanion';
export const entry = 'cli.process(argv)';

function parse(cli, argv) {
  return cli.process(argv);
}

/**
 * A command class.
 *
 * @param {string[] | symbol} path - The words that select it.
 * @param {(command: any) => void} declare - Puts the `Option.*()` declarations on an instance.
 */
function commandClass(path, declare) {
  return class extends Command {
    static paths = [path];
    static leaf = Array.isArray(path) ? path.at(-1) : undefined;
    constructor() {
      super();
      declare(this);
    }
    async execute() {}
  };
}

/** @param {typeof Command[]} classes */
function register(classes) {
  const cli = new Cli({ binaryName: 'app' });
  for (const command of classes) {
    cli.register(command);
  }
  return cli;
}

/** The leaf commands of the tree, as classes. */
function treeClasses() {
  const classes = [];
  const walk = (node, path) => {
    if (node.commands) {
      for (const child of node.commands) {
        walk(child, [...path, child.name]);
      }
      return;
    }
    classes.push(
      commandClass(path, (command) => {
        if (node.options) {
          command.dryRun = Option.Boolean('--dry-run');
          command.env = Option.String('--env');
        }
      })
    );
  };
  for (const node of tree.commands) {
    walk(node, [node.name]);
  }
  return classes;
}

export const scenarios = {
  flags: {
    build: () =>
      register([
        commandClass(Command.Default, (command) => {
          command.alpha = Option.Boolean('--alpha');
          command.beta = Option.Boolean('--beta');
          command.gamma = Option.Boolean('--gamma');
          command.delta = Option.Boolean('--delta');
          command.epsilon = Option.Boolean('--epsilon');
          command.host = Option.String('--host');
          command.name = Option.String('--name');
        }),
      ]),
    parse,
    shape: (command) => ({
      alpha: command.alpha ?? false,
      beta: command.beta ?? false,
      gamma: command.gamma ?? false,
      delta: command.delta ?? false,
      epsilon: command.epsilon ?? false,
      host: command.host ?? null,
      name: command.name ?? null,
    }),
  },

  typed: {
    build: () =>
      register([
        commandClass(Command.Default, (command) => {
          command.port = Option.String('--port', {
            validator: t.cascade(t.isNumber(), [t.isInteger()]),
          });
          command.ratio = Option.String('--ratio', { validator: t.isNumber() });
          command.mode = Option.String('--mode', { validator: t.isEnum(typed.modes) });
          command.tag = Option.Array('--tag');
        }),
      ]),
    parse,
    shape: (command) => ({
      port: command.port,
      ratio: command.ratio,
      mode: command.mode,
      tag: command.tag,
    }),
  },

  subcommands: {
    build: () => register(treeClasses()),
    parse,
    shape: (command) => ({
      command: command.constructor.leaf,
      dryRun: command.dryRun ?? false,
      env: command.env ?? null,
    }),
  },

  'wide-tree': {
    build: () =>
      register(
        wideNames.map((commandName) =>
          commandClass([commandName], (command) => {
            for (const option of wideBooleans) {
              command[option] = Option.Boolean(`--${option}`);
            }
            for (const option of wideValued) {
              command[option] = Option.String(`--${option}`);
            }
          })
        )
      ),
    parse,
    shape: (command) => ({
      command: command.constructor.leaf,
      ...Object.fromEntries(wideBooleans.map((option) => [option, command[option] ?? false])),
      ...Object.fromEntries(wideValued.map((option) => [option, command[option] ?? null])),
    }),
  },

  variadic: {
    build: () =>
      register([
        commandClass(Command.Default, (command) => {
          command.force = Option.Boolean('--force');
          command.files = Option.Rest();
        }),
      ]),
    parse,
    shape: (command) => ({ force: command.force ?? false, files: command.files }),
  },

  errors: { build: () => register(treeClasses()), parse },
};

export const na = {
  inherited:
    'Clipanion has no inherited options: a base class declares them again on each command.',
};
