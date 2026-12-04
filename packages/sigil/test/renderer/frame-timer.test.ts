import { createFrameTimer, type FrameTimer } from '../../src/renderer/frame-timer.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The frame's one timer on its own: when the next frame is due, and who asked for
 * it sooner.
 *
 * No renderer and no frame -- a function that counts its calls, a flag for
 * liveness and fake timers (SIG-788). The renderer half, where a signal write asks
 * for a frame and a frame handler is told, stays in `renderer.test.ts`, which is
 * the proof the move changed nothing.
 */

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
});

afterEach(() => {
  vi.useRealTimers();
});

interface Built {
  /** The time each frame ran at. */
  ran: { at: number; onTimer: boolean }[];
  live: boolean;
  timer: FrameTimer;
}

/** A timer over a context that records what it was asked. */
function build(frameMs = 30): Built {
  const built = { live: true, ran: [] } as unknown as Built;
  built.timer = createFrameTimer({
    clock: () => Date.now(),
    frameMs,
    live: () => built.live,
    run: (onTimer) => {
      built.ran.push({ at: Date.now(), onTimer });
    },
  });
  return built;
}

describe('asking for a frame', () => {
  it('should run the first one at once, since nothing has run before it', () => {
    const b = build();
    b.timer.request();
    vi.advanceTimersByTime(0);
    expect(b.ran).toEqual([{ at: 1000, onTimer: true }]);
  });

  it('should pace to the frame after the last one, and not run before then', () => {
    const b = build(30);
    b.timer.begin();
    vi.advanceTimersByTime(10);
    b.timer.request();
    vi.advanceTimersByTime(19);
    expect(b.ran, 'ran inside the pacing').toEqual([]);
    vi.advanceTimersByTime(1);
    expect(b.ran).toEqual([{ at: 1030, onTimer: true }]);
  });

  it('should set one timer however many times it is asked', () => {
    const b = build(30);
    b.timer.begin();
    b.timer.request();
    b.timer.request();
    b.timer.request();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(30);
    expect(b.ran).toHaveLength(1);
  });

  it('should wait as long as the animator asked when that is longer than the pacing', () => {
    const b = build(30);
    b.timer.begin();
    b.timer.request(80);
    vi.advanceTimersByTime(79);
    expect(b.ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(b.ran).toEqual([{ at: 1080, onTimer: true }]);
  });

  it('should let a request that wants it sooner replace the one pending', () => {
    const b = build(30);
    b.timer.begin();
    b.timer.request(500);
    // a keystroke must not wait out an animation's deadline
    b.timer.request();
    expect(vi.getTimerCount(), 'the later timer was left standing').toBe(1);
    vi.advanceTimersByTime(30);
    expect(b.ran).toEqual([{ at: 1030, onTimer: true }]);
    vi.advanceTimersByTime(1000);
    expect(b.ran, 'the replaced timer ran as well').toHaveLength(1);
  });

  it('should keep the one pending when the new request is later', () => {
    const b = build(30);
    b.timer.begin();
    b.timer.request();
    b.timer.request(500);
    vi.advanceTimersByTime(30);
    expect(b.ran).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(b.ran, 'a later request set a second timer').toHaveLength(1);
  });

  it('should be askable again once the timer has run, with no begin() in between', () => {
    // the timer's own callback resets the state, because a frame that returned
    // early (re-entered while settling) never calls begin()
    const b = build(30);
    b.timer.request();
    vi.advanceTimersByTime(0);
    expect(b.ran).toHaveLength(1);
    b.timer.request();
    expect(vi.getTimerCount(), 'a fired timer was still counted as pending').toBe(1);
    vi.advanceTimersByTime(30);
    expect(b.ran).toHaveLength(2);
  });

  it('should ask for nothing once the renderer has gone', () => {
    const b = build();
    b.live = false;
    b.timer.request();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('beginning and cancelling', () => {
  it('should treat whatever was pending as the frame that is running now', () => {
    const b = build(30);
    b.timer.request(500);
    b.timer.begin();
    expect(vi.getTimerCount(), 'a frame that has begun left its timer to fire again').toBe(0);
    vi.advanceTimersByTime(1000);
    expect(b.ran).toEqual([]);
  });

  it('should let the next request set a timer after a begin', () => {
    // `scheduled` left standing would make this a no-op, and a mutation made
    // after the frame took its marks would wait for a timer that was consumed
    const b = build(30);
    b.timer.request(500);
    b.timer.begin();
    b.timer.request();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(30);
    expect(b.ran).toHaveLength(1);
  });

  it('should drop the pending timer on cancel, and ask for nothing until asked again', () => {
    const b = build(30);
    b.timer.request();
    b.timer.cancel();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(b.ran).toEqual([]);
    b.timer.request();
    expect(vi.getTimerCount()).toBe(1);
  });

  it('should not mind a cancel with nothing pending', () => {
    const b = build();
    expect(() => b.timer.cancel()).not.toThrow();
  });
});
