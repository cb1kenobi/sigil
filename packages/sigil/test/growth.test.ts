import { growthOf, growthOfAsync, MOST_READS, now, SPAN, TICKED_SPAN } from './growth.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The measurement the linear-time checks share, asked what it was written for
 * (SIG-649): a read that is linear in its text comes out near the factor and one
 * that is quadratic near its square, and the clock it reads says something over the
 * smallest span asked of it.
 */
describe('growthOf()', () => {
  const text = (size: number): string => 'a'.repeat(size);
  const linear = (source: string): number => {
    let sum = 0;
    for (let at = 0; at < source.length; at++) {
      sum += source.charCodeAt(at);
    }
    return sum;
  };
  const quadratic = (source: string): number => {
    let sum = 0;
    for (let from = 0; from < source.length; from += 8) {
      for (let at = from; at < source.length; at++) {
        sum += source.charCodeAt(at);
      }
    }
    return sum;
  };

  it('should read a linear walk as the factor and not as its square', () => {
    expect(growthOf(linear, text(4096), text(32768), 8, 'linear')).toBeLessThan(24);
  });

  it('should read a quadratic walk as more than three times the factor', () => {
    // small enough that one read of the small side is well under a span, so the
    // span bounds the work: at 4096 a single small read already filled it on a
    // Windows runner, the large side was then 64 of them, and seven turns of that
    // timed out at ten seconds
    expect(growthOf(quadratic, text(512), text(4096), 8, 'quadratic')).toBeGreaterThan(24);
  });

  const STEP = 50;

  // The module reads its clock at import to decide whether it is fine enough, so the
  // fake moves on every call until it is imported and by hand after. `cost(call,
  // input)` is the microseconds a read takes; `call` counts from zero
  const fakeClock = async (
    cost: (call: number, input: string) => number
  ): Promise<{
    growthOf: typeof growthOf;
    growthOfAsync: typeof growthOfAsync;
    read: (input: string) => number;
    reads: () => number;
  }> => {
    let us = 0;
    let ticking = true;
    let calls = 0;
    vi.spyOn(process, 'threadCpuUsage').mockImplementation(() => {
      if (ticking) {
        us += STEP;
      }
      return { system: 0, user: Math.floor(us / STEP) * STEP };
    });
    vi.resetModules();
    const fake = await import('./growth.js');
    ticking = false;
    return {
      growthOf: fake.growthOf,
      growthOfAsync: fake.growthOfAsync,
      read: (input) => {
        us += cost(calls++, input);
        return input.length;
      },
      reads: () => calls,
    };
  };

  // `]` and `(` repeated read 25.07 against 24 on an Ubuntu job (SIG-681) that took
  // 11.9 s over a file that takes 0.7 s idle: the wall clock was what that runner
  // had, and a long read is cut by the scheduler where a short one is not. The
  // stall is made here by hand, and not waited for (SIG-874): the first read of the
  // large side in each of the first seven runs costs thirty milliseconds, which is
  // what being descheduled costs a sample that long, and the runs after those are
  // clean. It is a fake clock a read advances by what it costs, so that the ratio
  // is the count of reads and the stall and not how fast the machine is: the spin it
  // replaced was thirty milliseconds on the clock being measured, and under a
  // parallel run the small side's own reads were slow too, so the ratio between
  // them came out at 11.9 and 12.2 against 24 with the stall in place
  describe('on a runner that stalls the large side in every one of seven runs', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.resetModules();
    });

    const STALL = 30_000;
    // a linear read: ten microseconds for the small side and eighty for the large
    const walk = (source: string): number => (source.length / 4096) * 10;
    // what a read costs, in microseconds: the walk, and the stall on the first
    // large read of each of the first seven turns of the large side
    const stalling = (small: string): ((call: number, source: string) => number) => {
      let turns = 0;
      let last = '';
      return (_call, source) => {
        const side = source === small ? 'small' : 'large';
        const stall = side === 'large' && last !== 'large' && ++turns <= 7 ? STALL : 0;
        last = side;
        return walk(source) + stall;
      };
    };
    const small = text(4096);
    const large = text(32768);

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read the stall as growth when it has seven runs to say so with',
      async () => {
        // the control: without it, the next test passes for want of a stall
        const clock = await fakeClock(stalling(small));
        expect(clock.growthOf(clock.read, small, large, 8, 'stalled')).toBeGreaterThan(24);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read past the stall once it is asked for a ratio and not given it',
      async () => {
        const clock = await fakeClock(stalling(small));
        expect(clock.growthOf(clock.read, small, large, 8, 'stalled', SPAN, 24)).toBeLessThan(24);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read past the stall of an awaited read the same way',
      async () => {
        const clock = await fakeClock(stalling(small));
        const awaited = async (source: string): Promise<number> => {
          await Promise.resolve();
          return clock.read(source);
        };
        expect(
          await clock.growthOfAsync(awaited, small, large, 8, 'stalled', SPAN, 24)
        ).toBeLessThan(24);
      }
    );

    it('should still read a quadratic walk as growth however long it samples', () => {
      expect(growthOf(quadratic, text(512), text(4096), 8, 'quadratic', SPAN, 24)).toBeGreaterThan(
        24
      );
    }, 60_000);
  });

  // SIG-1251: `> a` repeated read 26.64 against 24 on a Windows job, after the whole of
  // its two extra seconds of samples, and `- a` repeated 25.84 on another. One read of
  // the small side is 4.3 ms there, which fills the span in one read, so the large
  // side's count was rounded up to one too: a sample of the large side was a read of
  // eight times the text, 34 ms, against a sample of the small side of 4. On a runner
  // with more work than cores a sample is cut by the scheduler's slice, and one that
  // is shorter than the slice can fit between two cuts where one that is longer
  // cannot -- so the best of any number of samples of the large side was cut and the
  // best of the small side was not, which is not noise that more samples take out. The
  // scheduler is made here by hand: whenever the work done crosses a multiple of the
  // slice, the sample that did it waits. A sample that is the same work on both sides
  // is cut alike, and the ratio is the walk's
  describe('on a runner that cuts every sample that is longer than a scheduler slice', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.resetModules();
    });

    const SLICE = 15_000;
    const WAIT = 40_000;
    // a linear read: 4.3 milliseconds for the small side and eight times that for the large
    const walk = (source: string): number => (source.length / 4096) * 4300;
    const slicing = (): ((call: number, source: string) => number) => {
      let work = 0;
      return (_call, source) => {
        const cost = walk(source);
        const cuts = Math.floor((work + cost) / SLICE) - Math.floor(work / SLICE);
        work += cost;
        return cost + cuts * WAIT;
      };
    };
    const small = text(4096);
    const large = text(32768);

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read a linear walk as the factor where the large side is cut by every slice it spans',
      async () => {
        const clock = await fakeClock(slicing());
        expect(clock.growthOf(clock.read, small, large, 8, 'sliced', SPAN, 24)).toBeLessThan(24);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read an awaited linear walk as the factor where the large side is cut by every slice it spans',
      async () => {
        const clock = await fakeClock(slicing());
        expect(
          await clock.growthOfAsync(
            async (source) => clock.read(source),
            small,
            large,
            8,
            'sliced',
            SPAN,
            24
          )
        ).toBeLessThan(24);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should still read a quadratic walk as growth under the same scheduler',
      async () => {
        const cut = slicing();
        // eight times what the linear walk costs the large side, which is sixty-four
        const clock = await fakeClock((call, source) =>
          source === small ? cut(call, source) : cut(call, source) * 8
        );
        expect(clock.growthOf(clock.read, small, large, 8, 'sliced', SPAN, 24)).toBeGreaterThan(24);
      },
      60_000
    );
  });

  // the async form is the same measurement over a read that is awaited, which a
  // prompt opening is (SIG-657): it has to wait out what the read waits on and
  // still read the walk's growth, not the wait's
  describe('growthOfAsync()', () => {
    const settle = async (walk: (source: string) => number, source: string): Promise<number> => {
      await Promise.resolve();
      return walk(source);
    };

    it('should read an awaited linear walk as the factor and not as its square', async () => {
      expect(
        await growthOfAsync(
          (source) => settle(linear, source),
          text(4096),
          text(32768),
          8,
          'linear'
        )
      ).toBeLessThan(24);
    });

    it('should read an awaited quadratic walk as more than three times the factor', async () => {
      expect(
        await growthOfAsync(
          (source) => settle(quadratic, source),
          text(256),
          text(2048),
          8,
          'quadratic'
        )
      ).toBeGreaterThan(24);
    });

    it('should wait for a read that finishes after the call returns', async () => {
      // a read that returns at once and does its work later would time as
      // nothing, which is `the clock read nothing`, and not as slow. The work is
      // repeated so that it is most of a read on both sides: one turn of the event
      // loop costs tens of microseconds on a clock that counts waiting, and a
      // quadratic walk of 256 characters is six, which pulled the ratio under 24.
      // Forty repeats and not more: a CI job on node 22 took 4 s over a hundred
      // (SIG-1432)
      const later = (source: string): Promise<void> =>
        new Promise((resolve) => {
          setImmediate(() => {
            for (let again = 0; again < 40; again++) {
              quadratic(source);
            }
            resolve();
          });
        });
      expect(await growthOfAsync(later, text(256), text(2048), 8, 'later')).toBeGreaterThan(24);
    });
  });

  it('should read a clock that moves in steps a span can be read over', () => {
    // a tick clock of four milliseconds reads nothing over a span of three, which
    // was `the clock read nothing over 256 reads` on three Linux jobs
    const start = now();
    const end = performance.now() + 20;
    while (performance.now() < end) {
      // spin
    }
    expect(now() - start).toBeGreaterThan(0);
  });

  // SIG-727: `the clock read nothing over 1 reads`, from a fast shape on an Ubuntu job.
  // The count was sized by the first batch, which is the code's cold run, so one cold
  // read filled the span and the warm reads that were then measured, one at a time,
  // were under what the clock can tell from none. The clock here is a fake one that a
  // read advances by exactly what it costs, in whole steps of fifty microseconds, so
  // that what is asserted is the count and the ratio and nothing about a machine
  describe('on a clock that moves in steps of fifty microseconds', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.resetModules();
    });

    const COLD = 5000;

    // a large read costs eight times a small one, so that the ratio is eight
    const sized = (call: number, input: string, cold: number, warm: number): number =>
      call < cold ? COLD : warm * (input.length === 8 ? 8 : 1);

    // how many slow reads come first, and what a warm read of the small side costs in
    // microseconds. One cold read leaves the count at one; a second is the warm-up's
    // and leaves the sizing batch slow too, so that the measured batch of one read is
    // under a step -- or, at 75 and 95, one step and a ratio of twelve and fifteen
    // where it is eight. The ratio has to be eight whichever of those phases the
    // fifty microsecond steps land a count in, which is why it is a table
    const SHAPES: [number, number][] = [
      [1, 10],
      [2, 10],
      [3, 10],
      [3, 30],
      [2, 75],
      [2, 95],
    ];

    it.skipIf(typeof process.threadCpuUsage !== 'function').each(SHAPES)(
      'should read a ratio of eight after %i slow reads of a read that then costs %i microseconds',
      async (cold, warm) => {
        const clock = await fakeClock((call, input) => sized(call, input, cold, warm));
        const ratio = clock.growthOf(clock.read, 'a', 'a'.repeat(8), 8, 'cold');
        expect(ratio).toBeGreaterThan(7.5);
        expect(ratio).toBeLessThan(8.5);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function').each(SHAPES)(
      'should read an awaited ratio of eight after %i slow reads of a read that then costs %i microseconds',
      async (cold, warm) => {
        const clock = await fakeClock((call, input) => sized(call, input, cold, warm));
        const ratio = await clock.growthOfAsync(
          async (input) => clock.read(input),
          'a',
          'a'.repeat(8),
          8,
          'awaited'
        );
        expect(ratio).toBeGreaterThan(7.5);
        expect(ratio).toBeLessThan(8.5);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should still say the clock read nothing when it never moves',
      async () => {
        const clock = await fakeClock(() => 0);
        const nothing = new RegExp(`stuck: the clock read nothing over ${MOST_READS} reads`);
        expect(() => clock.growthOf(clock.read, 'a', 'a'.repeat(8), 8, 'stuck')).toThrow(nothing);
        expect(clock.reads()).toBeGreaterThan(MOST_READS);
        // handed to the awaited form as it is, and not in an `async` function: see
        // `slow()` below (SIG-1432)
        await expect(
          clock.growthOfAsync(clock.read, 'a', 'a'.repeat(8), 8, 'stuck')
        ).rejects.toThrow(nothing);
      }
    );
  });

  describe('on a platform whose CPU clock bills in ticks', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.resetModules();
    });

    // each is a clock in microseconds, as `threadCpuUsage()` reports, that a span of
    // three milliseconds cannot be read over
    const CLOCKS: [string, (cpu: number) => number][] = [
      // four milliseconds a step, as the Linux CI runners once kept it
      ['four milliseconds a step', (cpu) => Math.floor(cpu / 4000) * 4000],
      // the same, with one short step after each tick, as a clock that is also
      // billed at a context switch would read: the smallest step is 50
      // microseconds and the average is two milliseconds
      [
        'four milliseconds a step, and a short one between',
        (cpu) => Math.floor(cpu / 4000) * 4000 + (cpu % 4000 >= 50 ? 50 : 0),
      ],
    ];

    it.skipIf(typeof process.threadCpuUsage !== 'function').each(CLOCKS)(
      'should fall back to the wall clock rather than read nothing: %s',
      async (_name, tick) => {
        const real = process.threadCpuUsage.bind(process);
        vi.spyOn(process, 'threadCpuUsage').mockImplementation(() => {
          const { system, user } = real();
          return { system: 0, user: tick(system + user) };
        });
        vi.resetModules();
        const ticked = await import('./growth.js');
        // the wall clock moves in fractions of a millisecond; a tick clock reads
        // nothing or a whole step
        const first = ticked.now();
        let second = first;
        for (const end = performance.now() + 5; performance.now() < end && second === first;) {
          second = ticked.now();
        }
        expect(second - first).toBeLessThan(1);
        expect(second - first).toBeGreaterThan(0);
        expect(ticked.growthOf(linear, text(256), text(2048), 8, 'ticks')).toBeLessThan(24);
      }
    );
  });

  // SIG-1140: the highlighter's linear-time checks failed on the self-hosted Linux
  // runners, whose CPU clock bills in steps of about a millisecond. That is too coarse
  // for a span of three milliseconds, so the wall clock was read -- and a runner
  // with more work than cores adds a wait to every sample of a long read and to
  // few of a short one, in all of the seven runs and in the two seconds of extra ones.
  // Both clocks are fake here, and a read advances them by what it costs: the CPU
  // clock in whole steps, as a kernel bills it, and the wall clock by that and by the
  // wait the runner adds, which the CPU clock does not see
  describe('on a clock that bills in steps of a millisecond', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.resetModules();
    });

    /** What a read costs, in microseconds: on a CPU, and waiting for one. */
    interface Cost {
      cpu: number;
      wait: number;
    }

    /** A linear read, ten microseconds for the small side and eighty for the large. */
    const walk = (input: string): number => (input.length / 4096) * 10;
    /** A read whose cost is the square of its length, which is sixty-four times as much at eight. */
    const squared = (input: string): number => (input.length / 4096) ** 2 * 10;
    const WAIT = 30_000;

    /**
     * `growth.ts` is imported over these two clocks. The CPU clock is read in whole
     * steps of `tick` microseconds, which is what `process.threadCpuUsage()` is on
     * the Linux runners, and the wall clock is `performance.now()`. While the module
     * measures its clock at import, every look at either advances both.
     */
    const kernel = async (
      cost: (input: string) => Cost,
      tick = 1000
    ): Promise<{
      cpuReads: () => number;
      growthOf: typeof growthOf;
      growthOfAsync: typeof growthOfAsync;
      read: (input: string) => number;
    }> => {
      let cpuUs = 0;
      let wallUs = 0;
      let measuring = true;
      let cpuReads = 0;
      vi.spyOn(process, 'threadCpuUsage').mockImplementation(() => {
        cpuReads++;
        if (measuring) {
          cpuUs += 50;
          wallUs += 50;
        }
        return { system: 0, user: Math.floor(cpuUs / tick) * tick };
      });
      vi.spyOn(performance, 'now').mockImplementation(() => wallUs / 1000);
      vi.resetModules();
      const fake = await import('./growth.js');
      measuring = false;
      cpuReads = 0;
      return {
        cpuReads: () => cpuReads,
        growthOf: fake.growthOf,
        growthOfAsync: fake.growthOfAsync,
        read: (input) => {
          const spent = cost(input);
          cpuUs += spent.cpu;
          wallUs += spent.cpu + spent.wait;
          return input.length;
        },
      };
    };

    const small = text(4096);
    const large = text(32768);
    const stalled = (input: string): Cost => ({
      cpu: walk(input),
      wait: input === large ? WAIT : 0,
    });

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read a linear walk whose every large sample waits as linear',
      async () => {
        const clock = await kernel(stalled);
        expect(clock.growthOf(clock.read, small, large, 8, 'waits', SPAN, 24)).toBeLessThan(24);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read an awaited linear walk whose every large sample waits as linear',
      async () => {
        const clock = await kernel(stalled);
        const awaited = async (input: string): Promise<number> => clock.read(input);
        expect(await clock.growthOfAsync(awaited, small, large, 8, 'waits', SPAN, 24)).toBeLessThan(
          24
        );
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read the wait as growth where the CPU clock is too coarse to look at again',
      async () => {
        // the control, and the limit of the fix: a step of fifteen milliseconds, which
        // is Windows', is not a clock a span of ten can be read over, so the wall
        // clock is all there is and the wait is read as what the read costs
        const clock = await kernel(stalled, 15_000);
        expect(clock.growthOf(clock.read, small, large, 8, 'waits', SPAN, 24)).toBeGreaterThan(24);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should not look at the CPU clock again for a ratio the wall clock already has under the limit',
      async () => {
        const clock = await kernel((input) => ({ cpu: walk(input), wait: 0 }));
        expect(clock.growthOf(clock.read, small, large, 8, 'quiet', SPAN, 24)).toBeLessThan(24);
        expect(clock.cpuReads()).toBe(0);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read the CPU clock over a span of ten milliseconds for the second look',
      async () => {
        // the small side's longest run of reads in a row is the batches that size the
        // count, doubling, and the first batch measured after them: a span of three
        // milliseconds stops at 512 of these, which is 1,536 in a row, and a span of
        // ten at 1,024, which is 3,071
        let longest = 0;
        let run = 0;
        const clock = await kernel(stalled);
        const counted = (input: string): number => {
          run = input === small ? run + 1 : 0;
          longest = Math.max(longest, run);
          return clock.read(input);
        };
        clock.growthOf(counted, small, large, 8, 'span', SPAN, 24);
        expect(longest).toBeGreaterThan(2000);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should look at the CPU clock after seven runs of the wall clock and not after two seconds of it',
      async () => {
        // the large side waits in each of the first seven runs and not after, which the
        // wall clock would read past if it had the extra sampling a clock without a
        // second look has -- and then the CPU clock would never be asked
        let turns = 0;
        let last = '';
        const clock = await kernel((input) => {
          const side = input === large ? 'large' : 'small';
          const wait = side === 'large' && last !== 'large' && ++turns <= 7 ? WAIT : 0;
          last = side;
          return { cpu: walk(input), wait };
        });
        expect(clock.growthOf(clock.read, small, large, 8, 'early', SPAN, 24)).toBeLessThan(24);
        expect(clock.cpuReads()).toBeGreaterThan(0);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      "should keep the wall clock's ratio for a read too fast for the CPU clock to tell from none",
      async () => {
        // a quadratic so short that the capped batch stays under one step of the
        // CPU clock, so the second look reads nothing and the wall clock's ratio
        // stands. A tenth of a microsecond used to be short enough; the cap now
        // fills ten milliseconds with that, so this walk is a hundred times shorter
        const clock = await kernel((input) => ({ cpu: squared(input) / 10_000, wait: 0 }));
        expect(clock.growthOf(clock.read, small, large, 8, 'fast', SPAN, 24)).toBeGreaterThan(24);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read a quadratic walk as growth however it is waited for',
      async () => {
        const clock = await kernel((input) => ({ cpu: squared(input), wait: 0 }));
        expect(clock.growthOf(clock.read, small, large, 8, 'quadratic', SPAN, 24)).toBeGreaterThan(
          48
        );
        const awaited = async (input: string): Promise<number> => clock.read(input);
        expect(
          await clock.growthOfAsync(awaited, small, large, 8, 'quadratic', SPAN, 24)
        ).toBeGreaterThan(48);
      }
    );

    // The count doubles until the first batch fills the 10 ms second look. At
    // 0.12 µs that batch is 131072 reads, 15.7 ms, so the ratio is the growth.
    // At 4096 the same read is half a millisecond, under one tick, and the
    // second look kept the wall ratio, 250064, which is (0.12 * 64 + 30000) /
    // 0.12. The large side waits on every read, which puts the wall clock over
    // the limit and makes the second look the answer (SIG-1175). 0.12 is a
    // synthetic cost. Comparing two template-hole stacks is about 0.01 µs, and
    // that read repeats the comparison.
    const fraction = (input: string): Cost => ({
      cpu: input === small ? 0.12 : 0.12 * 64,
      wait: input === large ? WAIT : 0,
    });

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read a fraction of a microsecond as its growth and not as the cap',
      async () => {
        const clock = await kernel(fraction);
        const ratio = clock.growthOf(clock.read, small, large, 8, 'fraction', SPAN, 24);
        expect(ratio).toBeGreaterThan(48);
        expect(ratio).toBeLessThan(96);
        const again = await clock.growthOfAsync(clock.read, small, large, 8, 'fraction', SPAN, 24);
        expect(again).toBeGreaterThan(48);
        expect(again).toBeLessThan(96);
      }
    );

    // The two tests below read to the cap, so each read is paid for hundreds of
    // thousands of times over, and on node 22 under coverage a CI job took 32 s
    // over one and more than its 10 s limit over the other (SIG-1432). Two things
    // keep the count down, and neither is what they assert. Every read here also
    // waits, so the wall clock's look fills its span at once and leaves the cap to
    // the second look, which does not count a wait and is the one that answers;
    // and a large read waits a thousand times a small one, so the wall clock's
    // ratio is over the limit, the second look's sampling ends at its seventh run,
    // and a wall ratio that was kept would be outside what is expected. The read
    // is handed to the awaited form as it is, with nothing to await: an `async`
    // function around it is promises for every read, and on node 22 the timeout
    // report puts async hooks on each one
    const slow =
      (cost: (input: string) => number) =>
      (input: string): Cost => ({
        cpu: cost(input),
        wait: input === small ? WAIT : WAIT * 1000,
      });

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should read a capped batch past a quarter of the span as its growth',
      async () => {
        // 0.02 µs: the capped batch is about 5 ms, past the quarter of the 10 ms span
        // where the sizing stops doubling an uncapped batch, so it is a measurement as
        // an uncapped batch of that length is. Refusing it made a read near here pass
        // or throw on the tick's phase
        const clock = await kernel(slow((input) => (input === small ? 0.02 : 0.02 * 64)));
        const ratio = clock.growthOf(clock.read, small, large, 8, 'tiny', SPAN, 24);
        expect(ratio).toBeGreaterThan(48);
        expect(ratio).toBeLessThan(96);
        const again = await clock.growthOfAsync(clock.read, small, large, 8, 'tiny', SPAN, 24);
        expect(again).toBeGreaterThan(48);
        expect(again).toBeLessThan(96);
      }
    );

    it.skipIf(typeof process.threadCpuUsage !== 'function')(
      'should refuse a capped batch of only a tick or two',
      async () => {
        // 0.006 µs: 262144 reads are 1.6 ms, one or two steps of a millisecond
        // clock and under a quarter of the 10 ms span. A batch in that band used
        // to be returned -- a quadratic came back near 96, where the growth is
        // 64 -- because only a batch past a quarter of the span was refused
        const clock = await kernel(slow((input) => (input === small ? 0.006 : 0.006 * 64)));
        const message = new RegExp(
          `short: a small read is too fast to fill ${TICKED_SPAN} ms in ${MOST_READS} reads`
        );
        expect(() => clock.growthOf(clock.read, small, large, 8, 'short', SPAN, 24)).toThrow(
          message
        );
        await expect(
          clock.growthOfAsync(clock.read, small, large, 8, 'short', SPAN, 24)
        ).rejects.toThrow(message);
      }
    );
  });
});
