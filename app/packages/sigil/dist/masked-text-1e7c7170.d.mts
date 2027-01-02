import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
/**
 * What one slot accepts.
 *
 * A pattern is tested against one typed character, as a whole: `/[a-f]/` accepts
 * `a` and not `ab`, so it needs no anchors. The object form adds `transform`,
 * which rewrites a character that matched before it is kept -- an upper-casing
 * slot for a licence key -- and may return `''` to refuse it after all.
 */
type MaskSlot = RegExp | {
  /** Tested against one character, which must match in full. */
  match: RegExp;
  /** What is kept for a character that matched. Defaults to the character. */
  transform?: (char: string) => string;
};
/**
 * The slot characters a template understands without being told.
 *
 * ASCII on purpose: these are for codes, numbers and keys, where a letter from
 * another script is as much a typo as a digit would be. A caller who wants more
 * names a slot of their own in `slots`, which wins over these.
 */
declare const MASK_SLOTS: Readonly<Record<string, RegExp>>;
interface MaskedTextOptions extends PromptOptions, AccessibleOptions {
  /**
   * Answered when nothing has been typed. A string is read the way a paste is, so
   * `'5551234567'` and `'(555) 123-4567'` are the same default; it has to fill
   * every slot, and the answer is the formatted text either way. Shown dimmed in
   * the empty field in place of the blank template, unless `placeholder` says
   * otherwise.
   */
  default?: string;
  /**
   * What the field starts with, editable. Read the way a paste is, and refused if
   * any of it does not fit the template. It may leave slots empty; unlike
   * `default` it is not a fallback.
   */
  initial?: string;
  /** Shown dimmed while nothing has been typed, in place of the blank template. */
  placeholder?: string;
  /**
   * Slots of your own, by the character that stands for them in `template`, each
   * a single character. They are added to `MASK_SLOTS`, and replace one of those
   * where they share a character.
   */
  slots?: Readonly<Record<string, MaskSlot>>;
  /** The shape of the answer. A slot character takes input and any other is drawn as it is. */
  template: string;
  /**
   * An answer to start from: the field opens holding it, read the way `initial`
   * is, which it beats. One that does not fit the template -- an answer to a
   * template that has since changed -- is dropped rather than refused, leaving
   * `initial`.
   */
  value?: string;
  /**
   * Checks the answer, once every slot is filled. Receives the formatted text.
   * Return a string to reject it with that message, or anything falsy to accept.
   */
  validate?: (value: string) => string | undefined | false | Promise<string | undefined | false>;
}
/** What reading text into a template leaves behind. */
interface Applied {
  /** Whether every slot is filled. */
  complete: boolean;
  /** How many characters of the input fit nowhere, and were left out. */
  dropped: number;
  /** Just the characters that were kept, without the fixed ones: `5551234567`. */
  raw: string;
  /**
   * The template as far as it has been filled: its fixed characters and the kept
   * ones, up to the last slot with something in it -- or to the end of the template
   * once every slot is full. Empty when nothing fit.
   */
  value: string;
}
/**
 * Reads text into a template, which is what pasting into the field does.
 *
 * Read from the first slot, left to right: a character goes into the slot it is at
 * if it fits, and is dropped if not; the template's own fixed characters are
 * passed over where they come, so formatted text and raw characters give the same
 * answer. What does not fit is counted in `dropped` rather than refused, because
 * `abc 123` going into a digit template is an answer somebody can use.
 *
 * ```js
 * applyMask('(###) ###-####', '555.123.4567');
 * // { complete: true, dropped: 2, raw: '5551234567', value: '(555) 123-4567' }
 * ```
 *
 * @param template - What the answer looks like.
 * @param input - The text to read, raw or already formatted.
 * @param slots - Slots of your own, as for `maskedText()`.
 * @returns What fit, and whether it is all of the template.
 */
declare function applyMask(template: string, input: string, slots?: Readonly<Record<string, MaskSlot>>): Applied;
/**
 * Asks for text that follows a template.
 *
 * Typing fills the slot the caret is on and moves to the next one, over whatever
 * fixed characters lie between, so `(555) 12` is typed as `55512`. A character the
 * slot does not accept is ignored. Backspace empties the slot before the caret and
 * moves onto it, crossing a fixed character in one press, and Delete empties the
 * one under it; Left and Right step over fixed characters too. Enter answers once
 * every slot is full and says so otherwise.
 *
 * @param opts - What to ask, and the template the answer follows.
 * @returns The answer as drawn, fixed characters included.
 */
declare function maskedText(opts: MaskedTextOptions): Promise<string>;
export { applyMask as a, MaskedTextOptions as i, MASK_SLOTS as n, maskedText as o, MaskSlot as r, Applied as t };