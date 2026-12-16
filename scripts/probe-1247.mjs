// TEMPORARY probe for SIG-1247: removed before review
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const require = createRequire(join(process.cwd(), 'package.json'));
const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
const outDir = join(process.env.RUNNER_TEMP ?? tmpdir(), 'probe');
mkdirSync(outDir, { recursive: true });
const mode = process.env.PROBE_MODE;
const deadline = Date.now() + 14 * 60_000;

const burners = [];
function burn(n) {
  for (let i = 0; i < n; i++) {
    burners.push(spawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' }));
  }
}

function run(args, env, label) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [vitest, ...args], {
      env: { ...process.env, ...env, FORCE_COLOR: '0', NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    p.stdout.on('data', (d) => (text += d));
    p.stderr.on('data', (d) => (text += d));
    p.on('close', (code) => {
      appendFileSync(
        join(outDir, 'runs.log'),
        `${label} exit ${code} ${/Tests\s+(.*)/.exec(text)?.[1] ?? 'no summary'}\n`
      );
      if (code !== 0)
        appendFileSync(
          join(outDir, 'failures.log'),
          `--- ${label}\n${text.split('\n').slice(-60).join('\n')}\n`
        );
      resolve(code);
    });
  });
}

const cores = 4;
if (mode === 'trace') {
  burn(2);
  await Promise.all(
    [0, 1, 2].map((k) =>
      run(
        ['run', '--project', '@ttylabs/sigil', 'packages/sigil/test/vt/probe-1247.test.ts'],
        { PROBE_OUT: join(outDir, `trace-${k}.log`), PROBE_ITER: '70', PROBE_TAG: `t${k}` },
        `trace${k}`
      )
    )
  );
} else if (mode === 'trace2') {
  await Promise.all(
    [0, 1, 2, 3, 4, 5].map((k) =>
      run(
        ['run', '--project', '@ttylabs/sigil', 'packages/sigil/test/vt/probe-1247.test.ts'],
        { PROBE_OUT: join(outDir, `trace-${k}.log`), PROBE_ITER: '40', PROBE_TAG: `u${k}` },
        `trace${k}`
      )
    )
  );
} else {
  burn(2);
  await Promise.all(
    [0, 1, 2].map(async (k) => {
      const dir = mkdtempSync(join(tmpdir(), 'probe-real-'));
      for (let i = 0; Date.now() < deadline && i < 30; i++) {
        await run(
          [
            'run',
            '--project',
            '@ttylabs/sigil',
            'packages/sigil/test/vt/spawn.test.ts',
            '-t',
            'real clock',
          ],
          { TEMP: dir, TMP: dir, TMPDIR: dir },
          `real${k}-${i}`
        );
      }
    })
  );
}
for (const b of burners) b.kill();
process.exit(0);
