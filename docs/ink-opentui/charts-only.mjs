import { createAnsi, createFeed, drawCharts, percentile, FRAMES, WARMUP } from './common.mjs';
import { getHeapStatistics } from 'node:v8';
for (const level of [3, 0]) {
  const ansi = createAnsi({ level });
  const step = createFeed(level);
  const out = [];
  for (let i = 0; i < WARMUP + FRAMES; i++) {
    const d = step();
    const a = getHeapStatistics().total_allocated_bytes;
    const t = performance.now();
    drawCharts(d, ansi);
    const ms = performance.now() - t;
    const b = getHeapStatistics().total_allocated_bytes;
    if (i >= WARMUP) out.push({ ms, a: b - a });
  }
  console.log(
    `charts only, level ${level}: p50 ${percentile(
      out.map((o) => o.ms),
      50
    ).toFixed(2)} ms, ${(
      percentile(
        out.map((o) => o.a),
        50
      ) /
      2 ** 20
    ).toFixed(1)} MiB`
  );
}
