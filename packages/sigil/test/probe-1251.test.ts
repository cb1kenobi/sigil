import { highlightCode } from '../src/components/highlight.js';
import { growthOf, now } from './growth.js';
import { cpus, loadavg } from 'node:os';
import { PerformanceObserver, performance } from 'node:perf_hooks';
import v8 from 'node:v8';
import { it } from 'vitest';

const cpu = (): number => {
  const { system, user } = process.threadCpuUsage();
  return (system + user) / 1000;
};

function cpuStep(): number {
  const first = cpu();
  let last = first;
  let moves = 0;
  for (const end = performance.now() + 40; moves < 50 && performance.now() < end;) {
    const at = cpu();
    if (at !== last) {
      last = at;
      moves++;
    }
  }
  return moves === 0 ? Infinity : (last - first) / moves;
}

const SHAPES: [string, string, (n: number) => string][] = [
  ['markdown', '> a', (n) => '> a\n'.repeat(Math.ceil(n / 4))],
  ['markdown', '- a', (n) => '- a\n'.repeat(Math.ceil(n / 4))],
  ['markdown', '# a', (n) => '# a\n'.repeat(Math.ceil(n / 4))],
  ['markdown', 'x', (n) => 'x\n'.repeat(Math.ceil(n / 2))],
  ['yaml', 'a: b', (n) => 'a: b\n'.repeat(Math.ceil(n / 5))],
  ['js', '// a', (n) => '// a\n'.repeat(Math.ceil(n / 5))],
];

const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;

/** wall clock samples of both sides, taking turns, as growthOf does */
function sample(
  read: () => void,
  readLarge: () => void,
  smallReads: number,
  largeReads: number,
  runs: number
): { small: number[]; large: number[] } {
  const small: number[] = [];
  const large: number[] = [];
  for (let i = 0; i < runs; i++) {
    let t = performance.now();
    for (let k = 0; k < smallReads; k++) read();
    small.push((performance.now() - t) / smallReads);
    t = performance.now();
    for (let k = 0; k < largeReads; k++) readLarge();
    large.push((performance.now() - t) / largeReads);
  }
  return { small, large };
}

it('probe SIG-1251', async () => {
  const out: string[] = [];
  const log = (s: string): void => {
    out.push(s);
  };
  const space = v8.getHeapSpaceStatistics().find((s) => s.space_name === 'new_space');
  log(
    `env: ${process.platform} node ${process.version} cpus=${cpus().length} load=${loadavg()[0]} step=${cpuStep().toFixed(3)} now=${now === cpu ? 'cpu' : 'wall'} newspace=${space?.space_size}`
  );
  let gcMs = 0;
  let gcN = 0;
  const obs = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      gcMs += e.duration;
      gcN++;
    }
  });
  obs.observe({ entryTypes: ['gc'] });

  for (const [lang, name, make] of SHAPES) {
    const hot = name === '> a' || name === '- a';
    const small = make(32 * 1024);
    const large = make(256 * 1024);
    const rs = (): void => void highlightCode(small, lang);
    const rl = (): void => void highlightCode(large, lang);
    rs();
    rl();
    // one read of each, best of 5
    let one = Infinity;
    let oneL = Infinity;
    for (let i = 0; i < 5; i++) {
      let t = performance.now();
      rs();
      one = Math.min(one, performance.now() - t);
      t = performance.now();
      rl();
      oneL = Math.min(oneL, performance.now() - t);
    }
    let a = 1;
    while (a * one < 3 && a < 262144) a *= 2;
    const b = Math.max(a, 8);
    log(
      `${lang} ${name}: small read ${one.toFixed(3)}ms large read ${oneL.toFixed(3)}ms (ratio ${(oneL / one).toFixed(1)}); policy A: ${a} small/${Math.max(1, Math.round(a / 8))} large per sample; policy B: ${b} small/${Math.max(1, Math.round(b / 8))} large`
    );
    for (let trial = 0; trial < (hot ? 10 : 4); trial++) {
      const A = sample(rs, rl, a, Math.max(1, Math.round(a / 8)), 40);
      const B = sample(rs, rl, b, Math.max(1, Math.round(b / 8)), 40);
      const f = (x: { small: number[]; large: number[] }, n: number): string =>
        `${(Math.min(...x.large.slice(0, n)) / Math.min(...x.small.slice(0, n))).toFixed(1)}`;
      const med = (x: { small: number[]; large: number[] }): string =>
        `med ${(median(x.large) / median(x.small)).toFixed(1)}`;
      const spread = (x: number[]): string =>
        `${Math.min(...x).toFixed(2)}..${median(x).toFixed(2)}..${Math.max(...x).toFixed(2)}`;
      log(
        `  A: first7 ${f(A, 7)} best40 ${f(A, 40)} ${med(A)} small[${spread(A.small)}] large[${spread(A.large)}] | B: first7 ${f(B, 7)} best40 ${f(B, 40)} ${med(B)} small[${spread(B.small)}] large[${spread(B.large)}]`
      );
      await new Promise((r) => setTimeout(r, 5));
    }
    // the harness itself
    const ratios: string[] = [];
    for (let i = 0; i < (hot ? 6 : 2); i++) {
      gcMs = 0;
      gcN = 0;
      const t0 = performance.now();
      const g = growthOf((c) => highlightCode(c, lang), small, large, 8, name, undefined, 24);
      const dt = Math.round(performance.now() - t0);
      await new Promise((r) => setTimeout(r, 30));
      ratios.push(`${g.toFixed(1)}(${dt}ms gc${gcN}/${gcMs.toFixed(0)}ms)`);
    }
    log(`  growthOf: ${ratios.join(' ')}`);
  }
  obs.disconnect();
  console.log(`PROBE-1251\n${out.join('\n')}`);
}, 600_000);
