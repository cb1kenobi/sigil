/**
 * The spinner scenario: one spinner, a thousand updates of its text, and the
 * line it leaves behind -- on a terminal and on a pipe.
 *
 * Each side is used the way its own README shows: `createSpinner()` and
 * `ora()`, started, given a new `text` a thousand times, and settled with
 * `succeed()`. A terminal is a stream that claims to be one (`fake-tty.mjs`).
 *
 * The one thing neither README shows is a loop that does nothing between two
 * updates, because a real program works between them and a timer paints. Here
 * no timer fires, so `ora` is asked to paint with `render()`, which its README
 * documents as "manually render a new frame", after each assignment: its `text`
 * setter only stores the string. sigil paints from the setter. Both sides then
 * paint a thousand frames, which is the work "a thousand updates" is.
 */
import { assertColoured, ora } from './competitors.mjs';
import { createRig } from './fake-tty.mjs';
import { replay } from './replay.mjs';
import { strip } from '@ttylabs/sigil/ansi';
import { createSpinner } from '@ttylabs/sigil/components/spinner';

/** How many times the text changes. */
export const UPDATES = 1000;

/** The last text, which is what both leave on the screen. */
export const FINAL = 'Done after 1000 steps';

/**
 * @typedef {import('./fake-tty.mjs').Rig} Rig
 * @typedef {{ name: string, package: string, run: (rig: Rig) => void, notes?: string }} SpinnerContender
 */

/** @type {SpinnerContender[]} */
export const contenders = [
  {
    name: 'ora',
    package: 'ora',
    run(rig) {
      // `discardStdin` is off because ora's default touches the real
      // `process.stdin` of whoever runs the benchmark when it is a terminal
      const spinner = ora({ text: 'Step 0', stream: rig.output, discardStdin: false });
      spinner.start();
      for (let i = 1; i <= UPDATES; i++) {
        spinner.text = `Step ${i}`;
        spinner.render();
      }
      spinner.succeed(FINAL);
    },
  },
  {
    name: 'sigil createSpinner()',
    package: '@ttylabs/sigil',
    run(rig) {
      const spinner = createSpinner({ text: 'Step 0', terminal: rig.terminal });
      spinner.start();
      for (let i = 1; i <= UPDATES; i++) {
        spinner.text = `Step ${i}`;
      }
      spinner.succeed(FINAL);
    },
  },
];

/**
 * Runs one contender on a fresh terminal that keeps what it was given.
 *
 * @param {SpinnerContender} contender
 * @param {boolean} isTTY
 * @returns {Rig}
 */
export function runOnce(contender, isTTY) {
  const rig = createRig({ isTTY, retain: true });
  contender.run(rig);
  return rig;
}

/**
 * Throws unless both sides, on a terminal, drew in colour and left the same
 * line on the screen: a mark, then the last text, and nothing else.
 *
 * @param {SpinnerContender[]} [list] - Who is checked. Default both; a test passes a broken one.
 * @returns {void}
 */
export function verify(list = contenders) {
  for (const contender of list) {
    const rig = runOnce(contender, true);
    assertColoured(contender.name, rig.output.text);
    const { lines } = replay(rig.output.text);
    const shown = lines.map((line) => strip(line));
    if (shown.length !== 1 || !/^\S ?Done after 1000 steps$/.test(shown[0])) {
      throw new Error(
        `${contender.name} left ${JSON.stringify(shown)} on the screen, not one line ending in "${FINAL}"`
      );
    }
  }
}
