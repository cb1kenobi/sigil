import { forceTruecolor, oraChalk } from './competitors.mjs';
import { createRig } from './fake-tty.mjs';
import * as progress from './progress.mjs';
import * as prompts from './prompts.mjs';
import * as spinner from './spinner.mjs';
import * as table from './table.mjs';
import { strip } from '@ttylabs/sigil/ansi';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** @type {() => void} */
let restore;
beforeAll(() => {
  restore = forceTruecolor();
});
afterAll(() => restore());

/** The lines a contender left, for a pipe: what a log would hold. */
function lines(/** @type {{ run: (rig: any) => void }} */ contender, isTTY = false) {
  const rig = createRig({ isTTY, retain: true });
  contender.run(rig);
  return rig.output.text.split('\n').filter((line) => line !== '');
}

describe('the table scenario', () => {
  it.each(['ascii', 'cjk'])('should draw the same cells in every library (%s)', (script) => {
    expect(() => table.verify(/** @type {'ascii' | 'cjk'} */ (script))).not.toThrow();
  });

  it('should read the cells back out of a bordered table, an unbordered one and console.table', () => {
    const input = table.inputFor('ascii');
    const expected = [input.headers, ...input.rows];

    for (const contender of table.contenders) {
      expect(table.cells(contender.run(input), contender), contender.name).toStrictEqual(expected);
    }
  });

  it('should be told when a library drops a row', () => {
    const [first] = table.contenders;
    const dropsOne = {
      ...first,
      run: (/** @type {table.TableInput} */ input) =>
        first.run({ ...input, rows: input.rows.slice(0, -1) }),
    };

    expect(() => table.verify('ascii', [dropsOne])).toThrow(/rows of cells for 1001 given/);
  });

  it('should be told when a library draws a cell in the wrong place', () => {
    const [first] = table.contenders;
    const swaps = {
      ...first,
      run: (/** @type {table.TableInput} */ input) => {
        const rows = input.rows.map((row) => [...row]);
        [rows[3][1], rows[3][2]] = [rows[3][2], rows[3][1]];
        return first.run({ ...input, rows });
      },
    };

    expect(() => table.verify('ascii', [swaps])).toThrow(/drew row 4 as/);
  });

  it('should be told when cli-table3 draws no colour', () => {
    // it decides when it draws, so a run that lost FORCE_COLOR by then drew plain cells
    const [first] = table.contenders;
    const plain = {
      ...first,
      run: (/** @type {table.TableInput} */ input) => strip(first.run(input)),
    };

    expect(() => table.verify('ascii', [plain])).toThrow(/cli-table3 wrote no colour/);
  });

  it('should give sigil no border to draw, which is why a bordered table is not applicable', () => {
    const [header] = table.cells(table.contenders.at(-1)?.run(table.inputFor('ascii')) ?? '', {
      skipsIndexColumn: false,
    });
    const drawn = strip(table.contenders.at(-1)?.run(table.inputFor('ascii')) ?? '');

    expect(header).toStrictEqual(table.DATA.ascii.headers);
    expect(drawn).not.toMatch(/[─-╿|+]/);
  });
});

describe('the spinner scenario', () => {
  it('should leave one line behind, on both sides, on a terminal', () => {
    expect(() => spinner.verify()).not.toThrow();
  });

  it('should write a line per change to a pipe for sigil and none for ora, which is the documented difference', () => {
    const [ora, sigil] = spinner.contenders;

    expect(lines(ora)).toStrictEqual(['- Step 0', `✔ ${spinner.FINAL}`]);
    const written = lines(sigil);
    expect(written).toHaveLength(spinner.UPDATES + 2);
    expect(written[0]).toBe('Step 0');
    expect(written.at(-1)).toBe(`✔ ${spinner.FINAL}`);
  });

  it('should check a pipe the way the pipe scenario is timed', () => {
    expect(() => spinner.verify(undefined, { isTTY: false })).not.toThrow();
    const [, sigil] = spinner.contenders;
    const quiet = {
      ...sigil,
      run: (/** @type {import('./fake-tty.mjs').Rig} */ rig) =>
        rig.output.write(`✔ ${spinner.FINAL}\n`),
    };

    expect(() => spinner.verify([quiet], { isTTY: false })).toThrow(
      /wrote 1 lines to a pipe ending .*, not 1002/
    );
  });

  it('should draw ora on a terminal under CI and TERM=dumb, as the stream says', () => {
    // is-interactive says no under either whatever the stream claims, and ora then wrote
    // its pipe lines on a terminal: spinner-tty failed its check in CI
    const saved = { CI: process.env.CI, TERM: process.env.TERM };
    process.env.CI = 'true';
    process.env.TERM = 'dumb';
    try {
      expect(() => spinner.verify()).not.toThrow();
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  it('should be told when a spinner leaves its frame behind', () => {
    const [ora] = spinner.contenders;
    const leaves = {
      ...ora,
      run: (/** @type {import('./fake-tty.mjs').Rig} */ rig) => {
        ora.run(rig);
        rig.output.write('stray line\n');
      },
    };

    expect(() => spinner.verify([leaves])).toThrow(/left \[.*"stray line"\] on the screen/);
  });

  it('should be told when a spinner draws no colour, since the other side does', () => {
    const [, sigil] = spinner.contenders;
    const plain = {
      ...sigil,
      run: (/** @type {import('./fake-tty.mjs').Rig} */ rig) => {
        const dull = createRig({ colorLevel: 0, retain: true });
        sigil.run(dull);
        rig.output.write(dull.output.text);
      },
    };

    expect(() => spinner.verify([plain])).toThrow(/wrote no colour/);
  });

  it('should be told when only the mark a spinner settles on is coloured', () => {
    // ora's frame is chalk's and its mark is log-symbols', so a chalk with no colour left
    // the output coloured as a whole: the check passed and the frames were timed plain
    const chalk = /** @type {{ level: number }} */ (oraChalk);
    const level = chalk.level;
    chalk.level = 0;
    try {
      expect(() => spinner.verify([spinner.contenders[0]])).toThrow(
        /ora drew its first frame with no colour/
      );
    } finally {
      chalk.level = level;
    }
  });

  it("should colour ora's frame when chalk decided on no colour before ora was loaded", () => {
    // the primitives suite imports chalk, and run from a pipe ahead of this suite it left
    // chalk at level 0 for ora: 35,979 bytes on a terminal where a run of this suite alone wrote 45,989
    const chalk = /** @type {{ level: number }} */ (oraChalk);
    const level = chalk.level;
    chalk.level = 0;
    try {
      const held = forceTruecolor();
      try {
        expect(() => spinner.verify()).not.toThrow();
        expect(chalk.level).toBe(3);
      } finally {
        held();
      }
      expect(chalk.level).toBe(0);
    } finally {
      chalk.level = level;
    }
  });
});

describe('the progress scenario', () => {
  it('should leave a full bar on one line, on both sides, on a terminal', () => {
    expect(() => progress.verify()).not.toThrow();
  });

  it('should write a line every ten percent to a pipe for sigil and nothing for cli-progress', () => {
    const [cli, sigil] = progress.contenders;

    expect(lines(cli)).toStrictEqual([]);
    expect(lines(sigil)).toStrictEqual(Array.from({ length: 11 }, (_, i) => `Download ${i * 10}%`));
  });

  it('should check a pipe the way the pipe scenario is timed', () => {
    expect(() => progress.verify(undefined, { isTTY: false })).not.toThrow();
    const [, sigil] = progress.contenders;
    const quiet = {
      ...sigil,
      run: (/** @type {import('./fake-tty.mjs').Rig} */ rig) => rig.output.write('Download 100%\n'),
    };

    expect(() => progress.verify([quiet], { isTTY: false })).toThrow(
      /wrote \["Download 100%"\] to a pipe, not \["Download 0%"/
    );
  });

  it('should be told when a bar stops short of the end', () => {
    const [cli] = progress.contenders;
    const short = {
      ...cli,
      run: (/** @type {import('./fake-tty.mjs').Rig} */ rig) => {
        cli.run(rig);
        // a second, shorter bar over the first
        rig.output.write('\rDownload [' + '█'.repeat(30) + ' '.repeat(10) + '] 75%');
      },
    };

    expect(() => progress.verify([short])).toThrow(/75%/);
  });
});

describe('the prompt scenarios', () => {
  it.each(Object.keys(prompts.KINDS))(
    'should resolve every library to the same value for the same keys (%s)',
    async (kind) => {
      await expect(prompts.verify(/** @type {prompts.Kind} */ (kind))).resolves.toBeUndefined();
    }
  );

  it('should answer a select with the 26th of 200 choices and a multiselect with three', () => {
    expect(prompts.KINDS.select.expected).toBe(25);
    expect(prompts.KINDS.multiselect.expected).toStrictEqual([3, 11, 32]);
    expect(prompts.CHOICES).toHaveLength(200);
  });

  it('should be told when a library answers with the wrong value', async () => {
    const [inquirer] = prompts.contenders;
    const wrong = {
      ...inquirer,
      normalize: () => 'someone else',
    };

    await expect(prompts.verify('text', [wrong])).rejects.toThrow(/answered "someone else"/);
  });

  it('should be told when a library draws its question in no colour', async () => {
    const [inquirer] = prompts.contenders;
    // a library that only ever wrote plain text: the first frame is what is read for colour
    const silent = {
      ...inquirer,
      ask: {
        text: async (/** @type {import('./fake-tty.mjs').Rig} */ rig) => {
          rig.output.write('Name?\n');
          return new Promise(() => {});
        },
      },
    };

    await expect(prompts.verify('text', [silent])).rejects.toThrow(/wrote no colour/);
  });

  it.each(Object.keys(prompts.KINDS))(
    'should time a call that reports its own duration and bills its whole cost (%s)',
    async (kind) => {
      for (const contender of prompts.contendersFor(/** @type {prompts.Kind} */ (kind))) {
        for (const measure of [prompts.firstFrame, prompts.answered]) {
          const { overriddenDuration, overriddenIterationCost } = await measure(
            contender,
            /** @type {prompts.Kind} */ (kind)
          );

          expect(overriddenDuration, `${contender.name} ${kind}`).toBeGreaterThan(0);
          expect(overriddenIterationCost).toBeGreaterThanOrEqual(overriddenDuration);
        }
      }
    }
  );
});
