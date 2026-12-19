import { createAnsi, strip } from '@ttylabs/sigil/ansi';
/**
 * Each package, used the way its own README shows, behind one function per
 * operation. An adapter takes the input and returns what the package makes of
 * it; the scenario decides what is compared and how.
 *
 * Every styler is forced to **truecolor** and none detects anything: what is
 * being timed is writing the sequences, not asking the environment how many
 * colors there are. Each package has its own switch for it, and each is used:
 *
 * - sigil: `createAnsi({ level: 3 })`
 * - chalk: `new Chalk({ level: 3 })`
 * - picocolors: `createColors(true)`, which is on or off and has no levels
 * - ansis: `new Ansis(3)`
 * - kleur: `kleur.enabled = true`, again on or off
 * - colorette: `createColors({ useColor: true })`, again on or off
 *
 * picocolors, kleur and colorette write the sixteen basic colors and nothing
 * else, so a truecolor scenario has three competitors and not six.
 */
import { stringWidth } from '@ttylabs/sigil/width';
import { truncate, wrap } from '@ttylabs/sigil/wrap';
import { Ansis } from 'ansis';
import { Chalk } from 'chalk';
import cliTruncate from 'cli-truncate';
import { createColors } from 'colorette';
import fastStringWidth from 'fast-string-width';
import { eastAsianWidth } from 'get-east-asian-width';
import kleur from 'kleur';
import { stripVTControlCharacters } from 'node:util';
import picocolors from 'picocolors';
import sliceAnsi from 'slice-ansi';
import stringWidthPackage from 'string-width';
import stripAnsi from 'strip-ansi';
import wrapAnsi from 'wrap-ansi';

const sigil = createAnsi({ level: 3 });
const chalk = new Chalk({ level: 3 });
const pico = picocolors.createColors(true);
const ansis = new Ansis(3);
kleur.enabled = true;
const colorette = createColors({ useColor: true });

/**
 * @typedef {object} Adapter
 * @property {string} name - What a result calls it.
 * @property {string} package - The package that is installed, for its version.
 * @property {(input: any) => unknown} run
 */

/**
 * The stylers, by what is being written. `inner` is the text a nested style is
 * applied to first, built with the same package's own styler, so that each side
 * composes its own output and none is handed another's.
 *
 * @type {Record<string, Adapter[]>}
 */
export const styling = {
  // one color
  basic: [
    { name: 'sigil', package: '@ttylabs/sigil', run: (t) => sigil.red(t) },
    { name: 'chalk', package: 'chalk', run: (t) => chalk.red(t) },
    { name: 'picocolors', package: 'picocolors', run: (t) => pico.red(t) },
    { name: 'ansis', package: 'ansis', run: (t) => ansis.red(t) },
    { name: 'kleur', package: 'kleur', run: (t) => kleur.red(t) },
    { name: 'colorette', package: 'colorette', run: (t) => colorette.red(t) },
  ],
  // three styles, composed the way each README composes them: a chain where
  // there is one, and nested calls where there is not
  chain: [
    { name: 'sigil', package: '@ttylabs/sigil', run: (t) => sigil.bold.underline.red(t) },
    { name: 'chalk', package: 'chalk', run: (t) => chalk.bold.underline.red(t) },
    {
      name: 'picocolors',
      package: 'picocolors',
      run: (t) => pico.bold(pico.underline(pico.red(t))),
    },
    { name: 'ansis', package: 'ansis', run: (t) => ansis.bold.underline.red(t) },
    { name: 'kleur', package: 'kleur', run: (t) => kleur.bold().underline().red(t) },
    {
      name: 'colorette',
      package: 'colorette',
      run: (t) => colorette.bold(colorette.underline(colorette.red(t))),
    },
  ],
  // a style inside another, with the text after the inner one still the outer's
  nested: [
    {
      name: 'sigil',
      package: '@ttylabs/sigil',
      run: (t) => sigil.red(`error: ${sigil.bold(t)} is not here`),
    },
    {
      name: 'chalk',
      package: 'chalk',
      run: (t) => chalk.red(`error: ${chalk.bold(t)} is not here`),
    },
    {
      name: 'picocolors',
      package: 'picocolors',
      run: (t) => pico.red(`error: ${pico.bold(t)} is not here`),
    },
    {
      name: 'ansis',
      package: 'ansis',
      run: (t) => ansis.red(`error: ${ansis.bold(t)} is not here`),
    },
    {
      name: 'kleur',
      package: 'kleur',
      run: (t) => kleur.red(`error: ${kleur.bold(t)} is not here`),
    },
    {
      name: 'colorette',
      package: 'colorette',
      run: (t) => colorette.red(`error: ${colorette.bold(t)} is not here`),
    },
  ],
  // a 24-bit color, which only three of the six can write
  truecolor: [
    { name: 'sigil', package: '@ttylabs/sigil', run: (t) => sigil.rgb(255, 100, 0)(t) },
    { name: 'chalk', package: 'chalk', run: (t) => chalk.rgb(255, 100, 0)(t) },
    { name: 'ansis', package: 'ansis', run: (t) => ansis.rgb(255, 100, 0)(t) },
  ],
};

/** @type {Adapter[]} */
export const stripping = [
  { name: 'sigil', package: '@ttylabs/sigil', run: (t) => strip(t) },
  { name: 'strip-ansi', package: 'strip-ansi', run: (t) => stripAnsi(t) },
  {
    name: 'util.stripVTControlCharacters',
    package: 'node:util',
    run: (t) => stripVTControlCharacters(t),
  },
];

/**
 * `get-east-asian-width` answers for one code point, so the width of a string
 * is the sum over its code points, which is how its README says to use it. It
 * knows nothing of escape sequences or clusters, so it is only given text
 * without the first and is expected to be wrong about the second.
 *
 * @param {string} text
 * @returns {number}
 */
function perCodePoint(text) {
  let width = 0;
  for (const char of text) {
    width += eastAsianWidth(/** @type {number} */ (char.codePointAt(0)));
  }
  return width;
}

/** @type {{ all: Adapter[], plain: Adapter[] }} */
export const widths = {
  all: [
    { name: 'sigil', package: '@ttylabs/sigil', run: (t) => stringWidth(t) },
    { name: 'string-width', package: 'string-width', run: (t) => stringWidthPackage(t) },
    { name: 'fast-string-width', package: 'fast-string-width', run: (t) => fastStringWidth(t) },
  ],
  // text with no escape sequence in it: the only text a per-code-point lookup can be asked about
  plain: [
    { name: 'sigil', package: '@ttylabs/sigil', run: (t) => stringWidth(t) },
    { name: 'string-width', package: 'string-width', run: (t) => stringWidthPackage(t) },
    { name: 'fast-string-width', package: 'fast-string-width', run: (t) => fastStringWidth(t) },
    { name: 'get-east-asian-width', package: 'get-east-asian-width', run: (t) => perCodePoint(t) },
  ],
};

/**
 * Wrapping. `wrap-ansi` is used with `hard: true`, which is what sigil does
 * unconditionally: a word longer than the line is broken and not left to
 * overflow. Everything else is each package's default.
 *
 * @param {number} width
 * @returns {Adapter[]}
 */
export function wrapping(width) {
  return [
    { name: 'sigil', package: '@ttylabs/sigil', run: (t) => wrap(t, width) },
    { name: 'wrap-ansi', package: 'wrap-ansi', run: (t) => wrapAnsi(t, width, { hard: true }) },
  ];
}

/**
 * Truncating, by where the cut goes. `clip` is a cut with no marker, which
 * `cli-truncate` spells as an empty truncation character and `slice-ansi` as
 * a slice from column 0.
 *
 * @param {'ellipsis' | 'ellipsis-start' | 'ellipsis-middle' | 'clip'} mode
 * @param {number} width
 * @returns {Adapter[]}
 */
export function truncating(mode, width) {
  /** @type {Adapter[]} */
  const adapters = [
    { name: 'sigil', package: '@ttylabs/sigil', run: (t) => truncate(t, width, mode) },
  ];
  if (mode === 'clip') {
    adapters.push(
      {
        name: 'cli-truncate',
        package: 'cli-truncate',
        run: (t) => cliTruncate(t, width, { truncationCharacter: '' }),
      },
      { name: 'slice-ansi', package: 'slice-ansi', run: (t) => sliceAnsi(t, 0, width) }
    );
  } else {
    const position = { ellipsis: 'end', 'ellipsis-start': 'start', 'ellipsis-middle': 'middle' }[
      mode
    ];
    adapters.push({
      name: 'cli-truncate',
      package: 'cli-truncate',
      run: (t) => cliTruncate(t, width, { position }),
    });
  }
  return adapters;
}
