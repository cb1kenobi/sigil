import { gridMultiselect, PromptError } from '@ttylabs/sigil/components';
import { createTestTerminal, KEYS, tick } from '@ttylabs/sigil/testing';
/**
 * A grid of checkboxes: platforms across the top, architectures down the side.
 *
 *   node demos/components/71-grid-multiselect.js
 *   node demos/components/71-grid-multiselect.js | cat    <- a scripted run
 *
 * The arrows move over the cells and Space ticks the one under the cursor. A
 * heading is a place the cursor can stand too: Space on `linux` ticks every cell
 * in that column, or clears them if they are all ticked already, and the heading's
 * box is `◯` for none, `◐` for some and `◉` for all. A pair that does not exist is
 * `disabled`: drawn `-`, skipped by the cursor, and left alone by a heading. The
 * answer is the ticked pairs, row by row.
 *
 * Piped there is nobody to type, so the same prompts are driven by a scripted
 * keyboard and the screen is printed after each step -- which is
 * `createTestTerminal()`, and how a prompt in an app gets a test.
 */

/**
 * Presses keys one step at a time and shows the screen after each.
 *
 * @param ui - The fake terminal.
 * @param steps - A caption, then the keys to press before looking.
 */
async function drive(ui, steps) {
  await tick();
  for (const [caption, ...keys] of steps) {
    await ui.press(...keys);
    console.log(`-- ${caption}`);
    for (const line of ui.lines.filter((l) => l.trim() !== '')) {
      console.log(`   ${line}`);
    }
    console.log();
  }
}

/**
 * Runs the prompts, against a terminal if there is one to read and against a
 * script if there is not.
 *
 * @param ui - A fake terminal, or nothing to use the real one.
 * @returns What was chosen.
 */
async function ask(ui) {
  const where = ui ? { terminal: ui.terminal } : {};

  // Each prompt is answered before the next is asked: two at once would read the
  // same keystrokes and draw over each other on a real terminal.
  const asked = gridMultiselect({
    ...where,
    columns: ['linux', 'macos', 'windows'],
    count: true,
    disabled: [{ column: 'windows', reason: 'no arm64 build yet', row: 'arm64' }],
    message: 'Targets',
    required: true,
    rows: ['x64', 'arm64'],
    selected: [{ column: 'linux', row: 'x64' }],
  });
  if (ui) {
    await drive(ui, [
      ['Opens on the first cell, where linux x64 was `selected`'],
      ['Right, Space: macos x64 ticked', KEYS.right, KEYS.space],
      [
        'Down, Right: windows arm64 is `disabled`, so the cursor comes round to the row heading',
        KEYS.down,
        KEYS.right,
      ],
      ['Space on the heading: the row ticks, and the disabled cell is left alone', KEYS.space],
      ['Right, Up, Up: the heading of the linux column', KEYS.right, KEYS.up, KEYS.up],
      ['Space: every cell in it was ticked, so they clear', KEYS.space],
      ['Enter', KEYS.enter],
    ]);
  }

  const picked = await asked;

  const builds = gridMultiselect({
    ...where,
    columns: [
      { hint: 'Ubuntu 22.04 and later', label: 'Linux', value: 'linux' },
      { label: 'macOS', value: 'macos' },
    ],
    message: 'Pick cells only',
    rows: [
      { label: 'Intel', value: 'x64' },
      { label: 'Apple silicon', value: 'arm64' },
    ],
    selectableHeadings: false,
  });
  if (ui) {
    await drive(ui, [
      ['selectableHeadings: false -- the headings are labels, and only cells tick'],
      ['Down, Space, then Enter', KEYS.down, KEYS.space, KEYS.enter],
    ]);
  }

  return { builds: await builds, targets: picked };
}

try {
  const interactive = process.stdin.isTTY && process.stdout.isTTY;
  const chosen = await ask(interactive ? undefined : createTestTerminal({ columns: 60, rows: 16 }));

  console.log(chosen);
} catch (err) {
  if (err instanceof PromptError) {
    console.error(err.aborted ? '\nCancelled.' : `\n${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
