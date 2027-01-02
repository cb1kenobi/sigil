import { t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { t as MountOptions } from "./mount-072c793e.mjs";
/** Cuts text into the chunks a reveal steps through. */
type Chunker = (value: string) => readonly string[];
/** How long one chunk is held before the next, in milliseconds. */
type Pace = (chunk: string, index: number) => number;
/**
 * Words, each carrying the whitespace that precedes it.
 *
 * Whitespace travels *forward* -- `byLine()` does the same -- so that no chunk
 * reveals nothing: a space on its own is a step in which the screen does not
 * change, which reads as a dropped frame rather than as typing. A newline is
 * whitespace too, so a line break arrives with the first word of its line.
 *
 * Any whitespace after the last word joins that word's chunk, so the chunks
 * always concatenate back to the string they came from.
 *
 * @param value - The text.
 * @returns The chunks, in order.
 */
declare function byWord(value: string): string[];
/**
 * Lines, each carrying the break that precedes it.
 *
 * Forward for the reason `byWord()` is, and it is the half that reads oddly until
 * you watch it: a break revealed at the *end* of a line leaves the cursor
 * dangling on an empty row for one step, while a break revealed with the line it
 * opens leaves it sitting where the text just stopped.
 *
 * @param value - The text.
 * @returns The chunks, in order.
 */
declare function byLine(value: string): string[];
/** One step of a reveal: where it lands, and the text it put on screen. */
interface RevealStep {
  /** The chunk this step reveals. */
  readonly chunk: string;
  /** How much of the text is shown once it has been taken. */
  readonly end: number;
}
/** What a typewriter's tree is driven by, and what the facade writes to. */
interface TypewriterState {
  /**
   * How much of the text is on screen, as an offset into it.
   *
   * An offset rather than a count of chunks, because the chunk boundaries move
   * when the text does and an offset survives that. Appending `a` to `hel` and
   * re-chunking by word turns one chunk into another, and appending a combining
   * mark turns `a` into one cluster two code units long -- so a count of chunks
   * would have to round back to a boundary and re-reveal what was already on
   * screen, which is a visible stutter on every append.
   *
   * Which means it can land inside a cluster -- the characters two texts share
   * need not be a boundary of either -- so the reveal moves it forward to the end
   * of the step it fell inside rather than leaving it there. An earlier version let
   * it sit until the next step, and that drew a lone high surrogate for one frame.
   */
  readonly revealed: State<number>;
  /** What is being typed. */
  readonly text: State<string>;
}
/**
 * Builds the state a typewriter's tree reads.
 *
 * @param text - What to type.
 * @returns The signals.
 */
declare function typewriterState(text?: string): TypewriterState;
interface TypewriterViewOptions {
  /**
   * What to draw at the write head. Nothing by default.
   *
   * A character rather than an attribute over a cell, which is the one decision
   * in this component that is not the obvious one. The prompt's caret is reverse
   * video over the cluster the cursor is on, and that cannot work here for a
   * reason the layout records: there is no inline layout, so a caret beside a
   * `text` is a second flex item placed beside that text's *box* -- which for
   * text that wraps is the end of its **first** row. Measured: a caret after a
   * two-row paragraph lands at the end of row one.
   *
   * Putting it in the string instead is always right -- it wraps with the text,
   * it follows the last character through a broken over-long word, and it moves
   * to a new row when the row it was on filled up. What it costs is a class of
   * its own, so a theme cannot colour the cursor apart from the text. It buys
   * back the thing a reverse-video caret loses: at colour level 0 every
   * attribute is dropped, so the prompt's caret is deliberately not drawn there
   * at all, and a glyph is what survives `NO_COLOR`.
   *
   * It is drawn only while there is more to reveal, because the write head is
   * where the next character goes and a finished line has no next character --
   * which is also what keeps a cursor out of the log.
   */
  cursor?: string;
}
/**
 * The typewriter, as an element tree.
 *
 * One `text` element, because one is all it takes: a `text` wraps at the width it
 * is given and keeps the newlines the author wrote, so the revealed prefix of a
 * paragraph lays itself out.
 *
 * Nothing here bounds that width, and a `max-width` of the terminal's was written
 * and deleted again for failing its sabotage: an auto-width canvas is measured at
 * the terminal and capped there by the renderer, and `renderToString()` lays out
 * at the width it was given, so both paths were already bounded.
 *
 * What is *not* redundant is `min-width: 0` rather than the automatic minimum,
 * which for a text is its longest word. The canvas is capped either way, so
 * without it a word longer than the terminal keeps its width and is cut off at the
 * canvas edge rather than broken -- which is the rule `paragraph()` gives its own
 * words, and the reason it gives it: a text that disagreed with `wrap()` about an
 * over-long word is a frame wider than the terminal it was asked to fit.
 *
 * @param state - What it reads.
 * @param opts - The cursor and what bounds the text.
 * @returns The tree.
 */
declare function typewriterView(state: TypewriterState, opts?: TypewriterViewOptions): Element;
interface TypewriterRevealOptions {
  /**
   * Whether the reveal is gradual, or the whole text arrives at once.
   *
   * False in a pipe, in a CI log, and under a reduced-motion opt-out, which is
   * one question rather than three: `mountLive()` hands the build what the
   * renderer resolved, and the renderer's own answer already folds a missing
   * terminal in. A build log with one line per keystroke is what this is for.
   *
   * A function rather than a boolean because it is also what says the typewriter
   * is *running*, and that moves: `done()` turns it off and the whole text has to
   * arrive at once, including the text `done()` was handed. Read on every run, so
   * turning it off is what finishes the reveal rather than a second mechanism
   * beside it.
   */
  animate: () => boolean;
  /** How to cut the text. Graphemes by default. */
  chunk?: Chunker;
  /** How long each chunk is held before the next. A flat `interval` by default. */
  pace?: Pace;
  /** The flat delay, in milliseconds. Defaults to 40. */
  interval?: number;
}
/**
 * Drives the reveal: one timer, rescheduled per chunk.
 *
 * Call it inside a component body, beside `typewriterView()`. It is the half an
 * app building its own tree would otherwise have to write, and it is where all
 * four rules the frame loop asks for live.
 *
 * **No timer when nothing is revealing.** The last chunk schedules nothing, so a
 * finished typewriter holds no timer and a CLI that prints one line never
 * acquires a frame loop. **The timer is unref'd**, because a program that has
 * finished should exit even if somebody forgot to stop it. **The clock is the
 * timer**, and there is deliberately no `now` to inject: nothing here measures
 * elapsed time, it only schedules, so fake timers are the whole of what a test
 * needs -- where the animator has a `now` precisely because it computes how far
 * through a duration it is.
 *
 * **And the text may change under it.** A reveal keeps as much as the new text
 * still says: the position is clamped to the characters the old and new text
 * share, so appending continues from where it had got to and a divergence
 * re-reveals from the point where the two part. Restarting instead would retype
 * the whole answer on every token a stream appends, which is the case this exists
 * for; snapping would throw the effect away.
 *
 * @param state - What it writes.
 * @param opts - Whether to animate, how to cut, and how fast.
 */
declare function typewriterReveal(state: TypewriterState, opts: TypewriterRevealOptions): void;
/**
 * What a typewriter takes.
 *
 * `animate` is not among them, and that is the one option a caller must not have:
 * whether the reveal is gradual is settled by the terminal and the motion
 * preference, which the mount answers, and an option would be a way to ask for
 * one frame per keystroke in a CI log.
 */
interface TypewriterOptions extends MountOptions, Omit<TypewriterRevealOptions, "animate"> {
  /** What to draw at the write head. Nothing by default. */
  cursor?: string;
  /** What to type. */
  text?: string;
}
interface Typewriter {
  /** Types more on the end, continuing from where the reveal had got to. */
  append(more: string): void;
  /** Reveals the rest, leaves the text behind, and gives the screen back. */
  done(final?: string): void;
  /** What is on screen. */
  readonly revealed: string;
  /** Whether there is more to reveal. */
  readonly revealing: boolean;
  /** Reveals the rest at once, and keeps going. */
  skip(): void;
  /** Starts typing, optionally replacing the text first. */
  start(text?: string): Typewriter;
  /** Stops and erases, leaving nothing behind. */
  stop(): void;
  /** What is being typed. Assigning keeps whatever prefix still holds. */
  text: string;
  /** Writes a line that stays, above the typewriter. */
  write(text: string): void;
}
/**
 * A typewriter, for text that should arrive rather than appear.
 *
 * Where there is no terminal -- and under a reduced-motion opt-out, which is the
 * same question asked of a screen that exists -- the whole text is emitted at
 * once rather than one frame per character, so a CI log gets the line it would
 * have got anyway rather than one line per keystroke.
 *
 * Nothing is mounted until it is started, for the reason a spinner is not: a
 * renderer paints its first frame as it is built, so mounting eagerly would put
 * text on screen that nobody asked to be typed.
 *
 * @param opts - What to type, how to cut it, and how fast.
 * @returns The typewriter, not yet started.
 */
declare function createTypewriter(opts?: TypewriterOptions): Typewriter;
export { TypewriterOptions as a, TypewriterViewOptions as c, createTypewriter as d, typewriterReveal as f, Typewriter as i, byLine as l, typewriterView as m, Pace as n, TypewriterRevealOptions as o, typewriterState as p, RevealStep as r, TypewriterState as s, Chunker as t, byWord as u };