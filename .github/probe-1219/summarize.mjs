// SIG-1219 probe: print what the sampler and the heartbeat saw, in the job log.
import { readFileSync, existsSync } from 'node:fs';
const [dir] = process.argv.slice(2);
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const hb = `${dir}/heartbeat.jsonl`;
if (existsSync(hb)) {
  const ev = readFileSync(hb, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const lates = ev.filter((e) => !e.tick);
  const ticks = ev.filter((e) => e.tick);
  console.log(`heartbeat: ${ticks.length} ticks of 10 s, ${lates.length} gaps over 250 ms`);
  for (const t of [250, 500, 1000, 2000, 5000]) console.log(`  gaps over ${t} ms: ${lates.filter((e) => e.late > t).length}`);
  for (const e of lates.sort((a, b) => b.late - a.late).slice(0, 15)) console.log(`  ${e.t} late ${e.late} ms`);
}
const fp = `${dir}/fsprobe.jsonl`;
if (existsSync(fp)) {
  const ev = readFileSync(fp, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  for (const d of new Set(ev.map((e) => e.dir))) {
    const ticks = ev.filter((e) => e.dir === d && e.tick);
    const slow = ev.filter((e) => e.dir === d && !e.tick);
    const means = ticks.map((t) => t.mean);
    console.log(`fsprobe ${d}: ${ticks.length} ticks, round trip mean of means ${(means.reduce((a, b) => a + b, 0) / (means.length || 1)).toFixed(1)} ms, worst tick mean ${Math.max(...means, 0)} ms; round trips over 100 ms: ${slow.length}`);
    for (const t of [250, 500, 1000, 2000, 5000]) console.log(`  over ${t} ms: ${slow.filter((e) => e.ms > t).length}`);
    for (const e of slow.sort((a, b) => b.ms - a.ms).slice(0, 12)) console.log(`  ${e.t} ${e.ms} ms`);
  }
}
for (const name of ['sys', 'proc']) {
  const f = `${dir}/${name}.csv`;
  if (!existsSync(f)) { console.log(`${name}.csv missing`); continue; }
  const lines = readFileSync(f, 'utf8').replace(/\r/g, '').trim().split('\n').map((l) => l.replace(/^"|"$/g, '').split('","'));
  const head = lines[0]; const rows = lines.slice(1).filter((r) => r.length === head.length);
  console.log(`${name}: ${rows.length} samples`);
  if (name === 'proc') {
    const cols = [];
    for (let c = 1; c < head.length; c++) {
      const v = rows.map((r) => Number(r[c])).filter((x) => Number.isFinite(x));
      cols.push({ n: head[c].replace(/^\\\\[^\\]*\\Process\(/, '').replace(/\)\\.*$/, ''), sum: v.reduce((a, b) => a + b, 0) / 100 * 2, max: Math.max(...v) });
    }
    cols.sort((a, b) => b.sum - a.sum);
    console.log('  process CPU seconds (sampled every 2 s), top 14:');
    for (const c of cols.slice(0, 14)) console.log('   ', c.n.padEnd(30), 'sum', c.sum.toFixed(1), 'max%', c.max.toFixed(0));
    continue;
  }
  for (let c = 1; c < head.length; c++) {
    const v = rows.map((r) => Number(r[c])).filter((x) => Number.isFinite(x));
    const top = rows.map((r) => [Number(r[c]), r[0]]).filter((x) => Number.isFinite(x[0])).sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => `${x[0].toFixed(2)}@${x[1].slice(11, 19)}`).join(' ');
    console.log(`  ${head[c].replace(/^\\\\[^\\]*\\/, '').slice(0, 60).padEnd(60)} p50 ${q(v, .5).toFixed(2)} p99 ${q(v, .99).toFixed(2)} max ${q(v, 1).toFixed(2)}  top ${top}`);
  }
}
