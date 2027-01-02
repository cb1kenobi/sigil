import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
interface EditorOptions extends Omit<PromptOptions, "router"> {
  /**
   * What the file starts with, which the person then edits.
   *
   * Not a fallback for an empty answer the way `textPrompt()`'s is: an editor shows
   * what is in the file, so the default is *visible and editable* rather than
   * implied, and deleting it is how somebody says "nothing". Written as given.
   */
  default?: string;
  /**
   * The command to run, ahead of `$VISUAL` and `$EDITOR`.
   *
   * For an app that keeps its own setting -- git's `core.editor` is the shape.
   * It is a shell command like the variables are, so `code --wait` works and a
   * path with a space in it is quoted the way a shell would want it.
   */
  editor?: string;
  /**
   * Appended to the temporary file's name, so the editor picks a syntax mode:
   * `.md`, `.json`, `.yaml`. Defaults to `.txt`.
   *
   * A suffix rather than a whole name, and one with no path separator in it,
   * because the file lives in a directory made for it and must stay there. Nor
   * a `"`, `%` or `!`, which `cmd.exe` reads inside the quotes the path is put
   * in on Windows -- refused on every platform, so a postfix that works on one
   * works on all of them.
   */
  postfix?: string;
  /**
   * Checks the answer. Return a string to reject it with that message, or
   * anything falsy to accept. A rejected answer is shown under the question, and
   * Enter opens the editor again on exactly what was saved.
   */
  validate?: (value: string) => string | undefined | false | Promise<string | undefined | false>;
  /**
   * An answer to start from: the file opens holding it, the way it would hold
   * `default`. Beats `default`, which is how `group()` re-asks a step with the
   * answer it was given. A value that is not a string is dropped rather than
   * refused, because after going back a stale answer is the ordinary case.
   */
  value?: string;
}
/**
 * Asks for text written in the person's own editor.
 *
 * @param opts - What to ask, what the file starts with, and what it is called.
 * @returns What was saved, with the platform's encoding taken off it.
 */
declare function editor(opts: EditorOptions): Promise<string>;
export { editor as n, EditorOptions as t };