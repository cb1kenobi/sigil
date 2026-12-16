/**
 * The mouse: which element the pointer is over, which one a held button belongs
 * to, and the route a report takes through the tree.
 *
 * `mouse.ts` is the grammar of a report and says nothing about where it lands. This
 * is the half that does: a report in screen coordinates is placed on the canvas,
 * hit-tested, captured by the press that began it, and walked through the tree and
 * then the router's own handlers -- with `:hover` and the enter and leave it implies
 * following the pointer. It was ten inner functions and two `let`s of
 * `createInput()` (SIG-787), reachable only through a router with a stream behind
 * it and a report to write out as bytes.
 *
 * What it needs from the router is four things and the options it was built with:
 * whether the router has stopped, where to ask the terminal for the cursor (which is
 * how a canvas learns where it sits), and what moves the focus, because a press that
 * nothing stopped is the mouse's default action. It is handed them rather than
 * reading them off a closure, which is what makes a mouse buildable over an element
 * tree and a surface that is a plain object.
 *
 * ```js
 * const mouse = createPointer({ cursor, focus, mouse: { surface }, root, stopped: () => false });
 * mouse.onMouse((event) => console.log(event.kind, event.x, event.y));
 * mouse.take('\u001b[<0;5;3M'); // true: it was a report, and not a key
 * ```
 */

// `element/hit.js` rather than the element barrel, which is the same precision
// the renderer takes over this module: `Element` is a type and erases, while these
// two are real code and this is the one file that needs them
import { ancestry, hitTest } from '../element/hit.js';
import type { Element } from '../element/index.js';
import {
  type MouseButton,
  type MouseEventKind,
  type MouseReport,
  parseMouseReport,
  type WheelDirection,
} from './mouse.js';

/**
 * Two presses of one button on one cell this close together are a double-click, in milliseconds.
 *
 * The router counts a run of them into `MouseEvent.clicks` against this, and a component that
 * counts its own -- `Pane`'s edge, `ListView`'s rows -- reads the same number. One number for
 * all of them, because a double-click that is 400ms on a pane's edge and something else on a
 * list row is two mice (SIG-280 gave it one home, SIG-1242 moved it beside the count).
 */
export const DOUBLE_CLICK_MS: number = 400;

/**
 * A mouse event on its way through the tree.
 *
 * Stoppable and bubbling, exactly like a key -- but with **no bindings-first
 * step**. That ordering exists so a focused input cannot swallow Ctrl-C, and
 * there is no mouse analogue of being unable to quit: the router's own handlers
 * see what the tree did not stop, and what it stopped with
 * `stop({ router: true })`, rather than what it has not seen yet.
 *
 * `x` and `y` are the canvas's own cells, zero-based. They may be **outside** the
 * canvas while a button is held, because a press captures the pointer: a drag
 * that wanders off the region still reports to whatever the press landed on,
 * which is the only way a component can find out that the drag ended.
 */
export interface MouseEvent {
  /**
   * Which button, where there is one.
   *
   * `undefined` for a wheel and for motion with nothing held.
   */
  readonly button: MouseButton | undefined;
  /**
   * For a `mousedown`, a `mouseup` and a `click`, how many presses of this button there have been
   * in a row: `1` for a press on its own, `2` for the second within `DOUBLE_CLICK_MS` and on the
   * same cell, `3` for the third, and on counting up for as long as they keep coming.
   *
   * What a double-click and a triple-click are, as the DOM's `detail` has it. A release and the
   * click it ends carry the count of the press they belong to, so a handler on any of the three
   * reads the same number. It is a count of **presses**, and says nothing about whether the
   * pointer stayed on one element: that is for the handler, which knows what a second click on
   * its own thing means. `undefined` for every other kind, for a release whose press this router
   * never saw, and for an event something other than the router built.
   */
  readonly clicks?: number | undefined;
  readonly ctrl: boolean;
  /**
   * The element currently being asked, which changes as the event bubbles.
   *
   * `undefined` once the event has left the tree and is reaching the router's own
   * handlers, because at that point it is not at an element at all.
   */
  readonly current: Element | undefined;
  readonly kind: MouseEventKind;
  /** Alt, which xterm calls meta and reports in the same bit. */
  readonly meta: boolean;
  /**
   * For a `mouseup`, whether this router saw the press it ends.
   *
   * `false` is a **lone** release: one whose press the router never saw, or whose release it
   * has already delivered -- a press outside the canvas, a terminal that only focused its window
   * on the click, or the second of two releases for one press. It is the router's own
   * bookkeeping rather than the tree's, so it is right where the tree is not: an element that
   * stopped the release of its drag has still ended that press, and the next release is lone.
   * `undefined` for every other kind, and for an event something other than the router built.
   */
  readonly paired?: boolean | undefined;
  readonly shift: boolean;
  /**
   * Stops the event reaching anything further.
   *
   * `{ router: true }` stops the walk of the tree and nothing else: the router's own
   * `onMouse()` handlers still hear it, as they hear an event the tree did not stop.
   * It is for an element that ends an event for everything above it and still has the
   * gesture it belongs to heard -- a modal's drag, which a selection reads.
   */
  stop(options?: { router?: boolean }): void;
  readonly stopped: boolean;
  /**
   * For a `click`, the element the press landed on, which is not the target: a click
   * goes to the nearest box holding the press and the release, so a drag from one
   * element to another is a click on whatever contains both. `undefined` for every
   * other kind, and for a click whose press this router never saw.
   */
  readonly origin?: Element | undefined;
  /**
   * The element the event was dispatched to, which does not change.
   *
   * `undefined` for a report that landed on no element -- inside the canvas but
   * outside every box, or the pointer leaving the canvas altogether. Such an
   * event reaches the router's handlers and nothing else, which is the one thing
   * only a router-level handler can see.
   */
  readonly target: Element | undefined;
  /** Which way the wheel turned, for a `wheel` event and nothing else. */
  readonly wheel: WheelDirection | undefined;
  /** The column, zero-based, in the canvas's own cells. */
  readonly x: number;
  /** The row, zero-based, in the canvas's own cells. */
  readonly y: number;
}

/** A function that handles one mouse event. */
export type MouseHandler = (event: MouseEvent) => void;

/**
 * What the router asks of a canvas: where it sits, and how big it is.
 *
 * A structural interface rather than an import of `CanvasBackend`, which is the
 * shape `InputStream` and `OutputStream` already take here: the router needs four
 * things from a canvas and naming them is cheaper than depending on one. Every
 * backend satisfies it.
 */
export interface MouseSurface {
  readonly height: number;
  /**
   * Learns where the canvas sits on screen, given a way to ask the terminal.
   *
   * @param probe - Asks for the cursor position.
   * @returns Whether the origin is now known.
   */
  locate(probe: () => Promise<{ column: number; row: number } | undefined>): Promise<boolean>;
  readonly origin: { x: number; y: number } | undefined;
  /**
   * Translates a one-based screen coordinate into a zero-based canvas one.
   *
   * @returns `undefined` while the origin is unknown.
   */
  toCanvas(column: number, row: number): { x: number; y: number } | undefined;
  readonly width: number;
}

/**
 * What tracking the mouse takes: whether to report the pointer with nothing held, and the surface
 * to translate a report against.
 */
export interface MouseOptions {
  /**
   * Whether to report the pointer with nothing held, which is what `:hover`
   * needs.
   *
   * Off by default, and that is the whole of the trade: on is xterm's `1003`,
   * which reports **every cell the pointer crosses**, for as long as the app runs,
   * over what may be an ssh link. Off is `1002`, which reports presses, releases
   * and motion only while a button is held -- so the pointer's position between
   * clicks is not a thing the app knows.
   *
   * `:hover`, `mouseenter` and `mouseleave` are therefore tracked **only** when
   * this is on. Writing them from a press instead would be worse than not writing
   * them: with no motion to clear it, a hover set by a click sticks to whatever
   * was clicked until something else is. Which means with this off, `:hover`
   * matches nothing -- exactly the behaviour it had before there was a mouse at
   * all, so no sheet changes meaning by turning tracking on.
   *
   * The alternative considered was turning `1003` on by itself whenever some rule
   * in some sheet uses `:hover`. It is refused: a sheet is one of two consumers
   * -- a `mousemove` handler wants motion just as much and no scan can see one --
   * and sheets are swapped at runtime, so the wire cost would come and go
   * underneath the app with nobody having asked for it.
   */
  motion?: boolean;
  /**
   * The canvas a report's screen coordinates are translated against.
   *
   * Required, and inside the option rather than beside it, because a report is in
   * screen coordinates and a canvas does not know where it sits -- so mouse
   * tracking without something to translate against is a mouse that silently
   * does nothing. Pass the renderer's `backend`.
   */
  surface: MouseSurface;
}

/** What the mouse asks of the router that owns it. */
export interface PointerContext {
  /**
   * Asks the terminal where the cursor is, which is how a canvas learns where it
   * sits on screen.
   *
   * @returns The position, or nothing where the terminal did not answer.
   */
  cursor(): Promise<{ column: number; row: number } | undefined>;
  /**
   * Focuses an element, which is what a press nothing stopped does to the nearest
   * focusable one under it.
   */
  focus(element: Element | undefined): void;
  /**
   * What to track and what to translate a report against. Without it every report
   * is claimed and dropped, which is what a router with no mouse does with one.
   */
  mouse?: MouseOptions;
  /** The tree a report is hit-tested against. */
  root?: Element;
  /** Whether the router has been stopped, which is asked before a probe goes out. */
  stopped(): boolean;
}

/** The mouse, and the handful of things the router asks of it. */
export interface Pointer {
  /**
   * Forgets the hover chain and every held button, and hands back who was hovered.
   *
   * What `stop()` does without dispatching the leave a moving pointer would have:
   * nothing will ever clear a hover state otherwise, because the reports have
   * stopped.
   *
   * @returns The elements that were under the pointer, innermost first.
   */
  forget(): Element[];
  /** The element under the pointer, innermost, which is always `undefined` without motion. */
  readonly hovered: Element | undefined;
  /**
   * Asks the terminal where the canvas is, once, where there is a canvas to place.
   *
   * @returns Settles when the question has been answered or given up on.
   */
  locate(): Promise<void>;
  /**
   * Adds a handler for a mouse event the tree did not stop, or stopped with
   * `stop({ router: true })`.
   *
   * @param handler - What to run.
   * @returns Removes it.
   */
  onMouse(handler: MouseHandler): () => void;
  /**
   * Offers a decoded sequence to the mouse.
   *
   * @param sequence - Exactly what the terminal sent.
   * @returns Whether it was a mouse report, and so must not be dispatched as a key.
   */
  take(sequence: string): boolean;
}

/**
 * Builds a mouse with nothing hovered and nothing held.
 *
 * @param context - What the router lends it.
 * @returns The mouse.
 */
export function createPointer(context: PointerContext): Pointer {
  const { mouse, root } = context;
  const mousers = new Set<MouseHandler>();

  /**
   * The chain under the pointer, innermost first.
   *
   * Always empty without motion tracking: with nothing reporting where the
   * pointer is between clicks, "under the pointer" has no answer, and a hover set
   * from a press would stick to whatever was clicked with nothing to clear it.
   */
  let hovering: Element[] = [];

  /**
   * Which element each held button was pressed on.
   *
   * The capture. A key's identity is the button, so two buttons held at once are
   * two entries, and a button being in here at all is what says a release belongs
   * to this app.
   */
  const pressed = new Map<MouseButton, Element | undefined>();

  /**
   * The last press of each button: when, where, and how many there have been in a row.
   *
   * Kept after the release, because the press that makes a double-click comes after the first
   * one ended. A press continues the run only if it is of the same button, on the same cell and
   * within `DOUBLE_CLICK_MS` of the one before it -- measured press to press, which is how long
   * a person takes to click twice and not how long the first was held. Another button, another
   * cell or a pause starts again at one.
   */
  const lastPress = new Map<MouseButton, { at: number; clicks: number; x: number; y: number }>();

  /** Whether a cursor probe is already out, so a burst of reports asks once. */
  let locating = false;

  /** Everything a mouse event carries that is not its kind or its target. */
  interface MouseDetail {
    button: MouseButton | undefined;
    clicks?: number | undefined;
    ctrl: boolean;
    meta: boolean;
    origin?: Element | undefined;
    paired?: boolean | undefined;
    shift: boolean;
    wheel: WheelDirection | undefined;
    x: number;
    y: number;
  }

  /**
   * Walks a mouse event through a list of elements and then the router's handlers.
   *
   * The list rather than "the target and its ancestors", because enter and leave
   * are dispatched along the difference between two chains rather than bubbled --
   * one event construction, two ways of choosing who sees it.
   *
   * @param kind - Which event.
   * @param target - What it was addressed to, which does not change as it walks.
   * @param chain - Who sees it, in order.
   * @param detail - The position, the button, and the modifiers.
   * @param router - Whether the router's own handlers see it once the chain has.
   * @returns Whether something stopped it.
   */
  function deliver(
    kind: MouseEventKind,
    target: Element | undefined,
    chain: readonly Element[],
    detail: MouseDetail,
    router = true
  ): boolean {
    let stopped = false;
    /** Whether the stop left the router's handlers to hear the event. */
    let routed = false;
    /** Whether a router handler stopped it, which is the one that ends the router's walk. */
    let routerStopped = false;
    let current: Element | undefined = target;

    const event: MouseEvent = {
      button: detail.button,
      clicks: detail.clicks,
      ctrl: detail.ctrl,
      get current() {
        return current;
      },
      kind,
      meta: detail.meta,
      origin: detail.origin,
      paired: detail.paired,
      shift: detail.shift,
      stop(options): void {
        if (current === undefined) {
          routerStopped = true;
        } else if (options?.router === true && !stopped) {
          routed = true;
        }
        stopped = true;
      },
      get stopped() {
        return stopped;
      },
      target,
      wheel: detail.wheel,
      x: detail.x,
      y: detail.y,
    };

    for (const element of chain) {
      current = element;
      element.onMouse?.(event);
      if (stopped) {
        break;
      }
    }

    if (stopped && !routed) {
      return true;
    }

    if (!router) {
      return stopped;
    }

    // past the tree, so the event is not at an element any more
    current = undefined;

    // a copy, and `has`: the rule in the module docblock
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const handler of [...mousers]) {
      if (!mousers.has(handler)) {
        continue;
      }
      handler(event);
      if (routerStopped) {
        return true;
      }
    }

    return stopped;
  }

  /** Target then ancestors, which is every kind but enter and leave. */
  function bubble(kind: MouseEventKind, target: Element | undefined, detail: MouseDetail): boolean {
    return deliver(kind, target, ancestry(target), detail);
  }

  /**
   * Moves `:hover` and fires the enter and leave that implies.
   *
   * `:hover` is set on the whole chain rather than on the innermost element,
   * because in CSS the pointer is inside every box that contains it -- a
   * `.row:hover` rule has to match the row when the pointer is over the text
   * inside it. One source, the state derived from it, and no second thing to keep
   * in agreement, which is exactly how focus works.
   *
   * @param next - The chain under the pointer now, innermost first.
   * @param detail - What the report that moved it carried.
   */
  function setHover(next: Element[], detail: MouseDetail): void {
    const before = hovering;
    if (before.length === next.length && before.every((it, i) => it === next[i])) {
      return;
    }

    const wanted = new Set(next);
    const had = new Set(before);
    /** Innermost first, which is the order the DOM leaves in. */
    const left = before.filter((it) => !wanted.has(it));
    /** Outermost first, which is the order the DOM enters in. */
    const entered = next.filter((it) => !had.has(it)).reverse();

    hovering = next;

    // every state first, so a handler that reads `element.states` sees the answer
    // rather than the question
    for (const it of left) {
      it.setState('hover', false);
    }
    for (const it of entered) {
      it.setState('hover', true);
    }

    // and *not* bubbled, which is the one place the dispatch differs by kind.
    // Moving from a child to its sibling leaves the child and enters the sibling
    // and does not leave their parent, which the pointer never left -- a bubbling
    // leave would say it did, which is precisely why the DOM has two spellings of
    // this event. The difference between the two chains is the answer, so the
    // difference is what is dispatched
    for (const it of left) {
      if (deliver('mouseleave', it, [it], detail)) {
        return;
      }
    }
    for (const it of entered) {
      if (deliver('mouseenter', it, [it], detail)) {
        return;
      }
    }
  }

  /**
   * Hands a captured move to each element under the pointer that asked to hear
   * one, `hearsDrags`.
   *
   * The capture is untouched: this runs after the holder's move, and adds an event
   * rather than redirecting one. Each is addressed to the element itself and not
   * bubbled, the way `mouseenter` is, since an ancestor that did not ask must not
   * be told -- and it does not reach the router's handlers, which have had this
   * report's move already. An element on the captured move's own path is skipped,
   * because it was offered that move by bubbling and a second copy would be one
   * report heard twice -- the path as it was dispatched along, since a holder's
   * handler may move itself out of the tree. Read off `hovering`, so it is under
   * `mouse.motion` alone, and an element is told about the moves while it has
   * `:hover`, which its own enter and leave bracket.
   *
   * @param path - The holder and its ancestors, which have the move already.
   * @param detail - What the report carried.
   */
  function overhear(path: readonly Element[], detail: MouseDetail): void {
    const told = new Set(path);
    for (const it of hovering) {
      if (it.hearsDrags && !told.has(it)) {
        deliver('mousemove', it, [it], detail, false);
      }
    }
  }

  /**
   * Asks the terminal where the canvas is, once.
   *
   * Lazily, on the first report that cannot be placed, and again after every
   * re-anchor -- which is the same invalidation list the anchor already has. What
   * it costs is the one report that found out, which is paid on a resize, on a
   * line written above the region, and on an eviction.
   */
  async function relocate(): Promise<void> {
    if (!mouse || locating || context.stopped()) {
      return;
    }
    locating = true;
    try {
      await mouse.surface.locate(() => context.cursor());
    } catch {
      // a probe that threw did not answer, which is the same answer as a terminal
      // that said nothing: the origin stays unknown and the next report asks
      // again. Swallowed rather than reported, because nobody asked for this
      // report and a frame must not come down over a mouse move.
      //
      // What that also swallows is a *write* that failed outright, which
      // `InputRouter.query()` rejects over on the ground that a broken stream is
      // not a quiet terminal -- and here there is nobody to tell, since this runs
      // inside the stream's `data` listener. So a stream fault costs the mouse and
      // nothing else, silently. Written down because it cost a debugging round:
      // the screen model in the test suite threw over the `CSI 6 n` it had not been
      // taught, and this is where the throw went
    } finally {
      locating = false;
    }
  }

  /** Whether a canvas coordinate is actually on the canvas. */
  function onCanvas(at: { x: number; y: number }): boolean {
    const surface = mouse?.surface;
    return (
      surface !== undefined &&
      at.x >= 0 &&
      at.y >= 0 &&
      at.x < surface.width &&
      at.y < surface.height
    );
  }

  /** The nearest element containing both, if there is one. */
  function common(a: Element | undefined, b: Element | undefined): Element | undefined {
    if (!a || !b) {
      return undefined;
    }
    const up = new Set(ancestry(a));
    for (let at: Element | undefined = b; at; at = at.parent) {
      if (up.has(at)) {
        return at;
      }
    }
    return undefined;
  }

  /**
   * Focuses the nearest focusable ancestor of what was pressed.
   *
   * Nothing focusable under the pointer leaves the focus where it was rather than
   * clearing it. A browser blurs there; this does not, because what that comes to
   * in a terminal is the keyboard stopping because the pointer brushed a border --
   * and a click that landed on nothing focusable said nothing about focus.
   */
  function focusFromPress(target: Element | undefined): void {
    for (let at = target; at; at = at.parent) {
      if (at.focusable) {
        context.focus(at);
        return;
      }
    }
  }

  /**
   * Hit-tests a report and walks whatever event it means through the tree.
   *
   * @param report - The report, in the terminal's own screen coordinates.
   */
  function routeMouse(report: MouseReport): void {
    if (!mouse) {
      return;
    }

    const at = mouse.surface.toCanvas(report.column, report.row);
    if (!at) {
      void relocate();
      return;
    }

    const detail: MouseDetail = {
      button: report.button,
      ctrl: report.ctrl,
      meta: report.meta,
      shift: report.shift,
      wheel: report.wheel,
      x: at.x,
      y: at.y,
    };

    const inside = onCanvas(at);
    const under = inside && root ? hitTest(root, at.x, at.y) : undefined;

    // a press captures the pointer, so the motion and the release that follow go
    // to whatever the press landed on wherever the pointer has got to. Without
    // it, a drag that wandered off the region would never be told it ended: the
    // release arrives outside the rect, dropping it is what "dropped rather than
    // clamped" says to do, and a component tracking the press waits for a
    // `mouseup` forever. This is the web's implicit capture, and it is what makes
    // a draggable scrollbar possible at all -- which is also why `x` and `y` may
    // be outside the canvas on a captured event.
    //
    // A press is never a captured event, which is not pedantry: it is what
    // *creates* the capture, so reading one would send a second press for a button
    // already held to whatever the first one landed on rather than to what is
    // under the pointer now
    const captured =
      report.kind !== 'mousedown' && report.button !== undefined && pressed.has(report.button);
    const target = captured ? pressed.get(report.button as MouseButton) : under;

    // hover follows the pointer even during a drag, which is what a browser does:
    // the *target* is captured, and where the pointer is, is still where it is. A
    // report from outside the canvas clears it, because the pointer has left
    if (mouse.motion === true) {
      setHover(inside ? ancestry(under) : [], detail);
    }

    switch (report.kind) {
      case 'mousedown': {
        // a press outside the canvas is not this app's: it landed on the log
        // above the region, or on whatever else is sharing the screen. Dropped
        // rather than clamped, which is the whole reason the rect is asked about
        if (!inside) {
          return;
        }
        // a press by no button is a shape SGR does not have -- a release carries
        // the bits of the button it let go, and the final byte is what says which
        // it is -- so there is nothing to pair a release with and nothing to
        // capture. Dropped rather than dispatched as a press nobody can complete
        if (report.button === undefined) {
          return;
        }
        pressed.set(report.button, target);
        // counted on the cell and not the element, which is what a terminal's own
        // double-click is and what a text view needs: two presses a cell apart are two
        // words. `performance.now()` for the reason `chunk-reader.ts` gives -- it only moves
        // forward, so a wall clock stepped back cannot make two presses an hour apart close
        const now = performance.now();
        const before = lastPress.get(report.button);
        const clicks =
          before !== undefined &&
          before.x === at.x &&
          before.y === at.y &&
          now - before.at <= DOUBLE_CLICK_MS
            ? before.clicks + 1
            : 1;
        lastPress.set(report.button, { at: now, clicks, x: at.x, y: at.y });
        detail.clicks = clicks;
        if (bubble('mousedown', target, detail)) {
          return;
        }
        // click-to-focus, which is the mouse's default action the way Tab is a
        // key's: a component that wants the press for itself keeps the focus
        // where it was by stopping the event
        focusFromPress(target);
        return;
      }

      case 'mouseup': {
        const button = report.button;
        const ours = button !== undefined && pressed.has(button);
        if (!ours && !inside) {
          // a release of a press this app never saw, landing where it does not
          // draw: not its event in either direction
          return;
        }

        const from = ours ? pressed.get(button as MouseButton) : undefined;
        if (button !== undefined) {
          pressed.delete(button);
        }

        // and the click is *not* gated on it, which is the DOM's rule and took a
        // demo to notice. Stopping an event stops it bubbling; it does not cancel a
        // different event. A slider that stops the `mouseup` because it owns the
        // drag is the ordinary case, and gating the click on it made that slider
        // silently lose the clicks it also wanted -- with nothing to point at,
        // since both spellings look identical from outside. A component that wants
        // neither stops both, which is discoverable in a way the other way round
        // is not
        // the count of the press this ends: nothing has been pressed since, so it is the
        // last one recorded for the button
        const clicks = ours ? lastPress.get(button as MouseButton)?.clicks : undefined;
        bubble('mouseup', ours ? from : under, { ...detail, clicks, paired: ours });

        // a click is a press and a release on the same thing, and "the same
        // thing" is the nearest box containing both: a press on the text inside a
        // button and a release on the button's padding is a click on the button,
        // which is the DOM's rule and what everybody expects. Nothing in common is
        // no click -- and a release that landed off the canvas needs no guard of
        // its own, because there is nothing under it to have anything in common
        // with. An `inside` conjunct was written here and deleted again for that
        // reason: a condition the suite stays green without reads as load-bearing
        // and is not
        if (ours) {
          const it = common(from, under);
          if (it) {
            bubble('click', it, { ...detail, clicks, origin: from });
          }
        }
        return;
      }

      case 'mousemove': {
        // the pointer left the canvas with nothing held. Hover has already been
        // cleared above, and there is no move to report about a canvas the
        // pointer is not over
        if (!captured && !inside) {
          return;
        }
        // the path is read once, before anybody is told, so an element the move
        // bubbled through is the element `overhear()` skips even where a handler
        // moved the holder out of the tree on the way
        const path = ancestry(target);
        deliver('mousemove', target, path, detail);
        // and what the drag passes over hears it too, where it asked to. After the
        // holder, which owns the drag, and whether or not the holder stopped its
        // move: stopping an event stops it bubbling and does not cancel another
        // one, the rule the click already follows
        if (captured) {
          overhear(path, detail);
        }
        return;
      }

      default: {
        // the wheel, which carries its own position -- so what it turns over is
        // whatever is under the pointer whether or not motion is being tracked at
        // all. A report *is* a position, so this needs no motion to know
        if (!inside) {
          return;
        }
        bubble('wheel', under, detail);
      }
    }
  }

  /**
   * Offers a decoded sequence to the mouse.
   *
   * @param sequence - Exactly what the terminal sent.
   * @returns Whether it was a mouse report, and so must not be dispatched as a key.
   */
  function takeMouse(sequence: string): boolean {
    const report = parseMouseReport(sequence);
    if (!report) {
      return false;
    }
    // dropped whether or not anybody asked for tracking, which is the rule a reply
    // nobody is waiting for already follows: a report is not a key. A terminal
    // some other program left in a tracking mode, or one still reporting after
    // this router turned the mode off, would otherwise put `<35;40;12M` into
    // somebody's answer
    if (mouse) {
      routeMouse(report);
    }
    return true;
  }

  return {
    forget(): Element[] {
      const leaving = hovering;
      hovering = [];
      pressed.clear();
      return leaving;
    },

    get hovered() {
      return hovering[0];
    },

    locate: relocate,

    onMouse(handler: MouseHandler): () => void {
      mousers.add(handler);
      return () => void mousers.delete(handler);
    },

    take: takeMouse,
  };
}
