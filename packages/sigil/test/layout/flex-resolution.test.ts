import {
  distributeCells,
  layoutTree,
  type LayoutNode,
  measureSubtree,
} from '../../src/layout/index.js';
import { box } from './helpers.js';
import { rng } from './random.js';
import { describe, expect, it } from 'vitest';

/**
 * The flexible-length resolution, against CSS Flexbox §9.7 written out again.
 *
 * `resolveFlexible()` is the engine's reading of steps 1 to 5 and the only way to
 * say it is right is to hold it against somebody else's: `reference()` below is
 * the algorithm as the specification words it, over plain numbers, with none of
 * the engine's structure -- no `Item`, no `frozen` flag read back from a
 * measurement, and a list of sizes where the engine keeps a field. A difference
 * between the two is one of them misreading the text.
 *
 * What it cannot be is real arithmetic, because the engine works in whole cells
 * and CSS does not. The two places a fraction turns up are the two places the
 * reference rounds, and they are the engine's rules rather than something to
 * discover: the fraction of the initial free space that step 4b hands out is
 * floored, and step 4c's division goes through `distributeCells()`, which floors
 * and carries the remainder forward. Everything between them -- which way the line
 * goes, who is frozen, what a violation is, and what freezes -- is exactly the
 * specification's, over the whole-cell targets those two produce.
 */

interface Entry {
  /** The flex base size, a border-box size, as the engine has it. */
  base: number;
  grow: number;
  margin: number;
  max: number | undefined;
  min: number | undefined;
  shrink: number;
}

/** A clamp where a minimum beats a maximum, which is CSS's, written out separately. */
function clamp(value: number, min: number | undefined, max: number | undefined): number {
  return Math.max(min ?? 0, Math.min(value, max ?? Number.POSITIVE_INFINITY));
}

/** Slack for a factor sum such as `0.1 + 0.2 + 0.7`, which a double calls just under one. */
const SLACK = 1e-9;

/**
 * §9.7, steps 1 to 5.
 *
 * @param entries - The items on one line.
 * @param space - The inner main size of the container.
 * @param gap - The gap between items.
 * @returns The used main size of each item, margins not included.
 */
function reference(entries: Entry[], space: number, gap: number): number[] {
  const count = entries.length;
  const outer = gap * (count - 1) + entries.reduce((sum, entry) => sum + entry.margin, 0);
  const hypothetical = entries.map((entry) => clamp(entry.base, entry.min, entry.max));

  // 1. use the grow factor if the hypothetical sizes leave room, the shrink factor if not
  const growing = hypothetical.reduce((a, b) => a + b, 0) + outer < space;
  const factor = (index: number): number =>
    growing ? (entries[index] as Entry).grow : (entries[index] as Entry).shrink;

  // 2. freeze what cannot flex, at its hypothetical size
  const frozen = entries.map((entry, index) => {
    const base = entry.base;
    const hypo = hypothetical[index] as number;
    return factor(index) === 0 || (growing ? base > hypo : base < hypo);
  });
  const target = entries.map((entry, index) =>
    frozen[index] ? (hypothetical[index] as number) : entry.base
  );

  // 3. the initial free space: frozen items at their targets, the rest at their bases
  const initialFree = space - outer - target.reduce((a, b) => a + b, 0);

  // 4. loop
  while (frozen.some((flag) => !flag)) {
    const unfrozen = entries.map((_, index) => index).filter((index) => !frozen[index]);

    // b. the remaining free space, then the fraction of the initial one if that is smaller
    let remaining =
      space -
      outer -
      entries.reduce(
        (sum, entry, index) => sum + (frozen[index] ? (target[index] as number) : entry.base),
        0
      );
    const sum = unfrozen.reduce((total, index) => total + factor(index), 0);
    if (sum < 1 - SLACK) {
      const fraction = Math.floor(Math.abs(initialFree) * sum + SLACK);
      if (fraction < Math.abs(remaining)) {
        remaining = initialFree < 0 ? -fraction : fraction;
      }
    }

    // c. distribute it by the factor, scaled by the base size when shrinking
    const weights = entries.map((entry, index) =>
      frozen[index] ? 0 : growing ? factor(index) : factor(index) * entry.base
    );
    const shares = distributeCells(Math.abs(remaining), weights);
    const unclamped = new Map<number, number>();
    for (const index of unfrozen) {
      const entry = entries[index] as Entry;
      unclamped.set(index, entry.base + (remaining < 0 ? -1 : 1) * (shares[index] as number));
    }

    // d. fix the violations
    let total = 0;
    const clamped = new Map<number, number>();
    for (const index of unfrozen) {
      const entry = entries[index] as Entry;
      const adjusted = clamp(unclamped.get(index) as number, entry.min, entry.max);
      clamped.set(index, adjusted);
      total += adjusted - (unclamped.get(index) as number);
    }

    // e. freeze by the sign of the total violation
    for (const index of unfrozen) {
      const change = (clamped.get(index) as number) - (unclamped.get(index) as number);
      target[index] = clamped.get(index) as number;
      if (total === 0 || (total > 0 && change > 0) || (total < 0 && change < 0)) {
        frozen[index] = true;
      }
    }
  }

  return target;
}

/** The row an entry list is laid out as: one box of `height: 1` each, in a `width` wide row. */
function row(entries: Entry[], space: number, gap: number): LayoutNode {
  return box(
    { 'flex-direction': 'row', gap: String(gap) },
    ...entries.map((entry) =>
      box({
        'flex-grow': String(entry.grow),
        'flex-shrink': String(entry.shrink),
        height: '1',
        'margin-left': String(entry.margin),
        ...(entry.max === undefined ? {} : { 'max-width': String(entry.max) }),
        ...(entry.min === undefined ? {} : { 'min-width': String(entry.min) }),
        width: String(entry.base),
      })
    )
  );
}

/** The widths the engine gives each item of a row. */
function engine(entries: Entry[], space: number, gap: number): number[] {
  return layoutTree(row(entries, space, gap), { height: 1, width: space }).children.map(
    (child) => child.box.width
  );
}

const entry = (base: number, extra: Partial<Entry> = {}): Entry => ({
  base,
  grow: 0,
  margin: 0,
  max: undefined,
  min: undefined,
  shrink: 1,
  ...extra,
});

describe('flexible lengths, against CSS Flexbox 9.7', () => {
  const FACTORS = [0, 0, 0.1, 0.2, 0.25, 0.3, 0.5, 0.7, 0.75, 1, 1, 2, 3];

  /** One random line: sizes, factors, limits that sometimes cross, margins and a gap. */
  function generate(random: () => number): { entries: Entry[]; gap: number; space: number } {
    const int = (below: number): number => Math.floor(random() * below);
    const pick = <T>(values: T[]): T => values[int(values.length)] as T;
    const entries = Array.from({ length: 1 + int(5) }, (): Entry => {
      const limits = random();
      return {
        base: int(14),
        grow: pick(FACTORS),
        margin: random() < 0.2 ? int(3) : 0,
        // a maximum under a minimum happens on purpose: the minimum wins
        max: limits < 0.35 ? int(14) : undefined,
        min: limits > 0.25 && limits < 0.7 ? int(12) : undefined,
        shrink: pick(FACTORS),
      };
    });
    return { entries, gap: random() < 0.25 ? int(3) : 0, space: int(36) };
  }

  for (const seed of [1, 2, 3, 12345, 987654321]) {
    it(`should give every item the size §9.7 does (seed ${seed})`, () => {
      const random = rng(seed);
      const failures: string[] = [];

      for (let round = 0; round < 3000; round++) {
        const { entries, gap, space } = generate(random);
        const wanted = reference(entries, space, gap);
        const got = engine(entries, space, gap);
        if (wanted.join() !== got.join()) {
          failures.push(
            `${JSON.stringify({ entries, gap, space })}\n  css ${wanted.join()}, engine ${got.join()}`
          );
        }
      }

      expect(failures.slice(0, 3), `${failures.length} of 3000 differ`).toEqual([]);
    });
  }

  it('should reach the cases it is written for', () => {
    // a corpus that never reaches a clamp, or a fraction, or a line that shrinks
    // past a minimum would pass whatever the engine did with them
    const random = rng(7);
    const seen = new Set<string>();
    for (let round = 0; round < 3000; round++) {
      const { entries, gap, space } = generate(random);
      const hypothetical = entries.reduce((sum, e) => sum + clamp(e.base, e.min, e.max), 0);
      const margins = entries.reduce((sum, e) => sum + e.margin, 0);
      const growing = hypothetical + margins + gap * (entries.length - 1) < space;
      const used = reference(entries, space, gap);
      seen.add(growing ? 'grows' : 'shrinks');
      if (entries.some((e) => e.grow > 0 && e.grow < 1)) {
        seen.add('fractional grow');
      }
      if (entries.some((e) => e.shrink > 0 && e.shrink < 1)) {
        seen.add('fractional shrink');
      }
      if (entries.some((e, index) => e.max !== undefined && used[index] === e.max)) {
        seen.add('a max binds');
      }
      if (entries.some((e, index) => e.min !== undefined && used[index] === e.min)) {
        seen.add('a min binds');
      }
      // the case the old engine got wrong by deciding from the bases: the bases fit
      // and the hypothetical sizes do not
      if (
        entries.reduce((sum, e) => sum + e.base + e.margin, 0) + gap * (entries.length - 1) <
          space &&
        hypothetical + margins + gap * (entries.length - 1) > space
      ) {
        seen.add('a minimum turns a grow into a shrink');
      }
    }

    expect([...seen].sort()).toEqual([
      'a max binds',
      'a min binds',
      'a minimum turns a grow into a shrink',
      'fractional grow',
      'fractional shrink',
      'grows',
      'shrinks',
    ]);
  });
});

describe('the freeze loop, one case at a time', () => {
  it('should take a fraction of what the line started with, after a clamp, from the bases', () => {
    // the ticket's own row. Width 0, shrink factors .2 .7 .1 .1 over bases 8 2 6 4: the second
    // is taken to nothing by its share, which is a min violation, and the other three
    // shrink by their fraction of the *initial* 20 -- 8 of it, from their bases. In real
    // numbers that is [3.08, 0, 4.15, 2.77]; the cells are [4, 0, 4, 2] because
    // `distributeCells()` carries the remainder forward, and each is within one cell of
    // CSS. The engine used to stop at [0, 0, 3, 2]
    const entries = [
      entry(8, { shrink: 0.2 }),
      entry(2, { shrink: 0.7 }),
      entry(6, { shrink: 0.1 }),
      entry(4, { shrink: 0.1 }),
    ];
    expect(engine(entries, 0, 0)).toEqual([4, 0, 4, 2]);
    expect(reference(entries, 0, 0)).toEqual([4, 0, 4, 2]);
  });

  it('should decide to shrink from the hypothetical sizes, not the bases', () => {
    // 4 + 4 fits in 10, but the first's minimum is 8: the hypothetical sizes are 8 + 4,
    // which do not, so the line shrinks. The first is frozen at 8 and the second, which
    // cannot shrink, stays at 4 and hangs out; read from the bases the line grew, and
    // the second was taken down to the 2 that is left
    const entries = [entry(4, { grow: 1, min: 8 }), entry(4, { grow: 1, shrink: 0 })];
    expect(engine(entries, 10, 0)).toEqual([8, 4]);
    expect(reference(entries, 10, 0)).toEqual([8, 4]);
  });

  it('should freeze the maximums when the total violation is negative, and only those', () => {
    // 20 across three equal weights is 6, 7, 7: the first is held to 2 (a max violation
    // of 4) and the second pushed up to 8 (a min violation of 1), so the total is
    // negative and only the first freezes. The second is recomputed with the 18 that is
    // left and is 9, which is more than its minimum -- frozen at 8 it would have been
    // 8, and the third 10
    const entries = [
      entry(0, { grow: 1, max: 2 }),
      entry(0, { grow: 1, min: 8 }),
      entry(0, { grow: 1 }),
    ];
    expect(engine(entries, 20, 0)).toEqual([2, 9, 9]);
    expect(reference(entries, 20, 0)).toEqual([2, 9, 9]);
  });

  it('should freeze the minimums when the total violation is positive, and only those', () => {
    // 10 across three equal weights is 3, 3, 4: the first is pushed up to 8 (a min
    // violation of 5) and the second held to 2 (a max violation of 1), so the total is
    // positive and only the first freezes. With 2 left the second is handed 1, which is
    // under its maximum -- frozen at 2 it would have kept it, and left the third none
    const entries = [
      entry(0, { grow: 1, min: 8 }),
      entry(0, { grow: 1, max: 2 }),
      entry(0, { grow: 1 }),
    ];
    expect(engine(entries, 10, 0)).toEqual([8, 1, 1]);
    expect(reference(entries, 10, 0)).toEqual([8, 1, 1]);
  });
});

describe('what a row reports it can be squeezed to', () => {
  const shrinker = (factor: string, width: string, rest: Record<string, string> = {}) =>
    box({ 'flex-shrink': factor, height: '1', width, ...rest });
  const minimum = (...children: LayoutNode[]): number =>
    measureSubtree(box({ 'flex-direction': 'row' }, ...children), 100).minWidth ?? Number.NaN;

  it('should report no room to give up where the shrink factors sum to less than one', () => {
    // half of an overflow comes back and half stays out, however small the room: so
    // the smallest the box fits in is the thirty it asks for, where it reported nothing
    expect(minimum(shrinker('0.5', '30'))).toBe(30);
    expect(minimum(shrinker('0.2', '12'), shrinker('0.3', '8'))).toBe(20);
  });

  it('should still report the floors where the factors reach one', () => {
    expect(minimum(shrinker('1', '30'))).toBe(0);
    expect(minimum(shrinker('0.5', '15'), shrinker('0.5', '15'))).toBe(0);
    expect(minimum(shrinker('0.6', '15', { 'min-width': '4' }), shrinker('0.6', '15'))).toBe(4);
  });

  it('should not count a factor that has nothing to give', () => {
    // the first is held at its minimum, so only the half is left to squeeze with
    expect(minimum(shrinker('1', '10', { 'min-width': '10' }), shrinker('0.5', '10'))).toBe(20);
  });

  it('should agree with what the placement does at the size it reports', () => {
    // laid out in exactly its minimum nothing hangs out; one cell under it, something does
    for (const children of [
      () => [shrinker('0.5', '30')],
      () => [shrinker('0.2', '12'), shrinker('0.3', '8')],
      () => [shrinker('0.5', '15'), shrinker('0.5', '15')],
    ]) {
      const tree = (): LayoutNode => box({ 'flex-direction': 'row' }, ...children());
      const least = measureSubtree(tree(), 100).minWidth as number;
      const used = (width: number): number =>
        layoutTree(tree(), { height: 1, width })
          .children.map((child) => child.box.width)
          .reduce((a, b) => a + b, 0);

      expect(used(least)).toBeLessThanOrEqual(least);
      if (least > 0) {
        expect(used(least - 1)).toBeGreaterThan(least - 1);
      }
    }
  });

  it('should count a factor that is never frozen, whatever it holds', () => {
    // a basis of nothing has a weight of nothing, so a spacer's factor stays in the sum
    // for good and is what lets the whole overflow come back: this row fits in 0
    const spacer = box({ 'flex-basis': '0', 'flex-grow': '1', height: '1' });
    expect(minimum(spacer, shrinker('0.5', '30'))).toBe(0);
    const row = box({ 'flex-direction': 'row' }, spacer, shrinker('0.5', '30'));
    expect(layoutTree(row, { height: 1, width: 5 }).children.map((c) => c.box.width)).toEqual([
      0, 5,
    ]);
  });

  it('should report the size a box is held to when its basis is past its maximum', () => {
    // a box thirty wide held to twenty hangs out of any room under twenty, and a rule
    // skipped for the sake of its basis would report nothing
    expect(minimum(shrinker('0.5', '30', { 'max-width': '20' }))).toBe(20);
  });

  it('should be right more often than the sum of floors it replaces, and over-report rarely', () => {
    // 600 random shrink-only rows: one to four boxes, clamps that cross, and a
    // zero-basis grower now and again, each laid out at every width from 0 to 60. "Right"
    // is the smallest width from which the row fits at every wider one. Counted on
    // seed 99 this was 495 right, 85 too small and 20 too large; the sum of floors it
    // replaces was 357 right, 243 too small and none too large. Kept to 600 rows and 61
    // widths, about 0.15 s, because a runner is 16 to 41 times slower than the machine
    // this was written on and a test has ten seconds. The bounds below
    // are loose on purpose -- it is an approximation, and the entry in AGENTS.md says
    // where it is not exact -- but they fail if it stops being better than the sum
    const random = rng(99);
    const int = (below: number): number => Math.floor(random() * below);
    const factors = ['0', '0.1', '0.25', '0.4', '0.5', '0.7', '1', '1', '2'];
    let right = 0;
    let large = 0;
    let rows = 0;

    for (let round = 0; round < 600; round++) {
      const kids = Array.from({ length: 1 + int(4) }, () => {
        const declarations: Record<string, string> = {
          'flex-shrink': factors[int(factors.length)] as string,
          height: '1',
          width: String(int(14)),
        };
        if (random() < 0.3) {
          declarations['min-width'] = String(int(10));
        }
        if (random() < 0.25) {
          declarations['max-width'] = String(int(14));
        }
        if (random() < 0.15) {
          declarations['flex-basis'] = '0';
          declarations['flex-grow'] = '1';
        }
        return declarations;
      });
      const tree = (): LayoutNode => box({ 'flex-direction': 'row' }, ...kids.map((k) => box(k)));
      const fits = (width: number): boolean =>
        layoutTree(tree(), { height: 1, width })
          .children.map((child) => child.box.width)
          .reduce((a, b) => a + b, 0) <= width;

      let least = 60;
      while (least > 0 && fits(least - 1)) {
        least--;
      }
      if (!fits(60)) {
        continue;
      }

      const reported = measureSubtree(tree(), 1000).minWidth as number;
      rows++;
      right += reported === least ? 1 : 0;
      large += reported > least ? 1 : 0;
    }

    expect(right / rows).toBeGreaterThan(0.75);
    expect(large / rows).toBeLessThan(0.05);
  });

  it('should leave what a grower contributes alone, whatever its factor', () => {
    const grower = (factor: string) =>
      box(
        { 'flex-basis': '0', 'flex-grow': factor, height: '1' },
        box({ height: '1', width: '12' })
      );
    const width = (factor: string): number =>
      measureSubtree(box({ 'flex-direction': 'row' }, grower(factor)), 100).width;

    // a row's width does not jump when `flex-grow` leaves zero or crosses one
    expect(width('0.1')).toBe(width('1'));
    expect(width('0.5')).toBe(width('1'));
  });
});
