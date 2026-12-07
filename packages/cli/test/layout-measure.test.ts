import { run, STACK } from './spawned.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * `packages/sigil/scripts/layout-measure.mjs` compares two checkouts' layout
 * engines, each through its own `dist/`, so the one thing a test can say about
 * it is whether it sees a difference where there is one -- which needs a second
 * checkout, and a whole one is a build. A directory of four files stands in for
 * one: its `dist/` re-exports this checkout's own, and its `layoutTree()` is the
 * real one with every box pulled to the origin, which stacks content on content
 * and is exactly what the measure counts.
 *
 * It lives here because this package's tests are the ones that require a build,
 * which the script reads.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const script = join(root, 'packages/sigil/scripts/layout-measure.mjs');
const dist = join(root, 'packages/sigil/dist');

const made = mkdtempSync(join(tmpdir(), 'sigil-layout-measure-'));
afterAll(() => rmSync(made, { force: true, recursive: true }));

/**
 * A checkout whose layout engine is this one's, with `change` done to each child box
 * of the result: one made of nothing but what the measure counts.
 */
function standIn(name: string, change: string): string {
  const checkout = join(made, name);
  const out = join(checkout, 'packages/sigil/dist');
  mkdirSync(out, { recursive: true });

  for (const name of ['layout', 'style', 'width', 'wrap']) {
    const real = pathToFileURL(join(dist, `${name}.mjs`)).href;
    writeFileSync(
      join(out, `${name}.mjs`),
      name === 'layout'
        ? `import { layoutTree as real } from ${JSON.stringify(real)};
export * from ${JSON.stringify(real)};
export function layoutTree(node, options) {
  const result = real(node, options);
  const pull = (laid) => {
    for (const child of laid.children) {
      ${change}
      pull(child);
    }
  };
  pull(result);
  return result;
}
`
        : `export * from ${JSON.stringify(real)};\n`
    );
  }
  return checkout;
}

/** A checkout whose layout engine drops every box on the origin. */
const stacked = () => standIn('stacked', 'child.box = { ...child.box, x: 0, y: 0 };');

/** A checkout whose layout engine makes every box one cell narrower, so that less is drawn. */
const narrowed = () =>
  standIn('narrowed', 'child.box = { ...child.box, width: Math.max(0, child.box.width - 1) };');

/** The number on a line of the report, such as `better`. */
function figure(stdout: string, label: string): number {
  const match = new RegExp(`^\\s+${label}\\s+([\\d,]+)`, 'm').exec(stdout);
  expect(match, `no ${label} line in\n${stdout}`).not.toBeNull();
  return Number(match![1].replaceAll(',', ''));
}

const small = ['--seeds', '2', '--trees', '20'];

describe('the layout measure script (SIG-910)', () => {
  it('should find nothing to say about a checkout compared with itself', async () => {
    const ran = await run(script, root, [root, ...small]);

    expect(ran.stderr).toBe('');
    expect(ran.stderr + ran.stdout).not.toMatch(STACK);
    expect(ran.code).toBe(0);
    expect(figure(ran.stdout, 'differ')).toBe(0);
    expect(figure(ran.stdout, 'better')).toBe(0);
    expect(figure(ran.stdout, 'worse')).toBe(0);
  });

  it('should count a layout better where the head stacks fewer boxes than the base', async () => {
    const ran = await run(script, root, [stacked(), root, ...small]);

    expect(ran.code).toBe(0);
    expect(figure(ran.stdout, 'better')).toBeGreaterThan(0);
    expect(figure(ran.stdout, 'worse')).toBe(0);
  });

  it('should count the same layouts worse with the checkouts the other way round', async () => {
    const ran = await run(script, root, [root, stacked(), ...small]);

    expect(ran.code).toBe(0);
    expect(figure(ran.stdout, 'worse')).toBeGreaterThan(0);
    expect(figure(ran.stdout, 'better')).toBe(0);
  });

  it('should print the smallest tree it can for a layout that got worse', async () => {
    const ran = await run(script, root, [root, stacked(), ...small, '--show', '1']);

    expect(ran.code).toBe(0);
    expect(ran.stdout).toMatch(/^seed \d+, at \d+x\d+: \d+ -> \d+ cells$/m);
    expect(ran.stdout).toMatch(/box\(/);
  });

  // SIG-948: the content line said how many cells the leaves lost and not where, and a fall
  // of three thousand in a sweep that moved forty-three layouts was untraceable from it
  it('should say how many layouts the leaves lost cells in, and print the first of them cut down', async () => {
    const ran = await run(script, root, [root, narrowed(), ...small, '--fell', '1']);

    expect(ran.code).toBe(0);
    expect(figure(ran.stdout, 'leaf cells fell in')).toBeGreaterThan(0);
    expect(ran.stdout).toMatch(/leaf cells fell in [\d,]+ layouts and rose in 0$/m);
    expect(ran.stdout).toMatch(/^seed \d+, at \d+x\d+: \d+ -> \d+ cells of leaf$/m);
    expect(ran.stdout).toMatch(/box\(/);
  });

  it('should print no layout for --fell where nothing fell', async () => {
    const ran = await run(script, root, [root, ...small, '--fell', '3']);

    expect(ran.code).toBe(0);
    expect(ran.stdout).not.toMatch(/^seed /m);
    expect(ran.stdout).toMatch(/leaf cells fell in 0 layouts and rose in 0$/m);
  });

  describe('per size (SIG-976)', () => {
    /** The rows of the `by size` table, by the name of the size, as the figures printed. */
    function table(stdout: string): Map<string, number[]> {
      const rows = new Map<string, number[]>();
      const section = stdout.slice(stdout.indexOf('\nby size'));
      for (const line of section.split('\n')) {
        const match = /^\s+(\d+x\d+|all)((?:\s+[-+]?[\d,]+)+)\s*$/.exec(line);
        if (match !== null) {
          rows.set(
            match[1],
            match[2]
              .trim()
              .split(/\s+/)
              .map((n) => Number(n.replaceAll(',', '')))
          );
        }
      }
      return rows;
    }
    // the columns, in the order the table prints them
    const [LAYOUTS, BETTER, WORSE, FEWER, MORE, NET, LEAF] = [0, 1, 2, 3, 4, 5, 6];
    const sizes = ['0x0', '1x1', '3x2', '7x4', '13x6', '40x12', '80x24'];

    // the stacked checkout as the base is every layout better, and as the head every one worse,
    // so that the worse-side columns hold figures in one run and the better-side in the other
    it.each([
      ['better', (a: string, b: string) => [a, b]],
      ['worse', (a: string, b: string) => [b, a]],
    ] as const)(
      'should break the sweep down by size, and the total row should be the lines above it (%s)',
      async (_, order) => {
        const [base, head] = order(stacked(), root);
        const ran = await run(script, root, [base, head, ...small]);
        const rows = table(ran.stdout);
        const all = rows.get('all')!;

        expect(ran.code).toBe(0);
        expect([...rows.keys()]).toEqual([...sizes, 'all']);
        // the rows add up to the total row...
        for (const column of [LAYOUTS, BETTER, WORSE, FEWER, MORE, NET, LEAF]) {
          const sum = sizes.reduce((total, size) => total + rows.get(size)![column], 0);
          expect(sum, `column ${column}`).toBe(all[column]);
        }
        // ...and the total row is each of the lines the report had before it, which the rows were
        // not summed into: adding up alone is what a wrong figure in every row also does
        const number = (pattern: RegExp) => {
          const match = pattern.exec(ran.stdout);
          expect(match, `${pattern} in\n${ran.stdout}`).not.toBeNull();
          return Number(match!.slice(1).join('').replaceAll(',', ''));
        };
        expect(all[LAYOUTS]).toBe(number(/^ {2}differ\s+[\d,]+\s+of ([\d,]+)$/m));
        expect(all[BETTER]).toBe(figure(ran.stdout, 'better'));
        expect(all[WORSE]).toBe(figure(ran.stdout, 'worse'));
        expect(all[FEWER]).toBe(number(/^ {2}better\s+[\d,]+\s+([\d,]+) cells fewer$/m));
        expect(all[MORE]).toBe(number(/^ {2}worse\s+[\d,]+\s+([\d,]+) cells more$/m));
        expect(all[NET]).toBe(number(/\(net (-?[\d,]+) cells\)$/m));
        expect(all[LEAF]).toBe(number(/\(([+-]?[\d,]+) cells of leaf\)$/m));
        expect(all[BETTER] + all[WORSE]).toBe(figure(ran.stdout, 'differ'));
        expect(all[_ === 'better' ? BETTER : WORSE]).toBeGreaterThan(0);
        expect(rows.get('80x24')![_ === 'better' ? BETTER : WORSE]).toBeGreaterThan(0);
      }
    );

    it('should measure one size alone, to the figures its row has in the whole sweep', async () => {
      const whole = await run(script, root, [stacked(), root, ...small]);
      const one = await run(script, root, [stacked(), root, ...small, '--size', '80x24']);
      const row = table(one.stdout);

      expect(one.code).toBe(0);
      expect([...row.keys()]).toEqual(['80x24']);
      expect(row.get('80x24')).toEqual(table(whole.stdout).get('80x24'));
      expect(one.stdout).toMatch(/^40 layouts: 2 seeds, 20 trees, 1 size, 80x24$/m);
      expect(figure(one.stdout, 'better')).toBe(row.get('80x24')![BETTER]);
      expect(figure(one.stdout, 'differ')).toBe(
        row.get('80x24')![BETTER] + row.get('80x24')![WORSE]
      );
    });

    it('should measure a size the corpus does not have, and say it is not one', async () => {
      const ran = await run(script, root, [stacked(), root, ...small, '--size=120x40']);

      expect(ran.code).toBe(0);
      expect(ran.stdout).toMatch(
        /^40 layouts: .*, 1 size, 120x40, which is not one of the corpus's$/m
      );
      expect(table(ran.stdout).get('120x40')![BETTER]).toBeGreaterThan(0);
    });

    it('should print the cut-down layouts of the one size it was asked about', async () => {
      const ran = await run(script, root, [
        root,
        stacked(),
        ...small,
        '--size',
        '13x6',
        '--show',
        '1',
      ]);

      expect(ran.code).toBe(0);
      expect(ran.stdout).toMatch(/^seed \d+, at 13x6: \d+ -> \d+ cells$/m);
    });
  });

  describe('per class of tree (SIG-987)', () => {
    /** The report without the time, which is the one line two runs of one sweep do not share. */
    const untimed = (stdout: string) => stdout.replace(/^ {2}time .*$/m, '');

    it('should say nothing of a class in a sweep of the corpus, which it was before there was one', async () => {
      const plain = await run(script, root, [stacked(), root, ...small]);
      const named = await run(script, root, [stacked(), root, ...small, '--class', 'corpus']);

      expect(plain.stdout).toMatch(/^280 layouts: 2 seeds, 20 trees, 7 sizes$/m);
      expect(untimed(named.stdout)).toBe(untimed(plain.stdout));
    });

    it('should sweep the wrapping column class apart, and say which class it was', async () => {
      const corpus = await run(script, root, [stacked(), root, ...small]);
      const ran = await run(script, root, [stacked(), root, ...small, '--class=column']);

      expect(ran.code).toBe(0);
      expect(ran.stdout).toMatch(/^280 layouts: 2 seeds, 20 trees, 7 sizes, column trees$/m);
      expect(figure(ran.stdout, 'better')).toBeGreaterThan(0);
      // other trees, and not the corpus's again: the header line is the one thing that differs
      // whichever trees were drawn, so it is left out of the comparison
      const body = (stdout: string) => untimed(stdout).split('\n').slice(3).join('\n');
      expect(body(ran.stdout)).not.toBe(body(corpus.stdout));
    });

    it('should measure one size of the column class, as it does of the corpus', async () => {
      const ran = await run(script, root, [
        stacked(),
        root,
        ...small,
        '--class',
        'column',
        '--size',
        '7x4',
      ]);

      expect(ran.code).toBe(0);
      expect(ran.stdout).toMatch(/^40 layouts: 2 seeds, 20 trees, 1 size, 7x4, column trees$/m);
    });

    it('should refuse a class it does not have, naming the ones it does', async () => {
      const ran = await run(script, root, [root, ...small, '--class', 'wide']);

      expect(ran.code).toBe(1);
      expect(ran.stderr).toMatch(/--class is one of column, corpus/);
      expect(ran.stderr + ran.stdout).not.toMatch(STACK);
    });
  });

  it('should refuse what it cannot read, with one line and a failing exit', async () => {
    const ran = await run(script, root, []);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toMatch(/name the base checkout/);
    expect(ran.stderr + ran.stdout).not.toMatch(STACK);
  });
});
