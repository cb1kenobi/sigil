import { t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { t as MountOptions } from "./mount-072c793e.mjs";
/**
 * A spinner's frames, and how long each one lasts.
 *
 * Every frame of a set is the same width, so the text after it never moves, and
 * every set that is not plain ASCII is one cell wide -- which is why there is no
 * emoji set: an emoji is two columns where a terminal knows it is one and one
 * where it does not. `test/components/spinner-frames.test.ts` measures every
 * frame of every set this package ships.
 */
interface SpinnerFrames {
  /** The frames, in order. */
  readonly frames: readonly string[];
  /** How long each frame lasts, in milliseconds. */
  readonly interval: number;
}
/**
 * The default frames, which are Braille dots: they animate smoothly, sit inside
 * one column, and are far more widely rendered than the block characters a
 * fancier spinner would use.
 */
declare const DOTS: SpinnerFrames;
/**
 * Frames for a terminal that cannot be trusted with anything but ASCII, and the
 * default on one: `createSpinner()` draws these wherever `unicodeSupported()`
 * says no.
 */
declare const LINE: SpinnerFrames;
/** A quarter circle that sweeps round. */
declare const ARC: SpinnerFrames;
/** A circle with a quarter filled, turning. */
declare const CIRCLE: SpinnerFrames;
/** A bar that grows and shrinks inside one cell. */
declare const GROW: SpinnerFrames;
/** An arrow pointing round the compass. */
declare const ARROW: SpinnerFrames;
/**
 * A bar bouncing between brackets, in ASCII.
 *
 * The one set wider than a cell, which is safe because it is ASCII: its width is
 * the same on every terminal there is.
 */
declare const BOUNCING_BAR: SpinnerFrames;
/**
 * How a spinner ends, and the mark it leaves.
 *
 * Exported so that `log` draws the same four: a status line and the spinner
 * that preceded it should agree about what a warning looks like.
 */
declare const OUTCOME_SYMBOLS: {
  readonly error: "✖";
  readonly info: "ℹ";
  readonly success: "✔";
  readonly warn: "⚠";
};
/** One of the four ways a spinner settles. */
type SpinnerOutcome = keyof typeof OUTCOME_SYMBOLS;
interface SpinnerOptions extends MountOptions {
  /**
   * Draw the ASCII frames, `LINE`, when no `frames` are given. Defaults to what
   * `unicodeSupported()` says of `env` and `platform`, since a terminal that
   * cannot draw box drawing cannot draw braille either. Explicit `frames` win.
   */
  ascii?: boolean;
  /** The environment to read the terminal from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /**
   * How long each frame lasts, in milliseconds. Defaults to the set's own
   * interval, or 80 for a bare array.
   */
  interval?: number;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /** What it is doing, shown after the spinner. */
  text?: string;
  /**
   * The frames to cycle: a set such as `ARC`, or an array of your own. Defaults
   * to `DOTS`, or to `LINE` where the terminal cannot be trusted with braille.
   * A frame holding a control character is refused with a `TypeError` where the
   * spinner is created.
   */
  frames?: readonly string[] | SpinnerFrames;
}
interface Spinner {
  /** Whether it is currently spinning. */
  readonly spinning: boolean;
  /** Stops, leaving `text` behind marked as failed. */
  fail(text?: string): void;
  /** Stops, leaving `text` behind marked as an informational note. */
  info(text?: string): void;
  /** Starts spinning, optionally changing the text first. */
  start(text?: string): Spinner;
  /** Stops and erases, leaving nothing behind. */
  stop(): void;
  /** Stops, leaving `text` behind marked as done. */
  succeed(text?: string): void;
  /** What it is doing. Assigning redraws it. */
  text: string;
  /** Stops, leaving `text` behind marked as a warning. */
  warn(text?: string): void;
  /** Writes a line that stays, above the spinner. */
  write(text: string): void;
}
/** What a spinner's tree is driven by, and what the facade writes to. */
interface SpinnerState {
  /** How far through the frames, or `undefined` once it has settled. */
  readonly frame: State<number | undefined>;
  /** The mark it settled with, if it has. */
  readonly outcome: State<SpinnerOutcome | undefined>;
  /** What it is doing. */
  readonly label: State<string>;
}
/**
 * Builds the state a spinner's tree reads.
 *
 * @param label - What it is doing.
 * @returns The signals.
 */
declare function spinnerState(label?: string): SpinnerState;
/**
 * The spinner, as an element tree.
 *
 * One leading element rather than two, because what goes there is one thing at a
 * time: an animation frame while it runs and a mark once it has settled. Hidden
 * outright when there is neither -- a spinner in a CI log has no frames to show
 * and `display: none` is what keeps its margin from becoming a leading space in
 * a line somebody greps.
 *
 * The lead is given the width of what it draws, because a `normal` text drops
 * the whitespace at the end of its last line -- and so did `pre`, until SIG-207 --
 * so a frame such as `'.  '` was drawn one column wide, `'.. '` two and `'   '` none,
 * and the label jumped on every tick of a set whose frames were all three. The
 * rule is the paginator's, for the same reason.
 *
 * @param state - What it reads.
 * @param frames - The frames to cycle: a set, or an array.
 * @returns The tree.
 * @throws If a frame holds a control character.
 */
declare function spinnerView(state: SpinnerState, frames?: readonly string[] | SpinnerFrames): Element;
/**
 * The frames a spinner draws and how fast, out of its options.
 *
 * An explicit set or array always wins, the way an explicit `border` does on a
 * note: an app that asked for `ARC` gets `ARC`. Only the default follows the
 * terminal, through `unicodeSupported()` -- the one place that is decided, as the
 * charts, the note and the rule already ask it -- so a Linux console or
 * `TERM=dumb` spins `LINE` rather than a column of boxes. An empty array is no
 * frames at all and takes the default, as it always has.
 *
 * @param opts - The spinner's options.
 * @returns The set.
 * @throws If a frame holds a control character.
 */
declare function spinnerFrames(opts?: SpinnerOptions): SpinnerFrames;
/**
 * How often a spinner draws its next frame: what was asked for, else what the set
 * says, else 80 ms. A value that is not more than zero, or that no timer can
 * wait, is passed over (SIG-1480) -- an interval of zero is a timer that never
 * lets the process breathe. `tasks()` asks it for its own spinner.
 *
 * @param asked - The `interval` option.
 * @param frames - The set being drawn.
 * @returns Milliseconds.
 */
declare function spinnerInterval(asked: number | undefined, frames: SpinnerFrames): number;
/**
 * A spinner, for work whose length is not known.
 *
 * Where there is no terminal there is nothing to animate, so no frame is drawn
 * and no timer is started -- and the canvas backend then writes a line per
 * change rather than one per tick. A CI log gets one line per thing the program
 * started doing, which is what it always got; what has changed is that it falls
 * out of the frame being the same either way rather than out of a second code
 * path.
 *
 * @param opts - What it says and how it looks.
 * @returns The spinner, not yet started.
 */
declare function createSpinner(opts?: SpinnerOptions): Spinner;
export { spinnerState as _, DOTS as a, OUTCOME_SYMBOLS as c, SpinnerOptions as d, SpinnerOutcome as f, spinnerInterval as g, spinnerFrames as h, CIRCLE as i, Spinner as l, createSpinner as m, ARROW as n, GROW as o, SpinnerState as p, BOUNCING_BAR as r, LINE as s, ARC as t, SpinnerFrames as u, spinnerView as v };