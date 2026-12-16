import { highlightCode } from '../src/components/highlight.js';
import { growthOf as growthOld } from './growth-old.js';
import { growthOf as growthNew } from './growth.js';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import { it } from 'vitest';

const SHAPES: [string, string, (n: number) => string][] = [
  ['markdown', '> a', (n) => '> a\n'.repeat(Math.ceil(n / 4))],
  ['markdown', '- a', (n) => '- a\n'.repeat(Math.ceil(n / 4))],
];

// a real highlighter read with a planted quadratic beside it
const quadratic = (code: string): number => {
  highlightCode(code, 'markdown');
  const lines = code.split('\n');
  let sum = 0;
  for (let i = 0; i < lines.length; i++) {
    for (let j = 0; j < lines.length; j += 16) {
      sum += lines[j]!.length;
    }
  }
  return sum;
};

it('probe SIG-1251', async () => {
  const out: string[] = [];
  const log = (s: string): void => {
    out.push(s);
  };
  log(`env: ${process.platform} node ${process.version} cpus=${cpus().length}`);
  for (const burners of [0, 3, 6, 12]) {
    const workers = Array.from(
      { length: burners },
      () =>
        new Worker('const end = Date.now() + 600000; while (Date.now() < end) {}', { eval: true })
    );
    await new Promise((r) => setTimeout(r, 300));
    for (const [lang, name, make] of SHAPES) {
      const small = make(32 * 1024);
      const large = make(256 * 1024);
      const old: string[] = [];
      const neu: string[] = [];
      for (let i = 0; i < 8; i++) {
        for (const [list, fn] of [
          [old, growthOld],
          [neu, growthNew],
        ] as const) {
          const t0 = performance.now();
          const g = fn((c: string) => highlightCode(c, lang), small, large, 8, name, undefined, 24);
          list.push(`${g.toFixed(1)}/${Math.round(performance.now() - t0)}ms`);
        }
      }
      log(`burners ${burners} ${lang} ${name}\n   old ${old.join(' ')}\n   new ${neu.join(' ')}`);
    }
    // a quadratic must still fail under the same load
    const qs = make1(burners);
    log(`burners ${burners} planted quadratic: old ${qs.old} new ${qs.neu}`);
    for (const w of workers) await w.terminate();
  }
  console.log(`PROBE-1251\n${out.join('\n')}`);

  function make1(_burners: number): { old: string; neu: string } {
    const small = SHAPES[0]![2](32 * 1024);
    const large = SHAPES[0]![2](256 * 1024);
    const t0 = performance.now();
    const o = growthOld(quadratic, small, large, 8, 'q', undefined, 24);
    const t1 = performance.now();
    const n = growthNew(quadratic, small, large, 8, 'q', undefined, 24);
    const t2 = performance.now();
    return {
      old: `${o.toFixed(1)}/${Math.round(t1 - t0)}ms`,
      neu: `${n.toFixed(1)}/${Math.round(t2 - t1)}ms`,
    };
  }
}, 900_000);
