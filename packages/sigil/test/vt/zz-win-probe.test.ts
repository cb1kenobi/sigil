import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';

// TEMPORARY SIG-833 probe: does a grandchild outlive its parent, and does it hold the pipes
const say = (line: string): void => {
  process.stderr.write(`PROBE ${process.platform} ${line}\n`);
};

describe('SIG-833 probe', () => {
  for (const detached of [false, true]) {
    it(`a grandchild outlives its parent: detached ${detached}`, async () => {
      const dir = mkdtempSync(join(tmpdir(), 'sigil-833-'));
      const beat = join(dir, 'beat');
      const pidFile = join(dir, 'pid');
      const grandchild = `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => fs.writeFileSync(${JSON.stringify(beat)}, String(Date.now())), 25); setTimeout(() => process.exit(0), 4000)`;
      const parent = `const fs = require('node:fs'); const g = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { detached: ${detached}, stdio: 'ignore' }); g.unref(); const w = setInterval(() => { if (fs.existsSync(${JSON.stringify(beat)})) { clearInterval(w); process.stdout.write('up'); } }, 10);`;
      try {
        const child = spawn(process.execPath, ['-e', parent], {
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let exitAt = 0;
        child.stdout.resume();
        child.stderr.resume();
        child.once('exit', () => {
          exitAt = Date.now();
        });
        await new Promise<void>((resolve) => child.once('close', () => resolve()));
        await new Promise((resolve) => setTimeout(resolve, 1500));
        const last = Number(readFileSync(beat, 'utf8'));
        const pid = Number(readFileSync(pidFile, 'utf8'));
        let alive = false;
        try {
          process.kill(pid, 0);
          alive = true;
        } catch {
          alive = false;
        }
        say(
          `survival detached=${detached} lastBeat=${last - exitAt}ms after the parent's exit, alive 1500ms later=${alive}`
        );
        if (alive) {
          process.kill(pid);
        }
      } finally {
        if (existsSync(dir)) {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    }, 15_000);
  }
});
