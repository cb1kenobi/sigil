import { Q as InputStream, Z as InputRouter, t as Element } from "./index-3696d4eb.mjs";
import { n as Key } from "./keys-fa601273.mjs";
import { q as ParseState } from "./types-72169566.mjs";
import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { n as FieldFrame } from "./field-layout-e56ed2aa.mjs";
import { r as KeyHelpSource } from "./key-help-617fe9bd.mjs";
import { t as MountOptions } from "./mount-072c793e.mjs";
import { n as ChoiceEntry, t as Choice } from "./prompt-choice-38fe980e.mjs";
import { t as PromptError } from "./prompt-error-7c6b81b5.mjs";
import { n as Highlighter } from "./token-abc79e87.mjs";
/**
 * Refuses a prompt over an option that cannot be used, naming the prompt.
 *
 * A rejected promise rather than a throw, because every prompt that asks it is
 * an `async`-shaped function a caller awaits: refusing synchronously would be a
 * second way for one prompt to fail. Six prompts wrote it out byte for byte --
 * `editor()`, `list()`, `maskedText()`, `number()`, `selectKey()` and `toggle()`
 * -- each with a comment pointing at another one as the precedent.
 *
 * Both are written through `escapeControls()`, so a `what` that quotes a value
 * needs no escaping of its own, and color in it prints as text.
 *
 * @param message - The prompt's question, which is how a reader finds it.
 * @param what - What is wrong with the options.
 * @returns A promise that rejects with a `PromptError`.
 */
declare function refusePrompt(message: string, what: string): Promise<never>;
interface PromptOptions extends MountOptions {
  /**
   * Whether Escape leaves the prompt to go back a step. Defaults to `false`, where
   * Escape does nothing, as it always has.
   *
   * Given, Escape rejects with a {@link PromptBack} and takes the prompt off the
   * screen, the way Ctrl-C does with a `PromptError`. It is what `group()` hands
   * every step after its first, and it is checked before the prompt's own keys, so
   * no prompt can take Escape back from it. A prompt that draws a key-help footer
   * lists it there.
   */
  back?: boolean;
  /** What is being asked. */
  message: string;
  /**
   * The input router to read keys through. One is built if not given.
   *
   * An app that already owns a router -- a full-screen one, which had to build
   * one to have a focus ring at all -- hands it over here, and the prompt binds
   * to it rather than taking stdin out from under it. That is what makes "one
   * thing owns stdin" true in an app that prompts: a prompt that builds its own
   * is only correct because nothing else is reading at the time, which is the
   * ordinary case and is not every case.
   *
   * A router handed in is not stopped when the prompt is answered. The prompt
   * removes the handlers it added and nothing else, because the router is not
   * its to give back.
   */
  router?: InputRouter;
  /** Where keys come from. Defaults to the terminal's input. */
  stdin?: InputStream;
  /**
   * Gives the prompt up when this aborts, the way Ctrl-C does.
   *
   * The prompt rejects with the signal's own `reason` -- not a `PromptError` --
   * so `AbortSignal.timeout(10_000)` rejects with the `TimeoutError` it always
   * does and a caller tells a timeout from an abort by the name it already knows.
   * The screen, the cursor and stdin are given back exactly as they are on a
   * cancel. A signal that is already aborted rejects before anything is drawn.
   *
   * A timeout with a default is `AbortSignal.timeout()` and a `catch`; there is no
   * `timeout` option, because the signal is the whole of it.
   */
  signal?: AbortSignal;
}
/**
 * A question a prompt hands to whoever is answering for a person who is not at a
 * terminal (SIG-722): the kind of prompt, what it asks, and what it offers.
 */
interface RemoteQuestion {
  /** What a choice list offers, each with the label a person reads. */
  readonly choices?: readonly {
    readonly label: string;
    readonly value: unknown;
  }[];
  /** What Enter alone would have answered, where the prompt has a default. */
  readonly default?: unknown;
  /** Which prompt is asking. */
  readonly kind: "confirm" | "multiselect" | "select" | "text";
  /** The most a multiselect takes. */
  readonly max?: number;
  /** What is being asked. */
  readonly message: string;
  /** The fewest a multiselect takes. */
  readonly min?: number;
}
/**
 * What came back: an answer, or the person declining to give one. A choice is
 * answered by its label, and the prompt maps it back to the choice's value.
 */
type RemoteAnswer = {
  readonly answered: false;
} | {
  readonly answered: true;
  readonly value: unknown;
};
/**
 * Answers a prompt for a person who is not at a terminal, or returns `undefined`
 * to say it cannot ask this question -- the prompt then fails as it does with
 * nobody to ask.
 */
type RemoteAsker = (question: RemoteQuestion) => Promise<RemoteAnswer> | undefined;
/**
 * Has `textPrompt()`, `confirm()`, `select()` and `multiselect()` ask somebody else
 * when there is no terminal to ask on, until the returned function is called
 * (SIG-722).
 *
 * It is what an MCP server puts in a tool call's process so that a prompt
 * becomes an elicitation -- the client asking its own user. A terminal still
 * wins: the asker is consulted only where a prompt could not otherwise ask. A
 * password is never asked this way, because a value that is a secret is one a
 * remote asker must not be handed.
 *
 * @param asker - Asks, or says it cannot.
 * @returns What takes it away again.
 */
declare function askRemotely(asker: RemoteAsker): () => void;
/**
 * Where a prompt's answer can come from instead of a person (SIG-719).
 *
 * A prompt asks a person, and a run with nobody to ask -- an agent, a CI job, a
 * script -- needs a way to answer it anyway and to be told what that way is. So a
 * prompt can name the option or the argument whose value answers it. Given, the
 * prompt is skipped and the value is the answer; not given and with no terminal,
 * the run fails with a usage error that says what to pass, `pass --region
 * <us|eu>`, which is something a caller can act on where "the input is not a
 * terminal" is not.
 */
interface AnsweredByOptions {
  /**
   * The option or argument whose value answers this prompt: an option's spelling,
   * `--region` or `-r`, or an argument's name, `target`. Looked up in `state` the
   * way argv would reach it, so an ancestor's option answers too. One the command
   * does not declare is refused with a `PromptError`, as is one with no `state`.
   *
   * What counts as given is what the user supplied: a value typed in argv, one
   * set through the environment, or a `default` the declaration names, since a
   * default is an answer the author wrote down. A flag's implied `false` is not --
   * nobody said it -- so a `confirm()` answered by `--yes` still asks unless
   * `--yes` or its variable was used, or `--no-yes` where the command declares
   * that twin too -- an undeclared `--no-yes` is not read as negation.
   */
  option?: string;
  /** The parse state of the command that is asking, which `option` is read from. */
  state?: ParseState;
}
interface TextOptions extends PromptOptions, AccessibleOptions, AnsweredByOptions {
  /** Used when the answer is empty. */
  default?: string;
  /**
   * Shown in place of what is typed, for a password. One holding a control character
   * is refused with a `PromptError`.
   */
  mask?: string;
  /** Shown dimmed when nothing has been typed. */
  placeholder?: string;
  /**
   * Checks the answer. Return a string to reject it with that message, or
   * anything falsy to accept.
   */
  validate?: (value: string) => string | undefined | false | Promise<string | undefined | false>;
  /**
   * An answer to start from: the field opens holding it, editable, with the caret
   * at its end. Unlike `default`, it is not a fallback -- emptying the field and
   * pressing Enter answers with `default`, not with this.
   */
  value?: string;
}
interface ConfirmOptions extends PromptOptions, AccessibleOptions, AnsweredByOptions {
  /** What Enter alone means. Defaults to `true`. */
  default?: boolean;
  /** An answer to start from, which is what Enter alone means. Beats `default`. */
  value?: boolean;
}
interface SelectOptions<T> extends PromptOptions, AccessibleOptions, AnsweredByOptions {
  /** What to offer. */
  choices: readonly ChoiceEntry<T>[];
  /**
   * Which one starts highlighted, by index into `choices`. Defaults to 0. A
   * separator or a disabled choice is passed over for the next one on offer.
   */
  initial?: number;
  /**
   * Whether the cursor wraps from one end of the list to the other. Defaults to
   * `true`; `false` stops it at the first and last choice on offer.
   */
  loop?: boolean;
  /**
   * An answer to start from: the choice whose `value` this is starts highlighted,
   * and beats `initial`. Compared the way a `Map` compares keys. A value no choice
   * on offer holds is dropped rather than refused, and `initial` decides instead.
   */
  value?: T;
}
interface MultiselectOptions<T> extends Omit<SelectOptions<T>, "value"> {
  /** Refuse more than this many. Unlimited if omitted. */
  max?: number;
  /** Refuse fewer than this many. Defaults to 0, or 1 when `required`. */
  min?: number;
  /** Refuse an empty selection. Defaults to `false`. Same as `min: 1`. */
  required?: boolean;
  /**
   * An answer to start from: exactly the choices on offer whose `value` is in it
   * start ticked, and every `selected` is ignored. Compared the way a `Map`
   * compares keys; a value no choice on offer holds is dropped. An empty array is
   * an answer of nothing, so nothing starts ticked.
   */
  value?: readonly T[];
}
/**
 * What is wrong with ticking this many, judged against `min` and `max`.
 *
 * Every prompt that ticks several answers asks it -- `multiselect()`,
 * `groupMultiselect()` and both forms of `autocompleteMultiselect()` -- and the
 * words are one set of i18n keys, so they are one function rather than four
 * copies of one sentence. One tick keeps its own message, `Choose at least one`,
 * because translators already carry it. Published as `promptCountComplaint()`.
 *
 * @param count - How many are ticked.
 * @param min - The fewest allowed.
 * @param max - The most allowed.
 * @returns The complaint, or `undefined` if the count is allowed.
 */
declare function countComplaint(count: number, min: number, max: number): string | undefined;
/**
 * The fewest and the most a prompt that ticks several answers allows, read off its
 * options -- or why they are not a pair it can judge a count against.
 *
 * Every prompt that ticks several asks it -- `multiselect()`, `groupMultiselect()`,
 * `gridMultiselect()` and both forms of `autocompleteMultiselect()` -- so that
 * `min`, `max` and `required` mean one thing and are refused in one set of words.
 * `required` is a `min` of 1, and an unset `max` is unlimited. Published as
 * `promptCountBounds()`.
 *
 * Asked rather than compared, because every comparison with `NaN` is false: a `max`
 * of `NaN` would accept any number of choices and say nothing about it.
 *
 * @param opts - The prompt's question and its `min`, `max` and `required`.
 * @returns The bounds, or the error to refuse the prompt with.
 */
declare function countBounds(opts: {
  max?: number;
  message: string;
  min?: number;
  required?: boolean;
}): {
  max: number;
  min: number;
} | PromptError;
/** What a prompt's tree and its key handling are, built together under an owner. */
interface Handlers<T> {
  /**
   * Whether this prompt wants a key `isAbort()` would otherwise take.
   *
   * Only Ctrl-D is ever reachable through this, and only the multiline field
   * asks: that is its submit key, and end of input and "that is my answer" are
   * the same gesture -- a field escaped by the key that submits it has no way
   * out. Ctrl-C is refused above, because an app that cannot be quit because a
   * field swallowed it is the failure the binding order exists to prevent.
   *
   * Absent for the other four prompts, so the abort path they take is the one
   * they always took.
   */
  claims?(k: Key): boolean;
  /** Handles a key. Returning `{ value }` finishes. */
  key(k: Key): Promise<{
    value: T;
  } | void> | ({
    value: T;
  } | void);
  /** Handles pasted text, when the prompt is one that can take a block of it. */
  paste?(text: string): void;
  /** Puts the tree into the form left behind once it is answered. */
  settle(value: T): void;
  /** The tree. */
  view: Element;
}
/**
 * Runs a prompt: a canvas, the one input router, and everything put back
 * whichever way it ends.
 *
 * What used to be here -- raw mode, a `data` listener, a decoder, a held tail
 * and the timer that expires it -- is the router's. What is left is the part that
 * is actually a prompt: a tree, what each key does, and a promise.
 *
 * A router of its own unless one was handed in, and the difference is who gives
 * stdin back: one built here is stopped when the prompt ends, and one handed in
 * is left running with only this prompt's handlers removed. Two prompts at once
 * over two routers would both read every key, which is why an app that has a
 * router passes it.
 *
 * @param opts - Where to read and draw.
 * @param make - Builds the tree and says what each key does. Runs under the
 *   renderer's owner, so the effects it creates are disposed with the prompt.
 * @returns The answer.
 */
declare function run<T>(opts: PromptOptions, make: () => Handlers<T>): Promise<T>;
/**
 * How the head divides the row it is on.
 *
 * Said out loud rather than left to flexing, and the reason has moved. It used to
 * be the one the help template gave: a row's intrinsic height was taken with every
 * child offered the whole content box while placement hands each one a share, so a
 * question measured at the full width and placed in a share of it came out one line
 * tall and the choice list under it was drawn over the rest of the question.
 * SIG-125 closed that in the engine, so no app has to write this subtraction to get
 * a correct layout any more.
 *
 * This survives it for two reasons that were always here. `lines` is the first and
 * it is not about the message at all: the choice list subtracts it to work out how
 * many rows its window has, which is imperative arithmetic no layout answers. And
 * the message is a `min(content, room)` **cap** rather than a share -- what follows
 * it has to start where it ends, so a message that grew into the line would push
 * the caret to the far edge. So the number is computed either way, and the
 * declaration is what keeps the width and the row count one answer.
 *
 * One column is kept back for whatever follows the message, so that a question
 * as long as the terminal still leaves somewhere for the caret to be.
 *
 * @param message - What is being asked.
 * @param room - The columns the whole line has.
 * @returns What the message gets, what is left after it, and how many rows it
 *   takes -- which is what anything drawn *under* the head has to know, and is
 *   worked out here so that the width and the height cannot disagree about it.
 */
declare function headWidths(message: string, room: number, tail?: string): {
  lines: number;
  message: number;
  rest: number;
};
/**
 * The head of a prompt: the mark, the message, and whatever follows them.
 *
 * @param message - What is being asked.
 * @param width - The columns the message gets, from `headWidths()`.
 * @param rest - What follows it.
 * @returns The line, and the mark, which every prompt settles.
 */
declare function promptHead(message: string, width: number, ...rest: Element[]): {
  line: Element;
  mark: Element;
};
/**
 * Whether a tail that has to be drawn whole fits beside the question.
 *
 * `headWidths()` caps what it reserves for a tail at half the line, which is right
 * for a tail that can wrap and wrong for one that cannot: the canvas clips what
 * runs past its edge, so at 20 columns `selectKey()`'s expand line drew
 * `(o/S/d/h` and a date field drew `2024-06-`, and at 40 a date with seconds
 * lost them. Such a tail goes beside the question only where the head leaves it
 * every column it needs, and on a line of its own under the question --
 * `underHead()` -- where it would not. Asked of the same arithmetic the head is
 * laid out by, so the answer cannot disagree with what is drawn.
 *
 * A tail the cap always holds whole needs none of this: `confirm()`'s `(Y/n)` is
 * five columns and is whole down to the 13-column floor.
 *
 * @param message - What is being asked.
 * @param room - The columns the whole line has.
 * @param tail - The tail at its widest.
 * @returns Whether the head would leave the tail whole beside the question.
 */
declare function fitsBeside(message: string, room: number, tail: string): boolean;
/**
 * A tail on a line of its own under the question, where `fitsBeside()` said it
 * would be cut beside it. Indented to where the message starts.
 *
 * @param tail - What could not go beside the question, and whatever settles in
 *   its place.
 * @returns The row to put under the head.
 */
declare function underHead(...tail: Element[]): Element;
/** Where a prompt's answer settles, from `answerSlot()`. */
interface AnswerSlot {
  /** Goes in the head, after the message and whatever follows it. */
  beside: Element;
  /** Settles the answer: on the question's line where it fits there whole, or under it. */
  show(answer: string): void;
  /** Goes straight under the head. Takes no height until an answer is shown in it. */
  under: Element;
}
/**
 * The answer a prompt settles to, in one of two places: beside the question where
 * `answerFits()` says so, and on a row of its own under it, `underHead()`'s, where
 * not. Every prompt that settles to an answer line settles through one of these,
 * so where an answer goes is one rule rather than one per prompt.
 *
 * This one is the public one, `promptAnswerSlot()`, and builds both places up
 * front: its caller puts them in a tree it builds itself. `answerOnDemand()` is
 * what the built-in prompts here use.
 *
 * @param rest - What the head left after the message, from `headWidths()`.
 * @returns The two places, and what settles the answer in one of them.
 */
declare function answerSlot(rest: number): AnswerSlot;
/** Marks the head as answered, which is the only thing every prompt settles. */
declare function answered(mark: Element): void;
/** A line that is shown only when it has something to say. */
declare function note(classes: string): Element;
/**
 * Puts text on a line that hides itself when there is none.
 *
 * @param element - The line.
 * @param text - What it says, or nothing.
 */
declare function setNote(element: Element, text: string | undefined): void;
/**
 * The footer under a prompt: its key table, on one row that never wraps.
 *
 * Indented under the question the way the error line is, and given the columns
 * that leaves. One row at every width -- what does not fit is dropped whole,
 * lowest priority first -- so a prompt reserves exactly one row for it.
 *
 * @param keys - The prompt's key table.
 * @param columns - The terminal's width.
 * @param back - Whether Escape goes back a step, which is the prompt's `back`.
 * @returns The footer, in a box to hide once the prompt is answered.
 */
declare function promptFooter(keys: KeyHelpSource, columns: number, back?: boolean): Element;
/**
 * What a settled answer of several lines leaves in the log: its first line, and
 * how many follow it.
 *
 * One line, which is the house style every prompt here keeps -- `select()` leaves
 * its label and `multiselect()` a comma list. The whole of what was written is the
 * caller's return value, and a log holding a fifty-line paste per prompt is a log
 * nobody reads. Shared by `multiline()` and `editor()`, so the two answers of more
 * than one line cannot come to be summarized two ways.
 *
 * @param written - The answer.
 * @returns The line to leave.
 */
declare function summaryOf(written: string): string;
/**
 * Asks for a line of text.
 *
 * @param opts - What to ask, and how to check the answer.
 * @returns What was typed.
 */
declare function textPrompt(opts: TextOptions): Promise<string>;
/**
 * Asks for a line of text without showing it.
 *
 * @param opts - What to ask.
 * @returns What was typed.
 */
declare function password(opts: TextOptions): Promise<string>;
/**
 * The key that submits a multiline answer, since Enter cannot.
 *
 * A spec rather than a predicate, because the footer the field draws has to say
 * which key it is: a `(k: Key) => boolean` is more flexible and would need a
 * second option beside it for the label, and two options that can disagree
 * about one key is how a prompt comes to tell the reader to press something
 * that does nothing.
 *
 * `{ meta: true, name: 'enter' }` is Alt-Enter, which is also what
 * Escape-then-Enter arrives as when the two are pressed inside
 * `ESCAPE_TIMEOUT` of each other -- so that sequence is reachable without the
 * field having to hold a mode nothing on screen could show.
 */
interface SubmitKey {
  /** Whether Ctrl is held. */
  ctrl?: boolean;
  /** Whether Alt is held, which a terminal sends as a leading `ESC`. */
  meta?: boolean;
  /** The key's name, as `decodeKeys()` names it. */
  name: string;
}
interface MultilineOptions extends PromptOptions, AccessibleOptions {
  /**
   * The most characters the answer may hold, counted as what the caret steps
   * over -- grapheme clusters, with a line break as one. Typing at the limit
   * inserts nothing, a paste is cut to what fits, and a count under the field
   * says how many are left. A whole number of at least one.
   */
  charLimit?: number;
  /**
   * A mark drawn at the start of every row of the field, after the line number
   * when there is one -- `'│ '` or `'> '`. Drawn muted, and never part of the
   * value.
   */
  gutter?: string;
  /**
   * Says which stretches of the value are which tokens, for syntax highlighting.
   * Called with the whole value and `lang` whenever the value changes, and never
   * when only the caret moved. Spans are clipped to the value; where two cover one
   * character the later one wins.
   *
   * `highlightCode()` from `@ttylabs/sigil/components/highlight` is a highlighter
   * for a handful of languages; any function of this shape is one too.
   */
  highlight?: Highlighter;
  /**
   * The language the value is in, handed to `highlight` as its second argument --
   * `'ts'`, `'json'`, `'sh'`. Nothing reads it but the highlighter.
   */
  lang?: string;
  /**
   * Numbers each line of the value down the left of the field. A line soft
   * wrapped over several rows is numbered on its first, and the caret's line is
   * drawn in the ordinary foreground while the rest are muted.
   */
  lineNumbers?: boolean;
  /**
   * What the field starts with, which the person can then edit.
   *
   * There is deliberately no `default`: `textPrompt()` has one because Enter alone is
   * the common gesture there, and here Enter is a newline -- so a field that is
   * meant to come up with something in it comes up with it *visible and
   * editable*, which is the better answer anyway.
   *
   * Its line endings are normalized the way a paste's are, so that the value
   * holds one spelling of a line break and nothing else.
   */
  initial?: string;
  /** Shown dimmed when nothing has been typed. */
  placeholder?: string;
  /**
   * The most rows the field takes before it scrolls. Ten by default, and capped
   * by what the terminal has left under the question.
   *
   * The field *grows* into it rather than starting there: one that reserved ten
   * rows for a one-line answer would hold nine blank rows of the user's
   * scrollback open for the life of the prompt, which is the same argument the
   * auto-height canvas is written for.
   */
  rows?: number;
  /** What submits the answer. Ctrl-D by default. */
  submit?: SubmitKey;
  /**
   * Checks the answer. Return a string to reject it with that message, or
   * anything falsy to accept.
   */
  validate?: (value: string) => string | undefined | false | Promise<string | undefined | false>;
  /**
   * An answer to start from: the field opens holding it, editable, as it does
   * `initial`. Beats `initial`, and is dropped for it when it holds more than
   * `charLimit` allows.
   */
  value?: string;
}
/**
 * The field and its caret, as two `raw` elements over one rectangle.
 *
 * **Two elements because one cannot resolve two styles**, which is the scroll
 * bar's own shape and the decrypt's: the caret carries `.sigil-caret` and is
 * therefore `inverse` through the ordinary cascade, so a theme reaches it where
 * it reaches everything else. At colour level 0 the seven attributes go, so no
 * caret is drawn there at all -- which is the rule the single-line field's caret
 * already follows and is right: a reverse-video caret would be the one sequence
 * `NO_COLOR` could not switch off.
 *
 * **The caret paints at the field's box rather than at its own.** Its insets
 * resolve against the host's padding box, so a `padding` an app writes on the
 * host would otherwise put every caret a column away from the character it
 * marks. Reading the box of the frame it is in is what a `raw` is for.
 *
 * **`drawsText` on both, rather than `selectable: true`.** A `raw` is not
 * selectable unless something says so, which is right for a sparkline and wrong
 * for a field whose cells *are* the text; `drawsText` changes the **default**, so
 * a `selectable={false}` on a pane still reaches the field the way it reaches
 * the texts inside it, where an answer would have beaten it. On the caret layer
 * too, and that is not decoration: it repaints the cluster under the caret, so
 * without it that one cell would be the one character of the field a selection
 * could not copy.
 *
 * A function of a frame rather than part of `multiline()`, so that what it draws
 * is testable with no terminal and no keystrokes -- which is the rule the layout
 * engine and the selector engine already keep, and is the only way to ask what a
 * cell's `selectable` came out as.
 *
 * @param read - The frame to draw: the rows, the window, and the caret.
 * @returns The two elements, the field named first because it is the one in flow.
 */
declare function fieldLayers(read: () => FieldFrame): {
  caret: Element;
  field: Element;
};
/**
 * How many rows a list prompt's list has, once everything above and below it
 * has taken its own.
 *
 * `rowCap()` is the caller's `rows` read the multiline field's way -- `NaN`
 * refused, a fraction floored, `Infinity` passed -- and this bounds it by what
 * the terminal has left, so `rows: Infinity` is "as many as there is room for"
 * rather than a canvas taller than the screen. Never less than one, so a
 * terminal with no room left still shows the row the cursor is on.
 *
 * The path, file-picker, autocomplete, palette, sort, tree and table prompts
 * each wrote the two lines out, the path's and the file picker's byte for byte;
 * what differs between them is only what each one reserves, which is the
 * argument.
 *
 * @param rows - What the caller asked for.
 * @param height - The terminal's height.
 * @param reserved - The rows the question, the footer and anything else take.
 * @returns The rows the list may use.
 */
declare function listRows(rows: number | undefined, height: number, reserved: number): number;
/**
 * Asks for several lines of text.
 *
 * Enter inserts a newline, so submitting is a key of its own -- Ctrl-D by
 * default, and `submit` names another. That is the one thing that *had* to move
 * from `textPrompt()`; everything else here is the same editing rules over a list of
 * lines, shared through `editing.ts` rather than written twice. The caret is
 * painted into the frame rather than by moving the terminal's own cursor, which
 * is what keeps the region's repaint arithmetic honest and is not this ticket's
 * to renegotiate.
 *
 * **A pasted block keeps its line breaks**, which is the deliberate inverse of
 * what `textPrompt()` does with one. The two rules sit next to each other in
 * `editing.ts` so that the inversion is visible rather than discovered: a
 * one-line field flattens a paste because obeying a break there submits half an
 * address, and a multiline field keeps them because keeping them is the entire
 * point of having more than one line.
 *
 * @param opts - What to ask, and how to check the answer.
 * @returns What was typed.
 */
declare function multiline(opts: MultilineOptions): Promise<string>;
/**
 * Asks a yes or no question.
 *
 * @param opts - What to ask.
 * @returns The answer.
 */
declare function confirm(opts: ConfirmOptions): Promise<boolean>;
/**
 * A list whose rows are built only while they are on screen.
 *
 * Only the rows in the window exist (SIG-369, SIG-424). Every row used to be in
 * the tree, `display: none` outside the window, and every key wrote props on all
 * of them -- so a key cost the length of the list rather than the height of the
 * screen. A row that is not drawn is not built, which is what `sort()` and
 * `selectRow()` already do with theirs.
 *
 * Which rows exist is this and nothing else: what a row is made of and how it is
 * drawn belong to the prompt, through `build` and the painter `draw()` is handed.
 * `select()` and `multiselect()` ask it through `choiceRows()`, and
 * `groupMultiselect()`, whose group rows are a third kind of row, asks it
 * directly -- one window over two kinds of row, rather than a group branch in
 * `paintChoices()` or a second copy of the window beside it.
 *
 * Which rows are on screen is the caller's `start` and `room`, from
 * `windowStart()`, since a prompt's rows are a line each. The scroll box's
 * `rowWindow()` is the other answer to that question, in cells, for a list
 * scrolled by offset rather than by a highlight.
 */
interface BuiltRows<R extends {
  row: Element;
}> {
  /** The box the rows are in, holding the ones on screen and nothing else. */
  readonly list: Element;
  /**
   * Puts the window's rows in the list and paints each.
   *
   * The rows that left the window are taken out and the ones that entered it are
   * built in their place, so a key costs the window's height whatever the length
   * of the list. A row that stays on screen is kept rather than rebuilt, and
   * every row on screen is handed to `paint`, the kept ones and the new alike.
   *
   * @param start - The first row on screen.
   * @param room - How many rows the list may take.
   * @param paint - Draws one row, given its index in the list.
   */
  draw(start: number, room: number, paint: (row: R, i: number) => void): void;
}
/**
 * Starts a list whose rows are built as the window reaches them.
 *
 * @param count - How many rows the list has.
 * @param build - Builds the row at an index, once it is on screen.
 * @returns The list, with no row built until `draw()` puts one on screen.
 */
declare function builtRows<R extends {
  row: Element;
}>(count: number, build: (i: number) => R): BuiltRows<R>;
/**
 * Asks for one of a list.
 *
 * @param opts - What to ask and what to offer.
 * @returns The chosen value.
 */
declare function select<T = string>(opts: SelectOptions<T>): Promise<T>;
/**
 * Asks for any number of a list.
 *
 * @param opts - What to ask and what to offer.
 * @returns The chosen values, in the order they are listed.
 */
declare function multiselect<T = string>(opts: MultiselectOptions<T>): Promise<T[]>;
/** How a line form asks, and how it reads what comes back. */
interface LineForm<T> {
  /** The line the reply is typed after, written again after every complaint. */
  ask: string;
  /** Lines written once, above the first ask: the list a number is chosen from. */
  before?: readonly string[];
  /** Whether what is typed is written back. Off for a masked field. */
  echo: boolean;
  /** Cuts what is typed to what may be added to the reply, for a character limit. */
  fit?(reply: string, inserted: string): string;
  /** Whether a refused reply is handed back to edit, rather than asked for afresh. */
  keep?: boolean;
  /**
   * Handles a key before the engine does, for a form with a key of its own: Tab
   * completing a path.
   *
   * Asked about every key the engine would act on, in the order they were typed
   * and one at a time -- so a handler that has to read something first holds the
   * keys typed after it, which then land on the reply it left. Ctrl-C, Escape with
   * `back`, an abort and the end of input are never asked: they are answered at
   * once, even while a handler is still out, and one landing then means whatever
   * the handler resolves to is dropped. A paste is text rather than a key and is
   * not asked either.
   *
   * Returning nothing hands the key to the engine, which does with it what it
   * does for a form with no handler at all; returning an object, even `{}`, says
   * the key was taken. Only the end of the reply can change, by `insert`, and
   * only by adding to it, because nothing already written is taken back. A
   * handler may also ask a question of one key, `query`, before it says more:
   * `path()` asking before it lists a directory of thousands.
   *
   * @param k - The key.
   * @param at - The reply as it stands, and whether this key repeats the last.
   * @returns What the key did, or nothing to leave it to the engine.
   */
  key?(k: Key, at: LineKeyAt): LineKeyDone | void | Promise<LineKeyDone | void>;
  /**
   * Reads a reply: the answer, and a line saying what it was when the reply alone
   * does not -- a `2` -- or a complaint to write before asking again, or the next
   * question to ask, for a prompt that is several of them: a directory gone into,
   * a search to pick from.
   */
  read(reply: string): LineReply<T> | Promise<LineReply<T>>;
  /** What the reply starts holding, written out as though it had been typed. */
  start?: string;
  /** The key that submits a multiline reply, where Enter is a line break. */
  submit?: SubmitKey;
}
/** An answer a line form read, and what to say about it. */
interface LineRead<T> {
  said?: string;
  value: T;
}
/** What reading a reply comes to: an answer, a complaint, or the next question. */
type LineReply<T> = LineForm<T> | LineRead<T> | string;
/** Where a form's `key` handler is asked from. */
interface LineKeyAt {
  /** The reply as it stands, before the key. */
  readonly reply: string;
  /**
   * Whether this key is the same key as the one before it in this question --
   * name and modifiers -- with nothing typed, erased or pasted between: the
   * second of two Tabs. A question asked afresh, a reply leading to the next one
   * included, starts with no key before it.
   */
  readonly repeated: boolean;
}
/** What a form's `key` handler did with a key it took. */
interface LineKeyDone {
  /**
   * Text added to the end of the reply as though it had been typed: cut by
   * `fit`, and echoed unless `echo` is off. Written before `lines`.
   */
  insert?: string;
  /**
   * Lines written under the reply, after which the question and the reply so far
   * are written again on a line of their own, where typing carries on. Nothing
   * above is taken back. An empty list writes nothing and asks nothing again.
   */
  lines?: readonly string[];
  /**
   * A question answered by one key, asked under the reply -- after `lines`, if
   * there are any -- in place of the question and the reply being written again.
   * Those are written again once it is answered.
   */
  query?: LineKeyQuery;
}
/**
 * A question of one key that a form's `key` handler asks: readline's `Display all
 * 2000 possibilities? (y or n)`.
 *
 * Its line is written on a line of its own, and the engine then waits: the next
 * key goes to `answer` rather than to the reply or to the form's `key`, and is not
 * echoed, since it answers the question rather than being typed. Ctrl-C, an abort
 * and the end of input are answered as they are everywhere else. Escape is handed
 * to `answer` even with `back`, because a question on screen is what it is
 * dismissing. A paste is not a key: it sets the question aside unanswered, with
 * nothing written for it, and is typed into the reply once that is asked again,
 * so nothing pasted is lost.
 */
interface LineKeyQuery {
  /**
   * The line the key is pressed after, written as it is given --
   * `promptLineQuestion()` makes one.
   */
  ask: string;
  /**
   * Reads the key that answers. Lines come back to be written under the question,
   * after which the question being answered and the reply so far are written
   * again -- an empty list writes only those. A string is not an answer but a
   * complaint, written on a line of its own, after which this question is asked
   * again and waits on.
   *
   * @param k - The key.
   * @returns What to write, or why the key does not answer.
   */
  answer(k: Key): readonly string[] | string | Promise<readonly string[] | string>;
}
/**
 * The question as the line a reply is typed after.
 *
 * No `?` mark in front and no colour on any of it: a screen reader reads a glyph
 * aloud, and a role drawn in colour is one it cannot hear. What is typed
 * follows one space after it, which is where the drawn prompt puts its field.
 */
declare function question(message: string, hint?: string): string;
/**
 * Runs a prompt as lines: written once, echoed as typed, never redrawn.
 *
 * The drawn prompts' `run()` with everything that repaints taken out, and
 * nothing else changed about what a prompt is: the same terminal check, the same
 * router -- raw mode, the paste markers, Ctrl-C as a key -- the same abort and
 * back rules, and stdin given back the same way however it ends. Raw rather than
 * the terminal's own cooked mode because cooked mode cannot hide a password, sends
 * Ctrl-C as a signal that kills the process rather than a key that cancels, and
 * ends the stream for good on a Ctrl-D, so the next prompt would have nothing to
 * read. What cooked mode gives a screen reader is kept by hand: characters are
 * echoed where they are typed, and Backspace writes `\b \b`, the very bytes the
 * terminal's own echo writes, and never past the start of the line.
 *
 * The first form may be a function that builds it, for a question that has to
 * read something -- a directory -- before it can be written. It is called once
 * the terminal has been checked and the keys are being listened for, so Ctrl-C,
 * Escape and an abort are answered while the read is out, which is the freeze
 * `filePicker()` records otherwise; what is typed meanwhile waits behind it. One
 * that throws rather than rejecting is refused before anything is written, and
 * `lead` is written straight after it is called, so the question is on screen
 * before whatever it waits on.
 *
 * A form may take keys of its own with `key`, which is asked first about every
 * key in the queue and may add to the end of the reply or write lines under it
 * and ask again. A form without one is answered exactly as it always was, so the
 * handler is how `path()` completes on Tab and costs every other form nothing.
 * A handler may instead ask a question of one key (`query`), and the engine then
 * waits: the next key answers it, unechoed, and is asked of nothing else. Ctrl-C,
 * an abort and the end of input still end the prompt at once while it waits.
 *
 * @param opts - Where to read and write.
 * @param first - What to ask and how to read the reply, or a function giving it.
 * @param lead - Lines written straight away, before `first` is.
 * @returns The answer.
 */
declare function runLine<T>(opts: PromptOptions, first: LineForm<T> | (() => LineForm<T> | Promise<LineForm<T>>), lead?: readonly string[]): Promise<T>;
/** How a numbered list of choices is asked, and what picking one comes to. */
interface LineChoice<V, T> {
  /** The lines above the list: the question, and whatever says where it is. */
  heading: readonly string[];
  /**
   * What a picked choice comes to, which is the answer and a `Chosen:` line when
   * this is not given. A string refuses it and asks for a number again -- a
   * `validate` -- and a form asks a question after it: the next directory.
   */
  pick?(choice: Choice<V>): LineReply<T> | Promise<LineReply<T>>;
}
/**
 * A numbered list of choices as a line form, from choices as a prompt is handed
 * them -- for a prompt outside this file whose answer is one of a list.
 *
 * `select()`'s own list and its own reading of a number, so the two cannot come
 * to disagree about what `3` means, which choices are numbered, or how a
 * disabled one is said.
 *
 * @param message - The question, for the refusal of a list with nothing on offer.
 * @param entries - The choices, and the separators between them.
 * @param how - What is written above the list and what a pick comes to; `value`
 *   or `initial` is what Enter alone picks, as they are for `select()`.
 * @returns The form, or the error a list with nothing on offer is refused with.
 */
declare function lineChoice<V, T = V>(message: string, entries: readonly ChoiceEntry<V>[], how: LineChoice<V, T> & {
  initial?: number;
  value?: V;
}): LineForm<T> | PromptError;
/**
 * The numbers a reply names, in the order it names them, ranges counted out.
 *
 * `multiselect()`'s reading, shared with every reply that is a list of numbers:
 * commas or spaces between them, and `2-4` or `4-2` for a run of them, so most of
 * a long list is not typed a number at a time. A number may come twice; whether
 * that means anything is the caller's to say.
 *
 * @param said - The reply.
 * @param count - The highest number there is.
 * @returns The numbers, or what is wrong with the first that is not one.
 */
declare function numbersIn(said: string, count: number): number[] | string;
/**
 * Choices written out as a numbered list, and which choice each number names.
 *
 * For a prompt outside this file that reads its own reply -- several numbers,
 * an order -- over `select()`'s list.
 *
 * @param entries - The choices, and the separators between them.
 * @returns The lines, and the choice each number names, the first at index 0.
 */
declare function lineList<V>(entries: readonly ChoiceEntry<V>[]): {
  choices: Choice<V>[];
  lines: string[];
};
export { headWidths as A, promptHead as B, askRemotely as C, countComplaint as D, countBounds as E, multiselect as F, select as G, refusePrompt as H, note as I, textPrompt as J, setNote as K, numbersIn as L, lineList as M, listRows as N, fieldLayers as O, multiline as P, password as R, answered as S, confirm as T, run as U, question as V, runLine as W, underHead as Y, RemoteQuestion as _, LineChoice as a, TextOptions as b, LineKeyDone as c, LineReply as d, MultilineOptions as f, RemoteAsker as g, RemoteAnswer as h, Handlers as i, lineChoice as j, fitsBeside as k, LineKeyQuery as l, PromptOptions as m, BuiltRows as n, LineForm as o, MultiselectOptions as p, summaryOf as q, ConfirmOptions as r, LineKeyAt as s, AnswerSlot as t, LineRead as u, SelectOptions as v, builtRows as w, answerSlot as x, SubmitKey as y, promptFooter as z };