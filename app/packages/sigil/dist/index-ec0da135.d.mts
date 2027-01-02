import { n as ColorSupportOptions, t as ColorLevel } from "./color-support-fec34f01.mjs";
/**
 * The SGR codes the styler exposes by name, as `[open, close]` pairs.
 *
 * The table is written out rather than generated so that it is the spec: the
 * name a consumer types and the number the terminal receives sit on one line,
 * and the type of every style name falls out of the object literal.
 *
 * Closing codes are not all distinct -- `bold` and `dim` both close with 22,
 * every foreground color closes with 39, every background with 49 -- which is
 * why the styler reopens what it owns after any close it finds in the text it
 * was handed.
 */
declare const codes: {
  readonly reset: readonly [0, 0];
  readonly bold: readonly [1, 22];
  readonly dim: readonly [2, 22];
  readonly italic: readonly [3, 23];
  readonly underline: readonly [4, 24];
  readonly inverse: readonly [7, 27];
  readonly hidden: readonly [8, 28];
  readonly strikethrough: readonly [9, 29];
  readonly overline: readonly [53, 55];
  readonly black: readonly [30, 39];
  readonly red: readonly [31, 39];
  readonly green: readonly [32, 39];
  readonly yellow: readonly [33, 39];
  readonly blue: readonly [34, 39];
  readonly magenta: readonly [35, 39];
  readonly cyan: readonly [36, 39];
  readonly white: readonly [37, 39];
  readonly blackBright: readonly [90, 39];
  readonly gray: readonly [90, 39];
  readonly grey: readonly [90, 39];
  readonly redBright: readonly [91, 39];
  readonly greenBright: readonly [92, 39];
  readonly yellowBright: readonly [93, 39];
  readonly blueBright: readonly [94, 39];
  readonly magentaBright: readonly [95, 39];
  readonly cyanBright: readonly [96, 39];
  readonly whiteBright: readonly [97, 39];
  readonly bgBlack: readonly [40, 49];
  readonly bgRed: readonly [41, 49];
  readonly bgGreen: readonly [42, 49];
  readonly bgYellow: readonly [43, 49];
  readonly bgBlue: readonly [44, 49];
  readonly bgMagenta: readonly [45, 49];
  readonly bgCyan: readonly [46, 49];
  readonly bgWhite: readonly [47, 49];
  readonly bgBlackBright: readonly [100, 49];
  readonly bgGray: readonly [100, 49];
  readonly bgGrey: readonly [100, 49];
  readonly bgRedBright: readonly [101, 49];
  readonly bgGreenBright: readonly [102, 49];
  readonly bgYellowBright: readonly [103, 49];
  readonly bgBlueBright: readonly [104, 49];
  readonly bgMagentaBright: readonly [105, 49];
  readonly bgCyanBright: readonly [106, 49];
  readonly bgWhiteBright: readonly [107, 49];
};
/**
 * The escape character, built rather than written as a literal: the formatter
 * normalizes `\u001B` into the raw control character, and a raw control
 * character in source is invisible in an editor and in a diff.
 */
declare const ESC: string;
/**
 * The single-byte C1 form of `ESC [`. Rare, but a sequence written with it is
 * still a sequence, so measuring and stripping have to see it.
 */
declare const CSI: string;
/** Every style name the styler chain accepts. */
type StyleName = keyof typeof codes;
/**
 * A callable style. Every style name is also a property that returns another
 * one with that style added, so `ansi.bold.red` is a styler and
 * `ansi.bold.red('x')` is the styled text.
 */
interface Styler {
  (...text: unknown[]): string;
  /** The 256-color palette, by index. */
  ansi256(code: number): Styler;
  /** The 256-color palette as a background, by index. */
  bgAnsi256(code: number): Styler;
  /** A background color from a hex string, with or without the `#`. */
  bgHex(hex: string): Styler;
  /** A background color from 8-bit channel values. */
  bgRgb(red: number, green: number, blue: number): Styler;
  /** A foreground color from a hex string, with or without the `#`. */
  hex(hex: string): Styler;
  /** A foreground color from 8-bit channel values. */
  rgb(red: number, green: number, blue: number): Styler;
}
/**
 * Every style name as a property that is itself a styler, which is what lets `ansi.bold.red()`
 * chain.
 */
type Styles = { readonly [K in StyleName]: Styler; };
interface Styler extends Styles {}
/**
 * Hex digits as channels: `abc` and `aabbcc` are both `[170, 187, 204]`.
 *
 * The digits only, and `undefined` rather than a throw for anything that is not
 * three or six of them. That is the whole of what the package's hex readers
 * share -- `ansi.hex()`, a stylesheet's `parseColor()` and the screenshot
 * package's colour options -- and everything else is each caller's own rule:
 * whether the `#` is optional or required, whether the text is trimmed first,
 * and which error says it was wrong. Taking the `#` here would decide the first
 * of those for all three, which is why it is left to them.
 *
 * Three digits are doubled, so `#abc` is `#aabbcc` and not `#0a0b0c`. Four and
 * eight digits -- CSS's alpha forms -- are not hex here, because no cell has an
 * alpha channel to put the fourth in and no caller has ever taken them.
 *
 * @param digits - The digits, with any `#` already taken off.
 * @returns The red, green and blue channels on 0-255, or `undefined`.
 */
declare function hexChannels(digits: string): [number, number, number] | undefined;
/**
 * Whether a stream's terminal turns an OSC 8 sequence into a link.
 *
 * Read off the environment rather than asked of the terminal, for the reason
 * `supportsColor()` is: there is no query a terminal answers about OSC 8, and a
 * string being built has no terminal to ask anyway.
 *
 * **An unknown terminal is a no**, and that is the whole of the design. The two
 * ways to be wrong are not the same size. A yes on a terminal that swallows the
 * sequence without drawing a link -- which is what a conforming parser does with
 * an OSC it does not know -- prints the link's words and loses where it pointed,
 * with nothing on screen to say there was a URL at all. A no on a terminal that
 * could have drawn one prints the URL beside the words: longer, and complete. So
 * a terminal is a yes only when it is one known to draw them.
 *
 * Precedence, highest first:
 *
 * 1. `FORCE_HYPERLINK` -- `0` or `false` is no, anything else (the empty string
 *    included) is yes. It wins over the TTY check, for the reason `FORCE_COLOR`
 *    does: forcing the answer through a pipe is what a variable like it is for.
 * 2. `TERM=dumb`, or not a TTY -- no.
 * 3. Inside tmux or screen -- no. tmux passes OSC 8 through only when its own
 *    configuration says so, and nothing in the environment says whether it does.
 * 4. A CI runner -- no. A log viewer is not a terminal, whatever it emulates.
 * 5. The terminals known to draw them: iTerm2 from 3.1, WezTerm, VS Code's
 *    terminal from 1.72, Ghostty, kitty, Windows Terminal, foot, Alacritty from
 *    0.11, Konsole from 21.04, and the VTE family (GNOME Terminal, Tilix, Terminator
 *    and the rest) from 0.50.
 *
 * @param opts - The stream and environment to detect for.
 * @returns Whether to write links as OSC 8.
 */
declare function supportsHyperlinks(opts?: ColorSupportOptions): boolean;
/**
 * Matches one escape sequence, and nothing else.
 *
 * Built fresh per call rather than shared, because a `g` flagged regex carries
 * `lastIndex` and sharing one across calls makes `test()` and `exec()` answer
 * differently depending on what ran before.
 *
 * Exported because removing sequences is not the only thing anything wants to
 * do with them: the wrapper has to find them in order to keep them out of a
 * column count and out of the middle of a line break, which is the opposite of
 * stripping them.
 *
 * @returns The matcher.
 */
declare function matcher(): RegExp;
/**
 * Removes every escape sequence from a string.
 *
 * This is the first half of measuring a styled string honestly -- a sequence
 * occupies no columns at all, so nothing can be measured until they are gone.
 * It is only the first half: what is left is still text whose width is not its
 * length, since a lone control character prints nothing, a combining mark
 * prints on top of what came before, and an East Asian character takes two
 * columns. That is the display-width module's job, not this one's.
 *
 * @param str - The string to strip.
 * @returns The string with no escape sequences left in it.
 */
declare function strip(str: string): string;
/**
 * What `stripWellFormed()` takes as its third argument.
 */
interface StripWellFormedOptions {
  /**
   * How an 8-bit C1 character (U+0080 to U+009F) is read. `'sequence'`, the
   * default, is `strip()`'s reading: U+009B opens a CSI, U+009D an OSC, U+0090 a
   * DCS, and U+009C ends a string, so a C1 introducer that something later ends is
   * a whole sequence and takes the text between. `'text'` removes only the `ESC`
   * form -- `ESC [`, `ESC ]`, `ESC P`, `ESC X`, `ESC ^`, `ESC _` and a two-byte
   * `ESC` sequence -- and replaces every C1 character outside one of those with the
   * replacement, so none of them takes any text. A string sequence opened with `ESC` is then closed
   * by `BEL` or `ESC \` alone, and U+009C inside one is not a terminator.
   *
   * @default 'sequence'
   */
  c1?: "sequence" | "text";
}
/**
 * Removes every escape sequence that is whole, and marks what is not (SIG-710).
 *
 * `strip()` is a terminal's reading, and a terminal that meets a lone `ESC` or a
 * C1 introducer starts waiting for the rest of a sequence: `caf\u009F rest` is a
 * DCS that never ends, so `strip()` answers `caf`. For a string a person wrote,
 * and above all one decoded as Latin-1 when it was UTF-8, where the C1 range is
 * the second byte of ordinary punctuation, that eats the text. This reads the same
 * grammar the other way, as the complete shapes `grammar(true)` names, so
 * what it removes is exactly the sequences `strip()` would remove **that have an
 * end**:
 *
 * - SGR and every other CSI, up to its final byte;
 * - OSC, DCS, SOS, PM and APC, up to a `BEL`, `ESC \` or U+009C terminator;
 * - `ESC`, any intermediates, and the byte it escapes.
 *
 * Anything that matches `strip()`'s pattern and is not that -- an OSC run off the
 * end of the string, or cancelled by `CAN` or `SUB`; a CSI with no final byte;
 * `ESC [` alone; a bare `ESC` -- is one introducer and then text. The
 * introducer is replaced by `replacement` and what follows it is kept, read
 * again, so a second introducer inside it gets the same answer. A C1 character
 * that `strip()` does not treat as an introducer (U+0080 to U+008F, U+0091 to
 * U+0097, U+0099, U+009A and U+009C) starts nothing and is replaced the same way:
 * it is as lone as a lone one gets.
 *
 * Unterminated is decided rather than defaulted, because it is the one case
 * where a sequence is plausibly meant: `ESC ] 0 ; title` cut off at the end of
 * a string. It is not removed. Its introducer is replaced and its parameters
 * stay as text, which is the same answer as `caf\u009D rest` needs and is the
 * safe one -- a string that was meant to be an OSC loses its effect, which a
 * drawn cell had no way to carry out anyway, where one that was never meant to be
 * keeps its words. Two caveats from the grammar rather than from this, both the
 * terminal's own reading: `ESC` followed by a letter is the two-byte sequence
 * `strip()` has always taken, so `ESC x` is removed as a unit, and a C1 introducer
 * is whole as soon as something ends it -- `U+009B`, a space and an `s` are one
 * CSI, and a U+009D that a later U+009C closes is one OSC, so Latin-1 text with
 * a pair of curly quotes in it can still lose the words between them. What this
 * guards is the introducer that nothing ends, not every C1 character -- unless
 * `options.c1` is `'text'`, which reads no C1 character as an introducer at all.
 *
 * @param str - The string.
 * @param replacement - What stands for an introducer that began nothing, such as
 * `'\uFFFD'`. It should be text that cannot continue a sequence: it is read as
 * part of what follows an unended string sequence, so a parameter byte such as
 * `?` can join a C1 CSI there.
 * @param options - `{ c1: 'text' }` reads only the `ESC` form as a sequence and
 * marks every C1 character (SIG-724); see `StripWellFormedOptions`.
 * @returns The string with the whole sequences gone and the rest kept.
 */
declare function stripWellFormed(str: string, replacement: string, options?: StripWellFormedOptions): string;
/**
 * Whether a string holds anything `strip()` might act on: an `ESC`, or a single-byte
 * C1 character (U+0080 to U+009F). That is a superset of what `strip()` removes
 * for -- U+0080 to U+008F open nothing -- and what `stripWellFormed()` marks.
 *
 * This is not `hasAnsi()`. That asks whether a whole sequence is there, and the
 * answer can change when the string is cut: `\u009b12` is a sequence and
 * `\u009b12中` is not, so a slice of a string with no sequence in it can still
 * have one. Every sequence starts with one of these characters, so a string
 * without one is a string that `strip()` leaves alone, and so is every slice of
 * it. That is what a caller measuring a string piece by piece needs to know.
 *
 * @param str - The string to test.
 * @returns `true` when `strip()` may remove something from it or a slice of it.
 */
declare function hasIntroducer(str: string): boolean;
/**
 * Whether a string contains an escape sequence.
 *
 * @param str - The string to test.
 * @returns `true` when at least one sequence is present.
 */
declare function hasAnsi(str: string): boolean;
/**
 * The styler, plus the handful of things that are about the module rather than
 * about one chain.
 */
interface Ansi extends Styler {
  /**
   * How much color is written: `0` none, `1` the basic 16, `2` the 256-color
   * palette, `3` truecolor. Detected on first use; assigning overrides the
   * detection, and assigning `undefined` restores it.
   *
   * The level is read when text is rendered, so lowering it downsamples chains
   * that were built before the change rather than leaving them to write
   * sequences the terminal cannot render.
   *
   * Reading it always answers with a level; only the assignment accepts
   * `undefined`, so a caller never has to guard a read for a value it cannot
   * return.
   */
  get level(): ColorLevel;
  set level(level: ColorLevel | undefined);
  /** Whether a string contains an escape sequence. */
  hasAnsi(str: string): boolean;
  /** Removes every escape sequence from a string. */
  strip(str: string): string;
  /** Detects the color level of a stream. */
  supportsColor(opts?: ColorSupportOptions): ColorLevel;
}
/**
 * Styles terminal output, and takes the styling back out again.
 *
 * Every style name is a property that returns another styler, so styles compose
 * by reading them off one another:
 *
 * ```js
 * ansi.bold.underline('Usage:');
 * ansi.hex('#5f87af')('mycli');
 * ansi.strip(styled); // the same text with nothing left to render
 * ```
 *
 * This instance is bound to `process.stdout`. Anything written somewhere else
 * wants its own, from `createAnsi()`: stderr and stdout are not the same
 * destination, and one of them being redirected says nothing about the other.
 *
 * Nothing here is a dependency: this is the `chalk` and `strip-ansi` that a
 * zero-dependency library cannot install.
 */
declare const ansi: Ansi;
/**
 * What `createAnsi()` takes: the detection options, plus a level to render at in place of
 * detecting one.
 */
interface CreateAnsiOptions extends ColorSupportOptions {
  /**
   * The level to render at, skipping detection. Equivalent to assigning
   * `level` straight after.
   */
  level?: ColorLevel;
}
/**
 * Builds a styler with a color level of its own.
 *
 * The point is a second destination. `ansi` reads `process.stdout`, and a
 * program that also writes to stderr cannot use one level for both: a piped
 * stdout and a stderr still on the terminal are the common case, not the exotic
 * one, and a single level renders one of them wrong.
 *
 * ```js
 * const err = createAnsi({ stream: process.stderr });
 * process.stderr.write(err.red('Something broke') + '\n');
 * ```
 *
 * @param opts - The level to use, or the stream and environment to detect one
 * from.
 * @returns The styler.
 */
declare function createAnsi(opts?: CreateAnsiOptions): Ansi;
export { StyleName as _, StripWellFormedOptions as a, matcher as c, supportsHyperlinks as d, hexChannels as f, ESC as g, CSI as h, createAnsi as i, strip as l, Styles as m, CreateAnsiOptions as n, hasAnsi as o, Styler as p, ansi as r, hasIntroducer as s, Ansi as t, stripWellFormed as u };