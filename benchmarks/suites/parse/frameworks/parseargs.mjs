/**
 * `node:util`'s `parseArgs()`, the built-in baseline, written as the Node
 * documentation shows: an `options` object and `parseArgs({ args, options })`.
 *
 * Timed entry point: `parseArgs({ args, options })`. It has no commands, no
 * coercion and no `choices`, and none of that is emulated; the scenarios it
 * cannot express are in `na`. Its declaration is a plain object, so building is
 * writing the object.
 */
import { parseArgs } from 'node:util';

export const name = 'util.parseArgs';
export const packageName = 'node:util';
export const entry = 'parseArgs({ args, options })';

function parse(config, argv) {
  return parseArgs({ ...config, args: argv });
}

export const scenarios = {
  flags: {
    build: () => ({
      options: {
        alpha: { type: 'boolean' },
        beta: { type: 'boolean' },
        gamma: { type: 'boolean' },
        delta: { type: 'boolean' },
        epsilon: { type: 'boolean' },
        host: { type: 'string' },
        name: { type: 'string' },
      },
    }),
    parse,
    shape: ({ values }) => ({
      alpha: values.alpha ?? false,
      beta: values.beta ?? false,
      gamma: values.gamma ?? false,
      delta: values.delta ?? false,
      epsilon: values.epsilon ?? false,
      host: values.host ?? null,
      name: values.name ?? null,
    }),
  },

  variadic: {
    build: () => ({ options: { force: { type: 'boolean' } }, allowPositionals: true }),
    parse,
    shape: ({ values, positionals }) => ({ force: values.force ?? false, files: positionals }),
  },
};

export const na = {
  typed:
    'parseArgs returns strings and has no choices list; its `multiple` is the only part of the scenario it has.',
  subcommands: 'parseArgs has no commands.',
  inherited: 'parseArgs has no commands.',
  'wide-tree': 'parseArgs has no commands.',
  errors: 'parseArgs has no commands, so there is no unknown command to refuse.',
};
