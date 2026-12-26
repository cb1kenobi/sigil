/**
 * A REPL: a prompt line that comes back, with history, completion and a footer.
 *
 * Node's `repl` gives a prompt with history and a completion list printed under
 * it, and nowhere to say anything else. This is the same prompt drawn as a
 * component: an editable line, a popup of completions anchored at the word being
 * completed, a dim suggestion after the caret, and a footer the caller fills from
 * the line. It knows nothing about a parser -- `commandRepl()` is where a schema
 * meets it.
 *
 * ```js
 * import { repl, wordCompleter } from '@ttylabs/sigil/components/repl';
 *
 * await repl({
 *   prompt: 'deploy> ',
 *   completer: wordCompleter(['deploy', 'status', 'rollback']),
 *   historyFile: replHistoryFile('mycli'),
 *   footer: (line) => (line.startsWith('deploy') ? 'deploy <env>' : undefined),
 *   onSubmit: async (line, { exit }) => {
 *     if (line === 'quit') {
 *       exit();
 *     } else {
 *       console.log(`ran ${line}`);
 *     }
 *   },
 * });
 * ```
 *
 * **Inline first.** `repl()` draws in a live region at the bottom of the scrollback,
 * the way every prompt here does, and what a command prints goes above it and stays
 * -- as it does in `node`. **The same component is `Repl()`**, an element a layout
 * holds: a full-screen app places it in a column and owns what happens on submit.
 * There is one implementation; the facade is `createRepl()` mounted over an inline
 * canvas, once per line.
 *
 * Per line, rather than one region for the session: the line is a prompt like any
 * other, and when it is submitted it is left in the scrollback as typed and the
 * region is given up. A command that then calls `runApp()`, a prompt or `spawn()`
 * finds the terminal free, so there is nothing to suspend and nothing to evict --
 * and the terminal's own rule (a second claim on the live region evicts the first)
 * still covers the one case left, a prompt raised by a timer while the line is up.
 *
 * `AGENTS.md` has the reasons under "A REPL".
 */

import { box, type Element, type ElementPropsWithout, text as textNode } from '../element/index.js';
import { __ } from '../i18n/index.js';
import {
  canReadKeys,
  createInput,
  hiddenBySheet,
  type InputStream,
  type Key,
  type KeyEvent,
  type PasteEvent,
} from '../input/index.js';
import { createEffect } from '../renderer/index.js';
import { State, untrack } from '../signals/index.js';
import { terminal as defaultTerminal } from '../terminal/index.js';
import { errorMessage } from '../util/error-message.js';
import { graphemes, stringWidth } from '../width/index.js';
import { type AccessibleOptions, promptAsLines } from './accessible.js';
import type { AutocompleteRangeSource } from './autocomplete.js';
import { codeRun } from './code-view.js';
import { captureConsole, createLogRing, type LogEntry } from './console-capture.js';
import {
  boundary,
  deleteAfter,
  deleteBefore,
  type Edit,
  editLine,
  insertAt,
  pastedLine,
  typedText,
} from './editing.js';
import { promptWindow } from './field-layout.js';
import { fuzzyMatch, highlightRuns, rankBy } from './fuzzy.js';
import { keyHelp } from './key-help.js';
import { type Mounted, type MountOptions, mountLive } from './mount.js';
import { refuseOwnedHooks } from './owned-hooks.js';
import {
  type Choice,
  listWindow,
  promptChoice,
  PROMPT_SYMBOLS,
  promptValue,
} from './prompt-choice.js';
import { promptKeys } from './prompt-keys.js';
import { createHistory, type History } from './repl-history.js';
import { type Highlighter, tokensOf } from './token.js';

/** Why a REPL ended: Ctrl-C twice on an empty line, or Ctrl-D on one. */
export type ReplExit = 'eof' | 'interrupt';

/** What a footer is: a line of text, an element, or nothing. */
export type ReplFooter = string | Element | undefined;

export interface ReplProps {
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
  popup?: 'above' | 'below';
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
  props?: ElementPropsWithout<'onFocusChange' | 'onKey' | 'onPaste' | 'onResize'>;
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
export interface ReplController {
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
export type ReplTypeAhead = readonly ({ key: Key; pasted: boolean } | { paste: string })[];

/** A completion on offer, as it is listed and as it is inserted. */
interface Offer {
  readonly hint: string | undefined;
  readonly label: string;
  readonly matched: readonly number[];
  /** What goes where the range was. */
  readonly text: string;
}

/** A control character, which the keys cannot type but an app can write. */
const CONTROL = /\p{Cc}/gu;

/** Anything past ASCII, which is what can be a cluster of more than one code unit. */
const NON_ASCII = /\P{ASCII}/u;

/** A control character, one at a time. */
const ONE_CONTROL = /\p{Cc}/u;

/** A stretch of the line drawn as one thing: the characters, and the token they are. */
interface Run {
  readonly text: string;
  readonly token: string | undefined;
}

/** How much type-ahead is kept while a line cannot take it. */
const QUEUE_LIMIT = 10_000;

/**
 * How much of the front the texts share, by grapheme cluster so that neither a pair nor a
 * base and its combining mark is cut.
 *
 * @param texts - At least one.
 * @returns The longest prefix every one of them has.
 */
function commonPrefix(texts: readonly string[]): string {
  const first = graphemes(texts[0] as string);
  let shared = first.length;
  for (const text of texts.slice(1)) {
    const next = graphemes(text);
    let at = 0;
    while (at < shared && at < next.length && next[at] === first[at]) {
      at++;
    }
    shared = at;
  }
  return first.slice(0, shared).join('');
}

/**
 * Where a history search's query first is in an entry. The one match both the search and
 * its caret are read from, so the two cannot disagree (SIG-1465).
 *
 * Smart case: a query with no capital finds either, as `less` and `rg` do.
 *
 * @returns An offset into `entry` as it is written, or `-1`.
 */
function matchAt(entry: string, query: string): number {
  if (query !== query.toLowerCase()) {
    return entry.indexOf(query);
  }
  const lower = entry.toLowerCase();
  const found = lower.indexOf(query);
  if (found < 0 || lower.length === entry.length) {
    return found;
  }
  // a character that is longer in lower case, such as U+0130: walk back to the entry's own offsets
  let at = 0;
  let passed = 0;
  for (const char of entry) {
    passed += char.toLowerCase().length;
    if (passed > found) {
      break;
    }
    at += char.length;
  }
  return at;
}

/** The columns a popup row's pointer takes, in front of its label. */
const POINTER = 2;

/** How many completions the popup lists when nobody says. */
const MAX_ITEMS = 8;

/** A search of the history that is being typed. */
interface Search {
  /**
   * Where the match is in the entries, `-1` for none, and the number of entries while
   * there is no query to match.
   */
  at: number;
  /** Whether it walks towards the newest entry (Ctrl-S) rather than the oldest (Ctrl-R). */
  forward: boolean;
  /** What was typed. */
  query: string;
  /** The line as it was, for Escape to put back. */
  saved: { held: readonly string[]; value: string; cursor: number };
}

/**
 * Builds a REPL line as an element, and the handle a runner needs.
 *
 * @param props - What to complete, where to keep history, and what to do on Enter.
 * @returns The controller.
 */
export function createRepl(props: ReplProps): ReplController {
  refuseOwnedHooks('Repl', props.props, ['onKey', 'onPaste', 'onFocusChange', 'onResize']);
  if (typeof props.onSubmit !== 'function') {
    throw new TypeError('Expected a REPL onSubmit to be a function');
  }
  if (
    props.value !== undefined &&
    typeof props.value !== 'string' &&
    !(props.value instanceof State)
  ) {
    throw new TypeError('Expected a REPL value to be a string or a State');
  }
  if (props.maxItems !== undefined && !(Number.isInteger(props.maxItems) && props.maxItems > 0)) {
    throw new TypeError('Expected a REPL maxItems to be a positive whole number');
  }
  if (props.width !== undefined && !(Number.isInteger(props.width) && props.width > 0)) {
    throw new TypeError('Expected a REPL width to be a positive whole number');
  }
  if (props.popup !== undefined && props.popup !== 'above' && props.popup !== 'below') {
    throw new TypeError(`Expected a REPL popup to be "above" or "below"`);
  }
  if (props.highlight !== undefined && typeof props.highlight !== 'function') {
    throw new TypeError('Expected a REPL highlight to be a function');
  }
  if (
    props.newline !== undefined &&
    typeof props.newline !== 'string' &&
    !(Array.isArray(props.newline) && props.newline.every((key) => typeof key === 'string'))
  ) {
    throw new TypeError('Expected a REPL newline to be a key name or a list of them');
  }
  if (props.historySearch !== undefined && typeof props.historySearch !== 'boolean') {
    throw new TypeError('Expected a REPL historySearch to be a boolean');
  }
  /** Whether the popup opens over the line rather than under it (SIG-746). */
  const above = props.popup === 'above';

  const history = props.history ?? createHistory();
  const prompt = props.prompt ?? '> ';
  const continuation = props.continuation ?? '... ';
  const maxItems = props.maxItems ?? MAX_ITEMS;
  const suggest = props.suggest ?? true;
  const value = props.value instanceof State ? props.value : new State(props.value ?? '');
  const cursorSignal = new State(0);
  const heldSignal = new State<readonly string[]>([]);

  // --- state ---
  /** The caret, as an offset into the line being edited (not the lines held above it). */
  let cursor = value.get().length;
  cursorSignal.set(cursor);
  /** What the line was as of the last draw, so a write the app made is told apart. */
  let seen = value.get();
  /** The lines already ended with `isContinued()`, above the one being edited. */
  let held: string[] = [];
  /** Where in the history the line was recalled from, or `undefined` for what was typed. */
  let browsing: number | undefined;
  /** What was typed before the history was walked, which Down past the newest restores. */
  let draft: { held: string[]; value: string } | undefined;
  let search: Search | undefined;
  let offers: Offer[] = [];
  /**
   * Whether the provider also offered the word exactly as typed, which is not listed
   * -- offering a word you have typed is no help -- but is a match all the same: with
   * `deploy` and `deploy-all` on offer, `deploy` is two words that agree on `deploy`.
   */
  let exact = false;
  /** The range the offers replace, in the line being edited. */
  let range = { from: 0, to: 0 };
  let active = -1;
  let top = 0;
  /** Whether Escape has put the popup away until the next edit. */
  let dismissed = false;
  /** Whether Tab asked, so the answer is completed by Tab's rule rather than only listed. */
  let forced = false;
  let controller: AbortController | undefined;
  let armed = false;
  let notice: string | undefined;
  let busy = false;
  let settled = false;
  let room = props.width ?? Number.POSITIVE_INFINITY;
  let columns = props.width ?? Number.POSITIVE_INFINITY;
  let drawn = '';
  /** What the popup's rows say, so they are rebuilt only when that changes. */
  let popupRows = '';
  /**
   * What the highlighter said about the last two texts it was asked about, newest first.
   * Two, because a draw over held rows asks about the whole text for them and about the
   * line for the one being edited -- while a history search shows an entry in place of
   * that line -- so one entry would be evicted by the other on every draw (SIG-809).
   */
  let highlighted: { text: string; tokens: (string | undefined)[] | undefined }[] = [];
  /** Whether the highlighter has already failed, which is reported once. */
  let highlightFailed = false;
  /** What each container's runs were built from, so they are rebuilt only when that changes. */
  const built = new WeakMap<Element, string>();

  // --- the tree ---
  const heldBox = box({ class: 'sigil-repl-held', 'flex-direction': 'column' });
  const promptNode = textNode(prompt, {
    class: 'sigil-repl-prompt sigil-accent',
    'flex-shrink': 0,
    'white-space': 'nowrap',
  });
  // the text on either side of the caret is a row of runs, one per token, so that a
  // highlighter can colour it; with none it is a single run
  const before = box({ class: 'sigil-repl-before', 'flex-direction': 'row', 'flex-shrink': 0 });
  const caret = textNode('', { class: 'sigil-repl-caret', 'white-space': 'nowrap' });
  const after = box({ class: 'sigil-repl-after', 'flex-direction': 'row', 'flex-shrink': 0 });
  const field = box(
    {
      class: 'sigil-repl-field',
      'flex-direction': 'row',
      'flex-grow': 1,
      'min-width': 0,
      overflow: 'hidden',
    },
    before,
    caret,
    after
  );
  const row = box({ class: 'sigil-repl-line', 'flex-direction': 'row' }, promptNode, field);
  const popup = box({
    class: 'sigil-repl-popup',
    'flex-direction': 'column',
    'flex-shrink': 0,
  });
  const noticeNode = textNode('', { class: 'sigil-repl-notice sigil-muted', display: 'none' });
  const footerSlot = box({ class: 'sigil-repl-footer', 'flex-direction': 'column' });

  // one table for the keys the REPL answers by name: it is what dispatches them,
  // and what the footer lists, so the two cannot disagree about a key
  const keys = promptKeys<boolean>();
  const hasLine = (): boolean => held.length > 0 || value.get() !== '';
  const ghostText = (): string | undefined => ghost()?.text;
  const popupOpen = (): boolean => offers.length > 0 && !dismissed && search === undefined;

  keys.on('enter', () => submit(), { description: __`run`, priority: 5 });
  if (props.completer !== undefined) {
    keys.on('tab', () => complete(), { description: __`complete`, priority: 4 });
  }
  keys.on('up', () => up(), { description: __`history`, priority: 2 });
  keys.on('down', () => down(), { description: __`history`, priority: 2 });
  if (props.historySearch !== false) {
    keys.on('ctrl+r', () => reverse(), { description: __`search history`, priority: 1 });
    keys.on('ctrl+s', () => forward(), { description: __`search forward`, priority: 1 });
  }
  if (props.newline !== undefined) {
    for (const key of typeof props.newline === 'string' ? [props.newline] : props.newline) {
      keys.on(key, () => breakLine(), { description: __`new line`, priority: 2 });
    }
  }
  keys.on(
    'right',
    () => acceptGhost(),
    () =>
      ghostText() === undefined ? undefined : { description: __`accept suggestion`, priority: 3 }
  );
  keys.on('end', () => acceptGhost());
  keys.on(
    'escape',
    () => dismiss(),
    () => (popupOpen() ? { description: __`close`, priority: 3 } : undefined)
  );
  keys.on('ctrl+c', () => interrupt(), { description: __`clear`, priority: 2 });
  keys.on(
    'ctrl+d',
    () => eof(),
    () => (props.onExit === undefined ? undefined : { description: __`exit`, priority: 2 })
  );

  const helpRow = props.help
    ? box({ class: 'sigil-repl-keys' }, keyHelp(keys, { width: props.width }))
    : undefined;

  const host = box({
    ...props.props,
    // after the caller's, for TextField's reason: the pieces are placed against these
    'flex-direction': 'column',
    focusable: true,
    'min-width': 0,
    ...(props.width === undefined ? {} : { 'flex-shrink': 0, width: props.width }),
  });
  host.addClass('sigil-repl');
  host.append(
    // above the held lines and not between them and the line, so a block being
    // written over several rows is never split by it
    ...(above ? [popup, heldBox, row] : [heldBox, row, popup]),
    noticeNode,
    footerSlot,
    ...(helpRow === undefined ? [] : [helpRow])
  );
  host.onFocusChange = (_, focused): void => {
    caret.toggleClass('sigil-focus', focused);
  };

  // --- the line, as text ---

  /** What is shown for the line: the history match while it is being searched. */
  function shownLine(): { at: number; text: string } {
    if (search !== undefined) {
      const match = search.at >= 0 ? (history.entries[search.at] ?? '') : '';
      const flat = match.replaceAll('\n', ' ');
      // in the entry and not in `flat`, where a space in the query can match a line break
      const at = matchAt(match, search.query);
      return { at: at < 0 ? flat.length : at, text: flat };
    }
    return { at: cursor, text: value.get() };
  }

  /** The whole text, as the app sees it: held lines and the one being edited. */
  function whole(): string {
    return [...held, value.get()].join('\n');
  }

  /** Where the line being edited starts in `whole()`. */
  function base(): number {
    return held.reduce((sum, line) => sum + line.length + 1, 0);
  }

  /** A piece of the line as it is drawn: no control character. */
  const clean = (part: string): string => part.replaceAll(CONTROL, '');

  /**
   * What the highlighter says each code unit of `text` is.
   *
   * @returns A token per code unit, or `undefined` where there is no highlighter, or it
   *   threw and has been reported.
   */
  function tokensFor(text: string): (string | undefined)[] | undefined {
    const { highlight, lang } = props;
    if (highlight === undefined || highlightFailed) {
      return undefined;
    }
    const known = highlighted.find((entry) => entry.text === text);
    if (known !== undefined) {
      // used, so it is the last to go: a search stepping through matches asks about the
      // whole text again between each, and a first-in-first-out cache would have dropped it
      highlighted = [known, ...highlighted.filter((entry) => entry !== known)];
      return known.tokens;
    }
    let tokens: (string | undefined)[] | undefined;
    try {
      tokens = tokensOf(text, highlight(text, lang));
    } catch (error) {
      // reported once, and after the frame: this is called from a draw, and an
      // `onError` that writes to the console is a write into the region being drawn
      highlightFailed = true;
      queueMicrotask(() => fail(error));
    }
    highlighted = [{ text, tokens }, highlighted[0]].filter((entry) => entry !== undefined);
    return tokens;
  }

  /**
   * The runs of `text[from, to)` that share a token, with control characters taken out.
   *
   * @param tokens - A token per code unit of `text`, or `undefined` for one run of none.
   */
  function runsOf(
    text: string,
    tokens: readonly (string | undefined)[] | undefined,
    from: number,
    to: number
  ): Run[] {
    const runs: Run[] = [];
    // a token boundary inside a grapheme cluster would draw the halves as two texts, each
    // fixed in width: an accent lost, a joined emoji split. Text that is ASCII has none
    const plain = !NON_ASCII.test(text);
    // where each cluster ends, found once for the text and not once per run
    const ends = new Set<number>();
    if (!plain) {
      let at = 0;
      for (const cluster of graphemes(text)) {
        at += cluster.length;
        ends.add(at);
      }
    }
    let start = from;
    while (start < to) {
      const token = tokens?.[start];
      let end = start + 1;
      while (end < to && tokens?.[end] === token) {
        end++;
      }
      while (!plain && end < to && !ends.has(end)) {
        end++;
      }
      const piece = clean(text.slice(start, end));
      if (piece !== '') {
        runs.push({ text: piece, token });
      }
      start = end;
    }
    return runs;
  }

  /** Makes `container` hold these runs, building them only when they are not already there. */
  function fill(container: Element, runs: readonly Run[], role?: string): void {
    const said = JSON.stringify([runs, role]);
    if (built.get(container) === said) {
      return;
    }
    built.set(container, said);
    while (container.children.length > 0) {
      container.removeChild(container.children[0] as Element);
    }
    for (const run of runs) {
      container.append(codeRun(run.text, run.token, role === undefined ? {} : { class: role }));
    }
  }

  /**
   * What Tab puts where the word is, by the rule bash completes by.
   *
   * The items that **begin with what is typed**, compared exactly -- case included, as
   * readline does by default -- are the matches. One is the completion; several are
   * completed as far as they agree, and if that is no further than what is typed there
   * is nothing to put and Tab leaves the choice to the popup. An item the provider
   * ranked in without beginning with the word (a fuzzy match) is listed in the popup and
   * is never inserted and never counted: `dpl` offers `deploy` for the user to pick, and
   * a Tab on it does not guess. No space is added after a unique completion, as bash
   * adds one for a command and not for a directory: a provider that wants one puts it in
   * the item's value, and it is then inside the range's replacement like the rest.
   *
   * @returns The text for `line.slice(range.from, range.to)`, or `undefined` for none.
   */
  function tabInsert(): string | undefined {
    if (offers.length === 0) {
      return undefined;
    }
    const typed = value.get().slice(range.from, range.to);
    const matches = offers.filter((offer) => offer.text.startsWith(typed));
    if (matches.length === 0 || exact) {
      // the word itself is one of the matches, and the others begin with it: they
      // agree on exactly what is typed
      return undefined;
    }
    if (matches.length === 1) {
      return (matches[0] as Offer).text;
    }
    const shared = commonPrefix(matches.map((offer) => offer.text));
    return shared.length > typed.length ? shared : undefined;
  }

  /**
   * What the dim suggestion shows: what Tab would insert, after what is typed -- once
   * something is, and where the caret is at the end of the line. Tab also completes an
   * empty word after a space, as bash does, with no suggestion drawn before it: a ghost
   * on every space is noise, and the popup is what shows the choice there.
   */
  function ghost(): { text: string } | undefined {
    const line = value.get();
    if (
      !suggest ||
      search !== undefined ||
      dismissed ||
      offers.length === 0 ||
      cursor !== line.length ||
      range.to !== line.length
    ) {
      return undefined;
    }
    const typed = line.slice(range.from, range.to);
    const insert = tabInsert();
    return typed !== '' && insert !== undefined && insert !== typed
      ? { text: insert.slice(typed.length) }
      : undefined;
  }

  // --- drawing ---

  /**
   * Draws the line, the popup and the notice.
   *
   * @returns Whether the tree changed, which is what `onResize` owes a frame.
   */
  function draw(): boolean {
    const signature: unknown[] = [settled];

    // the lines held above
    signature.push(held);
    syncHeld(held);

    // the prompt: the search's, while there is one
    const label =
      search === undefined
        ? held.length > 0
          ? continuation
          : prompt
        : search.forward
          ? __`(forward search: ${search.query}) `
          : __`(search: ${search.query}) `;
    promptNode.setText(clean(label));
    signature.push(label);

    // the line and the caret, and the suggestion after it
    const shown = shownLine();
    const line = shown.text;
    const tokens =
      search === undefined
        ? tokensFor(whole())?.slice(base(), base() + line.length)
        : tokensFor(line);
    const g = settled ? undefined : ghost();
    let offset = 0;
    if (settled) {
      fill(before, runsOf(line, tokens, 0, line.length));
      caret.setText('');
      fill(after, []);
      caret.toggleClass('sigil-muted', false);
      field.scrollTo(0, 0);
    } else {
      const at = Math.min(shown.at, line.length);
      const head = clean(line.slice(0, at));
      let under: string;
      let tail: Run[];
      if (g !== undefined) {
        // the caret sits on the first character of the suggestion, which is how the
        // placeholder of a text field shows where the next one goes
        const end = boundary(g.text, 0, 1);
        under = g.text.slice(0, end);
        tail = runsOf(g.text, undefined, end, g.text.length);
      } else {
        const rest = clean(line.slice(at));
        const end = boundary(rest, 0, 1);
        under = rest.slice(0, end) || ' ';
        tail = runsOf(line, tokens, at + consumed(line.slice(at), rest.slice(0, end)), line.length);
      }
      fill(before, runsOf(line, tokens, 0, at));
      caret.setText(under);
      fill(after, tail, g === undefined ? undefined : 'sigil-muted');
      caret.toggleClass('sigil-muted', g !== undefined);
      offset = stringWidth(head) - stringWidth(promptWindow(clean(line), at, room).before);
      field.scrollTo(offset, 0);
      signature.push(head, under, JSON.stringify(tail), offset);
    }

    // the popup
    const anchor = drawPopup(offset);
    signature.push(anchor);

    // the notice, which is `node`'s hint about the second Ctrl-C
    const noticed = settled ? undefined : notice;
    noticeNode.setText(noticed ?? '');
    noticeNode.setProps({ display: noticed === undefined ? 'none' : 'flex' });
    signature.push(noticed);

    footerSlot.setProps({ display: settled ? 'none' : 'flex' });
    helpRow?.setProps({ display: settled ? 'none' : 'flex' });

    const next = JSON.stringify(signature);
    const changed = next !== drawn;
    drawn = next;
    return changed;
  }

  /**
   * How many code units of `raw` it takes to get `taken` once control characters are
   * taken out, which is where the rest of the line starts in a text that has them.
   */
  function consumed(raw: string, taken: string): number {
    if (taken === '') {
      return raw.length;
    }
    let seen = 0;
    for (let i = 0; i < raw.length; i++) {
      if (!ONE_CONTROL.test(raw.charAt(i))) {
        seen++;
        if (seen === taken.length) {
          return i + 1;
        }
      }
    }
    return raw.length;
  }

  /** Makes the held rows match the lines held. */
  function syncHeld(lines: readonly string[]): void {
    while (heldBox.children.length > lines.length) {
      heldBox.removeChild(heldBox.children.at(-1) as Element);
    }
    // the highlighter is asked about the whole text, so a block that began on a held
    // row is the same block on the rows after it
    const tokens = lines.length > 0 ? tokensFor([...lines, value.get()].join('\n')) : undefined;
    let start = 0;
    for (let i = 0; i < lines.length; i++) {
      const row = lines[i] as string;
      const runs: Run[] = [
        { text: clean(i === 0 ? prompt : continuation), token: undefined },
        ...runsOf(row, tokens?.slice(start, start + row.length), 0, row.length),
      ];
      start += row.length + 1;
      let existing = heldBox.children[i];
      if (existing === undefined) {
        existing = box({ class: 'sigil-repl-held-line', 'flex-direction': 'row' });
        heldBox.append(existing);
      }
      fill(existing, runs);
    }
  }

  /**
   * Draws the completions under the word they replace.
   *
   * @param offset - How many columns the line is scrolled off the left.
   * @returns What the popup is anchored at, for the signature.
   */
  function drawPopup(offset: number): string {
    if (settled || !popupOpen()) {
      popupRows = '';
      while (popup.children.length > 0) {
        popup.removeChild(popup.children[0] as Element);
      }
      popup.setProps({ display: 'none' });
      return '';
    }
    const rows = Math.max(1, maxItems);
    top = listWindow(offers.length, Math.max(0, active), rows, top);
    const visible = offers.slice(top, top + rows);
    const typed = value.get().slice(range.from, range.to);
    const widest = Math.max(
      ...visible.map(
        (offer) =>
          POINTER + stringWidth(offer.label) + (offer.hint ? 1 + stringWidth(offer.hint) : 0)
      )
    );
    const promptWidth = stringWidth(clean(held.length > 0 ? continuation : prompt));
    // the labels start at the word, as far as the line is scrolled, with the pointer
    // in the two columns before it; pulled back from the right edge where it would
    // not fit, and never left of column zero
    const wanted =
      promptWidth + stringWidth(clean(value.get().slice(0, range.from))) - offset - POINTER;
    const margin = Math.max(0, Math.min(wanted, columns - widest));
    popup.setProps({ display: 'flex', 'margin-left': margin });

    // the rows are rebuilt only when what they say has changed. A resize that moves
    // the margin is told to the layout by `onResize`, which is *during* a layout,
    // and elements built then are ones that layout never placed
    const said = `${top}|${active}|${typed}|${visible.map((offer) => `${offer.label}\u0000${offer.hint ?? ''}`).join('\u0001')}`;
    if (said !== popupRows) {
      popupRows = said;
      while (popup.children.length > 0) {
        popup.removeChild(popup.children[0] as Element);
      }
      const rowsOut = visible.map((offer, i) => offerRow(offer, top + i === active, typed));
      // above the line the first item is the bottom row, the one next to the word
      for (const built of above ? rowsOut.reverse() : rowsOut) {
        popup.append(built);
      }
    }
    return `${margin}|${said}`;
  }

  /** One row of the popup. */
  function offerRow(offer: Offer, isActive: boolean, typed: string): Element {
    const matched =
      offer.matched.length > 0 ? offer.matched : (fuzzyMatch(typed, offer.label)?.matched ?? []);
    return box(
      { class: isActive ? 'sigil-repl-item is-active sigil-accent' : 'sigil-repl-item' },
      textNode(isActive ? `${PROMPT_SYMBOLS.cursor} ` : '  ', {
        class: 'sigil-repl-pointer',
        'white-space': 'nowrap',
      }),
      box(
        { class: 'sigil-repl-label', 'flex-shrink': 0 },
        ...highlightRuns(clean(offer.label), matched).map((run) =>
          textNode(run.text, {
            class: run.on ? 'sigil-repl-match sigil-heading' : '',
            'white-space': 'nowrap',
          })
        )
      ),
      textNode(offer.hint ? clean(offer.hint) : '', {
        class: 'sigil-repl-hint sigil-muted',
        display: offer.hint ? 'flex' : 'none',
        'margin-left': 1,
        'white-space': 'nowrap',
      })
    );
  }

  // --- writing the line ---

  /** Puts the line and the caret where an edit said, and answers whether the line changed. */
  function put(edit: Edit): boolean {
    const changed = edit.value !== value.get();
    cursor = edit.cursor;
    cursorSignal.set(cursor);
    if (changed) {
      seen = edit.value;
      value.set(edit.value);
      props.onChange?.(edit.value);
    }
    return changed;
  }

  /** What an edit to the text asks of the rest: a new history position, and a new question. */
  function edited(): void {
    browsing = undefined;
    draft = undefined;
    dismissed = false;
    ask(false);
  }

  /**
   * Replaces the whole buffer, held lines included, with an entry from the history.
   *
   * @param at - Where the caret goes, as an offset into `entry`. In a held row it goes to the
   *   start of the line. Without it, the end.
   */
  function load(entry: string, at?: number): void {
    const parts = entry.split('\n');
    held = parts.slice(0, -1);
    heldSignal.set(held);
    put({ cursor: (parts.at(-1) as string).length, value: parts.at(-1) as string });
    if (at !== undefined) {
      const start = entry.length - (parts.at(-1) as string).length;
      cursor = Math.max(0, Math.min(at - start, value.get().length));
      cursorSignal.set(cursor);
    }
    closeOffers();
  }

  /** Empties the buffer. */
  function clear(): void {
    held = [];
    heldSignal.set(held);
    put({ cursor: 0, value: '' });
    browsing = undefined;
    draft = undefined;
    closeOffers();
  }

  // --- completion ---

  /** Throws away what is offered and anything still being asked. */
  function closeOffers(): void {
    controller?.abort();
    controller = undefined;
    offers = [];
    exact = false;
    active = -1;
    top = 0;
    forced = false;
  }

  /**
   * Asks the provider about the line as it is now.
   *
   * @param force - Whether Tab asked: the answer is then completed by Tab's rule.
   */
  function ask(force: boolean): void {
    controller?.abort();
    controller = undefined;
    forced = force;
    if (props.completer === undefined || search !== undefined) {
      offers = [];
      return;
    }
    const own = new AbortController();
    controller = own;
    const text = whole();
    const at = base() + cursor;

    let answer: ReturnType<AutocompleteRangeSource>;
    try {
      answer = props.completer(text, at, own.signal);
    } catch (error) {
      offers = [];
      fail(error);
      return;
    }
    if (typeof (answer as PromiseLike<unknown> | undefined)?.then === 'function') {
      // what is on screen is an answer about an earlier line, and applying it would
      // put the wrong word where the caret is -- so it goes until this one lands
      offers = [];
      active = -1;
      (answer as Promise<unknown>).then(
        (result) => {
          // the signal rather than a comparison of lines: "superseded" and "happens
          // to be for the same text" are different, and only the first may not write
          if (!own.signal.aborted && !settled) {
            take(result, text);
            draw();
          }
        },
        (error: unknown) => {
          if (!own.signal.aborted && !settled) {
            fail(error);
          }
        }
      );
    } else {
      take(answer, text);
    }
  }

  /**
   * Takes an answer for the line it was asked about.
   *
   * @param answer - What the provider returned.
   * @param asked - The line it was asked about.
   */
  function take(answer: unknown, asked: string): void {
    const result = answer as
      | { from: number; items: readonly (Choice<string> | string)[]; to: number }
      | undefined;
    offers = [];
    exact = false;
    active = -1;
    if (result === undefined || result === null) {
      return;
    }
    const { from, to } = result;
    if (
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from < 0 ||
      to < from ||
      to > asked.length
    ) {
      fail(
        new TypeError(`A REPL completion range is [${from}, ${to}] over a line of ${asked.length}`)
      );
      return;
    }
    const start = base();
    // a range that reaches into the lines above is one this cannot replace
    if (from < start) {
      return;
    }
    const replaced = asked.slice(from, to);
    const typed = asked.slice(from, base() + cursor);
    range = { from: from - start, to: to - start };
    for (const item of result.items ?? []) {
      const choice = promptChoice<string>(item);
      if (choice.disabled) {
        continue;
      }
      const text = String(promptValue(choice));
      if (text === replaced) {
        exact = true;
        continue;
      }
      offers.push({
        hint: choice.hint,
        label: choice.label,
        matched: fuzzyMatch(typed, choice.label)?.matched ?? [],
        text,
      });
    }
    if (forced) {
      // Tab asked: the answer is what Tab does with it, which is the rule above
      forced = false;
      applyTab();
    }
  }

  /** Reports a failure that is not the REPL's to raise. */
  function fail(error: unknown): void {
    if (props.onError !== undefined) {
      props.onError(error);
    } else {
      console.error(errorMessage(error));
    }
  }

  /** Puts completion `i` where the word was. */
  function accept(i: number): void {
    const offer = offers[i];
    if (offer === undefined) {
      return;
    }
    const line = value.get();
    const next = line.slice(0, range.from) + offer.text + line.slice(range.to);
    closeOffers();
    put({ cursor: range.from + offer.text.length, value: next });
    edited();
  }

  /** Tab's insertion, where there is one. Nothing is put otherwise, and the popup stays. */
  function applyTab(): void {
    const insert = tabInsert();
    if (insert === undefined) {
      return;
    }
    const line = value.get();
    closeOffers();
    put({
      cursor: range.from + insert.length,
      value: line.slice(0, range.from) + insert + line.slice(range.to),
    });
    edited();
  }

  // --- the keys ---

  /** Enter. */
  function submit(): boolean {
    if (popupOpen() && active >= 0) {
      accept(active);
      return true;
    }
    const current = value.get();
    const line = [...held, current].join('\n');
    busy = true;
    const finish = async (): Promise<void> => {
      try {
        let more = false;
        if (props.isContinued !== undefined) {
          try {
            more = await props.isContinued(line);
          } catch {
            // a callback that throws is not a reason to be unable to run the line
            more = false;
          }
        }
        if (more) {
          held = [...held, current];
          heldSignal.set(held);
          put({ cursor: 0, value: '' });
          browsing = undefined;
          closeOffers();
          return;
        }
        closeOffers();
        history.add(line);
        const blank = line.trim() === '';
        if (blank && props.submitBlank !== true) {
          clear();
          return;
        }
        const result = props.onSubmit(line);
        // cleared before the app's work, so a slow command shows the next line
        // empty rather than the one it is running; a runner that settled the
        // component has nothing left to clear
        if (!settled) {
          clear();
        }
        if (typeof (result as PromiseLike<unknown> | undefined)?.then === 'function') {
          try {
            await result;
          } catch (error) {
            fail(error);
          }
        }
      } catch (error) {
        fail(error);
      } finally {
        busy = false;
        draw();
        drain();
      }
    };
    void finish();
    return true;
  }

  /** The `newline` key: cuts the line at the caret and holds what was before it as a row. */
  function breakLine(): boolean {
    const line = value.get();
    held = [...held, line.slice(0, cursor)];
    heldSignal.set(held);
    put({ cursor: 0, value: line.slice(cursor) });
    edited();
    return true;
  }

  /**
   * Backspace at the start of the line, under held rows: the line is joined onto the last
   * held row, which becomes the line again with the caret at the join.
   *
   * It is the inverse of `breakLine()`, and it undoes a row `isContinued()` held in the same
   * way, since the two leave the same thing behind; Enter asks `isContinued()` again.
   */
  function joinUp(): boolean {
    const row = held.at(-1) as string;
    held = held.slice(0, -1);
    heldSignal.set(held);
    put({ cursor: row.length, value: row + value.get() });
    edited();
    return true;
  }

  /** Tab. */
  function complete(): boolean {
    if (popupOpen()) {
      // a row the user moved to is theirs to take; with none, Tab completes by the rule
      // and does not choose for them
      if (active >= 0) {
        accept(active);
      } else {
        applyTab();
      }
      return true;
    }
    dismissed = false;
    ask(true);
    return true;
  }

  /** Up: into a popup above, back out of one below, and otherwise the history. */
  function up(): boolean {
    return above ? intoPopup(-1) : outOfPopup(-1);
  }

  /** Down: into a popup below, back out of one above, and otherwise the history. */
  function down(): boolean {
    return above ? outOfPopup(1) : intoPopup(1);
  }

  /**
   * The key that points from the line into the popup: it enters an open popup and
   * moves away from the line through it, and walks the history when there is none.
   *
   * @param history - Which way the same key walks the history.
   */
  function intoPopup(history: -1 | 1): boolean {
    if (popupOpen()) {
      active = Math.min(offers.length - 1, active + 1);
      return true;
    }
    return step(history);
  }

  /**
   * The key that points from the popup back to the line: it moves towards the line
   * through a popup with a row highlighted and leaves it from the first, and walks
   * the history otherwise.
   *
   * @param history - Which way the same key walks the history.
   */
  function outOfPopup(history: -1 | 1): boolean {
    if (popupOpen() && active >= 0) {
      active -= 1;
      return true;
    }
    return step(history);
  }

  /** One step through the history. */
  function step(by: -1 | 1): boolean {
    // a line being written over several rows is not a place to walk the history
    // from: Up would throw away everything held, and nothing would say so. Nor does
    // Up move into the rows: Backspace at the start of the line is what joins one (SIG-866)
    if (held.length > 0 && browsing === undefined) {
      return true;
    }
    if (browsing === undefined) {
      // what another REPL has run since this prompt was drawn is read now, which is
      // the one moment it matters: the walk is about to start from the newest
      history.sync();
    }
    const entries = history.entries;
    if (entries.length === 0) {
      return true;
    }
    if (browsing === undefined) {
      if (by === 1) {
        return true;
      }
      draft = { held: held, value: value.get() };
      browsing = entries.length;
    }
    const next = browsing + by;
    if (next < 0) {
      return true;
    }
    if (next >= entries.length) {
      // past the newest is what was being typed
      const back = draft;
      browsing = undefined;
      draft = undefined;
      held = back?.held ?? [];
      heldSignal.set(held);
      put({ cursor: (back?.value ?? '').length, value: back?.value ?? '' });
      closeOffers();
      return true;
    }
    browsing = next;
    load(entries[next] as string);
    return true;
  }

  /** Right and End: take the suggestion, where there is one and the caret is past its end. */
  function acceptGhost(): boolean {
    if (ghost() === undefined) {
      return false;
    }
    applyTab();
    return true;
  }

  /** Escape. */
  function dismiss(): boolean {
    if (!popupOpen()) {
      return false;
    }
    dismissed = true;
    return true;
  }

  /** Ctrl-C. */
  function interrupt(): boolean {
    if (search !== undefined) {
      cancelSearch();
      return true;
    }
    if (hasLine()) {
      // `node`'s first Ctrl-C: the line goes, and nothing is armed
      clear();
      armed = false;
      notice = undefined;
      return true;
    }
    if (props.onExit === undefined) {
      return false;
    }
    if (armed) {
      props.onExit('interrupt');
      return true;
    }
    armed = true;
    notice = __`(To exit, press Ctrl+C again or Ctrl+D)`;
    return true;
  }

  /** Ctrl-D: end of input on an empty line, delete under the caret on any other. */
  function eof(): boolean {
    if (!hasLine()) {
      if (props.onExit === undefined) {
        return false;
      }
      props.onExit('eof');
      return true;
    }
    const line = value.get();
    if (put(deleteAfter(line, cursor))) {
      edited();
    }
    return true;
  }

  // --- searching the history ---

  /** Ctrl-R: starts a search, or finds the next older match for the one under way. */
  function reverse(): boolean {
    return searchStep(false);
  }

  /**
   * Ctrl-S: the partner of Ctrl-R. A search that is not under way starts at the **oldest**
   * entry and walks towards the newest, and one that is turns round and finds the next
   * newer match than the one it is on -- which is how a Ctrl-R that went one match too far
   * is walked back. One that went past the last match has none to turn round from and stays
   * failed, as Ctrl-R's own does.
   */
  function forward(): boolean {
    return searchStep(true);
  }

  /** The key of either direction: starts a search, or moves the one under way. */
  function searchStep(towardsNewest: boolean): boolean {
    if (search === undefined) {
      history.sync();
      search = {
        at: history.entries.length,
        forward: towardsNewest,
        query: '',
        saved: { cursor, held, value: value.get() },
      };
      closeOffers();
      searchFrom(towardsNewest ? 0 : search.at - 1);
      return true;
    }
    search.forward = towardsNewest;
    if (search.query !== '' && search.at >= 0) {
      // a search that found nothing stays where it is, as it does for Ctrl-R: the next
      // character looks again from the end it started at
      searchFrom(search.at + (towardsNewest ? 1 : -1));
    }
    return true;
  }

  /** The entry a search of this direction starts at, for a query that is new or changed. */
  function origin(s: Search): number {
    return s.forward ? 0 : history.entries.length - 1;
  }

  /**
   * Finds the first entry holding the query from `from` on, towards the newest in a
   * forward search and towards the oldest otherwise.
   */
  function searchFrom(from: number): void {
    const s = search as Search;
    if (s.query === '') {
      s.at = history.entries.length;
      return;
    }
    const entries = history.entries;
    const matches = (entry: string): boolean => matchAt(entry, s.query) >= 0;
    if (s.forward) {
      for (let i = Math.max(from, 0); i < entries.length; i++) {
        if (matches(entries[i] as string)) {
          s.at = i;
          return;
        }
      }
    } else {
      for (let i = Math.min(from, entries.length - 1); i >= 0; i--) {
        if (matches(entries[i] as string)) {
          s.at = i;
          return;
        }
      }
    }
    s.at = -1;
  }

  /** Leaves the search with the match as the line. */
  function acceptSearch(): void {
    const s = search as Search;
    const { at } = shownLine();
    const match = s.at >= 0 ? history.entries[s.at] : undefined;
    if (match === undefined) {
      // an empty query, or one that found nothing: there is no match to take, and
      // the line is what it was before the search
      cancelSearch();
      return;
    }
    search = undefined;
    browsing = s.at;
    draft = { held: [...s.saved.held], value: s.saved.value };
    load(match, at);
  }

  /** Leaves the search with the line as it was. */
  function cancelSearch(): void {
    const s = search as Search;
    search = undefined;
    held = [...s.saved.held];
    heldSignal.set(held);
    put({ cursor: s.saved.cursor, value: s.saved.value });
  }

  /**
   * A key while a search is under way.
   *
   * @returns `'handled'` if it was the search's, `'accepted'` if it ended the search
   *   and the key goes on to be read as an ordinary one, or `'taken'` for a key
   *   that ended it and is spent.
   */
  function searchKey(k: Key): 'accepted' | 'handled' | 'taken' {
    const s = search as Search;
    if (k.ctrl && k.name === 'r') {
      reverse();
      return 'handled';
    }
    if (k.ctrl && k.name === 's') {
      forward();
      return 'handled';
    }
    if (k.name === 'escape' || (k.ctrl && (k.name === 'g' || k.name === 'c'))) {
      cancelSearch();
      return 'taken';
    }
    if (k.name === 'enter') {
      // the match goes into the line to be looked at, and Enter does not also run
      // it: a search that ran what it found would run it unread
      acceptSearch();
      return 'taken';
    }
    if (k.name === 'backspace' && !k.ctrl && !k.meta) {
      s.query = deleteBefore(s.query, s.query.length).value;
      searchFrom(origin(s));
      return 'handled';
    }
    const typed = typedText(k);
    if (typed !== undefined) {
      s.query += typed;
      // a longer query can still hold in the entry it is on, so it looks from there
      searchFrom(s.at < 0 || s.at >= history.entries.length ? origin(s) : s.at);
      // a failing search keeps looking from the end it started at on the next character
      if (s.at < 0) {
        searchFrom(origin(s));
      }
      return 'handled';
    }
    // any other key ends the search and is then read as if it had been pressed with
    // the match as the line -- an arrow or Ctrl-A is how one edits what was found
    acceptSearch();
    return 'accepted';
  }

  // --- dispatch ---

  /**
   * One key.
   *
   * @returns Whether it was the REPL's, which is whether it goes no further.
   */
  function key(k: Key, pasted: boolean): boolean {
    if (!(k.ctrl && k.name === 'c') && (armed || notice !== undefined)) {
      armed = false;
      notice = undefined;
    }

    if (search !== undefined) {
      const was = searchKey(k);
      if (was !== 'accepted') {
        return true;
      }
    }

    if (k.name === 'enter' && pasted) {
      // a pasted line break is content, never a submission
      if (put(insertAt(value.get(), cursor, ' '))) {
        edited();
      }
      return true;
    }

    const bound = keys.match(k);
    if (bound?.(k)) {
      return true;
    }

    if (k.name === 'backspace' && !k.ctrl && !k.meta && cursor === 0 && held.length > 0) {
      return joinUp();
    }

    const now = value.get();
    const before = cursor;
    const edit = editLine(k, { cursor, value: now });
    if (edit !== undefined) {
      if (put(edit)) {
        edited();
      } else if (cursor !== before) {
        // moved within the line: what was asked was about another place in it
        closeOffers();
        dismissed = false;
      }
      return true;
    }

    const typed = typedText(k);
    if (typed === undefined) {
      return false;
    }
    put(insertAt(now, cursor, typed));
    edited();
    return true;
  }

  /** Puts pasted text in the line, flattened to one. */
  function pasteText(text: string): void {
    armed = false;
    notice = undefined;
    if (search !== undefined) {
      acceptSearch();
    }
    const flat = pastedLine(text);
    if (flat !== '') {
      put(insertAt(value.get(), cursor, flat));
      edited();
    }
  }

  /**
   * What was typed while the line could not take it, in order: a command running, or
   * a line being judged by `isContinued()`. A terminal delivers type-ahead -- or an
   * unbracketed paste -- as one read, and the router dispatches every key of it before
   * the first one's work has finished, so dropping what arrives meanwhile loses the
   * rest of `one\rtwo\r`.
   */
  let queued: ReplTypeAhead = [];

  /** Runs the keys that came in while busy, until one of them makes it busy again. */
  function drain(): void {
    while (queued.length > 0 && !busy && !settled) {
      const next = queued[0] as ReplTypeAhead[number];
      queued = queued.slice(1);
      if ('paste' in next) {
        pasteText(next.paste);
      } else {
        key(next.key, next.pasted);
      }
      draw();
    }
  }

  /**
   * Whether a key is one the line would take if it were free.
   *
   * What is queued while it is busy, and so what it stops: a key that is the app's --
   * a quit key, a function key, a scroll box's PageUp -- goes on to it as it does
   * when the line is idle, rather than being swallowed now and dropped on replay.
   */
  function takes(k: Key): boolean {
    if (!props.onExit && k.ctrl && (k.name === 'd' || k.name === 'c')) {
      return false;
    }
    return (
      keys.match(k) !== undefined ||
      editLine(k, { cursor, value: value.get() }) !== undefined ||
      typedText(k) !== undefined
    );
  }

  host.onKey = (event: KeyEvent): void => {
    if (settled || busy) {
      if (takes(event.key)) {
        if (queued.length < QUEUE_LIMIT) {
          queued = [...queued, { key: event.key, pasted: event.paste }];
        }
        event.stop();
      }
      return;
    }
    if (key(event.key, event.paste)) {
      event.stop();
    }
    draw();
  };

  host.onPaste = (event: PasteEvent): void => {
    if (settled || busy) {
      if (queued.length < QUEUE_LIMIT) {
        queued = [...queued, { paste: event.text }];
      }
      event.stop();
      return;
    }
    pasteText(event.text);
    draw();
    event.stop();
  };

  host.onResize = (element): boolean => {
    const size = element.content ?? element.box;
    columns = size?.width ?? props.width ?? Number.POSITIVE_INFINITY;
    return draw();
  };

  field.onResize = (element): boolean => {
    const size = element.content ?? element.box;
    room = size?.width ?? props.width ?? Number.POSITIVE_INFINITY;
    return draw();
  };

  // a write the app made: nothing says where in the new line the caret belongs, so
  // the end, which is where a typist would be
  createEffect(() => {
    const now = value.get();
    untrack(() => {
      if (now !== seen) {
        seen = now;
        cursor = now.length;
        cursorSignal.set(cursor);
        closeOffers();
      }
      draw();
    });
  });

  // the footer, in an effect so that what it reads is watched
  createEffect(() => {
    if (props.footer === undefined) {
      return;
    }
    const line = [...heldSignal.get(), value.get()].join('\n');
    const at =
      heldSignal.get().reduce((sum, held) => sum + held.length + 1, 0) + cursorSignal.get();
    const made = props.footer(line, at);
    untrack(() => {
      if (typeof made === 'string' || made === undefined) {
        const only = footerSlot.children[0];
        if (made === undefined || made === '') {
          while (footerSlot.children.length > 0) {
            footerSlot.removeChild(footerSlot.children[0] as Element);
          }
        } else if (
          footerSlot.children.length === 1 &&
          only?.text !== undefined &&
          only.type === 'text'
        ) {
          only.setText(made);
        } else {
          while (footerSlot.children.length > 0) {
            footerSlot.removeChild(footerSlot.children[0] as Element);
          }
          footerSlot.append(textNode(made, { class: 'sigil-repl-footer-text sigil-muted' }));
        }
      } else if (footerSlot.children[0] !== made || footerSlot.children.length !== 1) {
        while (footerSlot.children.length > 0) {
          footerSlot.removeChild(footerSlot.children[0] as Element);
        }
        footerSlot.append(made);
      }
    });
  });

  draw();

  return {
    element: host,
    history,
    line: value,
    takeTypeAhead(): ReplTypeAhead {
      const taken = queued;
      queued = [];
      return taken;
    },
    typeAhead(items: ReplTypeAhead): void {
      queued = [...queued, ...items];
      drain();
    },
    settle(): void {
      if (settled) {
        return;
      }
      // what the scrollback keeps is the whole of what was typed, rows and all
      const text = whole();
      held = text.split('\n').slice(0, -1);
      heldSignal.set(held);
      seen = text.split('\n').at(-1) as string;
      value.set(seen);
      closeOffers();
      search = undefined;
      settled = true;
      host.setProp('focusable', false);
      draw();
    },
  };
}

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
export function Repl(props: ReplProps): Element {
  return createRepl(props).element;
}

/**
 * A completion provider over a fixed list of words, ranked as the palette ranks.
 *
 * The word is the run of non-space characters the caret is in, and it is what
 * `rankBy()` is given. A string is a word; a `Choice` is a word with a hint.
 *
 * @param words - What may be completed to.
 * @returns A provider for {@link ReplProps.completer}.
 */
export function wordCompleter(
  words: readonly (Choice<string> | string)[]
): AutocompleteRangeSource {
  const choices = words.map((word) => promptChoice<string>(word));
  return (line, cursor) => {
    const from = line.slice(0, cursor).search(/\S*$/);
    const to = cursor + (/^\S*/.exec(line.slice(cursor))?.[0].length ?? 0);
    const typed = line.slice(from, cursor);
    return {
      from,
      items: rankBy(typed, choices, (choice) => choice.label).map(({ item }) => item),
      to,
    };
  };
}

// --- the facade ---

/** What a command is handed beside its line. */
export interface ReplContext {
  /** Ends the REPL once this command returns. */
  exit(): void;
  /** Aborted when the REPL is given up with its `signal`. */
  readonly signal: AbortSignal | undefined;
}

export interface ReplOptions
  extends
    Omit<MountOptions, 'quiet'>,
    AccessibleOptions,
    Omit<ReplProps, 'onExit' | 'onSubmit' | 'popup' | 'props' | 'submitBlank' | 'value' | 'width'> {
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
export async function repl(opts: ReplOptions): Promise<void> {
  if (typeof opts.onSubmit !== 'function') {
    throw new TypeError('Expected a REPL onSubmit to be a function');
  }
  const terminal = opts.terminal ?? defaultTerminal;
  const stdin = opts.stdin ?? (terminal.stdin as InputStream | undefined);
  const signal = opts.signal;
  signal?.throwIfAborted();

  let ending = false;
  const context: ReplContext = {
    exit(): void {
      ending = true;
    },
    signal,
  };
  const report = (error: unknown): void => {
    if (opts.onError !== undefined) {
      opts.onError(error);
    } else {
      terminal.writeErr(`${errorMessage(error)}\n`);
    }
  };

  /** Runs one line, and says whether the session carries on. */
  async function run(line: string): Promise<boolean> {
    try {
      await opts.onSubmit(line, context);
    } catch (error) {
      report(error);
    }
    signal?.throwIfAborted();
    return !ending;
  }

  if (!canReadKeys({ stdin, terminal }) || promptAsLines(opts)) {
    await lines(opts, terminal, stdin, run);
    return;
  }

  // a history the caller holds is the one used, and `historyFile` is ignored beside it
  const history =
    opts.history ??
    createHistory({
      file: opts.historyFile,
      max: opts.historySize,
      onError: report,
    });
  let ahead: ReplTypeAhead = [];

  for (;;) {
    history.sync();
    const read = await readLine(opts, terminal, stdin as InputStream, history, ahead);
    if (read.exit !== undefined) {
      return;
    }
    ahead = read.ahead;
    // an abort that landed between the line ending and the router being given back
    // is the session given up, and a line it ended is not one to run
    signal?.throwIfAborted();
    if (read.line.trim() === '') {
      continue;
    }
    if (!(await run(read.line))) {
      return;
    }
  }
}

/** One line of an interactive session: what was typed, or why there is no more. */
async function readLine(
  opts: ReplOptions,
  terminal: NonNullable<ReplOptions['terminal']>,
  stdin: InputStream,
  history: History,
  ahead: ReplTypeAhead
): Promise<
  | { ahead?: undefined; exit: ReplExit; line?: undefined }
  | { ahead: ReplTypeAhead; exit?: undefined; line: string }
> {
  return new Promise((resolve, reject) => {
    let done = false;
    let mounted: Mounted | undefined;
    let router: ReturnType<typeof createInput> | undefined;
    let console_: ReturnType<typeof captureConsole> | undefined;
    let controller: ReplController | undefined;
    let leave: (() => void) | undefined;

    /** Gives back everything this line took, in the order it was taken. */
    function giveBack(erase: boolean): void {
      leave?.();
      console_?.restore();
      router?.stop();
      if (erase) {
        mounted?.stop();
      } else {
        mounted?.done();
      }
    }

    function finish(value: { exit: ReplExit } | { line: string }): void {
      if (done) {
        return;
      }
      done = true;
      // what is still being asked of a completer is not wanted once the line is over,
      // whichever way it ended
      try {
        controller?.settle();
        if ('line' in value) {
          mounted?.frame();
        }
      } catch (error) {
        fail(error, true);
        return;
      }
      // after the rest of this read has been dispatched. A router stopped from inside
      // a key's handler drops the keys that arrived behind it in the same read, and
      // the line is settled by now, so they are queued on it for the next line
      queueMicrotask(() => {
        try {
          giveBack('exit' in value);
        } catch (error) {
          reject(error);
          return;
        }
        resolve(
          ('line' in value
            ? { ahead: controller?.takeTypeAhead() ?? [], line: value.line }
            : value) as never
        );
      });
    }

    function fail(error: unknown, already = false): void {
      if (done && !already) {
        return;
      }
      done = true;
      try {
        // so that what a completer is still being asked is aborted on this exit too
        controller?.settle();
      } catch {
        // the line is going either way
      }
      try {
        giveBack(true);
      } finally {
        reject(error);
      }
    }

    try {
      mounted = mountLive(
        () => {
          controller = createRepl({
            ...opts,
            history,
            onExit: (reason) => finish({ exit: reason }),
            onSubmit: (line) => finish({ line }),
            props: undefined,
            submitBlank: true,
            width: Math.max(1, terminal.width),
          });
          // a frame per key, as a prompt draws one: what a key did is on screen
          // before the next is read
          const { element } = controller;
          const onKey = element.onKey as (event: KeyEvent) => void;
          const onPaste = element.onPaste as (event: PasteEvent) => void;
          element.onKey = (event): void => {
            onKey(event);
            mounted?.frame();
          };
          element.onPaste = (event): void => {
            onPaste(event);
            mounted?.frame();
          };
          return controller.element;
        },
        { ...opts, onError: fail, quiet: false, terminal }
      );
    } catch (error) {
      reject(error);
      return;
    }
    if (done) {
      return;
    }

    try {
      router = createInput({
        hiddenBySheet: hiddenBySheet(mounted.cascade),
        root: mounted.renderer.root,
        stdin,
        terminal,
      });
      router.focus.focus((controller as ReplController).element);
    } catch (error) {
      fail(error);
      return;
    }

    const offEnd = router.onEnd((error) => {
      if (error === undefined) {
        finish({ exit: 'eof' });
      } else {
        fail(error);
      }
    });

    // the console while the line is up: a line logged by a timer lands above the
    // region and the region is drawn again under it
    const ring = createLogRing({
      onPush: (entry: LogEntry): void => {
        const to = entry.level === 'warn' || entry.level === 'error' ? 'stderr' : undefined;
        mounted?.backend.write(entry.text, to);
      },
    });
    try {
      console_ = captureConsole(ring);
    } catch (error) {
      // a console that cannot be patched: the line is not drawn without it, and what
      // was taken -- the router, the screen, raw mode -- is given back
      fail(error);
      return;
    }

    const { signal } = opts;
    let offAbort: (() => void) | undefined;
    if (signal !== undefined) {
      const onAbort = (): void => fail(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      offAbort = () => signal.removeEventListener('abort', onAbort);
    }
    leave = (): void => {
      offEnd();
      offAbort?.();
    };

    // what was typed behind the last line's Enter, which that line could not take
    try {
      (controller as ReplController).typeAhead(ahead);
    } catch (error) {
      fail(error);
    }
  });
}

/**
 * The session as lines in: no editing, no popup, no footer.
 *
 * @param opts - What to run and how to continue a line.
 * @param terminal - Where a prompt is written, if anybody is there to read one.
 * @param stdin - Where lines come from.
 * @param run - Runs one line; says whether to go on.
 */
async function lines(
  opts: ReplOptions,
  terminal: NonNullable<ReplOptions['terminal']>,
  stdin: InputStream | undefined,
  run: (line: string) => Promise<boolean>
): Promise<void> {
  if (stdin === undefined) {
    return;
  }
  const { createInterface } = process.getBuiltinModule('node:readline');
  const input = createInterface({ crlfDelay: Infinity, input: stdin as never });
  const typing = Boolean(stdin.isTTY);
  const prompt = opts.prompt ?? '> ';
  const continuation = opts.continuation ?? '... ';
  const { signal } = opts;
  const onAbort = (): void => input.close();
  signal?.addEventListener('abort', onAbort, { once: true });

  let pending: string[] = [];
  try {
    if (typing) {
      terminal.write(prompt);
    }
    for await (const raw of input) {
      const line = [...pending, raw].join('\n');
      let more = false;
      if (opts.isContinued !== undefined) {
        try {
          more = await opts.isContinued(line);
        } catch {
          more = false;
        }
      }
      if (more) {
        pending = [...pending, raw];
        if (typing) {
          terminal.write(continuation);
        }
        continue;
      }
      pending = [];
      if (line.trim() !== '' && !(await run(line))) {
        return;
      }
      if (typing) {
        terminal.write(prompt);
      }
    }
    // the input ended with a line still open: it is what there is, so it runs -- unless
    // it ended because the session was given up, when a half-typed command is not one
    // anybody asked to run
    if (pending.length > 0 && !signal?.aborted) {
      await run(pending.join('\n'));
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    input.close();
  }
  signal?.throwIfAborted();
}
