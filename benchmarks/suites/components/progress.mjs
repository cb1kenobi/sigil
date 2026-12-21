/**
 * The progress scenario: one bar, a thousand updates of its value, and the
 * bar it leaves behind -- on a terminal and on a pipe.
 *
 * `createProgress()` and cli-progress's `SingleBar`, each with the text and
 * layout its own documentation shows, and the same forty columns of bar.
 * What they do between two updates differs by design and is the point of
 * measuring the bytes as well as the time: sigil asks for a frame on an update
 * only when what the bar would draw differs from what it last asked for (a
 * forty-cell bar writes something on 121 of a thousand updates and the rest are
 * not frames, SIG-1338), and cli-progress records the value and paints from a
 * timer at ten frames a second at most, which in a loop that never yields is the
 * first and the last. Nothing in cli-progress's options paints on every update,
 * so there is no setting that would make the two do the same work, and the result
 * says so.
 */
import { assertColoured, cliProgress } from './competitors.mjs';
import { createRig } from './fake-tty.mjs';
import { replay } from './replay.mjs';
import { strip } from '@ttylabs/sigil/ansi';
import { createProgress } from '@ttylabs/sigil/components/progress';

/** How many updates, and the total they add up to. */
export const UPDATES = 1000;

/** The bar's width in columns, the same on both sides. */
export const BAR_WIDTH = 40;

/**
 * @typedef {import('./fake-tty.mjs').Rig} Rig
 * @typedef {{ name: string, package: string, coloured: boolean, pipeLines: string[], run: (rig: Rig) => void }} ProgressContender
 */

/** @type {ProgressContender[]} */
export const contenders = [
  {
    name: 'cli-progress',
    package: 'cli-progress',
    // its default format has no colour in it: colour is something a caller adds
    coloured: false,
    // a bar is a terminal's, and cli-progress writes nothing where there is none
    pipeLines: [],
    run(rig) {
      const bar = new cliProgress.SingleBar(
        {
          stream: rig.output,
          format: 'Download [{bar}] {percentage}%',
          barsize: BAR_WIDTH,
          hideCursor: true,
        },
        cliProgress.Presets.shades_classic
      );
      bar.start(UPDATES, 0);
      for (let i = 1; i <= UPDATES; i++) {
        bar.update(i);
      }
      bar.stop();
    },
  },
  {
    name: 'sigil createProgress()',
    package: '@ttylabs/sigil',
    coloured: true,
    // a line every ten percent, which is what a log can hold
    pipeLines: Array.from({ length: 11 }, (_, i) => `Download ${i * 10}%`),
    run(rig) {
      const bar = createProgress({
        text: 'Download',
        total: UPDATES,
        barWidth: BAR_WIDTH,
        terminal: rig.terminal,
      });
      for (let i = 1; i <= UPDATES; i++) {
        bar.current = i;
      }
      bar.done();
    },
  },
];

/**
 * Runs one contender on a fresh terminal that keeps what it was given.
 *
 * @param {ProgressContender} contender
 * @param {boolean} isTTY
 * @returns {Rig}
 */
export function runOnce(contender, isTTY) {
  const rig = createRig({ isTTY, retain: true });
  contender.run(rig);
  return rig;
}

/**
 * Throws unless both sides did the work the scenario times.
 *
 * On a terminal: left a full bar on one line, the label, forty columns of the
 * filled character, 100%. On a pipe: wrote exactly the lines that side documents
 * for one (cli-progress none, sigil one every ten percent).
 *
 * @param {ProgressContender[]} [list] - Who is checked. Default both; a test passes a broken one.
 * @param {{ isTTY?: boolean }} [options] - Which stream. Default a terminal.
 * @returns {void}
 */
export function verify(list = contenders, { isTTY = true } = {}) {
  for (const contender of list) {
    const rig = runOnce(contender, isTTY);
    if (!isTTY) {
      const written = strip(rig.output.text)
        .split('\n')
        .filter((line) => line !== '');
      if (written.join('\n') !== contender.pipeLines.join('\n')) {
        throw new Error(
          `${contender.name} wrote ${JSON.stringify(written)} to a pipe, not ${JSON.stringify(contender.pipeLines)}`
        );
      }
      continue;
    }
    if (contender.coloured) {
      assertColoured(contender.name, rig.output.text);
    }
    const shown = replay(rig.output.text).lines.map((line) => strip(line));
    const bar = '█'.repeat(BAR_WIDTH);
    const expected = new RegExp(`^Download \\[?${bar}\\]? 100%$`);
    if (shown.length !== 1 || !expected.test(shown[0])) {
      throw new Error(
        `${contender.name} left ${JSON.stringify(shown)} on the screen, not "Download ${bar} 100%"`
      );
    }
  }
}
