/**
 * A run as Markdown: the full report, and the summary table the README quotes.
 *
 * Both are pure functions of a run read from a file. Nothing here measures, reads the clock or
 * asks the machine, so a report written next year from a file written today says what that file
 * says, and a test can hand it a fixture.
 */
import { FOOTPRINT_KEYS } from './results.mjs';

/** The package prefix of sigil's own rows. The first such row in a scenario is what ratios are to. */
const OWN = '@ttylabs/';

/**
 * @typedef {import('./run.mjs').Run} Run
 * @typedef {import('./results.mjs').Result} Result
 * @typedef {import('./results.mjs').Competitor} Competitor
 */

/**
 * Three significant digits, written without an exponent.
 *
 * @param {number} value - Not negative.
 * @returns {string}
 */
function digits(value) {
  // rounded to three digits first, so that 99.96 is 100 and not 100.0, and 9.996 is 10.0
  const rounded = Number(value.toPrecision(3));
  return rounded >= 100
    ? String(Math.round(rounded))
    : rounded >= 10
      ? rounded.toFixed(1)
      : rounded.toFixed(2);
}

/**
 * A value in the largest unit it reaches, and in the next one up when rounding would have
 * written `1000`, which is how `999.7 ms` becomes `1.00 s` and not `1000 ms`.
 *
 * @param {number} value - In the first unit's size.
 * @param {[string, number][]} units - Smallest first, each with its size in the first unit.
 * @returns {string}
 */
function scaled(value, units) {
  let index = 0;
  while (index + 1 < units.length && value >= units[index + 1][1]) {
    index += 1;
  }
  if (index + 1 < units.length && Number(digits(value / units[index][1])) >= 1000) {
    index += 1;
  }
  return `${digits(value / units[index][1])} ${units[index][0]}`;
}

/**
 * A duration given in milliseconds, in the unit that keeps three significant digits.
 *
 * @param {number} ms
 * @returns {string} `1.23 ms`, `45.6 µs`, `789 ns`, `1.50 s`.
 */
export function formatMs(ms) {
  return scaled(ms, [
    ['ns', 1e-6],
    ['µs', 1e-3],
    ['ms', 1],
    ['s', 1000],
  ]);
}

/**
 * @param {number} bytes
 * @returns {string} `512 B`, `1.50 KiB`, `12.3 MiB`, `1.50 GiB`.
 */
export function formatBytes(bytes) {
  if (bytes < 1000) {
    return `${Math.round(bytes)} B`;
  }
  return scaled(bytes, [
    ['B', 1],
    ['KiB', 1024],
    ['MiB', 1024 ** 2],
    ['GiB', 1024 ** 3],
  ]);
}

/**
 * How many times a value is the reference: `2.31x` is slower than sigil, `0.50x` is half of it.
 *
 * @param {number} value
 * @param {number | undefined} reference
 * @returns {string} The ratio, or `-` when there is nothing to divide by.
 */
export function formatRatio(value, reference) {
  return reference === undefined || !(reference > 0) || !Number.isFinite(value)
    ? '-'
    : `${(value / reference).toFixed(2)}x`;
}

/**
 * Text that is safe inside a table cell.
 *
 * @param {string} text
 * @returns {string}
 */
function cell(text) {
  return text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
}

/**
 * A table, with the columns padded so that it reads in a diff as well as rendered.
 *
 * @param {string[]} header
 * @param {string[][]} rows
 * @param {number[]} [right] - Indices of the columns to align right.
 * @returns {string[]} Lines.
 */
function table(header, rows, right = []) {
  const widths = header.map((title, i) =>
    Math.max(title.length, ...rows.map((row) => row[i].length))
  );
  /** @param {string[]} row */
  const line = (row) =>
    `| ${row
      .map((text, i) => (right.includes(i) ? text.padStart(widths[i]) : text.padEnd(widths[i])))
      .join(' | ')} |`;
  return [
    line(header),
    `| ${widths.map((w, i) => (right.includes(i) ? `${'-'.repeat(w - 1)}:` : '-'.repeat(w))).join(' | ')} |`,
    ...rows.map(line),
  ];
}

/**
 * The competitors of a scenario with sigil's own rows first, and the one ratios are to.
 *
 * @param {Result} result
 * @returns {{ rows: Competitor[], reference: Competitor | undefined }}
 */
function arrange(result) {
  const own = result.competitors.filter((c) => c.package.startsWith(OWN));
  const others = result.competitors.filter((c) => !c.package.startsWith(OWN));
  return { rows: [...own, ...others], reference: own[0] };
}

/**
 * @param {Result} result
 * @returns {string[]} Lines: the heading, what was done, the table and what a reader needs to know.
 */
function scenario(result) {
  const { rows, reference } = arrange(result);
  const footprint = FOOTPRINT_KEYS.filter((key) =>
    rows.some((c) => c.footprint?.[key] !== undefined)
  );
  const has = (/** @type {'rss' | 'bytes' | 'allocated'} */ key) => rows.some((c) => c[key]);
  const header = [
    'Competitor',
    'Version',
    'Median',
    'p95',
    reference ? 'Median vs sigil' : 'Median vs first',
    reference ? 'p95 vs sigil' : 'p95 vs first',
  ];
  if (has('rss')) {
    header.push('Peak RSS');
  }
  if (has('bytes')) {
    header.push('Written');
  }
  if (has('allocated')) {
    header.push('Allocated');
  }
  header.push(...footprint);
  const base = reference ?? rows[0];
  const body = rows.map((c) => {
    const row = [
      cell(c.name),
      cell(c.version),
      formatMs(c.timing.median),
      formatMs(c.timing.p95),
      formatRatio(c.timing.median, base.timing.median),
      formatRatio(c.timing.p95, base.timing.p95),
    ];
    if (has('rss')) {
      row.push(c.rss ? formatBytes(c.rss.median) : '-');
    }
    if (has('bytes')) {
      row.push(c.bytes ? formatBytes(c.bytes.median) : '-');
    }
    if (has('allocated')) {
      row.push(c.allocated ? formatBytes(c.allocated.median) : '-');
    }
    for (const key of footprint) {
      const value = c.footprint?.[key];
      row.push(
        value === undefined
          ? '-'
          : key.endsWith('Bytes')
            ? formatBytes(value)
            : value.toLocaleString('en-US')
      );
    }
    return row;
  });
  const lines = [
    `### ${result.suite} / ${result.scenario}`,
    '',
    `${cell(result.description)} (${result.kind})`,
    '',
    ...table(
      header,
      body,
      header.map((_, i) => i).filter((i) => i >= 2)
    ),
    '',
    reference
      ? `Ratios are of the times, to ${cell(reference.name)}: above \`1.00x\` is slower than it.`
      : `Ratios are of the times, to ${cell(base.name)}, the first row: no row is sigil's.`,
  ];
  const notes = [
    ...rows.filter((c) => c.notes).map((c) => `**${cell(c.name)}**: ${cell(c.notes ?? '')}`),
    ...(result.notes ?? []).map(cell),
  ];
  if (notes.length > 0) {
    lines.push('', ...notes.map((note) => `- ${note}`));
  }
  return lines;
}

/**
 * Where a run came from: the machine, the checkout and the load.
 *
 * @param {Run} run
 * @returns {string[]} Lines of a two column table.
 */
function machineBlock(run) {
  const { machine, revision } = run.results[0];
  const loads = run.results.flatMap((r) => [r.machine.load.before[0], r.machine.load.after[0]]);
  const commit =
    revision.commit === null
      ? 'not a git checkout'
      : `${revision.commit.slice(0, 12)}${revision.dirty ? ' (working tree had changes)' : ''}`;
  return table(
    ['Machine', ''],
    [
      ['CPU', cell(machine.cpu)],
      ['Cores', String(machine.cores)],
      ['Memory', `${(machine.memoryBytes / 1024 ** 3).toFixed(1)} GiB`],
      ['OS', `${machine.os} ${machine.release} ${machine.arch}`],
      ['Node', machine.node],
      ['Commit', commit],
      ['Started', run.startedAt],
      ['Finished', run.finishedAt],
      ['Suites', `${run.suites.join(', ')}${run.quick ? ' (quick run, not to quote)' : ''}`],
      ['Load, 1 minute', `${Math.min(...loads)} to ${Math.max(...loads)} across the run`],
    ]
  );
}

/**
 * The whole report for one or more runs: for each, the machine block, then a table per
 * scenario with sigil's row first.
 *
 * @param {{ name: string, run: Run }[]} runs - A label (usually the file name) and the run.
 * @returns {string} Markdown, ending in a newline.
 */
export function renderReport(runs) {
  /** @type {string[]} */
  const lines = ['# sigil benchmarks', ''];
  for (const { name, run } of runs) {
    lines.push(`## ${name}`, '', ...machineBlock(run), '');
    for (const result of run.results) {
      lines.push(...scenario(result), '');
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** What sits between the markers in the README before a baseline is recorded. */
export const NO_BASELINE =
  'No baseline has been recorded yet. `pnpm bench:baseline` records one and `pnpm bench:summary` writes this table.';

/**
 * The README's summary: one row per scenario, with sigil's median and the fastest and slowest
 * competitor beside it, and the machine it came from above.
 *
 * @param {Run} run
 * @returns {string} Markdown, without a trailing newline.
 */
export function renderSummary(run) {
  const { machine, revision } = run.results[0];
  const commit = revision.commit === null ? 'no commit' : revision.commit.slice(0, 12);
  const rows = run.results.map((result) => {
    const { rows: ordered, reference } = arrange(result);
    // sigil's own other rows are not competitors: the startup suite has three of them
    const others = ordered.filter((c) => !c.package.startsWith(OWN));
    others.sort((a, b) => a.timing.median - b.timing.median);
    /** @param {Competitor | undefined} c */
    const show = (c) => {
      if (!c) {
        return '-';
      }
      const ratio = formatRatio(c.timing.median, reference?.timing.median);
      return `${cell(c.name)} ${formatMs(c.timing.median)}${ratio === '-' ? '' : ` (${ratio})`}`;
    };
    return [
      `${result.suite} / ${result.scenario}`,
      reference ? `${cell(reference.name)} ${formatMs(reference.timing.median)}` : '-',
      show(others[0]),
      show(others.at(-1)),
    ];
  });
  return [
    `Recorded ${run.startedAt.slice(0, 10)} on ${cell(machine.cpu)}, ${machine.cores} cores, ${(machine.memoryBytes / 1024 ** 3).toFixed(0)} GiB, ${machine.os} ${machine.release} ${machine.arch}, node ${machine.node}, at commit ${commit}${revision.dirty ? ' with uncommitted changes' : ''}. Suites: ${run.suites.join(', ')}.`,
    '',
    ...table(['Scenario', 'sigil, median', 'Fastest competitor', 'Slowest competitor'], rows),
    '',
    'Median times, with the ratio to sigil in brackets: above `1.00x` is slower than sigil. `pnpm bench:report` writes every table with the p95 and what each side does that another does not.',
  ].join('\n');
}

/**
 * Puts a block between a pair of markers in a document and leaves everything else as it was.
 *
 * @param {string} text - The document.
 * @param {string} block - What goes between the markers.
 * @param {string} [name] - The marker pair: `<!-- <name>:start -->` and `<!-- <name>:end -->`.
 * @returns {string} The document.
 * @throws {Error} When the markers are missing, repeated or in the wrong order.
 */
export function replaceBlock(text, block, name = 'bench:summary') {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from === -1 || to === -1 || to < from) {
    throw new Error(`Expected ${start} followed by ${end} once each.`);
  }
  if (text.indexOf(start, from + 1) !== -1 || text.indexOf(end, to + 1) !== -1) {
    throw new Error(`${start} and ${end} must each appear once.`);
  }
  // a blank line after the opening marker, which is what the formatter writes after an HTML
  // comment, so that a README it has formatted is one this has nothing to change in
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const body = block.replace(/\r?\n/g, eol);
  return `${text.slice(0, from + start.length)}${eol}${eol}${body}${eol}${text.slice(to)}`;
}
