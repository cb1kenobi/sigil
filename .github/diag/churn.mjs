// TEMPORARY, SIG-1306 diagnostic: removed before the PR is ready.
// churn.mjs <dir> <opsPerSecond> <seconds>
// Creates, writes and removes small files in <dir>, in ten-millisecond batches.
import { mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, rate, seconds] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const per = Math.max(1, Math.round(Number(rate) / 100));
const end = Date.now() + Number(seconds) * 1000;
let n = 0;
let errors = 0;
while (Date.now() < end) {
  const batch = Date.now();
  for (let i = 0; i < per; i++) {
    const f = join(dir, `c${n++ % 5000}`);
    try {
      writeFileSync(f, 'x');
      unlinkSync(f);
    } catch {
      errors++;
    }
  }
  const wait = 10 - (Date.now() - batch);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}
try {
  rmSync(dir, { recursive: true, force: true });
} catch {}
console.log(`churn ${dir}: ${n} create+remove pairs in ${seconds}s, ${errors} failed`);
