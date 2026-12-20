/**
 * The stacks the footprint suite compares, and what it imports from each.
 *
 * A **stack** is what gets installed into one empty directory: a `stacks/<id>/` directory
 * holding a `package.json` and a `package-lock.json` for what comes from the registry,
 * and, for sigil and its toolchain, a tarball packed from this checkout and put on top.
 * A **scenario** compares contenders, each of which is a stack and the entry points a
 * program using it would import.
 */

/**
 * @typedef {object} Stack
 * @property {string} id - Names the install directory.
 * @property {string} [source] - A directory under `stacks/` with the lockfile; none for sigil,
 *   which has no dependency to lock.
 * @property {('sigil' | 'cli' | 'mcp' | 'pty')[]} [tarballs] - Packages of this checkout installed on top.
 *
 * @typedef {object} Contender
 * @property {string} name - The result's name for it.
 * @property {string} stack - A {@link Stack}'s `id`.
 * @property {string} package - The package whose version the result records.
 * @property {string[]} entries - What one program importing the stack would `import`.
 * @property {string[]} [command] - A command to run instead of importing `entries`, from the
 *   install directory: arguments of node.
 * @property {boolean} [footprint] - Whether the row carries the stack's weight. Default true.
 * @property {string} [notes] - What this side does that another does not.
 *
 * @typedef {object} ScenarioDefinition
 * @property {string} name - Lower case, digits and dashes.
 * @property {string} description
 * @property {Contender[]} contenders
 * @property {string[]} notes
 */

/** @type {Stack[]} */
export const stacks = [
  { id: 'sigil', tarballs: ['sigil'] },
  { id: 'commander', source: 'commander' },
  { id: 'yargs', source: 'yargs' },
  { id: 'oclif', source: 'oclif' },
  { id: 'cac', source: 'cac' },
  { id: 'citty', source: 'citty' },
  { id: 'typical-cli', source: 'typical-cli' },
  { id: 'ink-app', source: 'ink-app' },
  { id: 'toolchain', source: 'toolchain', tarballs: ['cli', 'mcp', 'pty', 'screenshot', 'sigil'] },
];

/**
 * What an import of sigil costs is the **static** graph of the entry: `main()` reaches the
 * parser and the help screen through `await import()`, so a program that imports the root
 * and calls nothing has loaded far less than commander has when its `import` returns. That is
 * how sigil is built and it is a real difference in what start-up costs, and it is also a
 * difference in *when* work happens, which is why every import result says so.
 */
const IMPORT_NOTE =
  'Import time is the time to load the entry points and exit. sigil loads its parser and help screen ' +
  'at main(), through a dynamic import, so its import is less work than a package that does everything ' +
  'at load; the cold-start suite times a command through main().';

/** @type {ScenarioDefinition[]} */
export const scenarios = [
  {
    name: 'parser-only',
    description:
      'The packages a CLI needs to parse its arguments, installed alone, and the time to import them.',
    contenders: [
      {
        name: '@ttylabs/sigil',
        stack: 'sigil',
        package: '@ttylabs/sigil',
        entries: ['@ttylabs/sigil'],
        notes: 'The root entry, which is the parser, help, ANSI styling and wrapping.',
      },
      { name: 'commander', stack: 'commander', package: 'commander', entries: ['commander'] },
      {
        name: 'yargs',
        stack: 'yargs',
        package: 'yargs',
        entries: ['yargs', 'yargs/helpers'],
        notes: 'Its README imports `yargs` and `yargs/helpers`.',
      },
      { name: '@oclif/core', stack: 'oclif', package: '@oclif/core', entries: ['@oclif/core'] },
      { name: 'cac', stack: 'cac', package: 'cac', entries: ['cac'] },
      { name: 'citty', stack: 'citty', package: 'citty', entries: ['citty'] },
    ],
    notes: [IMPORT_NOTE],
  },
  {
    name: 'typical-cli',
    description:
      'A CLI with colour, a spinner, a table, prompts, a .env file and debug logging: sigil, ' +
      'against the seven packages that usually supply them.',
    contenders: [
      {
        name: '@ttylabs/sigil',
        stack: 'sigil',
        package: '@ttylabs/sigil',
        // the parser, dotenv and debug are the root; chalk's job is `/ansi`; ora, cli-table3
        // and @inquirer/prompts are `/components`
        entries: ['@ttylabs/sigil', '@ttylabs/sigil/ansi', '@ttylabs/sigil/components'],
        notes:
          'The root (parser, `.env` loading, debug logging), `/ansi` and `/components`. The same install is every sigil row here.',
      },
      {
        name: 'commander + chalk + ora + cli-table3 + @inquirer/prompts + dotenv + debug',
        stack: 'typical-cli',
        package: 'commander',
        entries: [
          'commander',
          'chalk',
          'ora',
          'cli-table3',
          '@inquirer/prompts',
          'dotenv',
          'debug',
        ],
      },
    ],
    notes: [IMPORT_NOTE],
  },
  {
    name: 'full-screen',
    description:
      'A full-screen terminal app: sigil, against Ink and React with the input components Ink points to.',
    contenders: [
      {
        name: '@ttylabs/sigil',
        stack: 'sigil',
        package: '@ttylabs/sigil',
        // runApp(), the components an app draws with, and the JSX runtime an app written in JSX
        // imports, which is what react's own `react/jsx-runtime` is to an Ink app
        entries: ['@ttylabs/sigil/app', '@ttylabs/sigil/components', '@ttylabs/sigil/jsx-runtime'],
        notes:
          '`/app` (`runApp()`), `/components` and `/jsx-runtime`. The same install as every sigil row.',
      },
      {
        name: 'ink + react + ink-text-input + ink-select-input',
        stack: 'ink-app',
        package: 'ink',
        entries: ['ink', 'react', 'ink-text-input', 'ink-select-input'],
        notes:
          'Imported with NODE_ENV=production, which is what React and Ink recommend; the development build is larger.',
      },
    ],
    notes: [IMPORT_NOTE],
  },
  {
    name: 'toolchain',
    description:
      'What the sigil toolchain weighs and costs to start. It is a devDependency of an app, and is ' +
      'reported on its own and not set against a runtime stack.',
    contenders: [
      {
        name: '@ttylabs/cli --version',
        stack: 'toolchain',
        package: '@ttylabs/cli',
        entries: [],
        command: ['node_modules/@ttylabs/cli/dist/sigil.mjs', '--version'],
        notes:
          'A devDependency: it builds and packages an app and is not part of what the app ships.',
      },
      {
        name: 'rolldown + oxc-parser + node-pty',
        stack: 'toolchain',
        package: 'rolldown',
        entries: ['rolldown', 'oxc-parser', '@lydell/node-pty'],
        footprint: false,
        notes:
          'What `sigil build` loads, and the pty `sigil mcp` drives an app through: the same install as the row above.',
      },
    ],
    notes: [
      'Not compared with a runtime stack: the toolchain is installed once on a developer machine or in CI, and what an app ships is built by it and has no dependencies.',
    ],
  },
];

/**
 * The entries of `@ttylabs/sigil` the per-subpath scenario measures: every public subpath
 * but the per-component ones (`./components/<name>`, ninety-nine of them, which an app imports
 * one at a time and which `./components` re-exports) and `./internal/*`, which are for the
 * toolchain.
 *
 * @param {Record<string, unknown>} exportsMap - `exports` from sigil's `package.json`.
 * @returns {string[]} Subpaths: `.`, `./ansi`.
 */
export function publicSubpaths(exportsMap) {
  return Object.keys(exportsMap).filter(
    (key) =>
      key !== './package.json' && !key.startsWith('./components/') && !key.startsWith('./internal/')
  );
}
