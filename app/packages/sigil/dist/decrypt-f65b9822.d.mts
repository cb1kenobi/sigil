import { F as Random } from "./index-138a8d9e.mjs";
import { t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { t as MountOptions } from "./mount-072c793e.mjs";
/**
 * The glyphs a hidden cell can show, in the two widths a cell grid has.
 *
 * Two lists rather than one because **a substitute has to be as wide as what it
 * hides**. A one-column glyph over a two-column CJK character leaves a hole and
 * shifts every cell to its right for the whole animation, so the text visibly
 * reflows as it decrypts and lands back where it started -- which is the one
 * thing nms gets to take for granted, because it masks a terminal that has
 * already laid the text out. The rule is `CellBuffer.fill()`'s, which steps by
 * what its cluster consumes rather than by one column a time, read one layer up.
 *
 * An entry of `wide` is two columns and need not be one cluster, which is what
 * lets an ASCII-only set cover a wide character at all: there is no printable
 * ASCII character two columns wide, so `ASCII` pairs them. The default set has
 * real two-column glyphs and uses them, because one glyph per cell reads as one
 * character being hidden where two read as two.
 */
interface MaskAlphabet {
  /** Glyphs that occupy one column. */
  readonly narrow: readonly string[];
  /** Strings that occupy two. One wide glyph, or two narrow ones. */
  readonly wide: readonly string[];
}
/**
 * The default glyphs: CP437's graphic characters, which is what nms masks with.
 *
 * The box drawing, the blocks, the Greek, the mathematical operators and the
 * handful of ASCII punctuation marks CP437 shares with everything else -- dense,
 * unreadable, and in every font a terminal is likely to have.
 *
 * The wide half is the fullwidth Latin forms, which is the same answer the narrow
 * half gives in the width a wide cell needs: a character per cell, and present
 * wherever the CJK characters it is hiding are.
 *
 * No count is written down here, because a count in a comment is a number that goes
 * stale the first time somebody adds a glyph -- this one said ninety-two of what
 * were already ninety-five. What is asserted instead is the property: every entry
 * is the width its half promises, and no entry is repeated.
 */
declare const CP437: MaskAlphabet;
/**
 * Glyphs for a terminal that cannot be trusted with anything but ASCII.
 *
 * `DOTS` and `LINE` are the precedent: a default set that looks right, and one
 * that is certain to render. Its wide entries are pairs, for the reason
 * `MaskAlphabet` gives -- no printable ASCII character is two columns.
 */
declare const ASCII: MaskAlphabet;
/** How long each phase lasts, and where the randomness comes from. */
interface DecryptPlanOptions {
  /** How long the jumble lasts before anything resolves. Defaults to 2000ms. */
  jumble?: number;
  /** Randomness in `[0, 1)`. Defaults to `Math.random`. */
  random?: Random;
  /** How long the resolutions are spread over. Defaults to 5000ms. */
  reveal?: number;
}
/** One cell as it is drawn this frame. */
interface DecryptFrameCell {
  /** Whether what is drawn is a mask rather than the real cluster. */
  readonly hidden: boolean;
  /** What is drawn: the real cluster, or the glyph hiding it. */
  readonly text: string;
  /** How many columns it occupies: one, or two. */
  readonly width: number;
}
/** What is on screen, and whether any of it is still hidden. */
interface DecryptFrame {
  /**
   * What each cell is drawing, one list per line.
   *
   * The frame said per *cell* rather than only as a string, which is what lets
   * the view colour a character the moment it lands: two elements over one
   * rectangle paint the hidden cells and the resolved ones separately, and each
   * resolves its own style. Which cells are which is a question only this
   * function can answer -- it is the one place that knows, because it is the
   * thing deciding.
   *
   * `text` stays beside it rather than being derived from it by every reader: it
   * is what the no-terminal path writes in one go, and a line is what most of
   * what is asserted about this component is asserted on.
   */
  readonly lines: readonly (readonly DecryptFrameCell[])[];
  /** Whether any cell is still showing a glyph that is not its own. */
  readonly masked: boolean;
  /** What to draw, newlines and all. */
  readonly text: string;
}
/** What a decrypt's tree is driven by, and what the driver writes to. */
interface DecryptState {
  /**
   * The frame on screen.
   *
   * One signal holding both halves rather than two beside each other, because
   * "what is drawn" and "is any of it still hidden" are one answer: the second
   * is read off the first while it is being built, and two signals written
   * together are two things that can come to disagree about the same frame.
   */
  readonly frame: State<DecryptFrame>;
  /** The real text. */
  readonly text: State<string>;
}
/**
 * Builds the state a decrypt's tree reads.
 *
 * @param text - What to decrypt.
 * @returns The signals.
 */
declare function decryptState(text?: string): DecryptState;
/**
 * The decrypt effect, as an element tree.
 *
 * **Two `raw` elements over one rectangle, which is the scroll bar's own shape.**
 * The cipher layer draws the cells that are still hidden and the plain layer draws
 * the ones that have resolved, so each carries its own class and resolves its own
 * style -- and a character takes the plaintext's colour *the moment it lands*
 * rather than when the last one does. One element cannot resolve two styles, which
 * is the whole reason the track and the thumb are two elements as well.
 *
 * **`raw` rather than an element per run of same-state cells**, which is the shape
 * this was written as and could not be. Three texts in a row are three flex items
 * placed beside each other's *boxes*, so a run that wraps leaves the next one
 * beside its first row; and stacking two texts over one rectangle does not rescue
 * it, because a blank paints a blank and the upper one erases the lower --
 * measured, `x x` over `ABC` comes back as `x x` rather than `xBC`. A `raw` skips
 * the cells it does not want, which is what `Dots` and `Pixels` already rely on to
 * sit over something somebody else drew, and transparency is still SIG-103's.
 *
 * **The cipher layer is the one in flow, and that asymmetry is load bearing.** An
 * `absolute` box takes no space and is filtered out of what its parent measures, so
 * something has to be the thing that says how big the block is -- which is the
 * layer whose cells are the text's own widths. The plain layer is `absolute` with
 * all four insets, so it fills the same rectangle and reserves nothing, exactly as
 * the track and the thumb do.
 *
 * It paints at the **cipher's** box rather than at its own, which reads like a
 * detail and is what keeps the two in register: its insets resolve against the
 * host's padding box, so a `.sigil-decrypt { padding: 1 }` an app writes would
 * otherwise put every resolved character a column left of the cipher it replaces.
 * Reading the box of the frame it is in is what a `raw` is for.
 *
 * **Both say `drawsText`, which is a default rather than an answer.** A `raw` is
 * not selectable unless something says so, which is right for a sparkline and
 * wrong here -- these cells *are* the text, and what a selection copies is what is
 * on screen. `selectable: true` was the first version of this and it is an
 * *answer*, so it beat a pane that had marked itself `selectable={false}`;
 * `drawsText` changes what the default is instead, so the block inherits exactly
 * as the texts around it do.
 *
 * `min-width: 0` rather than the automatic minimum, which is the widest word: the
 * canvas is capped at the terminal either way, so without it a word longer than the
 * terminal keeps its width and the cells past the edge are dropped rather than
 * broken. That is the rule `paragraph()` gives its own words, and it is why this
 * block disagreeing with the wrapper about an over-long word would be a frame
 * wider than the terminal it was asked to fit.
 *
 * @param state - What it reads.
 * @returns The tree.
 */
declare function decryptView(state: DecryptState): Element;
interface DecryptRevealOptions extends DecryptPlanOptions {
  /**
   * The glyphs to hide a cell with. `CP437` by default.
   */
  alphabet?: MaskAlphabet;
  /**
   * Whether the effect runs, or the text simply appears.
   *
   * False for a pipe, a file, a CI log and a reduced-motion opt-out, which is
   * one question rather than four: `mountLive()` hands the build what the
   * renderer resolved, and the renderer's own answer already folds a missing
   * terminal in. A build log gets the line it would have got anyway.
   *
   * A function rather than a boolean because it is also what says the animation
   * is *running*: turning it off is how `stop()` snaps to the finished text,
   * through the one path that finishes rather than through a second mechanism
   * beside it.
   */
  animate: () => boolean;
  /**
   * Whether the driving timer keeps the process alive. False by default.
   *
   * The timer is unref'd otherwise, which is the spinner's rule and is right for
   * a component driving its own tree: that app stays alive on its own -- stdin,
   * its own frame loop -- and a decrypt somebody forgot to stop must not be what
   * holds a finished program open.
   *
   * It is wrong for an **awaited** run, and that is the one case this exists for.
   * `await decrypt(text)` is the headline API, so the caller is waiting and the
   * program has *not* finished -- with the timer unref'd there is nothing ref'd
   * left for the loop to do, so node exits before the animation can settle the
   * promise. Measured: `node demos/components/09-decrypt.js` on a terminal exited
   * **13** with `Detected unsettled top-level await` at the first `await`, having
   * drawn nothing, while the identical run piped was fine -- because the piped
   * path never schedules a timer at all. A no-op ref'd timer beside this one was
   * the alternative and is worse: it is a second thing to clear on every exit,
   * and it says "stay alive" in a place that knows nothing about whether there is
   * animating left to do.
   *
   * What it costs is that a run nobody awaits keeps the process alive until it
   * finishes, which is a bounded couple of seconds rather than a spinner's
   * forever, and which `stop()` and `cancel()` both end at once.
   */
  hold?: boolean;
  /** How often a hidden cell redraws while jumbling. Defaults to 35ms. */
  interval?: number;
  /** What time it is. Defaults to `Date.now`. */
  now?: () => number;
  /**
   * Called when a pass has nothing hidden left, which is **once per pass** rather
   * than once per component.
   *
   * The effect re-runs whenever the text moves, so a text replaced with one that
   * has nothing to hide calls this again -- measured, three times over three
   * changes. Making it once is the facade's, because "once" is a fact about a
   * *run* and only the thing holding the promise knows where a run begins.
   */
  onDone?: () => void;
  /** How often a hidden cell redraws once cells are resolving. Defaults to 50ms. */
  revealInterval?: number;
  /**
   * The terminal this runs over. Defaults to the process's.
   *
   * Under a test terminal, a throw from `now`, `random` or `onDone` in the timer
   * reaches that terminal's `onTimerError()` rather than being an uncaught exception.
   * Called inside an app's tree, it is the renderer's terminal that is heard, so
   * none needs passing.
   */
  terminal?: Terminal;
}
/**
 * Drives the effect: one timer, rescheduled per tick.
 *
 * Call it inside a component body, beside `decryptView()`. It is the half an app
 * building its own tree would otherwise have to write, and it is where the four
 * rules the frame loop asks for live.
 *
 * **No timer when nothing is hidden.** The frame that resolves the last cell
 * schedules nothing, so a finished decrypt holds no timer and a CLI that prints
 * one line never acquires a frame loop at all. **The timer is unref'd unless
 * `hold` says otherwise**, because a program that has finished should exit even if
 * somebody forgot to stop it -- and because an awaited run is one that has *not*
 * finished, which is the whole of what `hold` is for and is documented there.
 * **The clock is injectable**, unlike the typewriter's: this measures how far
 * through a duration it is rather than only scheduling, which is exactly why the
 * animator has a `now` and the typewriter has none. And **`onDone` fires from the
 * effect body or from the timer**, whichever pass runs out of hidden cells -- once
 * per pass, which the facade in front of this narrows to once per run.
 *
 * @param state - What it writes.
 * @param opts - Whether to animate, how long each phase is, and what to hide with.
 */
declare function decryptReveal(state: DecryptState, opts: DecryptRevealOptions): void;
/**
 * What a decrypt takes.
 *
 * `animate` is not among them, and that is the one option a caller must not have:
 * whether the effect runs is settled by the terminal and the motion preference,
 * which the mount answers, and an option would be a way to ask for two hundred
 * frames of noise in a CI log.
 */
interface DecryptOptions extends MountOptions, Omit<DecryptRevealOptions, "animate" | "onDone"> {
  /**
   * Aborts the animation, which erases and resolves.
   *
   * A signal rather than only a method because the thing that aborts a decrypt
   * is usually somewhere else -- a key handler, a shutdown path -- and an
   * already-aborted one is handled too, so a caller does not have to check.
   * The listener is removed when the animation ends however it ended, which is
   * the rule every other listener in this library keeps: put back what you
   * attached.
   */
  signal?: AbortSignal;
  /** What to decrypt. */
  text?: string;
}
interface Decrypt {
  /**
   * Erases what was drawn, leaves nothing behind, and resolves.
   *
   * What `stop()` is on a spinner and a typewriter. It is spelled differently
   * here because this animation is *finite*: "stop" is what somebody says when
   * they want it over with rather than gone, and what they wanted was the text.
   */
  cancel(): void;
  /** Whether anything is still hidden. */
  readonly decrypting: boolean;
  /**
   * Resolves when the animation is over, however it ended.
   *
   * Over rather than *finished*: `cancel()` and an abort resolve it too. A
   * promise that rejected on an abort would make `await decrypt(text)` a thing
   * every caller has to wrap, for an outcome nobody considers an error -- and a
   * rejection out of a command's `run()` is a message and a non-zero exit code,
   * which a Ctrl-C is not.
   *
   * A fresh one per run, so a `start()` after a settled animation is awaitable
   * again.
   *
   * It rejects if giving the screen back fails -- a frame that could not be
   * written over a broken pipe, whose `onError` threw -- for a caller that is
   * waiting on it, whether by `await`, `then()`, `catch()`, `finally()` or
   * `Promise.all()`. A caller that is not is not handed an unhandled rejection:
   * `start()` returns the decrypt and awaiting is optional, so the failure is
   * written to stderr instead, led by `Error in decrypt:`, with the exit code set
   * (SIG-691).
   *
   * Whether anything is waiting is asked at the moment of the failure, so a
   * caller that has not subscribed yet then is not waiting: `start()`, a long
   * `await` on something else, and only then `await done` gets the rejection
   * **and** the report. Subscribe before the run can end -- `await` it, or call
   * `done.catch()` on it -- to be the one that hears of it.
   */
  readonly done: Promise<void>;
  /** Starts, optionally replacing the text first. */
  start(text?: string): Decrypt;
  /** Snaps to the finished text, leaves it behind, and resolves. */
  stop(): void;
  /**
   * What is being decrypted. Assigning restarts the effect over the new text.
   *
   * Which is also what `done` then answers for: a text replaced mid-run is a new
   * animation, so the promise resolves when *that* one is over -- and a
   * replacement with nothing to hide resolves it at once, because there is
   * nothing left to decrypt.
   */
  text: string;
  /** Writes a line that stays, above the frame. */
  write(text: string): void;
}
/**
 * A decrypt effect, for text that should arrive unreadable.
 *
 * Where there is no terminal -- and under a reduced-motion opt-out, which is the
 * same question asked of a screen that exists -- the text is written once and the
 * promise resolves, because there is nothing to animate and a CI log full of noise
 * is worse than no effect at all. That is the live region's own rule, reached
 * through the canvas rather than through a second code path, and it is the same
 * paragraph `createSpinner()` carries.
 *
 * Nothing is mounted until it is started, for the reason a spinner is not: a
 * renderer paints its first frame as it is built, so mounting eagerly would put
 * noise on screen that nobody asked to be decrypted.
 *
 * @param opts - What to decrypt, how long it takes, and what to hide it with.
 * @returns The decrypt, not yet started.
 */
declare function createDecrypt(opts?: DecryptOptions): Decrypt;
/**
 * Decrypts a text and resolves when it is over.
 *
 * The whole of the API for the ordinary case, which is one animation a caller
 * waits for:
 *
 * ```js
 * await decrypt('the launch codes are 0000');
 * ```
 *
 * @param text - What to decrypt.
 * @param opts - How long it takes, and what to hide it with.
 * @returns Over.
 */
declare function decrypt(text: string, opts?: DecryptOptions): Promise<void>;
export { DecryptFrameCell as a, DecryptRevealOptions as c, createDecrypt as d, decrypt as f, decryptView as h, DecryptFrame as i, DecryptState as l, decryptState as m, CP437 as n, DecryptOptions as o, decryptReveal as p, Decrypt as r, DecryptPlanOptions as s, ASCII as t, MaskAlphabet as u };