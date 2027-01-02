import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { i as Owner } from "./owner-f8a0d44c.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { i as NoteVariant } from "./note-eb34c5dc.mjs";
/** Which corner of the screen a toast stacks in. */
type ToastPosition = "bottom-left" | "bottom-right" | "top-left" | "top-right";
/**
 * Why a toast went away.
 *
 * - `timeout` -- its time ran out.
 * - `dismiss` -- it was clicked, `dismiss()` or `dispose()` was called, or the
 *   owner it was raised under or the renderer it was shown over was disposed.
 * - `overflow` -- a newer toast in the same corner pushed it past `max`.
 * - `quiet` -- it was raised under `--quiet`, so it was never shown at all.
 */
type ToastCloseReason = "dismiss" | "overflow" | "quiet" | "timeout";
/**
 * Where a toast is put: the renderer, or any element that is the root of the screen.
 *
 * A host with `onDispose()` -- which a renderer has -- takes its toasts with it
 * when it goes. A bare element cannot say when nothing is drawing it any more,
 * so a toast over one runs its course.
 */
type ToastHost = Element | {
  onDispose?(handler: () => void): () => void;
  /** A renderer's root owner, which is where a test terminal's hook is found from. */
  readonly owner?: Owner;
  readonly root: Element;
};
interface ToastOptions {
  /**
   * Draw the border with ASCII only. Defaults to what `unicodeSupported()` says,
   * which is the rule `note()` and the modal keep.
   */
  ascii?: boolean;
  /**
   * How many toasts the corner holds at once, counting this one. Defaults to 3.
   *
   * The oldest go first: a toast is about something that just happened, and one
   * held back until there was room would be news by the time it was shown.
   */
  max?: number;
  /** What is said. Wraps to the toast's width; escape sequences are dropped. */
  message: string;
  /**
   * Called once, when it goes, with why.
   *
   * A callback rather than a promise, because nothing should wait on a toast:
   * its timer does not hold the process open, so a promise awaited at the top
   * level would be one the process could exit under.
   */
  onClose?: (reason: ToastCloseReason) => void;
  /** Which corner. Defaults to `bottom-right`. */
  position?: ToastPosition;
  /** The toast's own props: a margin, a class. Geometry only, never a colour. */
  props?: ElementPropsWithout<"onMouse">;
  /**
   * Whether this toast is progress rather than the answer -- `MountOptions.quiet`.
   *
   * Left unset, `--quiet` decides, and a quiet run shows no toast. `true` hides
   * this one whatever was asked; `false` shows it under `--quiet` too, for a toast
   * an app has decided is part of what it answers.
   */
  quiet?: boolean;
  /** The terminal `--quiet` and the screen are read against. Defaults to the process's. */
  terminal?: Terminal;
  /**
   * How long it stays, in milliseconds. Defaults to 4000.
   *
   * `Infinity` keeps it until it is clicked or dismissed. Anything else has to be
   * a positive number no larger than a timer can wait for, which is 2^31 - 1.
   */
  timeout?: number;
  /** A heading above the message. */
  title?: string;
  /**
   * Which role colours it -- the border, the title and the message. Defaults to
   * `note`, which is no role at all: the terminal's own foreground.
   */
  variant?: NoteVariant;
  /** How wide it is, in cells. It never exceeds the screen. Defaults to 32. */
  width?: number;
}
interface ToastHandle {
  /** Takes it away now. Does nothing once it has gone. */
  dismiss(): void;
  /** `dismiss()`, under the name every other handle uses for "put back what you attached". */
  dispose(): void;
  /** The toast itself. Never added anywhere when it was raised under `--quiet`. */
  readonly element: Element;
  /** Whether it is on screen. */
  readonly open: boolean;
}
/**
 * Shows a toast in a corner of the screen.
 *
 * It is resolved against `--quiet` once, here: a toast raised under it is never
 * drawn and closes at once, and one already showing when quiet is asked for runs
 * out its own time, which is the rule a mount's level keeps.
 *
 * Raised inside a component -- its body, or an effect -- it belongs to that
 * component and goes when it does, the way anything else created there does.
 * Raised from a key handler or a promise, which have no owner, it belongs to
 * nobody and runs its course -- unless the host is a renderer, which takes it
 * away when it is disposed.
 *
 * @param host - The renderer, or the root element the screen is drawn from.
 * @param opts - The message, and where and for how long.
 * @returns The handle.
 */
declare function showToast(host: ToastHost, opts: ToastOptions): ToastHandle;
export { ToastPosition as a, ToastOptions as i, ToastHandle as n, showToast as o, ToastHost as r, ToastCloseReason as t };