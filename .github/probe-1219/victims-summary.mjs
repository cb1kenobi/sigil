// SIG-1219 probe: summarize repeated passes over the files that stall most often.
import { readFileSync, existsSync } from 'node:fs';
const dir = process.argv[2];
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const lines = readFileSync(`${dir}/passes.log`, 'utf8').replace(/\r/g, '').replace(/\x1b\[[0-9;]*m/g, '').split('\n');
const passes = []; let cur;
const runs = new Map();
for (const l of lines) {
  let x;
  if ((x = l.match(/^### pass (\d+) start (\S+)/))) { cur = { n: +x[1], a: Date.parse(x[2]), b: 0, files: [] }; passes.push(cur); }
  else if ((x = l.match(/^### pass (\d+) end (\S+)/)) && cur) cur.b = Date.parse(x[2]);
  else if ((x = l.match(/^\s*[✓❯×]\s+(?:\S+\s+)?(test\/\S+\.test\.ts) \((\d+) tests?[^)]*\)\s*(\d+)ms/)) && cur) { cur.files.push([x[1], +x[3]]); (runs.get(x[1]) ?? runs.set(x[1], []).get(x[1])).push(+x[3]); }
}
const med = new Map([...runs].map(([k, v]) => [k, q(v, .5)]));
const tick = existsSync(`${dir}/fsprobe.jsonl`) ? readFileSync(`${dir}/fsprobe.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.tick) : [];
let slowTotal = 0, runsTotal = 0;
console.log(`victims: ${passes.length} passes`);
for (const p of passes) {
  const slow = p.files.filter(([f, ms]) => ms > 3 * med.get(f) && ms - med.get(f) > 3000);
  slowTotal += slow.length; runsTotal += p.files.length;
  const ov = tick.filter((t) => { const e = Date.parse(t.t); return p.b && e > p.a && e - 10000 < p.b; });
  const mx = (d) => Math.max(0, ...ov.filter((t) => t.dir.startsWith(d)).map((t) => t.max));
  console.log(`  pass ${String(p.n).padStart(2)} wall ${((p.b - p.a) / 1000).toFixed(1).padStart(5)} s, ${p.files.length} files, slow ${slow.length}${slow.length ? ' (' + slow.map(([f, ms]) => `${f.split('/').pop()} ${(ms / 1000).toFixed(1)}s/${(med.get(f) / 1000).toFixed(1)}`).join(', ') + ')' : ''}; worst C: ${mx('C')} ms, D: ${mx('D')} ms`);
}
console.log(`slow runs (over 3x the in-job median and +3 s): ${slowTotal} of ${runsTotal}`);
for (const [f, v] of [...runs].sort((a, b) => b[1].length - a[1].length)) console.log(`  ${f.padEnd(52)} n ${String(v.length).padStart(3)} median ${String(q(v, .5)).padStart(6)} p90 ${String(q(v, .9)).padStart(6)} max ${String(q(v, 1)).padStart(6)}`);
