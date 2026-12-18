// TEMPORARY PROBE (SIG-1263), removed before the PR is ready
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { loadavg, freemem, tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';

const wait = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// every worker in every job spawns at the same wall-clock instant, which is what
// three jobs running the same test file at the same moment do
export function probe(tag: string, rounds: number): void {
  it.skipIf(process.platform !== 'darwin')(
    `probe ${tag}`,
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'sigil-probe-'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'probe', scripts: { dev: 'node args.js' }, version: '0.0.0' }));
      writeFileSync(join(dir, 'args.js'), 'console.log("ARGS" + JSON.stringify(process.argv.slice(2)));\n');
      const kinds = { npm: { bad: 0, n: 0 }, node: { bad: 0, n: 0 } };
      for (let i = 0; i < rounds * 2; i++) {
        const kind = i % 2 === 0 ? 'npm' : 'node';
        const args = [['ops'], ['--help'], ['ops', '--help']][(i >> 1) % 3]!;
        const now = Date.now();
        wait(5000 - (now % 5000));
        const t = performance.now();
        const run = () =>
          kind === 'npm'
            ? spawnSync('npm', ['run', 'dev', '--', ...args], { cwd: dir, encoding: 'utf-8', timeout: 45000 })
            : spawnSync(process.execPath, ['args.js', ...args], { cwd: dir, encoding: 'utf-8', timeout: 45000 });
        const ran = run();
        const ms = performance.now() - t;
        kinds[kind].n++;
        if (!/^ARGS/m.test(ran.stdout ?? '')) {
          kinds[kind].bad++;
          const retry = run();
          process.stderr.write(
            `[probe-fail] ${tag} ${kind} i=${i} ${ms.toFixed(0)}ms status=${ran.status} signal=${ran.signal} error=${ran.error?.message} pid=${ran.pid} stdout=${JSON.stringify(ran.stdout)} stderr=${JSON.stringify(ran.stderr)} load=${loadavg().map((n) => n.toFixed(1))} free=${(freemem() / 1e9).toFixed(1)}GB retryStatus=${retry.status} retrySignal=${retry.signal} retryOut=${JSON.stringify((retry.stdout ?? '').slice(0, 80))}\n`
          );
        }
      }
      for (const [kind, k] of Object.entries(kinds)) {
        process.stderr.write(`[probe-summary] ${tag} ${kind} n=${k.n} bad=${k.bad}\n`);
      }
    },
    900_000
  );
}
