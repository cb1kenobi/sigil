import { t as Element } from "./index-3696d4eb.mjs";
import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
/** The fields a month grid takes from the caller, whichever face it is drawn with. */
interface CalendarGridOptions {
  /**
   * Days to mark, as `Date`s. Only the day is read, in local time. A marked day
   * carries a `*` after its number, so it survives a terminal with no
   * colour, and the `sigil-calendar-highlight` role besides.
   */
  highlight?: readonly Date[];
  /**
   * The language month and weekday names are written in, as a BCP 47 tag.
   * Defaults to the locale the app's catalog resolved, else the system's.
   */
  locale?: string;
  /**
   * The weekday a row starts on: 0 is Sunday, 1 is Monday, up to 6. Defaults to
   * what the locale says, and to Sunday where the runtime cannot say.
   */
  weekStart?: number;
}
interface CalendarOptions extends CalendarGridOptions, StyledOptions {
  /** Any day in the month to show. Defaults to today. */
  date?: Date;
  /** How far the whole block is indented. Defaults to 0. */
  indent?: number;
  /** The selected day, drawn in reverse and set in `[]`. Defaults to none. */
  selected?: Date;
}
interface PickDateOptions extends CalendarGridOptions, PromptOptions, AccessibleOptions {
  /**
   * The day the cursor starts on. Defaults to today. One outside `min` and `max`
   * is moved to the nearest bound.
   */
  initial?: Date;
  /** The latest day that can be picked, inclusive. */
  max?: Date;
  /** The earliest day that can be picked, inclusive. */
  min?: Date;
  /**
   * An answer to start from: the day the cursor starts on, beating `initial` and
   * pulled into `min` and `max` the same way. One that is not a valid date is
   * dropped rather than refused.
   */
  value?: Date;
}
/** A calendar day. The month is 1-12, as in the parser's `date` type. */
interface Day {
  day: number;
  month: number;
  year: number;
}
/**
 * A day as one number that sorts the way days do.
 *
 * @param d - The day.
 * @returns The key.
 */
declare function dayKey(d: Day): number;
/**
 * A day some months away, in the same position in the month.
 *
 * The day is pulled back to the last day of a shorter month rather than carried
 * into the next, so the 31st of January a month on is the 28th or 29th of
 * February and not a day in March. The year stays inside 0-9999, the range the
 * parser reads.
 *
 * @param d - The day.
 * @param months - How many months to move, negative for earlier.
 * @returns The day.
 */
declare function addMonths(d: Day, months: number): Day;
/** What a grid is told to show. */
interface GridView {
  /** The latest day that may be chosen, as a `dayKey()`. Later days are dimmed. */
  max?: number;
  /** The earliest day that may be chosen, as a `dayKey()`. Earlier days are dimmed. */
  min?: number;
  /** The month, 1-12. */
  month: number;
  /** The selected day, as a `dayKey()`. */
  selected?: number;
  /**
   * Whether to keep all six rows, empty or not. A grid being navigated has to,
   * or the lines under it move as the month changes.
   */
  stable?: boolean;
  year: number;
}
/** A grid built once, which is told what to show as often as that changes. */
interface CalendarGrid {
  element: Element;
  /** The columns it takes, not counting an indent. */
  width: number;
  update(view: GridView): void;
}
/**
 * Builds the grid of a month.
 *
 * Fixed in shape -- a title, a row of weekdays and six rows of seven cells --
 * and changed by writing into the nodes it already has, so a prompt that moves
 * through a month is setting text rather than building a tree per key. A row the
 * month does not use is hidden or left empty, as `stable` says.
 *
 * @param opts - Names, week start and highlighted days.
 * @param indent - Columns to push the whole block right by.
 * @returns The element, and how to change what it shows.
 * @throws As `readConfig()`.
 */
declare function calendarGrid(opts: CalendarGridOptions, indent?: number): CalendarGrid;
/**
 * Builds the element tree for a month.
 *
 * @param opts - The month, the selected day, the highlighted ones.
 * @returns The tree, and the width it was built for.
 */
declare function calendarView(opts?: CalendarOptions): {
  element: Element;
  width: number;
};
/**
 * Draws one month so it can be printed.
 *
 * A facade over `calendarView()`, the way `note()` is over `noteView()`: it
 * returns a string and the caller does the writing, which is also why it
 * ignores `--quiet`.
 *
 * @param opts - The month, the selected day, the highlighted ones.
 * @returns The month, with no trailing newline.
 */
declare function calendar(opts?: CalendarOptions): string;
/**
 * A field of a date prompt. `date()` shows the first three, five or all six,
 * and `pickDate()`'s line form asks for the first three.
 */
type DateField = "day" | "hour" | "minute" | "month" | "second" | "year";
/**
 * A local date-time as the fields a date prompt shows. A `Day` is one, with no
 * clock; a clock field not given is 0.
 */
interface DateParts extends Day {
  hour?: number;
  minute?: number;
  second?: number;
}
/** What an answer is held to besides being a date: the range, and the caller's check. */
interface DateCheck {
  /** The latest answer, inclusive, at the precision shown. */
  max?: DateParts;
  /** The earliest answer, inclusive, at the precision shown. */
  min?: DateParts;
  /** The caller's own check: a string refuses with that message, anything falsy accepts. */
  validate?: (value: Date) => string | undefined | false | Promise<string | undefined | false>;
}
/** How a date prompt writes, reads and judges the fields it shows. */
interface DateFormat {
  /** The fields shown, in ISO order: the order they are drawn, typed and compared. */
  readonly fields: readonly DateField[];
  /** What is drawn in front of each field, which is ISO's separators and nothing else. */
  readonly lead: Readonly<Record<DateField, string>>;
  /** How many digits each field is written with. */
  readonly width: Readonly<Record<DateField, number>>;
  /**
   * Asks for the fields as one line, for a screen reader: `2024-06-15`, or
   * `2024-06-15 13:45` with the clock. Enter alone answers `start`, judged as
   * a typed reply is.
   */
  ask(opts: PromptOptions, start: DateParts, check?: DateCheck): Promise<Date>;
  /**
   * The answer the fields make, or why they make none: the parser's `date`
   * reader, then `min`, then `max`, then `validate`.
   */
  judge(at: DateParts, check?: DateCheck): Promise<Date | string>;
  /** One number that sorts the way the fields do. */
  key(at: DateParts): number;
  /** A field's number, written with its digits. */
  pad(field: DateField, value: number): string;
  /** A `Date` as the fields shown, by the local getters, the rest 0. */
  partsOf(d: Date): Record<DateField, number>;
  /** The fields shown, as they are drawn: `2024-06-15`, `2024-06-15 13:45`. */
  shown(at: DateParts): string;
}
/**
 * How a date prompt writes, reads and judges its fields.
 *
 * This is what `date()` and `pickDate()` share, so that their line forms are one
 * reader: the same picture, the same range and default in the question, the
 * same refusal of a reply of the wrong shape, and the same checks in the same
 * order with the same messages. What a date is stays the parser's `date`
 * reader's to say. See "A calendar" in this directory's AGENTS.md.
 *
 * @param opts - `time` for the hour and minute, `seconds` for the second too,
 *   which implies `time`.
 * @returns The format.
 */
declare function dateFormat(opts?: {
  seconds?: boolean;
  time?: boolean;
}): DateFormat;
/**
 * Asks for a day by moving through a month.
 *
 * The arrow keys move a day or a week, Page Up and Page Down a month, Home and End to the first and last day of the month, and
 * Enter takes the day under the cursor. The answer is that day at local midnight.
 *
 * @param opts - What to ask, the range, and the days to mark.
 * @returns The day.
 */
declare function pickDate(opts: PickDateOptions): Promise<Date>;
export { pickDate as _, DateField as a, Day as c, addMonths as d, calendar as f, dayKey as g, dateFormat as h, DateCheck as i, GridView as l, calendarView as m, CalendarGridOptions as n, DateFormat as o, calendarGrid as p, CalendarOptions as r, DateParts as s, CalendarGrid as t, PickDateOptions as u };