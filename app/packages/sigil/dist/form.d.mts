/**
 * A form's state: the values being edited, the values last saved, and what is
 * wrong with them.
 *
 * A text field does not own its error line (SIG-215: where the error goes, when
 * it is checked and what blocks a submit are the form's to say), and neither does
 * any other control. So this is the form's half, with no elements in it: each
 * field is a `State` a control writes, a `Computed` that says what is wrong with
 * it, and whether it has been touched -- and the form adds up whether anything
 * changed and whether everything is valid. The settings screen and the login
 * dialog of `examples/settings` are both written over it, which is the evidence
 * that it is one shape and not two. `AGENTS.md` beside this file has the reasons.
 *
 * ```js
 * import { createForm } from '@ttylabs/sigil/form';
 *
 * const form = createForm(
 *   { email: '', sms: false, phone: '' },
 *   { phone: (phone, { sms }) => (sms && phone === '' ? 'SMS needs a phone number' : undefined) }
 * );
 * form.fields.sms.value.set(true);
 * form.errors.get(); // ['phone']
 * ```
 */
import { t as Element } from "./index-3696d4eb.mjs";
import { C as State, x as Computed } from "./index-309d18b2.mjs";
/**
 * What is wrong with one field's value, or `undefined` when nothing is.
 *
 * It is handed every value, so a check can be about more than its own field: the
 * phone number is required only while SMS is ticked. It is read inside a
 * `Computed`, so a check that reads another field is re-run when that one changes.
 */
export type Check<V, K extends keyof V> = (value: V[K], values: V) => string | undefined;
/**
 * What is wrong with one field's value once something has been asked, or `undefined` when
 * nothing is.
 *
 * Handed the value alone and an `AbortSignal` that fires when the value changes again or the form
 * is disposed, so a request can be cancelled rather than merely ignored. It is not handed the
 * other values, because an answer is kept for the value it was asked about and a check that read
 * a second field would be answering for a pair the form does not compare. A check that throws or
 * rejects is a check that failed: the field is wrong, and says why (see `AGENTS.md`).
 */
export type AsyncCheck<V, K extends keyof V> = (value: V[K], signal: AbortSignal) => PromiseLike<string | undefined> | string | undefined;
/** What `createForm()` takes beside the checks. */
export interface FormOptions<V extends object> {
  /**
   * Checks that have to ask something, such as whether a user name is taken. They run only for a
   * value that differs from what was saved and that its synchronous check has let through.
   */
  readonly asyncChecks?: { readonly [K in keyof V]?: AsyncCheck<V, K>; };
}
/** One field of a form. */
export interface Field<T> {
  /** Whether the value differs from what was saved. */
  readonly changed: Computed<boolean>;
  /**
   * What is wrong with the value now, whether or not anybody has been told: its synchronous
   * check's answer, else its asynchronous check's answer for this very value. `undefined` while
   * that is still being asked, which is what `pending` says.
   */
  readonly error: Computed<string | undefined>;
  /** What the line under the field says: the error once the field is touched, and nothing before. */
  readonly message: Computed<string>;
  /**
   * Whether an asynchronous check has not answered for this value yet. Always `false` for a field
   * with none, and while its synchronous check has an error, which is asked first.
   */
  readonly pending: Computed<boolean>;
  /** Whether the field has been left once, or the form submitted. */
  readonly touched: State<boolean>;
  /** The value, which the control holds and writes. */
  readonly value: State<T>;
}
/** A form over the values `V`, an object of primitives. */
export interface Form<V extends object> {
  /**
   * Saves: what is being edited becomes what is saved, and nothing is touched any more. It does
   * not look at `valid`, so a caller asks that first -- which is false while a check is pending.
   */
  commit(): V;
  /** Whether any field differs from what was saved. */
  readonly dirty: Computed<boolean>;
  /**
   * Stops the asynchronous checks and aborts the ones in flight. Called for you when the owner
   * that was current in `createForm()` goes; a form built outside one, as a dialog's is, has to be
   * disposed by whoever built it. The values and what was answered stay readable, but a field
   * whose value changes afterwards is pending for good, since nothing is left to ask.
   */
  dispose(): void;
  /** The fields that have something wrong with them, in the order they were declared. */
  readonly errors: Computed<readonly (keyof V)[]>;
  /** One per value. */
  readonly fields: { readonly [K in keyof V]: Field<V[K]>; };
  /** Whether any field is waiting for an asynchronous check. */
  readonly pending: Computed<boolean>;
  /** Cancels: every field goes back to what was saved, and nothing is touched any more. */
  revert(): void;
  /** What was last saved. */
  readonly saved: State<V>;
  /**
   * Marks a field touched, so its error shows. With no key, every field: what a
   * submit does, so a form that refused one says why.
   */
  touch(key?: keyof V): void;
  /** Whether no field has anything wrong with it and no check is still being asked. */
  readonly valid: Computed<boolean>;
  /** The values being edited. Tracked, when read inside a `Computed` or an effect. */
  values(): V;
}
/**
 * Builds a form.
 *
 * @param initial - What is saved to begin with, which is also what is edited.
 * @param checks - What can be wrong with each value. A value with no check is never wrong.
 * @param options - The asynchronous checks.
 * @returns The form.
 */
export declare function createForm<V extends object>(initial: V, checks?: { readonly [K in keyof V]?: Check<V, K>; }, options?: FormOptions<V>): Form<V>;
/**
 * What `touchOnLeave()` reads the focus from: the router's `input.focus.current`, or anything
 * with a `get()`.
 *
 * Written as a shape and not as the router's type, so that this entry stays the signal graph and
 * the owner tree and the input stack stays out of it (`AGENTS.md` beside this file). `onMove` is
 * what `input.focus.current` has beyond a plain signal.
 */
export interface FocusSource {
  /** The focused element now. */
  get(): Element | undefined;
  /**
   * Calls a function at every move of the focus -- the element that had it and the one that has
   * it now -- at the moment it moves, and returns what stops it. `touchOnLeave()` calls that at
   * most once, however many times its own stop is called. A source without it is read once
   * per frame instead, which is every move it sees and not every move there was.
   */
  onMove?(listener: (previous: Element | undefined, next: Element | undefined) => void): () => void;
}
/**
 * Touches a field when the focus leaves it, so its error shows from then on.
 *
 * Leaving rather than typing, because an error that appears at the first key --
 * "not an email address" after `a` -- is about a value nobody has finished
 * writing. Once shown it follows every key, so fixing it takes it away at once.
 * Watched on the router's focus rather than on the field's own `onFocusChange`,
 * which `TextField` owns and refuses in its `props`. Call it in a component body, where the
 * owner stops it; anywhere else, call what it returns.
 *
 * **Every field left is touched, however many moves land in one frame.** A fast Tab-Tab, or keys
 * buffered behind a slow frame, moves the focus from one field to the next and on again before
 * anything is drawn, and the field in the middle was left all the same. With the router's own
 * `input.focus.current` each move is seen as it is made. A source with only `get()` is read in
 * an effect, which runs at most once per frame and so sees the focus at one frame and the focus
 * at the next, and none of what happened in between: a field the focus passed through, or was
 * left and came back to, is not touched. That is the limit of a source that cannot say, and not
 * something to build on.
 *
 * @param current - The router's focus: `input.focus.current`.
 * @param form - The form the fields are in.
 * @param fields - Each field's control, and the key it edits.
 * @returns What stops it. Under an owner the owner calls it as well, so a component never needs
 *   to; with no owner it is the only thing that does, as it is for `createEffect()` (SIG-1375).
 */
export declare function touchOnLeave<V extends object>(current: FocusSource, form: Form<V>, fields: ReadonlyMap<Element, keyof V>): () => void;