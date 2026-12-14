// SIG-1219 probe: what a small-file round trip costs on each volume, all job long.
// mkdir, three writes, a rename, a readdir and a recursive removal, timed with
// the process doing nothing else. A stall on the OS disk with none on the other
// volume is a disk; on both at once it is the machine; on neither, it is not the
// file system at all.
import { appendFileSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [out, ...dirs] = process.argv.slice(2);
const bodies = 'x'.repeat(1024);
const stat = new Map(dirs.map((d) => [d, { max: 0, n: 0, sum: 0 }]));
let tickAt = Date.now();
let seq = 0;
for (const d of dirs) mkdirSync(d, { recursive: true });
function once(d) {
  const t0 = process.hrtime.bigint();
  const base = join(d, `p${process.pid}-${seq++}`);
  mkdirSync(base);
  for (let i = 0; i < 3; i++) writeFileSync(join(base, `f${i}.txt`), bodies);
  renameSync(join(base, 'f0.txt'), join(base, 'g0.txt'));
  readdirSync(base);
  rmSync(base, { recursive: true, force: true });
  return Number(process.hrtime.bigint() - t0) / 1e6;
}
function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
for (;;) {
  for (const d of dirs) {
    const ms = once(d);
    const s = stat.get(d);
    s.n++;
    s.sum += ms;
    if (ms > s.max) s.max = ms;
    if (ms > 100) appendFileSync(out, JSON.stringify({ t: new Date().toISOString(), dir: d, ms: Math.round(ms) }) + '\n');
  }
  if (Date.now() - tickAt >= 10000) {
    for (const [d, s] of stat) {
      appendFileSync(out, JSON.stringify({ t: new Date().toISOString(), tick: true, dir: d, n: s.n, mean: +(s.sum / s.n).toFixed(1), max: Math.round(s.max) }) + '\n');
      s.max = 0; s.n = 0; s.sum = 0;
    }
    tickAt = Date.now();
  }
  sleep(150);
}
