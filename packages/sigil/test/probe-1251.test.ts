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
  ['diff', '+a', (n) => '+a\n'.repeat(Math.ceil(n / 3))],
];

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
    // scaling: best-of-5 wall and thread time per KB at several sizes
    const rows: string[] = [];
    for (const size of [8, 16, 32, 64, 128, 256, 512].map((k) => k * 1024)) {
      const text = make(size);
      highlightCode(text, lang);
      let bw = Infinity;
      let bc = Infinity;
      for (let i = 0; i < 5; i++) {
        const c0 = cpu();
        const w0 = performance.now();
        highlightCode(text, lang);
        bw = Math.min(bw, performance.now() - w0);
        bc = Math.min(bc, cpu() - c0);
      }
      rows.push(`${size / 1024}K ${bw.toFixed(2)}w/${bc.toFixed(2)}c`);
    }
    log(`scaling ${lang} ${name}: ${rows.join('  ')}`);
    // the harness itself, ten times, wall clock as on Windows
    const small = make(32 * 1024);
    const large = make(256 * 1024);
    const ratios: string[] = [];
    for (let i = 0; i < (name === '> a' && lang === 'markdown' ? 12 : 4); i++) {
      gcMs = 0;
      gcN = 0;
      const t0 = performance.now();
      const first = growthOf(
        (c) => highlightCode(c, lang),
        small,
        large,
        8,
        name,
        undefined,
        Infinity
      );
      const g = growthOf((c) => highlightCode(c, lang), small, large, 8, name, undefined, 24);
      await new Promise((r) => setTimeout(r, 30));
      ratios.push(
        `first ${first.toFixed(1)} limit ${g.toFixed(1)}(${Math.round(performance.now() - t0)}ms gc${gcN}/${gcMs.toFixed(0)}ms)`
      );
    }
    log(`growthOf ${lang} ${name}: ${ratios.join(' ')}`);
  }
  obs.disconnect();
  console.log(`PROBE-1251\n${out.join('\n')}`);
}, 600_000);
