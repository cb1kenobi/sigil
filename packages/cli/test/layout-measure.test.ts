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

  it('should refuse what it cannot read, with one line and a failing exit', async () => {
    const ran = await run(script, root, []);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toMatch(/name the base checkout/);
    expect(ran.stderr + ran.stdout).not.toMatch(STACK);
  });
});
