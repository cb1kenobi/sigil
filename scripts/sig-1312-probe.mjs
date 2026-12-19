// SIG-1312 throwaway diagnostic: does adding or closing one fs.watch deafen another in the same
// process? A bare fs.watch, no sigil code. Reverted after one CI run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Number(process.hrtime.bigint()) / 1e6;
const ROUNDS = Number(process.env.PROBE_ROUNDS ?? 30);
const OFFSETS = (process.env.PROBE_OFFSETS ?? '-200,-20,-5,0,5,10,20,50').split(',').map(Number);
const TIMEOUT = 800;

async function run(mode) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sig1312-'));
  const X = path.join(root, 'x');
  const Y = path.join(root, 'y');
  fs.mkdirSync(X);
  fs.mkdirSync(Y);
  const heard = new Map();
  const onEv = (_t, name) => {
    if (name && !heard.has(String(name))) heard.set(String(name), now());
  };
  let A = null;
  if (mode !== 'cold') {
    A = fs.watch(X, onEv);
    A.on('error', () => {});
  }
  await sleep(500);
  const rows = [];
  let seq = 0;
  for (let round = 0; round < ROUNDS; round++) {
    for (const off of OFFSETS) {
      const name = `f${seq++}.txt`;
      let B = null;
      let t0 = 0;
      const write = () => {
        t0 = now();
        fs.writeFileSync(path.join(X, name), 'x' + seq);
      };
      if (mode === 'cold') {
        await sleep(150);
        A = fs.watch(X, onEv);
        await sleep(Math.max(0, off));
        write();
      } else {
        if (mode === 'close') {
          B = fs.watch(Y, () => {});
          await sleep(300);
        } else {
          await sleep(150);
        }
        const op = () => {
          if (mode === 'add') B = fs.watch(Y, () => {});
          else if (mode === 'close') {
            B.close();
            B = null;
          }
        };
        if (off < 0) {
          op();
          await sleep(-off);
          write();
        } else if (off === 0) {
          write();
          op();
        } else {
          write();
          await sleep(off);
          op();
        }
      }
      while (!heard.has(name) && now() < t0 + TIMEOUT) await sleep(2);
      rows.push({ off, name, t0, lat: heard.has(name) ? heard.get(name) - t0 : null });
      if (B) B.close();
      if (mode === 'cold') {
        A.close();
        A = null;
      }
    }
  }
  await sleep(1500);
  if (A) A.close();
  fs.rmSync(root, { recursive: true, force: true });
  const by = new Map();
  for (const r of rows) {
    const final = heard.has(r.name) ? heard.get(r.name) - r.t0 : null;
    const cell = by.get(r.off) ?? { n: 0, missed: 0, never: 0, lats: [] };
    cell.n++;
    if (r.lat === null) cell.missed++;
    if (final === null) cell.never++;
    else cell.lats.push(final);
    by.set(r.off, cell);
  }
  console.log(
    `\n== ${mode}: offset ms (op minus write; negative = op first), trials, missed within ${TIMEOUT}ms, never heard in 1.5s+, median/max latency of heard`
  );
  for (const [off, c] of by) {
    const s = c.lats.sort((a, b) => a - b);
    console.log(
      `${String(off).padStart(5)}  n=${c.n}  missed=${c.missed}  never=${c.never}  median=${s.length ? s[s.length >> 1].toFixed(0) : '-'}  max=${s.length ? s.at(-1).toFixed(0) : '-'}`
    );
  }
}

console.log(
  JSON.stringify({
    platform: process.platform,
    release: os.release(),
    node: process.version,
    uv: process.versions.uv,
    cpus: os.cpus().length,
    loadavg: os.loadavg(),
  })
);
for (const mode of ['control', 'add', 'close', 'cold']) {
  await run(mode);
}
