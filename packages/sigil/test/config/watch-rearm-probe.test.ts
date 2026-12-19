// TEMPORARY, SIG-1318 diagnostic: reverted in the next commit.
import { createConfig, json } from '../../src/config/index.js';
import { REARM_SETTLE } from '../../src/config/watch.js';
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  watch,
  writeFileSync,
  type FSWatcher,
} from 'node:fs';
import { cpus, loadavg, platform, release, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const load = (): string =>
  loadavg()
    .map((n) => n.toFixed(1))
    .join(',');

function quantiles(values: number[]): string {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return `n=${sorted.length} min=${at(0).toFixed(0)} p50=${at(0.5).toFixed(0)} p90=${at(0.9).toFixed(0)} p99=${at(0.99).toFixed(0)} max=${at(1).toFixed(0)}`;
}

describe.skipIf(platform() !== 'darwin')('SIG-1318 diagnostic', () => {
  it(
    'should measure how long the stream is deaf after an add or a close',
    { timeout: 500000 },
    async () => {
      const out: string[] = [];
      try {
        const root = mkdtempSync(join(tmpdir(), 'sigil-rearm-probe-'));
        const x = join(root, 'x');
        const y = join(root, 'y');
        mkdirSync(x);
        mkdirSync(y);
        out.push(
          `PROBE env ${platform()} ${release()} cpus=${cpus().length} load=${load()} node=${process.version} settle=${REARM_SETTLE}`
        );

        const heard = new Map<string, number>();
        const a = watch(x, { persistent: false }, (_type, name) => {
          if (name !== null) {
            heard.set(String(name), performance.now());
          }
        });
        await sleep(500);

        for (const mode of ['add', 'close'] as const) {
          const blackouts: number[] = [];
          const firstHeardAfter: number[] = [];
          let overSettle = 0;
          let over60 = 0;
          for (let trial = 0; trial < 60; trial++) {
            heard.clear();
            let b: FSWatcher | undefined;
            if (mode === 'close') {
              b = watch(y, { persistent: false }, () => {});
              await sleep(400);
            } else {
              await sleep(250);
            }
            const writes: { name: string; at: number }[] = [];
            const t0 = performance.now();
            if (mode === 'add') {
              b = watch(y, { persistent: false }, () => {});
            } else {
              b?.close();
            }
            for (let k = 0; performance.now() - t0 < 350; k++) {
              const name = `w${trial}-${k}`;
              writeFileSync(join(x, name), String(k));
              writes.push({ name, at: performance.now() });
              await sleep(2);
            }
            await sleep(200);
            const lost = writes.filter((w) => !heard.has(w.name));
            const lastLost = lost.length === 0 ? 0 : Math.max(...lost.map((w) => w.at - t0));
            const after = writes.find((w) => w.at - t0 > lastLost && heard.has(w.name));
            blackouts.push(lastLost);
            firstHeardAfter.push(after ? after.at - t0 : -1);
            if (lastLost > REARM_SETTLE) overSettle++;
            if (lastLost > 60) over60++;
            if (mode === 'add') {
              b?.close();
              await sleep(300);
            }
          }
          out.push(
            `PROBE ${mode} last-lost-write ms after the op: ${quantiles(blackouts)} over60=${over60} overSettle(${REARM_SETTLE})=${overSettle}`
          );
          out.push(
            `PROBE ${mode} first-heard-after ms: ${quantiles(firstHeardAfter.filter((n) => n >= 0))}`
          );
        }
        a.close();
        out.push(`PROBE load-after-raw=${load()}`);

        // the real watcher, as the AGENTS.md entry measured it: two layers, the second armed
        // after the first, an atomic replace of the first written the moment watch() returns
        let lost = 0;
        const latencies: number[] = [];
        const TRIALS = 60;
        for (let trial = 0; trial < TRIALS; trial++) {
          const dir1 = join(root, `l1-${trial}`);
          const dir2 = join(root, `l2-${trial}`);
          mkdirSync(dir1);
          mkdirSync(dir2);
          const p1 = join(dir1, 'c.json');
          const p2 = join(dir2, 'c.json');
          writeFileSync(p1, '{"a":0}');
          writeFileSync(p2, '{"b":0}');
          const config = await createConfig({
            layers: [
              { name: 'one', store: json(p1) },
              { name: 'two', store: json(p2) },
            ],
          });
          let seen = false;
          let at = 0;
          const stop = config.watch('a', () => {
            seen = true;
            at = performance.now();
          });
          const t0 = performance.now();
          const temp = `${p1}.tmp`;
          writeFileSync(temp, '{"a":1}');
          renameSync(temp, p1);
          for (let waited = 0; !seen && waited < 1500; waited += 10) {
            await sleep(10);
          }
          if (seen) {
            latencies.push(at - t0);
          } else {
            lost++;
          }
          stop();
          await sleep(150);
        }
        out.push(
          `PROBE real watcher: lost ${lost} of ${TRIALS}; latency ms ${quantiles(latencies)} load-after=${load()}`
        );
        rmSync(root, { force: true, recursive: true });
      } catch (e) {
        out.push(`PROBE error ${String(e)}`);
      }
      console.log(out.join('\n'));
      expect(true).toBe(true);
    }
  );
});
