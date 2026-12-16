import { highlightCode } from '../src/components/highlight.js';
import { growthOf as growthOld } from './growth-old.js';
import { growthOf as growthNew } from './growth.js';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import { describe, it } from 'vitest';

const SHAPES: [string, string, (n: number) => string][] = [
  ['markdown', '> a', (n) => '> a\n'.repeat(Math.ceil(n / 4))],
  ['markdown', '- a', (n) => '- a\n'.repeat(Math.ceil(n / 4))],
];

describe('probe SIG-1251', () => {
  it.each([2, 6])(
    'with %i busy threads',
    async (burners) => {
      const out: string[] = [
        `env: ${process.platform} node ${process.version} cpus=${cpus().length}`,
      ];
      const workers = Array.from(
        { length: burners },
        () =>
          new Worker('const end = Date.now() + 240000; while (Date.now() < end) {}', { eval: true })
      );
      await new Promise((r) => setTimeout(r, 300));
      const stop = performance.now() + 150_000;
      try {
        for (const [lang, name, make] of SHAPES) {
          const small = make(32 * 1024);
          const large = make(256 * 1024);
          const old: string[] = [];
          const neu: string[] = [];
          for (let i = 0; i < 5 && performance.now() < stop; i++) {
            for (const [list, fn] of [
              [old, growthOld],
              [neu, growthNew],
            ] as const) {
              const t0 = performance.now();
              const g = fn(
                (c: string) => highlightCode(c, lang),
                small,
                large,
                8,
                name,
                undefined,
                24
              );
              list.push(`${g.toFixed(1)}/${Math.round(performance.now() - t0)}ms`);
            }
          }
          out.push(
            `busy ${burners} ${lang} ${name}\n   old ${old.join(' ')}\n   new ${neu.join(' ')}`
          );
        }
      } finally {
        for (const w of workers) {
          await w.terminate();
        }
        console.log(`PROBE-1251\n${out.join('\n')}`);
      }
    },
    300_000
  );
});
