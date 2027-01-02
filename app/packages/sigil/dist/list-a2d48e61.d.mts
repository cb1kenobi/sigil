import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
interface ListOptions extends PromptOptions, AccessibleOptions {
  /**
   * Returned when the line holds no entries. Shown dimmed in the empty field,
   * joined the way `initial` is, unless `placeholder` says otherwise.
   */
  default?: readonly string[];
  /**
   * What the field starts with, editable. A string is the line as it is; an array
   * is joined with the separator, and is refused if splitting that line would not
   * give the array back (an entry holding the separator, say, or one with
   * whitespace around it). Unlike `default`, it is not a fallback.
   */
  initial?: string | readonly string[];
  /**
   * An answer to start from: the field opens holding it joined with the
   * separator, which beats `initial`. One that does not survive being joined and
   * split -- an answer given under another separator, say -- is dropped rather
   * than refused, leaving `initial`.
   */
  value?: readonly string[];
  /** Shown dimmed when nothing has been typed, in place of `default`. */
  placeholder?: string;
  /**
   * What ends one entry and starts the next. A string is matched literally; a
   * `RegExp` is matched wherever it matches, so `/[\s,]+/` takes commas and
   * spaces alike. Defaults to `','`. An empty string is refused: it would split
   * between every character.
   */
  separator?: string | RegExp;
  /**
   * Checks the answer, after the line has been read. Return a string to reject it
   * with that message, or anything falsy to accept. This is where a minimum or a
   * maximum number of entries is enforced.
   */
  validate?: (value: string[]) => string | undefined | false | Promise<string | undefined | false>;
}
/**
 * Reads a line as a list.
 *
 * Every entry is trimmed, and an entry with nothing left in it is dropped, so a
 * trailing comma, a doubled one and a space around either are all the same line:
 * `'a, b,, c,'` is `['a', 'b', 'c']`. An empty line is an empty list rather than
 * `['']`. There is no quoting and no escape -- an entry cannot contain its own
 * separator -- and no de-duplication, because repeating an entry is an answer
 * somebody may have meant and the prompt cannot tell.
 *
 * A `RegExp` separator is read with its flags, except that `g` and `y` are
 * ignored: the whole line is always scanned, from the start. A match with nothing
 * in it is not a separator -- `/\s*\/` would otherwise split between every
 * character -- and a capture group is not an entry, which is what a plain
 * `String.prototype.split()` would make it.
 *
 * @param text - The line.
 * @param separator - What ends an entry. Defaults to `','`.
 * @returns The entries, in order.
 */
declare function splitList(text: string, separator?: string | RegExp): string[];
/**
 * Writes a list as the line that reads back as it.
 *
 * A separator with something in it is followed by a space, because `a, b` is what
 * a person writes and `a,b` is what they would have to un-write; a whitespace
 * separator is used as it is, and a `RegExp` has no text to join with so a comma
 * and a space stand in -- `splitList()` is how a caller finds out the pattern does
 * not take them.
 *
 * @param items - The entries.
 * @param separator - What ends an entry. Defaults to `','`.
 * @returns The line.
 */
declare function joinList(items: readonly string[], separator?: string | RegExp): string;
/**
 * Asks for a list.
 *
 * @param opts - What to ask, and what separates the entries.
 * @returns The entries, trimmed, with the empty ones left out.
 */
declare function list(opts: ListOptions): Promise<string[]>;
export { splitList as i, joinList as n, list as r, ListOptions as t };