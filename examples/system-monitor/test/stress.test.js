import { createStress } from '../stress/app.js';
import { measureFrames } from '../stress/measure.js';
import { runApp } from '@ttylabs/sigil/app';
import { createTestTerminal } from '@ttylabs/sigil/testing';
import { describe, expect, it } from 'vitest';

/**
 * The full-screen budget: a 200 by 60 screen whose thousand-row table re-sorts and
 * whose four charts move on every frame, held to ceilings on what it writes and
 * what it builds.
 *
 * Every number asserted here is a count, and the same count on every machine:
 * the workload is seeded, the colour level and the glyphs are fixed, and nothing
 * here reads a clock. Each ceiling is about twice what was measured when it was
 * set -- the `dist.test.ts` rule -- so ordinary growth never touches it and a
 * change of kind does: a frame that repaints every cell, a table that formats
 * every row rather than the rows on screen, a window that stopped windowing.
 *
 * Time is deliberately not asserted. The suite runs its projects in parallel and
 * CI on nine machines slower than the one the budget was measured on, and the
 * layout fuzzer already times out only under that load; a ceiling loose enough
 * to hold there would be one a regression of 5x walks under. The times are the
 * benchmark's (`stress/benchmark.js`), and `packages/sigil/src/renderer/AGENTS.md`
 * records them under "A full-screen performance budget".
 */

/** Frames measured after five to warm up, which is enough for every count to settle. */
const FRAMES = 60;

/**
 * What the workload measured, which each ceiling is about double. Most of these are
 * SIG-290's, and `restyled` is SIG-922's. `elements` stays 1,059, the most over the frames
 * below: the tree is 1,056 in `benchmark.js`'s last frame and moves between 1,043 and
 * 1,059 in these. `chartsChanged` is SIG-379's: the most elements
 * changed in a frame by the charts alone (`table: false`), where the others are the
 * whole screen's.
 *
 * `restyled` is the most elements a frame resolved over 300 frames of the seeded
 * workload, which is 51 of about 1,056 (the first 60 frames alone reach 41, so a measurement
 * taken over the frames below would set it low). A frame that restyled the whole tree
 * again, as SIG-290's did to 88% of it, is about 900.
 */
const MEASURED = Object.freeze({
  cells: 2_114,
  chartsChanged: 35,
  elements: 1_059,
  formatted: 123,
  frameBytes: 4_142,
  mountBytes: 16_693,
  restyled: 51,
  styles: 7,
});

/** The ceilings, each about twice its measurement; the last test holds them to that. */
const CEILING = Object.freeze({
  cells: 4_300,
  chartsChanged: 70,
  elements: 2_200,
  formatted: 250,
  frameBytes: 8_500,
  mountBytes: 34_000,
  restyled: 100,
  styles: 14,
});

/**
 * What the table alone is held to (SIG-378): elements changed and restyled in a frame.
 *
 * A table that replaces and re-sorts every row on every reading changed 627 elements
 * and restyled 630 of them while a row was built again for every replaced item, and
 * neither is more than 0 now, since a reading is written into the cells on screen.
 * Zero has no "about twice", so the ceiling is a tenth of the rebuild instead: far
 * above anything the table does, and well below a window of rows built again.
 */
const TABLE = Object.freeze({ changed: 60, restyled: 60 });

describe('the full-screen budget', () => {
  it(
    'should hold a 200x60 screen that changes every frame under its ceilings',
    async () => {
      const workload = createStress();
      /** The table's `format` calls since the step before: the frame between the two. */
      const formatted = [];
      let seen = 0;
      const { frames, mounted } = await measureFrames(
        {
          App: workload.App,
          sheets: workload.sheets,
          step: () => {
            workload.step();
            formatted.push(workload.formatted - seen);
            seen = workload.formatted;
          },
        },
        { frames: FRAMES, warmup: 5 }
      );

      expect(frames).toHaveLength(FRAMES);
      // the first frame paints every cell, so this is the whole screen's bytes
      expect(mounted.stats?.cells).toBe(200 * 60);
      expect(mounted.bytes).toBeLessThanOrEqual(CEILING.mountBytes);

      const stats = frames.map((frame) => frame.stats);
      for (const [i, frame] of frames.entries()) {
        const at = `frame ${i}`;
        // every frame has something to draw, or the ceilings below are about nothing
        expect(stats[i]?.painted, at).toBe(true);
        expect(frame.bytes, at).toBeGreaterThan(0);
        expect(frame.bytes, at).toBeLessThanOrEqual(CEILING.frameBytes);
        // a frame that repainted the screen would be 12,000
        expect(stats[i]?.cells, at).toBeLessThanOrEqual(CEILING.cells);
        // a table that stopped windowing would be a thousand rows of elements
        expect(stats[i]?.elements, at).toBeLessThanOrEqual(CEILING.elements);
        // a restyle that matched the whole tree again would be about 900 of them
        expect(stats[i]?.resolved, at).toBeLessThanOrEqual(CEILING.restyled);
      }

      // a thousand rows cost what the rows on screen cost: three formatted columns
      // a row, for the forty-odd rows the screen holds, and not for the rest
      const steady = formatted.slice(-FRAMES);
      expect(Math.min(...steady)).toBeGreaterThan(0);
      expect(Math.max(...steady)).toBeLessThanOrEqual(CEILING.formatted);

      // the style table holds what the screen wears, which a reading does not add to
      expect(stats.at(-1)?.styles).toBeLessThanOrEqual(CEILING.styles);
      expect(stats.at(-1)?.sweeps).toBe(0);
    },
    // a count is the same however slow the machine, but the frames still take
    // the time they take: about one second here, and CI under parallel load is
    // slower by more than the default five allows
    60_000
  );

  it('should leave the texts of a live chart as they were when a sample moves it (SIG-379)', async () => {
    // the four charts on their own, because beside the table they are one share
    // of a count the table dominates and no ceiling there could say which moved.
    // A chart that rebuilt a text for every segment of every row on every sample
    // changed about 450 elements a frame here, and one that rewrites them changes
    // only what the data moved
    const workload = createStress({ table: false });
    const { frames } = await measureFrames(workload, { frames: FRAMES, warmup: 5 });
    for (const [i, frame] of frames.entries()) {
      expect(frame.stats?.changed, `frame ${i}`).toBeLessThanOrEqual(CEILING.chartsChanged);
    }
  }, 60_000);

  it('should write a reading into the rows on screen, building and restyling none, when the whole table is replaced and re-sorted', async () => {
    const workload = createStress({ charts: false });
    const { frames } = await measureFrames(workload, { frames: FRAMES, warmup: 5 });

    const stats = frames.map((frame) => frame.stats);
    for (const [i, frame] of stats.entries()) {
      const at = `frame ${i}`;
      // the table did paint, or the counts below are about a screen that never moved
      expect(frame?.painted, at).toBe(true);
      expect(frame?.changed, at).toBeLessThanOrEqual(TABLE.changed);
      expect(frame?.resolved, at).toBeLessThanOrEqual(TABLE.restyled);
    }
  }, 60_000);

  it('should measure the same frames on every run, which is what makes a count a ceiling', async () => {
    const run = async () => {
      const { frames, mounted } = await measureFrames(createStress(), { frames: 10, warmup: 0 });
      return [mounted.bytes, ...frames.map((frame) => frame.bytes)];
    };
    expect(await run()).toEqual(await run());
  }, 60_000);

  it('should draw the strings it is given for the charts, whole, and the next set on a step (SIG-933)', async () => {
    // a string as wide as a panel's inner width, which is what the comparison hands
    // Ink and OpenTUI: a panel that padded it would wrap every row onto two
    const width = 200 / 4 - 2;
    const set = (mark) => [0, 1, 2, 3].map((i) => `${mark}${i}`.padEnd(width, '.'));
    const sets = [set('first'), set('second'), set('third')];
    const workload = createStress({ strings: sets });
    const term = createTestTerminal({ columns: 200, rows: 60 });
    const app = runApp(workload.App, {
      console: false,
      detect: false,
      frameMs: 60_000,
      sheets: workload.sheets,
      terminal: term.terminal,
    });
    try {
      /** The top row of the screen, which is the first row of the four panels' text. */
      const top = () => term.screen.viewport[1];
      for (const text of sets[0]) {
        expect(top()).toContain(text);
      }
      workload.step();
      app.view.frame();
      for (const text of sets[1]) {
        expect(top()).toContain(text);
      }
      expect(top()).not.toContain('first');
    } finally {
      app.exit(0);
      await app.exited;
    }
  });

  it('should refuse a step the strings run out at, rather than draw the last set again (SIG-933)', () => {
    const workload = createStress({ strings: [['a', 'b', 'c', 'd']] });
    expect(() => workload.step()).toThrow('More readings than strings were given');
  });

  it('should have ceilings about twice what was measured', () => {
    // the rule the numbers above are set by, so that a ceiling raised to make a
    // failure go away has to change a measurement beside it to do it
    for (const [name, ceiling] of Object.entries(CEILING)) {
      const ratio = ceiling / MEASURED[/** @type {keyof typeof MEASURED} */ (name)];
      expect(ratio, name).toBeGreaterThanOrEqual(1.9);
      expect(ratio, name).toBeLessThanOrEqual(2.2);
    }
  });
});
