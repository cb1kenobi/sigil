import { h as CanvasBackend } from "./index-138a8d9e.mjs";
import { t as Element } from "./index-3696d4eb.mjs";
import { a as Renderer } from "./index-38605496.mjs";
import { T as Cascade, d as OutputLevel } from "./index-bff6fc29.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
interface MountOptions extends StyledOptions {
  /** Where frames go. Defaults to an inline canvas that follows its content. */
  backend?: CanvasBackend;
  /**
   * Milliseconds between frames. Defaults to the renderer's thirty a second.
   *
   * Worth naming for something that animates faster than that -- and worth
   * naming in a test, where a frame arriving a tick late is the difference
   * between asserting on what was drawn and asserting on when.
   */
  frameMs?: number;
  /** Where a throw from the component or an effect goes. */
  onError?: (error: unknown) => void;
  /**
   * Whether this is progress rather than the answer.
   *
   * The top of `resolveOutput()`'s chain, above the process-wide `--quiet`
   * request. `true` says draw nothing; **`false` says this is not progress at
   * all**, which is how a built-in opts out -- a prompt is a dialogue rather
   * than a progress report, and a silenced one waits forever for an answer to a
   * question nobody was shown.
   *
   * Left unset, the process-wide request decides, which is what makes `--quiet`
   * reach a spinner an app never wired up. A value that is not a boolean is
   * refused rather than read by truthiness, for the reason `resolveOutput()`
   * records: `'false'` is truthy.
   *
   * **A prompt overrides a `true` here**, and deliberately: `run()` writes
   * `quiet: false` after the caller's options for the reason the content box
   * writes `flex-direction` after them -- a silenced dialogue is a question
   * nobody was shown and an answer nobody can give, so it is not the caller's
   * to ask for. `focusable` goes before a caller's props precisely because
   * opting out there is harmless; this is the other half of that call. It
   * **discards** the value rather than reading it, so a prompt cannot refuse a
   * bad one either -- the refusal belongs to whoever asks the fold, and a prompt
   * never does.
   *
   * When that refusal lands differs by component, and that is the lazy mount
   * showing rather than a second rule: `createProgress()` mounts as it is built,
   * so it throws there, while a spinner, a typewriter and a decrypt mount on
   * their first frame or write and throw then.
   */
  quiet?: boolean;
  /** The terminal to draw through. Defaults to the process's. */
  terminal?: Terminal;
}
interface Mounted {
  /** Where frames are going. */
  readonly backend: CanvasBackend;
  /**
   * The cascade the component is drawn through, for a router built over its tree to ask
   * whether an `!important` rule hides an element (SIG-661).
   */
  readonly cascade: Cascade;
  /** Leaves the last frame where it was drawn and gives the screen back. */
  done(): void;
  /** Paints a frame now, whatever the pacing says. */
  frame(): void;
  /**
   * Whether frames are repainted in place and animation is wanted.
   *
   * `resolveOutput()`'s answer read as a boolean: `false` for a pipe, for a
   * file, for a reduced-motion preference and for a quiet run. It is the
   * resolved answer rather than the raw terminal fact, because two values that
   * every reader folds back into one is what this mount stopped handing down.
   */
  readonly live: boolean;
  /** The renderer, for anything that wants the tree or the restyler. */
  readonly renderer: Renderer;
  /** Erases what was drawn and gives the screen back, leaving nothing behind. */
  stop(): void;
  /** Writes a line that stays, above the frame. */
  write(text: string): void;
}
/**
 * What a mount with these options would draw, without mounting anything.
 *
 * `mountLive()` calls this and so does every facade's `write()`, which is the
 * one place in a built-in that writes **without a mount**: there is no frame to
 * put a line above, so the three lazy components write through the terminal
 * directly -- and that was a second writer of the rule, measured, leaking
 * `"leaked\n"` out of `createSpinner({ quiet: true }).write()` and out of every
 * `write()` after a `succeed()`, which is the common one. So the question is
 * asked here, once, with the inputs gathered once: a caller that assembled them
 * itself would be the drift this axis exists to remove.
 *
 * @param opts - The terminal, and whether this is progress at all.
 * @returns How much of what it draws would reach the screen.
 */
declare function mountLevel(opts?: MountOptions): OutputLevel;
/**
 * A lazy component's `write()`: a line above the frame where one is mounted,
 * and through the terminal where nothing has claimed the screen.
 *
 * With no mount there is nothing to write above, and this is the one place a
 * built-in writes without going through a backend -- so it is the one place
 * that has to ask the fold itself. It leaked `"leaked\n"` under quiet before it
 * did: not only before a `start()`, but after every `succeed()`, which clears
 * the mount. Asked *now* rather than frozen, which is the one place a component
 * does not reuse a mount's answer -- and it has to be: a facade built at module
 * scope exists before `main()` has read argv, so a level frozen at construction
 * could never see `--quiet` at all. The mounted branch keeps what its mount
 * resolved, which is what "resolves it once" means.
 *
 * The spinner, the typewriter and the decrypt effect each wrote this out, the
 * second two pointing at the spinner's as the one with the reasons.
 *
 * @param mounted - The component's mount, if it has one right now.
 * @param opts - The terminal, and whether this is progress at all.
 * @param line - The line, with or without its newline.
 */
declare function writeLine(mounted: Mounted | undefined, opts: MountOptions, line: string): void;
/**
 * Mounts a built-in component over an inline canvas.
 *
 * @param build - Builds the tree. Handed how much of what it draws reaches the
 *   screen, because that is a question about what to draw rather than about how
 *   it is drawn.
 * @param opts - The terminal, the theme, the colour level, and whether this is
 *   progress at all.
 * @returns The handle.
 */
declare function mountLive(build: (level: OutputLevel) => Element, opts?: MountOptions): Mounted;
export { writeLine as a, mountLive as i, Mounted as n, mountLevel as r, MountOptions as t };