/**
 * The published face of `transform.ts`: `@ttylabs/sigil/coerce`.
 *
 * `transform.ts` is the parser's own module and carries more than a reader
 * outside the repository should be promised -- the data type sets, `checkValue()`,
 * `assertChoices()` -- so the entry is this file and not that one. What is
 * re-exported is what an ejected `date()`, `number()`, prompt or command palette
 * needs, and nothing a config schema or an option initializer does.
 *
 * Re-exports only, with no code of its own: there is one `transformValue()`, and
 * an app that coerces with this one gets the answer the parser gives.
 *
 * `envValue()` is the parser's other reading of input: which of a declaration's
 * environment variables answers it, the first that is set and not empty. A
 * prompt answered by an option asks it to tell a flag somebody set through its
 * variable from one nobody said (SIG-719), and an ejected prompt has to import
 * it from somewhere published.
 *
 * `sameValue()` is how a value is compared with a declaration's `choices`, and
 * `choiceToken()` how one of them is spelled, so an ejected prompt and palette
 * agree with the parser about both (SIG-1463).
 */
import { n as sameValue } from "./same-value-7c4b487a.mjs";
import { v as DataType } from "./types-72169566.mjs";
/**
 * The first of these variables that is set to something, by the one rule two
 * readers in this library now share.
 *
 * An empty variable is read as unset rather than as an empty value. `PORT=` in
 * a shell or a `.env` file is how a variable gets left blank, and almost always
 * means "not configured" -- while an empty value is one most data types reject,
 * so honoring it literally would fail over a variable nobody meant to set.
 * `--port=` is still the way to give an empty value deliberately, and that one
 * is not second-guessed.
 *
 * Only the empty string is falsy among the values a variable can hold, so `'0'`
 * and `' '` are both values and are returned. That is the whole rule, and it is
 * here rather than inside the parser because `@ttylabs/sigil/config` reads the
 * environment too: a config setting declaring `env` and an option declaring
 * `env` must not come to disagree about what `PORT=` means, which is the
 * two-readers-of-one-question drift this repository has half a dozen entries
 * about. One function, two callers, and a test that says so.
 *
 * @param env - The environment to read, which the parser takes from its state
 * and config takes from its options so that both are testable.
 * @param names - The variables to try, in order.
 * @returns The first value that is set to something, or `undefined`.
 */
export declare function envValue(env: Record<string, string | undefined>, names: Iterable<string>): string | undefined;
/**
 * The number of days in a month, written out rather than asked of the engine.
 *
 * It was `new Date(Date.UTC(year, month, 0)).getUTCDate()`, and `Date.UTC` maps a
 * year of 0 to 99 onto 1900 to 1999 -- so February of year 0, which is a leap
 * year, was counted with 1900's 28 days and `0000-02-29` was refused. A calendar
 * check that exists to be arithmetic, and independent of what the engine does
 * with a year, cannot read the year through the one primitive that does
 * something to it. The rule is the Gregorian one, proleptic, which is also the
 * rule ECMAScript's `Date` follows for the full four digits `dateRE` admits.
 *
 * Exported for the `date()` prompt, which steps a day against the month it is in
 * and has to agree with the parser about how long that month is.
 *
 * @param year - The full year.
 * @param month - The month, 1-12.
 * @returns The last day of that month.
 */
export declare function daysInMonth(year: number, month: number): number;
/** Reads a string as the declared data type, throwing where the type cannot represent it. */
export declare function transformValue(value: string, type: DataType | string): Date | number | boolean | string | unknown;
/**
 * One declared choice as it has to be typed.
 *
 * A `yesno` coerces `yes` to `true`, so booleans there are reachable only by the
 * words. A `Date` is its ISO string and a `json` choice its JSON text, which are
 * what the parser reads back as the same value (SIG-1463). Everything else is
 * `String()`, which is what the value was written as.
 *
 * @param choice - The declared value.
 * @param type - The data type.
 * @returns The token.
 */
export declare function choiceToken(choice: unknown, type: string): string;
export { sameValue };