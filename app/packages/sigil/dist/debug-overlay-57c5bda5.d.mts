import { Z as InputRouter, t as Element } from "./index-3696d4eb.mjs";
import { a as Renderer } from "./index-38605496.mjs";
import { a as LogRing } from "./console-capture-c23e92ce.mjs";
import { n as Key } from "./keys-fa601273.mjs";
interface DebugOverlayOptions {
  /**
   * Whether the pane follows the newest line. Defaults to `true`.
   *
   * `tail -f`, which is what a pane you toggled on to watch something wants: a
   * line arriving while you are reading history pulls you back, and reading
   * history is what pausing the app is for. It is `scrollIntoView()` on the last
   * row rather than arithmetic of the pane's own, so the offset is computed by
   * the one function that already knows where a row is -- and it runs on the
   * frame **after** a row was appended, because a row the layout has not placed
   * yet has no box to scroll to.
   */
  follow?: boolean;
  /** How many cells tall the pane is. Defaults to 12. A floor of three. */
  height?: number;
  /** Where the key binding goes. Without one there is no key and `toggle()` is it. */
  input?: InputRouter;
  /**
   * Which key toggles the pane, as a predicate over the decoded key.
   *
   * A function rather than a name, and that is a correction rather than a
   * preference: the first version took a `Key.name` and its own documentation
   * recommended `f12`, which is a name **this decoder never produces** -- the
   * named sequences are the arrows, the paging keys and the editing keys, and
   * everything else comes through as a key whose name is its own escape
   * sequence. So a string would have been an option whose documented value
   * silently matched nothing, found by driving the demo.
   *
   * A predicate also has no chord grammar to invent, which is the other half of
   * it: a key name and a modifier set are two things, and a third spelling of a
   * chord beside `Key`'s own fields would be a grammar with one caller. What an
   * app writes is `(key) => key.ctrl && key.name === 'g'`.
   *
   * Note what a binding is: it sees **every** key before the focused element
   * does, so a bare letter is a letter a text field can no longer type. A chord,
   * or one of the keys nothing types, is what to reach for -- and the handle's
   * `toggle()` is there for an app that wants a guard of its own, which is what
   * `03-focus.js` does with its `q`.
   */
  key?: (key: Key) => boolean;
  /**
   * The ring the pane shows. Defaults to one of its own.
   *
   * One of its own is a ring nothing fills. Under `runApp()` pass `app.logs`: the
   * runner owns the capture. An `undefined` there means nothing was captured
   * (`console: false`, or a capture the app installed itself), so pass that ring.
   */
  log?: LogRing;
  /**
   * Whether to draw the stats line. Defaults to `true`.
   *
   * It says nothing useful unless the renderer was built with `gatherStats`,
   * because `Renderer.stats` is `undefined` without it -- so the line reads
   * `stats off` rather than being left blank, which is a question answered
   * rather than a pane that looks broken.
   */
  stats?: boolean;
  /** Whether it starts visible. Defaults to `false`. */
  visible?: boolean;
}
interface DebugOverlayHandle {
  /**
   * Takes the pane out of the tree, unbinds the key, and stops reading frames.
   *
   * Put back what you attached, in the order it was attached in reverse: the
   * frame handler first, so that nothing reads a pane being dismantled, then the
   * key, then the stats exclusion, then the element. Idempotent, and called for
   * you when the renderer is disposed.
   */
  dispose(): void;
  /** The pane. Already in the tree -- there is nothing for a caller to mount. */
  readonly element: Element;
  hide(): void;
  /** The ring it is showing: `app.logs` under `runApp()`, or the one passed to `captureConsole()`. */
  readonly log: LogRing;
  show(): void;
  toggle(): void;
  readonly visible: boolean;
}
/**
 * Mounts a debug pane over a running renderer.
 *
 * The pane is **appended to the root**, which is sound rather than a liberty: it
 * is `position: fixed`, so it is taken out of flow, takes no space, and does not
 * size the parent it was added to -- `measureUncached()` filters out-of-flow
 * children out of what a box measures, so an auto-height canvas does not grow
 * for it either. The app's layout is what it was.
 *
 * Appended rather than built inside the component for the same reason
 * `enableSelection()` takes a mounted renderer: the stats, the exclusion and the
 * frame callback are all the renderer's, and the renderer does not exist while
 * the component body is running.
 *
 * @param view - The renderer. Pass `gatherStats: true` for the numbers.
 * @param opts - The ring, the key, the height.
 * @returns The handle.
 */
declare function enableDebugOverlay(view: Renderer, opts?: DebugOverlayOptions): DebugOverlayHandle;
export { DebugOverlayOptions as n, enableDebugOverlay as r, DebugOverlayHandle as t };