import { Z as InputRouter, r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { i as Owner } from "./owner-f8a0d44c.mjs";
import { t as ControlCondition } from "./control-08ac1fd1.mjs";
/** One button along the bottom of the dialog. */
interface ModalAction<T = unknown> {
  /**
   * Whether the button refuses to be pressed, which is what a form's submit is
   * until the form is valid. Takes what a control's `disabled` takes: a boolean, a
   * `State`, a `Computed` or a function, read live. Defaults to `false`.
   *
   * It is read inside an effect that belongs to the dialog, so it follows what it
   * reads for as long as the dialog is open and not a moment longer.
   */
  disabled?: ControlCondition;
  /**
   * Whether Enter presses this button when whatever has the focus leaves Enter
   * alone -- a field with no `onSubmit`, a checkbox, the panel -- the web's default
   * button. Not while it is disabled. At most one action may be the default, and
   * a button or a text area that takes Enter for itself keeps it.
   */
  default?: boolean;
  /** What the button says. */
  label: string;
  /**
   * What pressing the button does, in place of settling the dialog. The dialog
   * stays open until the handler calls `close()` on the handle, which is what a
   * submit that has to be checked first wants. An action has a `value` or an
   * `onPress`, and not both: a value settles the dialog, and so would a handler
   * that did.
   */
  onPress?: () => void;
  /** What the modal's `result` settles with when the button is pressed. */
  value?: T;
}
/**
 * Where a modal is put: the renderer, or any element that is the router's root.
 *
 * A host with `onDispose()` -- which a renderer has -- closes the modal when it
 * goes, with no answer. A bare element cannot say when it is no longer drawn.
 */
type ModalHost = Element | {
  onDispose?(handler: () => void): () => void;
  /**
   * What a `body` function is built under when nothing is running: a renderer's
   * root owner, which every renderer has. A bare element has none.
   */
  readonly owner?: Owner;
  readonly root: Element;
};
interface ModalOptions<T = undefined> {
  /**
   * The buttons. Defaults to one that says OK.
   *
   * An empty list is allowed, and then the dialog takes the focus itself, so it
   * still holds the keys and Escape still dismisses it.
   *
   * A button can be `disabled`, can be the `default` that Enter presses from a
   * field, and can run an `onPress` of its own in place of settling the dialog --
   * which is what a form's submit is. They are built under the dialog's owner, as a
   * `body` function is.
   */
  actions?: readonly ModalAction<T>[];
  /**
   * Draw the border with ASCII only. Defaults to what `unicodeSupported()` says,
   * which is the rule `note()` and the collapsible keep.
   */
  ascii?: boolean;
  /**
   * What is said: a string, which wraps, an element for anything else, or a
   * function that builds one.
   *
   * An element is adopted, so it can be in one place only -- and what is in it
   * that is focusable joins the trap.
   *
   * **A function is the form to reach for when the body has anything reactive in
   * it** -- a field over a `State`, a `disabled` that reads one, a text that
   * follows a signal. It is called once, as the modal opens, under an owner of its
   * own that is disposed when the modal closes, the way `Show` owns what it
   * mounts. An element the caller built first was built wherever the caller was,
   * and a dialog is nearly always opened from a key handler or an `onPress`, which
   * run with no owner: every effect in such a body was then never disposed, and one
   * that read the app's state went on running -- and keeping the dialog's elements
   * alive -- long after the dialog had gone.
   *
   * The owner is a branch of the renderer's root owner, wherever `openModal()` was
   * called from -- a body, a handler or a promise -- so the dialog does not go when
   * the component that opened it does. That owner is the root's, so a context a
   * component provided lower down is not one the function can read; one provided at
   * the root is. A bare element as `host` has no owner, and the body is then built
   * under a root of its own. What the function returns has to be
   * an element, and a function that throws leaves nothing open.
   */
  body?: Element | string | (() => Element);
  /**
   * Whether a click on the screen outside the panel dismisses it. Defaults to
   * `false`: a click that lands on nothing is more often a slip than a request.
   *
   * The press has to land outside too, so a drag that begins in the panel and is
   * released on the backdrop -- someone selecting text who overshot -- leaves it open.
   */
  closeOnClickOutside?: boolean;
  /**
   * Whether Escape dismisses it. Defaults to `true`.
   *
   * `false` makes the buttons the only way out, which is what a dialog that must
   * be answered wants -- and the app can still `close()` it.
   */
  dismissible?: boolean;
  /**
   * What holds the focus when it opens. Defaults to the first button.
   *
   * A number is the position of a button, the way a destructive confirm starts on
   * "No". `'body'` is the first thing in the body that takes the focus, which is
   * how a form opens on its first field while its buttons stay `actions`. An
   * element is that element, which has to be in the body -- so it is the form for a
   * body that is an element, since a `body` function builds its fields after the
   * caller has anything to name. Whatever is chosen but cannot take the focus --
   * a disabled button, a body with nothing focusable in it -- leaves it on the
   * first thing in the dialog that can.
   */
  initial?: number | "body" | Element;
  /** The router the keys come from, which is also where the focus lives. */
  input: InputRouter;
  /** The panel's own props: a margin, a class. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onPaste">;
  /**
   * A cap on the panel's height, in rows, for a body that can shrink to it. Nothing by default:
   * the panel is as tall as what is in it, which the screen then holds.
   *
   * A number, or a `ModalSize`: a `State`, a `Computed` or a function, read live. See
   * `width`.
   *
   * It is a `max-height` on the panel, so it holds as far as what is inside can shrink: a body
   * that should give way to it -- a `ScrollBox` -- is one with `min-height: 0`. A body of
   * plain text, or an element that cannot shrink, is drawn at its own height past the cap, and
   * the border, the title and the buttons are never shrunk.
   */
  maxHeight?: ModalSize;
  /** The heading. */
  title?: string;
  /**
   * How wide the panel is, in cells. It never exceeds the screen. Defaults to 50.
   *
   * A number is that many cells for good. A `State`, a `Computed` or a function is read
   * inside an effect that belongs to the dialog, so the panel is laid out again
   * whenever what it reads changes -- with the dialog still open, the focus where it
   * was and the body untouched. The terminal's size is not a signal, so a function that
   * reads `terminal.width` is asked once; one that reads a `State` the app writes from
   * `terminal.onResize()` follows the resize.
   */
  width?: ModalSize;
}
/**
 * A size in cells that is read live: a number, anything with a `get()` -- a `State` or a
 * `Computed` -- or a function of what it reads. The shape a tab's label takes (`TabsLive`).
 */
type ModalSize = number | {
  get(): number;
} | (() => number);
interface ModalHandle<T = undefined> {
  /**
   * Closes it, settling `result`, and puts the focus back.
   *
   * Does nothing the second time, so a button and an Escape that arrive together
   * settle it once.
   *
   * @param value - What `result` settles with. Nothing, for a dismissal.
   */
  close(value?: T): void;
  /** Closes it with no answer. The name every other handle uses for "put back what you attached". */
  dispose(): void;
  /** The element that was added to the root, for an app that wants to find it. */
  readonly element: Element;
  /** Whether it is still open. */
  readonly open: boolean;
  /**
   * The value of the button pressed, or `undefined` for a dismissal, a `dispose()`
   * or the renderer it was opened over being disposed.
   */
  readonly result: Promise<T | undefined>;
}
/**
 * Opens a modal over the screen.
 *
 * The dialog is appended to the root and is `position: fixed`, so it takes no
 * space and moves nothing -- the debug overlay's own arrangement -- and a
 * transparent box the size of the screen under it is what the mouse lands on
 * instead of whatever is below.
 *
 * @param host - The renderer, or the element the router was built over.
 * @param opts - The router, the words and the buttons.
 * @returns The handle.
 */
declare function openModal<T = undefined>(host: ModalHost, opts: ModalOptions<T>): ModalHandle<T>;
interface ConfirmModalOptions extends Omit<ModalOptions<boolean>, "actions" | "body" | "initial"> {
  /** Which answer holds the focus when it opens. Defaults to `yes`. */
  initial?: "no" | "yes";
  /** What is asked, below the title. */
  message?: string;
  /** The label of the negative button. Defaults to No. */
  no?: string;
  /** The label of the affirmative button. Defaults to Yes. */
  yes?: string;
}
/**
 * Asks a yes-or-no question over the screen.
 *
 * A dismissal is a no: Escape and a click outside answer `false`, because
 * leaving a question unanswered has never meant "go ahead".
 *
 * @param host - The renderer, or the element the router was built over.
 * @param opts - The router, the question and the labels.
 * @returns Settles with the answer.
 */
declare function confirmModal(host: ModalHost, opts: ConfirmModalOptions): Promise<boolean>;
export { ModalOptions as a, openModal as c, ModalHost as i, ModalAction as n, ModalSize as o, ModalHandle as r, confirmModal as s, ConfirmModalOptions as t };