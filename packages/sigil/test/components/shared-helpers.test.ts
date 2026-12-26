/**
 * The helpers two or more components used to define for themselves (SIG-366),
 * each now defined once and imported by the rest.
 *
 * Every test here is about behaviour a caller depended on before the copies
 * were folded together, so a change to the one definition that would have moved
 * one caller and not the other fails here first. The last block reads the
 * source, because a copy that comes back is not something a behaviour test can
 * see: it would behave identically until somebody edited one of them.
 */

import {
  clampProgress,
  progressPercent,
  progressRatio,
  progressState,
  progressStep,
  progressTotal,
  progressView,
} from '../../src/components/progress.js';
import {
  PromptError,
  promptCountBounds,
  promptCountComplaint,
  promptBuiltRows,
  promptSeek,
} from '../../src/components/prompt.js';
import { decimalPlaces } from '../../src/components/slider.js';
import { DIGIT_COLUMNS } from '../../src/components/table.js';
import { TREE_FIXED } from '../../src/components/tree.js';
import { finiteSize, noSize, renderToString, text } from '../../src/element/index.js';
import { fitsTimer, MAX_TIMER_DELAY } from '../../src/renderer/index.js';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');

describe('promptSeek()', () => {
  /** A list in both of the shapes that walk it: `multiselect()`'s and `groupMultiselect()`'s. */
  const items = [
    { kind: 'separator' },
    { kind: 'choice', offered: true },
    { kind: 'choice', offered: false },
    { kind: 'group', offered: true },
    { kind: 'separator' },
    { kind: 'choice', offered: true },
  ] as const;

  it('should step over what is not on offer, a separator and a disabled choice alike', () => {
    expect(promptSeek(items, 1, { direction: 1, loop: false })).toBe(3);
    expect(promptSeek(items, 3, { direction: 1, loop: false })).toBe(5);
    expect(promptSeek(items, 5, { direction: -1, loop: false })).toBe(3);
  });

  it('should land on a group heading that is on offer, which is a row of its own', () => {
    // `groupMultiselect()` read `offered` on every row, headings included, and
    // the walk it now borrows does the same
    expect(promptSeek(items, 1, { direction: 1, loop: true })).toBe(3);
  });

  it('should wrap only when the ends are joined', () => {
    expect(promptSeek(items, 5, { direction: 1, loop: true })).toBe(1);
    expect(promptSeek(items, 1, { direction: -1, loop: true })).toBe(5);
    expect(promptSeek(items, 5, { direction: 1, loop: false })).toBe(5);
    expect(promptSeek(items, 1, { direction: -1, loop: false })).toBe(1);
  });

  it('should end where it began on a list with nothing else on offer, after one lap', () => {
    const lone = [{ kind: 'separator' }, { kind: 'choice', offered: true }] as const;
    const none = [{ kind: 'separator' }, { kind: 'choice', offered: false }] as const;

    expect(promptSeek(lone, 1, { direction: 1, loop: true })).toBe(1);
    expect(promptSeek(none, 0, { direction: 1, loop: true })).toBe(0);
    expect(promptSeek(none, 1, { direction: -1, loop: true })).toBe(1);
  });
});

describe('promptBuiltRows()', () => {
  /** A list of `count` rows that records which it built and which it painted. */
  function list(count: number) {
    const built: number[] = [];
    const painted: number[] = [];
    const rows = promptBuiltRows(count, (i) => {
      built.push(i);
      return { row: text(`row ${i}`) };
    });
    return {
      built,
      /** Draws a window and hands back what is in the list, top to bottom. */
      draw(start: number, room: number): string[] {
        built.length = 0;
        painted.length = 0;
        rows.draw(start, room, (_, i) => painted.push(i));
        return rows.list.children.map((child) => child.text);
      },
      painted,
    };
  }

  it('should build nothing until it is drawn, and then the window and nothing more', () => {
    const rows = list(1000);
    expect(rows.built).toEqual([]);

    expect(rows.draw(0, 3)).toEqual(['row 0', 'row 1', 'row 2']);
    expect(rows.built.sort((a, b) => a - b)).toEqual([0, 1, 2]);
  });

  it('should keep the rows that stay and build only the ones that came in, in order', () => {
    const rows = list(1000);
    rows.draw(0, 3);

    expect(rows.draw(1, 3)).toEqual(['row 1', 'row 2', 'row 3']);
    expect(rows.built).toEqual([3]);
    expect(rows.draw(0, 3)).toEqual(['row 0', 'row 1', 'row 2']);
    expect(rows.built).toEqual([0]);
    expect(rows.draw(997, 3)).toEqual(['row 997', 'row 998', 'row 999']);
    expect(rows.built.sort((a, b) => a - b)).toEqual([997, 998, 999]);
  });

  it('should paint every row on screen, the kept ones and the new alike', () => {
    const rows = list(1000);
    rows.draw(0, 3);
    rows.draw(1, 3);

    expect(rows.painted.sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it('should take a window taller than the list as the whole list, and a room of nothing as one row', () => {
    expect(list(2).draw(0, 10)).toEqual(['row 0', 'row 1']);
    expect(list(5).draw(2, 0)).toEqual(['row 2']);
  });
});

describe('promptCountBounds()', () => {
  it('should read required as a min of one and no max as unlimited', () => {
    expect(promptCountBounds({ message: 'Q?' })).toEqual({ max: Infinity, min: 0 });
    expect(promptCountBounds({ message: 'Q?', required: true })).toEqual({ max: Infinity, min: 1 });
    expect(promptCountBounds({ max: 3, message: 'Q?', min: 2, required: true })).toEqual({
      max: 3,
      min: 2,
    });
  });

  it('should refuse what is not a whole number, naming the question', () => {
    for (const bad of [{ min: 1.5 }, { min: -1 }, { max: 1.5 }, { max: Number.NaN }]) {
      const bounds = promptCountBounds({ message: 'Q?', ...bad });
      expect(bounds).toBeInstanceOf(PromptError);
      expect((bounds as PromptError).message).toBe(
        '"Q?" has a min or max that is not a whole number'
      );
    }
  });

  it('should refuse a min over the max', () => {
    const bounds = promptCountBounds({ max: 1, message: 'Q?', min: 2 });

    expect((bounds as PromptError).message).toBe('"Q?" has a min greater than its max');
  });
});

describe('promptCountComplaint()', () => {
  it('should say nothing about a count inside the bounds', () => {
    expect(promptCountComplaint(0, 0, Infinity)).toBe(undefined);
    expect(promptCountComplaint(2, 1, 3)).toBe(undefined);
    expect(promptCountComplaint(3, 3, 3)).toBe(undefined);
  });

  it('should keep the message translators already carry for a minimum of one', () => {
    expect(promptCountComplaint(0, 1, Infinity)).toBe('Choose at least one');
  });

  it('should name any other minimum, and the maximum', () => {
    expect(promptCountComplaint(1, 2, Infinity)).toBe('Choose at least 2');
    expect(promptCountComplaint(4, 0, 3)).toBe('Choose at most 3');
  });
});

describe('decimalPlaces()', () => {
  // `number()` read this with a regex and the slider by splitting; the two were
  // compared over two million values, random bit patterns among them, and never
  // disagreed. These are the cases each was written for
  it.each([
    [0, 0],
    [7, 0],
    [-1, 0],
    [0.5, 1],
    [-0.25, 2],
    [0.1 + 0.2, 17],
    [1e-7, 7],
    [-1e-7, 7],
    [1.5e-7, 8],
    [5e-324, 324],
    [1e21, 0],
    [-1.25e21, 0],
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [Number.NEGATIVE_INFINITY, 0],
  ])('should count %s as %s places', (value, places) => {
    expect(decimalPlaces(value)).toBe(places);
  });
});

describe('clampProgress() and progressTotal()', () => {
  it('should hold a value between nothing and the total', () => {
    expect(clampProgress(5, 10)).toBe(5);
    expect(clampProgress(-3, 10)).toBe(0);
    expect(clampProgress(99, 10)).toBe(10);
  });

  it('should read a value that is not finite as nothing, as renderBar() does', () => {
    expect(clampProgress(Number.NaN, 10)).toBe(0);
    expect(clampProgress(Number.POSITIVE_INFINITY, 10)).toBe(0);
    expect(clampProgress(Number.NEGATIVE_INFINITY, 10)).toBe(0);
  });

  it('should hold nothing against a total that is not a positive, finite number', () => {
    // it is public, so a total that did not come through progressTotal() is a
    // thing a caller can hand it: NaN came back as NaN and -1 as -1
    for (const total of [Number.NaN, -1, 0, Number.POSITIVE_INFINITY]) {
      expect(clampProgress(5, total)).toBe(0);
    }
  });

  it('should keep only a positive, finite total', () => {
    expect(progressTotal(40, 100)).toBe(40);
    expect(progressTotal(0.5, 100)).toBe(0.5);
    for (const total of [undefined, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(progressTotal(total, 100)).toBe(100);
    }
  });
});

describe('progressStep() and progressPercent()', () => {
  it('should step in whole percents, at least one, and fall back to 10', () => {
    expect(progressStep(25)).toBe(25);
    expect(progressStep(0.3)).toBe(1);
    expect(progressStep(7.5)).toBe(8);
    for (const step of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(progressStep(step)).toBe(10);
    }
  });

  it('should round down to the step, and say 100 when finished whatever the step', () => {
    expect(progressPercent(0.5, 1)).toBe(50);
    expect(progressPercent(0.57, 10)).toBe(50);
    expect(progressPercent(1, 30)).toBe(100);
    expect(progressPercent(0.95, 30)).toBe(90);
  });

  it('should never be NaN or a fraction, whatever the ratio or the step', () => {
    // `Math.floor(whole / Infinity) * Infinity` is `0 * Infinity`, which was
    // NaN%, and a step of 0.3 wrote 49.8%
    for (const ratio of [0, 0.5, 1, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      for (const step of [Number.POSITIVE_INFINITY, Number.NaN, 0.3, -1, 10]) {
        expect(Number.isInteger(progressPercent(ratio, step)), `${ratio} by ${step}`).toBe(true);
      }
    }
    expect(progressPercent(Number.NaN, 10)).toBe(0);
    expect(progressPercent(0.5, 0.3)).toBe(50);
  });

  it('should draw 0% for a state built by hand that holds a NaN', () => {
    // progressView() is public, and a state somebody built is not one a facade
    // clamped: the percentage used to read the ratio without the bar's guard
    const state = progressState('x', 10);
    state.current.set(Number.NaN);
    const view = progressView(state, {
      barWidth: () => 4,
      empty: '-',
      filled: '#',
      live: false,
      step: Number.POSITIVE_INFINITY,
    });

    expect(progressRatio(state)).toBeNaN();
    expect(renderToString(view, { width: 20 }).trim()).toBe('x 0%');
  });
});

describe('the shared constants', () => {
  it('should be what each component had written for itself', () => {
    expect(MAX_TIMER_DELAY).toBe(2147483647);
    expect(DIGIT_COLUMNS).toBe(9);
    expect(noSize()).toEqual({ height: 0, width: 0 });
    expect([finiteSize(3), finiteSize(Infinity)]).toEqual([3, undefined]);
    expect([fitsTimer(MAX_TIMER_DELAY), fitsTimer(MAX_TIMER_DELAY + 1)]).toEqual([true, false]);
    expect(TREE_FIXED).toEqual({ 'flex-shrink': 0, 'white-space': 'nowrap' });
  });

  it('should hand over the tree run frozen, since it is one object every tree reads', () => {
    expect(Object.isFrozen(TREE_FIXED)).toBe(true);
  });
});

describe('one definition of each', () => {
  /** Every TypeScript source under `src/`, with its path relative to it. */
  const sources = (function walk(dir: string): [string, string][] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return walk(path);
      }
      return entry.name.endsWith('.ts')
        ? [[path.slice(src.length + 1), readFileSync(path, 'utf-8')] as [string, string]]
        : [];
    });
  })(src);

  /** How many sources say this, and which. */
  function sites(pattern: RegExp): string[] {
    return sources.flatMap(([path, text]) =>
      Array.from(text.matchAll(new RegExp(pattern.source, 'g')), () => path)
    );
  }

  it.each([
    ['the walk to the next row on offer', /function (?:prompt)?[sS]eek\b/],
    ['the window of built rows', /function builtRows\b/],
    ['the count of decimal places', /function decimal(?:s|Places)\b/],
    ['the longest a timer waits', /\bMAX_(?:TIMER_)?DELAY\b(?::\s*\w+)?\s*=/],
    ['the longest a timer waits, written out', /\b2 \*\* 31 - 1\b|\b2_?147_?483_?647\b/],
    ['the percentage a bar shows', /Math\.floor\(whole \/ /],
    ['how many columns a digit sorts', /\bDIGIT(?:S|_COLUMNS)\b\s*=/],
    ['a raw element that takes no room', /function noSize\b/],
    ['a size that is not finite', /function finiteSize\b/],
    ['whether a timer can wait it', /function fitsTimer\b/],
    ['a run of a tree drawn at its own width', /\b(?:TREE_)?FIXED\b\s*(?::[^=]*)?=/],
    // `tokenClasses()` in `token.ts`; the prompt's layer and the text area's wrote it
    // out beside the code view's until SIG-597
    ['the classes of a run of code in a token', /sigil-token-\$\{/],
    // `field-layout.ts`; `prompt.ts` held it until SIG-615 and re-exports it
    ['the wrap of a field into rows of cells', /function layoutField\b/],
    ['the column a vertical move aims at', /function offsetIn\b/],
    ['the message for too many ticked', /__`Choose at most/],
    ['the message for too few ticked', /__`Choose at least \$/],
  ])('should define %s in one place', (_, pattern) => {
    expect(sites(pattern)).toHaveLength(1);
  });

  it('should leave the progress bars no clamp of their own', () => {
    expect(sites(/function clamp\(next: number\)/)).toEqual([]);
  });
});
