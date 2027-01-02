import { n as Key } from "./keys-fa601273.mjs";
import { Q as InputStream, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { i as AutocompleteRangeSource } from "./autocomplete-d4fc89a0.mjs";
import { t as MountOptions } from "./mount-072c793e.mjs";
import { t as Choice } from "./prompt-choice-38fe980e.mjs";
import { t as History } from "./repl-history-cb6434bf.mjs";
import { n as Highlighter } from "./token-abc79e87.mjs";
/** Why a REPL ended: Ctrl-C twice on an empty line, or Ctrl-D on one. */
type ReplExit = "eof" | "interrupt";
/** What a footer is: a line of text, an element, or nothing. */
type ReplFooter = string | Element | undefined;
interface ReplProps {
  /**
   * Where the line goes on from when it is cut at the end of a row. Defaults to
   * `'... '`, which is `node`'s.
   */
  continuation?: string;
  /**
   * What is on offer for the word at the caret.
   *
   * Every item is listed in the popup, ranked as the provider ranked it. Which of them
   * **Tab** completes is bash's rule over the ones that begin with the word, compared
   * exactly: one is the completion, several are completed as far as they agree, and if
   * that adds nothing Tab leaves the word and the popup alone. An item that does not
   * begin with it -- a fuzzy match -- is listed and never inserted by Tab, and never
   * counts towards "one" or "as far as they agree". No space is added; put one in an
   * item's value for a completion that wants it.
   *
   * Asked after every edit with the line, the caret and a signal that is aborted
   * the moment the line changes again, so a slow provider never has its answer
   * applied to a line it was not asked about. A provider that answers at once is
   * applied at once; one that returns a promise has the popup closed until it
   * lands. A throw or a rejection closes the popup and goes to `onError`.
   *
   * With a `isContinued()` buffer the line is every line typed so far, joined
   * with `\n`, and the offsets are into that.
   */
  completer?: AutocompleteRangeSource;
  /**
   * A line under the prompt, worked out from what is typed.
   *
   * Called in an effect with the whole line and the caret, so whatever signals it
   * reads are watched too and the footer follows them: a type read off a state
   * the app updates, a usage line, a count. A string is drawn dim, an element as
   * it is, `undefined` is no footer.
   */
  footer?: (line: string, cursor: number) => ReplFooter;
  /**
   * Says which stretches of the line are which tokens, so that it is drawn as code as it
   * is typed: `highlightCode()` from `@ttylabs/sigil/components/highlight` is one.
   *
   * Asked with the **whole text** -- the lines held by `isContinued()` and the one being
   * edited, joined with `\n` -- so a template literal or a block comment that runs over a
   * row is one span, and again for a history entry shown by Ctrl-R or Ctrl-S. It is asked
   * on every edit, so it has to be quick, which is a lexer's property and not a parser's.
   * The submitted line is left in the scrollback in the same colours. A token is drawn in
   * the class and the role `TextArea()` gives it; the dim suggestion after the caret is not
   * highlighted, since it is not what was typed.
   *
   * **A highlighter that throws, or names a token no class can carry, is reported to
   * `onError` once and the line is drawn plain from then on**: a line editor whose colours
   * went wrong is still a line editor, and an error on every keystroke would bury the line.
   */
  highlight?: Highlighter;
  /**
   * Whether to list the keys under the line, as the prompts' footer does.
   * Defaults to `false`.
   */
  help?: boolean;
  /**
   * Where earlier lines are kept. A {@link History} is shared with whoever else
   * holds it; without one the REPL keeps its own in memory.
   */
  history?: History;
  /**
   * Whether Ctrl-R and Ctrl-S search the history. Defaults to `true`.
   *
   * Both go together, since Ctrl-S is the partner of Ctrl-R and one without the other is
   * a search that can only go one way. With `false` neither is the line's: both keys go
   * on to whatever is around it, which is how an app that places a REPL in a bigger
   * screen keeps Ctrl-S for its own save (SIG-808). Up and Down still walk the history.
   */
  historySearch?: boolean;
  /**
   * Whether a line is not finished, so Enter starts another instead of submitting.
   *
   * Given the whole text so far, with the lines joined by `\n`. There is no bracket
   * or quote matching in the REPL: what counts as finished is the app's language
   * and not ours. May be async. A line it throws on is submitted.
   */
  isContinued?: (line: string) => boolean | Promise<boolean>;
  /** The language, handed to `highlight` as its second argument. */
  lang?: string;
  /** How many completions the popup lists at once. Defaults to 8. */
  maxItems?: number;
  /**
   * A key that puts a line break in the line, where Enter would submit it: `'alt+enter'`,
   * spelled as `input.bind()` spells a key, and one key rather than a sequence -- or a list
   * of them, `['shift+enter', 'alt+enter']`, each answering the same way (SIG-859). Without
   * it the line has no key for one, and a line is several rows only by way of
   * `isContinued()` (SIG-855).
   *
   * The line is cut at the caret, and what was before it is held above as a row of its
   * own, which is what `isContinued()` does at the end of one: the whole text is still
   * one history entry and one `onSubmit()`. Alt-Enter is the one that works in every
   * terminal; a plain Shift-Enter arrives as Enter unless the terminal was asked for the
   * keyboard protocol (`runApp({ keyboard: true })`) and granted it, so `'shift+enter'` is
   * not offered by default and is listed beside `'alt+enter'` rather than instead of it.
   * A paste never takes this route -- its line breaks are spaces.
   *
   * Backspace at the start of the line joins it back onto the row above, with the caret at
   * the join (SIG-866); Up and Down do not move into the held rows, which are not edited
   * any other way.
   */
  newline?: readonly string[] | string;
  /**
   * Where the popup opens: `'below'` the line, the default, or `'above'` it (SIG-746).
   *
   * Above is for a layout whose line has room over it and something of its own under
   * it -- a prompt over a help pane, where a popup below would push the pane down. The
   * first item is the one next to the line in either place, so it reads outward from
   * the word, and the keys mirror: Up enters a popup above and moves away from the line,
   * Down moves back and leaves it from the first row, as Down and Up do below. The
   * inline `repl()` takes no `popup`, because its region grows downward from where it
   * started and a popup above would move the line every time it opened.
   */
  popup?: "above" | "below";
  /** Called with the line after every edit that changed it. */
  onChange?: (line: string) => void;
  /**
   * Called with what `completer` or an async `onSubmit` threw. Defaults to
   * `console.error`, which an inline REPL writes above its region.
   */
  onError?: (error: unknown) => void;
  /**
   * Called when the REPL is told to end -- a second Ctrl-C, or Ctrl-D on an empty
   * line. Without it those keys are not the REPL's and go on to whatever is
   * around it, so a layout's own quit still works for Ctrl-C. `runApp()`'s default quit
   * leaves Ctrl-D alone, so a `Repl()` in a full-screen app with no `onExit` **ignores
   * Ctrl-D on an empty line, silently**: leaving is the app's business there, and the
   * component has no way to end it. Pass `onExit` -- `() => app.exit(0)` is what a shell
   * does at end of input -- when the layout is shell-like (SIG-761).
   */
  onExit?: (reason: ReplExit) => void;
  /**
   * Called with the line when Enter finishes it.
   *
   * What the app does with it is the app's. A promise is waited for: the line is
   * cleared at once and keys are held until it settles, and the prompt then comes
   * back. A blank line is not submitted unless `submitBlank` says so.
   */
  onSubmit: (line: string) => unknown;
  /** The host box's own props: a class, a margin, a `flex-grow`. Geometry only. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey" | "onPaste" | "onResize">;
  /** What is drawn before the line. Defaults to `'> '`. */
  prompt?: string;
  /** Whether a blank line is submitted. Defaults to `false`. */
  submitBlank?: boolean;
  /**
   * Whether what Tab would insert is shown dim after the caret, for Right or End to
   * take: the one word that begins with what is typed, or as far as several agree, and
   * nothing where they agree on nothing more. Defaults to `true`.
   */
  suggest?: boolean;
  /**
   * The line. A string is where it starts; a `State<string>` is the line itself:
   * the keys write it, and a write the app makes replaces it, with the caret at
   * the end. Defaults to empty.
   */
  value?: string | State<string>;
  /**
   * How many columns the line takes. Defaults to what the layout gives it.
   */
  width?: number;
}
/** What `createRepl()` hands back: the element, and what a runner needs of it. */
interface ReplController {
  /** The host element, which is the focusable one. */
  readonly element: Element;
  /** The history lines are kept in. */
  readonly history: History;
  /** The line, as a signal the app may also write. */
  readonly line: State<string>;
  /**
   * Freezes the component as left in the scrollback: the prompt and the text, no
   * caret, no popup, no footer, and no key taken. Called once a line is over.
   */
  settle(): void;
  /**
   * Hands over what was typed after the line ended, once, for the next line to take.
   * A runner that mounts one line at a time carries it from one to the next.
   */
  takeTypeAhead(): ReplTypeAhead;
  /** Types what the line before it was handed. */
  typeAhead(items: ReplTypeAhead): void;
}
/** Keys and pastes that came in while a line could not take them. */
type ReplTypeAhead = readonly ({
  key: Key;
  pasted: boolean;
} | {
  paste: string;
})[];
/**
 * Builds a REPL line as an element, and the handle a runner needs.
 *
 * @param props - What to complete, where to keep history, and what to do on Enter.
 * @returns The controller.
 */
declare function createRepl(props: ReplProps): ReplController;
/**
 * A REPL line as an element, for a layout.
 *
 * `onSubmit` is called with the line and the line is cleared: what happens next,
 * and where its output goes, is the app's. A full-screen app puts it in a column
 * under a scroll box of its own output and focuses it.
 *
 * @param props - What to complete, where to keep history, and what to do on Enter.
 * @returns The focusable host element.
 */
declare function Repl(props: ReplProps): Element;
/**
 * A completion provider over a fixed list of words, ranked as the palette ranks.
 *
 * The word is the run of non-space characters the caret is in, and it is what
 * `rankBy()` is given. A string is a word; a `Choice` is a word with a hint.
 *
 * @param words - What may be completed to.
 * @returns A provider for {@link ReplProps.completer}.
 */
declare function wordCompleter(words: readonly (Choice<string> | string)[]): AutocompleteRangeSource;
/** What a command is handed beside its line. */
interface ReplContext {
  /** Ends the REPL once this command returns. */
  exit(): void;
  /** Aborted when the REPL is given up with its `signal`. */
  readonly signal: AbortSignal | undefined;
}
interface ReplOptions extends Omit<MountOptions, "quiet">, AccessibleOptions, Omit<ReplProps, "onExit" | "onSubmit" | "popup" | "props" | "submitBlank" | "value" | "width"> {
  /**
   * The file lines are kept in, shared with every REPL that names it. See
   * `replHistoryFile()` for where an app's belongs, and for the environment variable that
   * lets the person running the app turn it off -- which it does not read for a path you
   * pass yourself. Without one, history lasts as long as this call.
   */
  historyFile?: string;
  /** How many lines of history are kept. Defaults to 1,000. */
  historySize?: number;
  /**
   * Runs a line. The next prompt is drawn when it returns, or resolves.
   *
   * A throw or a rejection is written to stderr as its message and the REPL goes
   * on -- a typo in a command is not the end of the session -- unless `onError`
   * says what to do with it.
   */
  onSubmit: (line: string, context: ReplContext) => unknown;
  /** Where keys come from. Defaults to the terminal's input. */
  stdin?: InputStream;
  /** Ends the REPL, rejecting with the signal's reason, when it aborts. */
  signal?: AbortSignal;
}
/**
 * Reads lines and runs them until the user ends the session.
 *
 * On a terminal each line is a {@link Repl} drawn in a live region at the bottom
 * of the scrollback, with `node`'s keys: Ctrl-C clears the line and a second one
 * on an empty line ends the session, as does Ctrl-D on an empty line. What is
 * logged while the line is up -- by `console`, from any code in the same process -- is
 * written above it and the line is redrawn; a bare `process.stdout.write()` is not the
 * console and is not caught, for the reason `runApp()` records. Print what the REPL
 * itself drew, a captured screen in a test or demo, with `process.stdout.write()` and
 * not `console.log()`, or it is written onto the screen it came from. The submitted
 * line stays in the scrollback as typed, the region is given up, and `onSubmit` runs
 * with the terminal free.
 *
 * **Where nobody is typing** -- input that is not a terminal, or output that is
 * not, or `accessible` -- it reads lines from stdin with no editing, popup or
 * footer, so `echo 'deploy prod' | mycli repl` runs `deploy prod` and ends. No
 * prompt is written to a stdin that is not a terminal, and no history kept.
 *
 * @param opts - How to read and what to run.
 * @returns Settled when the session ends.
 * @throws The signal's reason, if it aborts.
 */
declare function repl(opts: ReplOptions): Promise<void>;
export { ReplFooter as a, createRepl as c, ReplExit as i, repl as l, ReplContext as n, ReplOptions as o, ReplController as r, ReplProps as s, Repl as t, wordCompleter as u };