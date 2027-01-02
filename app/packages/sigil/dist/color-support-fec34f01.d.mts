/**
 * How much color the destination can render.
 *
 * `0` is not "no terminal", it is "write no escape sequences at all" -- the
 * styler short-circuits and hands the text straight back.
 */
type ColorLevel = 0 | 1 | 2 | 3;
/**
 * What colour detection reads: the environment, the platform, and the stream the output is bound
 * for.
 */
interface ColorSupportOptions {
  /** The environment to read. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /**
   * Whether the destination is a terminal. Defaults to the stream's `isTTY`,
   * and to `false` when there is no stream -- a caller that passes neither is
   * asking about a destination nothing can be assumed about.
   */
  isTTY?: boolean;
  /** The platform to detect for. Defaults to `process.platform`. */
  platform?: string;
  /** The stream the output is bound for. Defaults to `process.stdout`. */
  stream?: {
    isTTY?: boolean;
  };
}
/**
 * Detects the color level of a stream.
 *
 * Precedence, highest first:
 *
 * 1. `FORCE_COLOR` -- `0`/`false` disables, `1`/`true`/empty is 16 colors,
 *    `2` is 256, `3` is truecolor, and anything higher clamps to 3. It wins
 *    over `NO_COLOR` and over the TTY check, because forcing color through a
 *    pipe is the entire reason it exists; a variable exported once in a shell
 *    profile should not be the thing a caller cannot override.
 * 2. `NO_COLOR`, set to anything but the empty string -- disables. This is
 *    the [no-color.org](https://no-color.org) convention.
 * 3. `TERM=dumb` -- disables.
 * 4. Not a TTY -- disables.
 * 5. `COLORTERM`, `TERM_PROGRAM`, `TERM`, and the CI variables, which is
 *    where the level actually comes from on a real terminal.
 *
 * @param opts - The stream and environment to detect for.
 * @returns The detected level.
 */
declare function supportsColor(opts?: ColorSupportOptions): ColorLevel;
export { ColorSupportOptions as n, supportsColor as r, ColorLevel as t };