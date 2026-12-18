/**
 * What every framework in the parsing suite is asked to do.
 *
 * A scenario is an argv, a declaration every framework writes in its own words,
 * and the values the program would read from the result. That last part is
 * what "the same work" means here and it is written down once, as `expected`:
 * a framework's own result is turned into this shape by its `shape()`, which is
 * called by `verify()` and never by a timed function, so the mapping costs
 * nobody anything.
 *
 * The rules that every scenario follows:
 *
 * - **A boolean that was not given is `false`.** sigil always reports it,
 *   Commander and `util.parseArgs` leave it out; neither is the work being
 *   compared.
 * - **A value that was not given is `null`.**
 * - **Strings stay strings unless the scenario is about coercion.** sigil's
 *   default data type is `string`, and Commander, citty and `parseArgs` do not
 *   guess either, so the other frameworks are told to keep a value as typed
 *   (yargs `type: 'string'`) and a framework that cannot is marked n/a for the
 *   scenario and never emulated by hand.
 * - **The handler a command declares does nothing but capture.** Commander and
 *   citty tell a program what matched by calling its action, and sigil by
 *   calling `run()`; each is given a handler that returns what it was handed.
 *   cac validates and calls an action that does nothing; Clipanion's
 *   `process()` returns the match without running anything, and yargs records
 *   the match in the builder of the command that was reached.
 */

/** @typedef {'flags' | 'typed' | 'subcommands' | 'inherited' | 'wide-tree' | 'variadic' | 'errors'} ScenarioName */

/** The seven names, in the order a result lists them. */
export const scenarioNames = [
  'flags',
  'typed',
  'subcommands',
  'inherited',
  'wide-tree',
  'variadic',
  'errors',
];

// -- flags -------------------------------------------------------------------

/** Five booleans and two valued options on one command. */
export const flags = {
  description: 'Five boolean flags and two valued options, on one command.',
  booleans: ['alpha', 'beta', 'gamma', 'delta', 'epsilon'],
  valued: ['host', 'name'],
  argv: ['--alpha', '--gamma', '--epsilon', '--host', 'example.com', '--name', 'widget'],
  expected: {
    alpha: true,
    beta: false,
    gamma: true,
    delta: false,
    epsilon: true,
    host: 'example.com',
    name: 'widget',
  },
  /** A second argv for a program that is reused: nothing of the first may be left in it. */
  other: {
    argv: ['--beta', '--name', 'gadget'],
    expected: {
      alpha: false,
      beta: true,
      gamma: false,
      delta: false,
      epsilon: false,
      host: null,
      name: 'gadget',
    },
  },
};

// -- typed -------------------------------------------------------------------

/** An int, a number, a `choices` list and a repeated option, coerced. */
export const typed = {
  description: 'An int, a number, a choices list and a repeated option, each coerced.',
  modes: ['fast', 'slow', 'balanced'],
  argv: ['--port', '8080', '--ratio', '0.75', '--mode', 'fast', '--tag', 'a', '--tag', 'b'],
  expected: { port: 8080, ratio: 0.75, mode: 'fast', tag: ['a', 'b'] },
  other: {
    argv: ['--port', '7', '--ratio', '1.5', '--mode', 'slow', '--tag', 'z'],
    expected: { port: 7, ratio: 1.5, mode: 'slow', tag: ['z'] },
  },
  /** A value outside `choices`, which every framework that claims `choices` refuses. */
  badArgv: ['--mode', 'bogus'],
};

// -- the command tree --------------------------------------------------------

/**
 * A command tree, as plain data, so that every framework builds the same one:
 * `app` has `db` and `cache`, `db` has `migrate` and `seed`, `migrate` has `up`
 * and `down`. Only `up` takes options (`--dry-run` and `--env <name>`), and a
 * root-level `--verbose` is declared on `app` alone.
 */
export const tree = {
  name: 'app',
  commands: [
    {
      name: 'db',
      commands: [
        {
          name: 'migrate',
          commands: [{ name: 'up', options: true }, { name: 'down' }],
        },
        { name: 'seed' },
      ],
    },
    { name: 'cache', commands: [{ name: 'clear' }] },
  ],
};

/** Three levels of subcommand, and an option on the leaf. */
export const subcommands = {
  description: 'A three-level command tree (app db migrate up) with two options on the leaf.',
  argv: ['db', 'migrate', 'up', '--dry-run', '--env', 'staging'],
  expected: { command: 'up', dryRun: true, env: 'staging' },
  other: {
    argv: ['db', 'migrate', 'down'],
    expected: { command: 'down', dryRun: false, env: null },
  },
};

/** The same tree, with `--verbose` declared on the root and used after the leaf. */
export const inherited = {
  description:
    'The same tree, with a root option (--verbose) used after the subcommand it is not declared on.',
  argv: ['db', 'migrate', 'up', '--dry-run', '--verbose'],
  expected: { command: 'up', dryRun: true, verbose: true, env: null },
  other: {
    argv: ['db', 'seed'],
    expected: { command: 'seed', dryRun: false, verbose: false, env: null },
  },
};

// -- wide tree ---------------------------------------------------------------

/** How many siblings, and how many options each has. */
export const wideCount = 50;
export const wideBooleans = ['o0', 'o1', 'o2', 'o3', 'o4'];
export const wideValued = ['o5', 'o6', 'o7', 'o8', 'o9'];

/** The names `cmd00` to `cmd49`. */
export const wideNames = Array.from(
  { length: wideCount },
  (_, index) => `cmd${String(index).padStart(2, '0')}`
);

/** Fifty sibling commands with ten options each, dispatching to the last one. */
export const wideTree = {
  description: 'Fifty sibling commands with ten options each, dispatching to the last one.',
  argv: ['cmd49', '--o0', '--o3', '--o5', 'x5', '--o9', 'y9'],
  expected: {
    command: 'cmd49',
    o0: true,
    o1: false,
    o2: false,
    o3: true,
    o4: false,
    o5: 'x5',
    o6: null,
    o7: null,
    o8: null,
    o9: 'y9',
  },
  other: {
    argv: ['cmd00', '--o9', 'z', '--o4'],
    expected: {
      command: 'cmd00',
      o0: false,
      o1: false,
      o2: false,
      o3: false,
      o4: true,
      o5: null,
      o6: null,
      o7: null,
      o8: null,
      o9: 'z',
    },
  },
};

// -- variadic ----------------------------------------------------------------

/** A hundred file names, so that the cost of collecting them is the cost measured. */
export const files = Array.from(
  { length: 100 },
  (_, index) => `file${String(index).padStart(3, '0')}.txt`
);

/** `<files...>` with a hundred entries. */
export const variadic = {
  description: 'A variadic <files...> argument given a hundred entries, and one flag.',
  argv: ['--force', ...files],
  expected: { force: true, files },
  other: { argv: ['a.txt', 'b.txt'], expected: { force: false, files: ['a.txt', 'b.txt'] } },
};

// -- errors ------------------------------------------------------------------

/** An unknown command, timed to the point where the error exists. */
export const errors = {
  description:
    'An unknown command on the command tree, timed until the error object exists and not rendered.',
  argv: ['bogus'],
  /** What the error's message must name, whatever else it says. */
  names: 'bogus',
};

/**
 * What a framework's `shape()` has to turn its result into.
 *
 * @param {Record<string, unknown>} values - Keys in any order.
 * @returns {string} A string two shapes can be compared by.
 */
export function canonical(values) {
  return JSON.stringify(
    Object.fromEntries(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1)))
  );
}
