/**
 * What is measured: one entry per way an app is written, and what each is
 * checked against.
 *
 * A competitor is a framework *and a way of using it*, and the way is part of the
 * name: Commander is measured eager (what most apps are) and lazy (an `import()` in the
 * action, the common pattern), so a row never says "commander" and leaves the reader
 * to guess which. `entry` is the file node is given, relative to the variant's
 * directory under the run.
 */

/**
 * @typedef {object} Variant
 * @property {string} id - The directory the app is written to.
 * @property {string} name - What a result calls it.
 * @property {string} package - The package it stands for; its version is read.
 * @property {string} entry - What node runs, relative to the app.
 * @property {number} unknownExit - The exit code that framework gives an unknown command.
 * @property {boolean} describesGroups - Whether its root `--help` shows what each group is
 *   for. A routed sigil app lists the names and nothing else until a module is loaded,
 *   which is the design the suite is about, so it is a fact to report and not a failure.
 * @property {'eager' | 'lazy'} loads - What it does with the command modules: every one on
 *   any run (`eager`), or only the one that runs (`lazy`). A test holds each to it.
 * @property {string} [notes]
 */

/** @type {Variant[]} */
export const VARIANTS = [
  {
    id: 'sigil-source',
    name: 'sigil (source, routed)',
    package: '@ttylabs/sigil',
    entry: 'main.js',
    unknownExit: 2,
    describesGroups: false,
    loads: 'lazy',
    notes:
      'A routed commands/ directory run from source. A group is described by its index.js, which is not read until the group is reached, so the root --help lists names only.',
  },
  {
    id: 'sigil-json',
    name: 'sigil (source, commands.json)',
    package: '@ttylabs/sigil',
    entry: 'main.js',
    unknownExit: 2,
    describesGroups: true,
    loads: 'lazy',
    notes:
      'The same routed directory with a commands.json per level, which describes every route without importing a module.',
  },
  {
    id: 'sigil-build',
    name: 'sigil (sigil build)',
    package: '@ttylabs/sigil',
    entry: 'dist/bench-app.mjs',
    unknownExit: 2,
    describesGroups: true,
    loads: 'lazy',
    notes:
      'The output of sigil build: the command tree baked in, the runtime bundled, one chunk per command. Zero dependencies. The build minifies, so each command chunk is about half the size of its stand-in source.',
  },
  {
    id: 'commander-eager',
    name: 'commander (eager)',
    package: 'commander',
    entry: 'index.js',
    unknownExit: 1,
    describesGroups: true,
    loads: 'eager',
    notes:
      'Every command module is imported by the entry, which registers them all before parsing.',
  },
  {
    id: 'commander-lazy',
    name: 'commander (lazy import)',
    package: 'commander',
    entry: 'index.js',
    unknownExit: 1,
    describesGroups: true,
    loads: 'lazy',
    notes:
      'The tree is declared in the entry and an action imports its module when it runs. The tree is written twice, once as declarations and once as modules.',
  },
  {
    id: 'yargs-eager',
    name: 'yargs (eager)',
    package: 'yargs',
    entry: 'index.js',
    unknownExit: 1,
    describesGroups: true,
    loads: 'eager',
    notes:
      'Command modules (command, describe, builder, handler) imported up front. The version is given with .version(): yargs reads it from the nearest package.json to its own install, which here is benchmarks/package.json.',
  },
  {
    id: 'yargs-lazy',
    name: 'yargs (lazy import)',
    package: 'yargs',
    entry: 'index.js',
    unknownExit: 1,
    describesGroups: true,
    loads: 'lazy',
    notes:
      'Nested command() declarations in the entry, whose builders yargs calls only on a match, and a handler that imports its module.',
  },
  {
    id: 'citty-eager',
    name: 'citty (eager)',
    package: 'citty',
    entry: 'index.js',
    unknownExit: 1,
    describesGroups: true,
    loads: 'eager',
    notes: 'defineCommand with subCommands as objects, every module imported up front.',
  },
  {
    id: 'citty-lazy',
    name: 'citty (lazy subCommands)',
    package: 'citty',
    entry: 'index.js',
    unknownExit: 1,
    describesGroups: true,
    loads: 'lazy',
    notes:
      'subCommands as functions that import their module, which citty documents. Showing a group resolves each child it lists, so a --help loads the groups it names.',
  },
  {
    id: 'oclif-plain',
    name: 'oclif (no manifest)',
    package: '@oclif/core',
    entry: 'bin/run.js',
    unknownExit: 2,
    describesGroups: true,
    loads: 'eager',
    notes:
      'A commands/ directory the pattern strategy finds, with no oclif.manifest.json. Without one oclif has to load every command module to learn its flags, whatever was asked.',
  },
  {
    id: 'oclif-manifest',
    name: 'oclif (manifest)',
    package: '@oclif/core',
    entry: 'bin/run.js',
    unknownExit: 2,
    describesGroups: true,
    loads: 'lazy',
    notes: 'The same app after oclif manifest, so a command is loaded only when it runs.',
  },
];

/** The floor: node started, did nothing and exited. Every number sits on top of it. */
export const FLOOR = Object.freeze({
  name: "node -e ''",
  package: 'node:process',
  notes: 'An empty script: what starting node costs before any framework is loaded.',
});
