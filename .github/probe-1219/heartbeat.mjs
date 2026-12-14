// SIG-1219 probe: a process that does nothing but ask the time. If the whole VM
// freezes (CPU steal, a paused vCPU, the host), this sees a gap whatever the
// tests were doing; if only the tests are heavy, it sees almost none.
import { appendFileSync } from 'node:fs';
const out = process.argv[2];
const STEP = 50;
let last = process.hrtime.bigint();
let max = 0;
let tickAt = Date.now();
setInterval(() => {
  const now = process.hrtime.bigint();
  const late = Number(now - last) / 1e6 - STEP;
  last = now;
  if (late > max) max = late;
  if (late > 250) appendFileSync(out, JSON.stringify({ t: new Date().toISOString(), late: Math.round(late) }) + '\n');
  if (Date.now() - tickAt >= 10000) {
    appendFileSync(out, JSON.stringify({ t: new Date().toISOString(), tick: true, max: Math.round(max) }) + '\n');
    max = 0;
    tickAt = Date.now();
  }
}, STEP);
