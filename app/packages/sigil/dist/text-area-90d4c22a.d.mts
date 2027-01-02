import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { t as ControlCondition } from "./control-08ac1fd1.mjs";
import { n as Highlighter } from "./token-abc79e87.mjs";
/** Where the caret is: a line, and an offset into that line. */
interface TextAreaCaret {
  /**
   * The offset into the line, from 0, in UTF-16 code units: what `slice()` takes,
   * so `line.slice(0, col)` is the text before the caret. Always on a cluster
   * boundary, so never inside an emoji or between a letter and its accent.
   */
  readonly col: number;
  /** The line, from 0. */
  readonly line: number;
}
/**
 * What is selected: the place it began and the place it ends, which is where the
 * caret is. Either end may come first, so a selection made leftwards has its
 * `caret` before its `anchor`; nothing is selected while the two are one place.
 */
interface TextAreaSelection {
  /** Where the selection began, which `caret` is the other end of. */
  readonly anchor: TextAreaCaret;
  /** Where it ends and the caret is: the end a Shift-arrow moves. */
  readonly caret: TextAreaCaret;
}
interface TextAreaProps {
  /**
   * Where the caret is.
   *
   * A line and a column is where it starts, rather than the end of the value. A
   * `State` is the caret itself: every move and every edit writes it, and an app
   * that writes it moves the caret there, with nothing selected, and scrolls it
   * into view -- which is how a status line reads `Ln 12, Col 5` and how a "go to
   * line" is written. A place past either end of a line or of the value is read
   * as the nearest place there is, and one inside a cluster as the end of that
   * cluster, and the state is written back with where the caret went.
   *
   * A write the app makes to `value` still puts the caret at the end; a caret
   * written in the same turn as the value, before or after it, is placed in the
   * new value instead. Defaults to the end of the value.
   */
  caret?: TextAreaCaret | State<TextAreaCaret>;
  /**
   * Whether the area refuses input.
   *
   * A disabled area is out of the focus ring, takes no key, no paste and no
   * press, and is drawn in the muted role. A `State`, a `Computed` or a function
   * is read live, so the app can derive it. Defaults to `false`.
   */
  disabled?: ControlCondition;
  /**
   * A mark drawn at the start of every row, after the line number when there is
   * one -- `'│ '` or `'> '`. Drawn muted, and never part of the value.
   */
  gutter?: string;
  /**
   * Says which stretches of the value are which tokens, for syntax highlighting.
   *
   * The `multiline()` prompt's hook, unchanged: called with the whole value and
   * `lang` whenever the value changes and never when only the caret moves, with
   * offsets into the whole value so a comment over several lines is one span. A
   * token becomes the class `sigil-token-<token>`, and the names in `TOKEN_ROLE`
   * also draw in a role. Spans are clipped to the value; where two cover one
   * character the later one wins. `highlightCode()` from
   * `@ttylabs/sigil/components/highlight` is one for a handful of languages.
   *
   * A highlighter that carries `lines`, a `LineLexer`, is asked a line at a time
   * instead -- for the languages it says it can read -- so an edit lexes the lines
   * it changed and as many after them as it takes to reach one that ends in the
   * state it ended in before, and not the whole value. `highlightCode()` does for
   * JavaScript, TypeScript, JSON, the shell, YAML, a diff and Markdown. A lexer that
   * keeps a parse of the whole value is also told the edit, through its `edited()`.
   */
  highlight?: Highlighter;
  /**
   * The language the value is in, handed to `highlight` as its second argument --
   * `'ts'`, `'json'`, `'md'`. Nothing reads it but the highlighter.
   */
  lang?: string;
  /**
   * Numbers each line down the left. Two digits at the least, so the area does
   * not move a column right at the tenth line; the caret's line is the one not
   * muted.
   */
  lineNumbers?: boolean;
  /** Called with the value after every edit that changed it. Not called for a write the app made. */
  onChange?: (value: string) => void;
  /**
   * Called with the selected text on a copy or a cut, which is where an app puts
   * it on the clipboard -- `copyToClipboard(app.terminal, text)`.
   *
   * Given, Ctrl-Y copies the selection and Ctrl-X cuts it. Absent, neither key
   * is the area's: a cut with nowhere for the text to go would only delete it.
   */
  onCopy?: (text: string) => void;
  /** Shown, muted, while the value is empty. */
  placeholder?: string;
  /** The host box's own props: a class, a margin, a `flex-grow`. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey" | "onMouse" | "onPaste">;
  /**
   * The most rows the area asks for before it scrolls, growing into it as lines
   * are added. Ten by default. A `flex-grow` or a `height` in `props` gives it
   * more, and a column too short for it takes rows away.
   */
  rows?: number;
  /**
   * What is selected: the place it began, and the place it ends, where the caret
   * is.
   *
   * A selection is the shape `caret` is, for the same reasons. A `State` is the
   * selection itself: every move and every edit writes it, with the two ends the
   * same place while nothing is selected, and an app that writes it selects
   * there -- moving the caret to its `caret` end and scrolling that into view --
   * which is how a match a search found is selected and how a status line says
   * `12 selected`. A place out of range is read as the nearest one and one inside
   * a cluster as the end of that cluster, and the state is written back with
   * what the area made of it. The places are lines and UTF-16 offsets, as
   * `caret`'s are.
   *
   * Writing `caret` instead collapses the selection onto that place. Writing both
   * in one turn selects, since a selection says where the caret is and a caret
   * does not say what is selected. A write to `value` clears the selection, and
   * one made with it, in the same turn, selects in the new text. A write that
   * lands during a drag ends the drag, so the next motion does not put the
   * selection's end back under the pointer. A plain selection is where it
   * starts; a `State` is one area's.
   */
  selection?: TextAreaSelection | State<TextAreaSelection>;
  /**
   * What Tab types -- `'  '`, or `'\t'`, which draws as one column the way it
   * does everywhere else in this library.
   *
   * Absent, Tab is not the area's and moves the focus on, which is what a form
   * needs. Shift-Tab is never the area's, so an area that takes Tab can still be
   * left.
   */
  tab?: string;
  /**
   * The value.
   *
   * A string is where it starts. A `State<string>` is the value itself: the keys
   * write it, and an app that writes it replaces what the area holds, with the
   * caret moved to the end. Line endings are normalized to `\n`. Defaults to
   * empty.
   */
  value?: string | State<string>;
  /**
   * How many columns the area takes, gutter included. Defaults to what the
   * layout gives it -- the whole width in a column, and forty columns of text in
   * a row, shrinking to its share where the row is short.
   */
  width?: number;
}
/**
 * Builds a multi-line text area.
 *
 * @param props - The value, the callbacks, and the host's props.
 * @returns The host element, which is the focusable one.
 */
declare function TextArea(props?: TextAreaProps): Element;
export { TextAreaSelection as i, TextAreaCaret as n, TextAreaProps as r, TextArea as t };