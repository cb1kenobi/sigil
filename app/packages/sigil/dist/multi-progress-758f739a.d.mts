import { t as MountOptions } from "./mount-072c793e.mjs";
import { i as ProgressStatsOptions } from "./progress-0a4bfbbb.mjs";
interface MultiProgressOptions extends MountOptions, ProgressStatsOptions {
  /** How wide each bar itself is. Defaults to a third of the terminal, 10-40. */
  barWidth?: number;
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
  /**
   * Whether a bar that finished stays in the frame. Defaults to true.
   *
   * A group of six downloads ends as a summary of six. `false` is for a long
   * list where only the bars still going are worth the rows: a finished bar's
   * line is written above the frame instead and its row goes.
   */
  keep?: boolean;
  /**
   * How often a plain log line is written for each bar when there is no
   * terminal, in percent. Defaults to 10. A whole number of percent: a fraction
   * is rounded, and below 1 is every percent.
   */
  step?: number;
}
interface MultiProgressBarOptions {
  /** A label shown before the bar. */
  text?: string;
  /** How many units of work there are. Defaults to 100. */
  total?: number;
  /** What a unit is called, for this bar's rate. Defaults to the group's. */
  unit?: string;
}
/** One bar in a `MultiProgress`. */
interface MultiProgressBar {
  /** How far along, between 0 and `total`. Assigning redraws. */
  current: number;
  /** Finishes this bar at `total`, optionally relabelling it. The others go on. */
  done(text?: string): void;
  /** Whether `done()` or `stop()` has been called on it. */
  readonly finished: boolean;
  /** Takes this bar out of the group, leaving nothing of it behind. */
  stop(): void;
  /** The label. Assigning redraws. */
  text: string;
  /** Moves forward by `delta`, one by default. */
  tick(delta?: number): void;
  /** How much work there is. Assigning redraws. */
  total: number;
}
interface MultiProgress {
  /** Adds a bar, drawn at zero. */
  add(opts?: MultiProgressBarOptions): MultiProgressBar;
  /** Ends the group, leaving every bar as it stands. */
  done(): void;
  /** Ends the group and erases it, leaving nothing behind. */
  stop(): void;
  /** Writes a line that stays, above the bars. */
  write(text: string): void;
}
/**
 * Several progress bars at once, in one live region.
 *
 * Each bar is added and finished on its own -- a parallel download, a
 * multi-package install -- and the group is what owns the screen, because two
 * live regions cannot share the bottom of it. Pass `rate` and `eta` for a pace
 * and a time remaining beside each bar.
 *
 * Where there is no terminal there are no bars and no frame: each bar writes a
 * line of its own every `step` percent, labelled, which is what a CI log can
 * follow when six of them are interleaved. A quiet run writes nothing.
 *
 * @param opts - How the bars look and where they draw.
 * @returns The group, with no bars in it yet.
 */
declare function createMultiProgress(opts?: MultiProgressOptions): MultiProgress;
export { createMultiProgress as a, MultiProgressOptions as i, MultiProgressBar as n, MultiProgressBarOptions as r, MultiProgress as t };