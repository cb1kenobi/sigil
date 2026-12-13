import { highlightCode } from '../src/components/highlight.js';
// TEMPORARY (SIG-1145): prints what the CPU clock looks like on a hosted runner.
// Removed before the final push.
import { cpus, loadavg } from 'node:os';
import { describe, expect, it } from 'vitest';

const cpu = (): number => {
  const { system, user } = process.threadCpuUsage();
  return (system + user) / 1000;
};
const out = (o: Record<string, unknown>): void => {
  console.log(`SIG1145 ${JSON.stringify(o)}`);
};

/** The same spin as cpuStep(), also keeping each step and the wall time it took. */
function spin(): { avg: number; steps: number[]; waits: number[] } {
  const first = cpu();
  let last = first;
  let lastWall = performance.now();
  const steps: number[] = [];
  const waits: number[] = [];
  for (const end = performance.now() + 40; steps.length < 50 && performance.now() < end;) {
    const at = cpu();
    if (at !== last) {
      const w = performance.now();
      steps.push(+(at - last).toFixed(3));
      waits.push(+(w - lastWall).toFixed(2));
      lastWall = w;
      last = at;
    }
  }
  return { avg: steps.length ? (last - first) / steps.length : Infinity, steps, waits };
}

type Clock = () => () => number;
const wall: Clock = () => {
  const s = performance.now();
  return () => performance.now() - s;
};
const ticks: Clock = () => {
  const at = cpu();
  const s = performance.now();
  return () => Math.min(performance.now() - s, cpu() - at);
};

/** growth.ts's `look`, with the extra budget fixed at none: seven runs. */
function look(
  read: (n: number) => unknown,
  small: number,
  large: number,
  factor: number,
  clock: Clock,
  wide: number
): { ratio: number; bestSmall: number; reads: number; ms: number } {
  const t0 = performance.now();
  const time = (input: number, reads: number): number => {
    const stop = clock();
    for (let i = 0; i < reads; i++) read(input);
    return stop();
  };
  read(small);
  let reads = 1;
  while (time(small, reads) < wide && reads < 4096) reads *= 2;
  let largeReads = Math.max(1, Math.round(reads / factor));
  let bs = Infinity;
  let bl = Infinity;
  for (let run = 1; run <= 7; run++) {
    const e = time(small, reads);
    if (e < wide / 4 && reads < 4096) {
      reads *= 2;
      while (time(small, reads) < wide && reads < 4096) reads *= 2;
      largeReads = Math.max(1, Math.round(reads / factor));
      bs = Infinity;
      bl = Infinity;
      run = 0;
      continue;
    }
    bs = Math.min(bs, e / reads);
    bl = Math.min(bl, time(large, largeReads) / largeReads);
  }
  return { ratio: bl / bs, bestSmall: bs, reads, ms: performance.now() - t0 };
}

const sink: { v: number } = { v: 0 };
// quadratic: a pair loop. sizes chosen so the small read is a few tenths of a ms
const quad = (n: number): void => {
  let c = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) c += (i ^ j) & 1;
  sink.v = c;
};
// linear
const lin = (n: number): void => {
  let c = 0;
  for (let i = 0; i < n; i++) c += (i * 31) & 7;
  sink.v = c;
};
const js = (n: number): unknown => highlightCode(`/*${'a'.repeat(n)}`, 'js');
const rep =
  (unit: string, lang: string) =>
  (n: number): unknown =>
    highlightCode(unit.repeat(Math.ceil(n / unit.length)), lang);

describe('SIG-1145 diagnostic', () => {
  it('prints the clock', { timeout: 300_000 }, () => {
    out({
      kind: 'env',
      node: process.version,
      platform: process.platform,
      cpus: cpus().length,
      model: cpus()[0]?.model,
      load: loadavg(),
      coverage: process.env.NODE_V8_COVERAGE !== undefined,
    });
    for (let i = 0; i < 6; i++) {
      const s = spin();
      out({
        kind: 'step',
        i,
        avg: +s.avg.toFixed(3),
        steps: s.steps.join(','),
        waits: s.waits.join(','),
      });
    }
    const shapes: [string, (n: number) => unknown, number, number, number][] = [
      ['highlight js /* 32K', js, 32 * 1024, 32 * 1024 * 8, 8],
      ['lin 2000', lin, 2000, 16000, 8],
      ['lin 100', lin, 100, 800, 8],
      ['quad 150', quad, 150, 1200, 8],
      ['quad 600', quad, 600, 4800, 8],
      ['quad 2000', quad, 2000, 16000, 8],
      ['js (/[ 32K', rep('(/[', 'js'), 32 * 1024, 32 * 1024 * 8, 8],
      ['js a / 32K', rep('a / ', 'js'), 32 * 1024, 32 * 1024 * 8, 8],
      ['sh <<a 32K', rep('<<a\n', 'sh'), 32 * 1024, 32 * 1024 * 8, 8],
      ['sh if a 32K', rep('if a\n', 'sh'), 32 * 1024, 32 * 1024 * 8, 8],
    ];
    for (let rep = 0; rep < 3; rep++) {
      for (const [name, read, small, large, factor] of shapes) {
        for (const [cname, clock, wide] of [
          ['wall3', wall, 3],
          ['ticks10', ticks, 10],
          ['ticks20', ticks, 20],
          ['ticks40', ticks, 40],
        ] as [string, Clock, number][]) {
          const r = look(read, small, large, factor, clock, wide);
          out({
            kind: 'ratio',
            rep,
            shape: name,
            clock: cname,
            ratio: +r.ratio.toFixed(2),
            smallMs: +r.bestSmall.toFixed(4),
            reads: r.reads,
            ms: Math.round(r.ms),
            load: loadavg()[0],
          });
        }
      }
    }
    expect(true).toBe(true);
  });
});
