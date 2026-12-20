/**
 * Import cost: how long node takes to start, load one component's entry and
 * exit, for each library that has one.
 *
 * Spawned, so the module cache is cold and nothing but the import is being
 * measured. A fixture is a plain `.mjs` file that imports the entry the way its
 * README shows and checks that what it needs is there, so that a package that
 * failed to load fails the run and is not the fastest one. An empty file is in
 * every group as the floor: what node costs before anybody imports anything.
 *
 * sigil is reached by the subpath of the component (`@ttylabs/sigil/components/
 * spinner`), which is how an app imports one and what `sigil add` copies from;
 * the root entry is not the component. Every competitor is imported through the
 * entry its README names, from an ES module: `cli-progress`, `enquirer` and
 * `prompts` are CommonJS, which node loads through its interop, and that is
 * what an ES module that depends on them pays.
 */
import { measureSpawn } from '../../lib/spawn.mjs';
import { fileURLToPath } from 'node:url';

/** @param {string} name */
export function fixture(name) {
  return fileURLToPath(new URL(`./fixtures/${name}.mjs`, import.meta.url));
}

const FLOOR = { name: 'node (empty file)', package: 'node:process', fixture: 'empty' };

/**
 * One group per component: what is imported, by whom.
 *
 * @type {{ scenario: string, description: string, entries: { name: string, package: string, fixture: string, notes?: string }[] }[]}
 */
export const GROUPS = [
  {
    scenario: 'import-spinner',
    description: 'Start node, import the spinner and exit: ora against sigil components/spinner.',
    entries: [
      FLOOR,
      { name: 'ora', package: 'ora', fixture: 'ora' },
      { name: 'sigil components/spinner', package: '@ttylabs/sigil', fixture: 'sigil-spinner' },
    ],
  },
  {
    scenario: 'import-progress',
    description:
      'Start node, import the progress bar and exit: cli-progress against sigil components/progress.',
    entries: [
      FLOOR,
      { name: 'cli-progress', package: 'cli-progress', fixture: 'cli-progress' },
      { name: 'sigil components/progress', package: '@ttylabs/sigil', fixture: 'sigil-progress' },
    ],
  },
  {
    scenario: 'import-table',
    description:
      'Start node, import the table and exit: cli-table3 against sigil components/table.',
    entries: [
      FLOOR,
      { name: 'cli-table3', package: 'cli-table3', fixture: 'cli-table3' },
      { name: 'sigil components/table', package: '@ttylabs/sigil', fixture: 'sigil-table' },
    ],
  },
  {
    scenario: 'import-prompts',
    description:
      'Start node, import the prompts and exit: Inquirer, Clack, Enquirer and prompts against sigil components/prompt.',
    entries: [
      FLOOR,
      { name: '@inquirer/prompts', package: '@inquirer/prompts', fixture: 'inquirer' },
      { name: '@clack/prompts', package: '@clack/prompts', fixture: 'clack' },
      { name: 'enquirer', package: 'enquirer', fixture: 'enquirer' },
      { name: 'prompts', package: 'prompts', fixture: 'prompts' },
      { name: 'sigil components/prompt', package: '@ttylabs/sigil', fixture: 'sigil-prompt' },
    ],
  },
];

/**
 * Measures one group.
 *
 * @param {(typeof GROUPS)[number]} group
 * @param {object} settings - `rounds`, `runs`, `warmup`, `rssRuns` for `measureSpawn()`.
 * @returns {ReturnType<typeof measureSpawn>}
 */
export function measureGroup(group, settings) {
  return measureSpawn({
    commands: group.entries.map((entry) => ({
      name: entry.name,
      command: process.execPath,
      args: [fixture(entry.fixture)],
      // a colour a parent forced on is not what an import costs
      env: { FORCE_COLOR: undefined },
    })),
    ...settings,
  });
}
