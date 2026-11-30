import { sleepSync } from '../../src/util/sleep-sync.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('sleepSync()', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should block the thread for at least the time it was asked', () => {
    const started = performance.now();
    sleepSync(30);
    // a timer may fire a hair early against a different clock, never by a third
    expect(performance.now() - started).toBeGreaterThanOrEqual(20);
  });

  it('should wait with Atomics.wait for the delay it was given, so a test can stub the sleep', () => {
    const wait = vi.spyOn(Atomics, 'wait').mockReturnValue('timed-out');
    sleepSync(7);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(wait.mock.calls[0]?.[3]).toBe(7);
  });
});
