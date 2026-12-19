import { Session } from '../src/drive/session.ts';
import type { PtyExit } from '@ttylabs/pty';
import { describe, expect, it, vi } from 'vitest';

/**
 * `app_start` answers the program's pid, and on Windows node-pty learns it only
 * once the program has started, after `spawn()` has returned: the answer said
 * `pid 0` there (SIG-1289's measurement). `Session.start()` waits for it.
 * `drive.test.ts` asks the real thing on every platform; this is the wait on its
 * own, with a pty whose pid comes late, so the macOS and Linux runs -- where the
 * pid is the spawn's -- see it too.
 */

const late = vi.hoisted(() => ({
  exit: undefined as undefined | ((exit: PtyExit) => void),
  pidAt: 0,
}));

vi.mock('@ttylabs/pty', () => ({
  spawnInEmulator: () => ({
    exited: new Promise<PtyExit>((resolve) => {
      late.exit = resolve;
    }),
    kill: () => {},
    pty: {
      get pid(): number {
        return Date.now() >= late.pidAt ? 4242 : 0;
      },
    },
    resize: () => {},
    write: () => {},
  }),
}));

describe('Session.start()', () => {
  it('should wait for a pid that the pty names after the spawn', async () => {
    late.pidAt = Date.now() + 100;
    const session = await Session.start('s1', { command: 'node' });
    expect(session.pid).toBe(4242);
    expect(Date.now()).toBeGreaterThanOrEqual(late.pidAt);
  });

  it('should stop waiting for a pid once the program has ended', async () => {
    late.pidAt = Number.POSITIVE_INFINITY;
    const started = Session.start('s2', { command: 'node' });
    await new Promise((settle) => setTimeout(settle, 50));
    late.exit?.({ code: 1, signal: null });
    const ended = Date.now();
    const session = await started;
    // and not at the bound, which is seconds away
    expect(Date.now() - ended).toBeLessThan(1000);
    expect(session.pid).toBe(0);
    expect(session.exit).toStrictEqual({ code: 1, signal: null });
  });
});
