/**
 * The five things a user does to a CLI, and what each must print before its
 * time is worth anything.
 *
 * The output of `--help` differs by design, so a check is not a comparison of
 * text. It asks that a run printed what the command is *for*: the version, the
 * name of every group and (where the framework knows it) what each is for, the
 * description and the options of the leaf, the one line a leaf prints, and a
 * non-zero exit with the word that was not a command.
 */
import { APP, LEAF_OPTIONS, ranLine } from './tree.mjs';

/** What a terminal would not show: SGR codes, which some frameworks write whatever the stream is. */
const SGR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** The word an unknown-command run is given. */
export const UNKNOWN = 'nope';

/**
 * @typedef {import('./variants.mjs').Variant} Variant
 * @typedef {{ code: number | null, stdout: string, stderr: string }} Output
 *
 * @typedef {object} Scenario
 * @property {string} id - Lower case and dashes: it is in the result's file name.
 * @property {string} description
 * @property {string[]} argv
 * @property {(variant: Variant) => number} exitFor - The exit code it must have.
 * @property {(out: Output, variant: Variant) => string[]} problems - Empty when it printed what it should.
 */

/** @param {Output} out */
const text = (out) => `${out.stdout}\n${out.stderr}`.replace(SGR, '');

/**
 * The scenarios for a tree.
 *
 * @param {import('./tree.mjs').Group} tree
 * @param {import('./tree.mjs').Leaf} leaf - The leaf the last three use.
 * @returns {Scenario[]}
 */
export function scenarios(tree, leaf) {
  const missing = (haystack, needles) =>
    needles.filter((needle) => !haystack.includes(needle)).map((needle) => `no "${needle}"`);
  return [
    {
      id: 'version',
      description: 'Print the version.',
      argv: ['--version'],
      exitFor: () => 0,
      problems: (out) => missing(text(out), [APP.version]),
    },
    {
      id: 'help-root',
      description: 'Print the help of the whole app, which names every top-level group.',
      argv: ['--help'],
      exitFor: () => 0,
      problems: (out, variant) =>
        missing(text(out), [
          ...tree.children.map((group) => group.name),
          ...(variant.describesGroups ? tree.children.map((group) => group.desc) : []),
        ]),
    },
    {
      id: 'help-leaf',
      description: `Print the help of ${leaf.path.join(' ')}, three levels down.`,
      argv: [...leaf.path, '--help'],
      exitFor: () => 0,
      problems: (out) =>
        missing(text(out), [
          leaf.desc,
          `--${LEAF_OPTIONS.flag.long}`,
          `--${LEAF_OPTIONS.value.long}`,
        ]),
    },
    {
      id: 'run-leaf',
      description: `Run ${leaf.path.join(' ')} with both its options, which prints one line.`,
      argv: [...leaf.path, `--${LEAF_OPTIONS.flag.long}`, `--${LEAF_OPTIONS.value.long}`, 'prod'],
      exitFor: () => 0,
      problems: (out) => [
        ...(out.stdout.trim() === ranLine(leaf)
          ? []
          : [`stdout was ${JSON.stringify(out.stdout)}, not ${JSON.stringify(ranLine(leaf))}`]),
        ...(out.stderr.trim() === ''
          ? []
          : [`stderr was ${JSON.stringify(out.stderr.trim().slice(0, 200))}`]),
      ],
    },
    {
      id: 'unknown-command',
      description: `Run a command that does not exist (${UNKNOWN}), which must fail and name it.`,
      argv: [UNKNOWN],
      exitFor: (variant) => variant.unknownExit,
      problems: (out) => missing(text(out), [UNKNOWN]),
    },
  ];
}
