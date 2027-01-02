import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
interface FilePickerOptions extends PromptOptions, AccessibleOptions {
  /**
   * Pick a directory rather than a file. Defaults to `false`.
   *
   * Files are not listed, and the answer is a directory: Enter on a highlighted
   * one picks it and Right goes into it. The first row is `.`, which is the
   * directory being looked at, so a directory with nothing in it can still be the
   * answer.
   */
  directory?: boolean;
  /**
   * Which files are offered, by extension, with or without the dot. Directories
   * are always offered, because the way to a file is through one.
   *
   * Compared case-insensitively, and a multi-part extension such as `.tar.gz`
   * works because it is a suffix test. The same rule `path()` has.
   */
  extensions?: readonly string[];
  /**
   * Offer dotfiles from the start. Defaults to `false`; `.` shows or hides them
   * while the picker is open.
   */
  hidden?: boolean;
  /**
   * Keep the picker inside `root`: Left and Backspace stop there rather than
   * going to its parent. Defaults to `false`.
   *
   * A navigation rule and not a sandbox -- a link inside `root` that points
   * outside it is followed, so an app that must refuse a path outside a
   * directory checks the answer in `validate`.
   */
  confine?: boolean;
  /**
   * Whether the highlight wraps from one end of the list to the other. Defaults
   * to `true`, as `select()` does.
   */
  loop?: boolean;
  /**
   * The directory the picker starts in. Defaults to the working directory.
   *
   * With `confine`, also the one it cannot leave. A `~` is expanded.
   */
  root?: string;
  /** How many rows the list may take. Defaults to what the terminal has left. */
  rows?: number;
  /**
   * Checks the answer. Return a string to reject it with that message, or
   * anything falsy to accept. Receives the answer in the form it will be
   * returned in: an absolute path.
   */
  validate?: (value: string) => string | undefined | false | Promise<string | undefined | false>;
  /**
   * An answer to start from: a path, so the picker opens in the directory holding
   * it with it highlighted. Dropped -- the picker opens in `root` -- when that
   * directory turns out not to hold it any more, or, with `confine`, when it is
   * outside `root`.
   */
  value?: string;
}
/**
 * Asks for a file by browsing to it.
 *
 * Up and Down move the highlight and wrap; Home, End, Page Up and Page Down go
 * further. **Right goes into a directory and Left comes back out**, landing on
 * the one that was left; Enter goes into a directory too, and chooses a file.
 * Backspace is Left. `.` shows or hides dotfiles. With `directory`, Enter chooses
 * the highlighted directory instead of entering it, and Right is what goes in.
 *
 * Nothing is typed, so there is no field: what is shown beside the question is
 * the directory being looked at, and the answer is an absolute path.
 *
 * @param opts - What to ask, what to offer, and how to check the answer.
 * @returns The path.
 */
declare function filePicker(opts: FilePickerOptions): Promise<string>;
export { filePicker as n, FilePickerOptions as t };