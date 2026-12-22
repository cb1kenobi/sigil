/**
 * The competitors, and the one process-wide setting they all read: colour.
 *
 * Every styler decides from the environment -- `FORCE_COLOR`, `NO_COLOR`, and
 * whether the process's own stdout is a terminal -- so the answer would
 * otherwise depend on whether whoever ran the benchmark did so from a terminal
 * or from a pipe, and a table of figures would be one thing in each. Some read it
 * once, at import, and some every time they draw (cli-table3's does), so setting
 * it for the imports alone is not enough: `forceTruecolor()` is held for as long
 * as anything is drawn, and `withTruecolor()` is the way a suite holds it. It is
 * put back afterwards, so a later suite in the same process -- and the processes
 * a spawn suite starts -- see the environment they were given.
 *
 * Importing this module loads every competitor, with truecolor forced for the
 * loading, from a top-level `await` so that importing it is enough, from the suite and from
 * its tests alike. A package another suite in the same process imported first
 * keeps the answer it made then; every check that depends on colour reads the
 * output and fails loudly (`assertColoured()`), so a run that did not get colour
 * is a failure and not a quiet difference.
 *
 * chalk is the one where that is not enough, because ora draws its frame with
 * chalk's default instance and the primitives suite imports chalk too: in a run
 * of both from a pipe, chalk had already decided on no colour by the time ora was
 * loaded, so ora drew its spinner plain while sigil drew it cyan. So the level of
 * the chalk ora resolves is set while colour is held, as `FORCE_COLOR` is.
 */

import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FORCED = ['FORCE_COLOR', 'NO_COLOR', 'NODE_DISABLE_COLORS', 'TERM'];

/**
 * The chalk instance ora draws with, once it is loaded.
 *
 * @type {{ level: number } | undefined}
 */
export let oraChalk;

/**
 * Forces truecolor on for this process.
 *
 * @returns {() => void} Puts the environment back as it was.
 */
export function forceTruecolor() {
  const saved = Object.fromEntries(FORCED.map((key) => [key, process.env[key]]));
  process.env.FORCE_COLOR = '3';
  delete process.env.NO_COLOR;
  delete process.env.NODE_DISABLE_COLORS;
  // kleur, which `prompts` draws with, is off under `TERM=dumb` whatever `FORCE_COLOR`
  // says, so a dumb terminal is a capable one for as long as this is held
  if (process.env.TERM === 'dumb') {
    process.env.TERM = 'xterm-256color';
  }
  const chalk = oraChalk;
  const level = chalk?.level;
  if (chalk !== undefined) {
    chalk.level = 3;
  }
  return () => {
    if (chalk !== undefined && level !== undefined) {
      chalk.level = level;
    }
    for (const key of FORCED) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  };
}

/**
 * @template T
 * @param {() => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
export async function withTruecolor(fn) {
  const restore = forceTruecolor();
  try {
    return await fn();
  } finally {
    restore();
  }
}

const loaded = await withTruecolor(async () => {
  const [ora, cliProgress, cliTable3, inquirer, clack, enquirer, prompts] = await Promise.all([
    import('ora'),
    import('cli-progress'),
    import('cli-table3'),
    import('@inquirer/prompts'),
    import('@clack/prompts'),
    import('enquirer'),
    import('prompts'),
  ]);
  return {
    ora: ora.default,
    cliProgress: cliProgress.default,
    Table: cliTable3.default,
    inquirer,
    clack,
    Enquirer: enquirer.default,
    prompts: prompts.default,
  };
});

export const { ora, cliProgress, Table, inquirer, clack, Enquirer, prompts } = loaded;

// resolved from ora, so that it is ora's chalk whichever copy that is
oraChalk = (
  await import(
    pathToFileURL(createRequire(fileURLToPath(import.meta.resolve('ora'))).resolve('chalk')).href
  )
).default;

/**
 * Whether a string holds a styling (SGR) sequence, `ESC [ ... m`. A cursor
 * move is an escape sequence too, which is why this is not a search for `ESC [`.
 *
 * @param {string} written
 * @returns {boolean}
 */
export function hasColour(written) {
  const esc = String.fromCharCode(0x1b);
  for (let at = written.indexOf(esc + '['); at !== -1; at = written.indexOf(esc + '[', at + 2)) {
    let end = at + 2;
    while (end < written.length && /[0-9;:]/.test(written[end])) {
      end++;
    }
    if (written[end] === 'm') {
      return true;
    }
  }
  return false;
}

/**
 * Throws unless a TTY run's output carries a styling sequence. It is how a
 * competitor that did not get colour is caught: its output would be plain text,
 * and the comparison with a coloured sigil would be a different one.
 *
 * @param {string} label - Who wrote it.
 * @param {string} written - What it wrote.
 */
export function assertColoured(label, written) {
  if (!hasColour(written)) {
    throw new Error(`${label} wrote no colour, so truecolor was not forced on for it`);
  }
}
