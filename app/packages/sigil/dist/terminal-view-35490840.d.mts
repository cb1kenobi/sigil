import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { n as Emulator } from "./emulator-851b449f.mjs";
/** The size the child is told, in cells. */
interface TerminalSize {
  readonly cols: number;
  readonly rows: number;
}
interface TerminalViewProps {
  /**
   * Copy mode: whether the mouse and the keys are the view's and not the child's.
   *
   * A boolean is where it starts. A `State<boolean>` is the mode itself: an app that writes it
   * turns it on and off, and the view writes it off when the person leaves with Escape or `q`.
   * Off by default.
   *
   * This is how a child that has taken the mouse is selected from **in every host**. The Shift
   * a press needs otherwise only reaches the view in iTerm2 and Terminal.app -- in xterm, kitty,
   * WezTerm and Windows Terminal Shift is the host's own selection, of the screen and without
   * the history. In copy mode a plain press and drag select as they would over a child that has
   * not taken the mouse, the wheel reads the history on the main screen, and **nothing is sent to
   * the child**: not a key, not a paste, not the mouse. Escape or `q` leave, and take the
   * selection with them; the arrow keys, `j` and `k`, the page keys, `g` and `G` move through
   * the history. Right-click extends a selection, as in xterm and kitty. It is the model tmux's
   * copy mode has, with its keyboard cursor left out.
   *
   * What turns it on is the app's, for the reason there is no key for copy: every key a focused
   * view has is the child's, so a key is a binding -- `input.bind('ctrl+]', () =>
   * copyMode.set(true))`. While it is on the element has the class `is-copying`, which is what
   * an app styles to say so.
   */
  copyMode?: boolean | State<boolean>;
  /**
   * The emulator this draws and sizes. The app writes the child's output to it:
   * the view follows what the emulator says changed.
   */
  emulator: Emulator;
  /**
   * What the person's keys, pastes and mouse turned into, as bytes for the child.
   *
   * Without it the view is read-only: it draws, scrolls its history, and claims
   * no key. With it, **every** key the view has the focus for is the child's,
   * Tab included -- which is what a terminal is for, and why a key an app wants
   * for itself is a binding, since bindings are consulted before the focused
   * element. Shift with Page Up or Page Down is the one pair kept for scrolling
   * the history, as in a terminal.
   */
  onInput?: (data: string) => void;
  /**
   * Called when the child should be told its screen changed size: the first time
   * the view knows its box, and after that whenever the box changes.
   *
   * The view has already resized the emulator by then, so `emulator.cols` and
   * `emulator.rows` are the new size. What to do about it -- a pty's `resize()`,
   * a `SIGWINCH` -- is the app's, because the view does not hold the child.
   */
  onResize?: (size: TerminalSize) => void;
  /**
   * Called with the selected text when a drag that selected something is let go, which is
   * where an app puts it on the clipboard -- `copyToClipboard(app.terminal, text)`.
   *
   * Given, a drag over the view selects, as it does in a terminal, and the selection is of the
   * **stream**: it follows its text into the history, reaches rows that have scrolled off, and
   * is still there when the view scrolls back. A drag selects while the child has not taken
   * the mouse; one that has gets plain presses and moves, and **Shift** with the press selects
   * instead. That only reaches the view where the host terminal passes a shifted press on to
   * the app (iTerm2 and Terminal.app do): in xterm, kitty, WezTerm and Windows Terminal Shift
   * is the host's own selection, of the screen and without the history -- which is what
   * `copyMode` is for. A drag above or below the view reads the history as it goes. A row that
   * wrapped is joined to the next with no break, so a line the program printed copies as one
   * line.
   *
   * A double-click selects the word and a triple-click the line, and dragging on from either
   * grows the selection by whole words or lines. Shift-click extends a selection that stands, by
   * its nearer end, and Shift-drag starts another; right-click extends where the view has the
   * mouse. Each of them calls this when the button is let go.
   *
   * Without it the view takes no drag, and an app's `enableSelection()` selects the cells
   * under one as it does anywhere else. Not called for a click, which selects nothing, nor for
   * a selection with no text in it.
   * There is no default key for copying, for the reason `enableSelection()` has none: every
   * key a focused view has is the child's, so a key is the app's binding, and the text is the
   * one this was last called with.
   */
  onSelect?: (text: string) => void;
  /** Style props, plus `class`, `id` and `key`. */
  props?: ElementPropsWithout<"onFocusChange" | "onKey" | "onMouse" | "onPaste" | "onResize">;
}
/**
 * A view of an emulator, filling the box the layout gives it.
 *
 * A `raw` element built with `trackedRaw()`, so what its paint reads -- the
 * emulator's version, and how far back the history is scrolled -- is what it
 * repaints for. It asks for 80 columns by 24 rows and takes whatever the layout
 * gives it down to nothing; `flex-grow: 1` is how to have it fill a panel.
 *
 * It is focusable. While it has the focus the terminal's own cursor is put where the
 * program's is, in the shape and blink the program asked for, and not while the
 * program has hidden it; when the focus leaves, the cursor goes back to the app.
 *
 * @param props - The emulator, and what to do with the person's input.
 * @returns The element: `.sigil-terminal-view`.
 */
declare function TerminalView(props: TerminalViewProps): Element;
export { TerminalView as n, TerminalViewProps as r, TerminalSize as t };