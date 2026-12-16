import { spawnSync } from 'node:child_process';
import { arch, release } from 'node:os';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// TEMPORARY (SIG-1180): prints `shared-pipe-mode.mjs --read` on Linux. Removed before the PR is ready.
it.skipIf(process.platform !== 'linux')(
  'tmp: shared pipe mode --read',
  { timeout: 280_000 },
  () => {
    const script = fileURLToPath(new URL('../scripts/shared-pipe-mode.mjs', import.meta.url));
    for (let run = 1; run <= 2; run++) {
      const out = spawnSync(process.execPath, [script, '--read'], { encoding: 'utf8' });
      console.log(
        `PROBE-READ run ${run} node ${process.version} ${arch()} kernel ${release()}\n${out.stdout}${out.stderr}`
      );
    }
    expect(true).toBe(true);
  }
);
