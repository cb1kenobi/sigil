import { t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { t as MountOptions } from "./mount-072c793e.mjs";
/**
 * What a bar says about the pace of the work, beside the percentage.
 *
 * Off unless asked for: a bar that has always drawn `label bar 42%` goes on
 * drawing exactly that, and a rate and a time remaining are two more things on a
 * line that is already as wide as a third of the screen.
 */
interface ProgressStatsOptions {
  /** Shows the time remaining beside the percentage. Defaults to false. */
  eta?: boolean;
  /** Reads the clock, in milliseconds. Defaults to `performance.now()`; a test passes its own. */
  now?: () => number;
  /** Shows how fast the work is going, in units a second. Defaults to false. */
  rate?: boolean;
  /** What a unit of work is called, shown after the rate: `files` reads `3.2 files/s`. */
  unit?: string;
  /**
   * The estimator's time constant, in milliseconds. Defaults to 5000.
   *
   * How long the estimate takes to forget how fast the work *was* going: a
   * longer window gives a steadier number and is slower to follow a change in
   * pace.
   */
  window?: number;
}
interface ProgressOptions extends MountOptions, ProgressStatsOptions {
  /**
   * The character drawn for the part still to do. Defaults to a light block. One
   * holding a control character is refused with a `TypeError`.
   */
  empty?: string;
  /**
   * The character drawn for the part done. Defaults to a full block. One holding a
   * control character is refused with a `TypeError`.
   */
  filled?: string;
  /** A label shown before the bar. */
  text?: string;
  /** How wide the bar itself is. Defaults to a third of the terminal, 10-40. */
  barWidth?: number;
  /**
   * How often a plain log line is written when there is no terminal, in percent.
   * Defaults to 10. A whole number of percent: a fraction is rounded, and below 1
   * is every percent.
   */
  step?: number;
  /** How many units of work there are. Defaults to 100. */
  total?: number;
}
interface Progress {
  /** How far along, between 0 and `total`. Assigning redraws. */
  current: number;
  /** Stops, leaving the bar on screen. */
  done(text?: string): void;
  /** Moves forward by `delta`, one by default. */
  tick(delta?: number): void;
  /** Stops and erases, leaving nothing behind. */
  stop(): void;
  /** The label. Assigning redraws. */
  text: string;
  /** How much work there is. Assigning redraws. */
  total: number;
  /** Writes a line that stays, above the bar. */
  write(text: string): void;
}
/**
 * Renders the bar itself.
 *
 * A cell is filled once the ratio has reached it, so the bar is full only at
 * `1` and a cell's worth of work short of it draws nothing in that cell.
 *
 * @param ratio - How far along, 0 to 1.
 * @param width - How many columns the bar occupies.
 * @param filled - The character for the part done.
 * @param empty - The character for the part left.
 * @returns The bar.
 * @throws If either character holds a control character.
 */
declare function renderBar(ratio: number, width: number, filled: string, empty: string): string;
/**
 * The step a bar's plain form moves in: a whole number of percent, at least 1,
 * and 10 when what was given is not a positive, finite number.
 *
 * Whole because the percentage is, so a step of `0.3` -- which wrote `49.8%` --
 * is every percent, and `7.5` is `8`. Finite because `Math.floor(whole /
 * Infinity) * Infinity` is `0 * Infinity`, which is `NaN%`.
 *
 * @param step - The step asked for.
 * @returns The step to use.
 */
declare function progressStep(step: number | undefined): number;
/**
 * The whole percentage a bar shows: rounded down to `step`, except that a bar
 * that finished says `100` whatever `step` divides into.
 *
 * One answer for the single bar, the group's rows and a `progressView()` over a
 * state somebody built by hand. A ratio that is not finite is `0`, which is the
 * bar's own reading in `renderBar()`, and the step goes through
 * `progressStep()`, so neither can come out as `NaN%`. Stepping alone left
 * `step: 30` ending its log at 90%, and a bar whose last word is 90% is one the
 * reader cannot tell from a build that stopped there.
 *
 * @param ratio - How far along, 0 to 1.
 * @param step - What to round down to, in percent: `1` for every percent.
 * @returns The percentage, 0 to 100.
 */
declare function progressPercent(ratio: number, step: number): number;
/** What a progress bar's tree is driven by, and what the facade writes to. */
interface ProgressState {
  /** How far along. */
  readonly current: State<number>;
  /**
   * The rate and the time remaining, already worded; empty when there is
   * nothing to say. Written by `trackProgress()` and absent on a state somebody
   * built by hand, which draws without it.
   */
  readonly detail?: State<string>;
  /** The label. */
  readonly label: State<string>;
  /** How much work there is. */
  readonly total: State<number>;
}
/**
 * How far along a bar's state is, 0 to 1 when it was kept by a facade: the
 * value over the total, and `0` where there is no positive total to divide by.
 * What the bar and the percentage are both drawn from, in the single bar and in
 * a group's plain line alike.
 *
 * @param state - The state.
 * @returns The ratio.
 */
declare function progressRatio(state: ProgressState): number;
/**
 * Builds the state a progress bar's tree reads.
 *
 * @param label - The label.
 * @param total - How much work there is.
 * @returns The signals.
 */
declare function progressState(label?: string, total?: number): ProgressState;
interface ProgressViewOptions {
  /** How wide the bar is, in columns. */
  barWidth: () => number;
  /**
   * How the row lines up with others beside it, for a bar that is one of several.
   *
   * With it, the label is at least as wide as `label()` says and the percentage
   * has a column of its own, so a group of rows reads as a table; without it
   * each row is as wide as what it says, which is what one bar wants.
   */
  columns?: {
    label: () => number;
  };
  /** The character for the part left. */
  empty: string;
  /** The character for the part done. */
  filled: string;
  /**
   * Whether there is a terminal to draw a bar on.
   *
   * There is no bar in a log file. A bar redrawn a thousand times is a thousand
   * lines of nothing anybody will read, and the percentage is the whole of what
   * it was saying -- so the plain form is the label and a percentage rounded
   * down to `step`, which is what makes consecutive frames identical and lets
   * the backend write one line per change rather than one per tick.
   */
  live: boolean;
  /** How often the plain form changes, in percent. */
  step: number;
}
/**
 * The progress bar, as an element tree.
 *
 * @param state - What it reads.
 * @param opts - How the bar is drawn.
 * @returns The tree.
 */
declare function progressView(state: ProgressState, opts: ProgressViewOptions): Element;
/**
 * How wide a bar is when nobody said: a third of the screen, 10 to 40.
 *
 * A third so the label and the percentage have room, and bounded so it is
 * neither a stub on a narrow terminal nor absurd on a wide one. One function
 * because a group of bars and a single bar are the same bar.
 *
 * @param asked - The width the caller asked for, if any.
 * @param terminal - What the default is a third of.
 * @returns Columns.
 */
declare function resolveBarWidth(asked: number | undefined, terminal: Terminal): number;
interface RateEstimatorOptions {
  /** Reads the clock, in milliseconds. Defaults to `performance.now()`. */
  now?: () => number;
  /** The time constant, in milliseconds. Defaults to 5000. */
  window?: number;
}
/** How fast work is going, and so how long is left. */
interface RateEstimator {
  /**
   * How long the rest will take at the current pace, in seconds.
   *
   * @param remaining - Units of work left.
   * @param at - When to ask, in the clock's terms. Defaults to now.
   * @returns Seconds, `0` where nothing is left, or `undefined` while there is
   *   no pace to go on.
   */
  eta(remaining: number, at?: number): number | undefined;
  /**
   * How fast the work is going, in units a second.
   *
   * Decays towards zero while nothing is reported, so a stalled job's estimate
   * lengthens on its own rather than staying at the last good number.
   *
   * @param at - When to ask. Defaults to now.
   * @returns Units a second, or `undefined` before there is anything to go on.
   */
  rate(at?: number): number | undefined;
  /**
   * Starts again from a value, forgetting the pace so far.
   *
   * @param value - Where the work now stands. Defaults to 0.
   */
  reset(value?: number): void;
  /**
   * Reports how far along the work is.
   *
   * @param value - Units done so far. A value lower than the last one starts again.
   * @param at - When it was true. Defaults to now.
   */
  update(value: number, at?: number): void;
}
/**
 * An estimator of rate and time remaining that does not jump.
 *
 * An exponentially weighted moving average of the pace, with a **time**
 * constant rather than a sample count: each sample is weighted by how long it
 * covers, so a loop that reports every millisecond and one that reports every
 * second settle on the same number, and a burst of ticks does not outvote the
 * seconds before it. The first sample is the pace so far, which is the honest
 * answer when it is all there is.
 *
 * @param opts - The clock and the time constant.
 * @returns The estimator.
 */
declare function createRateEstimator(opts?: RateEstimatorOptions): RateEstimator;
/**
 * A duration, as a person reads one: `42s`, `3m 05s`, `2h 10m`.
 *
 * Through the catalog, so a locale can word the units. Whole units only: a time
 * remaining is an estimate and a decimal on it is false precision.
 *
 * @param seconds - How long.
 * @returns The text.
 */
declare function formatDuration(seconds: number): string;
/**
 * A rate, as `3.2/s` or `120 files/s`.
 *
 * One decimal below ten and whole numbers above, because that is where a
 * decimal stops being information. The separator is a full stop whatever the
 * locale: the number is not formatted through `Intl`, which costs more to load
 * than anything else in here.
 *
 * @param perSecond - Units a second.
 * @param unit - What a unit is called.
 * @returns The text.
 */
declare function formatRate(perSecond: number, unit?: string): string;
/** What `trackProgress()` hands back. */
interface ProgressTracker {
  /** Reports the state as it now stands, and rewrites its `detail`. */
  update(): void;
}
/**
 * Keeps a bar's rate and time remaining up to date.
 *
 * Called by whoever writes `current` or `total`, after they have: the estimator
 * is fed from the state so the two cannot disagree about where the work is, and
 * `detail` is written here rather than computed by the view so that the view is
 * a function of its state alone. Does nothing, and builds nothing, for a bar
 * that asked for neither a rate nor a time.
 *
 * Says nothing once the work is finished: a time remaining of zero is not
 * information, and an average rate on a finished bar is a summary somebody
 * else's `done()` text is better placed to give.
 *
 * @param state - The bar.
 * @param opts - What to say, and the clock.
 * @returns The tracker.
 */
declare function trackProgress(state: ProgressState, opts: ProgressStatsOptions): ProgressTracker;
/**
 * Where a bar's value lands: between nothing and the total, and nothing at all
 * for a value that is not a finite number.
 *
 * `Math.min(total, Math.max(0, NaN))` is `NaN`, and a `NaN` stored as the value
 * is a `NaN%` on screen and in a log -- the bar itself drew empty, because
 * `renderBar()` reads a ratio that is not finite as `0`, and this is that rule
 * one step earlier, so the bar and its percentage cannot disagree. `0` rather
 * than the value before it, because that is the bar's own answer, and because
 * a value that keeps whatever was last there is one a stray `done / total`
 * over a zero total would silently freeze. `Infinity` is not finite either, so
 * it is `0` too rather than the total: a bar does not say it finished because
 * somebody divided by zero. One definition for both bars, which is what
 * `createMultiProgress()` imports it for. A total that is not a positive,
 * finite number holds nothing, so the value is `0` there too rather than the
 * total handed back -- the bars only ever pass one `progressTotal()` kept.
 *
 * @param next - The value asked for.
 * @param total - How much work there is.
 * @returns The value to store.
 */
declare function clampProgress(next: number, total: number): number;
/**
 * The total a bar keeps: what it was given if that is a positive, finite
 * number, and `fallback` otherwise.
 *
 * A total of `Infinity` makes every value `0%` and a `done()` -- which sets the
 * value to the total -- `Infinity / Infinity`, which is `NaN%`. So it is
 * refused the way a total of zero or less always was, with the same fallback.
 *
 * @param next - The total asked for.
 * @param fallback - What to keep instead.
 * @returns The total to store.
 */
declare function progressTotal(next: number | undefined, fallback: number): number;
/**
 * A progress bar, for work whose length is known.
 *
 * Where there is no terminal the bar is not drawn at all: a CI log gets a line
 * every `step` percent instead, because a bar redrawn a thousand times is a
 * thousand lines of nothing anybody will read.
 *
 * @param opts - What it says and how it looks.
 * @returns The bar, drawn at zero.
 */
declare function createProgress(opts?: ProgressOptions): Progress;
export { trackProgress as S, progressStep as _, ProgressTracker as a, renderBar as b, RateEstimatorOptions as c, createRateEstimator as d, formatDuration as f, progressState as g, progressRatio as h, ProgressStatsOptions as i, clampProgress as l, progressPercent as m, ProgressOptions as n, ProgressViewOptions as o, formatRate as p, ProgressState as r, RateEstimator as s, Progress as t, createProgress as u, progressTotal as v, resolveBarWidth as x, progressView as y };