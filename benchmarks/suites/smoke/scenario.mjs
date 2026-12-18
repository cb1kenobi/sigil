/**
 * The smoke scenario: three flags, parsed twice.
 *
 * One argv, and each side declares the same three options the way its own
 * documentation does. Both sides read every value as a string, which is what
 * `util.parseArgs` returns for a `string` option and what sigil's default data
 * type is, so neither side is asked to coerce something the other leaves alone.
 */
import { main } from '@ttylabs/sigil';
import { parseArgs } from 'node:util';

/** What both sides are given. */
export const argv = ['--verbose', '--port', '8080', '--name', 'widget'];

/** The same argv in short form, for the correctness test: `-v` is `--verbose`. */
export const shortArgv = ['-v', '--port', '8080', '--name', 'widget'];

/** What both sides must come back with, after `normalize()`. */
export const expected = { verbose: true, port: '8080', name: 'widget' };

const parseArgsOptions = {
  verbose: { type: 'boolean', short: 'v' },
  port: { type: 'string' },
  name: { type: 'string' },
};

/**
 * sigil's declaration of the same three options. `completion`, `schema` and
 * `updates` are off because no benchmark is about them; each is a command or a
 * check `main()` would otherwise add to an app that did not ask.
 */
const sigilSchema = {
  name: 'smoke',
  completion: false,
  schema: false,
  updates: false,
  options: {
    '--verbose, -v': 'Say more',
    '--port [n]': 'A port',
    '--name [n]': 'A name',
  },
  run({ argv: parsed }) {
    return parsed;
  },
};

/**
 * `util.parseArgs`, called as its documentation shows.
 *
 * @param {string[]} args - The argv.
 * @returns {Record<string, unknown>} The parsed values.
 */
export function runParseArgs(args) {
  return parseArgs({ args, options: parseArgsOptions }).values;
}

/**
 * sigil's `main()`, which is the entry an app calls. It does more than
 * `parseArgs`: it builds the schema, dispatches a command and resolves with a
 * result, and the report says so.
 *
 * @param {string[]} args - The argv.
 * @returns {Promise<Record<string, unknown>>} The parsed values.
 */
export async function runSigil(args) {
  const result = await main({ argv: args, schema: sigilSchema });
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}

/**
 * The three values both sides must agree on, and nothing else: sigil also
 * reports the flags that were not given, as `false`, which `parseArgs` omits.
 *
 * @param {Record<string, unknown>} values - What a side returned.
 * @returns {{ verbose: unknown, port: unknown, name: unknown }}
 */
export function normalize(values) {
  return { verbose: values.verbose ?? false, port: values.port, name: values.name };
}

/**
 * Throws unless both sides produce the same three values for both spellings of
 * the argv. The bench runs it before it times anything, and the correctness test
 * runs it too, so the two cannot come to mean different things.
 *
 * @returns {Promise<void>}
 */
export async function verify() {
  for (const args of [argv, shortArgv]) {
    const theirs = normalize(runParseArgs(args));
    const ours = normalize(await runSigil(args));
    for (const [label, got] of [
      ['util.parseArgs', theirs],
      ['sigil main()', ours],
    ]) {
      if (JSON.stringify(got) !== JSON.stringify(expected)) {
        throw new Error(
          `${label} parsed ${args.join(' ')} as ${JSON.stringify(got)}, not ${JSON.stringify(expected)}`
        );
      }
    }
  }
}
