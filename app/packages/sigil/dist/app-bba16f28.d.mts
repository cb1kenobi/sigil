import { h as CanvasBackend } from "./index-138a8d9e.mjs";
import { a as LogRing } from "./console-capture-c23e92ce.mjs";
import { n as Key } from "./keys-fa601273.mjs";
import { Q as InputStream, Z as InputRouter, t as Element, zt as DetectOptions } from "./index-3696d4eb.mjs";
import { T as Cascade, U as Stylesheet } from "./index-bff6fc29.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { a as Renderer, i as RenderOptions } from "./index-38605496.mjs";
import { n as Context } from "./owner-f8a0d44c.mjs";
/** How to run one. */
interface AppOptions extends Pick<RenderOptions, "colorLevel" | "colorScheme" | "effects" | "frameMs" | "gatherStats" | "now" | "onError" | "reducedMotion"> {
  /**
   * Where frames go, in place of the one the app would pick.
   *
   * For a test or an unusual destination. Without one, the app draws on the
   * alternate screen, or inline with `fullscreen: false`.
   */
  backend?: CanvasBackend;
  /**
   * The cascade, whole, in place of the themed one.
   *
   * The escape hatch: without it the app draws through `themedCascade()` --
   * the framework's own sheet, then `theme`, then `sheets` -- which is what every
   * built-in component is styled for. A cascade passed here is used as it is,
   * framework sheet or not -- and without the runner's `.sigil-app > *` rule, so
   * a column root taller than the screen wants `min-height: 0` of its own.
   *
   * Also without `setTheme()`, which throws: the runner cannot know which of the
   * sheets in a cascade it did not build is the theme. Swap one yourself with
   * `cascade.replace()`, which restyles on its own.
   */
  cascade?: Cascade;
  /**
   * Whether the app captures `console` while it runs. Defaults to `true`.
   *
   * A `console.log()` from the app or a library it calls writes straight into
   * the alternate screen, where the next frame's diff does not know the cells
   * changed -- so by default `runApp()` patches the console methods into a ring
   * of the last 1,000 lines, `app.logs`, and nothing reaches the screen while
   * the app owns it. Full screen replays the ring to the main screen once it is
   * back, **only when the app failed**: an exit code that is not `0` or `130`, a
   * throw from the component's body, a failed frame, or the process ending under
   * the app (a throw or rejection nobody caught, or a `process.exit(n)`), before the
   * error report, `log`, `info`, `debug`, `dir` and `dirxml` to stdout and `warn`
   * and `error` to stderr as the console would have printed them. A clean exit
   * discards it, and so does `130`: Ctrl-C is the habitual way out of a healthy app,
   * and an app that hangs never reaches its quit binding. A signal ends the process
   * without an `exit` event, so it loses the ring. Inline (`fullscreen: false`)
   * writes each line above the live region as it arrives, to the same two streams,
   * and holds nothing.
   *
   * What a custom `onError` logs through `console` is never discarded and never
   * drawn into the screen: it is written to the main screen after the replay, on any
   * exit code. Only one capture can be live, so an app that starts while another
   * holds it gets `logs === undefined` and its console is the real one -- and once
   * the first exits, the second's lines reach its screen.
   *
   * `false` leaves the console alone. So does a capture already installed by
   * `captureConsole()` before `runApp()`: the patch is global and only one can
   * be live, so the runner does not take it over, and `app.logs` is `undefined`.
   * A bare `process.stdout.write()` and a child process's stderr are not the
   * console and still write straight to the screen.
   */
  console?: boolean;
  /**
   * Whether to ask the terminal what it is once the app is up. Defaults to `true`.
   *
   * `Renderer.detect()`: the colour depth, read from a reply rather than guessed
   * from the environment -- except a `colorLevel` the app named, which a reply does
   * not raise -- and, with `{ background: true }`, the background colour for light
   * and dark. On by
   * default here and nowhere else, because the rule it would break is a CLI
   * paying a round trip to print one line -- and an app is the long-lived,
   * interactive program that rule was never about. The first frame does not wait
   * for it.
   */
  detect?: boolean | DetectOptions;
  /**
   * The alternate screen, or inline under the prompt. Defaults to `true`.
   *
   * Full screen because that is what an app is: it owns the screen, gives it back
   * exactly as it was, and has no scrollback to fight. Inline is for the tool
   * that wants its last frame left in the log -- it follows its content's height,
   * the way a `render()` with no height does.
   */
  fullscreen?: boolean;
  /**
   * Whether to ask the terminal for keys the legacy encoding cannot tell apart --
   * Shift-Enter above all -- if it says it can send them. Off by default.
   *
   * `InputOptions.keyboard`: the Kitty keyboard protocol, asked for only when the
   * terminal answers its query, and taken back when the app ends however it ends.
   * Where it is on, `shift+enter` is a key an app can bind; where it is not, Enter
   * is Enter, as it always was.
   */
  keyboard?: boolean;
  /**
   * Whether to track the mouse, and with motion for `:hover`. Off by default.
   *
   * `InputOptions.mouse` without the surface, which the app knows and the caller
   * would only be able to hand over after the app had already started.
   */
  mouse?: boolean | {
    motion?: boolean;
  };
  /** Whether a paste arrives whole. On by default, as `createInput()` has it. */
  paste?: boolean;
  /**
   * Which key ends the app. Defaults to Ctrl-C alone: Ctrl-D is end of input and
   * not an interrupt, so it is left to whatever in the app reads input, a `Repl`
   * among them.
   *
   * Checked before anything else sees the key -- the router's function bindings
   * run first and this is the first of them -- so a focused field or an open
   * dialog cannot swallow it. It ends the app with 130, the code a shell gives a
   * program interrupted by Ctrl-C, since raw mode turned that interruption into
   * a key. `false` binds nothing, for an app that decides for itself when to go;
   * then something has to call `exit()`.
   */
  quit?: false | ((key: Key) => boolean);
  /**
   * The key that ends the app cleanly, as a spec. Defaults to `'q'`.
   *
   * A **fallback**, `InputRouter.fallback()`: it comes after the focused element
   * and its ancestors, so a text field that takes `q` keeps it and typing a word
   * into a filter does not quit, while with nothing focused -- or focus anywhere
   * that does not use the key -- `q` ends the app. It is listed as "quit" (translated) by
   * `bindings()`, so a key-help footer shows it without the app writing the line.
   * Ends it with `0` rather than the `130` of `quit`: a `q` is the app choosing to
   * go, and it is not an interrupt.
   *
   * One key, modifiers allowed; a spec of two throws as `fallback()` does, with the
   * terminal already given back. `false` binds nothing, for an app whose `q` means
   * something else or that quits some other way -- the key it gives up is then
   * free for the app's own fallback or `onKey`. An app that binds `q` itself with
   * `bind('q', …)` or an element's `onKey` gets it first, and this is then only
   * what is left. `quit` is unchanged and is checked first.
   */
  quitKey?: false | string;
  /**
   * App stylesheets, over the theme. Source text is parsed.
   *
   * Ignored where `cascade` is given.
   */
  sheets?: readonly (Stylesheet | string)[];
  /** Where keys come from. Defaults to the terminal's own input. */
  stdin?: InputStream;
  /** The terminal. Defaults to the process's. */
  terminal?: Terminal;
  /**
   * A theme, over the framework's defaults and under `sheets`.
   *
   * Source text is parsed as a theme. A `Stylesheet` must already be one -- made by
   * `parseTheme()`, at origin `theme` -- and anything else throws; so does the same
   * sheet as both the theme and one of `sheets`. `app.setTheme()` swaps it later.
   *
   * Ignored where `cascade` is given.
   */
  theme?: Stylesheet | string;
}
/** A running app, and the way to end it. */
interface App {
  /**
   * The cascade the app draws through: the one passed as `cascade`, or the one
   * the runner built.
   *
   * Changing it restyles the app on its own -- `add()`, `remove()` and `replace()`
   * each tell the renderer, which marks everything stale and asks for a frame --
   * so nothing here reaches into `view.restyler`. Already there while the
   * component's body runs, unlike `view`. An app that refused to start has none,
   * and reading it throws.
   */
  readonly cascade: Cascade;
  /**
   * Ends the app: unmounts the tree, gives the keys and the screen back, and
   * settles `exited` with `code`.
   *
   * Safe from anywhere -- a key handler, an effect, a frame -- because the
   * teardown runs on the next microtask rather than underneath whatever called
   * it. The second call does nothing, so a quit key and a button that arrive
   * together settle it once, with the first code -- unless the app fails before
   * the teardown has run, which settles it with `1` instead: see `exited`.
   *
   * @param code - The exit code. Defaults to `0`.
   * @throws {TypeError} When `code` is not an integer. Refused before anything is latched,
   * so the call that failed does not use up the first one, and `exited` only ever
   * resolves a code `commandLine().end()` takes.
   */
  exit(code?: number): void;
  /**
   * The exit code, once the app has gone and the terminal is back as it was.
   *
   * What `exit()` was given; `0` for `quitKey`, which is a `q` and not an
   * interrupt; `130` for the quit key, which is what a shell
   * reports for Ctrl-C; `1` for a failure that ended the app, after `onError`
   * has written it; `1` for a throw from the component's body, which also
   * propagates from `runApp()`; `1` for a refusal to start without a terminal;
   * `129` when stdin ended under the app, which is the shell's code for a
   * terminal that hung up, and `1` if it ended in an error, which goes to
   * `onError` like any other failure; and `0` for an app the code ended itself
   * with `view.dispose()`.
   *
   * Of two intentional codes the first wins. A failure beats both: an `exit(0)`
   * called from the body, or from an effect, leaves the frame it was called in to
   * finish -- and a frame that then fails is a crash, so it settles `1`, never the
   * success that was asked for. So does stdin failing before the teardown has let
   * go of it, including an error whose event was still on its way. A cleanup that
   * throws during an intentional unmount -- `exit()`'s, or a `view.dispose()` the
   * app called -- is reported and does not count, since it did not end the app;
   * one thrown while a failed frame tears down is part of that failure.
   *
   * A code rather than a value, and handed back rather than set. Passing return
   * values up through layers of commands and contexts couples every layer to the
   * one below it, and `process.exitCode` is global state, so `runApp()` does
   * neither: it never touches `process.exitCode` or `process.exit()`. An app that
   * wants the process to exit with it says so in one line --
   * `process.exitCode = await app.exited` -- and one that ignores it exits `0`.
   * It never rejects, for the reason `main()` resolves: what awaits this is a bin
   * script, and an unhandled rejection dumping a stack over a terminal that was
   * just given back is the wrong default.
   */
  readonly exited: Promise<number>;
  /**
   * The router: keys, focus and the mouse. `undefined` for an app that refused.
   *
   * Already built while the component's body runs, which is what `useApp()` is
   * for: a control that needs the focus ring can have it at build time.
   */
  readonly input: InputRouter | undefined;
  /**
   * Whether the app started: stdin and the output both terminals.
   *
   * `false` is a refusal. Nothing was drawn, one line went to stderr, and
   * `exited` settled with `1` at once -- see `runApp()`.
   */
  readonly interactive: boolean;
  /**
   * The console lines the app has captured, newest last; for the debug overlay.
   *
   * `enableDebugOverlay(app.view, { input: app.input, log: app.logs })` shows the
   * same ring the runner replays on a failed exit. The runner owns it and the
   * console patch with it, and the overlay never installs one of its own: the
   * patch is global, so there is one, and the app owns the pairing.
   *
   * `undefined` where nothing was captured: `console: false`, a capture the app
   * installed itself before `runApp()` -- that one is left alone -- and a refusal
   * to start.
   */
  readonly logs: LogRing | undefined;
  /**
   * Says the app has finished loading: what `whenReady` waits for.
   *
   * For an app that is drawn before it is complete -- a first frame with a
   * placeholder while a command tree, a config or a directory is read in the
   * background -- and has somebody who needs to know when that is over: a recorder
   * that must not take its first slice of time before the answer has landed, or a
   * test that would otherwise wait a fixed time and call it enough. Called from a
   * component through `useApp()`, an effect, or whatever the load resolves into.
   *
   * Called again it does nothing, and it is never required: an app that does not
   * call it is not waiting on anything, and nothing in the framework reads it --
   * only a caller that asked `whenReady`. After the app has gone it does nothing
   * either, since `whenReady` has already settled.
   */
  ready(): void;
  /** `true` until the app has finished going. `false` from the start for a refusal. */
  readonly running: boolean;
  /**
   * Swaps the theme under the running app, and the screen follows.
   *
   * Takes source text -- parsed as a theme, as the `theme` option reads it -- a
   * stylesheet already at origin `theme`, which is what `parseTheme()` makes, or
   * `undefined` for the framework's own defaults. A sheet at any other origin
   * throws, since the origin is what places it and the same call would otherwise
   * land in different places depending on whether there was a theme already.
   *
   * The theme sheet the runner holds is replaced in place, so what the old one set
   * and the new one does not is gone rather than left standing, which is why a
   * switcher needs no reset sheet and no restatement of the defaults. With no theme
   * sheet yet, setting one adds it, and the origin puts it between the framework's
   * and the app's wherever it arrives; `undefined` takes it out. Setting the sheet
   * that is already the theme does nothing.
   *
   * The runner owns the one sheet it set. If the app took it out of
   * `app.cascade`, or swapped it for another, a later call adds a new one and
   * leaves whatever the app put there alone.
   *
   * A source that does not parse throws before anything is swapped, so the old
   * theme stays on screen.
   *
   * @param theme - The new theme, or `undefined` for none.
   * @throws For an app that refused to start, which has no cascade. For a
   *   stylesheet not at origin `theme`, or one the cascade already holds as
   *   another sheet. And if the app was given its own `cascade`, because the runner
   *   did not build it and cannot know which of its sheets is the theme: use
   *   `app.cascade.replace()` there.
   */
  setTheme(theme: Stylesheet | string | undefined): void;
  /** The terminal the app is drawing on. */
  readonly terminal: Terminal;
  /**
   * The renderer, for `detect()`, `onFrame()`, `restyler` and the rest.
   *
   * Not yet there while the component's body runs, because the body is how the
   * renderer gets its tree -- reading it then throws rather than answering
   * `undefined`. A body that wants it reads it in `onMount()` or a handler, and
   * that includes an `onMount()` that fires on the first frame, which is painted
   * before `runApp()` has returned. An
   * app that refused to start has none, and reading it throws too.
   */
  readonly view: Renderer;
  /**
   * Settles once the app has called `ready()`, or has gone without calling it.
   *
   * `true` for the first, and `false` for an app that ended -- by `exit()`, a
   * failure, a refusal to start, a throw from its body -- first, so that nothing
   * which waits on it waits for ever on an app that is not coming. It never
   * rejects, for the reason `exited` never does: the one waiting is a script
   * or a recorder, and how the app ended is `exited`'s to say.
   *
   * An app that never calls `ready()` and never ends leaves it pending: it is
   * opt-in, and no timer stands in for the call. The first settle wins, so a
   * `ready()` that arrives after the app has gone cannot turn the `false` into
   * a `true`.
   *
   * ```js
   * const app = runApp(App);
   * if (await app.whenReady) {
   *   // what the component said it was waiting for has landed
   * }
   * ```
   */
  readonly whenReady: Promise<boolean>;
}
/**
 * The app everything inside `runApp()` is built under, or `undefined` outside one.
 *
 * Exported for a component that works with or without an app -- one that uses
 * the router when there is one and draws without it when there is not -- which
 * reads it with `useContext(AppContext)` and checks. `useApp()` is for the
 * component that cannot work without one.
 */
declare const AppContext: Context<App | undefined>;
/**
 * The app this component is being built under.
 *
 * Read during the component's body, like any context, since a handler that runs
 * later has no owner to ask -- so keep the answer:
 *
 * ```js
 * const app = useApp();
 * button.onKey = () => app.exit();
 * ```
 *
 * `input` is an `InputRouter` here and `InputRouter | undefined` on the `App` that
 * `runApp()` returns (SIG-1270): a component's body runs only inside an app that
 * started, and one that refused to start (no terminal) never calls it, so there is
 * nothing to guard. The type narrows and a check backs it (SIG-1385), for an app an
 * embedder provided through `AppContext` without one.
 *
 * @returns The app.
 * @throws Outside `runApp()`, rather than answering `undefined` and leaving every
 *   caller to guard -- a component that can do without one reads `AppContext`. And
 *   when the app it finds has no `input`, which `runApp()` never provides.
 */
declare function useApp(): App & {
  readonly input: InputRouter;
};
/**
 * Mounts a component as an app, and runs it until it is told to stop.
 *
 * **The console is patched from here until the app is gone**, unless `console:
 * false` or a capture of the app's own is already live: see `AppOptions.console`
 * for what happens to the lines, and `App.logs` for the ring.
 *
 * **Without a terminal on both ends it refuses.** Where stdin or the output is
 * not a terminal it draws nothing, writes one error line to stderr through
 * `onError`, builds no router and no renderer, and settles `exited` with `1` at
 * once -- inline as well as full screen. A frame of a full-screen app in a pipe is
 * not useful output, and a refusal a script can detect is. A terminal handed in
 * as `terminal` is asked the same question, which is how a test runs one: the
 * testing terminal says yes.
 *
 * @param component - Builds the app's root element. Runs once, under the app.
 * @param opts - The terminal, the sheets, and how it ends.
 * @returns The app. A throw from the component's body propagates from here, with
 *   the terminal already given back, as it does from `render()` -- and `exited`
 *   on the handle `useApp()` gave the body settles `1`.
 */
declare function runApp(component: () => Element, opts?: AppOptions): App;
export { useApp as a, runApp as i, AppContext as n, AppOptions as r, App as t };