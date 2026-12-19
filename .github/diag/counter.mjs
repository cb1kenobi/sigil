// TEMPORARY, SIG-1306 diagnostic: removed before the PR is ready.
// counter.mjs <out> <stopfile> <label=dir>...
// A recursive fs.watch per directory, counting events per five seconds by the first path segment.
import { appendFileSync, existsSync, watch } from 'node:fs';

const [out, stopFile, ...specs] = process.argv.slice(2);
const buckets = new Map();
const watchers = [];
for (const s of specs) {
  const i = s.indexOf('=');
  const label = s.slice(0, i);
  const dir = s.slice(i + 1);
  const counts = {};
  buckets.set(label, counts);
  try {
    watchers.push(
      watch(dir, { recursive: true, persistent: true }, (type, name) => {
        const key = String(name ?? '?').split('/')[0] || '?';
        counts[key] = (counts[key] ?? 0) + 1;
        counts['*'] = (counts['*'] ?? 0) + 1;
      })
    );
  } catch (err) {
    appendFileSync(out, JSON.stringify({ k: 'error', label, error: String(err) }) + '\n');
  }
}
const flush = () => {
  for (const [label, counts] of buckets) {
    appendFileSync(out, JSON.stringify({ k: 'events', t: Date.now(), label, counts }) + '\n');
    for (const key of Object.keys(counts)) delete counts[key];
  }
};
const timer = setInterval(() => {
  flush();
  if (existsSync(stopFile)) {
    clearInterval(timer);
    for (const w of watchers) w.close();
  }
}, 5000);
