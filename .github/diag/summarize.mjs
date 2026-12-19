// TEMPORARY, SIG-1306 diagnostic: removed before the PR is ready.
// summarize.mjs <dir>: reads <dir>/{probe,sample,events,marks}.jsonl and prints per-window figures.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const read = (f) =>
  existsSync(join(dir, f))
    ? readFileSync(join(dir, f), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          try {
            return JSON.parse(l);
          } catch {
            return { k: 'bad', l };
          }
        })
    : null;
const probe0 = read('probe.jsonl');
const probe = probe0 ? [...probe0, ...(read('probe-vol.jsonl') ?? [])] : null;
const sample = read('sample.jsonl');
const events = read('events.jsonl');
const marks = read('marks.jsonl') ?? [];
if (!probe) {
  console.log('SUMMARY: no probe.jsonl');
  process.exit(0);
}
const pct = (a, p) =>
  a.length ? a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] : NaN;
const windows = [];
for (let i = 0; i < marks.length; i++) {
  windows.push({ name: marks[i].m, from: marks[i].t, to: marks[i + 1]?.t ?? Infinity });
}
if (!windows.length) windows.push({ name: 'all', from: 0, to: Infinity });
const inw = (w, t) => t >= w.from && t < w.to;
console.log(`SUMMARY dir=${dir} marks=${marks.map((m) => `${m.m}@${m.t}`).join(' ')}`);
for (const w of windows) {
  for (const label of [...new Set(probe.filter((p) => p.k === 'probe').map((p) => p.label))]) {
    const rows = probe.filter((p) => p.k === 'probe' && p.label === label && inw(w, p.t));
    if (!rows.length) continue;
    const lost = rows.filter((r) => r.tgt === null).length;
    const lostAny = rows.filter((r) => r.any === null).length;
    const lat = rows
      .filter((r) => r.tgt !== null)
      .map((r) => r.tgt)
      .sort((a, b) => a - b);
    const errors = probe
      .filter((p) => p.k === 'error' && p.label === label && inw(w, p.t))
      .map((p) => p.code);
    const strays = probe.filter((p) => p.k === 'stray' && p.label === label && inw(w, p.t)).length;
    console.log(
      `PROBE ${w.name} ${label}: n=${rows.length} lostTarget=${lost} lostAny=${lostAny} strays=${strays} errors=${errors.length}${errors.length ? '(' + [...new Set(errors)] + ')' : ''} ` +
        `p50=${pct(lat, 50)} p90=${pct(lat, 90)} p99=${pct(lat, 99)} max=${lat.at(-1)}`
    );
  }
  const lag = probe
    .filter((p) => p.k === 'lag' && inw(w, p.t))
    .map((p) => p.max)
    .sort((a, b) => a - b);
  if (lag.length)
    console.log(`LAG ${w.name}: p50=${pct(lag, 50)} p99=${pct(lag, 99)} max=${lag.at(-1)} ms`);
  if (sample) {
    const sl = sample.filter((x) => x.k === 'slow' && inw(w, x.t));
    if (sl.length)
      console.log(
        `DF ${w.name}: ${sl
          .map((x) => (x.df ?? []).map((d) => d.split(' ')[3]).join('/'))
          .slice(0, 3)
          .join(' ; ')} KB avail (first samples)`
      );
    const f = sample.filter((s) => s.k === 'fast' && inw(w, s.t));
    if (f.length) {
      const max = (g) => Math.max(...f.map(g));
      const fcpu = f.map((s) => s.fseventsd.reduce((a, x) => a + x.cpu, 0)).sort((a, b) => a - b);
      console.log(
        `SAMPLE ${w.name}: n=${f.length} load1 max=${max((s) => s.load[0])} cpuSum max=${max((s) => s.cpuSum)} ` +
          `fseventsd cpu p50=${pct(fcpu, 50)} max=${fcpu.at(-1)} workers max=${max((s) => s.workers)} ` +
          `node max=${max((s) => s.node)} md cpu max=${max((s) => s.mdCpu)} psMs max=${max((s) => s.psMs)}`
      );
    }
  }
  if (events) {
    const e = events.filter((x) => x.k === 'events' && inw(w, x.t));
    for (const label of [...new Set(e.map((x) => x.label))]) {
      const mine = e.filter((x) => x.label === label);
      const total = mine.reduce((a, x) => a + (x.counts['*'] ?? 0), 0);
      const secs = mine.length * 5;
      console.log(
        `EVENTS ${w.name} ${label}: total=${total} per s=${(total / Math.max(secs, 1)).toFixed(1)}`
      );
    }
  }
}
// the lost probes, each with the nearest sample
const fast = (sample ?? []).filter((s) => s.k === 'fast');
for (const r of probe
  .filter((p) => p.k === 'probe' && (p.tgt === null || p.tgt > 2000))
  .slice(0, 80)) {
  const s = fast.reduce((b, x) => (!b || Math.abs(x.t - r.t) < Math.abs(b.t - r.t) ? x : b), null);
  console.log(
    `SLOW ${r.label} t=${r.t} any=${r.any} tgt=${r.tgt} n=${r.n} | load=${s?.load[0]} fseventsd=${s?.fseventsd.map((x) => x.cpu).join('+')} workers=${s?.workers} top=${s?.top.slice(0, 4).join(',')}`
  );
}
