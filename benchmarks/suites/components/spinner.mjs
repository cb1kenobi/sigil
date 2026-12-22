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
import { assertColoured, hasColour, ora } from './competitors.mjs';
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
 * @typedef {{ name: string, package: string, pipeLines: number, run: (rig: Rig) => void, notes?: string }} SpinnerContender
 */

/** @type {SpinnerContender[]} */
export const contenders = [
  {
    name: 'ora',
    package: 'ora',
    // its first text when it starts, and the last when it settles
    pipeLines: 2,
    run(rig) {
      // `discardStdin` is off because ora's default touches the real
      // `process.stdin` of whoever runs the benchmark when it is a terminal. `isEnabled`
      // is the stream's own answer because ora asks `is-interactive` otherwise, which
      // says no under `CI` or `TERM=dumb` whatever the stream claims: ora then writes
      // its pipe lines on a terminal, and `spinner-tty` would time its pipe mode
      const spinner = ora({
        text: 'Step 0',
        stream: rig.output,
        discardStdin: false,
        isEnabled: rig.output.isTTY,
      });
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
    // its first text, every change of it, and the last when it settles
    pipeLines: UPDATES + 2,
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
 * Throws unless both sides did the work the scenario times.
 *
 * On a terminal: drew in colour and left the same line on the screen, a mark, then
 * the last text, and nothing else. On a pipe: wrote the lines that side documents
 * for one (ora its first and its last, sigil every change as well), the last of
 * them the mark and the last text.
 *
 * @param {SpinnerContender[]} [list] - Who is checked. Default both; a test passes a broken one.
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
      if (
        written.length !== contender.pipeLines ||
        !/^\S ?Done after 1000 steps$/.test(written.at(-1) ?? '')
      ) {
        throw new Error(
          `${contender.name} wrote ${written.length} lines to a pipe ending ${JSON.stringify(written.at(-1))}, not ${contender.pipeLines} ending in "${FINAL}"`
        );
      }
      continue;
    }
    assertColoured(contender.name, rig.output.text);
    // the frame and not only the mark it settles on: ora's mark is coloured by
    // log-symbols and its frame by chalk, and only the frame came out plain when
    // another suite had loaded chalk first, so the output as a whole still had colour
    const first = rig.output.text.slice(0, rig.output.text.indexOf('Step 1'));
    if (!hasColour(first)) {
      throw new Error(`${contender.name} drew its first frame with no colour`);
    }
    const { lines } = replay(rig.output.text);
    const shown = lines.map((line) => strip(line));
    if (shown.length !== 1 || !/^\S ?Done after 1000 steps$/.test(shown[0])) {
      throw new Error(
        `${contender.name} left ${JSON.stringify(shown)} on the screen, not one line ending in "${FINAL}"`
      );
    }
  }
}
