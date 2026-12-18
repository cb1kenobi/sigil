import { files, flags } from '../scenarios.mjs';
/**
 * The raw tokenizers: minimist, mri and yargs-parser. They take an argv and a
 * few hints and return an object. They have no commands, no `choices` and no
 * validation, so they do less work than any framework in the main tables, and
 * their numbers are a floor to read those against and are never put in the same
 * table.
 *
 * Each is used as its own README shows. They guess a number from a numeric
 * string, which is why the `typed` scenario here compares what a tokenizer
 * produces with no declaration for it (an int and a number, and a repeated option
 * as an array), and says in the result that nothing was validated.
 */
import minimist from 'minimist';
import mri from 'mri';
import yargsParser from 'yargs-parser';

const stringOptions = flags.valued;
const booleanOptions = flags.booleans;

/** Each hint object is written inside `build()`, as a program writes it. */
function tokenizer(name, packageName, entry, call) {
  return {
    name,
    packageName,
    entry,
    scenarios: {
      flags: {
        build: () => ({ boolean: [...booleanOptions], string: [...stringOptions] }),
        parse: (hints, argv) => call(argv, hints),
        shape: (values) => ({
          alpha: values.alpha ?? false,
          beta: values.beta ?? false,
          gamma: values.gamma ?? false,
          delta: values.delta ?? false,
          epsilon: values.epsilon ?? false,
          host: values.host ?? null,
          name: values.name ?? null,
        }),
      },
      typed: {
        build: () => ({ string: ['mode'] }),
        parse: (hints, argv) => call(argv, hints),
        shape: (values) => ({
          port: values.port,
          ratio: values.ratio,
          mode: values.mode,
          tag: values.tag,
        }),
      },
      variadic: {
        build: () => ({ boolean: ['force'] }),
        parse: (hints, argv) => call(argv, hints),
        shape: (values) => ({ force: values.force ?? false, files: values._ }),
      },
    },
    na: {},
  };
}

export const tokenizers = [
  tokenizer('minimist', 'minimist', 'minimist(argv, options)', (argv, hints) =>
    minimist(argv, hints)
  ),
  tokenizer('mri', 'mri', 'mri(argv, options)', (argv, hints) => mri(argv, hints)),
  tokenizer('yargs-parser', 'yargs-parser', 'yargsParser(argv, options)', (argv, hints) =>
    yargsParser(argv, hints)
  ),
];
void files;
