/**
 * How much more a read of a large text costs than a read of a small one, which is
 * what a linear-time check asks and a deadline cannot (SIG-429): coverage and a
 * slow runner scale both sides of a ratio alike, and no deadline separates two
 * ranges that overlap. One definition, for every parser and lexer whose tests
 * read a pathological input at two sizes (SIG-649): `highlight.test.ts` and
 * `markdown-malformed.test.ts` each had their own, and the one that had not been
 * through SIG-627 and SIG-640 timed out on a macOS runner.
 *
 * Eight things make it stable, each one a failure measured on a loaded machine.
 *
 * - **CPU time rather than wall time** where the platform can say it (SIG-627). A
 *   wall-clock best of seven survives a stall that lands on some of the runs and
 *   not a machine that is oversubscribed for the whole test: a macOS runner read
 *   a linear diff at 39.3 against a bound of 24, and a laptop at a load average
 *   of 140 failed a different shape in five of eight runs of one file, each of
 *   them linear. Being descheduled costs a measurement its wait however long it
 *   was, and the small side is a tenth of a millisecond, which fits between two
 *   preemptions where a large one does not, so load inflates the larger read
 *   alone. `process.threadCpuUsage()` is this thread's time on a CPU, which a wait
 *   is not part of. Where it is billed in scheduler ticks -- Windows' fifteen
 *   milliseconds a step, and the Linux CI runners' one -- it is too coarse to tell
 *   sixty-four from eight on the smallest shapes, so those keep the wall clock,
 *   found out by asking the clock rather than the platform. A tick of a millisecond
 *   is looked at again, which is the fifth of these.
 * - **A span rather than a floor** (SIG-640). The small side is read, over and
 *   over, until it fills {@link SPAN} of the clock, and the large side as often as
 *   makes the same work, so what is compared is the cost of one read of each. A
 *   floor of two milliseconds on both sides stood in for a small read under about
 *   0.75 ms, and a large one that grew by up to twice the allowed ratio passed.
 * - **Best of seven, the sides taking turns**, so that a collection or a busy
 *   core costs one sample of one side rather than every sample of it.
 * - **More samples where the ratio is over what the caller will accept**
 *   (SIG-681), for the clock that cannot be fixed. On the wall clock a stall costs
 *   a sample its whole wait, and the two sides are not always exposed to it alike.
 *   A sample was the same work on both sides, except where a small read filled the
 *   span in fewer reads than the factor and the large side's count was rounded up
 *   to one: then a sample of the large side was a whole read of eight times the
 *   text, several milliseconds, cut by the scheduler's slice on a runner with more
 *   work than cores, against a small one of a few tenths that fits between two
 *   preemptions. `](` repeated was that case, with one read on each side, until the
 *   small side was given at least the factor's reads (SIG-1251, below). A best of
 *   seven does not help when all seven of the large side are cut, and `](`
 *   repeated read 25.07 against 24 on an Ubuntu job whose file took 11.9 s where
 *   it takes 0.7 s idle. But a stall only ever adds: noise puts time into a sample
 *   and takes none out, so the best of more samples is nearer what a read costs
 *   and never further from it. A caller that says which ratio it will take, as
 *   `limit`, therefore has the sampling go on past seven runs while the best is not
 *   under it, for {@link EXTRA_MS}. A read that really grows does not come down by
 *   being read more -- its best is its cost -- so a quadratic is still sixty-four
 *   and spends the whole budget saying so, where a linear one on a quiet machine
 *   is under the limit at seven and spends nothing.
 * - **A second look on the CPU clock, over a span it can be read over, where that
 *   clock bills in ticks** (SIG-1140). More samples do not help when every one of
 *   them is cut, which is what the self-hosted Linux runners did to the highlighter's
 *   checks: three runners on a machine of 24 cores, a load average of 17 to 38, a
 *   CPU clock that moves a millisecond at a step (`cpuStep()` read 0.95 to 1.0
 *   there, and `/proc/thread-self/schedstat` 0.94 to 0.97, so that is not a finer
 *   clock to be had), and so the wall clock. One shape's large side read, in wall
 *   milliseconds, 29.7, 52.1, 51.9, 60.8, 56.9, 103.9 and 31.0 for reads whose
 *   thread time was 12.8, 13.4, 13.0, 14.1, 12.4, 15.6 and 10.6 -- a read waits two
 *   to seven times what it costs -- while the small side's samples were as long as
 *   their thread time, which a span of three milliseconds fits between two
 *   preemptions. It read 27.47 against 24 and passed on a rerun. A millisecond is a
 *   fine clock over ten of them, though: `ticks` is the smaller of this thread's
 *   time and the wall clock, over {@link TICKED_SPAN}, where a reading that is a
 *   step stale is a tenth of what it measures, and it read 9.88 for that shape. It
 *   is a look taken when the wall clock's answer is over `limit`, after seven runs
 *   of it and not two seconds more, so a read that passes on the wall clock costs
 *   what it did and a quadratic is still sixty-four on both. A clock that bills in
 *   more than {@link TICK} milliseconds, which is Windows', is not one a span of ten
 *   can be read over, and keeps the wall clock alone.
 * - **A count sized after a warm-up read, and sized again by a batch that does not
 *   fill the span** (SIG-727). The count was decided once, by the first batch,
 *   which is the code's first run and so a cold one: on a Linux job one cold read of
 *   a fast shape filled the span, the count stayed at one, and a warm read of it
 *   was under what the clock can tell from none -- `the clock read nothing over 1
 *   reads`, from the harness and not the parser. The read is made once, unmeasured,
 *   before the count is sized. And a measured batch that comes in under a quarter of
 *   the span -- noise only adds, so that is a count sized on a cost the reads no
 *   longer have -- sizes it again, the way it was sized the first time, and starts
 *   the samples over: a best that holds a zero is zero for every run after it, and a
 *   batch of one or two clock steps is not a span. A clock that never moves still
 *   ends at {@link MOST_READS} and says so.
 * - **A cap a fast read can fill the span under** (SIG-1175). The count stops at
 *   {@link MOST_READS}, and a batch that reaches it without filling the span is
 *   the cap's ratio rather than the clock's. Comparing two template-hole stacks
 *   costs about 0.01 µs, and 4096 of those are a few hundredths of a millisecond,
 *   so on a tick clock that ratio was the cap's. The read repeats the comparison
 *   and one read is then about 1 µs, which fills the span. An unclosed comment
 *   of 32 KB is about 1.3 µs. 4096 of those are about 5 ms, short of the 10 ms
 *   second look, and SIG-1145's diagnostic -- the same sizing, at a cap of 4096 --
 *   read that shape from 6.5 to 63 against a limit of 24 (run 49090516064). The
 *   count is sized so a read of about 0.05 µs fills {@link TICKED_SPAN} with room. A
 *   tick-clock look that reaches the cap with the clock having moved, under a quarter
 *   of the span where the sizing would have kept doubling, is refused. A batch the
 *   clock read as nothing keeps the wall ratio, and a fine clock's short batch is
 *   still a measurement.
 * - **A sample that is the same work on both sides** (SIG-1251). A read of the small
 *   side that fills the span in fewer reads than the factor leaves the large side's
 *   count rounded up to one, so a sample of the large side was `factor` times as long as
 *   a sample of the small one, which is the case SIG-681 found and answered with more
 *   samples. More samples do not help on a runner with more work than cores, where a
 *   sample is cut by the scheduler's slice: one shorter than the slice fits between two
 *   cuts and one longer cannot, so the best of the large side is cut however many are
 *   taken and the best of the small side is not. `> a` repeated read 26.64 and `- a`
 *   repeated 25.84 against 24 on GitHub's Windows runners, each after the whole of its
 *   two extra seconds, where a small read is 4.3 ms and a large one 34. The small side
 *   is therefore read {@link smallReadsFor} reads to a sample, never fewer than the factor,
 *   and both sides are cut alike.
 */

/** Milliseconds this thread has spent running, in the units the CPU clock keeps. */
const cpu = (): number => {
  const { system, user } = process.threadCpuUsage();
  return (system + user) / 1000;
};

/**
 * The average step the CPU clock takes, in milliseconds, found by spinning on it
 * until it has moved fifty times or forty milliseconds have gone, and dividing what
 * it advanced by how often it moved. A clock that never moved has no step to speak
 * of. Asked of the clock rather than of the platform (SIG-649):
 * `process.threadCpuUsage()` is microseconds on macOS and bills in scheduler ticks
 * on the Linux CI runners. That was four milliseconds a step when this was written,
 * and the hosted ones read a millisecond now (see {@link TICK}). At four, a small read
 * of 256 repeats came back as nothing at all -- `the clock read nothing over 256
 * reads` on three Ubuntu jobs of one run -- since a span of three milliseconds was
 * less than one step of it. Windows is the same story in a coarser tick, which is why it
 * used to be named here; asking covers it and whatever comes after it.
 *
 * An average and not the smallest step, because a clock that also moves a little
 * between its ticks -- a context switch bills the thread the moment it happens --
 * has one short step, and reading that as the clock's grain would pick a clock that
 * reads zero over most spans. What the average says is how far the clock gets in
 * the time it takes to move, which is what a span has to be more than.
 */
function cpuStep(): number {
  const first = cpu();
  let last = first;
  let moves = 0;
  for (const end = performance.now() + 40; moves < 50 && performance.now() < end;) {
    const at = cpu();
    if (at !== last) {
      last = at;
      moves++;
    }
  }
  return moves === 0 ? Infinity : (last - first) / moves;
}

/**
 * The finest step a clock may take and still be read over a span: a tenth of a
 * millisecond, ten times under the smallest span asked for here.
 */
const FINEST = 0.1;

/**
 * The coarsest step a CPU clock may take and still be read over a span of
 * {@link TICKED_SPAN} (SIG-1140): a scheduler tick of a millisecond is a tenth of
 * it, and the four of a kernel built for a slower tick and the fifteen of Windows
 * are not. Where it is over this the wall clock is all there is. It is asked of
 * `cpuStep()`, which is an average, so a clock of four milliseconds that also moves a
 * little between its ticks reads as two and is taken for the finer one; a second look
 * on it is a few milliseconds out over ten, which cannot turn sixty-four into
 * twenty-four.
 *
 * **GitHub-hosted Ubuntu is under it, and needs nothing wider** (SIG-1145). Its
 * clock was recorded at about four milliseconds a step (SIG-649), which would be
 * over this and on the wall clock alone, so it was measured again by spinning on the
 * clock the way `cpuStep()` does and keeping every step, in a test that printed and
 * was removed. Six spins in each of five jobs -- one run and two reruns of it on
 * 2026-12-13, on four-core machines at a load average of 2 to 4: a Xeon 6973P-C on
 * node 22, an EPYC 9V74 on 24 and 26, an EPYC 9V45 on a rerun of 26. `cpuStep()`
 * read 0.48 to 1.00, and nearly every step was a millisecond, 0.99 to 1.01 (1,090 of 1,295),
 * with short ones between them on the spins that read under 1, which is why an
 * average is asked for and not the smallest step. The longest was 2.5, a pause in
 * the spin and not a coarser tick, and none was near 4. The lowest average, 0.48,
 * is still five times the {@link FINEST} below which the CPU clock would be read over
 * the small span. So the hosted Linux runners bill
 * in the millisecond the self-hosted ones do, are {@link ticked}, and already get
 * the second look.
 *
 * What covering a clock of four would cost was measured on the same jobs, since a
 * step stale is two fifths of ten and the span would have to be forty to make it a
 * tenth. The second look read a quadratic at 62 to 75 over spans of 10, 20 and 40
 * alike, so a wider span does not read it better, and its seven runs took four times
 * as long over forty as over ten (about one second and four, for a read whose small
 * side is a tenth of a millisecond) -- where the refusal itself, which runs to
 * {@link EXTRA_MS}, would go from two seconds to four. A span scaled to the step
 * would charge that to the one runner with such a clock, and there is none to test it
 * on, so a clock that bills in a clean four keeps the wall clock alone, and this is
 * the place to look when one turns up. A clock of four that also moves between its
 * ticks averages low enough to be {@link ticked} already, as the paragraph above says.
 */
const TICK = 2;

const step = typeof process.threadCpuUsage === 'function' ? cpuStep() : Infinity;

/**
 * Whether the CPU clock bills in scheduler ticks, which is the Linux CI runners'
 * (a millisecond a step): too coarse for the small span the wall clock is read
 * over, and fine over a long one (SIG-1140).
 */
const ticked = step > FINEST && step <= TICK;

/**
 * Milliseconds this thread has spent running where the platform can say it finely
 * enough, or on the wall clock where it cannot. The wall clock is what SIG-627
 * replaced, and it is what a tick clock has to go back to for a span of a few
 * milliseconds: a best of seven over a span is still better than a step of several
 * milliseconds. A tick clock is asked again over a longer span when the wall
 * clock's answer is over the limit, which is {@link ticked} and what the
 * second look is for.
 */
export const now: () => number = step <= FINEST ? cpu : () => performance.now();

/**
 * The span a CPU clock that bills in ticks is read over (SIG-1140): ten of a
 * millisecond's steps, so that the one step a reading can be stale by is a tenth
 * of what is measured, in both sides alike. The wall clock is not read over it,
 * because the load it measures is longer than that.
 */
export const TICKED_SPAN = 10;

/**
 * The shortest span a measurement is taken over, in milliseconds. A read of one
 * short line is a few hundredths of one, which is under what a clock can tell
 * from none. A cap on the count keeps a clock that reads zero from asking for
 * ever.
 */
export const SPAN = 3;

/**
 * The most reads of the small side one batch may make (SIG-1175). The batch
 * stops when it fills the span or when it reaches this, and on a clock that
 * bills in ticks a batch that reaches it without filling the span is not a
 * measurement: 4096 of a read under about 2.4 µs never fill the 10 ms second
 * look, so the ratio was how the cap and a tick divide. A template-hole
 * comparison is about 0.01 µs; the read that makes one repeats it until a read
 * is about 1 µs. An unclosed block comment of 32 KB is about 1.3 µs. A read of
 * about 0.05 µs fills {@link TICKED_SPAN} with room at this cap. A read that
 * cannot, and whose clock did move, is refused on that look.
 */
export const MOST_READS = 262144;

/** How many times each side is read, taking turns, the best of which is kept. */
const RUNS = 7;

/**
 * How long, in milliseconds of wall clock from the first run, the sampling may go
 * on past {@link RUNS} while the ratio is not under the caller's `limit`
 * (SIG-681). It is spent only by a ratio that is over: on a quiet machine a linear
 * read is under its limit after seven runs and nothing more is read, and a
 * quadratic spends it before the test fails. Counted from the first run and not
 * from the seventh, so that a read slow enough to have used it up in seven runs
 * is not read an eighth time on top of a failure already on its way to a timeout. A
 * count sized again (SIG-727) before the seventh run starts it over, since what was
 * sampled is gone; after it, it does not, so a late re-size cannot spend the budget
 * again and again.
 */
export const EXTRA_MS = 2000;

/**
 * Whether more samples have nothing to add: the ratio of the two best reads is
 * under `limit`, or the clock read nothing for the small side, which no sample is
 * going to change and which {@link ratioOf} says aloud.
 */
const settled = (bestSmall: number, bestLarge: number, limit: number): boolean =>
  !(bestSmall > 0) || bestLarge < limit * bestSmall;

/**
 * What one measurement is, whichever way it reads: how many reads of the small
 * side fill the span and how many of the large side make the same work. One
 * definition, so that {@link growthOf} and {@link growthOfAsync} cannot come to
 * disagree about either (SIG-657).
 */
const largeReadsFor = (smallReads: number, factor: number): number =>
  Math.max(1, Math.round(smallReads / factor));

/**
 * How many reads of the small side make a sample, given how many filled the span
 * (SIG-1251): never fewer than `factor`, so that a sample of the large side, which
 * is at least one read of `factor` times the text, is no longer than a sample of the
 * small one -- exactly the same work for a factor that is a power of two, which every
 * caller's is. A read that fills the span in fewer than `factor` reads leaves the large
 * side's count rounded up to one, and then a sample of the large side takes
 * `factor` times what a sample of the small side does.
 */
const smallReadsFor = (smallReads: number, factor: number): number => Math.max(smallReads, factor);

/**
 * Whether a measured batch of the small side is too short to be a span and the
 * count can still grow (SIG-727), in which case the count is sized again and what
 * was sampled is thrown away: the best of a side is a minimum, and a zero in it is
 * every later run's answer. The count was sized warm to fill `span`, and noise only
 * adds, so a batch under a quarter of it was sized on a cost the reads no longer
 * have. One definition for both forms, like {@link largeReadsFor}.
 */
const regrow = (elapsed: number, smallReads: number, span: number): boolean =>
  elapsed < span / 4 && smallReads < MOST_READS;

/**
 * Whether the shortest batch hit {@link MOST_READS} under a quarter of the span,
 * and the clock moved (SIG-1175). That is where {@link regrow} would have gone on
 * doubling, so the cap is what stopped it, and the two rules agree: an uncapped
 * batch from a quarter of the span up is a measurement, and so is a capped one.
 * Refusing every capped batch short of the whole span made a read near 0.02 µs
 * pass or throw on the tick's phase, as a 2-tick batch stopped and a 3-tick one
 * grew to the cap. A shortest batch of zero is a clock that read nothing, and the
 * second look keeps the wall ratio. A fine clock is not asked. A short batch there
 * is still a measurement.
 */
const cappedShort = (elapsed: number, reads: number, span: number): boolean =>
  reads >= MOST_READS && elapsed > 0 && elapsed < span / 4;

/** What {@link cappedShort} says, naming the shape. One wording for both forms. */
function tooFast(label: string, span: number): never {
  throw new Error(`${label}: a small read is too fast to fill ${span} ms in ${MOST_READS} reads`);
}

/** The ratio of the two best reads, or the error that says the clock read nothing. */
function ratioOf(bestSmall: number, bestLarge: number, reads: number, label: string): number {
  if (!(bestSmall > 0)) {
    throw new Error(`${label}: the clock read nothing over ${reads} reads`);
  }
  return bestLarge / bestSmall;
}

/**
 * A clock a measurement is taken on: asked to start, it hands back what stops it,
 * which says how many milliseconds have gone. One shape for the two forms of
 * {@link growthOf}, so that a read that is awaited is timed the way one that is
 * not is.
 */
type Clock = () => () => number;

/** {@link now}: this thread's time where that is fine, and the wall clock where it is not. */
const plain: Clock = () => {
  const start = now();
  return () => now() - start;
};

/**
 * The smaller of this thread's time and the wall clock, which is the second look
 * at a read on a clock that bills in ticks (SIG-1140). Time spent waiting for a
 * CPU is in the second and not in the first, and a reading of the first can be a
 * tick stale and so can come out under the real cost by one step, which the wall
 * clock cannot go under: the smaller of the two is the nearer to what the read
 * cost, and neither is ever far above it.
 */
const ticks: Clock = () => {
  const at = cpu();
  const start = performance.now();
  return () => Math.min(performance.now() - start, cpu() - at);
};

/** What a run of samples came to: the best of each side, and how often the small side was read. */
interface Bests {
  bestLarge: number;
  bestSmall: number;
  reads: number;
}

/**
 * How much more `large` costs `read` than `small` does, where `large` is `factor`
 * times the size: linear is `factor` and quadratic its square. `label` names the
 * shape if the clock reads nothing, which is said aloud because a ratio of zero
 * would pass for ever. `span` is how much of the clock the small side is read to
 * fill: the shapes whose small read is already a millisecond of it can ask for
 * less, and the work grows with it on both sides, seven times over. `limit` is the
 * ratio the caller will accept, and it is what the sampling is for: while the
 * ratio is not under it the sides go on being read, up to {@link EXTRA_MS} past
 * the seven runs, because a ratio over it may be a stall and only more samples can
 * say (SIG-681). Without one, seven runs are all there are.
 *
 * Where the CPU clock bills in ticks, the wall clock is read for seven runs and
 * no more, and a ratio over `limit` is looked at again on the CPU clock over
 * {@link TICKED_SPAN} (SIG-1140), whose answer is the one returned.
 *
 * What is read is whatever the two sides are -- a text, a count, a prepared
 * fixture -- and the function only hands it back.
 */
export function growthOf<Input = string>(
  read: (input: Input) => unknown,
  small: Input,
  large: Input,
  factor: number,
  label = '',
  span: number = SPAN,
  limit: number = Infinity
): number {
  const look = (clock: Clock, wide: number, extra: number, refuse = false): Bests => {
    const time = (input: Input, reads: number): number => {
      const stop = clock();
      for (let at = 0; at < reads; at++) {
        read(input);
      }
      return stop();
    };
    // The first read is the code's cold one, and a count sized by it is a count for
    // a cost the later reads do not have (SIG-727), so it is made and not timed.
    read(small);
    let smallReads = 1;
    while (time(small, smallReads) < wide && smallReads < MOST_READS) {
      smallReads *= 2;
    }
    smallReads = smallReadsFor(smallReads, factor);
    let largeReads = largeReadsFor(smallReads, factor);
    let bestSmall = Infinity;
    let bestLarge = Infinity;
    // the shortest of the seven small batches. A zero among them is a clock that
    // read nothing, so one positive sample does not refuse ahead of it (SIG-1175)
    let bestElapsed = Infinity;
    // the budget is counted from the first run, so that a read whose seven runs
    // already took longer than it has no extra ones; a count sized again within the
    // seven starts it over, one sized again after them does not (SIG-727)
    let until = performance.now() + extra;
    for (let run = 1; ; run++) {
      const elapsed = time(small, smallReads);
      if (regrow(elapsed, smallReads, wide)) {
        smallReads *= 2;
        while (time(small, smallReads) < wide && smallReads < MOST_READS) {
          smallReads *= 2;
        }
        smallReads = smallReadsFor(smallReads, factor);
        if (run < RUNS) {
          until = performance.now() + extra;
        }
        largeReads = largeReadsFor(smallReads, factor);
        bestSmall = Infinity;
        bestLarge = Infinity;
        bestElapsed = Infinity;
        run = 0;
        continue;
      }
      bestElapsed = Math.min(bestElapsed, elapsed);
      bestSmall = Math.min(bestSmall, elapsed / smallReads);
      bestLarge = Math.min(bestLarge, time(large, largeReads) / largeReads);
      // judged on the shortest batch, after seven runs and not on the first
      // sample: a zero among them is a clock that read nothing (SIG-1175)
      if (run >= RUNS && refuse && cappedShort(bestElapsed, smallReads, wide)) {
        tooFast(label, wide);
      }
      if (run >= RUNS && (settled(bestSmall, bestLarge, limit) || performance.now() >= until)) {
        return { bestLarge, bestSmall, reads: smallReads };
      }
    }
  };
  let found = look(plain, span, ticked ? 0 : EXTRA_MS);
  if (ticked && !settled(found.bestSmall, found.bestLarge, limit)) {
    const again = look(ticks, Math.max(span, TICKED_SPAN), EXTRA_MS, true);
    // a read too fast for a tick clock to tell from none has no second look to give,
    // and the first one's ratio, which is over the limit, stands
    if (again.bestSmall > 0) {
      found = again;
    }
  }
  return ratioOf(found.bestSmall, found.bestLarge, found.reads, label);
}

/**
 * Whether a read handed back something to wait for. What is not is not awaited
 * (SIG-1432): an `await` of a number is a promise made for every read, and on
 * node 22, where the timeout report's `AsyncLocalStorage` puts a hook on each
 * one, a test that reads to {@link MOST_READS} paid for millions of them.
 */
const thenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as { then?: unknown } | null | undefined)?.then === 'function';

/**
 * {@link growthOf} for a read that is asynchronous, which a prompt opening is
 * (SIG-657): `choice-window.test.ts` timed a `groupMultiselect()` call with
 * `performance.now()`, a floor of two milliseconds on each side and a best of
 * five -- the shape SIG-640 took out of the highlighter. Each promise a read returns
 * is awaited, so what is timed is the whole of it, the work after its first `await` as
 * well as before, and a read that has to clean up after itself does so inside the read.
 * Work a read queues and returns no promise for is not timed.
 *
 * It is the same measurement with the same clock, span and best of seven, taking
 * turns. What differs is what a wait is: on the CPU clock a read that is parked
 * on a timer or a stream costs nothing while it waits, which is the point of that
 * clock, but on the wall clock -- Windows and the Linux CI runners -- every
 * `setImmediate` a read yields to is time on **both** sides. A read should
 * therefore yield as little as it can, and a ratio of two sizes that each wait
 * the same is pulled towards one, which can hide growth and cannot invent it. Where
 * the CPU clock bills in ticks and the wall clock's ratio is over `limit`, the second
 * look is on thread time, so a read that is growth in what it waits for rather
 * than in what it computes is read as the CPU clock reads it, as it is on macOS.
 */
export async function growthOfAsync<Input = string>(
  read: (input: Input) => unknown,
  small: Input,
  large: Input,
  factor: number,
  label = '',
  span: number = SPAN,
  limit: number = Infinity
): Promise<number> {
  const look = async (
    clock: Clock,
    wide: number,
    extra: number,
    refuse = false
  ): Promise<Bests> => {
    const time = async (input: Input, reads: number): Promise<number> => {
      const stop = clock();
      for (let at = 0; at < reads; at++) {
        const result = read(input);
        if (thenable(result)) {
          await result;
        }
      }
      return stop();
    };
    // made and not timed, for the reason {@link growthOf} gives (SIG-727)
    await read(small);
    let smallReads = 1;
    while ((await time(small, smallReads)) < wide && smallReads < MOST_READS) {
      smallReads *= 2;
    }
    smallReads = smallReadsFor(smallReads, factor);
    let largeReads = largeReadsFor(smallReads, factor);
    let bestSmall = Infinity;
    let bestLarge = Infinity;
    // for the reason {@link growthOf} gives (SIG-1175)
    let bestElapsed = Infinity;
    // counted from the first run, and started over by a count sized again within
    // the seven, for the reasons {@link growthOf} gives
    let until = performance.now() + extra;
    for (let run = 1; ; run++) {
      const elapsed = await time(small, smallReads);
      if (regrow(elapsed, smallReads, wide)) {
        smallReads *= 2;
        while ((await time(small, smallReads)) < wide && smallReads < MOST_READS) {
          smallReads *= 2;
        }
        smallReads = smallReadsFor(smallReads, factor);
        if (run < RUNS) {
          until = performance.now() + extra;
        }
        largeReads = largeReadsFor(smallReads, factor);
        bestSmall = Infinity;
        bestLarge = Infinity;
        bestElapsed = Infinity;
        run = 0;
        continue;
      }
      bestElapsed = Math.min(bestElapsed, elapsed);
      bestSmall = Math.min(bestSmall, elapsed / smallReads);
      bestLarge = Math.min(bestLarge, (await time(large, largeReads)) / largeReads);
      // for the reason {@link growthOf} gives (SIG-1175)
      if (run >= RUNS && refuse && cappedShort(bestElapsed, smallReads, wide)) {
        tooFast(label, wide);
      }
      if (run >= RUNS && (settled(bestSmall, bestLarge, limit) || performance.now() >= until)) {
        return { bestLarge, bestSmall, reads: smallReads };
      }
    }
  };
  let found = await look(plain, span, ticked ? 0 : EXTRA_MS);
  if (ticked && !settled(found.bestSmall, found.bestLarge, limit)) {
    const again = await look(ticks, Math.max(span, TICKED_SPAN), EXTRA_MS, true);
    // for the reason {@link growthOf} gives
    if (again.bestSmall > 0) {
      found = again;
    }
  }
  return ratioOf(found.bestSmall, found.bestLarge, found.reads, label);
}
