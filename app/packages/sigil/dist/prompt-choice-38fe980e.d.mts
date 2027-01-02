/**
 * What a prompt's choice lists are made of, and the glyphs they draw with, in a
 * module that imports no prompt (SIG-399).
 *
 * `PROMPT_SYMBOLS` and the choice helpers were written in `prompt.ts`, so a
 * switch, a checkbox, a radio set and a log -- which want a glyph or the way a
 * choice reads its value, and nothing else a prompt does -- imported the whole
 * prompt and input stack to draw one. `prompt.ts` re-exports every name it moved,
 * so none changed and `PROMPT_SYMBOLS` is one frozen object from either path.
 *
 * `listWindow()` joined them (SIG-774): which rows of a list are on screen is the same
 * kind of arithmetic, and the REPL draws its completions through it without asking
 * anything of a prompt.
 */
/** A choice offered by `select()` and `multiselect()`. */
interface Choice<T = unknown> {
  /**
   * A longer line about the choice, shown under the list while it is the
   * highlighted one. For what does not fit in a `hint` beside the label.
   */
  description?: string;
  /**
   * Whether the choice is on offer. A string is the reason, shown where a hint
   * would be. The cursor skips a disabled choice, `multiselect()`'s select-all
   * leaves it alone, and it is never ticked -- `selected` included.
   */
  disabled?: boolean | string;
  /** Shown after the label, dimmed. */
  hint?: string;
  /** What is shown. */
  label: string;
  /** Whether `multiselect()` starts with it ticked. */
  selected?: boolean;
  /** What is shown once answered, when it should be shorter than the label. */
  short?: string;
  /** What is returned. The label, if omitted. */
  value?: T;
}
/**
 * A line in a choice list that is not a choice: a heading, or a rule between
 * groups. The cursor never lands on one.
 */
interface Separator {
  /** What it says. */
  readonly separator: string;
}
/** What a choice list is made of. */
type ChoiceEntry<T = unknown> = Choice<T> | Separator | string;
/**
 * Builds a {@link Separator}.
 *
 * @param label - The heading. A short rule if omitted.
 * @returns The entry to put between choices.
 */
declare function separator(label?: string): Separator;
/**
 * The glyphs the prompts draw, as one object rather than four literals.
 *
 * Frozen, because it is exported: a shared mutable object one caller can write
 * to is the trap every initial value in the property table is frozen against,
 * and a pointer that changed under `select()` because something else reached
 * for the same glyph is that trap with a frame on it.
 */
interface PromptSymbols {
  /** The pointer on the active row of a list. */
  readonly cursor: string;
  /** An unticked box, for a multiselect. */
  readonly off: string;
  /** A ticked box. */
  readonly on: string;
  /** The mark in front of a question. */
  readonly question: string;
}
declare const PROMPT_SYMBOLS: PromptSymbols;
declare function promptChoice<T>(choice: Choice<T> | string): Choice<T>;
/**
 * The nearest choice on offer, going one way from a place in the list.
 *
 * A separator and a disabled choice are not on offer, so the cursor steps over
 * them rather than landing and refusing: a cursor you can put on a row that will
 * not take it reads as a key that did nothing. Wrapping is a parameter because
 * it is an option; the walk is at most one lap, so a list with nothing on offer
 * ends where it began rather than looping.
 *
 * A row is on offer when its `offered` is true, which a separator never has --
 * so the same walk serves `groupMultiselect()`, whose group headings are rows
 * that can be on offer, and is published as `promptSeek()` for it. `kind` is in
 * the row type only so that a separator, which has no `offered` at all, still
 * matches it: a type of nothing but optional properties is a weak type, and
 * TypeScript refuses a row that shares no property with one.
 *
 * @param items - The list.
 * @param from - Where the cursor is.
 * @param opts - `direction` is `1` for down and `-1` for up, and `loop` is whether the
 *   ends are joined.
 * @returns Where the cursor goes. `from` if nothing else is on offer that way.
 */
declare function promptSeek(items: readonly {
  readonly kind: string;
  readonly offered?: boolean;
}[], from: number, { direction, loop }: {
  direction: 1 | -1;
  loop: boolean;
}): number;
declare function promptValue<T>(choice: Choice<T>): T;
/**
 * Whether two answers are one, the way a `Map` compares keys.
 *
 * Which is how a starting `value` finds the choice it names, in every prompt that
 * has choices, and how `autocompleteMultiselect()` already told one tick from
 * another: `NaN` is itself, `0` is `-0`, and an object is only ever itself -- so a
 * step that builds fresh choice objects every time it runs cannot have its answer
 * found again, and a value that is a string or a stable object can.
 *
 * @param a - One answer.
 * @param b - The other.
 * @returns Whether they are the same.
 */
declare function promptSameValue(a: unknown, b: unknown): boolean;
/**
 * Which rows are on screen, keeping the active one among them.
 *
 * A canvas is a fixed number of rows and what does not fit is clipped, where the
 * live region wrote every line and let the terminal scroll -- which was broken in
 * its own way, since the repaint then walked the cursor up into the log. So a
 * list longer than the screen shows a window of itself and the window follows the
 * highlight, which is what every prompt library does and what stops an arrow key
 * moving a cursor nobody can see.
 *
 * Kept as the smallest move rather than as stored scroll state: the only thing
 * that has to be true is that `active` is on screen, and recomputing it from
 * `active` alone means nothing to keep in agreement.
 *
 * @param count - How many choices there are.
 * @param active - Which is highlighted.
 * @param room - How many rows the list may take.
 * @param from - Where the window starts now.
 * @returns Where it starts next.
 */
declare function listWindow(count: number, active: number, room: number, from: number): number;
export { Separator as a, promptSameValue as c, separator as d, PromptSymbols as i, promptSeek as l, ChoiceEntry as n, listWindow as o, PROMPT_SYMBOLS as r, promptChoice as s, Choice as t, promptValue as u };