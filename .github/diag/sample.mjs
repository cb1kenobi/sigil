// TEMPORARY, SIG-1306 diagnostic: removed before the PR is ready.
// sample.mjs <out> <stopfile>
// Every 3 s: load, fseventsd, the busiest processes and the counts that say which jobs share the
// machine; every 30 s: the working directory of every process this user can see, grouped by
// runner and repository, plus swap, free pages and disk throughput. No root is used or asked for.
import { execFile } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { loadavg } from 'node:os';

const [out, stopFile] = process.argv.slice(2);
const log = (o) => appendFileSync(out, JSON.stringify(o) + '\n');
const run = (cmd, args) =>
  new Promise((resolve) =>
    execFile(cmd, args, { timeout: 20000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
      resolve({ err: err ? String(err.message ?? err).slice(0, 200) : null, stdout, stderr })
    )
  );
const base = (p) => p.split('/').pop();

async function fast() {
  const t = Date.now();
  const r = await run('ps', ['-axo', 'pid=,ppid=,pcpu=,rss=,state=,comm=']);
  const took = Date.now() - t;
  if (r.err) return log({ k: 'ps-error', t, error: r.err });
  const rows = [];
  for (const line of r.stdout.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (m) rows.push({ pid: +m[1], ppid: +m[2], cpu: +m[3], rss: +m[4], state: m[5], comm: m[6] });
  }
  const count = (re) => rows.filter((x) => re.test(x.comm)).length;
  const fsevents = rows.filter((x) => /fseventsd/.test(x.comm));
  const top = [...rows]
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, 8)
    .map((x) => `${base(x.comm)}:${x.cpu}`);
  log({
    k: 'fast',
    t,
    psMs: took,
    load: loadavg().map((n) => +n.toFixed(2)),
    nproc: rows.length,
    cpuSum: +rows.reduce((a, x) => a + x.cpu, 0).toFixed(1),
    fseventsd: fsevents.map((x) => ({ pid: x.pid, cpu: x.cpu, rss: x.rss, state: x.state })),
    workers: count(/Runner\.Worker/),
    listeners: count(/Runner\.Listener/),
    node: count(/(^|\/)node$/),
    bun: count(/(^|\/)bun$/),
    mdworker: count(/mdworker|mds_stores|\/mds$/),
    mdCpu: +rows
      .filter((x) => /mdworker|mds_stores|\/mds$/.test(x.comm))
      .reduce((a, x) => a + x.cpu, 0)
      .toFixed(1),
    top,
  });
}

async function slow() {
  const t = Date.now();
  const l = await run('lsof', ['-n', '-P', '-d', 'cwd', '-Fpcn']);
  const groups = {};
  if (!l.err || l.stdout) {
    let cmd = '';
    for (const line of l.stdout.split('\n')) {
      if (line[0] === 'c') cmd = line.slice(1);
      else if (line[0] === 'n') {
        const m = /actions-runners\/([^/]+)\/(?:_work\/([^/]+))?/.exec(line.slice(1));
        const key = m ? `${m[1]}${m[2] ? '/' + m[2] : ''}` : 'other';
        const g = (groups[key] ??= { procs: 0, node: 0 });
        g.procs++;
        if (cmd === 'node') g.node++;
      }
    }
  }
  const df = await run('df', ['-k', ...(process.env.DIAG_DF ?? '').split(':').filter(Boolean)]);
  const swap = await run('sysctl', ['-n', 'vm.swapusage']);
  const vm = await run('vm_stat', []);
  const io = await run('iostat', ['-d', '-w', '1', '-c', '2']);
  log({
    k: 'slow',
    t,
    lsofError: l.err,
    groups,
    df: df.stdout
      .trim()
      .split('\n')
      .slice(1)
      .map((x) => x.trim().split(/\s+/).slice(0, 6).join(' ')),
    swap: swap.stdout.trim(),
    vm: vm.stdout
      .split('\n')
      .filter((x) => /free|compressor|Swap|Pages active|Pageouts/.test(x))
      .map((x) => x.trim()),
    iostat: io.stdout.trim().split('\n').slice(-2).join(' | '),
  });
}

let n = 0;
while (!existsSync(stopFile)) {
  const started = Date.now();
  await fast();
  if (n++ % 5 === 0) await slow();
  const wait = 3000 - (Date.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}
log({ k: 'sample-end', t: Date.now() });
