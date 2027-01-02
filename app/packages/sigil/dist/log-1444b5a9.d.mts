import { t as Element } from "./index-3696d4eb.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
/** The glyph in front of each kind of line. */
interface LogSymbols {
  readonly error: string;
  readonly info: string;
  readonly step: string;
  readonly success: string;
  readonly warn: string;
}
/**
 * Glyphs for a terminal that cannot be trusted with anything but ASCII.
 *
 * Chosen by the caller, the way `LINE` is for a spinner: nothing in here can
 * tell a Latin-1 console from a terminal that draws a checkmark, and a guess
 * that is wrong prints `?` where a status was.
 */
declare const LOG_SYMBOLS_ASCII: LogSymbols;
/**
 * The key-value pairs a line carries after its message.
 *
 * Written in insertion order, and a value that is `undefined` is left out, so
 * `{ host: opts.host }` says nothing when there is no host rather than
 * `host=undefined`.
 */
type LogFields = Readonly<Record<string, unknown>>;
/**
 * How a line is stamped.
 *
 * - `true` or `'time'`: the local time, `18:50:17`.
 * - `'iso'`: the instant in UTC, `2026-10-30T18:50:17.547Z`, which is what a
 *   file that is read on another machine wants.
 * - A function: whatever it returns, with line breaks and control characters
 *   replaced by a space so that a stamp cannot start a second line.
 */
type LogTimestamp = boolean | "iso" | "time" | ((date: Date) => string);
interface LogOptions extends StyledOptions {
  /** Use `LOG_SYMBOLS_ASCII`. Defaults to false. */
  ascii?: boolean;
  /** The clock the timestamps read. Defaults to the system's. */
  now?: () => Date;
  /**
   * Whether this is progress rather than the answer.
   *
   * `true` silences `info`, `success`, `step` and `message`; **`warn` and
   * `error` are never silenced**, because they are not progress. `false` opts
   * out of the process-wide `--quiet` request altogether. Left unset, that
   * request decides.
   */
  quiet?: boolean;
  /** Glyphs to use in place of the defaults, one at a time. */
  symbols?: Partial<LogSymbols>;
  /** The terminal to write through. Defaults to the process's. */
  terminal?: Terminal;
  /** Stamp every line with the time. Off by default. */
  timestamp?: LogTimestamp;
}
interface LogMessageOptions {
  /** Fields to write after the message. */
  fields?: LogFields;
  /** A glyph of the caller's own. Without one the text starts at the margin. */
  symbol?: string;
}
/**
 * Where a stream's text comes from.
 *
 * Chunks may be cut anywhere -- inside a word, inside an escape sequence, inside
 * a multi-byte character -- because that is how a model's tokens and a
 * subprocess's pipe arrive. A `Uint8Array` is decoded as UTF-8, with a character
 * split across two chunks put back together. A bare string is one chunk.
 */
type LogSource = string | Iterable<string | Uint8Array> | AsyncIterable<string | Uint8Array>;
/**
 * The same six lines as `Log`, fed from a source rather than a string.
 *
 * Each returns a promise that settles when the source has been drained and the
 * last line written. A line is written as soon as it is final -- wrapped at the
 * terminal's width, so the last, still-growing line is held until it is full,
 * the text says it ended, or the stream does.
 */
interface LogStream {
  error(source: LogSource): Promise<void>;
  info(source: LogSource): Promise<void>;
  message(source: LogSource, opts?: LogMessageOptions): Promise<void>;
  step(source: LogSource): Promise<void>;
  success(source: LogSource): Promise<void>;
  warn(source: LogSource): Promise<void>;
}
interface Log {
  /** A failure. Written even when the run is quiet. */
  error(message: string, fields?: LogFields): void;
  /** Something worth knowing that is not progress. */
  info(message: string, fields?: LogFields): void;
  /** A line with no level of its own. */
  message(message: string, opts?: LogMessageOptions): void;
  /** The start of a stage of the work. */
  step(message: string, fields?: LogFields): void;
  /** Something finished. */
  success(message: string, fields?: LogFields): void;
  /**
   * Status lines whose text has not all arrived yet: an LLM's answer, a
   * subprocess's output.
   */
  readonly stream: LogStream;
  /** Something is off but the run goes on. Written even when the run is quiet. */
  warn(message: string, fields?: LogFields): void;
}
/**
 * Fields as `key=value` pairs separated by a space.
 *
 * Quoting is `token()`'s, applied to the key as well as the value, so a key
 * cannot carry a line break either. A value that is not a string is written the
 * way it would be in JSON where that is a thing -- an object, an array -- and as
 * `String()` otherwise. An empty result is the empty string, so a caller can ask
 * whether there was anything to write.
 *
 * @param fields - The pairs.
 * @returns The text, one line.
 */
declare function formatLogFields(fields: LogFields | undefined): string;
/** What goes around a message: the time before it and the fields after it. */
interface LogExtras {
  /** The fields, already written by `formatLogFields()`. */
  fields?: string;
  /** The stamp. */
  time?: string;
  /** The width the line is laid out in, which decides whether the fields fit beside the text. */
  width?: number;
}
/**
 * One status line as an element tree.
 *
 * The glyph is its own column and the message a column beside it, so a message
 * that wraps or has several lines of its own keeps its continuation lines under
 * the first one's text rather than back at the margin. That is the box model
 * doing the indent rather than a count of spaces that has to agree with the
 * glyph's width.
 *
 * @param message - The text.
 * @param symbol - The glyph, or nothing for a bare message.
 * @param role - The theme role the glyph is drawn in.
 * @returns The tree.
 */
declare function logView(message: string, symbol: string | undefined, role?: string, extras?: LogExtras): Element;
/**
 * A logger over a terminal.
 *
 * @param opts - Where to write, how it looks, and whether quiet silences it.
 * @returns The logger.
 */
declare function createLog(opts?: LogOptions): Log;
/** The process's logger, writing through the process's terminal. */
declare const log: Log;
export { LogMessageOptions as a, LogStream as c, createLog as d, formatLogFields as f, LogFields as i, LogSymbols as l, logView as m, Log as n, LogOptions as o, log as p, LogExtras as r, LogSource as s, LOG_SYMBOLS_ASCII as t, LogTimestamp as u };