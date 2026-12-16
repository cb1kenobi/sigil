import {
  gridMultiselect,
  type GridMultiselectOptions,
} from '../../src/components/grid-multiselect.js';
import { PromptError, separator } from '../../src/components/prompt.js';
import { type ScreenHarness, screenSetup, tick } from './helpers.js';
import { describe, expect, it } from 'vitest';

const ENTER = '\r';
const SPACE = ' ';
const UP = '\u001b[A';
const DOWN = '\u001b[B';
const RIGHT = '\u001b[C';
const LEFT = '\u001b[D';
const HOME = '\u001b[H';
const END = '\u001b[F';
const CTRL_C = '\u0003';

/** Sends keys one at a time, letting the prompt act on each. */
async function type(stdin: { send(chunk: string): void }, ...chunks: string[]): Promise<void> {
  for (const chunk of chunks) {
    stdin.send(chunk);
    await tick();
  }
}

/** What the screen shows now, blank rows dropped. */
function screen(ui: ScreenHarness): string[] {
  return ui.log.map((line) => line.trimEnd()).filter((line) => line !== '');
}

/** Cancels what is open, so that a test does not leave a prompt reading. */
async function cancel(ui: ScreenHarness, answer: Promise<unknown>): Promise<void> {
  await type(ui.stdin, CTRL_C);
  await answer.catch(() => undefined);
}

type Options = Partial<GridMultiselectOptions<string, string>>;

const PLATFORMS = ['linux', 'macos', 'windows'];
const ARCHITECTURES = ['x64', 'arm64'];

/** Starts a prompt over platforms and architectures and hands back the harness and the answer. */
function ask(
  extra: Options = {},
  size: { columns?: number; rows?: number } = {}
): { answer: ReturnType<typeof gridMultiselect<string, string>>; ui: ScreenHarness } {
  const ui = screenSetup({ columns: size.columns ?? 60, rows: size.rows ?? 14 });
  const answer = gridMultiselect<string, string>({
    ansi: ui.ansi,
    columns: PLATFORMS,
    message: 'Targets',
    rows: ARCHITECTURES,
    terminal: ui.terminal,
    ...extra,
  });
  // a prompt that is cancelled at the end of a test rejects, and a rejection
  // nothing was listening to is an unhandled one
  answer.catch(() => undefined);
  return { answer, ui };
}

describe('gridMultiselect() drawing', () => {
  it('should draw the columns across the top and the rows down the side, in a grid', async () => {
    const { answer, ui } = ask();

    await tick();

    expect(screen(ui)).toEqual([
      '? Targets',
      '             ◯ linux    ◯ macos    ◯ windows',
      '  ◯ x64    ❯ ◯          ◯          ◯',
      '  ◯ arm64    ◯          ◯          ◯',
      // multiselect()'s footer, line for line: one table of keys per prompt
      '  space select · a all · i invert · enter confirm',
    ]);

    await cancel(ui, answer);
  });

  it('should line a heading with no box up over the boxes under it', async () => {
    const { answer, ui } = ask({ selectableHeadings: false });

    await tick();

    expect(screen(ui).slice(1, 4)).toEqual([
      '         linux    macos    windows',
      'x64    ❯ ◯        ◯        ◯',
      'arm64    ◯        ◯        ◯',
    ]);

    await cancel(ui, answer);
  });

  it('should open the cursor on the first cell, not on a heading', async () => {
    const { answer, ui } = ask();

    await type(ui.stdin, SPACE, ENTER);

    expect(await answer).toEqual([{ column: 'linux', row: 'x64' }]);
  });

  it('should settle on the pairs that were ticked, with their short names', async () => {
    const { answer, ui } = ask({
      columns: [{ label: 'Linux', short: 'lin', value: 'linux' }, 'macos'],
    });

    await type(ui.stdin, SPACE, RIGHT, SPACE, ENTER);
    await answer;

    expect(screen(ui)).toEqual(['? Targets x64/lin, x64/macos']);
  });

  it('should settle on none when nothing was ticked', async () => {
    const { answer, ui } = ask();

    await type(ui.stdin, ENTER);
    await answer;

    expect(screen(ui)).toEqual(['? Targets none']);
  });
});

describe('moving in gridMultiselect()', () => {
  it('should move one cell at a time with the arrows', async () => {
    const { answer, ui } = ask();

    await type(ui.stdin, RIGHT, DOWN, SPACE, ENTER);

    expect(await answer).toEqual([{ column: 'macos', row: 'arm64' }]);
  });

  it('should wrap from one end of a row or a column to the other', async () => {
    const { answer, ui } = ask({ selectableHeadings: false });

    // left from the first column is the last one, and up from the first row the last
    await type(ui.stdin, LEFT, UP, SPACE, ENTER);

    expect(await answer).toEqual([{ column: 'windows', row: 'arm64' }]);
  });

  it('should stop at the ends of a row and a column when loop is false', async () => {
    const { answer, ui } = ask({ loop: false, selectableHeadings: false });

    await type(ui.stdin, LEFT, UP, SPACE, ENTER);

    expect(await answer).toEqual([{ column: 'linux', row: 'x64' }]);
  });

  it('should walk to the ends of a row by Home and End', async () => {
    const { answer, ui } = ask({ selectableHeadings: false });

    await type(ui.stdin, END, SPACE, HOME, SPACE, ENTER);

    expect(await answer).toEqual([
      { column: 'linux', row: 'x64' },
      { column: 'windows', row: 'x64' },
    ]);
  });

  it('should step onto a heading from the cell beside it', async () => {
    const { answer, ui } = ask();

    await type(ui.stdin, LEFT);

    expect(screen(ui)[2]).toBe('❯ ◯ x64      ◯          ◯          ◯');

    await type(ui.stdin, UP);

    // there is no heading above a row heading: up from `x64` is the last row
    expect(screen(ui)[3]?.startsWith('❯ ◯ arm64')).toBe(true);

    await cancel(ui, answer);
  });

  it('should answer the cells row by row, whichever order they were ticked in', async () => {
    const { answer, ui } = ask({ selectableHeadings: false });

    await type(ui.stdin, DOWN, SPACE, UP, RIGHT, SPACE, ENTER);

    expect(await answer).toEqual([
      { column: 'macos', row: 'x64' },
      { column: 'linux', row: 'arm64' },
    ]);
  });

  it('should return a value that is not the label', async () => {
    const { answer, ui } = ask({
      columns: [{ label: 'Linux', value: 1 as never }],
      rows: [{ label: 'Intel', value: 'x' }],
    });

    await type(ui.stdin, SPACE, ENTER);

    expect(await answer).toEqual([{ column: 1, row: 'x' }]);
  });
});

describe('a disabled cell in gridMultiselect()', () => {
  const disabled = [{ column: 'windows', reason: 'no arm64 build', row: 'arm64' }];

  it('should be drawn as unavailable', async () => {
    const { answer, ui } = ask({ disabled });

    await tick();

    expect(screen(ui)[3]).toBe('  ◯ arm64    ◯          ◯          -');

    await cancel(ui, answer);
  });

  it('should be skipped by the cursor', async () => {
    const { answer, ui } = ask({ disabled, selectableHeadings: false });

    // down to arm64, then right twice: macos, and then past windows to linux
    await type(ui.stdin, DOWN, RIGHT, RIGHT, SPACE, ENTER);

    expect(await answer).toEqual([{ column: 'linux', row: 'arm64' }]);
  });

  it('should never be ticked, whatever selected and value say', async () => {
    const { answer, ui } = ask({
      disabled,
      selected: [{ column: 'linux', row: 'x64' }],
    });

    await type(ui.stdin, ENTER);
    expect(await answer).toEqual([{ column: 'linux', row: 'x64' }]);

    const given = ask({
      disabled,
      value: [
        { column: 'windows', row: 'arm64' },
        { column: 'macos', row: 'arm64' },
      ],
    });
    await type(given.ui.stdin, ENTER);
    expect(await given.answer).toEqual([{ column: 'macos', row: 'arm64' }]);
  });

  it('should be left alone by a heading, and not count against its box', async () => {
    const { answer, ui } = ask({ disabled });

    // the windows heading: up from the first row, then right twice
    await type(ui.stdin, UP, RIGHT, RIGHT, SPACE);

    expect(screen(ui).slice(1, 4)).toEqual([
      '             ◯ linux    ◯ macos  ❯ ◉ windows',
      '  ◐ x64      ◯          ◯          ◉',
      '  ◯ arm64    ◯          ◯          -',
    ]);

    await type(ui.stdin, ENTER);
    expect(await answer).toEqual([{ column: 'windows', row: 'x64' }]);
  });

  it('should leave a heading with nothing on offer out of the cursor path', async () => {
    const { answer, ui } = ask({
      disabled: [
        { column: 'linux', row: 'x64' },
        { column: 'macos', row: 'x64' },
        { column: 'windows', row: 'x64' },
      ],
    });

    // the cursor starts on the first cell on offer, which is in the second row, and
    // Left from it is that row's heading
    await type(ui.stdin, LEFT);
    expect(screen(ui)[3]?.startsWith('❯ ◯ arm64')).toBe(true);

    // up from there is x64's heading, which has nothing to tick, so it stays
    await type(ui.stdin, UP);
    expect(screen(ui)[3]?.startsWith('❯ ◯ arm64')).toBe(true);

    await cancel(ui, answer);
  });

  it('should take a whole row or column off offer when the choice is disabled', async () => {
    const { answer, ui } = ask({
      columns: ['linux', { disabled: 'soon', label: 'macos' }, 'windows'],
    });

    await type(ui.stdin, 'a', ENTER);

    expect(await answer).toEqual([
      { column: 'linux', row: 'x64' },
      { column: 'windows', row: 'x64' },
      { column: 'linux', row: 'arm64' },
      { column: 'windows', row: 'arm64' },
    ]);
  });

  it('should reject a grid with nothing on offer', async () => {
    const { answer } = ask({
      columns: ['a'],
      disabled: [{ column: 'a', row: 'x64' }],
      rows: ['x64'],
    });

    await expect(answer).rejects.toThrow('has no cells to offer');
  });

  it('should reject a disabled pair that names a row or column that is not there', async () => {
    await expect(ask({ disabled: [{ column: 'linux', row: 'ia32' }] }).answer).rejects.toThrow(
      'a row it does not offer'
    );
    await expect(ask({ disabled: [{ column: 'beos', row: 'x64' }] }).answer).rejects.toThrow(
      'a column it does not offer'
    );
  });
});

describe('a heading in gridMultiselect()', () => {
  it('should tick every cell in its column on Space, and clear them when all are ticked', async () => {
    const { answer, ui } = ask();

    await type(ui.stdin, UP, SPACE);
    expect(screen(ui).slice(1, 4)).toEqual([
      '           ❯ ◉ linux    ◯ macos    ◯ windows',
      '  ◐ x64      ◉          ◯          ◯',
      '  ◐ arm64    ◉          ◯          ◯',
    ]);

    await type(ui.stdin, SPACE);
    await type(ui.stdin, ENTER);
    expect(await answer).toEqual([]);
  });

  it('should tick every cell in its row on Space', async () => {
    const { answer, ui } = ask();

    await type(ui.stdin, LEFT, SPACE, ENTER);

    expect(await answer).toEqual([
      { column: 'linux', row: 'x64' },
      { column: 'macos', row: 'x64' },
      { column: 'windows', row: 'x64' },
    ]);
  });

  it('should tick the rest, not clear, when only some are ticked', async () => {
    const { answer, ui } = ask({ selected: [{ column: 'macos', row: 'x64' }] });

    await type(ui.stdin, LEFT, SPACE, ENTER);

    expect(await answer).toHaveLength(3);
  });

  it('should show a half-ticked heading as partial, and a full one as ticked', async () => {
    const { answer, ui } = ask();

    await type(ui.stdin, SPACE);
    expect(screen(ui)[2]).toContain('◐ x64');
    expect(screen(ui)[1]).toContain('◐ linux');

    await type(ui.stdin, DOWN, SPACE);
    expect(screen(ui)[1]).toContain('◉ linux');

    await cancel(ui, answer);
  });

  it('should be a heading only, and never the cursor, with selectableHeadings: false', async () => {
    const { answer, ui } = ask({ selectableHeadings: false });

    await type(ui.stdin, LEFT, LEFT, UP, UP, SPACE, ENTER);

    // every move wrapped within the cells, so Space ticked one cell and not a line
    expect(await answer).toHaveLength(1);
  });

  it('should start a row or column that is selected with every cell in it ticked', async () => {
    const { answer, ui } = ask({
      columns: ['linux', { label: 'macos', selected: true }, 'windows'],
    });

    await type(ui.stdin, ENTER);

    expect(await answer).toEqual([
      { column: 'macos', row: 'x64' },
      { column: 'macos', row: 'arm64' },
    ]);
  });
});

describe('select-all and invert in gridMultiselect()', () => {
  it('should tick every cell on offer on `a` and clear them on a second `a`', async () => {
    const { answer, ui } = ask({ disabled: [{ column: 'windows', row: 'arm64' }] });

    await type(ui.stdin, 'a');
    expect(screen(ui).join('\n')).toContain('◉ x64');
    await type(ui.stdin, 'a');
    await type(ui.stdin, 'a', ENTER);

    expect(await answer).toHaveLength(5);
  });

  it('should flip each cell on `i`', async () => {
    const { answer, ui } = ask({ selected: [{ column: 'linux', row: 'x64' }] });

    await type(ui.stdin, 'i', ENTER);

    expect(await answer).toHaveLength(5);
  });
});

describe('min, max and required in gridMultiselect()', () => {
  it('should refuse an empty selection when required', async () => {
    const { answer, ui } = ask({ required: true });

    await type(ui.stdin, ENTER);

    expect(screen(ui).join('\n')).toContain('Choose at least one');

    await type(ui.stdin, SPACE, ENTER);
    expect(await answer).toEqual([{ column: 'linux', row: 'x64' }]);
  });

  it('should refuse fewer than min on Enter, naming the number', async () => {
    const { answer, ui } = ask({ min: 2 });

    await type(ui.stdin, SPACE, ENTER);

    expect(screen(ui).join('\n')).toContain('Choose at least 2');

    await cancel(ui, answer);
  });

  it('should count cells, not headings, against max', async () => {
    // a row of three is more than two, and a column of two is not
    const { answer, ui } = ask({ max: 2 });

    await type(ui.stdin, UP, SPACE, ENTER);

    expect(await answer).toHaveLength(2);
  });

  it('should refuse more than max on Enter, and not while ticking', async () => {
    const { answer, ui } = ask({ max: 2 });

    await type(ui.stdin, LEFT, SPACE, ENTER);

    expect(screen(ui).join('\n')).toContain('Choose at most 2');

    await type(ui.stdin, SPACE, ENTER);
    expect(await answer).toEqual([]);
  });

  it('should reject a min greater than max, and a bound that is not a whole number', async () => {
    await expect(ask({ max: 1, min: 2 }).answer).rejects.toThrow('min greater than its max');
    await expect(ask({ max: 1.5 }).answer).rejects.toThrow('not a whole number');
    await expect(ask({ min: Number.NaN }).answer).rejects.toThrow('not a whole number');
  });
});

describe('the count line in gridMultiselect()', () => {
  it('should say how many are ticked, and move as they are', async () => {
    const { answer, ui } = ask({ count: true });

    await tick();
    expect(screen(ui)[4]).toBe('  0 selected');

    await type(ui.stdin, SPACE, RIGHT, SPACE);
    expect(screen(ui)[4]).toBe('  2 selected');

    await cancel(ui, answer);
  });

  it('should say how many of max when there is a max', async () => {
    const { answer, ui } = ask({
      count: true,
      max: 4,
      selected: [{ column: 'linux', row: 'x64' }],
    });

    await tick();

    expect(screen(ui)[4]).toBe('  1 of 4 selected');

    await cancel(ui, answer);
  });

  it('should be there only when asked for', async () => {
    const { answer, ui } = ask();

    await tick();

    expect(screen(ui).join('\n')).not.toContain('selected');

    await cancel(ui, answer);
  });

  it('should go with the rest of the grid once the prompt is answered', async () => {
    const { answer, ui } = ask({ count: true });

    await type(ui.stdin, SPACE, ENTER);
    await answer;

    expect(screen(ui)).toEqual(['? Targets x64/linux']);
  });
});

describe('what a row or column says about itself in gridMultiselect()', () => {
  it('should show the hint or description of the row and column under the cursor', async () => {
    const { answer, ui } = ask({
      columns: [{ hint: 'glibc 2.31 or later', label: 'linux' }, 'macos'],
      rows: [{ description: 'Intel and AMD', label: 'x64' }, 'arm64'],
    });

    await tick();
    expect(screen(ui).join('\n')).toContain('x64: Intel and AMD  linux: glibc 2.31 or later');

    await type(ui.stdin, RIGHT);
    expect(screen(ui).join('\n')).toContain('x64: Intel and AMD');
    expect(screen(ui).join('\n')).not.toContain('glibc');

    await type(ui.stdin, DOWN);
    expect(screen(ui).join('\n')).not.toContain('Intel');

    await cancel(ui, answer);
  });
});

describe('starting answers in gridMultiselect()', () => {
  it('should start with `selected` ticked', async () => {
    const { answer, ui } = ask({ selected: [{ column: 'macos', row: 'arm64' }] });

    await type(ui.stdin, ENTER);

    expect(await answer).toEqual([{ column: 'macos', row: 'arm64' }]);
  });

  it('should let a value replace every `selected`, and drop a pair nothing holds', async () => {
    const { answer, ui } = ask({
      selected: [{ column: 'macos', row: 'arm64' }],
      value: [
        { column: 'linux', row: 'x64' },
        { column: 'beos', row: 'x64' },
      ],
    });

    await type(ui.stdin, ENTER);

    expect(await answer).toEqual([{ column: 'linux', row: 'x64' }]);
  });

  it('should reject a selected pair that names a row or column that is not there', async () => {
    await expect(ask({ selected: [{ column: 'linux', row: 'ia32' }] }).answer).rejects.toThrow(
      'a row it does not offer'
    );
  });
});

describe('gridMultiselect() input', () => {
  it('should reject rows or columns that are not lists, and none at all', async () => {
    await expect(ask({ rows: 'x64' as never }).answer).rejects.toThrow('rows that are not a list');
    await expect(ask({ columns: undefined as never }).answer).rejects.toThrow(
      'columns that are not a list'
    );
    await expect(ask({ rows: [] }).answer).rejects.toThrow('has no cells to offer');
    await expect(ask({ columns: [] }).answer).rejects.toThrow('has no cells to offer');
  });

  it('should reject a separator among the rows or columns', async () => {
    await expect(ask({ rows: ['x64', separator('x') as never] }).answer).rejects.toBeInstanceOf(
      PromptError
    );
  });

  it('should reject two rows or two columns that hold one value', async () => {
    await expect(ask({ rows: ['x64', 'x64'] }).answer).rejects.toThrow('two rows');
    await expect(
      ask({
        columns: [
          { label: 'a', value: 1 as never },
          { label: 'b', value: 1 as never },
        ],
      }).answer
    ).rejects.toThrow('two columns');
  });

  it('should refuse where the input is not a terminal', async () => {
    const ui = screenSetup({ inputTTY: false });
    const answer = gridMultiselect({
      ansi: ui.ansi,
      columns: PLATFORMS,
      message: 'Targets',
      rows: ARCHITECTURES,
      terminal: ui.terminal,
    });

    await expect(answer).rejects.toThrow(/not a terminal/);
  });
});

describe('gridMultiselect() in a terminal that is too small', () => {
  const WIDE = {
    columns: ['linux-gnu', 'linux-musl', 'macos', 'windows', 'freebsd', 'android'],
    count: true,
    rows: ['x64', 'arm64', 'a-very-long-row-label-indeed', 'riscv'],
  };

  it('should show the columns that fit, with a marker for those that do not', async () => {
    const { answer, ui } = ask(WIDE, { columns: 40, rows: 14 });

    await tick();

    expect(screen(ui).slice(1, 3)).toEqual([
      '                    ◯ linux-gnu  ›',
      '  ◯ x64           ❯ ◯',
    ]);
    // and nothing is wider than the screen
    for (const line of ui.log) {
      expect(line.length).toBeLessThanOrEqual(40);
    }

    await cancel(ui, answer);
  });

  it('should scroll the columns to keep the cursor in sight, and mark both ends', async () => {
    const { answer, ui } = ask(WIDE, { columns: 40, rows: 14 });

    await type(ui.stdin, RIGHT, RIGHT, RIGHT);

    expect(screen(ui)[1]).toContain('‹');
    expect(screen(ui)[1]).toContain('windows');
    expect(screen(ui)[2]).toMatch(/❯ ◯/);

    await type(ui.stdin, SPACE, ENTER);
    expect(await answer).toEqual([{ column: 'windows', row: 'x64' }]);
  });

  it('should reach every column, and the last one without the marker for more', async () => {
    const { answer, ui } = ask(WIDE, { columns: 40, rows: 14 });

    await type(ui.stdin, LEFT);
    await type(ui.stdin, LEFT);

    // the last column: the right marker is gone and the left one is there
    expect(screen(ui)[1]).toContain('android');
    expect(screen(ui)[1]).toContain('‹');
    expect(screen(ui)[1]).not.toContain('›');

    await cancel(ui, answer);
  });

  it('should cut a row label that would take the columns, and keep the line inside the width', async () => {
    const { answer, ui } = ask(WIDE, { columns: 30, rows: 14 });

    await tick();

    expect(screen(ui).join('\n')).toContain('◯ a-very-…');
    for (const line of ui.log) {
      expect(line.length).toBeLessThanOrEqual(30);
    }

    await cancel(ui, answer);
  });

  it('should keep a column wider than the screen to the screen', async () => {
    const { answer, ui } = ask(
      { columns: ['a-column-label-wider-than-the-whole-screen'], rows: ['x'] },
      { columns: 24, rows: 8 }
    );

    await tick();

    for (const line of ui.log) {
      expect(line.length).toBeLessThanOrEqual(24);
    }
    expect(screen(ui)[1]).toContain('…');

    await type(ui.stdin, SPACE, ENTER);
    expect(await answer).toEqual([
      { column: 'a-column-label-wider-than-the-whole-screen', row: 'x' },
    ]);
  });

  it('should still show the marker for more columns after one that fills the room', async () => {
    const { answer, ui } = ask(
      { columns: ['x'.repeat(40), 'b', 'c'], count: false, rows: ['x64'] },
      { columns: 40, rows: 8 }
    );

    await tick();

    expect(screen(ui)[1]).toMatch(/…  ›$/);
    for (const line of ui.log) {
      expect(line.length).toBeLessThanOrEqual(40);
    }

    await cancel(ui, answer);
  });

  it('should keep the highlighted row on screen in a grid taller than the terminal', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => `row-${i}`);
    const { answer, ui } = ask({ rows, selectableHeadings: false }, { columns: 40, rows: 8 });

    await type(ui.stdin, UP);

    expect(screen(ui).join('\n')).toContain('row-19');
    expect(ui.log.length).toBeLessThanOrEqual(8);

    await cancel(ui, answer);
  });
});

describe('a line gridMultiselect()', () => {
  const lines = (): ScreenHarness => screenSetup({ columns: 100, rows: 24 });

  it('should head each row with the numbers that are its own', async () => {
    const ui = lines();
    const answer = gridMultiselect({
      accessible: true,
      columns: PLATFORMS,
      disabled: [{ column: 'windows', reason: 'no arm64 build', row: 'arm64' }],
      message: 'Targets',
      rows: ARCHITECTURES,
      terminal: ui.terminal,
    });

    // a whole row is its range, and a number from another is added to it
    await type(ui.stdin, '1-3, 4', ENTER);

    expect(await answer).toEqual([
      { column: 'linux', row: 'x64' },
      { column: 'macos', row: 'x64' },
      { column: 'windows', row: 'x64' },
      { column: 'linux', row: 'arm64' },
    ]);
    expect(ui.log).toEqual([
      'Targets',
      '  x64 (1-3)',
      '  1. x64 / linux',
      '  2. x64 / macos',
      '  3. x64 / windows',
      '  arm64 (4-5)',
      '  4. arm64 / linux',
      '  5. arm64 / macos',
      '  - arm64 / windows (no arm64 build)',
      'Choose numbers from 1 to 5, separated by commas (default: none) 1-3, 4',
      'Chosen: x64/linux, x64/macos, x64/windows, arm64/linux',
    ]);
  });

  it('should keep its min, max, selected and value', async () => {
    const ui = lines();
    const answer = gridMultiselect({
      accessible: true,
      columns: PLATFORMS,
      max: 1,
      message: 'Targets',
      rows: ARCHITECTURES,
      selected: [{ column: 'linux', row: 'x64' }],
      terminal: ui.terminal,
      value: [{ column: 'macos', row: 'arm64' }],
    });

    await type(ui.stdin, '1-2', ENTER, ENTER);

    expect(await answer).toEqual([{ column: 'macos', row: 'arm64' }]);
    expect(ui.log).toContain('Choose at most 1');
    expect(ui.log).toContain('Choose numbers from 1 to 6, separated by commas (default: 5)');
  });

  it('should refuse where the input is not a terminal', async () => {
    const ui = screenSetup({ inputTTY: false });
    const answer = gridMultiselect({
      accessible: true,
      columns: PLATFORMS,
      message: 'Targets',
      rows: ARCHITECTURES,
      terminal: ui.terminal,
    });

    await expect(answer).rejects.toThrow(/not a terminal/);
  });
});
