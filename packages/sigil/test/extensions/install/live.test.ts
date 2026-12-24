import { type Live, track } from '../../../src/extensions/install/live.js';
import { describe, expect, it, vi } from 'vitest';

describe.skipIf(process.platform === 'win32')('the installer and Ctrl-Z', () => {
  // the spinner is on the screen with the cursor hidden between managers too, and only a
  // running manager's group used to be listened for (SIG-1448)
  it('should put the spinner away for a stop while no manager is running', () => {
    const calls: string[] = [];
    const install: Live = {
      end: (signal) => calls.push(signal),
      finish: () => {},
      grouped: false,
      hold: () => calls.push('hold'),
      unhold: () => calls.push('unhold'),
    };
    // recorded and not sent: the process this runs in is the test runner
    const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
    const untrack = track(install);

    try {
      process.emit('SIGTSTP');
      expect(calls).toEqual(['hold']);
      expect(kill.mock.calls).toEqual([[process.pid, 'SIGTSTP']]);

      process.emit('SIGCONT');
      expect(calls).toEqual(['hold', 'unhold']);
    } finally {
      untrack();
      kill.mockRestore();
    }

    expect(process.listenerCount('SIGTSTP')).toBe(0);
    expect(process.listenerCount('SIGCONT')).toBe(0);
  });
});
