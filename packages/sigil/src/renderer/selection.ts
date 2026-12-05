/**
 * Driving a selection from the mouse and the keyboard.
 *
 * The parts underneath are deliberately dumb: a `Selection` is two cells, the
 * canvas knows how to highlight and extract them, the tree knows which cells may
 * be copied, and `copyToClipboard()` knows OSC 52. What is left is the gesture,
 * and that is here rather than in the router for the reason every other decision
 * about what an app does with input is the app's: a drag is a selection only
 * where nothing else wanted it, and `enableSelection()` is how an app says so.
 *
 * **Why this exists at all.** Mouse tracking takes the terminal's own selection
 * away -- a terminal reporting the mouse stops doing its own -- so an app that
 * enabled it has, from the user's point of view, broken copy and paste. The
 * escape hatch is weaker than it looks: which key overrides tracking is the
 * terminal's own, shift in xterm and most of what followed it, and **alt/option
 * in iTerm2, where shift does nothing at all**. Nothing an app can detect or
 * influence. So this gives selection back.
 */

import { createSelection, type Selection, type SelectionMode } from '../canvas/index.js';
import type { InputRouter, MouseEvent } from '../input/index.js';
import {
  type ClipboardCopy,
  type ClipboardOptions,
  copyToClipboard,
} from '../terminal/clipboard.js';
import type { Renderer } from './index.js';

/** Which modifier makes a drag rectangular. */
export type BlockModifier = 'alt' | 'ctrl' | 'none';

/**
 * What `enableSelection()` takes: which modifier makes a drag rectangular, whether to bind keys,
 * the clipboard options, and whether letting go of a drag copies it.
 */
export interface SelectionOptions {
  /**
   * What makes a drag rectangular rather than linear. Alt by default.
   *
   * Alt is what Windows Terminal and iTerm2 use for a block selection, so it is
   * the one people already know -- and it carries a caveat worth knowing before
   * it reads as a bug: **in iTerm2 alt is also what overrides mouse reporting**,
   * so an alt-drag there never reaches the app at all. That is not a failure of
   * this option. What the user gets instead is the terminal's own selection,
   * which is the thing they were reaching for; and `'ctrl'`, which is xterm's
   * spelling, is here for an app that wants the block mode reachable everywhere.
   * `'none'` turns the gesture off and leaves the mode to `begin()`.
   */
  block?: BlockModifier;
  /** What `copy()` passes through to the clipboard. */
  clipboard?: ClipboardOptions;
  /**
   * Whether letting go of a drag copies what it selected, over OSC 52. Off by default.
   *
   * Only the release that ends a drag **this driver began** copies: an unshifted left press,
   * then the left release, with something selected. A click selects nothing and so copies
   * nothing, and a release with no such press behind it -- shift let go mid-click, a press
   * the terminal kept or that landed outside the window -- copies nothing either, because
   * the selection it would read is one an earlier gesture left and not one this one made. It
   * goes through `copy()`, so `clipboard` applies and so does every caveat there:
   * there is no reply to an OSC 52.
   *
   * Release is the one trigger an app can claim without taking a key. Ctrl-C is the abort,
   * Ctrl-Shift-C reaches the app as the same byte without the Kitty protocol, and a chord an
   * app picks is one its own editor may already read; a terminal's own "copy on select" is
   * also release, so there is nothing to learn. An app that wants a key leaves this off and
   * calls `copy()` from a binding.
   *
   * A drag that a scroll cut short -- a log that follows its tail appending under it -- still
   * copies the text that was highlighted when the scroll cleared it, since that is what the
   * person saw selected. Further motion of such a drag selects nothing.
   */
  copyOnRelease?: boolean;
  /**
   * Whether shift and an arrow key extend the selection. On by default.
   *
   * Only while **nothing is focused**, which is the rule `03-focus.js` already
   * follows for its own `q`: a focused text input owns shift-arrow for its own
   * selection, and a binding sees every key before anything focused does, so
   * taking it unconditionally would steal it. With nothing focused there is
   * nothing it could belong to.
   *
   * With no selection, shift-arrow starts one at the canvas's own origin, which
   * is the only cell this layer can name -- an app that wants somewhere else
   * calls `begin()` first.
   */
  keys?: boolean;
}

/**
 * What `enableSelection()` hands back: the selection as it stands, ways to begin, extend and clear
 * it, and its text.
 */
export interface SelectionHandle {
  /** Clears the selection. */
  clear(): void;
  /**
   * Writes the selected text to the clipboard with OSC 52.
   *
   * **There is no default binding for this**, which is settled rather than
   * missing: Ctrl-C is the abort and the binding order exists so that an app
   * cannot become unquittable, and Ctrl-Shift-C reaches a terminal as the same
   * `0x03` Ctrl-C does without the Kitty keyboard protocol. A framework claiming
   * either would be claiming a key it cannot hear or one it must not take, so an
   * app binds whatever it likes and calls this.
   *
   * @param opts - Overrides whatever `enableSelection()` was given.
   * @returns What was sent. **Never a claim that the clipboard changed** -- there
   *   is no reply to an OSC 52, several terminals refuse it, and tmux needs
   *   `set -g set-clipboard on`.
   */
  copy(opts?: ClipboardOptions): ClipboardCopy;
  /** What is selected, if anything. */
  readonly current: Selection | undefined;
  /**
   * Selects from one cell, which is what a drag or a keyboard extension grows.
   *
   * @param x - The column, in the canvas's own cells.
   * @param y - The row.
   * @param mode - Linear by default.
   */
  begin(x: number, y: number, mode?: SelectionMode): void;
  /**
   * Moves the focus end to a cell, keeping the anchor where it was.
   *
   * With no anchor to keep -- nothing selected, or the renderer dropped the selection since,
   * as a scroll under it does -- this begins a selection at the cell instead.
   *
   * @param x - The column.
   * @param y - The row.
   */
  extend(x: number, y: number): void;
  /**
   * Takes the handlers off. The selection itself is left where it was.
   *
   * Called for you when the renderer is disposed: the router is the app's and
   * outlives it, and shift-arrow bindings left on it would go on stopping keys
   * for a selection nothing will paint.
   */
  stop(): void;
  /** The selected text, read off the frame last painted. */
  text(): string;
}

/**
 * Which way an arrow key moves.
 *
 * Null-prototype, which is the rule this repo records for every lookup table it
 * has: on a plain object `constructor` reads back a truthy function, so a key of
 * that name would be a step whose `x` is `undefined` and a focus of `NaN`.
 *
 * The prototype rather than an `Object.hasOwn` beside it, which is **one**
 * mechanism where the convention asks for two -- and the reason is that the
 * second half of that convention is about the *write* side, `lookup['__proto__']
 * = name` going through an accessor and being dropped, which a frozen constant
 * nobody writes to cannot have. Both were written and a sabotage pass found each
 * covered by the other, which is the masking this file already records from the
 * JSX source-type pinning: with two, removing either fails nothing.
 */
const ARROWS: Record<string, { x: number; y: number }> = {
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
};
// set afterwards rather than written as a `__proto__` key, which is the rule the
// template's own tables record: that key makes TypeScript type the literal
// loosely, and the point here is the runtime defense rather than the spelling
Object.setPrototypeOf(ARROWS, null);

/** Whether a mouse event carries the modifier that asks for a block. */
function wantsBlock(event: MouseEvent, modifier: BlockModifier): boolean {
  return modifier === 'alt' ? event.meta : modifier === 'ctrl' ? event.ctrl : false;
}

/**
 * Wires a selection up to a router.
 *
 * @param view - The renderer, which holds the selection and paints it.
 * @param input - The router. Mouse tracking has to be on for a drag to arrive.
 * @param opts - The block modifier, the keyboard, the clipboard options, and `copyOnRelease`.
 * @returns The handle.
 */
export function enableSelection(
  view: Renderer,
  input: InputRouter,
  opts: SelectionOptions = {}
): SelectionHandle {
  const block = opts.block ?? 'alt';
  const clipboard = opts.clipboard;
  const copyOnRelease = opts.copyOnRelease === true;

  /**
   * Whether an unshifted left press is down, for `copyOnRelease`.
   *
   * Not `anchor`, which is left standing after a release so that `extend()` has a mode to
   * read, and so cannot say whether a button is down.
   */
  let pressed = false;

  /** Where the current gesture started, and in which mode. */
  let anchor: { mode: SelectionMode; x: number; y: number } | undefined;
  let offDispose: (() => void) | undefined;

  /**
   * The selection this driver last handed the renderer, until it is cleared or found gone.
   *
   * Compared with `view.selection` by identity, which is how the driver learns the renderer
   * dropped it: a scroll under it does, and that is the renderer's own clear, which tells nobody.
   */
  let shown: Selection | undefined;

  /**
   * What `shown` read as on a frame that was still painting it, for `copyOnRelease`.
   *
   * Kept because a scroll drops the selection and the text under its cells goes with it, so
   * the release would have nothing left to read. Taken only while a press is down and only
   * when asked for; `handle.copy()` never reads it.
   */
  let kept: string | undefined;

  /**
   * The mode of the selection the renderer dropped, until the next gesture begins.
   *
   * A drop takes the anchor and the selection with it, and `extend()` after one begins afresh:
   * it is a keyboard or an app asking to grow what was selected, so what it grows into is a
   * block where the dropped one was a block. Cleared by `clear()` and by a left press, the two
   * ways to have no selection and no anchor without a drop to be noticed; any other way
   * to put one up replaces it, because `reconcile()` writes it again on the next drop.
   */
  let dropped: SelectionMode | undefined;

  /**
   * Notices that the renderer dropped what this driver showed, and ends the gesture if so.
   *
   * The anchor is a cell of a screen whose text has since moved, so a drag that went on from it
   * would select over text nobody pressed on. Only the anchor goes: the renderer already owns
   * the selection, and a `setSelection(undefined)` here would be the second clear its own
   * entry refuses. `pressed` stays, because the button is still down and the release is still
   * the one that copies.
   */
  function reconcile(): void {
    if (shown && view.selection !== shown) {
      dropped = shown.mode;
      shown = undefined;
      anchor = undefined;
    }
  }

  /** Sends text to the clipboard, which is what `copy()` is for what is selected. */
  function send(text: string, over?: ClipboardOptions): ClipboardCopy {
    return copyToClipboard(view.backend.terminal, text, { ...clipboard, ...over });
  }

  /** Puts a selection up and remembers it, so that a drop can be told from a change. */
  function show(next: Selection | undefined): void {
    shown = next;
    view.setSelection(next);
  }

  const handle: SelectionHandle = {
    begin(x, y, mode = 'linear'): void {
      anchor = { mode, x, y };
      show(createSelection({ x, y }, { x, y }, mode));
    },

    clear(): void {
      anchor = undefined;
      dropped = undefined;
      kept = undefined;
      show(undefined);
    },

    copy(over?: ClipboardOptions): ClipboardCopy {
      return send(view.selectionText(), over);
    },

    get current() {
      return view.selection;
    },

    extend(x, y): void {
      // an anchor the renderer's drop left behind is not a place to extend from
      reconcile();
      const from = anchor ?? view.selection?.anchor;
      const mode = anchor?.mode ?? view.selection?.mode ?? dropped ?? 'linear';
      if (!from) {
        handle.begin(x, y, mode);
        return;
      }
      anchor ??= { mode, x: from.x, y: from.y };
      show(createSelection(from, { x, y }, mode));
    },

    stop(): void {
      offDispose?.();
      offFrame?.();
      offMouse();
      offResize();
      offKeys?.();
    },

    text(): string {
      return view.selectionText();
    },
  };

  const offMouse = input.onMouse((event) => {
    // first, whatever the event is: a selection the renderer dropped under a scroll ends the
    // drag it belonged to, and everything below reads the anchor
    reconcile();

    // both ends of a press are read before the shift test below, whatever it says. A release
    // that shift was held for ends the press all the same, and a press that shift was held
    // for is not one of ours and ends whatever press was still standing: left set, either
    // would make the next lone release copy what an earlier gesture selected
    if (event.kind === 'mousedown' && event.button === 'left') {
      pressed = !event.shift;
      kept = undefined;
      dropped = undefined;
    }
    // motion with nothing held is the terminal saying the button is up: a release that never
    // reached the driver, which would otherwise leave `pressed` standing for a later lone
    // release to copy what a drop took long before. Only where motion is reported without a
    // button (`MouseOptions.motion`), which is not the default
    if (event.kind === 'mousemove' && event.button === undefined && pressed) {
      pressed = false;
    }
    if (event.kind === 'mouseup' && event.button === 'left') {
      // a release the router says has no press behind it is not the end of the one this driver
      // heard begin. An element stops the release of its own drag -- a text area, a slider -- and
      // the router has ended that press all the same, so the next release is lone and arrives
      // with `paired: false` while `pressed` is still standing here (SIG-899)
      const ended = pressed && event.paired !== false;
      const text = kept;
      pressed = false;
      if (copyOnRelease && ended && !event.shift) {
        // what the drag showed last, when a scroll dropped it before the release: it is the
        // text that was highlighted, which is what the person means to have copied, and the
        // cells it was read from now hold something else. A selection still standing is read
        // as it is, which is `copy()`'s own answer
        if (!view.selection && text) {
          send(text);
        } else {
          handle.copy();
        }
      }
      return;
    }

    // shift is left alone, deliberately. Where a terminal honours it as the
    // override this never sees the report at all; where it forwards one with the
    // shift bit set, acting on it would put a selection of ours underneath the
    // terminal's own. Either way the user's muscle memory is the terminal's to
    // serve
    if (event.shift) {
      return;
    }

    if (event.kind === 'mousedown' && event.button === 'left') {
      // the press clears and records, and does **not** select: a click with no
      // drag leaves nothing selected, which is what a terminal does. The first
      // motion report is what makes a selection, which is why `anchor` is kept
      // here rather than as a one-cell selection nobody asked for
      anchor = {
        mode: wantsBlock(event, block) ? 'block' : 'linear',
        x: event.x,
        y: event.y,
      };
      show(undefined);
      return;
    }

    if (event.kind === 'mousemove' && anchor && event.button === 'left') {
      show(createSelection(anchor, { x: event.x, y: event.y }, anchor.mode));
    }
  });

  /**
   * Reads the selection while a frame is still showing it, for `copyOnRelease`.
   *
   * At the top of a frame, which is before the flush that drains the scroll mark and drops the
   * selection: the cells are the last frame's, which is what the person was looking at, so this
   * is the text they saw under it. Every frame while a press is down, so that text changing in
   * place under a held selection is followed; an app that does not ask pays for no read, and a
   * drag reads once per frame rather than once per motion report.
   */
  const offFrame = copyOnRelease
    ? view.onFrame(() => {
        if (pressed && shown && view.selection === shown) {
          kept = view.selectionText();
        }
      })
    : undefined;

  /**
   * A resize ends the gesture, because the anchor is a cell of the old grid.
   *
   * The renderer drops the *selection* on a resize, for the reason the canvas
   * discards both buffers there: a cell pair names a screen that no longer
   * exists. The anchor is a cell of that same grid and is held here rather than
   * on the renderer, so clearing one and not the other left a drag still in
   * progress writing the selection straight back from the pre-resize cell -- the
   * highlight and `selectionText()` both returning, anchored where nothing is any
   * more. `extend()` read the same stale anchor.
   *
   * The anchor and nothing else: `view.setSelection(undefined)` here as well
   * would be a second mechanism for a thing the renderer already owns, and two
   * that cover each other is what a sabotage pass cannot tell apart -- which this
   * file has already been caught by once, over the lookup tables below.
   */
  const offResize = input.onResize(() => {
    anchor = undefined;
    // the same gesture, ended in the same place
    pressed = false;
  });

  const offKeys =
    opts.keys === false
      ? undefined
      : input.bind((event) => {
          if (!event.key.shift) {
            return;
          }
          // nothing focused only, for the reason `SelectionOptions.keys` gives:
          // a binding is ahead of the focused element, and shift-arrow inside a
          // text field is that field's
          if (input.focus.current.get() !== undefined) {
            return;
          }
          const step = ARROWS[event.key.name];
          if (!step) {
            return;
          }
          event.stop();

          const at = view.selection?.focus;
          if (!at) {
            // the canvas's own origin, which is the only cell this layer can
            // name without inventing a caret nothing else reads
            handle.begin(0, 0);
            return;
          }
          // clamped, unlike a drag: a press captures the pointer so a drag's
          // focus may legitimately be off the canvas, while an arrow key has no
          // capture to honour -- and an unclamped focus walking further off the
          // edge every keystroke is a selection that looks stuck for as many
          // presses as it took to get there
          handle.extend(
            Math.max(0, Math.min(view.backend.width - 1, at.x + step.x)),
            Math.max(0, Math.min(view.backend.height - 1, at.y + step.y))
          );
        });

  // and off again when the renderer goes, because the router does not: the
  // keys above are stopped, and a router the app goes on owning would lose them
  // to a selection nothing will paint. Last, because a renderer that has already
  // gone calls this at once
  offDispose = view.onDispose(() => handle.stop());

  return handle;
}
