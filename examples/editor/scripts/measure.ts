/**
 * What the editor costs, for the table in `README.md`: run by hand,
 * `node scripts/measure.ts [runs]`, from `examples/editor` after `pnpm build`
 * at the repository root.
 *
 * Each row of the table is measured in a process of its own, `runs` times over
 * (five unless told otherwise), by `row.ts` under vitest -- which is what reads
 * the JSX, node cannot. A run is the median of forty keys and the time to open
 * the file; this prints, for every row, the median of the runs and the least and
 * greatest of them, which is how much the answer moved from one process to the
 * next. The table in the README is the first of the two numbers, and what it says
 * about the machine is what to compare it against.
 *
 * Not a test: figures from a shared machine under a parallel suite are noise,
 * and `README.md` records what this printed, against the change that printed it.
 */

import { ROWS } from './rows.ts';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';

interface Answer {
  readonly bytes: number;
  readonly key: number;
  readonly lines: number;
  readonly open: number;
}

const runs = Number(process.argv[2] ?? 5);
if (!Number.isInteger(runs) || runs < 1) {
  throw new Error(`Expected a number of runs of 1 or more, got ${process.argv[2]}`);
}
const dir = mkdtempSync(join(tmpdir(), 'sigil-editor-measure-'));
const out = join(dir, 'answers.jsonl');
const cwd = join(import.meta.dirname, '..');

const median = (xs: number[]): number => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
};
const ms = (n: number): string => (n < 10 ? n.toFixed(1) : n.toFixed(0));

process.stdout.write(`node ${process.version}, ${cpus()[0]?.model}, ${runs} runs a row\n\n`);
const head = ['File', 'Bytes', 'Open', 'A key', 'Open, runs', 'A key, runs'];
process.stdout.write(`| ${head.join(' | ')} |\n| ${head.map(() => '---').join(' | ')} |\n`);

try {
  for (const [index, row] of ROWS.entries()) {
    const answers: Answer[] = [];
    for (let run = 0; run < runs; run++) {
      const result = spawnSync(
        process.execPath,
        ['node_modules/vitest/vitest.mjs', 'run', '--config', 'scripts/vitest.config.ts'],
        {
          cwd,
          encoding: 'utf8',
          env: { ...process.env, MEASURE_OUT: out, MEASURE_ROW: String(index) },
        }
      );
      if (result.status !== 0) {
        throw new Error(`${row.label} failed:\n${result.stdout}\n${result.stderr}`);
      }
      const lines = readFileSync(out, 'utf8').trim().split('\n');
      answers.push(JSON.parse(lines.at(-1) as string) as Answer);
    }
    const keys = answers.map((a) => a.key);
    const opens = answers.map((a) => a.open);
    const range = (xs: number[]): string => `${ms(Math.min(...xs))} to ${ms(Math.max(...xs))}`;
    const cells = [
      row.label,
      `${answers[0]?.bytes.toLocaleString('en-US')}`,
      `${ms(median(opens))} ms`,
      `${ms(median(keys))} ms`,
      range(opens),
      range(keys),
    ];
    process.stdout.write(`| ${cells.join(' | ')} |\n`);
  }
} finally {
  rmSync(dir, { force: true, recursive: true });
}
