import { whichSync } from '@ttylabs/sigil/which';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Ctrl-C during a tab that is asking the app (SIG-864).
 *
 * A script's query runs the app as a background job, and a job started that way by
 * a shell with no job control ignores `SIGINT`. So a Ctrl-C ended the subshell and
 * left the app running -- until the watchdog's three seconds were up in bash, and
 * in zsh the tab itself did not come back before then, because the app held the
 * pipe the substitution was reading. Measured on a real pty before the fix: bash
 * returned at once and orphaned the app, zsh returned after the whole three
 * seconds.
 *
 * Only a terminal sends a Ctrl-C, and node has no pty, so the harness is
 * `fixtures/live-completion/interrupt.mjs` under Bun, for the reason
 * `hung-up-terminal.test.ts` gives. The shells are the real ones and the scripts
 * are the ones the built `completion` command prints, so a build is needed first,
 * like everything in this package. Skipped without Bun and on Windows, and on CI a
 * missing Bun fails instead.
 */

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, 'fixtures/live-completion/cli.mjs');
const harness = resolve(here, 'fixtures/live-completion/interrupt.mjs');
const bun = process.platform === 'win32' ? undefined : whichSync('bun');
const available = bun !== undefined;
const mustRun = process.platform !== 'win32' && process.env.CI !== undefined;

// not made where nothing runs: a file whose tests are all skipped runs none of its
// hooks either, so the directory this made on Windows was never removed (SIG-1164)
const dir = available || mustRun ? mkdtempSync(join(tmpdir(), 'sigil-live-interrupt-test-')) : '';

afterAll(() => {
  if (dir) {
    rmSync(dir, { force: true, recursive: true });
  }
});

/** What the harness reports. */
interface Interrupted {
  appGone: boolean;
  back: boolean;
  backMs: number;
}

/**
 * Holds the script between starting the app and saving its pid until the harness has
 * pressed Ctrl-C, which is a gap too short to hit on purpose (SIG-1542).
 */
function holdTheGap(script: string): string {
  const line = '    __app=$!\n';
  expect(script.split(line)).toHaveLength(2);
  return script.replace(line, () => `    while [ ! -e "$LIVE_GAP" ]; do :; done\n${line}`);
}

/** Presses Ctrl-C during a tab in a real shell, and reports how it went. */
function interrupt(
  shell: 'bash' | 'zsh',
  edit: (script: string) => string = (script) => script
): Promise<Interrupted> {
  const script = join(dir, `liveapp-${edit.name}.${shell}`);
  return new Promise((settle, fail) => {
    const printed = spawn(process.execPath, [cli, 'completion', shell], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let text = '';
    printed.stdout.on('data', (chunk: Buffer) => void (text += chunk.toString()));
    printed.on('close', () => {
      try {
        writeFileSync(script, edit(text));
      } catch (err) {
        fail(err);
        return;
      }
      const child = spawn(bun!, [harness, whichSync(shell)!, script], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      let out = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        fail(new Error(`the harness did not finish within 90s for ${shell}`));
      }, 90_000);
      child.stdout.on('data', (chunk: Buffer) => void (out += chunk.toString()));
      child.on('close', (status) => {
        clearTimeout(timer);
        try {
          settle(JSON.parse(out) as Interrupted);
        } catch {
          fail(new Error(`the harness exited ${status} and said: ${out}`));
        }
      });
    });
  });
}

describe.skipIf(!available && !mustRun)('Ctrl-C during a live tab', () => {
  it('should have a bun that can open a pty', () => {
    expect(available, 'no bun here, so a pty cannot be opened and Ctrl-C cannot be typed').toBe(
      true
    );
  });

  describe.skipIf(!whichSync('bash'))('in bash', () => {
    it('should give the prompt back at once and end the app with it', async () => {
      if (!available) {
        return;
      }
      const ran = await interrupt('bash');

      // the watchdog's bound is three seconds, so anything well under it is the
      // interrupt and not the clock; an app left to the watchdog is still there
      expect(ran.back).toBe(true);
      // the two seconds are under the watchdog's three, which is what an app left to it
      // reads. Measured (SIG-1144) at a load average of 40: 10 to 11 ms in bash and 43 to
      // 55 in zsh, so a stall of nearly two seconds is what it would take to fail this
      expect(ran.backMs).toBeLessThan(2000);
      expect(ran.appGone).toBe(true);
    }, 100_000);

    it('should end the app when the Ctrl-C lands before its pid is saved', async () => {
      if (!available) {
        return;
      }
      const ran = await interrupt('bash', holdTheGap);

      expect(ran.back).toBe(true);
      expect(ran.backMs).toBeLessThan(2000);
      expect(ran.appGone).toBe(true);
    }, 100_000);
  });

  describe.skipIf(!whichSync('zsh'))('in zsh', () => {
    it('should give the prompt back at once and end the app with it', async () => {
      if (!available) {
        return;
      }
      const ran = await interrupt('zsh');

      expect(ran.back).toBe(true);
      expect(ran.backMs).toBeLessThan(2000);
      expect(ran.appGone).toBe(true);
    }, 100_000);

    it('should end the app when the Ctrl-C lands before its pid is saved', async () => {
      if (!available) {
        return;
      }
      const ran = await interrupt('zsh', holdTheGap);

      expect(ran.back).toBe(true);
      expect(ran.backMs).toBeLessThan(2000);
      expect(ran.appGone).toBe(true);
    }, 100_000);
  });
});
