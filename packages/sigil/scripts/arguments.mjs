/**
 * Reads the command line of a script that is run by hand, so that
 * `layout-measure.mjs` and `stress-allocation.mjs` take their arguments one way.
 *
 * A script has no `Schema` to hand to `main()` (it is a few lines of plain node, run
 * from a checkout that may be older than the parser), so this is the whole of what
 * either needs: `--name value` and `--name=value` are the same, a value that is
 * missing is said so rather than read as `undefined`, a whole number is checked
 * against its own lower bound, `-h` and `--help` ask for the usage, and anything
 * else that starts with a dash is an error rather than a path.
 *
 * @param {string[]} argv - Everything after the script's name.
 * @param {Record<string, { min: number } | { string: true }>} options - The options by
 *   name, without the dashes: `{ min }` for a whole number of at least that, and
 *   `{ string: true }` for any text.
 * @returns {{ help: boolean, positional: string[], values: Record<string, number | string> }}
 */
export function readArguments(argv, options) {
  const positional = [];
  const values = {};
  // asked for before anything is checked, so that `--help` answers even beside a mistake
  if (argv.includes('-h') || argv.includes('--help')) {
    return { help: true, positional, values };
  }

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (!arg.startsWith('-')) {
      positional.push(arg);
      continue;
    }
    const equals = arg.indexOf('=');
    const name = arg.startsWith('--') ? arg.slice(2, equals === -1 ? undefined : equals) : '';
    if (!Object.hasOwn(options, name)) {
      throw new Error(`unknown option ${equals === -1 ? arg : arg.slice(0, equals)}`);
    }

    let text = equals === -1 ? undefined : arg.slice(equals + 1);
    if (text === undefined) {
      text = argv[++index];
      if (text === undefined) {
        throw new Error(`--${name} needs a value`);
      }
    }

    const option = options[name];
    if ('string' in option) {
      values[name] = text;
      continue;
    }
    const value = Number(text);
    if (text.trim() === '' || !Number.isInteger(value) || value < option.min) {
      const bound =
        option.min === 0 ? '' : option.min === 1 ? ' above zero' : ` of ${option.min} or more`;
      throw new Error(`--${name} takes a whole number${bound}`);
    }
    values[name] = value;
  }
  return { help: false, positional, values };
}
