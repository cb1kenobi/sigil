import { measureInProcess } from './bench.mjs';
import { describe, expect, it } from 'vitest';

const quick = { rounds: 2, timeMs: 20, warmupMs: 0 };

describe('measureInProcess', () => {
  it('should time every contender, sync or async, in every round', async () => {
    let sync = 0;
    let async = 0;
    const [a, b] = await measureInProcess({
      contenders: [
        { name: 'sync', run: () => void sync++ },
        { name: 'async', run: async () => void async++ },
      ],
      ...quick,
    });

    expect(a.name).toBe('sync');
    expect(b.name).toBe('async');
    expect(a.rounds).toHaveLength(2);
    expect(b.rounds).toHaveLength(2);
    // the warmup and the timed rounds both called each function, so it ran at
    // least as often as it was sampled
    expect(sync).toBeGreaterThanOrEqual(a.timing.n);
    expect(async).toBeGreaterThanOrEqual(b.timing.n);
    expect(a.timing.n).toBeGreaterThan(0);
  });

  it('should tell a function that is slower from one that is not', async () => {
    const [fast, slow] = await measureInProcess({
      contenders: [
        { name: 'fast', run: () => {} },
        {
          name: 'slow',
          run: () => {
            const end = performance.now() + 0.05;
            while (performance.now() < end) {
              // 50 microseconds of nothing
            }
          },
        },
      ],
      ...quick,
    });

    expect(slow.timing.median).toBeGreaterThan(fast.timing.median * 5);
  });

  it('should give a slow function the same time as a fast one, and not a count of iterations', async () => {
    // tinybench keeps running until its time budget *and* 64 iterations are both met,
    // so a 10 ms function with a 100 ms budget ran 64 times (640 ms) where the fast
    // function ran for 100
    const [, slow] = await measureInProcess({
      contenders: [
        { name: 'fast', run: () => {} },
        {
          name: 'slow',
          run: () => {
            const end = performance.now() + 10;
            while (performance.now() < end) {
              // 10 ms of nothing
            }
          },
        },
      ],
      rounds: 1,
      timeMs: 100,
      warmupMs: 0,
    });

    expect(slow.timing.n).toBeLessThan(20);
  });

  it('should fail with what a contender threw', async () => {
    await expect(
      measureInProcess({
        contenders: [
          { name: 'ok', run: () => {} },
          {
            name: 'boom',
            run: () => {
              throw new Error('the real reason');
            },
          },
        ],
        ...quick,
      })
    ).rejects.toThrow('the real reason');
  });

  it('should refuse a round count that is not one', async () => {
    await expect(
      measureInProcess({
        contenders: [
          { name: 'a', run: () => {} },
          { name: 'b', run: () => {} },
        ],
        ...quick,
        rounds: 0,
      })
    ).rejects.toThrow('rounds must be');
  });

  it('should time nothing when the contenders disagree', async () => {
    let ran = 0;

    await expect(
      measureInProcess({
        contenders: [
          { name: 'a', run: () => void ran++ },
          { name: 'b', run: () => void ran++ },
        ],
        verify: () => {
          throw new Error('a and b disagree');
        },
        ...quick,
      })
    ).rejects.toThrow('a and b disagree');
    expect(ran).toBe(0);
  });

  it('should refuse a comparison of one, and two contenders with one name', async () => {
    await expect(
      measureInProcess({ contenders: [{ name: 'a', run: () => {} }], ...quick })
    ).rejects.toThrow('at least two');
    await expect(
      measureInProcess({
        contenders: [
          { name: 'a', run: () => {} },
          { name: 'a', run: () => {} },
        ],
        ...quick,
      })
    ).rejects.toThrow('its own name');
  });
});
