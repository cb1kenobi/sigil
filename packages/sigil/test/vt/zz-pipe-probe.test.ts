import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';

// TEMPORARY SIG-833 probe: can a node process flooding an unread stdout pipe still run its loop?
it('probe: a flooding process whose stdout nobody reads', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-833-pipe-'));
  const beat = join(dir, 'beat');
  const drain = join(dir, 'drain');
  const script = [
    `const fs = require('node:fs');`,
    `const b = 'x'.repeat(4096); let writes = 0; const go = () => { while (process.stdout.write(b)) writes++; };`,
    `process.stdout.on('drain', go);`,
    `setInterval(() => { fs.writeFileSync(${JSON.stringify(beat)}, String(Date.now())); fs.writeFileSync(${JSON.stringify(drain)}, String(process.stdout.writableNeedDrain) + ' writes=' + writes + ' blocking=' + String(process.stdout._handle && process.stdout._handle.constructor.name)); }, 5);`,
    `go();`,
    `setTimeout(() => process.exit(0), 6000);`,
  ].join('\n');
  const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'] });
  child.stdout.pause();
  try {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const text = (file: string): string =>
      existsSync(file) ? readFileSync(file, 'utf8') : '(none)';
    const age = existsSync(beat) ? Date.now() - statSync(beat).mtimeMs : -1;
    process.stderr.write(
      `PROBE ${process.platform} unread flood: beat file age=${Math.round(age)}ms drain=${text(drain)}\n`
    );
  } finally {
    child.kill();
    child.stdout.destroy();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15_000);
