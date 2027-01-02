/**
 * Themes: the stylesheet origin between the framework's defaults and the app.
 *
 * Every built-in -- the spinner, the progress bar, the table, the prompts, and
 * the help screen -- draws itself with classes and no colours of its own, and
 * this module holds the sheet that gives those classes their colours. It is
 * parsed at origin `framework`, which is where a browser's user-agent stylesheet
 * sits, and that answers the question the ticket left open: **the defaults are a
 * framework origin rather than an app one.** An app that writes
 * `.sigil-spinner-frame { color: magenta }` beats them with an ordinary rule, no
 * `!important` and no specificity contest, because its own sheet is a later
 * origin -- which is only true because these are not.
 *
 * ```js
 * import { table } from '@ttylabs/sigil/components/table';
 *
 * table(rows, { theme: '.sigil-table-head { color: magenta }' });
 * ```
 *
 * A theme sits between the two: it may restyle every built-in without touching
 * what an app said about its own components, and an app may still override the
 * theme. That is one axis of the cascade doing all three jobs, rather than three
 * mechanisms that have to be kept in agreement.
 */
import { a as frameworkSheet, i as ThemeOptions, n as StyledOptions, o as parseTheme, r as TOKEN_ROLE, s as themedCascade, t as FRAMEWORK_CSS } from "./index-d5c01816.mjs";
export { FRAMEWORK_CSS, StyledOptions, TOKEN_ROLE, ThemeOptions, frameworkSheet, parseTheme, themedCascade };