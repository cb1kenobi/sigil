// TEMPORARY PROBE (SIG-1263), removed before the PR is ready
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { loadavg, freemem, tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';

export function probe(tag: string, iterations: number): void {
  it.skipIf(process.platform !== 'darwin')(
    `probe ${tag}`,
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'sigil-probe-'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'probe', scripts: { dev: 'node args.js' }, version: '0.0.0' }));
      writeFileSync(join(dir, 'args.js'), 'console.log("ARGS" + JSON.stringify(process.argv.slice(2)));\n');
      let bad = 0;
      const times: number[] = [];
      for (let i = 0; i < iterations; i++) {
        const args = [['ops'], ['--help'], ['ops', '--help']][i % 3]!;
        const t = performance.now();
        const ran = spawnSync('npm', ['run', 'dev', '--', ...args], { cwd: dir, encoding: 'utf-8', timeout: 45000 });
        const ms = performance.now() - t;
        times.push(ms);
        if (!/^ARGS/m.test(ran.stdout ?? '')) {
          bad++;
          const ps = spawnSync('ps', ['-ax', '-o', 'pid=,etime=,command='], { encoding: 'utf-8' }).stdout ?? '';
          const npms = ps.split('\n').filter((l) => /npm|node/.test(l)).length;
          const retry = spawnSync('npm', ['run', 'dev', '--', ...args], { cwd: dir, encoding: 'utf-8', timeout: 45000 });
          process.stderr.write(
            `[probe-fail] ${tag} i=${i} ${ms.toFixed(0)}ms status=${ran.status} signal=${ran.signal} error=${ran.error?.message} pid=${ran.pid} stdout=${JSON.stringify(ran.stdout)} stderr=${JSON.stringify(ran.stderr)} load=${loadavg().map((n) => n.toFixed(1))} free=${(freemem() / 1e9).toFixed(1)}GB nodeprocs=${npms} retryStatus=${retry.status} retryOut=${JSON.stringify((retry.stdout ?? '').slice(0, 80))}\n`
          );
        }
      }
      times.sort((a, b) => a - b);
      process.stderr.write(`[probe-summary] ${tag} n=${iterations} bad=${bad} median=${times[times.length >> 1]!.toFixed(0)}ms max=${times.at(-1)!.toFixed(0)}ms\n`);
    },
    600_000
  );
}
