import { Session } from '../src/drive/session.ts';
import type { PtyExit } from '@ttylabs/pty';
import { describe, expect, it, vi } from 'vitest';

/**
 * `app_start` answers the program's pid, and on Windows node-pty learns it only
 * once the program has started, after `spawn()` has returned: the answer said
 * `pid 0` there (SIG-1289's measurement). The wait is `@ttylabs/pty`'s (SIG-1296),
 * and its own tests cover it; this is that `Session.start()` takes it, with a pty
 * whose `started` comes late, so the macOS and Linux runs -- where the pid is the
 * spawn's -- see it too. `drive.test.ts` asks the real thing on every platform.
 */

const late = vi.hoisted(() => ({
  named: undefined as undefined | ((pid: number | undefined) => void),
  pid: undefined as number | undefined,
}));

vi.mock('@ttylabs/pty', () => ({
  spawnInEmulator: () => ({
    exited: new Promise<PtyExit>(() => {}),
    kill: () => {},
    pty: {
      get pid(): number | undefined {
        return late.pid;
      },
      started: new Promise<number | undefined>((resolve) => {
        late.named = (pid) => {
          late.pid = pid;
          resolve(pid);
        };
      }),
    },
    resize: () => {},
    write: () => {},
  }),
}));

describe('Session.start()', () => {
  it('should wait for the pty to name the pid before it answers', async () => {
    const started = Session.start('s1', { command: 'node' });
    let answered = false;
    void started.then(() => {
      answered = true;
    });
    await new Promise((settle) => setTimeout(settle, 50));
    expect(answered).toBe(false);
    late.named?.(4242);
    expect((await started).pid).toBe(4242);
  });
});
