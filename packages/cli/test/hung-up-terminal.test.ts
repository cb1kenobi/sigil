import { whichSync } from '@ttylabs/sigil/which';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A terminal that hangs up under a running app does not crash it (SIG-538).
 *
 * An ssh connection drops or a window is closed, and the next write to the pty
 * fails `EIO` -- which `isStreamGone()` did not list, so `main()`'s guard threw it
 * from the stream's `error` listener and a command that was only printing died
 * with `Error: write EIO` and exit 1. Measured on a real pty rather than read off
 * the code: `main()` before the change exited 1 with that stack, and with no guard
 * at all (what `main` had before SIG-538) it was the same unhandled `error` event.
 *
 * `EIO` counts as the reader leaving **only for a TTY**. For a file it is the disk
 * failing, and swallowing it would exit 0 over a cut-off file, so that stays a
 * fault; `packages/sigil/test/output.test.ts` holds that half, because a file
 * cannot be made to fail `EIO` on request.
 *
 * A real pty needs `openpty(3)`, which node has no way to ask for and this
 * repository takes no dependency to get (see "`runOnTerminal()` spawns the real
 * program" in `packages/sigil/src/testing/AGENTS.md`). Bun's `Bun.spawn({ terminal })`
 * is what opens one, so the test spawns `bun` on `fixtures/hang-up.mjs`, which
 * starts the app on a pty, closes the pty under it and reports back as JSON. That
 * is Python's `os.openpty()` before SIG-858, which the repository no longer holds
 * anywhere. The test is skipped where there is no `bun` and on Windows, which has
 * no pty of this kind.
 */

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, 'fixtures', 'main-output', 'app.mjs');
const harness = join(here, 'fixtures', 'hang-up.mjs');

/** The `bun` the harness runs under, if there is one and a pty can exist here at all. */
const bun = process.platform === 'win32' ? undefined : whichSync('bun');

/**
 * Runs the harness and resolves with the app's exit code and what it wrote to
 * stderr. The harness runs `node app ticks` with its stdout on a pty, closes the
 * pty once the app has said it is running, and collects how it ended.
 */
function hangUp(args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((settle, fail) => {
    const child = spawn(bun!, [harness, process.execPath, app, ...args], {
      env: { ...process.env, NODE_NO_WARNINGS: '1' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let out = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      fail(new Error('the app did not finish within 30s'));
    }, 30_000);

    child.stdout.on('data', (chunk: Buffer) => void (out += chunk.toString()));
    child.on('error', (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      try {
        settle(JSON.parse(out) as { code: number; stderr: string });
      } catch {
        fail(new Error(`the harness exited ${status} and said: ${out}`));
      }
    });
  });
}

/**
 * Whether the test runs. Windows has no pty of this kind and is skipped. Anywhere
 * else a machine with no `bun` is skipped too -- except on CI, where the only
 * end-to-end proof of this going quiet is a test that fails rather than one that
 * is not there.
 */
const available = bun !== undefined;
const mustRun = process.platform !== 'win32' && process.env.CI !== undefined;

describe.skipIf(!available && !mustRun)('an app whose terminal hung up under it', () => {
  it('should have a bun that can open a pty', () => {
    expect(
      available,
      'no bun here, so a pty cannot be opened and the hang-up cannot be tested'
    ).toBe(true);
  });

  it('should finish and exit 0 rather than die with write EIO', async () => {
    if (!available) {
      return;
    }
    const ran = await hangUp(['ticks']);

    // proof it was a terminal, that the app was still there to say so, and that
    // a write really did fail under it -- a harness that stalled past the last
    // tick would otherwise pass having tested nothing
    expect(ran.stderr).toMatch(/finished isTTY=true failedWrites=[1-9]/);
    expect(ran.stderr).not.toMatch(/EIO|Unhandled 'error' event/);
    expect(ran.stderr).not.toMatch(/\n\s+at /);
    expect(ran.code).toBe(0);
  }, 40_000);
});
