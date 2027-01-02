import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { n as CalendarGridOptions } from "./calendar-c2d1c4ae.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
interface DateOptions extends PromptOptions, AccessibleOptions {
  /**
   * Shows a month grid under the field, with the day the field holds selected.
   * `true` takes the defaults; an object also names the language, the weekday a
   * row starts on and the days to mark. Page Up and Page Down then change the
   * month.
   */
  calendar?: boolean | CalendarGridOptions;
  /** Shows the hour and minute as well. Defaults to `false`: a date. */
  time?: boolean;
  /** Shows the second too, which implies `time`. Defaults to `false`. */
  seconds?: boolean;
  /**
   * Where the field starts. Defaults to now, truncated to what is shown and
   * pulled into `min` and `max`. One given here is taken as it is, so it can
   * start outside the range -- and Enter on it is then an error rather than a
   * quiet move to the nearest bound.
   */
  initial?: Date;
  /**
   * An answer to start from: where the field starts, beating `initial` and taken
   * as it is the same way. One that is not a valid date is dropped rather than
   * refused, leaving `initial` to decide.
   */
  value?: Date;
  /** The earliest answer, inclusive at the precision shown. */
  min?: Date;
  /** The latest answer, inclusive at the precision shown. */
  max?: Date;
  /**
   * Checks the answer. Return a string to reject it with that message, or
   * anything falsy to accept.
   */
  validate?: (value: Date) => string | undefined | false | Promise<string | undefined | false>;
}
/**
 * Asks for a date, or a date and a time.
 *
 * The answer is built as a **local** date-time, the way the parser reads
 * `2024-06-15T12:00:00` with no offset, and the segments are always in ISO order
 * -- year, month, day, then the clock -- whatever the locale.
 *
 * @param opts - What to ask, and the range the answer has to be in.
 * @returns The date.
 */
declare function date(opts: DateOptions): Promise<Date>;
export { date as n, DateOptions as t };