import { CHILD_ARGS, LONG, PREMISE } from './small-stack.js';
import { spawnSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * A bar chart, a line chart and a table as long as somebody's data, built where an app builds
 * them: on a main thread. (The vertical chart is the one that ran out of heap and
 * not of stack, and is here for the size rather than for the spread.)
 *
 * The bar chart and the table spread their rows into one call -- `Math.min(0, ...values)` for the bar
 * chart's scale, `Math.max(heading, ...cells)` for a column's width, and
 * `box(props, ...rows)` for both -- which puts every row on the call stack as an
 * argument, and past about 124,000 of them a main thread throws `RangeError:
 * Maximum call stack size exceeded`. See "A largest or a smallest over data is
 * `maxOf()` or `minOf()`" in `src/components/AGENTS.md`. The other components'
 * `box()` spreads are `box-children.test.ts` (SIG-417).
 *
 * In a child rather than in this file, because this file is not on a main thread:
 * vitest runs it in a worker, whose stack is four times the size and spreads
 * 494,000 arguments without complaint -- so both of these passed in-process
 * against the code that failed them, at the size that fails an app. A cheap path
 * is tested in-process at a million instead, which a worker cannot spread either;
 * the bar chart and the table build seconds of elements at that size, so the child's stack is
 * lowered rather than its list raised (SIG-773): `small-stack.ts` says how, and
 * why. The child imports `dist/`, so it needs a build first, which is what
 * `pnpm test` does.
 */

const CASES = {
  barChart: `
    const { barChartView } = await import(dist + 'components/chart.mjs');
    const data = Array.from({ length: LONG }, (_, i) => ({ label: 'x', value: i === 1 ? 6 : -6 }));
    const { element, width } = barChartView(data, {
      ascii: true, colorLevel: 0, env: {}, height: LONG, platform: 'linux', showValues: false,
      width: 13,
    });
    const row = (i) => element.children[i].children.map((child) => child.text).join('').trimEnd();
    return { first: row(0), rows: element.children.length, second: row(1), width };
  `,
  // SIG-684: a row a bar is no longer the default past 1,000 of them, so the one
  // above asks for every row by name and this is what nothing asking draws
  horizontalBarChart: `
    const { barChartView } = await import(dist + 'components/chart.mjs');
    const data = Array.from({ length: LONG }, (_, i) => ({ label: 'x', value: i % 7 }));
    const { element } = barChartView(data, {
      ascii: true, colorLevel: 0, env: {}, platform: 'linux', showValues: false, width: 13,
    });
    return { rows: element.children.length };
  `,
  // SIG-664: this ran a main thread out of heap, at 200,000 bars of a vertical
  // chart, whatever `width` said -- it drew a column and a gap for every one
  verticalBarChart: `
    const { barChartView } = await import(dist + 'components/chart.mjs');
    const data = Array.from({ length: LONG }, (_, i) => ({ label: String(i % 10), value: i % 10 }));
    const { element, width } = barChartView(data, {
      ascii: true, colorLevel: 0, direction: 'vertical', env: {}, height: 2, platform: 'linux',
      showValues: false, width: 9,
    });
    const row = (i) => element.children[i].children.map((child) => child.text).join('');
    return { labels: row(2), rows: element.children.length, width };
  `,
  // SIG-861: a scale read with `Math.min(...values)`, which these used to pass at a
  // million in-process and cost 576 ms of a 10 s test doing it
  lineChart: `
    const { lineChart } = await import(dist + 'components/chart.mjs');
    const values = Array.from({ length: LONG }, (_, i) => (i === LONG - 1 ? 10 : i % 7));
    const rows = lineChart(values, {
      colorLevel: 0, env: {}, height: 4, platform: 'linux', width: 20,
    }).split('\\n');
    return { high: rows[0].slice(0, 4), low: rows[3].slice(0, 4) };
  `,
  // a column's width was `Math.max(heading, ...cells)`, and the widest cell is in the
  // middle of the rows rather than at either end
  tableColumn: `
    const { tableView } = await import(dist + 'components/table.mjs');
    const rows = Array.from({ length: LONG }, (_, i) => [i === 12_345 ? 'nine cells' : 'a']);
    const { width } = tableView(rows, { head: true });
    return { width };
  `,
  tableView: `
    const { tableView } = await import(dist + 'components/table.mjs');
    const { element, width } = tableView(Array.from({ length: LONG }, (_, i) => [String(i)]));
    return { rows: element.children.length, width };
  `,
};

type Outcome = { error: string } | { value: Record<string, unknown> };

describe("a chart and a table as long as somebody's data, on a main thread", () => {
  const outcomes: Record<string, Outcome> = {};

  beforeAll(() => {
    const dist = new URL('../../dist/', import.meta.url).href;
    const source = `
      ${PREMISE}
      const dist = ${JSON.stringify(dist)};
      const LONG = ${LONG};
      const cases = {
        ${Object.entries(CASES)
          .map(([name, body]) => `${JSON.stringify(name)}: async () => {${body}}`)
          .join(',\n')}
      };
      for (const [name, run] of Object.entries(cases)) {
        let outcome;
        try {
          outcome = { value: await run() };
        } catch (err) {
          outcome = { error: String(err) };
        }
        process.stdout.write(JSON.stringify({ name, ...outcome }) + '\\n');
      }
      process.stdout.write(JSON.stringify({ name: 'premise', value: { overflows } }) + '\\n');
    `;
    const ran = spawnSync(process.execPath, [...CHILD_ARGS, source], {
      encoding: 'utf8',
    });
    expect(ran.stderr).toBe('');
    for (const line of ran.stdout.split('\n').filter((it) => it !== '')) {
      const { name, ...outcome } = JSON.parse(line) as { name: string } & Outcome;
      outcomes[name] = outcome;
    }
  }, 60_000);

  it('should be on a stack that a spread of that many values overflows', () => {
    expect(outcomes.premise).toEqual({ value: { overflows: true } });
  });

  it('should build a bar chart of many bars, scaled from the lowest where one is negative', () => {
    // from -6 to 6 over the eleven cells after the label: a -6 is at the bottom
    // and draws nothing, and the 6 is the whole width -- where a scale from zero
    // would have drawn nothing for any of them
    expect(outcomes.barChart).toEqual({
      value: { first: 'x', rows: LONG, second: 'x ###########', width: 13 },
    });
  });

  it('should draw a horizontal bar chart of many bars as the latest 1,000 rows', () => {
    expect(outcomes.horizontalBarChart).toEqual({ value: { rows: 1000 } });
  });

  it('should draw a vertical bar chart of many bars as the latest that fit the width', () => {
    expect(outcomes.verticalBarChart).toEqual({
      value: { labels: '5 6 7 8 9', rows: 3, width: 9 },
    });
  });

  it('should scale a line chart of many values to its least and greatest', () => {
    expect(outcomes.lineChart).toEqual({ value: { high: '10 ┤', low: ' 0 ┤' } });
  });

  it('should measure a table column over many rows, wherever the widest cell is', () => {
    expect(outcomes.tableColumn).toEqual({ value: { width: 'nine cells'.length } });
  });

  it('should build a table of many rows', () => {
    expect(outcomes.tableView).toEqual({ value: { rows: LONG, width: String(LONG - 1).length } });
  });
});
