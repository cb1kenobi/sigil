/**
 * What the media queries are asked about, and what moves the answer.
 *
 * A renderer holds one media context -- the colour level, the scheme, the screen's
 * size, whether anything may move -- and four things can change it: a resize, an
 * app choosing a scheme, a terminal replying to a capability probe, and the
 * environment being read again. They are one subject because they are one
 * answer: the chain that says which source wins, the refinement a reply left
 * behind so that a resize does not undo it, and the rule that says whether
 * something is a _change_ and so asks for a frame. It was the top of `render()`
 * (SIG-788), reachable only through a renderer with a terminal behind it, so "a
 * reply that agrees with what is on screen is recorded and spends no frame" had no
 * test that did not also build a canvas and a tree.
 *
 * What it is **not** is what a change implies. Re-matching the sheets, telling the
 * animator and asking for a frame are the renderer's, and this is handed one
 * function to call when the context moved -- `changed()` -- and one question to
 * ask: whether the renderer is still live.
 *
 * ```js
 * const media = createMedia({ cascade, changed, live: () => true, options: {}, terminal });
 * media.read(); // writes cascade.media from the terminal and the environment
 * media.setColorScheme('light'); // changed() runs once, if the scheme actually moved
 * ```
 */

import { type ColorLevel, supportsColor } from '../ansi/index.js';
// `capabilities.js` rather than `input/index.js`, and the difference is the whole
// startup argument: that module's only runtime import is the `ESC` byte, while the
// router would drag the focus ring and the key decoder into every renderer bundle
import {
  type Capabilities,
  detectCapabilities,
  type DetectOptions,
  readCapabilities,
} from '../input/capabilities.js';
import type { InputRouter } from '../input/index.js';
import {
  type Cascade,
  type ColorScheme,
  forcedScheme,
  type ReducedMotion,
  schemeFromTerminalEnv,
} from '../style/index.js';
import { resolveMotion } from '../style/motion.js';
import type { Terminal } from '../terminal/index.js';

/** What the app named, which is the part of `RenderOptions` the media context reads. */
export interface MediaOptions {
  /** How much colour to resolve for, where the caller named one. */
  colorLevel?: ColorLevel;
  /** Whether the destination has a light background or a dark one, where the caller named one. */
  colorScheme?: ColorScheme;
  /** Whether `colorLevel` is the caller's decision, so a reply may not raise it. */
  pinColorLevel?: boolean;
  /** Whether animations run, where the caller named it. */
  reducedMotion?: ReducedMotion;
}

/** What the renderer lends the media context. */
export interface MediaContext {
  /** The cascade whose `media` this writes. */
  readonly cascade: Cascade;
  /**
   * Called when the context moved and the answer to some query may have changed.
   *
   * Told rather than asked, because what it implies -- a full re-match, the
   * animator, a layout, a frame -- is the renderer's to do and is the same for a
   * resize, a scheme and a reply.
   */
  changed(): void;
  /** Whether the renderer is still live: neither disposed nor failed. */
  live(): boolean;
  /** What the app named at mount, read on every call rather than copied. */
  readonly options: MediaOptions;
  /** The terminal, which is the screen the queries are about. */
  readonly terminal: Terminal;
}

/** The media context's operations. */
export interface Media {
  /** Probes the terminal for what it can do, and records what it says. */
  detect(input: InputRouter, options?: DetectOptions): Promise<Capabilities>;
  /** Publishes a media-context change: reads it again, then `changed()`. */
  publish(): void;
  /** Writes `cascade.media` from the sources, which is what a resize does first. */
  read(): void;
  /** Chooses a scheme above every other source, or clears the choice with `undefined`. */
  setColorScheme(next: ColorScheme | undefined): void;
}

/**
 * Builds a media context with nothing refined and nothing chosen.
 *
 * It does not read: `read()` is the renderer's to call, at the point the cascade
 * and the terminal are both ready.
 *
 * @param context - What the renderer lends it.
 * @returns The media context.
 */
export function createMedia(context: MediaContext): Media {
  const { cascade, options: opts, terminal } = context;

  /**
   * What a capability reply refined, kept so that a resize does not undo it.
   *
   * `readMedia()` rebuilds the whole context from scratch on every resize, so a
   * level the terminal told us about has to live somewhere that survives that --
   * otherwise the refinement lasts exactly until the window changes by a column.
   *
   * It sits *above* `opts.colorLevel` rather than below it, and that took a
   * second look. A caller that names a level reads like a caller who has decided,
   * and `mountLive()` shows why it is not: every built-in passes
   * `opts.colorLevel ?? ansi.level`, which is the environment's own guess wearing
   * the caller's clothes -- so treating a named level as final would mean no
   * spinner, prompt or table could ever be refined. What actually needs
   * protecting is a level of *zero*, which is what `NO_COLOR` and a pipe produce,
   * and `refineColorLevel()` protects it by refusing to raise off that floor
   * rather than by anything here.
   *
   * **Which callers' levels are final** is therefore the caller's to say, with
   * `opts.pinColorLevel`: `runApp()` pins one the app named, because nothing fills
   * that in on an app's behalf, and `mountLive()` does not, because it does. The
   * pinned level is still not read here -- `detect()` just never records a
   * refinement over it, so `refined.colorLevel` stays unset and the chain in
   * `readMedia()` falls through to `opts.colorLevel`.
   */
  let refined: { colorLevel?: ColorLevel; colorScheme?: ColorScheme } = {};

  /**
   * What the app chose with `setColorScheme()`, above every other source.
   *
   * Its own variable rather than a write to `opts.colorScheme`, so that `undefined`
   * has somewhere to go back to: the option is the app's decision at mount and
   * this is its decision since, and clearing the second must leave the first.
   */
  let chosen: ColorScheme | undefined;

  /**
   * The scheme, from the most specific source that has an answer.
   *
   * A function rather than an expression inside `readMedia()` because `detect()`
   * has to ask it twice -- before and after recording a reply -- to know whether
   * the reply changed anything. Two copies of a five-term chain is two chains to
   * keep in agreement.
   */
  function scheme(): ColorScheme {
    return (
      chosen ??
      opts.colorScheme ??
      forcedScheme() ??
      refined.colorScheme ??
      schemeFromTerminalEnv() ??
      'dark'
    );
  }

  /**
   * Whether anything should move.
   *
   * The three-source chain is `resolveMotion()`'s rather than this function's,
   * because `resolveOutput()` needs the same answer *before* a renderer exists
   * and two copies of one chain is two chains to keep in agreement. What is
   * left here is the one term only the renderer knows: `closed` is in it for the
   * reason `isTTY` is -- a terminal whose stream has gone is no more a screen
   * than a pipe is.
   */
  function motion(): ReducedMotion {
    return resolveMotion({
      live: terminal.isTTY && !terminal.closed,
      reducedMotion: opts.reducedMotion,
    });
  }

  /**
   * What the media queries are asked about: the screen.
   *
   * The terminal's size rather than the canvas's, and the difference matters in
   * exactly one case, which is the one that would otherwise be a loop. An
   * auto-height canvas is as tall as its content, so resolving
   * `@media (min-height: 10)` against it would let a style decide a height that
   * decides that style. A query means "how much screen is there", which has an
   * answer that nothing in the frame can move.
   */
  const readMedia = (): void => {
    cascade.media = {
      colorLevel: refined.colorLevel ?? opts.colorLevel ?? terminal.colorLevel ?? supportsColor(),
      // and the scheme reads the other way round from the level, which is not an
      // inconsistency: `opts.colorLevel` is what `mountLive()` fills with the
      // environment's own guess, so a reply has to be able to beat it, while
      // nothing fills `opts.colorScheme` except an app that means it.
      //
      // Four sources, and the order is "more specific knowledge about the same
      // question" all the way down. An app that names one may be painting its own
      // background, so it is stating a fact about its output rather than guessing
      // at the terminal. `SIGIL_COLOR_SCHEME` is the user correcting the
      // detection, so it beats the detection and not the app. A reply is the
      // terminal itself. And `COLORFGBG` is what some terminal put in the
      // environment once, which under tmux may not even be this one.
      //
      // Reading the two variables through one `schemeFromEnv()` put the reply
      // *above* the user's override for a commit, because the override was inside
      // the call that sat under `refined`
      colorScheme: scheme(),
      height: Math.max(1, terminal.height),
      reducedMotion: motion(),
      width: Math.max(1, terminal.width),
    };
  };

  /**
   * Publishes a media-context change: reads it again, then `changed()`.
   *
   * What a change implies -- a full re-match, the animator, a layout, a repaint --
   * is the renderer's, in the `changed()` it lent, and it is the same for a resize
   * and for a capability reply because both come through here: the answer to a
   * media query moved. Written once rather than twice for the reason `render()`
   * already gives about two implementations of one thing: the day they part is
   * the day a late reply restyles and a resize does not, or the other way round.
   */
  function publishMedia(): void {
    readMedia();
    context.changed();
  }

  function setColorScheme(next: ColorScheme | undefined): void {
    if (!context.live()) {
      return;
    }
    // asked of the whole chain on both sides, for the reason `detect()` asks it
    // twice: whether this is a *change* is a question about what the media
    // context resolves to, and a scheme named over the one already in force, or
    // cleared under one the chain agrees with, repaints nothing
    const before = scheme();
    chosen = next;
    if (scheme() !== before) {
      publishMedia();
    }
  }

  async function detect(input: InputRouter, options: DetectOptions = {}): Promise<Capabilities> {
    if (!context.live()) {
      // a probe against a renderer that has gone would write a query nothing
      // will read the answer to, and then restyle a tree nobody is painting
      return readCapabilities([]);
    }

    const found = await detectCapabilities(input, {
      ...options,
      // what the environment said, which is the floor a reply may raise and may
      // not lower. Read here rather than in the probe, because this is where the
      // question "what are we resolving at" already has an answer
      colorLevel: options.colorLevel ?? (cascade.media.colorLevel as ColorLevel),
    });

    if (!context.live()) {
      return found;
    }

    // asked again against the level that is on screen *now* rather than only
    // against the one captured before the await, and both halves are the
    // invariant rather than tidiness. `> 0` because the floor may have moved
    // while the probe was out -- a resize re-reads `NO_COLOR`, so a level that was
    // 2 when the query went out can be 0 by the time it comes back, and
    // `refineColorLevel()` only ever saw the old one. `>` because raise-only is
    // the rule, and `!==` would let a reply lower a level a resize had raised
    const level = cascade.media.colorLevel;
    let moved = false;
    if (
      !(opts.pinColorLevel && opts.colorLevel !== undefined) &&
      found.colorLevel !== undefined &&
      level > 0 &&
      found.colorLevel > level
    ) {
      refined = { ...refined, colorLevel: found.colorLevel };
      moved = true;
    }

    // the scheme is the thing this was really built for, and it has no floor to
    // protect: there is no "no scheme" the way there is a level of zero, and what
    // the terminal says about its own background is better evidence than a
    // possibly-stale `COLORFGBG` by definition.
    //
    // **Recorded whatever it says, including when it agrees with what is already on
    // screen**, and that was the bug: a reply was only stored where it *differed*,
    // so a terminal answering light while `COLORFGBG` already said light left
    // nothing behind -- and the next resize, after that variable had gone or
    // changed, fell through to `COLORFGBG` and then to dark over a terminal that
    // had told us the answer.
    //
    // Whether it is a *change* is then a question about the whole chain rather than
    // about the reply, which is why `scheme()` is asked twice. A caller who named
    // one, or a user who forced one, sits above the refinement -- so a reply that
    // disagrees with either of them is recorded and asks for no frame, where
    // comparing the reply to the media context would have spent one on every probe.
    if (found.colorScheme !== undefined) {
      const before = scheme();
      refined = { ...refined, colorScheme: found.colorScheme };
      if (scheme() !== before) {
        moved = true;
      }
    }

    if (moved) {
      publishMedia();
    }

    return found;
  }

  return { detect, publish: publishMedia, read: readMedia, setColorScheme };
}
