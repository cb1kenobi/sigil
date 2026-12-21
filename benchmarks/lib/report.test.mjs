import {
  formatBytes,
  formatMs,
  formatRatio,
  NO_BASELINE,
  renderReport,
  renderSummary,
  replaceBlock,
} from './report.mjs';
import { listRuns, readRun } from './run.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const fixture = () =>
  JSON.parse(readFileSync(new URL('./fixtures/run.json', import.meta.url), 'utf8'));

/** The lines of one scenario's table, by the first column. */
function rowsOf(report, heading) {
  const section = report.split('\n### ').find((part) => part.startsWith(heading));
  return section
    .split('\n')
    .filter((line) => line.startsWith('| ') && !line.startsWith('| -'))
    .map((line) =>
      line
        .slice(2, -2)
        .split(' | ')
        .map((c) => c.trim())
    );
}

describe('formatMs', () => {
  it('should pick the unit that keeps three digits', () => {
    expect(formatMs(2500)).toBe('2.50 s');
    expect(formatMs(12.345)).toBe('12.3 ms');
    expect(formatMs(0.0317)).toBe('31.7 µs');
    expect(formatMs(0.0009)).toBe('900 ns');
  });

  it('should write three digits and not four, at the edge of a power of ten', () => {
    expect(formatMs(99.96)).toBe('100 ms');
    expect(formatMs(9.996)).toBe('10.0 ms');
    expect(formatMs(0.09996)).toBe('100 µs');
  });

  it('should never write an exponent, and should move up a unit when rounding reaches 1000', () => {
    expect(formatMs(999.5)).toBe('1.00 s');
    expect(formatMs(0.9996)).toBe('1.00 ms');
    expect(formatMs(0.0009996)).toBe('1.00 µs');
    expect(formatMs(999999)).toBe('1000 s');
    expect(formatMs(0)).toBe('0.00 ns');
    for (const ms of [0.000999, 0.999, 99.95, 999.4, 999.5, 1e6]) {
      expect(formatMs(ms)).not.toMatch(/e/);
    }
  });
});

describe('formatBytes and formatRatio', () => {
  it('should format bytes', () => {
    expect([formatBytes(512), formatBytes(1536), formatBytes(5 * 1024 * 1024)]).toStrictEqual([
      '512 B',
      '1.50 KiB',
      '5.00 MiB',
    ]);
  });

  it('should never write an exponent, and has a unit above MiB', () => {
    expect(formatBytes(1000 * 1024)).toBe('0.98 MiB');
    expect(formatBytes(1023.6)).toBe('1.00 KiB');
    expect(formatBytes(7)).toBe('7 B');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(1500 * 1024 * 1024)).toBe('1.46 GiB');
    expect(formatBytes(1023.9 * 1024 * 1024)).toBe('1.00 GiB');
  });

  it('should say what a ratio is to, and not divide by nothing', () => {
    expect(formatRatio(30, 10)).toBe('3.00x');
    expect(formatRatio(30, 0)).toBe('-');
    expect(formatRatio(30, undefined)).toBe('-');
    expect(formatRatio(Number.NaN, 1)).toBe('-');
  });
});

describe('renderReport', () => {
  const report = renderReport([{ name: '2026-01-02-abcd1234', run: fixture() }]);

  it('should open with the machine, the checkout and the load', () => {
    expect(report).toContain('## 2026-01-02-abcd1234');
    expect(report).toContain('Fixture CPU 9000');
    expect(report).toContain('linux 6.1.0 x64');
    expect(report).toContain('16.0 GiB');
    expect(report).toContain('v26.15.1');
    expect(report).toContain('0123456789ab');
    expect(report).toContain('0.5 to 2.5 across the run');
  });

  it('should list sigil first, whatever order the suite wrote it in', () => {
    expect(rowsOf(report, 'smoke / three-flags').map((row) => row[0])).toStrictEqual([
      'Competitor',
      'sigil main()',
      'util.parseArgs',
    ]);
  });

  it('should give every row the median and p95, and the ratios to sigil', () => {
    expect(rowsOf(report, 'startup / help')).toStrictEqual([
      ['Competitor', 'Version', 'Median', 'p95', 'Median vs sigil', 'p95 vs sigil', 'Peak RSS'],
      ['sigil (build)', '0.0.1', '50.0 ms', '60.0 ms', '1.00x', '1.00x', '57.2 MiB'],
      ['sigil (source)', '0.0.1', '100 ms', '120 ms', '2.00x', '2.00x', '66.8 MiB'],
      ['commander', '15.1.0', '40.0 ms', '45.0 ms', '0.80x', '0.75x', '47.7 MiB'],
      ['yargs', '18.2.1', '80.0 ms', '90.0 ms', '1.60x', '1.50x', '76.3 MiB'],
    ]);
  });

  it("should say which row the ratios are to, and when none is sigil's", () => {
    expect(report).toContain('Ratios are of the times, to sigil (build)');
    expect(report).toContain("to commander, the first row: no row is sigil's.");
  });

  it('should show the written and allocated bytes, and the footprint, as sizes and counts', () => {
    const smoke = rowsOf(report, 'smoke / three-flags');
    const footprint = rowsOf(report, 'footprint / install');

    expect(smoke[0].slice(-2)).toStrictEqual(['Written', 'Allocated']);
    expect(smoke[1].slice(-2)).toStrictEqual(['512 B', '3.00 MiB']);
    expect(smoke[2].slice(-2)).toStrictEqual(['-', '-']);
    expect(footprint[0].slice(-3)).toStrictEqual(['packedBytes', 'packages', 'installScripts']);
    expect(footprint[2].slice(-3)).toStrictEqual(['879 KiB', '14', '0']);
  });

  it('should show a column only for a scenario that has the field', () => {
    const smoke = rowsOf(report, 'smoke / three-flags')[0];
    const footprint = rowsOf(report, 'footprint / install')[0];

    expect(smoke).not.toContain('Peak RSS');
    expect(footprint).toContain('packedBytes');
    expect(footprint).not.toContain('Peak RSS');
  });

  it('should keep a pipe in a note from splitting a row, and keep the notes', () => {
    expect(report).toContain('Also dispatches \\| a command.');
    expect(report).toContain('A note on the scenario.');
  });

  it('should report several runs one after another', () => {
    const two = renderReport([
      { name: 'one', run: fixture() },
      { name: 'two', run: fixture() },
    ]);

    expect(two.match(/^## /gm)).toHaveLength(2);
    expect(two.indexOf('## one')).toBeLessThan(two.indexOf('## two'));
  });

  it('should say a quick run is not one to quote', () => {
    expect(renderReport([{ name: 'q', run: { ...fixture(), quick: true } }])).toContain(
      'quick run, not to quote'
    );
  });
});

describe('renderSummary', () => {
  const summary = renderSummary(fixture());

  it('should say where it came from above the table', () => {
    expect(summary.split('\n')[0]).toBe(
      'Recorded 2026-01-02 on Fixture CPU 9000, 8 cores, 16 GiB, linux 6.1.0 x64, node v26.15.1, at commit 0123456789ab. Suites: smoke, startup, footprint.'
    );
  });

  it("should give a row per scenario with sigil's median and the two ends of the others", () => {
    const rows = summary
      .split('\n')
      .filter((line) => line.startsWith('| ') && !line.startsWith('| -'))
      .map((line) =>
        line
          .slice(2, -2)
          .split(' | ')
          .map((c) => c.trim())
      );

    expect(rows).toStrictEqual([
      ['Scenario', 'sigil, median', 'Fastest competitor', 'Slowest competitor'],
      [
        'smoke / three-flags',
        'sigil main() 100 µs',
        'util.parseArgs 2.00 µs (0.02x)',
        'util.parseArgs 2.00 µs (0.02x)',
      ],
      [
        'startup / help',
        'sigil (build) 50.0 ms',
        'commander 40.0 ms (0.80x)',
        'yargs 80.0 ms (1.60x)',
      ],
      ['footprint / install', '-', 'commander 10.0 ms', 'yargs 30.0 ms'],
    ]);
  });
});

describe('replaceBlock', () => {
  const doc = 'before\n<!-- bench:summary:start -->\nold\n<!-- bench:summary:end -->\nafter\n';

  it('should replace what is between the markers and nothing else', () => {
    expect(replaceBlock(doc, 'new')).toBe(
      'before\n<!-- bench:summary:start -->\n\nnew\n<!-- bench:summary:end -->\nafter\n'
    );
  });

  it('should be idempotent', () => {
    expect(replaceBlock(replaceBlock(doc, 'new'), 'new')).toBe(replaceBlock(doc, 'new'));
  });

  it('should refuse a document without the markers, with them reversed, or with them twice', () => {
    expect(() => replaceBlock('nothing', 'x')).toThrow(/Expected/);
    expect(() =>
      replaceBlock('<!-- bench:summary:end -->\n<!-- bench:summary:start -->', 'x')
    ).toThrow(/Expected/);
    expect(() => replaceBlock(`${doc}${doc}`, 'x')).toThrow(/must each appear once/);
  });

  it('should leave a README that the formatter has formatted as it found it', () => {
    // a block that differs from what this writes would be a README the next
    // `pnpm bench:summary` changes and `pnpm fmt` changes back. Before a baseline is
    // committed the block is the placeholder; after, it is that run's table, so the
    // placeholder alone failed on the first branch that committed one (#1294)
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
    const runs = listRuns(fileURLToPath(new URL('../baseline', import.meta.url)));
    const block = runs.length === 0 ? NO_BASELINE : renderSummary(readRun(runs[0]));

    expect(runs.length).toBeLessThan(2);
    expect(replaceBlock(readme, block)).toBe(readme);
  });

  it("should keep a document's line endings", () => {
    const crlf = doc.replace(/\n/g, '\r\n');

    expect(replaceBlock(crlf, 'a\nb')).toBe(
      'before\r\n<!-- bench:summary:start -->\r\n\r\na\r\nb\r\n<!-- bench:summary:end -->\r\nafter\r\n'
    );
  });
});
