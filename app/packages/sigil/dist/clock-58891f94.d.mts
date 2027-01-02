import { t as Element } from "./index-3696d4eb.mjs";
import { t as MountOptions } from "./mount-072c793e.mjs";
/**
 * How a clock writes the time.
 *
 * `words` is `42s`, `3m 05s` and `2h 10m`, through the catalog so a locale can
 * word the units. `clock` is `00:42`, `03:05` and `2:10:00`: digits and colons,
 * which is not a thing a locale words. A function is handed whole seconds, and
 * what it returns is drawn as plain text on one line: an escape sequence in it is
 * removed whole, so a style in it is dropped.
 */
type ClockFormat = "clock" | "words" | ((seconds: number) => string);
interface ClockOptions extends Pick<MountOptions, "quiet" | "reducedMotion" | "terminal"> {
  /** How the time is written. Defaults to `words`. */
  format?: ClockFormat;
  /** Reads the clock, in milliseconds. Defaults to `performance.now()`; a test passes its own. */
  now?: () => number;
  /**
   * How often a readout is redrawn, in milliseconds. Defaults to 1000.
   *
   * Redraws land on the boundary rather than a tick after the last one, so a
   * slow turn of the event loop shows once and does not push every later second
   * back. Only a readout is redrawn on this: what `elapsed` and `remaining` say is
   * read off the clock and is never a tick old.
   */
  tick?: number;
}
/** What a stopwatch and a timer have in common. */
interface Clock {
  /** Milliseconds counted so far, read off the clock. Read in an effect, it re-runs each tick. */
  readonly elapsed: number;
  /**
   * Whether a readout of this clock is drawn: it has been started, and the
   * output is a terminal that repaints.
   *
   * Asked of the quiet fold on each `start()`, the way a facade's `write()` asks.
   */
  readonly live: boolean;
  /** Holds the count where it is. A clock that is not running has no timer. */
  pause(): void;
  /** Whether it is counting. */
  readonly running: boolean;
  /** Back to nothing counted. A clock that was running goes on running from zero. */
  reset(): void;
  /** Starts, or resumes where `pause()` left it. Returns the clock. */
  start(): Clock;
  /**
   * The time, as `format` writes it and as it is drawn: plain text on one line,
   * with any escape sequence `format` returned removed. Read in an effect, it
   * re-runs each tick.
   */
  readonly text: string;
  /** The readout, as an element tree. */
  view(): Element;
}
/** Counts up. */
type Stopwatch = Clock;
/** Counts down from a duration, and says when it gets there. */
interface Timer extends Clock {
  start(): Timer;
  /**
   * Ends it without it getting there: `done` settles `false` and the clock stops.
   * It stays stopped until `reset()`, which gives it a new `done`.
   */
  cancel(): void;
  /**
   * Settles when the count reaches zero: `true` for a timer that ran out and
   * `false` for one that was cancelled.
   *
   * Never rejects. Settles whatever the output is, a quiet run included: a
   * countdown before an action is behaviour, and only its readout is progress.
   * A pending one holds the process open, because somebody is waiting on it --
   * which is the one way this differs from the redraw timer, and the reason a
   * paused timer does not.
   */
  readonly done: Promise<boolean>;
  /** Whether the count has reached zero. */
  readonly finished: boolean;
  /** Milliseconds left, read off the clock. Read in an effect, it re-runs each tick. */
  readonly remaining: number;
}
/**
 * A stopwatch: counts up from nothing while it is running.
 *
 * Signals first and a view second, because the readout is meant to sit beside
 * something else -- `Installing... 12s` is a spinner's text and `clock.text`,
 * and a countdown is a node in a tree the app already has. `elapsed` and `text`
 * are read off the clock, so they are right whenever they are asked; read inside
 * an effect they also re-run once a tick, which is the whole of the reactive
 * part.
 *
 * Only the redraw is gated by the output. On a terminal that repaints, a timer
 * wakes once a second to write a tick; piped, under reduced motion and quiet it
 * starts none, and `view()` draws nothing -- `elapsed` is still correct.
 *
 * @param opts - How the time is written, and where it is drawn.
 * @returns The stopwatch, not yet started.
 */
declare function stopwatch(opts?: ClockOptions): Stopwatch;
/**
 * A timer: counts down from a duration while it is running.
 *
 * `done` is what a countdown before an action awaits. Everything `stopwatch()`
 * says about drawing holds, and nothing it says about timing is gated by the
 * output: the timer runs out in a quiet run, because the action it is a
 * countdown for still has to happen.
 *
 * @param duration - How long, in milliseconds. Zero is over as soon as it starts.
 * @param opts - How the time is written, and where it is drawn.
 * @returns The timer, not yet started.
 */
declare function timer(duration: number, opts?: ClockOptions): Timer;
export { Timer as a, Stopwatch as i, ClockFormat as n, stopwatch as o, ClockOptions as r, timer as s, Clock as t };