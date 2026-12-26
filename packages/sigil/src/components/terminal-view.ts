/**
 * A terminal view: another program's screen, drawn in a box.
 *
 * A multiplexer, a task runner that shows each job's live output and an SSH client
 * all do one thing: they take what a program wrote to a terminal -- cursor moves,
 * clears, colours, the alternate screen -- and draw the result inside a region of
 * their own. `taskLog` shows a subprocess's output as lines, which works until the
 * program moves the cursor or redraws a progress bar; this is the emulator behind
 * `@ttylabs/sigil/vt` given a box.
 *
 * ```js
 * import { TerminalView } from '@ttylabs/sigil/components/terminal-view';
 * import { createEmulator, spawnInEmulator } from '@ttylabs/sigil/vt';
 *
 * const vt = createEmulator();
 * const child = spawnInEmulator(vt, 'npm', ['test']);
 * const view = TerminalView({
 *   emulator: vt,
 *   onInput: (data) => child.write(data),
 *   onResize: ({ cols, rows }) => child.resize(cols, rows),
 *   props: { 'flex-grow': 1 },
 * });
 * ```
 *
 * It owns four things and nothing else. It **draws** the emulator's grid -- what
 * is on the screen, or what is scrolled back to -- through the canvas, so a
 * theme's background shows through a cell the program left default. It **sizes**
 * the emulator to the box the layout gives it and says so, once, when that
 * changes. It **encodes** what the person does -- keys, a paste, the mouse --
 * as the bytes a terminal would send, and hands them to `onInput`. And it
 * **selects**: a drag over the screen and the history, which `onSelect` is handed
 * the text of, with Shift to select from a child that has taken the mouse. It does not
 * start a program or hold a pipe: `spawnInEmulator()` does that over pipes, and
 * `@ttylabs/pty`'s `spawnInEmulator()` does it over a terminal. `AGENTS.md` has the
 * reasons, and the answers to what the pty package had to match.
 */

import { type Painter, selectedStyle } from '../canvas/index.js';
import { ATTR } from '../canvas/style.js';
import { type Element, type ElementPropsWithout } from '../element/index.js';
import type { KeyEvent, MouseEvent, PasteEvent } from '../input/index.js';
import { createEffect, onCleanup, trackedRaw } from '../renderer/index.js';
import { State, untrack } from '../signals/index.js';
import type { Emulator } from '../vt/emulator.js';
import { encodeFocus, encodeKey, encodeMouse, encodePaste, type MouseReport } from '../vt/keys.js';
import { WIDE_TAIL } from '../vt/line.js';
import {
  lineAt,
  rowSpan,
  selectedText,
  selectionRange,
  type StreamPoint,
  type StreamSelection,
  wordAt,
} from '../vt/selection.js';
import { controlFlag } from './control.js';
import { refuseOwnedHooks } from './owned-hooks.js';

/** The size the child is told, in cells. */
export interface TerminalSize {
  readonly cols: number;
  readonly rows: number;
}

export interface TerminalViewProps {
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
  props?: ElementPropsWithout<'onFocusChange' | 'onKey' | 'onMouse' | 'onPaste' | 'onResize'>;
}

/** The most rows a view is sized to, which is what an emulator will be built at. */
const MAX = 1000;

/** How many rows one turn of the wheel scrolls the history by, or how many arrows it sends. */
const WHEEL_ROWS = 3;

/** How often a drag held above or below the view reads another row of history, in milliseconds. */
const EDGE_SCROLL = 60;

/** An unmodified key, to give a name to: what the wheel is turned into on the alternate screen. */
const ARROW = { ctrl: false, meta: false, name: 'up', sequence: '', shift: false } as const;

/**
 * How long a program may hold a frame back with synchronized output, in milliseconds.
 *
 * A program that sets the mode and dies, or never resets it, must not freeze the view:
 * after this the frame is shown as it stands, which is what the terminals that do this
 * (kitty, WezTerm, foot) do, at about a second.
 */
const SYNC_TIMEOUT = 1000;

/**
 * Paints one row of the emulator into the canvas, a run of equal cells at a time.
 *
 * A run is cells with the same colours, attributes and link, joined into one
 * `text()` call: a screen is thousands of cells and a call per cell is most of
 * what painting would cost. The second column of a wide character belongs to the
 * run of the first, since it prints as nothing and the first already advanced
 * past it.
 */
function paintRow(
  painter: Painter,
  emulator: Emulator,
  index: number,
  x0: number,
  y: number,
  width: number,
  flip: number
): void {
  const line = emulator.line(index);
  if (line === undefined) {
    return;
  }
  const end = Math.min(width, line.width);
  let start = 0;
  while (start < end) {
    const fg = line.fg[start];
    const bg = line.bg[start];
    const attrs = line.attrs[start];
    const link = line.link[start];
    let text = line.chars[start];
    let stop = start + 1;
    while (stop < end) {
      const tail = line.chars[stop] === WIDE_TAIL;
      if (
        !tail &&
        (line.fg[stop] !== fg ||
          line.bg[stop] !== bg ||
          line.attrs[stop] !== attrs ||
          line.link[stop] !== link)
      ) {
        break;
      }
      text += line.chars[stop];
      stop++;
    }
    painter.text(x0 + start, y, text, {
      attrs: attrs ^ flip,
      bg,
      fg,
      link: emulator.link(link),
    });
    start = stop;
  }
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
export function TerminalView(props: TerminalViewProps): Element {
  refuseOwnedHooks('TerminalView', props.props, [
    'onFocusChange',
    'onKey',
    'onMouse',
    'onPaste',
    'onResize',
  ]);
  const { emulator } = props;
  if (typeof emulator?.write !== 'function') {
    throw new TypeError(`Expected terminal view emulator to be an Emulator`);
  }

  /** What the paint follows: the emulator's version, which moves with every change. */
  const version = new State(emulator.version);
  /** How many rows back from the live screen the view is looking. */
  const back = new State(0);
  /** Whether the view has the focus, which is what the cursor is drawn for. */
  const focused = new State(false);
  /** The size the child was last told, which is how a first layout is told apart. */
  let told: TerminalSize | undefined;
  /** How much history there was when `back` was last looked at, to keep a scrolled view still. */
  let history = emulator.scrolled;
  /** Where the view was in the stream when it last said so, which is what a move is measured from. */
  let placed: number | undefined;
  /** What is selected, in rows of the stream: which is why it stays with its text as the view moves. */
  const selection = new State<StreamSelection | undefined>(undefined);
  /** Who the press in progress belongs to: the selection, or nobody the view needs to follow. */
  let gesture: 'select' | undefined;
  /** The button that began it, which is the one whose release ends it. */
  let gestureButton: MouseEvent['button'];
  /**
   * The drag that is making a selection: where it began, and where the pointer is.
   *
   * `unit` is a drag that began as a double-click or a triple-click, which grows by whole words
   * or lines from the one that was clicked. `base` is a Shift press over a selection that already
   * stood: until the pointer moves it is a click, which extends that selection, and once it moves
   * it is a drag that starts another.
   */
  let drag:
    | {
        anchor: StreamPoint;
        base?: StreamSelection | undefined;
        unit?: { end: StreamPoint; kind: 'line' | 'word'; start: StreamPoint } | undefined;
        x: number;
        y: number;
      }
    | undefined;
  /** Copy mode: the mouse and the keys are the view's, and the child hears neither. */
  const copying = controlFlag(
    props.copyMode,
    'Expected terminal view copyMode to be a boolean or a State'
  );
  /** The timer that reads history while a drag is held past the top or bottom edge. */
  let edgeTimer: ReturnType<typeof setInterval> | undefined;
  /** Which screen the selection is of, since the alternate screen has none of the main one's rows. */
  let alt = emulator.altScreen;
  /** The timer that ends a held frame, while one is held. */
  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the hold timed out, which keeps the rest of that frame from being held again. */
  let syncExpired = false;
  /** Which frame the hold is for, by the emulator's count of the ones begun. */
  let syncFrame = emulator.syncFrames;

  const stopSync = (): void => {
    if (syncTimer !== undefined) {
      clearTimeout(syncTimer);
      syncTimer = undefined;
    }
  };
  onCleanup(stopSync);

  const stopEdge = (): void => {
    if (edgeTimer !== undefined) {
      clearInterval(edgeTimer);
      edgeTimer = undefined;
    }
  };
  onCleanup(stopEdge);

  /**
   * Drops the selection and the drag making it.
   *
   * @param ends - Whether the press is over too. Not when the screen changed under a drag: the
   *   rest of it is still the selection's, and goes to a child that never saw the press otherwise.
   */
  function clearSelection(ends = true): void {
    if (ends) {
      gesture = undefined;
    }
    drag = undefined;
    stopEdge();
    if (untrack(() => selection.get()) !== undefined) {
      selection.set(undefined);
    }
  }

  /**
   * Paints what the emulator holds now, and says where that puts the view.
   *
   * Together, because the place is what moves a selection and a frame that is held back
   * (synchronized output) has moved nothing yet: telling the element earlier asks for a
   * frame, and the frame that comes paints the emulator as it stands -- the half frame
   * the hold exists to keep off the screen.
   */
  function show(): void {
    moved();
    version.set(emulator.version);
  }

  onCleanup(
    emulator.on('change', () => {
      // the alternate screen is another set of rows altogether, and nothing carries across
      if (emulator.altScreen !== alt) {
        alt = emulator.altScreen;
        clearSelection(false);
      }
      // output that arrives while the person is reading history must not drag
      // the view along with it: each row that scrolled off pushes what was on
      // the screen up by one, so keeping the same rows in view means going back
      // one further
      const now = emulator.scrolled;
      const offset = untrack(() => back.get());
      if (offset > 0) {
        back.set(Math.min(emulator.scrollbackLength, Math.max(0, offset + (now - history))));
      }
      history = now;
      // a program in the middle of a frame (synchronized output) has the view
      // hold the repaint until it says the frame is whole, or until the timeout
      // says it is not going to
      if (!emulator.modes.syncOutput) {
        syncExpired = false;
        stopSync();
      } else {
        // a frame begun since the last change is a new one, and a hold that timed
        // out for the one before does not carry over to it. A timer already running
        // is left alone, so a program that ends one frame and begins the next in
        // every write is still painted once a second rather than never
        if (emulator.syncFrames !== syncFrame) {
          syncFrame = emulator.syncFrames;
          syncExpired = false;
        }
        if (syncExpired) {
          show();
          return;
        }
        syncTimer ??= setTimeout(() => {
          syncTimer = undefined;
          syncExpired = true;
          show();
        }, SYNC_TIMEOUT);
        syncTimer.unref?.();
        return;
      }
      show();
    })
  );

  const element = trackedRaw(
    {
      // text the person can select and copy: the cells are characters somebody is reading
      drawsText: true,
      measure: (available) => ({
        height: 24,
        minHeight: 0,
        minWidth: 0,
        width: Math.max(0, Math.min(80, available)),
      }),
      paint: (painter, box) => {
        version.get();
        const offset = Math.min(back.get(), emulator.scrollbackLength);
        if (box.width <= 0 || box.height <= 0) {
          return;
        }
        const flip = emulator.modes.reverseVideo ? ATTR.inverse : 0;
        const rows = Math.min(box.height, emulator.rows + offset);
        for (let row = 0; row < rows; row++) {
          paintRow(painter, emulator, row - offset, box.x, box.y + row, box.width, flip);
        }

        // what is selected is drawn over the rows as a style override, the way the renderer's
        // selection is: nothing is written into the cells
        const selected = selection.get();
        const range = selected && selectionRange(emulator, selected);
        if (range) {
          const columns = Math.min(box.width, emulator.cols);
          for (let row = 0; row < rows; row++) {
            const span = rowSpan(range, emulator.scrolled + row - offset, columns);
            if (span !== undefined) {
              painter.overlay(box.x + span[0], box.y + row, span[1] - span[0] + 1, selectedStyle);
            }
          }
        }

        // the terminal's own cursor goes where the child's is, in the shape and blink it
        // asked for, while this has the focus and the live screen is showing. Nothing is
        // painted for it: the cell stays as drawn, and a frame that does not ask is a
        // frame with the cursor hidden, which is how it is handed back
        const cursor = emulator.cursor;
        if (
          offset === 0 &&
          cursor.visible &&
          cursor.x < box.width &&
          cursor.y < box.height &&
          focused.get()
        ) {
          const line = emulator.line(cursor.y);
          if (line !== undefined && cursor.x < line.width) {
            // on the second column of a wide character it is the character that is marked
            const x = cursor.x > 0 && line.chars[cursor.x] === '' ? cursor.x - 1 : cursor.x;
            painter.cursor(box.x + x, box.y + cursor.y, {
              blink: cursor.blink,
              shape: cursor.shape,
            });
          }
        }
      },
    },
    { focusable: true, ...props.props }
  );
  element.addClass('sigil-terminal-view');
  createEffect(() => {
    element.toggleClass('is-copying', copying.get());
  });

  element.onFocusChange = (_, gained): void => {
    focused.set(gained);
    // a program that asked to hear about the focus is told, which is what lets an
    // editor stop blinking and a pager stop refreshing while nobody is looking
    if (props.onInput !== undefined && emulator.modes.focusEvents) {
      props.onInput(encodeFocus(gained));
    }
  };

  // the box the layout gave, in cells, becomes the emulator's size and then the child's
  element.onResize = (self: Element): boolean => {
    const area = self.content ?? self.box;
    if (area === undefined || area.width < 1 || area.height < 1) {
      return false;
    }
    const size = {
      cols: Math.min(Math.floor(area.width), MAX),
      rows: Math.min(Math.floor(area.height), MAX),
    };
    const [cols, rows] = [emulator.cols, emulator.rows];
    // `resize()` throws what a listener of the app's threw once it has resized, so the child
    // is told either way and the error goes on from here
    try {
      emulator.resize(size.cols, size.rows);
    } finally {
      if (emulator.cols !== cols || emulator.rows !== rows) {
        // a screen of another size is not the one that was pointed at
        clearSelection(false);
      }
      if (told === undefined || told.cols !== size.cols || told.rows !== size.rows) {
        told = size;
        props.onResize?.(size);
      }
    }
    return false;
  };

  /**
   * Tells the element where the view is in the stream, which is what a selection over it hears.
   *
   * The element is a `raw` and draws its own rows, so nothing about it ever scrolls and
   * nothing would say that the text under a selection moved. `Element.moved()` is the mark
   * the renderer clears a selection on, so the view says it when its place changes: the
   * rows that have gone into history, less how far back it is looking. Reading history
   * moves it, and so does output reaching a view that follows the live screen -- while a
   * view held back on old rows has `back` grown by exactly what arrived, which leaves the
   * place where it was and the selection with it.
   */
  function moved(): void {
    const looking = Math.min(
      untrack(() => back.get()),
      emulator.scrollbackLength
    );
    const now = emulator.scrolled - looking;
    if (placed !== undefined && placed !== now) {
      element.moved();
    }
    placed = now;
  }

  /** Looks `rows` back from the live screen, and says so. */
  function look(rows: number): void {
    back.set(rows);
    moved();
    // the pointer has not moved but what is under it has, so a drag in progress follows it. A
    // Shift press that is still a click is not one: it has selected nothing to follow
    if (drag !== undefined && drag.base === undefined) {
      reach(drag.x, drag.y);
    }
  }

  /**
   * The cell of the stream under a position in the view.
   *
   * A position outside is held to the nearest cell, which is what a drag past the edge means.
   *
   * @param x - The column in the view.
   * @param y - The row in the view.
   * @returns A column and a stream row.
   */
  function pointAt(x: number, y: number): StreamPoint {
    const offset = Math.min(
      untrack(() => back.get()),
      emulator.scrollbackLength
    );
    return {
      col: Math.max(0, Math.min(x, emulator.cols - 1)),
      row: emulator.scrolled + Math.max(0, Math.min(y, emulator.rows - 1)) - offset,
    };
  }

  /** Whether the person may select here: the nearest `selectable` that says anything decides. */
  function selectable(): boolean {
    for (let at: Element | undefined = element; at !== undefined; at = at.parent) {
      if (at.selectable !== undefined) {
        return at.selectable;
      }
    }
    return true;
  }

  /** Where a cell is in reading order, which is how near two of them are. */
  const order = (at: StreamPoint): number => at.row * emulator.cols + at.col;

  /**
   * Moves one end of a selection to a cell, which is what Shift-click and right-click do.
   *
   * The end that moves is the one nearer the cell, as xterm's does: a cell before the selection
   * extends its start, one after extends its end, and one inside takes whichever end is closer.
   *
   * @param base - The selection that stands.
   * @param to - The cell that was clicked.
   * @returns The selection, with the end that stayed as its anchor.
   */
  function extendTo(base: StreamSelection, to: StreamPoint): StreamSelection {
    const range = selectionRange(emulator, base);
    if (range === undefined) {
      return { anchor: to, focus: to };
    }
    const [start, end] = range;
    const nearStart =
      order(to) <= order(start) ||
      (order(to) < order(end) && order(to) - order(start) < order(end) - order(to));
    return { anchor: nearStart ? end : start, focus: to };
  }

  /** The word or the line a cell is in, which is what a double-click or a triple-click selects. */
  function unitAt(at: StreamPoint, kind: 'line' | 'word'): [StreamPoint, StreamPoint] | undefined {
    return kind === 'word' ? wordAt(emulator, at) : lineAt(emulator, at);
  }

  /**
   * Moves the end of the selection being dragged to a position in the view.
   *
   * A drag that began as a double-click or a triple-click grows by the word or the line under
   * the pointer, and keeps the one that was clicked: dragging before it selects back to the start
   * of that unit, and past it to the end.
   */
  function reach(x: number, y: number): void {
    if (drag === undefined) {
      return;
    }
    drag.x = x;
    drag.y = y;
    const at = pointAt(x, y);
    // a report from the cell the press was on is not a move, and a Shift-click is still a click
    if (drag.base !== undefined && at.col === drag.anchor.col && at.row === drag.anchor.row) {
      return;
    }
    // it is a drag now, and not the click that would have extended what stood
    drag.base = undefined;
    const unit = drag.unit;
    if (unit === undefined) {
      selection.set({ anchor: drag.anchor, focus: at });
      return;
    }
    const there = unitAt(at, unit.kind) ?? [at, at];
    selection.set(
      order(at) < order(unit.start)
        ? { anchor: unit.end, focus: there[0] }
        : { anchor: unit.start, focus: there[1] }
    );
  }

  /** Reads one row of history towards the edge a drag is held past, and keeps on while it is. */
  function edgeScroll(): void {
    const edge = drag === undefined ? 0 : drag.y < 0 ? 1 : drag.y >= emulator.rows ? -1 : 0;
    if (edge === 0 || emulator.altScreen) {
      stopEdge();
      return;
    }
    if (edgeTimer !== undefined) {
      // the clock reads the rows from here on: a move along the edge is not another notch
      return;
    }
    scrollBy(edge);
    // started by the move that crossed the edge, and kept by the clock: a held button sends
    // nothing while the pointer is still, and the history goes on being read
    edgeTimer = setInterval(() => {
      const again = drag === undefined ? 0 : drag.y < 0 ? 1 : drag.y >= emulator.rows ? -1 : 0;
      if (again === 0 || emulator.altScreen) {
        stopEdge();
      } else {
        scrollBy(again);
      }
    }, EDGE_SCROLL);
    edgeTimer.unref?.();
  }

  // the place it starts at is not a move: there is nothing to have moved from
  moved();

  /** Scrolls the history by rows, clamped to what there is. */
  const scrollBy = (rows: number): void => {
    look(Math.min(emulator.scrollbackLength, Math.max(0, untrack(() => back.get()) + rows)));
  };

  const input = props.onInput;

  /** Leaves copy mode: the selection goes, and the view goes back to the live screen. */
  function leaveCopyMode(): void {
    copying.set(false);
    // not the press, if one is held: it began as the selection's and is swallowed to its release,
    // where ending it here would send the child the rest of a drag it never saw the start of
    clearSelection(false);
    if (untrack(() => back.get()) !== 0) {
      look(0);
    }
  }

  /** What a key does in copy mode: leave, or move through the history. */
  function copyKey(k: KeyEvent['key']): void {
    if (k.ctrl || k.meta) {
      return;
    }
    const page = Math.max(1, Math.floor(emulator.rows / 2));
    // the alternate screen has no history to move through, and only leaving is left
    const history = !emulator.altScreen;
    switch (k.name) {
      case 'escape':
      case 'q':
        leaveCopyMode();
        break;
      case 'up':
      case 'k':
        if (history) {
          scrollBy(1);
        }
        break;
      case 'down':
      case 'j':
        if (history) {
          scrollBy(-1);
        }
        break;
      case 'pageup':
        if (history) {
          scrollBy(page);
        }
        break;
      case 'pagedown':
        if (history) {
          scrollBy(-page);
        }
        break;
      case 'home':
      case 'g':
        if (history) {
          scrollBy(emulator.scrollbackLength);
        }
        break;
      case 'end':
      case 'G':
        if (history) {
          look(0);
        }
        break;
      default:
    }
  }

  element.onKey = (event: KeyEvent): void => {
    if (event.paste) {
      return;
    }
    const k = event.key;
    // copy mode: the keys are the view's and the child hears none of them. A key it has no use
    // for is swallowed rather than sent, which is what tmux does with one it has no binding for
    if (untrack(() => copying.get())) {
      event.stop();
      copyKey(k);
      return;
    }
    // Shift with the page keys reads the history, as a terminal's own window does.
    // Not on the alternate screen, which has none -- a full-screen program wants them
    if (k.shift && !k.ctrl && !k.meta && (k.name === 'pageup' || k.name === 'pagedown')) {
      if (!emulator.altScreen) {
        event.stop();
        const page = Math.max(1, Math.floor(emulator.rows / 2));
        scrollBy(k.name === 'pageup' ? page : -page);
        return;
      }
    }
    if (input === undefined) {
      return;
    }
    const data = encodeKey(k, emulator.modes);
    event.stop();
    // typing takes the view back to the live screen, which is where it is going
    if (untrack(() => back.get()) !== 0) {
      look(0);
    }
    if (data !== '') {
      input(data);
    }
  };

  element.onPaste = (event: PasteEvent): void => {
    if (untrack(() => copying.get())) {
      // nothing reaches the child in copy mode, and a paste is not the view's to do anything with
      event.stop();
      return;
    }
    if (input === undefined) {
      return;
    }
    event.stop();
    if (untrack(() => back.get()) !== 0) {
      look(0);
    }
    input(encodePaste(event.text, emulator.modes));
  };

  // a drag that began in the view holds the pointer, and a program that tracks
  // the mouse wants the moves of it
  element.hearsDrags = true;

  element.onMouse = (event: MouseEvent): void => {
    const area = element.content ?? element.box;
    if (area === undefined) {
      return;
    }
    let x = event.x - area.x;
    let y = event.y - area.y;

    // a drag that began as a selection is the selection's to the end, whatever the child has
    // asked for since and whether or not Shift is still down: deciding at the press is what
    // keeps a release from being sent to a child that never saw the press
    if (gesture === 'select') {
      // another button is neither the selection's to end nor the child's to be sent: it is swallowed
      // beside the held press, as a release of it would have been sent for a press the child never saw
      if (
        (event.kind === 'mousedown' || event.kind === 'mouseup') &&
        event.button !== gestureButton
      ) {
        event.stop();
        return;
      }
      if (event.kind === 'mousemove' && event.button === undefined) {
        // motion with nothing held says the button is up, and the release never came
        gesture = undefined;
        drag = undefined;
        stopEdge();
      } else if (event.kind === 'mousemove') {
        event.stop();
        // a drag with nothing to extend is one the screen changed under: swallowed to its release
        if (drag !== undefined) {
          reach(x, y);
          edgeScroll();
        }
        return;
      } else if (event.kind === 'mouseup') {
        event.stop();
        // a Shift press that never moved is a click, and a click extends what stood
        if (drag?.base !== undefined) {
          selection.set(extendTo(drag.base, pointAt(drag.x, drag.y)));
        }
        const held = drag === undefined ? undefined : untrack(() => selection.get());
        gesture = undefined;
        drag = undefined;
        stopEdge();
        const text = held === undefined ? '' : selectedText(emulator, held);
        if (text !== '') {
          props.onSelect?.(text);
        }
        return;
      }
    }

    // in copy mode the child has taken nothing: the mouse is the view's, which is the whole of it
    const copyOn = untrack(() => copying.get());
    const forwards = !copyOn && emulator.modes.mouse !== 'none' && input !== undefined;
    const takes =
      props.onSelect !== undefined &&
      !event.ctrl &&
      !event.meta &&
      (event.shift || !forwards) &&
      selectable();
    if (event.kind === 'mousedown' && event.button === 'left') {
      const standing = untrack(() => selection.get());
      // a Shift press over a selection is a click that extends it, until the pointer moves and
      // it is a drag that starts another -- so the selection stands for now
      const extending =
        takes &&
        event.shift &&
        (event.clicks ?? 1) < 2 &&
        standing !== undefined &&
        selectionRange(emulator, standing) !== undefined;
      if (!extending) {
        clearSelection();
      }
      // a press with Shift is the selection's wherever it lands, and without it wherever the
      // child has not taken the mouse; Alt and Ctrl are left to the router, which makes a block
      // of them. Not stopped: a click focusing the view is the press's default action
      if (takes) {
        gesture = 'select';
        gestureButton = event.button;
        stopEdge();
        const anchor = pointAt(x, y);
        drag = { anchor, base: extending ? standing : undefined, x, y };
        // the second press of a run takes the word under it and the third the line, and the
        // fourth begins again: a count that keeps going cycles, as kitty and WezTerm do
        const clicks = event.clicks ?? 1;
        const kind = clicks % 3 === 2 ? 'word' : clicks % 3 === 0 ? 'line' : undefined;
        const unit = kind === undefined ? undefined : unitAt(anchor, kind);
        if (kind !== undefined && unit !== undefined) {
          drag.unit = { end: unit[1], kind, start: unit[0] };
          drag.base = undefined;
          selection.set({ anchor: unit[0], focus: unit[1] });
        }
        return;
      }
    }

    // right-click extends a selection, as xterm's third button and kitty's right-click do. It is
    // the view's only where the mouse is: a child that took it is sent the press, and Shift is
    // spent on reaching the view
    if (
      event.kind === 'mousedown' &&
      event.button === 'right' &&
      props.onSelect !== undefined &&
      !forwards &&
      !event.ctrl &&
      !event.meta &&
      selectable()
    ) {
      const standing = untrack(() => selection.get());
      if (standing !== undefined && selectionRange(emulator, standing) !== undefined) {
        const extended = extendTo(standing, pointAt(x, y));
        gesture = 'select';
        gestureButton = event.button;
        stopEdge();
        drag = { anchor: extended.anchor, x, y };
        selection.set(extended);
        return;
      }
    }

    if (forwards && !event.shift) {
      // shift is how a terminal lets a person select over a program that has
      // taken the mouse, and so it is here: a shifted press began the view's selection above,
      // and any other shifted event (the wheel, motion with nothing held) is nobody's
      if (x < 0 || y < 0 || x >= emulator.cols || y >= emulator.rows) {
        // a press or a wheel outside the screen is not the child's; a drag that left it
        // is, and is held to its edge the way xterm holds it -- dropping the release
        // would leave the child thinking the button is still down
        if (event.kind !== 'mouseup' && event.kind !== 'mousemove') {
          return;
        }
        x = Math.max(0, Math.min(x, emulator.cols - 1));
        y = Math.max(0, Math.min(y, emulator.rows - 1));
      }
      const kind =
        event.kind === 'mousedown'
          ? 'press'
          : event.kind === 'mouseup'
            ? 'release'
            : event.kind === 'mousemove'
              ? 'move'
              : event.kind === 'wheel'
                ? 'wheel'
                : undefined;
      if (kind === undefined) {
        return;
      }
      const report: MouseReport = {
        button: event.button,
        ctrl: event.ctrl,
        kind,
        meta: event.meta,
        shift: event.shift,
        wheel:
          event.wheel === 'down' ||
          event.wheel === 'up' ||
          event.wheel === 'left' ||
          event.wheel === 'right'
            ? event.wheel
            : undefined,
        x,
        y,
      };
      const data = encodeMouse(report, emulator.modes);
      if (data !== undefined) {
        event.stop();
        input(data);
      }
      return;
    }

    // on the alternate screen the wheel is the arrow keys, when the program has not taken
    // the mouse and has not turned alternate scroll off. A pager does not take the mouse,
    // and the arrows are what it scrolls by. Only when there is a child to send them to
    if (
      event.kind === 'wheel' &&
      !copyOn &&
      emulator.altScreen &&
      emulator.modes.alternateScroll &&
      emulator.modes.mouse === 'none' &&
      input !== undefined &&
      (event.wheel === 'up' || event.wheel === 'down')
    ) {
      event.stop();
      const arrow = encodeKey({ ...ARROW, name: event.wheel }, emulator.modes);
      input(arrow.repeat(WHEEL_ROWS));
      return;
    }

    // otherwise the wheel reads the history, on the screen that has one
    if (event.kind === 'wheel' && !emulator.altScreen) {
      if (event.wheel === 'up') {
        event.stop();
        scrollBy(WHEEL_ROWS);
      } else if (event.wheel === 'down') {
        event.stop();
        scrollBy(-WHEEL_ROWS);
      }
    }
  };

  return element;
}
