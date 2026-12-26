import { fixture } from './helpers.js';
import { strip } from '@ttylabs/sigil/ansi';
import { whichSync } from '@ttylabs/sigil/which';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

/** The `bun` to host with: a missing one skips, except on CI, as in `bun.test.ts`. */
const bun = whichSync('bun');

const hosts = [
  { name: 'node', host: process.execPath, skip: false },
  { name: 'bun', host: bun, skip: bun === undefined && process.env.CI === undefined },
];

describe('an onData listener that throws (SIG-1526)', () => {
  for (const { name, host, skip } of hosts) {
    describe.skipIf(skip)(`under ${name}`, () => {
      for (const mode of ['onError', 'uncaught']) {
        it(`should take nothing from the other listeners, and report each error once, by ${mode}`, async () => {
          expect(host, 'CI has to have a bun').toBeDefined();
          const { stdout } = await promisify(execFile)(
            host!,
            [fixture('throwing-host.mjs'), process.execPath, mode],
            { timeout: 30_000 }
          );
          const m = JSON.parse(stdout);

          expect(m.runtime).toBe(name);
          expect(m.code).toBe(0);
          expect(strip(m.text)).toContain('two');
          expect(strip(m.screen)).toContain('two');
          expect(m.chunks.heard).toBeGreaterThan(1);
          expect(m.chunks.thrown).toBe(m.chunks.heard);
          expect(m.errors.first).toBe(m.chunks.thrown);
          expect(m.errors.emulator).toBe(m.changes);
          expect(m.chunks.thrownAgain).toBeGreaterThan(1);
          expect(m.errors.second).toBe(m.chunks.thrownAgain);
          expect(m.errors.all).toBe(m.errors.first + m.errors.second + m.errors.emulator);
        }, 40_000);
      }
    });
  }
});
