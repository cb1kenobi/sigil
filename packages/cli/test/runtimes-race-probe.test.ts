import { tempDir } from './temp.ts';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// PROBE for SIG-1197 (temporary): a removal in progress, not a finished one.
const WINDOWS = process.platform === 'win32';

function code(fn: () => unknown): string {
  try {
    fn();

    return 'ok';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code ?? String(error);
  }
}

function tally(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

describe.runIf(WINDOWS)('PROBE a removal in progress', () => {
  for (const holder of ['none', 'opendir']) {
    it(`should tally what a make answers while another process removes: ${holder}`, async () => {
      const box = tempDir('sigil-race-');

      expect(box.startsWith(tmpdir())).toBe(true);

      const dir = join(box, 'root', 'triple');
      const out = join(box, 'child.json');
      const ready = join(box, 'ready');

      mkdirSync(dir, { recursive: true });

      const child = spawn(
        process.execPath,
        [
          '-e',
          `const fs = require('node:fs');
const t = {};
const c = (k) => { t[k] = (t[k] || 0) + 1; };
let h;
if (process.env.HOLDER === 'opendir') { try { h = fs.opendirSync(process.env.DIR); } catch {} }
fs.writeFileSync(process.env.READY, '1');
const until = Date.now() + 8000;
while (Date.now() < until) {
  try { fs.mkdirSync(process.env.DIR, { recursive: true }); } catch (e) { c('mkdir ' + e.code); }
  if (process.env.HOLDER === 'opendir') { try { if (h) h.closeSync(); } catch {} try { h = fs.opendirSync(process.env.DIR); } catch (e) { c('opendir ' + e.code); } }
  try { fs.rmdirSync(process.env.DIR); c('rmdir ok'); } catch (e) { c('rmdir ' + e.code); }
}
fs.writeFileSync(process.env.OUT, JSON.stringify(t));`,
        ],
        {
          env: { ...process.env, DIR: dir, HOLDER: holder, OUT: out, READY: ready },
          stdio: 'ignore',
          windowsHide: true,
        }
      );
      const exited = new Promise((done) => child.on('exit', done));

      while (!existsSync(ready)) {
        await new Promise((done) => setTimeout(done, 20));
      }

      const mine: Record<string, number> = {};
      const until = Date.now() + 7000;

      while (Date.now() < until) {
        let made: string | undefined;

        try {
          made = mkdtempSync(join(dir, 'p-'));
          tally(mine, 'mkdtemp ok');
        } catch (error) {
          const first = (error as NodeJS.ErrnoException).code ?? 'unknown';

          tally(mine, `mkdtemp ${first}`);

          // scratch()'s answer to an ENOENT: make the directory again, retry once
          if (first === 'ENOENT') {
            tally(mine, `again mkdir ${code(() => mkdirSync(dir, { recursive: true }))}`);

            try {
              made = mkdtempSync(join(dir, 'p-'));
              tally(mine, 'again mkdtemp ok');
            } catch (again) {
              tally(mine, `again mkdtemp ${(again as NodeJS.ErrnoException).code}`);
            }
          }
        }

        if (made !== undefined) {
          code(() => rmdirSync(made as string));
        }
      }

      await exited;
      console.info(
        `PROBE ${holder} mine=${JSON.stringify(mine)} child=${readFileSync(out, 'utf-8')}`
      );
    }, 60_000);
  }
});
