// TEMPORARY, SIG-1306 diagnostic: removed before the PR is ready.
// probe.mjs <out> <stopfile> <label=dir>...
// A bare fs.watch(dir) beside an atomic replace loop, per directory; one line per replace with the
// latency of the first event and of the event naming the target, or LOST after 10 s. Also the
// event-loop lag of this process, so a late event can be told from a process that was not run.
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  renameSync,
  rmSync,
  watch,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const [out, stopFile, ...specs] = process.argv.slice(2);
const log = (o) => appendFileSync(out, JSON.stringify(o) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stopped = () => existsSync(stopFile);

let lagMax = 0;
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  lagMax = Math.max(lagMax, now - last - 50);
  last = now;
}, 50).unref();
setInterval(() => {
  log({ k: 'lag', t: Date.now(), max: Math.round(lagMax) });
  lagMax = 0;
}, 1000).unref();

async function probe(label, base) {
  const dir = mkdtempSync(join(base, 'sigil-probe-'));
  const target = join(dir, 'probe.json');
  writeFileSync(target, '0');
  let pending = null;
  const w = watch(dir, { persistent: false }, (type, name) => {
    const now = Date.now();
    if (!pending) {
      log({ k: 'stray', label, t: now, type, name: String(name) });
      return;
    }
    pending.n++;
    if (pending.any === null) pending.any = now;
    if (name === 'probe.json' && pending.tgt === null) {
      pending.tgt = now;
      pending.wake?.();
    }
  });
  let gen = 0;
  // an fs.watch that has just been made is not yet armed (SIG-1302's cold-start window)
  await sleep(1500);
  while (!stopped()) {
    gen++;
    const p = { n: 0, any: null, tgt: null, wake: null };
    pending = p;
    const t0 = Date.now();
    const tmp = `${target}.${gen}.tmp`;
    try {
      writeFileSync(tmp, String(gen));
      renameSync(tmp, target);
    } catch (err) {
      log({ k: 'error', label, t: t0, code: err.code ?? String(err) });
      pending = null;
      try {
        rmSync(tmp, { force: true });
      } catch {}
      await sleep(1000);
      continue;
    }
    await new Promise((r) => {
      p.wake = r;
      setTimeout(r, 10000);
    });
    await sleep(60);
    pending = null;
    if (p.tgt === null && stopped()) break;
    log({
      k: 'probe',
      label,
      t: t0,
      any: p.any === null ? null : p.any - t0,
      tgt: p.tgt === null ? null : p.tgt - t0,
      n: p.n,
    });
    // two rounds in three wait; one goes at once, as the failing tests do
    if (gen % 3 !== 0) await sleep(250);
  }
  w.close();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
}

await Promise.all(
  specs.map((s) => {
    const i = s.indexOf('=');
    return probe(s.slice(0, i), s.slice(i + 1));
  })
);
log({ k: 'probe-end', t: Date.now() });
