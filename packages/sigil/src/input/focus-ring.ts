/**
 * Focus: which element has it, the ring a Tab walks, and the repair when it goes.
 *
 * One element holds the focus, and everything that reads it -- the `:focus` state
 * that restyles both ends of a move, a key dispatched to the element and up its
 * ancestors, a paste, a click -- reads one signal. This is the half of the router
 * that moves it: the ring Tab walks, the move itself and what it must not be
 * subscribed to, and the repair for a focus whose element was unmounted or is no
 * longer drawn. It was three `let`s, a signal and four inner functions of
 * `createInput()` (SIG-787), which a test could reach only through a router with
 * a stream behind it and a key to press.
 *
 * What it needs from the router is the tree it walks and one thing to tell: the
 * root, the cascade question that says whether a sheet hides an element, and the
 * matcher's `clear()`, because a half-entered sequence does not survive a move of
 * the focus. It is handed them rather than reading them off a closure, which is
 * what makes a ring buildable over an element tree and nothing else.
 *
 * ```js
 * const ring = createFocusRing({ clearSequence: () => {}, root });
 * ring.focus.next(); // the first element a Tab would stop on
 * ring.focus.current.get();
 * ```
 */

import { moveFocus } from '../element/focus.js';
import type { Element } from '../element/index.js';
// `scroll.js` imports nothing but types, for the same reason `hit.js` does: the
// focus ring needs one function out of the element tree and reaching it through
// the barrel would put the layout engine and the cascade behind this module
import { scrollIntoView } from '../element/scroll.js';
import { State, untrack } from '../signals/index.js';
import { raise } from '../signals/raise.js';
import { diagnostic } from '../util/diagnostic.js';

/**
 * What is told of a move of the focus: the element that had it and the one that has it now,
 * either of which may be nothing.
 */
export type FocusMove = (previous: Element | undefined, next: Element | undefined) => void;

/**
 * How many times one go will announce a move to one element before it gives up.
 *
 * A listener may move the focus, so a go can announce more than the move that started
 * it. Counted per element moved to, for the reason `MAX_TELLS` in `src/element/focus.ts`
 * is counted per element told: a chain that only moves on announces each element once
 * however long it is, while listeners that keep moving the focus round a cycle announce
 * the same one again and again.
 */
const MAX_ANNOUNCEMENTS = 100;

/**
 * The focused element, and a synchronous call for every move that changes it.
 *
 * A signal is read at most once per frame by anything that reacts to it, so a Tab pressed
 * twice before a frame is one change of value to an effect and two moves to the person
 * pressing it. `onMove()` is the half of the answer an effect cannot give: it is called at
 * the moment the ring commits a move, once per move, so a thing that has to see `B` --
 * the field the focus passed through -- sees it. It is the same value an effect reads
 * (`get()` and `set()` are `State`'s), and only the ring writes it.
 */
export class FocusSignal extends State<Element | undefined> {
  readonly #listeners = new Set<FocusMove>();
  /** Moves committed and not yet told, in the order they committed. */
  readonly #pending: [Element | undefined, Element | undefined][] = [];
  #announcing = false;

  /**
   * Calls a function at every move of the focus, until the returned function is called.
   *
   * Called inside the ring's own write, after `current` names the new element and before
   * the scroll into view and any `onFocusChange` handler is told -- so what it reads
   * agrees with the signal, and what it writes is an ordinary write. A move that was
   * superseded by one begun inside it is not announced: the move that finished the job is,
   * from the element that really had the focus.
   *
   * A listener that moves the focus makes a move of its own, and it is told after this one
   * has been told to every listener, so every listener hears the moves in the order they
   * committed. Listeners that keep moving it round a cycle stop at a bound, with an error
   * coded `SIGIL_FOCUS_MOVES_UNSETTLED`.
   *
   * @param listener - What to call, with the element that had the focus and the one that has it.
   * @returns What stops it.
   */
  onMove(listener: FocusMove): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Tells every listener of a move, once whatever is being announced has been.
   *
   * @internal
   */
  announce(previous: Element | undefined, next: Element | undefined): void {
    this.#pending.push([previous, next]);
    if (this.#announcing) {
      // a listener moved the focus: its move is told after this one, to every listener,
      // by the loop that is already running
      return;
    }
    const errors: unknown[] = [];
    const tells = new Map<Element | undefined, number>();
    this.#announcing = true;
    // released in a `finally`, because a latched queue is silent rather than loud: every
    // later move would commit and tell nobody
    try {
      while (this.#pending.length > 0) {
        const [was, now] = this.#pending.shift() as [Element | undefined, Element | undefined];
        const count = tells.get(now) ?? 0;
        if (count === MAX_ANNOUNCEMENTS) {
          this.#pending.length = 0;
          errors.push(
            diagnostic(
              Error,
              'SIGIL_FOCUS_MOVES_UNSETTLED',
              `Focus moves did not settle: the move to one element was announced ${MAX_ANNOUNCEMENTS} times in one go, which usually means onMove listeners keep moving the focus round a cycle`
            )
          );
          break;
        }
        tells.set(now, count + 1);
        // a copy, so a listener that stops itself or another does not change who is called
        // now, and every listener is called whatever an earlier one threw
        for (const listener of Array.from(this.#listeners)) {
          try {
            listener(was, now);
          } catch (err) {
            errors.push(err);
          }
        }
      }
    } finally {
      this.#announcing = false;
    }
    raise(errors, 'Errors in onMove');
  }
}

/** The focus order of a tree: the focused element as a signal, and the ways to move it. */
export interface FocusRing {
  /**
   * The focused element, as a signal.
   *
   * A signal rather than a getter because this is what everything else reacts
   * to: an effect repaints, and the `:focus` state it sets is what makes an
   * input that highlights when focused zero lines of component code.
   */
  readonly current: FocusSignal;
  /** Focuses an element, or nothing. */
  focus(element: Element | undefined): void;
  /** Moves to the next focusable element, wrapping. */
  next(): void;
  /** Moves to the previous focusable element, wrapping. */
  previous(): void;
  /** Every focusable element, in the order Tab visits them. */
  ring(): readonly Element[];
}

/**
 * Every element a Tab would stop on, in the order it visits them.
 *
 * What is drawn is `hidesItself()`'s, which is the repair's rule as well.
 */
function focusables(
  root: Element | undefined,
  hiddenBySheet: ((element: Element) => boolean) | undefined
): Element[] {
  if (!root) {
    return [];
  }

  // a loop, with its children pushed last to first so they pop in document order: a
  // key can arrive before the frame that would have refused a tree this deep, and
  // `display: none` is a subtree layout never enters, so nothing else bounds it
  const found: Element[] = [];
  const stack: Element[] = [root];
  for (let element = stack.pop(); element !== undefined; element = stack.pop()) {
    if (hidesItself(element, hiddenBySheet)) {
      // a subtree that is not laid out is not one a Tab can reach: there is
      // nothing on screen to move the focus to
      continue;
    }
    // a negative `tabindex` is focusable and not in the ring, which is the web's
    // rule: a click or an app's `focus()` can land on it and a Tab walks past
    if (element.focusable && (element.tabIndex === undefined || element.tabIndex >= 0)) {
      found.push(element);
    }
    for (let i = element.children.length - 1; i >= 0; i--) {
      stack.push(element.children[i]!);
    }
  }

  // document order, and then whatever asked for a place of its own. Sorted
  // stably so that everything sharing a `tabindex` -- which is everything that
  // did not name one -- keeps the order it was written in
  return found.every((element) => element.tabIndex === undefined)
    ? found
    : [...found].sort((a, b) => (a.tabIndex ?? 0) - (b.tabIndex ?? 0));
}

/**
 * Where every element under a root sits in document order.
 *
 * Asked only for an element that is not in the ring, so a keystroke on an ordinary
 * app never builds it.
 */
function documentOrder(root: Element | undefined): Map<Element, number> {
  const order = new Map<Element, number>();
  // a loop, for the reason `focusables()` is one: this walk has no `display: none` to
  // stop at, so it enters every subtree layout skipped
  const stack: Element[] = root ? [root] : [];
  for (let element = stack.pop(); element !== undefined; element = stack.pop()) {
    order.set(element, order.size);
    for (let i = element.children.length - 1; i >= 0; i--) {
      stack.push(element.children[i]!);
    }
  }
  return order;
}

/**
 * Where an element sits among the ring: its index if it is in it, else the index of
 * the first ring member after it in the document.
 *
 * What a Tab from an element that is not a Tab stop continues from, and what the
 * focus is repaired to if that element is unmounted: its neighbours, and not the top
 * of the ring.
 */
function ringPosition(
  ring: readonly Element[],
  element: Element,
  root: Element | undefined
): number {
  const at = ring.indexOf(element);
  if (at !== -1) {
    return at;
  }
  const order = documentOrder(root);
  const here = order.get(element);
  if (here === undefined) {
    return 0;
  }
  const next = ring.findIndex((it) => (order.get(it) ?? -1) > here);
  return next === -1 ? ring.length : next;
}

/**
 * What an element's own `display` prop says, read as the word it is.
 *
 * `undefined` for no prop, and for a value that says nothing of its own -- `inherit`,
 * or text the style would refuse -- which is the resolved style's to answer. A prop
 * that is cleared is no prop, and so reads the same way: the box it hid stays hidden
 * to the router until a frame, so a handler shows a box by writing `flex`.
 */
function inlineDisplay(element: Element): 'none' | 'shown' | undefined {
  const value = element.props.display;
  if (typeof value !== 'string') {
    return undefined;
  }
  const word = value.trim().toLowerCase();
  if (word === 'none') {
    return 'none';
  }
  // `display` does not inherit, so `initial` and `unset` are `flex` as well; `inherit` is the
  // parent's, which is no answer of this element's own
  return word === 'flex' || word === 'initial' || word === 'unset' ? 'shown' : undefined;
}

/**
 * Whether one element is `display: none`, itself and not through an ancestor.
 *
 * Read off the resolved style, the way the ring is, so it is only as current as the
 * last frame -- which is the right age, since a key is dispatched against what the
 * user saw. With one exception, in both directions, which is an inline `display`: a
 * prop is current the moment it is written, so what a component sets on its own box
 * is what the box is, and waiting for the frame that would resolve it only leaves a
 * window. `none` hides at once. Anything that shows -- `flex` -- shows at once: the
 * resolved style still says `none` until a frame restyles it, and a box just shown by
 * a handler that also moved the focus into it would otherwise have the focus taken
 * back by the next key in the same read (SIG-384). Unless an `!important` sheet rule
 * hides it, which outranks every prop. That is asked of the cascade, for the one
 * property, and only where the resolved style says `none` and there is a prop to doubt
 * it: where the style says drawn there is nothing to doubt.
 *
 * The one rule behind both readers of "drawn": the focus ring and the repair of a focus
 * that has gone, which would otherwise disagree for a box just shown -- its field held
 * the focus and was not a stop for a Tab in the same read.
 *
 * @param element - The element.
 * @param hiddenBySheet - Whether an `!important` rule of a sheet hides an element.
 */
function hidesItself(
  element: Element,
  hiddenBySheet: ((element: Element) => boolean) | undefined
): boolean {
  const inline = inlineDisplay(element);
  if (inline === 'none') {
    return true;
  }
  if (element.style.display !== 'none') {
    return false;
  }
  // the style says hidden: it stands unless a prop has shown the element since
  // and nothing important takes the prop back
  return inline === undefined || hiddenBySheet?.(element) === true;
}

/** Whether an element is drawn: neither it nor anything above it is `display: none`. */
function displayed(
  element: Element,
  hiddenBySheet: ((element: Element) => boolean) | undefined
): boolean {
  for (let at: Element | undefined = element; at; at = at.parent) {
    if (hidesItself(at, hiddenBySheet)) {
      return false;
    }
  }
  return true;
}

/** Whether an element is still hanging off the root. */
function attached(element: Element, root: Element | undefined): boolean {
  for (let at: Element | undefined = element; at; at = at.parent) {
    if (at === root) {
      return true;
    }
  }
  return false;
}

/** What the focus asks of the router that owns it. */
export interface FocusContext {
  /**
   * Throws the pending key sequence away, which a move of the focus does before it
   * writes a state: one entered into a log pane must not complete in the editor
   * beside it.
   */
  clearSequence(): void;
  /**
   * Whether an `!important` rule of a sheet hides an element, which an inline `display` cannot
   * beat. Without it an element a prop shows is shown.
   */
  hiddenBySheet?: (element: Element) => boolean;
  /** The tree the ring is walked over, and what an element must hang off to be in it. */
  root?: Element;
}

/** The focus, and the repair the router asks for before it reads one. */
export interface FocusState {
  /** The ring, which is the router's `focus`. */
  readonly focus: FocusRing;
  /**
   * Hands the focus somewhere sensible when the element holding it is unmounted or is no longer
   * drawn.
   *
   * @returns Whether it moved the focus.
   */
  reconcile(): boolean;
}

/**
 * Builds the focus with nothing focused.
 *
 * @param context - What the router lends it.
 * @returns The ring and the repair.
 */
export function createFocusRing(context: FocusContext): FocusState {
  const { root } = context;
  const current = new FocusSignal(undefined);
  // the move `focus()` is writing the states of, until it sets `current`, and a
  // count that lets a move tell it has been superseded by one started inside it
  let writingTo: { element: Element | undefined } | undefined;
  let moves = 0;

  /** Where the focused element sat in the ring, for when it is unmounted. */
  let lastIndex = 0;

  const focus: FocusRing = {
    current,

    focus(element: Element | undefined): void {
      // the whole move runs untracked: it reads the element losing the focus
      // before it writes the one gaining it, so one made from an effect would
      // otherwise be subscribed to `current` and take the focus back whenever
      // anything else moved it (SIG-306, `src/signals/AGENTS.md`)
      untrack(() => {
        // mid-write -- a `focus()` from the tree's mark callback, inside one of this
        // router's own state writes -- the element losing the focus is the one the
        // open move is writing towards, since `current` does not name it yet
        const previous = writingTo ? writingTo.element : current.get();
        if (previous === element) {
          return;
        }

        // and a half-entered sequence does not survive the move: one entered into
        // a log pane must not complete in the editor beside it, because the
        // second key was typed at something else. Before the states move rather
        // than after, so that an effect woken by `:focus` already reads the
        // pending sequence as gone. A focus change *caused by* a completing
        // sequence costs nothing here -- `fire()` is handed the keys and the
        // state is already clear by the time the handler can move anything
        context.clearSequence();

        // the state is what `:focus` matches, so moving focus restyles both ends
        // of the move and nothing else. Committed whole before any
        // `onFocusChange` runs: a handler told between these writes saw `current`
        // still naming the element it had just been told it lost, so a handler
        // that moved the focus itself finished this move twice and left two
        // elements focused -- `focus.ts` in `src/element` holds the queue
        const move = ++moves;
        writingTo = { element };
        moveFocus(
          previous,
          element,
          () => {
            writingTo = undefined;
            // what a listener is told is the committed focus going to the new one, and not
            // `previous`: that is the element a move this one superseded was writing towards,
            // which never held the focus, where the one that did is the one that was left
            const was = current.get();
            current.set(element);
            if (element) {
              lastIndex = ringPosition(focusables(root, context.hiddenBySheet), element, root);
            }
            const failed: unknown[] = [];
            try {
              // a superseded move can end where the focus already was, which is not a move
              if (was !== element) {
                current.announce(was, element);
              }
            } catch (err) {
              failed.push(err);
            }
            // and it is brought on screen, unconditionally. The ring already
            // skips a `display: none` subtree because there is nothing on screen
            // there to move the focus to; a row below the fold is that case with
            // the opposite answer -- it is on screen, somewhere the user cannot
            // see -- so the fix is to scroll rather than to skip. Left out, Tab
            // into a long list moves a highlight nobody can find, which reads as
            // an app that stopped responding.
            //
            // After the announcement and only if no move began inside it: a listener
            // that moved the focus has scrolled to where it went, and `onScroll` runs in
            // here, so a move made from it is announced after this one's
            if (element && moves === move) {
              try {
                scrollIntoView(element);
              } catch (err) {
                failed.push(err);
              }
            }
            raise(failed, 'Errors in a move of the focus');
          },
          // superseded by a move started inside this one's writes, which finished
          // the job -- and cleared `writingTo` in its own commit
          () => moves === move
        );
      });
    },

    next(): void {
      step(1);
    },

    previous(): void {
      step(-1);
    },

    ring(): readonly Element[] {
      return focusables(root, context.hiddenBySheet);
    },
  };

  /**
   * Moves the focus along the ring, wrapping.
   *
   * The ring is rebuilt from the tree each time rather than kept, so it reorders
   * itself as the tree does and there is nothing to keep in agreement. A couple
   * of hundred elements walked on a keystroke is not a cost worth a cache that
   * can be wrong.
   */
  function step(by: number): void {
    // untracked, whole: it reads where the focus is and then moves it, so one
    // called from an effect would be subscribed to the focus it just moved and
    // step again on every pass, round the ring until the scheduler gave up
    untrack(() => {
      const ring = focusables(root, context.hiddenBySheet);
      if (ring.length === 0) {
        focus.focus(undefined);
        return;
      }

      const at = current.get();
      const from = at ? ring.indexOf(at) : -1;
      if (at && from === -1) {
        // a focused element that is not a Tab stop -- a pane's edge, which a click
        // focused -- carries on from where it sits, which is the web's rule: Tab goes to
        // the next stop after it and Shift-Tab to the one before, and neither starts the
        // ring over. One that is no longer in the tree has no place, and does start it
        const place = ringPosition(ring, at, root);
        if (attached(at, root)) {
          focus.focus(ring[by > 0 ? place % ring.length : (place - 1 + ring.length) % ring.length]);
          return;
        }
      }
      const index =
        from === -1 ? (by > 0 ? 0 : ring.length - 1) : (from + by + ring.length) % ring.length;
      focus.focus(ring[index]);
    });
  }

  /**
   * Hands focus somewhere sensible when the element holding it is unmounted, or is
   * no longer drawn.
   *
   * Dropping it into nothing is the alternative, and it reads as an app that
   * stopped responding: every key then goes to the bindings and the fallbacks
   * and nowhere else.
   * The position in the ring is what is kept rather than the element, because
   * the element is exactly what has gone.
   *
   * An element under a `display: none` is gone in the way that matters -- the ring
   * already walks past it, and a key delivered to it would act on a tree nobody can
   * see -- so it is repaired the same way, which is a browser's rule too. Asked of
   * the element and every ancestor, and nothing to do with whether it is in the
   * ring: an element with a negative `tabindex` that is drawn keeps the focus.
   *
   * Asked at three times. A frame asks it once the tree has its style (`reconcile()`,
   * which `runApp()` calls from its host's `onLayout`), which is what makes the
   * repair happen before anything reads the focus. A key and a paste ask it too, as
   * the backstop for the window before a frame: an element hidden by an inline
   * `display` is hidden at once, and one hidden by a sheet is hidden when the frame
   * has run.
   *
   * @returns Whether it moved the focus.
   */
  function reconcileFocus(): boolean {
    const at = current.get();
    // nothing focused is a legitimate state and not one to fix: an app that has
    // not put the focus anywhere yet should have its first Tab land on the
    // first element rather than on the second, which is what grabbing it here
    // quietly did
    if (!at || (attached(at, root) && displayed(at, context.hiddenBySheet))) {
      return false;
    }

    const ring = focusables(root, context.hiddenBySheet);
    if (ring.length === 0) {
      focus.focus(undefined);
      return true;
    }
    focus.focus(ring[Math.min(lastIndex, ring.length - 1)]);
    return true;
  }

  return { focus, reconcile: reconcileFocus };
}
