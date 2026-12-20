import { tree, wideBooleans, wideNames, wideValued } from '../scenarios.mjs';
/**
 * citty, written as its README shows: `defineCommand()` with `args` and
 * `subCommands`, and `runMain()`; here `runCommand()`, which is what `runMain()`
 * calls once it has read `process.argv` and before it renders an error.
 *
 * Timed entry point: `runCommand(command, { rawArgs })`, which parses, finds the
 * sub command and calls `run()`. `run()` here returns the arguments it was given.
 * citty's declarations are plain objects, so "building" is writing the objects.
 *
 * What citty cannot say is in `na`: no number type, no repeated option and no
 * variadic positional (a positional is one value), and options are not inherited
 * by a sub command, so a root option used after a sub command is not the same
 * option and is not emulated by declaring it again.
 */
import { defineCommand, runCommand } from 'citty';

export const name = 'citty';
export const packageName = 'citty';
export const entry = 'runCommand(command, { rawArgs })';

async function parse({ command, out }, argv) {
  await runCommand(command, { rawArgs: argv });
  return out.value;
}

/**
 * Every `run()` records the command's name and the arguments it was given: a
 * sub command's result is not passed back up by `runCommand()`.
 */
function leaf(commandName, args, out) {
  return defineCommand({
    meta: { name: commandName, description: `The ${commandName} command` },
    args,
    run: ({ args: parsed }) => {
      out.value = { command: commandName, args: parsed };
    },
  });
}

function treeNode(node, out) {
  if (node.commands) {
    return defineCommand({
      meta: { name: node.name, description: `The ${node.name} command` },
      subCommands: Object.fromEntries(
        node.commands.map((child) => [child.name, treeNode(child, out)])
      ),
    });
  }
  return leaf(
    node.name,
    node.options ? { 'dry-run': { type: 'boolean' }, env: { type: 'string' } } : {},
    out
  );
}

function buildTree() {
  const out = { value: undefined };
  return {
    out,
    command: defineCommand({
      meta: { name: tree.name, description: 'The app' },
      subCommands: Object.fromEntries(
        tree.commands.map((child) => [child.name, treeNode(child, out)])
      ),
    }),
  };
}

export const scenarios = {
  flags: {
    build() {
      const out = { value: undefined };
      return {
        out,
        command: leaf(
          'app',
          {
            alpha: { type: 'boolean' },
            beta: { type: 'boolean' },
            gamma: { type: 'boolean' },
            delta: { type: 'boolean' },
            epsilon: { type: 'boolean' },
            host: { type: 'string' },
            name: { type: 'string' },
          },
          out
        ),
      };
    },
    parse,
    shape: ({ args }) => ({
      alpha: args.alpha ?? false,
      beta: args.beta ?? false,
      gamma: args.gamma ?? false,
      delta: args.delta ?? false,
      epsilon: args.epsilon ?? false,
      host: args.host ?? null,
      name: args.name ?? null,
    }),
  },

  subcommands: {
    build: buildTree,
    parse,
    shape: ({ command, args }) => ({
      command,
      dryRun: args['dry-run'] ?? false,
      env: args.env ?? null,
    }),
  },

  'wide-tree': {
    build() {
      const out = { value: undefined };
      const options = {
        ...Object.fromEntries(wideBooleans.map((option) => [option, { type: 'boolean' }])),
        ...Object.fromEntries(wideValued.map((option) => [option, { type: 'string' }])),
      };
      return {
        out,
        command: defineCommand({
          meta: { name: 'app', description: 'The app' },
          subCommands: Object.fromEntries(
            wideNames.map((commandName) => [commandName, leaf(commandName, options, out)])
          ),
        }),
      };
    },
    parse,
    shape: ({ command, args }) => ({
      command,
      ...Object.fromEntries(wideBooleans.map((option) => [option, args[option] ?? false])),
      ...Object.fromEntries(wideValued.map((option) => [option, args[option] ?? null])),
    }),
  },

  errors: { build: buildTree, parse },
};

export const na = {
  typed:
    'citty has no number type and no repeated option, so the scenario cannot be written in it.',
  inherited:
    'citty does not inherit options: a root option used after a sub command is a different option on the sub command.',
  variadic: 'a citty positional is one value, and there is no variadic one.',
};
