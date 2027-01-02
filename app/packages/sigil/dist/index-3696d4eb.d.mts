import { t as ColorLevel } from "./color-support-fec34f01.mjs";
import { G as Painter } from "./index-138a8d9e.mjs";
import { n as Key } from "./keys-fa601273.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { Ct as Style, K as ColorScheme, O as PropValues, T as Cascade, c as Restyler, it as StyleState } from "./index-bff6fc29.mjs";
import { s as Terminal } from "./index-007cbb8c.mjs";
import { a as WheelDirection, n as MouseEventKind, t as MouseButton } from "./mouse-9af8819e.mjs";
import { a as LayoutNode, i as Box, o as LayoutResult, s as Measurement, t as LayoutOptions } from "./index-a4a06212.mjs";
import { a as Style$1 } from "./style-54b198e0.mjs";
/** What a reply turned out to be. */
type CapabilityKind =
/** A DA1 or DA2 reply: what the terminal claims to be. */
"device" | /** An XTVersion reply: the terminal's own name and version. */ "version" | /** A DECRPM reply: whether a mode is actually set. */ "mode" | /** A cursor position report. */ "cursor" | /** A window-op reply carrying a pixel geometry. */ "size" | /** The Kitty keyboard protocol's reply: the flags currently in effect. */ "keyboard" | /** An OSC reply. Its command is the first parameter and the rest is `text`. */ "osc" | /** A control string this does not interpret, which is still not a key. */ "string";
/**
 * One reply, read.
 *
 * `sequence` is kept whole because a caller may know something about a reply
 * that this does not -- a terminal-specific DA1 parameter, an OSC command
 * nothing here asks for -- and because a test that asserts on the bytes is
 * asserting on what the terminal sent rather than on this reading of it.
 */
interface CapabilityReply {
  readonly kind: CapabilityKind;
  /**
   * The numeric parameters, where they are numbers.
   *
   * Empty parameters come through as `0`, which is what a terminal means by one:
   * every parameter in the sequences read here defaults to zero when it is
   * omitted. A non-numeric payload is not here at all and is in `text`.
   */
  readonly params: readonly number[];
  /** The private-use prefix, where there was one: `?` for DA1, `>` for DA2. */
  readonly prefix: string;
  readonly sequence: string;
  /** The payload of a string reply, with the introducer and terminator off. */
  readonly text: string;
}
/**
 * Device attributes: the cheapest "is anybody there" probe, and the sentinel.
 *
 * Every terminal answers it, which is the whole reason it is written last in a
 * batch. What it says is coarse -- a VT level and a list of options -- and it is
 * not read for a capability so much as for the fact that it came back.
 */
declare const DA1: string;
/** Secondary device attributes: a firmware version, which almost nothing keys on. */
declare const DA2: string;
/**
 * The terminal's own name and version, which is what capability tables key on.
 *
 * Answered as a DCS: `ESC P > | Ghostty 1.0.1 ESC \`. A terminal that does not
 * know the query answers nothing, which is itself informative -- everything that
 * implements it is recent.
 */
declare const XTVERSION: string;
/** Where the cursor is. Also the inline backend's anchor. */
declare const CURSOR_POSITION: string;
/** The text area in pixels, answered as `CSI 4 ; height ; width t`. */
declare const TEXT_AREA_PIXELS: string;
/** One cell in pixels, answered as `CSI 6 ; height ; width t`. */
declare const CELL_PIXELS: string;
/**
 * Asks whether a private mode is set.
 *
 * @param mode - The mode number, as in `CSI ? 1006 h`.
 * @returns The DECRQM sequence.
 */
declare function requestMode(mode: number): string;
/**
 * Asks whether the terminal speaks the Kitty keyboard protocol.
 *
 * The reply is `CSI ? flags u`, the flags being what is in effect now -- `0` for
 * a terminal that has the protocol and has not been asked to use it. A terminal
 * that lacks the protocol answers nothing, so this is a question with a deadline
 * and not one with a negative answer. Written by `queryKeyboard()`, and by a probe
 * that asked for `keyboard`.
 */
declare const KEYBOARD_QUERY: string;
/**
 * Asks the terminal for its background colour.
 *
 * The reply is `OSC 11 ; rgb:RRRR/GGGG/BBBB` and the components are **sixteen
 * bits per channel** in the common form, so they are scaled rather than
 * truncated. Read by `prefers-color-scheme`; here because a query belongs with
 * the other queries.
 */
declare const BACKGROUND_COLOR: string;
/** Asks the terminal for its foreground colour, which is `10` rather than `11`. */
declare const FOREGROUND_COLOR: string;
/**
 * Asks the terminal what one palette entry is.
 *
 * `OSC 4 ; index ; ?` and the reply is `OSC 4 ; index ; rgb:RRRR/GGGG/BBBB`, the
 * same colour shapes OSC 10 and 11 answer in -- so it is read by the same
 * `parseReportedColor()`. One query per index rather than xterm's
 * `4;0;?;1;?;...` list, because a list is a form only some terminals parse, and a
 * terminal that does not reads the first pair and drops the rest.
 *
 * @param index - The palette index, 0-255.
 * @returns The query.
 */
declare function requestPaletteColor(index: number): string;
/**
 * How many palette entries a probe asks for, which is the sixteen a terminal
 * theme actually sets. `16`-`255` are the xterm cube and grey ramp, fixed by the
 * spec, and a terminal that redefines them is rare enough not to be worth two
 * hundred and forty more queries in one write.
 */
declare const PALETTE_SIZE: number;
/** Asks for the sixteen palette entries a terminal theme sets, in one write. */
declare const PALETTE_COLORS: string;
/**
 * What DECRPM says about a mode.
 *
 * The numbers are DEC's: `0` is a mode the terminal has never heard of, which is
 * the answer that matters, since it is the difference between "the mode is off"
 * and "asking was pointless".
 */
type ModeState = "permanently-reset" | "permanently-set" | "reset" | "set" | "unrecognised";
/**
 * Reads a sequence as a capability reply, whatever else it might also be.
 *
 * Includes the shapes `isCapabilityResponse()` refuses to claim on its own,
 * because the gate and the reading are two questions: a cursor position report
 * parses perfectly well and is only *taken* while a request for one is
 * outstanding.
 *
 * @param sequence - Exactly what the terminal sent, as one whole sequence.
 * @returns The reply, or `undefined` when this is not one at all.
 */
declare function parseCapabilityResponse(sequence: string): CapabilityReply | undefined;
/**
 * Whether a sequence is a terminal's reply rather than a key that was pressed.
 *
 * Asked of every decoded sequence before it is dispatched, which is what keeps a
 * reply out of a text prompt. It is deliberately *narrow*: everything claimed
 * here is a shape no keyboard produces, because being wrong in this direction
 * loses a key the user pressed.
 *
 * What is claimed:
 *
 * - any well-framed OSC or DCS control string, since neither is ever a key --
 *   `ESC ]` and `ESC P` alone are Alt-] and Alt-Shift-P, and those are not
 *   framed as control strings at all;
 * - DECRPM, `CSI ? Pd ; Ps $ y`, on the `$` intermediate no keyboard sends;
 * - device attributes, `CSI ? ... c` and `CSI > ... c`, on the private prefix a
 *   bare request does not carry;
 * - a three-parameter window-op reply, `CSI 4 ; h ; w t`;
 * - the Kitty keyboard protocol's, `CSI ? flags u`, on a `?` no key leads with --
 *   while `CSI 97 ; 5 u` with none is Ctrl-A and is a key.
 *
 * What is **not** claimed, and each is a decision rather than an omission:
 *
 * - a cursor position report. `CSI 1 ; 2 R` is a CPR *and* it is Shift-F3 under
 *   xterm's `modifyFunctionKeys`, so nothing about the bytes can tell them
 *   apart. A reply is only ever a reply to a request, so the router claims one
 *   only while a request for one is outstanding -- which is `QueryOptions.cursor`
 *   and is the honest version of this function rather than a hole in it;
 * - an unfinished sequence. `CSI` on its own, or `CSI ? 1006 ; 2` with its `$y`
 *   still on the wire, is not a reply yet, and claiming it would swallow the key
 *   a user pressed while it was arriving -- which is the failure the decoder
 *   already carries an entry for;
 * - a mouse report. `CSI < 0 ; 10 ; 5 M` leads with the private `<` and ends on
 *   `M`, which is neither a shape here nor a key: it is `parseMouseReport()`'s, and
 *   the router asks that separately. The two are disjoint by construction, so
 *   neither has to know about the other;
 * - a focus report, `CSI I` and `CSI O`, for the same reason: unsolicited
 *   terminal chatter rather than an answer to anything.
 *
 * @param sequence - Exactly what the terminal sent, as one whole sequence.
 * @returns Whether it is unambiguously a reply.
 */
declare function isCapabilityResponse(sequence: string): boolean;
/**
 * How long a probe waits for a terminal that answers nothing at all.
 *
 * 250 milliseconds. The sentinel is what usually ends a probe -- DA1 comes back
 * in one round trip and says every earlier query has been answered or never will
 * be -- so this is the fallback for a terminal that does not even answer that,
 * which in practice means something that is not a terminal at all.
 *
 * The asymmetry is not the one `ESCAPE_TIMEOUT` has, and that is why the number
 * is five times larger. Too short there types a stray character into an answer;
 * too short *here* silently reports no capabilities, which means a colour level
 * and a colour scheme that are wrong with nothing to point at -- and it is easy
 * to be too short, because a transatlantic ssh round trip is around 150ms before
 * the terminal has done anything and tmux adds a pass of its own. Too long costs
 * nothing a user can see, because the first frame does not wait for this: it
 * costs a timer held open and, while it is open, a `CSI ... R` read as a reply
 * rather than as Shift-F3. So the number is set well clear of the failure that is
 * invisible, and the one it trades against is bounded and cheap.
 */
declare const QUERY_TIMEOUT: number;
/** What a probe writes and how long it waits. */
interface QueryOptions {
  /**
   * Whether to claim a cursor position report while this query is outstanding.
   *
   * Off by default, because `CSI 1 ; 2 R` is also Shift-F3 and a reply nobody
   * asked for must not cost a key. A caller that asked for one says so.
   */
  cursor?: boolean;
  /** Milliseconds to wait. Defaults to `QUERY_TIMEOUT`. */
  timeout?: number;
  /**
   * Resolves the probe early.
   *
   * Handed each reply and everything collected so far. The batched probe uses it
   * for the DA1 sentinel, which is what turns a deadline into a round trip.
   */
  until?: (reply: CapabilityReply, all: readonly CapabilityReply[]) => boolean;
  /** The bytes to write, in one write. */
  write: string;
}
/** What a terminal turned out to be. */
interface Capabilities {
  /** One cell in pixels, from `CSI 16 t`. */
  readonly cell?: {
    readonly height: number;
    readonly width: number;
  };
  /**
   * The colour level the reply refines the environment's guess to.
   *
   * Absent when nothing said. Present only where it is *higher* than what was
   * inferred, which is the direction that is safe: see `refineColorLevel()`.
   */
  readonly colorLevel?: ColorLevel;
  /** What DA1 said, as its raw parameters. */
  readonly device?: readonly number[];
  /**
   * The Kitty keyboard protocol's flags in effect, from `CSI ? u`.
   *
   * Present only where the terminal answered, which is the whole of what it says:
   * a terminal without the protocol is silent rather than negative, so absent is
   * `no answer` and not `no`.
   */
  readonly keyboard?: number;
  /** The terminal's own name, lowercased, from XTVersion. */
  readonly name?: string;
  /** The terminal's background, from an OSC 11 reply, on 0-255 per channel. */
  readonly background?: ReportedColor;
  /** The terminal's foreground, from an OSC 10 reply, on 0-255 per channel. */
  readonly foreground?: ReportedColor;
  /**
   * The sixteen palette entries, from OSC 4 replies, indexed by palette index.
   *
   * Always sixteen long when present, with a hole wherever that entry went
   * unanswered or could not be read, and absent when none of them could be.
   */
  readonly palette?: readonly (ReportedColor | undefined)[];
  /**
   * The scheme that background implies.
   *
   * Absent where nothing answered, which is the case the environment is still the
   * answer for. Present here it is the *truthful* one: `COLORFGBG` is frequently
   * stale and notoriously wrong under tmux, and this is the terminal itself.
   */
  readonly colorScheme?: ColorScheme;
  /** The text area in pixels, from `CSI 14 t`. */
  readonly pixels?: {
    readonly height: number;
    readonly width: number;
  };
  /** Every reply, in the order it arrived, for anything that wants to look again. */
  readonly replies: readonly CapabilityReply[];
  /** Whether anything answered at all. */
  readonly responded: boolean;
  /** The version string XTVersion carried, unparsed. */
  readonly version?: string;
}
/** A colour a terminal reported, on 0-255 per channel. */
interface ReportedColor {
  readonly b: number;
  readonly g: number;
  readonly r: number;
}
/**
 * Reads the colour out of an OSC 10 or 11 reply's payload.
 *
 * @param text - What followed the `10;` or `11;`.
 * @returns The colour on 0-255 per channel, or `undefined` for a shape this does
 *   not read. Two of those are legal and deliberate: an X11 colour *name* like
 *   `white`, which would need that database to resolve, and the `rgbi:` intensity
 *   form, which is floating point per channel and which nothing observed in the
 *   wild answers with. Either way the environment's answer stands, which is the
 *   same outcome as a terminal that said nothing.
 */
declare function parseReportedColor(text: string): ReportedColor | undefined;
/** Which capabilities to ask for. */
interface DetectOptions {
  /** Ask for the background colour, for `prefers-color-scheme`. Off by default. */
  background?: boolean;
  /** Ask for the foreground colour. Off by default. */
  foreground?: boolean;
  /** Ask for the sixteen palette entries, with OSC 4. Off by default. */
  palette?: boolean;
  /** Ask for the cell and text-area pixel geometry. Off by default. */
  geometry?: boolean;
  /**
   * Ask whether the terminal speaks the Kitty keyboard protocol. Off by default.
   *
   * Reads only: it records `Capabilities.keyboard` and turns nothing on.
   * `InputOptions.keyboard` is what asks for the protocol.
   */
  keyboard?: boolean;
  /** What the environment inferred, which a reply may only refine upwards. */
  colorLevel?: ColorLevel;
  /** Milliseconds to wait. Defaults to `QUERY_TIMEOUT`. */
  timeout?: number;
  /** Ask the terminal for its name and version. On by default. */
  version?: boolean;
}
/**
 * `xterm` is deliberately not on that list, and it is the instructive omission.
 *
 * It answers XTVersion from patch 331, so it is exactly the kind of name a table
 * like this is tempted by -- and it renders direct colour only with the `-direct`
 * terminfo entries, which `supportsColor()` already reads off `TERM`. Adding it
 * would raise the level for every ordinary `xterm-256color` session on the
 * strength of a reply that says nothing about colour. `konsole` and `wayst` are
 * out for the weaker version of the same reason: whether they answer this query
 * at all is not something this repository has measured.
 */
/**
 * What a version reply refines the inferred colour level to.
 *
 * Upwards only, and never off a floor of zero. Both halves matter. Zero is what
 * `NO_COLOR` and a pipe produce, and a probe that raised it would override a
 * choice the user or the destination already made -- the same rule the degrader
 * keeps for a declared palette colour. And lowering is refused because
 * `COLORTERM=truecolor` is a thing people export on purpose, often precisely
 * because their terminal is behind a multiplexer that under-reports: a reply
 * saying `tmux` would otherwise undo it.
 *
 * What this does *not* do is prove the level, and the honest alternative was
 * measured and rejected. Setting `SGR 38;2;1;2;3` and reading it back with
 * DECRQSS is the truthful probe -- a terminal that quantizes answers `38;5;N` --
 * and it means writing a colour to the screen mid-frame and depending on
 * DECRQSS, which is implemented by a narrower set of terminals than XTVersion
 * is. A name is weaker evidence and it costs nothing to be wrong about.
 *
 * @param name - What the terminal called itself, lowercased.
 * @param inferred - What the environment said.
 * @returns The refined level, or `undefined` when nothing changes.
 */
declare function refineColorLevel(name: string | undefined, inferred: ColorLevel | undefined): ColorLevel | undefined;
/**
 * Asks the terminal everything, in one round trip.
 *
 * Batched rather than one probe per capability, and the argument is arithmetic:
 * a round trip is one RTT, and five of them in sequence over an ssh link with a
 * 150ms RTT is three quarters of a second where one write is 150ms. The
 * objection to batching -- that it answers questions nobody asked -- is answered
 * by the options rather than by the shape: nothing is written that the caller did
 * not ask for, and what is *always* written is DA1, which is the sentinel and is
 * the cheapest sequence there is.
 *
 * Replies are matched by shape rather than by position, because a terminal that
 * does not understand one query answers nothing for it and everything after it
 * would then be attributed to the wrong question.
 *
 * @param router - The thing that owns stdin. A private listener here would be
 *   the exact failure the router exists to replace.
 * @param opts - Which capabilities to ask for.
 * @returns What came back. A terminal that said nothing resolves with nothing
 *   rather than rejecting, because that is an answer and a probe that threw would
 *   take a frame down over it. A query that could not be *written* propagates, for
 *   the reason `InputRouter.query()` gives: a broken stream is not a quiet
 *   terminal.
 */
declare function detectCapabilities(router: InputRouter, opts?: DetectOptions): Promise<Capabilities>;
/**
 * Turns a set of replies into capabilities.
 *
 * Separate from the probe so that it can be tested against replies a test wrote
 * rather than against a terminal, which is the only place most of these shapes
 * can come from at all.
 *
 * @param replies - What came back.
 * @param inferred - What the environment said the colour level was.
 * @returns The capabilities.
 */
declare function readCapabilities(replies: readonly CapabilityReply[], inferred?: ColorLevel): Capabilities;
/**
 * Asks whether a private mode is actually set.
 *
 * Which is a stronger thing to know than whether we asked for it: a mode a
 * terminal has never heard of is silently ignored, so an app that turned mouse
 * tracking on has no way to find out that nothing happened. DECRPM says, and it
 * distinguishes "off" from "never heard of it", which is the distinction that
 * matters.
 *
 * What this deliberately does **not** do is make `Terminal.restore()` put back
 * what was actually set rather than what it believes it set. That is the
 * stronger version of "put back what you attached" and it is unreachable:
 * `restore()` runs from an `exit` handler and from a signal handler, where there
 * is no turn of the event loop left to await a reply in. A restore can only ever
 * put back what it knows, and this is for a *read* rather than for a teardown.
 *
 * @param router - The thing that owns stdin.
 * @param mode - The mode number, as in `CSI ? 1006 h`.
 * @param opts - How long to wait.
 * @returns What the terminal said, or `undefined` for no usable answer -- which
 *   is not the same as `'unrecognised'`, since that is one. `undefined` covers a
 *   terminal that stayed silent and a reply outside DEC's five states, including a
 *   DECRPM with no second parameter; a caller can do the same thing about both,
 *   which is why they are not told apart.
 */
declare function queryMode(router: InputRouter, mode: number, opts?: {
  timeout?: number;
}): Promise<ModeState | undefined>;
/**
 * Asks where the cursor is.
 *
 * The one query whose reply cannot be told from a key by its bytes, so it is the
 * one that passes `cursor: true` -- and the window in which `CSI 1 ; 2 R` is read
 * as a position rather than as Shift-F3 is exactly the length of this call.
 *
 * @param router - The thing that owns stdin.
 * @param opts - How long to wait.
 * @returns The one-based row and column, or `undefined` when nothing answered.
 */
declare function queryCursor(router: InputRouter, opts?: {
  timeout?: number;
}): Promise<{
  column: number;
  row: number;
} | undefined>;
/**
 * Asks whether the terminal speaks the Kitty keyboard protocol.
 *
 * What the router asks before it pushes the protocol, and the only thing that
 * decides it: `CSI > 1 u` is not safe to write at a terminal that has not said it
 * understands, because a terminal that does not may do anything with it and the
 * one outcome nobody can undo from here is a mode left on.
 *
 * **No DA1 sentinel**, which is what the other probes do and the reason this one
 * does not. A sentinel's reply ends *every* query waiting on a device reply, and
 * an app has the `detect()` batch outstanding beside this -- whose own DA1 can
 * arrive first and would end this probe before the terminal had answered it. The
 * cost is the deadline rather than a round trip for a terminal that stays silent,
 * which is every terminal without the protocol and is paid in a timer that holds
 * nothing open, like `queryCursor()`'s.
 *
 * @param router - The thing that owns stdin.
 * @param opts - How long to wait.
 * @returns The flags in effect, which `0` is a yes to, or `undefined` when
 *   nothing answered.
 */
declare function queryKeyboard(router: InputRouter, opts?: {
  timeout?: number;
}): Promise<number | undefined>;
/**
 * What is told of a move of the focus: the element that had it and the one that has it now,
 * either of which may be nothing.
 */
type FocusMove = (previous: Element | undefined, next: Element | undefined) => void;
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
declare class FocusSignal extends State<Element | undefined> {
  #private;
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
  onMove(listener: FocusMove): () => void;
}
/** The focus order of a tree: the focused element as a signal, and the ways to move it. */
interface FocusRing {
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
 * Two presses of one button on one cell this close together are a double-click, in milliseconds.
 *
 * The router counts a run of them into `MouseEvent.clicks` against this, and a component that
 * counts its own -- `Pane`'s edge, `ListView`'s rows -- reads the same number. One number for
 * all of them, because a double-click that is 400ms on a pane's edge and something else on a
 * list row is two mice (SIG-280 gave it one home, SIG-1242 moved it beside the count).
 */
declare const DOUBLE_CLICK_MS: number;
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
interface MouseEvent {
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
  stop(options?: {
    router?: boolean;
  }): void;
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
type MouseHandler = (event: MouseEvent) => void;
/**
 * What the router asks of a canvas: where it sits, and how big it is.
 *
 * A structural interface rather than an import of `CanvasBackend`, which is the
 * shape `InputStream` and `OutputStream` already take here: the router needs four
 * things from a canvas and naming them is cheaper than depending on one. Every
 * backend satisfies it.
 */
interface MouseSurface {
  readonly height: number;
  /**
   * Learns where the canvas sits on screen, given a way to ask the terminal.
   *
   * @param probe - Asks for the cursor position.
   * @returns Whether the origin is now known.
   */
  locate(probe: () => Promise<{
    column: number;
    row: number;
  } | undefined>): Promise<boolean>;
  readonly origin: {
    x: number;
    y: number;
  } | undefined;
  /**
   * Translates a one-based screen coordinate into a zero-based canvas one.
   *
   * @returns `undefined` while the origin is unknown.
   */
  toCanvas(column: number, row: number): {
    x: number;
    y: number;
  } | undefined;
  readonly width: number;
}
/**
 * What tracking the mouse takes: whether to report the pointer with nothing held, and the surface
 * to translate a report against.
 */
interface MouseOptions {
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
/**
 * What a sequence handler is handed: the keys that completed it.
 *
 * A value rather than a stoppable event, which is what `onResize()` and
 * `onEnd()` already take. There is nothing for a sequence handler to stop: the
 * key that completed the sequence was consumed by the sequence, so the tree
 * never sees it, and a second binding of the same sequence is a second thing the
 * app asked for rather than something to cancel.
 */
type SequenceHandler = (keys: readonly Key[]) => void;
/**
 * One key of a binding, as the four things a decoded key can be matched on.
 *
 * `Key.sequence` is deliberately not here: it is the bytes the terminal happened
 * to send, and `ESC [ A` and `ESC O A` are the same Up. What a binding names is
 * the key, which is the other four fields.
 */
interface KeyPattern {
  ctrl: boolean;
  /** Alt, which the wire calls meta and this grammar spells `alt`. */
  meta: boolean;
  name: string;
  shift: boolean;
}
/** Raised by `parseKeys()` for a spec that cannot be a key. */
declare class KeySpecError extends Error {
  constructor(message: string);
}
/**
 * Spells a key the one way, so that a spec and a live key land on one string.
 *
 * This is the trie's key as well as what an app prints, which is the whole
 * reason there is one function: a status line showing `ctrl+x` and a lookup
 * asking for `ctrl-x` is two vocabularies, and the day they part is the day a
 * binding that reads correctly matches nothing.
 *
 * @param key - A decoded key, or a pattern a spec parsed to.
 * @returns The canonical spelling, modifiers first in a fixed order.
 */
declare function formatKey(key: Key | KeyPattern): string;
/**
 * Spells a sequence, which is what a pending state looks like in a status line.
 *
 * @param keys - The keys, in the order they were pressed.
 * @returns One space between each, which is the separator a spec uses.
 */
declare function formatKeys(keys: readonly (Key | KeyPattern)[]): string;
/**
 * Reads a sequence spec.
 *
 * Keys are separated by whitespace and modifiers by `+`: `g g`,
 * `ctrl+x ctrl+s`, `space f`. A spec that cannot be a key throws where it is
 * written rather than becoming a binding that never fires, which is the rule a
 * `...` hint on an option and a keyword the layout engine ignores already
 * follow.
 *
 * What it cannot check is whether a terminal can *send* the combination it
 * names. `ctrl+space` is NUL on most terminals, which the decoder reads as
 * Ctrl-backtick, and the legacy encoding has no spelling at all for a great many
 * pairs -- that is the limit the Kitty keyboard protocol exists to lift rather
 * than something this grammar can enumerate.
 *
 * @param spec - The sequence.
 * @returns One pattern per key, in order.
 */
declare function parseKeys(spec: string): KeyPattern[];
/**
 * A node of the binding trie.
 *
 * `handlers` is the bindings that end here and `children` is the keys that carry
 * on, and a node may have both -- which is the whole of the disambiguation: `g`
 * bound and `g g` bound is one node with a handler and a child, and a lone `g`
 * has to wait to find out which.
 */
interface SequenceNode {
  readonly children: Map<string, SequenceNode>;
  readonly handlers: Set<SequenceHandler>;
  readonly parent: SequenceNode | undefined;
  /** The canonical spelling this node hangs off its parent by, for pruning. */
  readonly spec: string;
}
/**
 * Builds an empty trie.
 *
 * @returns The root, which is the node a sequence starts from.
 */
declare function createTrie(): SequenceNode;
/**
 * Adds a binding, and hands back the way to take it off again.
 *
 * The disposer **prunes**, which is not tidiness: a node left behind with no
 * handler and no children is still a child of its parent, so it is still a
 * prefix -- and a prefix is what holds a key back. Without the prune, unbinding
 * `g g` would leave `g` waiting for a second key for the life of the process.
 *
 * @param root - The trie.
 * @param patterns - The keys, in order.
 * @param handler - What to run when they are all pressed.
 * @returns Removes the binding.
 */
declare function addBinding(root: SequenceNode, patterns: readonly KeyPattern[], handler: SequenceHandler): () => void;
/**
 * How long a key that is both a binding and a prefix waits to find out which.
 *
 * The same shape as `ESCAPE_TIMEOUT` and **ten times the number**, because the
 * asymmetry points the other way. That one waits for *bytes from a terminal*,
 * which arrive in microseconds unless the link is slow, and its failures are
 * "too short types a stray character into somebody's answer, too long makes
 * Escape feel late". This waits for *a human finger*, which is two orders of
 * magnitude slower, and its failures are: too short and a deliberate `g g` fires
 * `g` twice -- the silent wrong action, which is the half that one is written to
 * protect against -- while too long makes a bound `g` feel broken, which is the
 * annoyance half. Fifty milliseconds would fire `g` twice for essentially
 * everybody, so the trade is taken in the direction that does not act wrongly.
 *
 * Five hundred rather than a number fitted to anything: vim's `timeoutlen` is
 * documented at 1000ms and Emacs waits indefinitely, so those are the two poles,
 * and this sits between them. It only ever arises where an app bound **both** a
 * key and a sequence starting with it, which is the app choosing the ambiguity
 * -- so `InputOptions.sequenceTimeout` is how an app that knows its own bindings
 * picks. A node that is a prefix and *not* a binding waits with no deadline at
 * all, which is Emacs' answer and the right one: there is nothing to disambiguate
 * and any key that does not continue the sequence already cancels it.
 */
declare const SEQUENCE_TIMEOUT: number;
/**
 * How long a partial sequence waits for the rest of itself.
 *
 * The same number, for the same reason, as the one the prompt already uses: a
 * lone Escape is a key rather than a wait with no end, because nothing follows
 * it and so nothing can complete it. Fifty milliseconds because the two failures
 * are not symmetric -- too short types a stray character into somebody's answer,
 * too long makes Escape feel late.
 */
declare const ESCAPE_TIMEOUT: number;
/**
 * How long a paste whose end marker has not come waits for its next byte.
 *
 * A bracketed paste is held until `ESC [ 201 ~`, and an end marker can be lost --
 * a tmux detach or a dropped ssh session mid-paste -- which left every later byte,
 * Ctrl-C included, held as content for the life of the process. Past this long
 * with nothing arriving, what was held is handed over as the paste it was and
 * what follows is read as keys again.
 *
 * **Idle time, not a deadline from the start**, because a large paste over a slow
 * link arrives for longer than any fixed figure while its reads stay close
 * together: each read restarts the wait, so a paste is cut only by a stall inside
 * it. A second because the failures are not symmetric, the way `ESCAPE_TIMEOUT`'s
 * are not: too short cuts a real paste and types the rest of it in as keys,
 * where a newline is Enter, and too long only delays getting out of a paste that
 * is already broken. The router already assumes a terminal never stalls
 * `ESCAPE_TIMEOUT` inside one of its own sequences, and this is twenty times
 * that. What it cannot tell apart is a human: a Ctrl-C pressed inside the wait is
 * a byte like any other, so it is held with the paste and restarts the wait, and
 * the way out is the first key pressed after a second of quiet.
 */
declare const PASTE_TIMEOUT: number;
/**
 * How much of a paste whose end marker has not come is held, in UTF-16 code units.
 *
 * The other bound, and the one the timeout cannot be: bytes that keep arriving
 * never go idle, so a stream with no end marker in it would be held without
 * limit. Reaching it hands over what was held, the read that reached it
 * included, and reads what follows as keys.
 *
 * Thirty-two mebibytes, twice the 16 MB paste the router is pinned to hold whole
 * and in linear time, because the figure has to sit well above anything anybody
 * pastes on purpose -- Windows Terminal asks before pasting more than 5 KiB --
 * while still putting a ceiling on memory: 32 MB held as one-byte strings, twice
 * that as two-byte ones, and the join at the end doubles it for a moment.
 */
declare const PASTE_LIMIT: number;
/**
 * How much of an unfinished key sequence is held, in UTF-16 code units.
 *
 * A read that ends where a longer key could still continue is held and joined to
 * the next one, and each read then measures the whole of `held + input` again --
 * so a sequence that stays unfinished across many reads costs time quadratic in
 * its length, with the event loop blocked for all of it: 100,000 `ESC` bytes in
 * 1 KiB reads took 86ms and 1,000,000 took 8s, and a held `ESC [` followed by a
 * million `1`s was 664ms. Only garbage on stdin reaches it, such as binary data
 * written into a raw-mode terminal. Past this many, what was held is read as
 * `ESCAPE_TIMEOUT` would have read it -- the keys it decodes to with nothing
 * more coming, an Alt-Escape for a run of `ESC` and an `unknown` for a CSI --
 * and what follows starts fresh. A held control string is not
 * cut: a reply to a query can be as long as a clipboard, and its search for an
 * end resumes rather than starting again, so it is linear without a bound. That is a bound on the *per-read* cost rather
 * than on the total: no read measures more than this plus what it brought, so a
 * stream of any length is linear in its size.
 *
 * Sixteen kibibytes, far above any key a terminal writes, while a read at the
 * cap measures it in about a tenth of a millisecond. Not `PASTE_LIMIT`'s figure, because a paste is held in a list and
 * never re-read, and this one is read again from its start by every read that is not an unterminated control string.
 */
declare const HELD_LIMIT: number;
/**
 * Reads the spec of a {@link InputRouter.fallback}, which is exactly one key.
 *
 * Its own function so that `runApp()` can refuse a bad `quitKey` before it knows
 * whether it will get as far as registering one -- a piped run never does -- with
 * the very message `fallback()` gives rather than a copy of it.
 *
 * @param keys - The spec.
 * @returns The key.
 * @throws {KeySpecError} When the spec is not exactly one key.
 */
declare function parseFallbackKey(keys: string): KeyPattern;
/** Raised when there is nobody to read keys from. */
declare class InputError extends Error {
  constructor(message: string);
}
/**
 * A key on its way through the tree.
 *
 * Stoppable, because without that a text input's Left is also the list's
 * "previous item": the event reaches the focused element first and every
 * ancestor after it, and the only thing that can know the key was meant for the
 * input is the input.
 */
interface KeyEvent {
  /** The element currently being asked, which changes as the event bubbles. */
  readonly current: Element | undefined;
  readonly key: Key;
  /** Whether this is content that was pasted rather than typed. */
  readonly paste: boolean;
  /** Stops the event reaching anything further. */
  stop(): void;
  readonly stopped: boolean;
  /** The element the event was dispatched to, which does not change. */
  readonly target: Element | undefined;
}
/** A function that handles one key event. */
type KeyHandler = (event: KeyEvent) => void;
/**
 * What a {@link InputRouter.fallback} runs.
 *
 * The key and nothing else: a fallback is reached only by a key that nothing
 * else in the dispatch claimed, and one that matches claims it, so there is no
 * event to stop. The same shape a sequence handler has, for the same reason.
 */
type FallbackHandler = (key: Key) => void;
/** Text that arrived as one paste rather than as a burst of keystrokes. */
interface PasteEvent {
  stop(): void;
  readonly stopped: boolean;
  readonly text: string;
}
/** A function that handles one paste. */
type PasteHandler = (event: PasteEvent) => void;
/**
 * What a binding says about itself, for a screen that lists keys.
 *
 * All optional and none of it read by dispatch: a binding with no description
 * behaves exactly as before and is simply not listed, which is what keeps a
 * quit key an app would rather not advertise out of a footer.
 */
interface BindingHelp {
  /** What the key does, as the reader should see it. A binding without one is not listed. */
  description: string;
  /** A heading to list it under in an expanded view. */
  group?: string;
  /** How much it matters when there is not room for all of them. Higher survives. Defaults to 0. */
  priority?: number;
}
/** A {@link BindingHelp} for a key an element's `onKey` handles, and where it applies. */
interface DescribeOptions extends BindingHelp {
  /**
   * The element whose focus makes this apply.
   *
   * Listed while that element, or anything inside it, holds the focus -- which is
   * the set of elements an `onKey` on it is offered a key by, so the list and the
   * dispatch walk the same ancestry. Omitted means always.
   */
  scope?: Element;
}
/** One listed binding, as {@link InputRouter.bindings} reports it. */
interface BindingInfo {
  readonly description: string;
  readonly group: string | undefined;
  /** The canonical spelling of the whole sequence, as `formatKeys()` prints it. */
  readonly keys: string;
  readonly priority: number;
  readonly scope: Element | undefined;
}
/**
 * An overlay that has taken every key, as {@link InputRouter.hold} hands it back.
 *
 * What a dialog or an open menu is to the router: something whose own binding
 * answers each key first and stops it, so the keys the app registered are dead
 * for as long as it is up. The router does not dispatch for it -- the overlay's
 * own function binding does that -- and this is how the footer is told which keys
 * are live instead.
 */
interface KeyHold {
  /**
   * Lists a key this overlay answers itself, and only while it holds the keys.
   *
   * @param keys - The key or sequence, as a spec.
   * @param help - What to list it as.
   * @returns Removes the listing.
   */
  describe(keys: string, help: BindingHelp): () => void;
  /** Ends the hold, and the listings with it. Doing it twice does nothing. */
  release(): void;
}
/**
 * Sequences bound under one leading key, and the way to take them all off.
 *
 * The one sequence shape everybody wants, and what the helper buys over writing
 * `` input.bind(`${leader} f`, …) `` is that the leader is declared once: an app
 * that moves it from Space to Comma edits one line rather than every binding,
 * and the spec is checked as a single key where it is named rather than as the
 * first token of each sequence.
 */
interface LeaderBindings {
  /**
   * Binds a sequence under the leader.
   *
   * @param keys - What follows it, as a spec.
   * @param handler - What to run.
   * @param help - What to list it as; listed under the whole sequence, leader included.
   * @returns Removes that one binding.
   */
  bind(keys: string, handler: SequenceHandler, help?: BindingHelp): () => void;
  /**
   * Removes every binding made through this.
   *
   * "Put back what you attached" -- the rule the `EPIPE` guard and every entry
   * on the restore list already follow, which is worth having here because the
   * point of a leader is that one object holds many bindings.
   */
  dispose(): void;
  /** The leader, canonically spelled, which is what a status line prints. */
  readonly key: string;
}
/**
 * Routes keys through the app's bindings and then to the focused element, and paste and mouse
 * reports through the tree.
 */
interface InputRouter {
  /**
   * Adds an app-level binding, which sees every key before anything focused.
   *
   * A **function** binding sees every key, full stop: before the sequence trie,
   * before the focused element, before the Tab default, and before any pending
   * sequence has a chance to claim it. That is where Ctrl-C belongs and it is
   * why there are two spellings of this method rather than one -- an app that
   * cannot be quit is the failure this ordering exists to prevent, and a
   * half-entered sequence is a second route to it.
   *
   * @param handler - What to do with it.
   * @returns Removes the binding.
   */
  bind(handler: KeyHandler): () => void;
  /**
   * Adds a key-sequence binding.
   *
   * `'ctrl+s'` is one key, `'g g'` and `'ctrl+x ctrl+s'` are two; keys are
   * separated by whitespace and modifiers by `+`. The spec is parsed here, so a
   * spelling that cannot be a key throws rather than becoming a binding that
   * never fires.
   *
   * A sequence is consulted **after** every function binding and before the
   * focused element. While one is part way through, the next key is claimed only
   * where the app bound a continuation on it -- anything else cancels the
   * pending sequence and is dispatched from the top, so nothing is swallowed
   * that the app did not itself name as a continuation.
   *
   * @param keys - The sequence, as a spec.
   * @param handler - What to run once all of it has been pressed.
   * @param help - What to list it as. Read by `bindings()` and by nothing in dispatch.
   * @returns Removes the binding, and its listing with it.
   */
  bind(keys: string, handler: SequenceHandler, help?: BindingHelp): () => void;
  /**
   * Adds an app-level key that a focused element outranks.
   *
   * The fifth layer of a key's dispatch, and the only one that is **under** the
   * tree: function bindings, then sequences, then the focused element and its
   * ancestors, then this, then the Tab default. So a text field that takes `q`
   * stops the event and a fallback on `q` never sees it, while with focus
   * anywhere else -- or **nowhere**, which is the one case where the walk above
   * has nobody to ask and this still runs -- `q` falls through to it. That is
   * what an app-wide `q` to quit, or `/` to filter, wants, and neither `bind()`
   * (which would quit while somebody types) nor an `onKey` on the root (which a
   * key reaches only from a focused element) can say it.
   *
   * One key, modifiers allowed: `'ctrl+r'` is one and `'g g'` throws. A sequence
   * stays in the trie `bind()` owns, which is consulted before the tree. A
   * **pasted** key never reaches it, the rule sequences already follow, and a key
   * that matches is claimed -- the Tab default does not also see it -- and every
   * fallback on that key runs, in the order they were added.
   *
   * Listed by `bindings()` after the scoped entries, which is where it sits in
   * dispatch. The router cannot know in advance whether the focused field will
   * take the key, so a footer still shows `q  quit` with a text field focused;
   * pressing `q` there types it. That is accepted rather than guessed at.
   *
   * @param keys - One key, as a spec.
   * @param handler - What to run.
   * @param help - What to list it as. Read by `bindings()` and by nothing in dispatch.
   * @returns Removes the fallback, and its listing with it.
   * @throws {KeySpecError} When the spec names more than one key.
   */
  fallback(keys: string, handler: FallbackHandler, help?: BindingHelp): () => void;
  /**
   * The described bindings that apply to the focus as it is now.
   *
   * Dispatch order: app-wide ones first, then the scoped ones from the focused
   * element outwards, each group in the order it was registered, then the
   * `fallback()` ones, which are what a key reaches last. A binding with no
   * description is not here. Reading it inside an effect or a computed subscribes
   * to the focus and to bindings being added or removed, which is what lets a
   * footer follow both without a second mechanism.
   *
   * **While a {@link hold} is open it is a different list**: what the overlay on
   * top described itself, then the scoped entries whose element is inside it. The
   * app-wide and fallback entries are left out, because the overlay takes every
   * key before they are reached and a footer that listed them would name keys it
   * knows are dead -- which is not the text-field case above, where the router
   * cannot know whether the field will take the key.
   *
   * @returns A fresh array of frozen records.
   */
  bindings(): readonly BindingInfo[];
  /**
   * Declares that an overlay has taken every key, for what `bindings()` lists.
   *
   * Documentation, not dispatch: the overlay's own `bind(fn)` is what takes the
   * keys, and this says so to the one reader that cannot see it. The last hold
   * opened is the one that counts, so a menu over a dialog lists the menu's keys
   * and the dialog's again when the menu goes.
   *
   * @param element - What it drew. A scoped description is still listed while it
   *   is inside it, since an element in a dialog still gets its keys.
   * @returns The hold.
   */
  hold(element: Element): KeyHold;
  /**
   * Describes a key that an element's `onKey` handles.
   *
   * An `onKey` is a function and says nothing about which keys it is for, so this
   * is the declaration that does -- documentation, not dispatch, which is the cost
   * of an element owning its own keys. A key bound through `bind()` is described
   * there instead and cannot drift from what it does.
   *
   * @param keys - The key or sequence, as a spec.
   * @param opts - The description, and the element it applies within.
   * @returns Removes the listing.
   */
  describe(keys: string, opts: DescribeOptions): () => void;
  readonly focus: FocusRing;
  /** Feeds bytes as though the terminal had sent them. */
  feed(chunk: string): void;
  /**
   * The innermost element under the pointer, if anything is.
   *
   * Always `undefined` without `mouse.motion`, for the reason that option gives:
   * with nothing reporting where the pointer is between clicks, there is no such
   * thing as "under the pointer". Not a signal, because what reacts to it is the
   * `hover` state this writes, and setting a state already marks the tree and
   * asks for a frame.
   */
  readonly hovered: Element | undefined;
  /**
   * Whether the terminal granted the keyboard protocol, so `shift+enter` is a key of its
   * own here and not Enter.
   *
   * `false` until the terminal has answered `InputOptions.keyboard`'s query, and
   * `false` for good where it never does -- or where the option was not given, or where
   * the terminal's own stream is not a TTY. A signal because the answer arrives after
   * the first frame, and what an app wants it for is to *say* which key works, in a
   * footer that has already been drawn. It is `true` once this router pushed the
   * mode and `false` again on `stop()`, and it says nothing of a terminal that sends
   * `CSI 13;2u` because somebody else asked it to: that decodes whatever this says.
   */
  readonly keyboard: State<boolean>;
  /**
   * Declares a leader key, under which sequences are bound.
   *
   * @param key - One key, as a spec.
   * @returns The binder, and the way to take all of it off.
   */
  leader(key: string): LeaderBindings;
  /**
   * Adds a paste handler, which sees pasted text before it is typed in.
   *
   * **After** the tree: the focused element and its ancestors are offered a paste
   * through `Element.onPaste` first, and a handler here sees what none of them
   * stopped. That is the mouse's order rather than the keys', because a paste has
   * nothing of the Ctrl-C shape that puts a binding first -- and it is what lets a
   * focused text field take a paste that an app-wide handler registered earlier
   * would otherwise have had.
   *
   * @param handler - What to do with it.
   * @returns Removes the handler.
   */
  onPaste(handler: PasteHandler): () => void;
  /**
   * Adds a handler for a mouse event the tree did not stop, or stopped with
   * `stop({ router: true })`.
   *
   * **After** the tree rather than before it, which is the opposite of `bind()`
   * and is the whole of what the mouse does differently. A binding goes first
   * because an app that cannot be quit is the failure that ordering prevents, and
   * nothing about the mouse has that shape -- so what is left is the useful
   * position: everything the tree did not stop, *including* the reports that
   * landed on no element at all, which nothing in the tree can see. What an
   * element stopped with `event.stop({ router: true })` is heard here too, and
   * `event.stopped` reads `true` for it; a plain `stop()` is not.
   *
   * It sees every kind, `mouseenter` and `mouseleave` included, and stopping one
   * of those stops the rest of that enter or leave sequence. Stopping a
   * `mousedown` suppresses click-to-focus, which is the mouse's default action the
   * way Tab is a key's.
   *
   * @param handler - What to do with it.
   * @returns Removes the handler.
   */
  onMouse(handler: MouseHandler): () => void;
  /**
   * Adds a resize handler.
   *
   * `Terminal.onResize()` already existed; what is new is what it means, and
   * that is deliberately not decided here. A resize re-evaluates the width and
   * height media queries, re-lays out, and repaints the whole canvas rather than
   * diffing against a grid that described a different screen -- and every one of
   * those is the renderer's to do. This is here so that the thing which owns
   * stdin also owns the other event a terminal produces, rather than an app
   * subscribing to two places for the two halves of one frame.
   *
   * @param handler - Called with the new size.
   * @returns Removes the handler.
   */
  onResize(handler: (size: {
    height: number;
    width: number;
  }) => void): () => void;
  /**
   * Adds a handler for the input going away.
   *
   * The stream ending, or erroring, means no key will ever arrive again -- and
   * something waiting on one has to be told, or it waits forever. That is a
   * question about stdin, and the router is what owns stdin: a prompt keeping a
   * listener of its own for it would be the private stdin handling this exists
   * to replace, kept alive for one event.
   *
   * @param handler - Called with the error, if it was one.
   * @returns Removes the handler.
   */
  onEnd(handler: (error?: unknown) => void): () => void;
  /**
   * Writes a query to the terminal and collects what comes back.
   *
   * Here because one thing owns stdin, and a reply arrives on stdin interleaved
   * with whatever the user is typing -- a private listener for it would be the
   * exact failure this module exists to replace. What the router adds on top of
   * the write is the three things only it can: a reply is taken out of the key
   * stream before it reaches anything focused, a reply nobody is waiting for is
   * dropped rather than dispatched, and the decoder is told that an OSC or DCS
   * introducer is an answer rather than Alt-] for as long as a query is open.
   *
   * A terminal that answered nothing resolves with nothing rather than rejecting:
   * that is an answer, and a probe that threw over it would take a frame down for
   * a terminal that did nothing wrong. The far end being gone resolves the same
   * way. What does reject is a write that fails outright, which is a broken stream
   * rather than a quiet terminal -- and it leaves nothing armed, because the
   * question is asked before anything is registered.
   *
   * @param opts - The bytes, the deadline, and what ends the wait early.
   * @returns Every reply that arrived, in order.
   */
  query(opts: QueryOptions): Promise<CapabilityReply[]>;
  /**
   * The keys of a sequence part way through being entered.
   *
   * Empty whenever nothing is pending. A signal rather than a getter because an
   * app wants to *show* it -- the `g` sitting in the corner of the status line is
   * how a vim-like UI stays usable -- and nothing else here would ask for the
   * frame that renders it: `hovered` is a plain getter precisely because the
   * `hover` state it writes already marks the tree, and a pending sequence writes
   * no element state at all.
   *
   * `formatKeys()` is what turns it into the string to print, which is the same
   * function a spec parses through, so the two cannot disagree about what a key
   * is called. Clearing an already-empty sequence writes nothing, because the
   * empty value is one shared frozen array and `State.set()` compares with
   * `Object.is` -- a key that cancels nothing does not ask for a frame.
   */
  readonly sequence: State<readonly Key[]>;
  /**
   * Hands the focus on if the element holding it is no longer there to hold it.
   *
   * An element that was unmounted, or that is under a `display: none`, gives up the
   * focus to the stop that took its place, the way a browser blurs one. A frame is
   * the right time to ask, with the tree's style resolved and before anything has read
   * the focus -- `runApp()` does, from the root's `onLayout` -- so the key help, the
   * `:focus` state and `onFocusChange` agree with what is on screen. A key and a paste
   * ask it themselves, which is the backstop for an app that draws its own frames and
   * does not call this.
   *
   * @returns Whether the focus moved.
   */
  reconcile(): boolean;
  /** Gives stdin back and puts raw mode and the paste markers back. */
  stop(): void;
}
/**
 * What `createInput()` takes: the terminal and its stdin, the root element, and whether to track
 * the mouse and paste.
 */
interface InputOptions {
  /**
   * Whether to ask the terminal for keys the legacy encoding cannot tell apart, if
   * it says it can send them. Off by default.
   *
   * Asks once, with the Kitty keyboard protocol's own query, and **only if the
   * terminal answers** pushes its "disambiguate" flag -- so `shift+enter` is a key
   * of its own where it can be and is Enter where it cannot, as it always was. The
   * request is taken back on `stop()`, and on a signal or a crash by the
   * terminal's own restore list. Ctrl-I against Tab and Ctrl-Shift-letter ride on
   * the same flag. Off by default for the mouse's reason: the one thing worse than
   * a key that cannot be told apart is a mode left on, and the app that wants
   * Shift-Enter is the one to say so.
   */
  keyboard?: boolean;
  /**
   * Whether to track the mouse, and what to translate a report against.
   *
   * Off by default, and it is worth being deliberate about turning it on: a
   * terminal reporting the mouse stops doing its own text selection, so an app
   * that asks for this has, from the user's point of view, broken copy and paste.
   * Shift-drag overrides it in most terminals and not all.
   */
  mouse?: MouseOptions;
  /**
   * Where a throw from an app's handler goes.
   *
   * Every handler the router calls -- a binding, an `onKey` or `onMouse` on an
   * element, a router `onMouse()`, `onPaste()` or `onResize()`, a fallback, a
   * sequence -- is called from inside the stream's `data` listener or one of the
   * router's own timers, so a throw that nothing catches there is an uncaught
   * exception: on the alternate screen, with the cursor hidden and the mouse being
   * reported, where the message is written to a screen the process is about to
   * leave. With this the throw is handed here instead, once per event, and the
   * router carries on with whatever else was in the read.
   *
   * What happens next is the caller's: `runApp()` ends the app with the terminal
   * given back and the error reported, which is what a frame that throws does.
   * Without it a throw is left to escape, as it always was -- a router with no
   * caller to report to has no better answer, and a prompt is not one that needs
   * it. A handler that throws here is not rethrown into the stream's listener or a
   * timer, which have nobody to catch it: its error and the one it was given are
   * written to stderr by the default report, once each, and the exit code is set to
   * 1 (SIG-693).
   */
  onError?: (error: unknown) => void;
  /**
   * Whether an `!important` rule of a stylesheet hides an element, asked of the cascade
   * as it is now (SIG-384).
   *
   * The router reads an inline `display` that is not `none` as the element's
   * display the moment it is written, which a handler that shows a box and focuses
   * something inside it needs: the resolved style still says `none` until a frame
   * restyles the box. What an inline `display` cannot beat is an `!important` sheet
   * rule, and that is the one question this is for. `runApp()` supplies it from its
   * cascade; an app that draws its own frames and has a sheet with an important
   * `display` passes `cascade.important(element, 'display', element.parent?.style)
   * === 'none'`. Without it, a shown element is shown.
   */
  hiddenBySheet?: (element: Element) => boolean;
  /**
   * Whether a paste arrives whole.
   *
   * On by default. Off means a pasted block arrives as though it had been
   * typed, which is what a terminal that does not support the markers does
   * anyway -- so this is about whether to ask, not about what to trust.
   *
   * The markers are read only while the terminal is bracketing, which is
   * `Terminal.bracketedPaste` and not this option: off, with nothing else having
   * turned the mode on, a stray `ESC [ 200 ~` on stdin is a key rather than the
   * start of a paste that holds everything after it.
   */
  paste?: boolean;
  /** The tree keys are dispatched through, and the focus ring is built from. */
  root?: Element;
  /**
   * How long a key that is both a binding and a prefix waits, in milliseconds.
   *
   * Defaults to `SEQUENCE_TIMEOUT`, whose entry has the trade. A value that is
   * not a finite number at or above zero falls back to it rather than being
   * honoured, which is the rule the typewriter's own interval keeps and for its
   * reason: `Infinity >= 0` is true and node reads a delay past 2^31-1 as 1, so
   * an unchecked `Infinity` asks for "never" and gets "at once".
   */
  sequenceTimeout?: number;
  /** Where keys come from. Defaults to the terminal's own input. */
  stdin?: InputStream;
  terminal?: Terminal;
}
/** A readable stream, as narrow as this module needs it. */
interface InputStream {
  /** Whether `destroy()` has been called, which a `Readable` sets at once. */
  readonly destroyed?: boolean;
  /** What it was destroyed with, set at once although `'error'` is emitted a tick later. */
  readonly errored?: unknown;
  isTTY?: boolean;
  listenerCount?: (event: string) => number;
  off?: (event: string, fn: (...args: unknown[]) => void) => unknown;
  on?: (event: string, fn: (...args: unknown[]) => void) => unknown;
  pause?: () => unknown;
  removeListener?: (event: string, fn: (...args: unknown[]) => void) => unknown;
  resume?: () => unknown;
  setEncoding?: (encoding: string) => unknown;
}
/**
 * Whether keys can be read: the terminal and its input both a TTY.
 *
 * The rule a router is built under, and every prompt asks it too before it
 * asks anything, so it is what "is anybody there to answer" means everywhere in
 * the package. Published so that work only a prompt or a router needs can be
 * skipped where neither could run: `editor()` looks for an editor only when
 * this says yes, and `sigil package` fetches the runtime releases it would
 * offer only then, rather than reaching two registries to print
 * `--runtime is required` (SIG-304).
 *
 * It was written out five times -- here, both prompt engines, `editor()` and
 * `page()` -- and it is one answer. A caller that skipped work on this saying
 * no, where a prompt then asked anyway, would be the two copies disagreeing.
 *
 * @param opts - The terminal and input a router or prompt would read; the
 *   process's own terminal and its stdin otherwise, as for either.
 * @returns `true` where a router can be built and a prompt would ask.
 */
declare function canReadKeys(opts?: Pick<InputOptions, "stdin" | "terminal">): boolean;
/**
 * The answer to `InputOptions.hiddenBySheet`, written once (SIG-661).
 *
 * Whether an `!important` rule of the cascade says `display: none` for an element: the
 * one thing an inline `display` cannot beat. Every router built over a tree a renderer
 * draws takes it -- `runApp()`, the prompts and the pager do -- because a router left
 * without it reads an element a prop shows as shown, so under a sheet with an important
 * `display: none` a box a prop had set to `flex` was a Tab stop nobody could see. The
 * cascade is asked as it is now, for that property alone and with no style resolved.
 *
 * It is a function over a cascade rather than a method of one so that it can sit here:
 * this module reads `Element`, which the style module does not, and the cascade is only
 * a type here.
 *
 * @param cascade - The cascade the tree is drawn through, or a function giving it for a
 *   caller whose router exists before its cascade does (`runApp()`), which answers
 *   `false` until there is one.
 * @returns The function to pass as `hiddenBySheet`.
 */
declare function hiddenBySheet(cascade: Cascade | (() => Cascade | undefined)): (element: Element) => boolean;
/**
 * Builds the input router.
 *
 * Throws where stdin is not a terminal rather than carrying a router that can
 * never read a key. That is `PromptError`'s rule generalized: a prompt with
 * nobody to answer it fails loudly rather than hanging, and a router exists to
 * read keys, so one that cannot is a bug in the app rather than a state to
 * carry. An app that runs without input does not build one.
 *
 * @param opts - The tree, the terminal, and whether to ask for bracketed paste.
 * @returns The router.
 */
declare function createInput(opts?: InputOptions): InputRouter;
/**
 * How far a clipping box can be scrolled on each axis.
 *
 * Read off the **arranged** tree rather than measured again, which is what makes
 * it exact: `Element.scrollable` is where the content reached as the placement
 * actually put it, so the size this compares against is the one on screen rather
 * than an estimate of it. A box nothing has arranged has no such region and
 * reports no range, which is the honest answer -- there is nothing to scroll
 * until something has been laid out.
 *
 * Both rectangles come from one arrange and neither moves when a new offset is
 * written, which is what makes it safe to ask twice before the next frame: two
 * wheel notches in one read of the stream each get the same range, where a
 * version that added the live offset back would hand the second one a list that
 * had grown by however far the first had scrolled.
 *
 * Compared against the **content** box rather than the padding box the clip uses.
 * A child scrolled under the padding is still drawn, as in CSS, so the padding is
 * room the content may reach into; what it may not do is end before the content
 * box does, which is what this bounds.
 *
 * @param viewport - The clipping box.
 * @returns The largest offset each axis may take, never negative.
 */
declare function scrollRange(viewport: Element): {
  x: number;
  y: number;
};
/**
 * Scrolls a clipping box by a relative amount, clamped to what it has.
 *
 * `scrollTo()` floors at zero and deliberately does not know the top end -- it
 * is on the element, which has no idea how big its content came out. This does,
 * because `scrollRange()` reads the arranged tree.
 *
 * @param viewport - The clipping box.
 * @param dx - Cells to scroll right, negative for left.
 * @param dy - Cells to scroll down, negative for up.
 * @returns Whether the offset moved.
 */
declare function scrollBy(viewport: Element, dx: number, dy: number): boolean;
/** What `scrollIntoView()` takes: how many cells to keep visible past the element on every side. */
interface ScrollIntoViewOptions {
  /**
   * Cells to keep visible past the element on every side.
   *
   * What a list wants so that tabbing to the last visible row still shows the
   * next one, which is the difference between knowing there is more and finding
   * out by pressing Tab again.
   */
  margin?: number;
}
/**
 * Scrolls every clipping ancestor until an element is on screen, and asks the next
 * layout to check it.
 *
 * It reads where the element is from **the last arrange**, which is the part that
 * is not obvious. A handler that changes what a scroll box holds and moves the
 * focus in the same breath asks about a box the change has not yet moved: the row
 * is revealed at the position it had, the frame then lays the change out, and the
 * view is left looking at the wrong part of the list (SIG-1376). Neither
 * alternative was available -- this module imports nothing that could lay out, and
 * the frame is the one place that does -- so the call also leaves a request for the
 * frame to honour once it has arranged; see {@link takeReveal}. That second look
 * does nothing wherever the first was right, because an element already on screen
 * asks for no scroll.
 *
 * The scroll made here, now, stays: it is what a caller reading the offset straight
 * after the call sees, and what an `onScroll` handler has always heard in the
 * middle of a focus move.
 *
 * @param target - The element to reveal.
 * @param opts - How much room to leave around it.
 * @returns Whether anything scrolled **now**. The look after the next layout is not
 *   counted, because it has not happened.
 */
declare function scrollIntoView(target: Element, opts?: ScrollIntoViewOptions): boolean;
/**
 * The cell style a resolved style paints with.
 *
 * One `Color` type is shared with the canvas already, so this is the attributes
 * and nothing else -- the resolved style carries them as booleans because that
 * is what a stylesheet writes, and a cell carries them as bits because that is
 * what a diff compares.
 *
 * @param style - The resolved style.
 * @returns The cell style.
 */
declare function cellStyle(style: Style): Style$1;
/** Where a viewport was before a layout moved it. */
interface Placed {
  readonly box: Box;
  readonly clip: Box | undefined;
}
/**
 * Lays a tree out and writes every box back onto the element it belongs to.
 *
 * Matched by index rather than by identity, which is what the layout engine
 * guarantees and says so: `result.children[i]` answers for `node.children[i]`
 * whatever `order`, `display: none`, or the same node appearing twice did to the
 * placement.
 *
 * Two things this walk decides rather than copies, and both are rectangles more
 * than one pass above needs.
 *
 * The **clip** is every ancestor's `overflow` intersected: what paint draws
 * inside, and what a hit test asks about.
 *
 * The **extent** is the union of a subtree's boxes, taken on the way back up and
 * bounded at a box that clips. It is what paint culls against and what the hit
 * test skips a subtree by, and it is sound where the element's own box is not: a
 * child with `overflow: visible` is drawn outside its parent, so a parent whose
 * box misses the clip can still hold a descendant that does not. `visibility:
 * hidden` contributes, because paint skips the element and not its children and a
 * descendant that sets `visible` is drawn; `display: none` contributes a zero box
 * at the content origin, which is already inside the parent and so moves nothing.
 *
 * @param root - The root element.
 * @param opts - The space available.
 * @param resized - Collects every element carrying an `onResize` handler that has
 *   not been told the size this layout gave it, and every element carrying an
 *   `onLayout` handler, which is owed a call by every layout. **Added to** rather than cleared,
 *   because a caller that lays out twice -- which `layoutInto()` does for an
 *   auto-height canvas -- would otherwise lose the first pass's answer to the
 *   second pass agreeing with it; a set rather than a list so that the two cannot
 *   dispatch one element twice. Clearing is the caller's, once, before the layout
 *   it is asking about.
 * @param shifted - Collects every **viewport** whose box moved on screen, keyed to the box and
 *   the clip it had before this frame's first layout that changed either -- the clip because a viewport
 *   that leaves from under a selection inside an ancestor that has since shrunk is judged by
 *   what was visible then, not now. A viewport is an element that clips, carries a
 *   scroll offset, or is a `raw` that draws its own window: the ones whose text a selection
 *   can be over and which a layout can move with nobody having scrolled them (SIG-897). The
 *   box kept is the **first** one seen, `set` only where there is none, because a caller
 *   that lays out twice in a frame would otherwise keep the first pass's answer as the
 *   place the second one started. **Added to** and never cleared here, for that reason; the
 *   reader empties it once it has judged. A box with no earlier box is new and moved from
 *   nowhere. Only the origin and the clip are compared: a size that changed moved no text on its own row.
 * @returns The laid-out tree, for anything that wants it directly.
 */
declare function arrange(root: Element, opts: LayoutOptions, resized?: Set<Element>, shifted?: Map<Element, Placed>): LayoutResult;
/**
 * Walks a laid-out tree and draws it.
 *
 * `z-index` then document order, which is what `paintOrder()` decides and what
 * the hit test reads back: a later-painted child is the one on top, so the hit
 * test walks the same list backwards.
 *
 * Each element is drawn inside the clip `arrange()` wrote onto it, rather than
 * inside a clip this walk nests up for itself. That reads as though it needed
 * `Painter.clip()` to *replace* rather than intersect, and it does not: nothing
 * here leaves a clip in effect between elements, so the painter's ambient clip is
 * always empty when this asks -- and intersecting with nothing is what the
 * element's own already-intersected rectangle wants.
 *
 * @param root - The root element, already arranged.
 * @param painter - The painter to draw through.
 */
declare function paint(root: Element, painter: Painter): void;
/**
 * Resolves a tree's styles and writes each one onto the element it belongs to.
 *
 * The wiring between the cascade and the tree, in one place, because it is the
 * same three lines everywhere and getting them wrong is invisible: the walk has
 * to be in document order, since a child's inherited values come from its
 * parent's *resolved* style.
 *
 * With no cascade handed in it builds one over no stylesheets, which is not a
 * second way of resolving a style but the degenerate case of the only one: props
 * and inheritance, with nothing matched. That is what a tree with no stylesheet
 * means, and it is why `box({ padding: '1' })` lays out padded without anybody
 * having written a sheet.
 *
 * @param root - The root element.
 * @param restyler - The restyler holding the sheets, if there are any.
 * @returns The restyler, so a caller can keep it for the next frame.
 */
declare function resolveStyles(root: Element, restyler?: Restyler): Restyler;
/**
 * What `renderToString()` takes: the width to lay out in, the stylesheets, the colour depth, and
 * the colour scheme.
 */
interface RenderStringOptions {
  /**
   * The stylesheets, and what the media queries are asked about.
   *
   * Defaults to none, which is props and inheritance. The cascade's own
   * `media` is left alone apart from the two things this call is the authority
   * on -- the width it is laying out in, and the colour depth -- because the
   * other half of a query is "how much screen is there", and a string being
   * built has no answer to that which the caller does not already have.
   */
  cascade?: Cascade;
  /**
   * Whether the output is read against a light background or a dark one.
   *
   * A value the caller may pass, never one this path goes and asks for: a string
   * being built has no screen, and the media queries are the caller's apart from
   * the width and the colour depth this call is the authority on. When nobody
   * says, the cascade's own answer stands -- which for `themedCascade()` is what
   * the environment knew and for a bare `Cascade` is `DEFAULT_MEDIA`'s dark.
   */
  colorScheme?: ColorScheme;
  /**
   * How much colour to resolve for. Defaults to truecolor.
   *
   * The same number `@media (color-level: N)` reads and the depth the cascade
   * degrades to. A caller writing to something that is not a terminal passes
   * `0`, which drops colour rather than emitting sequences into a file.
   */
  colorLevel?: ColorLevel;
  /**
   * How many rows to lay out in. Defaults to what the tree measures.
   *
   * A string is not bounded by a screen, so the default is the height the
   * content asked for -- which is what `measureSubtree()` answers and what a fixed
   * height would refuse.
   */
  height?: number;
  /** How many columns to lay out in. */
  width: number;
}
/**
 * Lays a tree out and reads it back as styled lines.
 *
 * @param root - The tree.
 * @param opts - The width, and what to resolve styles against.
 * @returns One string per row, each ending in the state it started in.
 */
declare function renderToLines(root: Element, opts: RenderStringOptions): string[];
/**
 * Lays a tree out and reads it back as one string.
 *
 * @param root - The tree.
 * @param opts - The width, and what to resolve styles against.
 * @returns The lines, joined by newlines, with no trailing one.
 */
declare function renderToString(root: Element, opts: RenderStringOptions): string;
/** The host types. Everything above resolves to these three. */
type ElementType = "box" | "raw" | "text";
/** What a `raw` element does with the cells it was given. */
type RawPaint = (painter: RawPainter, box: Box, element: Element) => void;
/**
 * What an element does when its scroll offset moved.
 *
 * One function rather than a list, for the reason `onKey` is one. Handed the
 * element it was called about, so that one handler can answer for several
 * viewports without a closure per viewport.
 */
type ScrollHandler = (viewport: Element) => void;
/**
 * What an element does when it gains or loses the focus.
 *
 * One function rather than a list, for the reason `onKey` is one, and handed the
 * element for the reason `ScrollHandler` is. `focused` says which way it went,
 * so one handler answers for both rather than a pair that must be kept in step.
 */
type FocusChangeHandler = (element: Element, focused: boolean) => void;
/**
 * What an element does when the layout gave it a size it had not been told about.
 *
 * One function rather than a list, for the reason `onKey` is one, and handed the
 * element for the reason `ScrollHandler` is.
 *
 * It **returns whether it changed the tree**, which is the rule `hideCursor()`
 * and `setRawMode()` already keep: a caller that owes a second pass has one
 * question to ask, and the handler is the only thing that can answer it. `false`
 * is what a handler that found nothing to do says, and it is what keeps a frame
 * over a tree nobody resized at exactly one layout.
 */
type ResizeHandler = (element: Element) => boolean;
/**
 * What an element does after a layout that reached it.
 *
 * `ResizeHandler`'s shape and its rule: it returns whether it changed the tree,
 * and `false` is what keeps a frame at one layout.
 */
type LayoutHandler = (element: Element) => boolean;
/**
 * What a `raw` element is handed to paint with.
 *
 * A type-only import of the canvas's `Painter`: precise about what arrives,
 * without the tree taking a runtime dependency on the cell grid it is supposed
 * to be testable without.
 */
type RawPainter = Painter;
/**
 * What `raw()` takes besides its props: how it measures and how it paints, and whether the cells
 * it paints are text, which decides if they can be selected.
 */
interface RawOptions {
  /**
   * Whether the cells this paints are text, which decides what `selectable`
   * defaults to.
   *
   * A `raw` is not selectable unless something says so, because the two in this
   * library are a sparkline and a half-block image: a wall of block characters
   * nobody wants in their clipboard, which is the whole reason the prop exists.
   * A `raw` that paints *characters somebody is reading* is the other kind, and
   * it wants exactly what a `text` gets -- so this says which it is, once, where
   * the element is built.
   *
   * It changes the **default** rather than the answer, which is what keeps the
   * loss it closes closed: a `selectable={false}` on a pane reaches such a raw
   * again, the way it reaches the texts inside it, and an explicit `selectable`
   * on the element still beats both. Written here rather than as a third prop
   * value because it is a property of what the painter draws rather than of what
   * a caller or a sheet wants -- a raw that forgot to say it in its props would
   * be silently uncopyable, and a raw cannot forget what it is.
   */
  drawsText?: boolean;
  /** What this element's content would take, measured like a text's. */
  measure: (availableWidth: number) => Measurement;
  /** Paints it, given the box the layout gave it. */
  paint: RawPaint;
}
/**
 * Everything an element records for the layers above, in one place so that a
 * frame can drain it and know what to do.
 *
 * These are the questions the style invalidator asks -- props, classes,
 * children, and `within` -- plus the two the layout and paint passes ask, and
 * nothing else, plus the removals a restyler forgets: the tree records *what
 * changed*, and what that implies is `Restyler`'s. Keeping the two apart is what
 * lets either be tested without the other.
 */
interface Marks {
  /** Elements whose class, id or state changed: a re-match of the subtree, and of its siblings where a sheet has `+` or `~`. */
  classes: Set<Element>;
  /**
   * Elements whose `focus-within` turned on or off because the focus moved into
   * or out of their subtree -- every ancestor of both ends of a move, and the
   * ones they share as well when the router's blur takes the count through
   * nought before its focus puts it back. Kept apart from `classes` because what it implies is
   * narrower: the restyler's `touchState()` re-matches the element alone unless
   * a sheet reads `:focus-within` through a combinator.
   */
  within: Set<Element>;
  /** Elements whose children changed, which `:nth-child()` and `+` can see. */
  children: Set<Element>;
  /** Elements whose intrinsic size changed: a text edited to a different size, a `raw` re-measured. */
  layout: Set<Element>;
  /** Elements whose cells changed with no other consequence. */
  paint: Set<Element>;
  /** Elements whose style props were written, which skips selector matching. */
  props: Set<Element>;
  /**
   * Elements whose content moved, which is what a selection over them has to hear.
   *
   * Written by `scrollTo()` when the offset changes and by `moved()` when the content
   * did without one. Kept apart from `layout`, which a scroll marks as well, because
   * `layout` cannot say why: a text edited and a viewport scrolled both land there, and
   * only the second one moves what is painted under a cell pair the user dragged.
   */
  scrolled: Set<Element>;
  /**
   * Elements taken out of a parent, so that a restyler can forget them.
   *
   * The fifth question, and the one that is asked about an element that is no
   * longer here: everything else names something still in the tree. `Restyler`
   * keys its caches by element identity, so without this an unmounted subtree
   * stays reachable for the life of it -- which in a long-running TUI that
   * shows and hides a panel is a leak with nothing to point at. An element that
   * was moved rather than removed is in here too, because a move is a removal
   * and an insertion; the reader is expected to check whether it ended the frame
   * attached, which is what tells the two apart.
   */
  removed: Set<Element>;
}
/** An element tree: its root, and the marks of what has changed since a frame last drained them. */
interface Tree {
  /** What has changed since the last `take()`. */
  readonly marks: Readonly<Marks>;
  readonly root: Element;
  /**
   * Drains the marks, which is what a frame does before it settles them.
   *
   * Drained rather than read and cleared by the caller, so that a mutation made
   * *while* a frame is settling lands in the next set rather than in the one
   * being walked.
   *
   * @returns What had changed.
   */
  take(): Marks;
}
/**
 * The seven hooks an element carries, which are props as well as properties.
 *
 * Written out, and it is the one list the handler props hang off: every name is
 * a field of `Element`, so the *types* below are read off the class and cannot
 * disagree with it, and a hook the class gains is one line here and one in
 * `ReservedProps`. Pinned from three sides: `test/element/handlers.test.ts` reads
 * the class's own `on*` fields and fails for a hook this list lacks,
 * `test/template/jsx-types.tsx` fails for a hook `HostProps` has no prop for, and
 * `test/template/props.test.ts` asserts that every name `ReservedProps` carries is
 * one `setProp()` routes to `#apply()`.
 */
declare const HANDLER_PROPS: readonly ["onKey", "onMouse", "onPaste", "onFocusChange", "onScroll", "onResize", "onLayout"];
/** The name of one of the seven hooks. */
type HandlerProp = (typeof HANDLER_PROPS)[number];
/** The hooks as an element is built with them, each typed by the field it sets. */
type HandlerProps = { [K in HandlerProp]?: Element[K]; };
/** What any one of the seven may be set to: a function, or nothing to clear it. */
type HandlerValue = Element[HandlerProp];
/**
 * Whether a prop name is one of the seven hooks.
 *
 * Exported because a template has to ask the same question before it decides a
 * function is a thunk: the list is `HANDLER_PROPS` and nowhere else.
 *
 * @param name - The prop.
 * @returns True for `onKey` and the other six.
 */
declare function isHandlerProp(name: string): name is HandlerProp;
/**
 * Whether a prop name is one of the ones that are not style properties.
 *
 * Exported for the question `isHandlerProp()` is exported for: a template has to
 * know which names an element takes that the cascade never sees, and the list is
 * `RESERVED` and nowhere else. Case sensitive, as `setProp()` is.
 *
 * @param name - The prop.
 * @returns True for `class`, `href`, `id`, `key`, the focus props, `selectable` and the seven hooks.
 */
declare function isReservedProp(name: string): boolean;
/** What a style prop or an attribute on an element may be set to. */
type PropValue = boolean | number | string | undefined;
/**
 * Element props without some of the hooks, for a component that owns them.
 *
 * `Omit<ElementProps, 'onKey'>` would not do it: the index signature already
 * admits a hook, so omitting the key leaves `{ onKey: fn }` legal. This pins the
 * named hooks to `undefined` instead, which an optional prop passed along still
 * satisfies and a handler does not. `components/owned-hooks.ts` is the run-time
 * half, for a caller the type does not reach.
 */
type ElementPropsWithout<K extends HandlerProp> = ElementProps & { [P in K]?: undefined; };
/** What an element is built with: style props, plus the reserved names. */
interface ElementProps extends HandlerProps {
  [name: string]: HandlerValue | PropValue | readonly string[];
  class?: string | readonly string[];
  /**
   * Whether the element can hold the focus, and a Tab stops here. A `tabindex`
   * implies it; a negative one keeps it focusable and takes it out of the ring.
   */
  focusable?: boolean;
  /**
   * Where a `text` links to, as an OSC 8 hyperlink over the cells it draws.
   *
   * Content rather than style, which is why it is a reserved name and not a
   * property: a URL is not something a theme restyles. Read by a `text` alone and
   * not inherited -- the cells a link covers are the cells its words draw, so a
   * box has none of its own to give one. Whether the destination draws a link at
   * all is the caller's question, `supportsHyperlinks()` answers it, and a string
   * rendered at colour level 0 leaves the sequence out with the colour. A URL
   * holding a control character is refused here, where it was given, rather than
   * at paint, where the canvas would refuse it a frame later and far away -- by
   * the constructor, `setProp()` and `setProps()` alike, which are one `#apply()`.
   * A template takes it on a `<text>` and refuses it on a `<box>` or a `<raw>`.
   *
   * `false`, `null` and `undefined` are no link, as `''` is, so `href={cond && url}`
   * toggles one. `null` is accepted at run time and not typed here, because an
   * index signature that does not hold `null` cannot hold a named prop that does;
   * the template's `ReservedProps` types it.
   */
  href?: false | string;
  id?: string;
  key?: number | string;
  /**
   * Whether this element's content may be selected and copied.
   *
   * Inherited down the subtree, which is what makes `selectable={false}` on a
   * pane mean the pane. `text` defaults to true and `raw` to false, so a
   * sparkline or an image does not copy as a wall of block characters -- and an
   * explicit value wins for the element and everything under it, which is how a
   * `raw` that really does draw characters opts back in.
   */
  selectable?: boolean;
  /**
   * Where in the ring, for an element that should not be in document order.
   *
   * Below zero the element is focusable -- a press lands on it, and `focus()` can
   * -- and not in the ring a Tab walks, which then carries on from where it sits.
   */
  tabindex?: number;
}
/**
 * A node in the element tree.
 *
 * Satisfies `StyleTarget` -- so the cascade and the invalidator can read it --
 * and `LayoutNode`, so the layout engine can measure and place it. Those are two
 * interfaces written for literals in tests, and this is the other thing that
 * implements them.
 */
/**
 * A text wrapped at one width: the lines, each line's display width, and the
 * measurement they add up to.
 *
 * One object because the three are one answer. Paint and layout both ask what a
 * text comes to at a width, and when each worked it out for itself they each
 * tokenized the string into grapheme clusters to do it.
 */
interface WrappedText {
  /** The lines, already wrapped at the width this was asked for. */
  readonly lines: readonly string[];
  /** What the lines come to, which is what the layout engine reads. */
  readonly measurement: Measurement;
  /** Each line's display width, measured where the line was made. */
  readonly widths: readonly number[];
}
/**
 * One node of the element tree: its type, props and children, the style the cascade resolved for
 * it, and the text it measures and draws.
 */
declare class Element implements LayoutNode {
  #private;
  readonly type: ElementType;
  /**
   * The resolved style, which the cascade writes and layout and paint read.
   *
   * Starts at the initial style rather than `undefined`, so that a tree can be
   * laid out before anything has resolved one -- a test, or a frame whose
   * stylesheet has not arrived. `LayoutNode` requires it, which is the same
   * question asked by the layer below.
   */
  style: Style;
  /**
   * The colour depth `style` was resolved at, which a `raw` painting colours of
   * its own has to degrade them to.
   *
   * Degradation happens at resolve time, so every colour a stylesheet or a prop
   * names is already one the destination can emit by the time paint reads it --
   * and a `raw` is the one thing that paints colours nobody declared. An image is
   * thousands of them, worked out from the box layout gave it, so they cannot be
   * degraded before paint; what paint needs is the depth the rest of the tree was
   * degraded to, and the result the cascade resolved carries exactly that. It is
   * written beside `style` by the same walk, so the two cannot describe
   * different frames, and asking anything else -- `ansi.level`, a component's own
   * option -- is a second answer that disagrees with the frame on the terminals a
   * refined level exists for.
   *
   * Truecolor until something resolves a style, which is what `renderToString()`
   * assumes when nobody names a level, and what an unresolved tree's initial style
   * already means: nothing degraded.
   */
  colorLevel: ColorLevel;
  /** Where the arrange pass put this element, if it has run. */
  box: Box | undefined;
  /**
   * What this element's content would take at a given width.
   *
   * Present on `text` and `raw` and absent on `box`, which is exactly what
   * `measureUncached()` reads to decide whether a node measures its own content
   * or lays its children out.
   */
  measure: ((availableWidth: number) => Measurement) | undefined;
  /** The area inside padding and border, which is where children were placed. */
  content: Box | undefined;
  /**
   * The rectangle this element's own drawing lands inside, if anything clips it.
   *
   * Every ancestor's `overflow` intersected, which is what an element may reach
   * rather than what it clips *for* -- a box that clips does not clip its own
   * border, because the border is the edge and a box that erased the frame it
   * was drawing would be drawing nothing. `undefined` where no ancestor clips,
   * which is the common case and is why this costs no allocation.
   *
   * Written by `arrange()` rather than worked out during paint, because the hit
   * test needs the same rectangle: a box clipped by an ancestor is not hittable
   * where it is clipped, and two walks computing one intersection is two answers
   * to one question.
   */
  clip: Box | undefined;
  /**
   * Every cell this element's subtree could paint in, as one rectangle.
   *
   * The union of this element's own box and every descendant's, written
   * by `arrange()` on the way back up -- and bounded at a box that *clips*,
   * because nothing inside one is drawn outside its border box however far its
   * content reaches. So this is sound in both directions: it never excludes a
   * cell something will paint, and a nested scroll region does not report its
   * ten thousand rows to the box around it.
   *
   * Two readers, which is why it is a field rather than a walk either of them
   * takes. Paint culls a subtree whose extent does not meet its clip, and the hit
   * test skips one that does not contain the point -- the same question asked of
   * the same rectangle, so the two cannot come to disagree about what is off
   * screen. `scrollRange()` is the third, and it reads the children's extents to
   * learn how tall the content came out.
   *
   * `undefined` until something arranges the tree, which is why both culls are
   * written to pass a tree nothing has laid out rather than to refuse one.
   */
  extent: Box | undefined;
  /**
   * What this box's content reaches **before** it is scrolled, if it clips.
   *
   * CSS calls it the scrollable overflow region, and it is how far a scroll
   * offset may go: the content box unioned with every child's extent,
   * shifted back by the offset the placement used. `undefined` on a box that
   * does not clip, because a box that cannot scroll has no such region.
   *
   * Shifted **back** on purpose, which is the whole reason it is a field and not
   * a walk `scrollRange()` takes. The children's boxes have already moved by the
   * offset, so a reader that added it on afterwards would be right only until
   * something wrote a new offset -- and the next `scrollTo()` is exactly what a
   * handler does before any frame has arranged the tree again. Two wheel notches
   * in one read would then each see a range the first one had already grown, and
   * the second would scroll past the end of a list it had not finished reading.
   */
  scrollable: Box | undefined;
  /**
   * How far this element's content is scrolled, which the layout engine reads.
   *
   * Only honoured on a box that clips, since scrolling what is not clipped moves
   * content out from under nothing. A scrollbar is a component drawing a column
   * of box-drawing characters rather than anything here: the layout knows how
   * far it has been scrolled and how tall its content is, and what to draw about
   * that is a decision with a dozen answers.
   */
  scroll: {
    x: number;
    y: number;
  } | undefined;
  constructor(type: ElementType, props?: ElementProps);
  /** In document order, which is what `:nth-child()` and the combinators read. */
  get children(): readonly Element[];
  get classes(): readonly string[];
  get id(): string | undefined;
  /** The reconciliation key, if one was given. Read by the renderer, not here. */
  get key(): number | string | undefined;
  /**
   * Whether the element can hold the focus.
   *
   * A `tabindex` implies it, because giving something a place in the ring and
   * then leaving it out of the ring is not a thing anybody means. The exception is
   * a negative one, which is the web's: focusable by a press or by `focus()`, and
   * not in the ring a Tab walks. This is the answer to "can it be focused", and
   * `focus.ring()` is the answer to "does a Tab stop here".
   */
  get focusable(): boolean;
  /** Where a `text` links to, or `''` for nowhere. */
  get href(): string;
  /** Where in the ring this element sits, if it asked not to be in tree order. */
  get tabIndex(): number | undefined;
  /**
   * What this element said about being selectable, or `undefined` for nothing.
   *
   * Deliberately three-valued rather than resolved here. What a cell may be
   * copied from is the *subtree's* answer -- an explicit value inherits down and
   * `raw` defaults the other way from `text` -- and resolving it on the element
   * would mean every element carrying a guess at what its ancestors said.
   * `selectableAt()` does the walk, once per frame, with the boxes it needs.
   */
  get selectable(): boolean | undefined;
  get parent(): Element | undefined;
  /** The style props, which override the sheet per property. */
  get props(): PropValues;
  /**
   * The states this element is in, `focus-within` included while it or a
   * descendant has the focus.
   */
  get states(): readonly StyleState[];
  get text(): string;
  /** The tree this element belongs to, if it has been attached to one. */
  get tree(): Tree | undefined;
  /**
   * Adds children to the end.
   *
   * @param children - The elements to add.
   * @returns This element, so that building a tree reads as one expression.
   */
  append(...children: Element[]): this;
  /**
   * Adds a child before another, or at the end.
   *
   * @param child - The element to add.
   * @param before - The sibling to add it in front of, or `undefined` for the end.
   * @returns This element.
   * @throws If the child is the root of a tree: a root is not moved into another element.
   */
  insertBefore(child: Element, before: Element | undefined): this;
  /** Whether this element is `other` or an ancestor of it. */
  contains(other: Element): boolean;
  /** Takes this element out of its parent. */
  remove(): void;
  /**
   * Takes a child out.
   *
   * @param child - The child to remove.
   * @returns This element.
   */
  removeChild(child: Element): this;
  /**
   * Writes a prop.
   *
   * `class`, `href`, `id`, `key` and the rest of `RESERVED` route to the things
   * they name;
   * everything else is a style property and takes the fast path through the
   * cascade, because a prop cannot change what any element *matches*.
   *
   * @param name - The prop.
   * @param value - The value, or `undefined` to drop it.
   * @returns This element.
   */
  setProp(name: string, value: HandlerValue | PropValue | readonly string[]): this;
  /**
   * Writes several props at once.
   *
   * @param props - The props.
   * @returns This element.
   */
  setProps(props: ElementProps): this;
  /**
   * Replaces the text of a `text` element.
   *
   * @param value - The new text.
   * @returns This element.
   */
  setText(value: string): this;
  /**
   * Turns a state on or off, which selectors match with `:focus` and friends.
   *
   * `focus-within` is not one of them: it is reported, never set, and an element
   * is in it while it or a descendant holds `focus`. So a `focus` change here is
   * carried up the chain of ancestors, and each one it turned `focus-within` on
   * or off for is marked `within`.
   *
   * @param state - The state.
   * @param on - Whether to set it. Defaults to `true`.
   * @returns This element.
   */
  setState(state: Exclude<StyleState, "focus-within">, on?: boolean): this;
  /**
   * Adds a class.
   *
   * @param name - The class.
   * @returns This element.
   */
  addClass(name: string): this;
  /**
   * Removes a class.
   *
   * @param name - The class.
   * @returns This element.
   */
  removeClass(name: string): this;
  /**
   * Adds or removes a class.
   *
   * @param name - The class.
   * @param on - Whether it should be there. Defaults to the opposite of now.
   * @returns This element.
   */
  toggleClass(name: string, on?: boolean): this;
  /** Says the painted content changed with no consequence for its size. */
  invalidatePaint(): void;
  /**
   * Scrolls this element's content.
   *
   * Marks layout rather than paint: the boxes move, and a box is what everything
   * above matches to an element -- paint, and the hit testing input will want.
   * A scroll that only repainted would leave every descendant claiming a
   * position it is no longer drawn at.
   *
   * This is the **only** writer of `scroll` in the library, which is what makes
   * `onScroll` one hook rather than one per caller: `scrollBy()`,
   * `scrollIntoView()` and an app writing an offset by hand all arrive here. The
   * handler runs after the offset is written and after the mark, so what it reads
   * is the offset that will be laid out and what it mutates records marks of its
   * own on top of this one.
   *
   * A `scrollTo()` reached from **inside** this element's own handler writes and
   * marks without dispatching again. That bounds the recursion by construction
   * rather than by a depth count, and the thing it refuses -- a handler that
   * scrolls the box it was called about -- is a loop being described rather than
   * a case anybody has. The guard is per element, so a handler that scrolls a
   * *different* viewport still reaches that one's handler, which is what a
   * nested list needs.
   *
   * `carried` is the other half of `moved()`: an offset that changes **with** its content
   * leaves the text under every cell where it was, and a selection over it has nothing to
   * hear. A list that drops its first `n` rows and scrolls up by `n` is the case. The offset
   * is still written, laid out and handed to `onScroll` -- only the mark is left out, so it
   * is for the caller who knows the content moved by exactly as much as the offset did. A
   * `scrollTo()` of the same frame that is not carried still marks.
   *
   * @param x - Cells scrolled right.
   * @param y - Cells scrolled down.
   * @param options - `carried`: the content moved by exactly what the offset did, so the
   *   text on screen is the text that was.
   * @returns This element.
   */
  scrollTo(x: number, y: number, options?: {
    carried?: boolean;
  }): this;
  /**
   * Says this element's content moved, where its scroll offset did not change.
   *
   * What `scrollTo()` says by writing an offset, said without one: a component that draws
   * its own window of something longer -- a terminal's history, a text area's lines, a pager
   * whose oldest rows are dropped as it appends -- moves the text under a cell without
   * anything scrolling, and the renderer drops a selection over it on this mark just as it
   * does on a scroll. It is for **movement**, and not for a text that changes in place: a
   * clock ticking under a selection moves nothing, and answering every update would clear a
   * selection on each tick of anything on screen.
   *
   * Marks paint and not layout, which is why it exists: the boxes did not move, so there is
   * nothing to lay out again, and `scrollTo()` on an element whose offset layout ignores
   * cost a layout pass for every frame that moved. The paint mark is what asks for a frame,
   * so it is the caller's whole job -- a component that has already invalidated its paint
   * for the same change pays nothing more. It runs no `onScroll`: nothing scrolled.
   *
   * Said from inside a paint, it reaches the selection in that same frame: the renderer
   * looks again after the tree has drawn and before the selection is laid over it.
   *
   * `painting` is for that caller, and asks for nothing more: a component that works out where
   * its window is **while it is being drawn** has drawn the new window already, so the paint
   * mark would only buy one more frame that draws what the last one did (SIG-898). The mark
   * that a selection hears is still recorded. It is a claim the caller makes about itself, as
   * `carried` is on `scrollTo()`, and the element cannot check it: said from anywhere else it
   * leaves what is on screen showing the old window until something else asks for a frame.
   *
   * @param options - `painting`: the caller is inside this element's own paint, which has
   *   drawn the content where it now is.
   * @returns This element.
   */
  moved(options?: {
    painting?: boolean;
  }): this;
  /** Says a `raw` element's content changed, so its measurement is stale. */
  invalidateMeasure(): void;
  /**
   * What this element does with a key that reaches it.
   *
   * A plain property rather than a list of listeners: one element has one
   * handler, for the reason every hook in the parser has one function -- a list
   * reads as though order mattered between entries nobody wrote, and a component
   * that wants two things to happen writes one handler that does both.
   *
   * Set by whatever built the element; read by the input router, which walks
   * from the focused element upwards until something stops the event.
   */
  onKey: KeyHandler | undefined;
  /**
   * What this element does with a mouse event that reaches it.
   *
   * One function rather than a list, for the reason `onKey` is one. Read by the
   * input router, which hit-tests the report's position and walks from the
   * element it landed on upwards until something stops the event.
   */
  onMouse: MouseHandler | undefined;
  /**
   * Whether `onMouse` is told about a drag passing over this element while
   * another element holds the pointer, or no element does.
   *
   * A press captures the pointer, so every move until the release goes to what
   * the press landed on, wherever the pointer gets to -- and an element the drag
   * crosses hears its `mouseenter` and `mouseleave` and nothing between them. Set
   * this and it is also handed each of those moves while it has `:hover`, as a
   * `mousemove` addressed to itself and not bubbled, after the element holding the
   * pointer has had it. The capture does not change: the holder still gets every
   * move and the release, and the router's own handlers see each move once.
   *
   * Under `mouse.motion` only, which is what brackets the moves with an enter and
   * a leave. Off by default, so an element that never asked is never handed a
   * move of a drag it does not own. A field rather than a prop, because the
   * component that owns `onMouse` is what knows whether it wants this.
   */
  hearsDrags: boolean;
  /**
   * What this element does with a bracketed paste that reaches it.
   *
   * One function rather than a list, for the reason `onKey` is one. Read by the
   * input router, which offers a paste to the focused element and then to each
   * ancestor until something stops it -- **before** the router's own `onPaste`
   * handlers, so that a focused text field has the paste rather than an app-wide
   * handler registered before the field existed. What nothing stops is typed in
   * as keys, as it always was.
   */
  onPaste: PasteHandler | undefined;
  /**
   * What this element does when it gains or loses the focus.
   *
   * One function rather than a list, for the reason `onKey` is one, and called by
   * `setState()` whenever the `focus` state flips -- which is the moment `:focus`
   * starts or stops matching, so a control that draws its focus from here and a
   * selector that matches it are keyed on one state. A Tab, a click and an app
   * calling `focus()` all arrive through the router's one `focus()`, which is
   * what sets the state, so all three reach this.
   *
   * It exists so that a control can show its focus with no router in hand. Every
   * element component is built before anything knows which router will own it,
   * and a `:focus` selector can only restyle: it cannot put a class on the one
   * part that shows the focus without also matching the same part of every
   * control nested inside, and it cannot write the content that is all colour
   * level 0 has left. `AGENTS.md` in `src/components` has the reasons under
   * "Focus on a control".
   *
   * It runs **synchronously**, once the change has been committed in full: a
   * move through the router writes both ends and `current` before either handler
   * runs, so a handler reads a router that agrees with `:focus`. A handler that
   * moves the focus again, with the router's `focus()`, is not re-entered -- its
   * move commits at once and the handlers it concerns are told after this one
   * returns -- and each element is told the state it has when its turn comes,
   * never one a later move has already taken back. While a move is committing or
   * being announced only the router may write the `focus` state, so
   * `setState('focus')` from a handler, or from an `onScroll` the move woke,
   * throws. A throw does not stop the other handlers being told: the move stands,
   * and what was thrown is raised, one error as itself and more as an
   * `AggregateError`, from the outermost focus change in the process once every
   * handler has been told -- the queue is one per process, so a `focus()` on one
   * router made from another's handler returns before its own handlers run, and
   * their errors come out of the outer call. What a throwing handler had not yet
   * drawn stays undrawn, since it is not asked again until the state flips again.
   *
   * So for focus the router moves, the state, `:focus` and `current` always
   * agree, and a control's own drawing agrees with them for as long as its
   * handler returns. A direct `setState('focus')` outside a move is still taken
   * and still tells this at once, but the router knows nothing of it: `:focus`
   * matches and `current` does not name the element.
   */
  onFocusChange: FocusChangeHandler | undefined;
  /**
   * What this element does when its scroll offset moved.
   *
   * One function rather than a list, for the reason `onKey` is one, and called
   * by `scrollTo()` -- the only writer of `scroll` there is, so one hook answers
   * for the keys, the wheel, a dragged thumb and `scrollIntoView()` alike.
   *
   * It exists because a **windowed** list has to learn that the offset moved: it
   * builds the rows the viewport can see and two spacers for the rest, so a new
   * offset is a new window. Doing it from the handlers a component owns would
   * leave `scrollIntoView()` out, and the focus ring calls that one
   * unconditionally -- a row revealed by it would scroll under a window built for
   * where the list used to be.
   *
   * It runs **synchronously**, before the frame that will lay the new offset out,
   * which is what keeps the two in step: the tree the frame arranges is the tree
   * the handler left. A throw propagates to whatever scrolled, as `onKey`'s does
   * -- a scroll handler is the component's own code and a throw in one is a bug
   * in that component rather than something for the element to swallow.
   */
  onScroll: ScrollHandler | undefined;
  /**
   * What this element does when the layout gave it a size it had not been told about.
   *
   * The twin of `onScroll`, and the pairing is the whole of why it is one hook:
   * `scrollTo()` is the only writer of `scroll` and `arrange()` is the only writer
   * of `box` and `content`, so each of the two numbers a windowed list is computed
   * from has exactly one place that can say it moved.
   *
   * It exists because the offset is not the only input to a window. The rows a
   * viewport can see are a question about the viewport's **height** as well, and
   * that height is not knowable until something has laid the tree out -- so a
   * terminal resize, which writes no offset, used to leave a windowed list holding
   * the window it had: measured, a list laid out at ten rows and then at forty held
   * ten where forty-one were needed, and thirty rows of the viewport stayed blank
   * until the next scroll.
   *
   * Unlike `onScroll` it is **not** dispatched by the writer. `arrange()` collects
   * every element carrying this hook that has not been **told** the size the layout
   * just gave it -- which is deliberately not "whose size moved": a handler that
   * threw was told nothing, so the next layout asks it again even though the box is
   * already at its new size. Whoever called `arrange()` dispatches, because a
   * handler that builds elements leaves them with no resolved style and `arrange()`
   * sits below the cascade and must stay there. So
   * what calls this is a *frame*: the renderer's `settle()` and
   * `renderToString()`, each of which can restyle what the handler built and lay
   * out again. A bare `arrange()` dispatches nothing, which is why the components'
   * own tests still describe the window a single layout produces.
   *
   * A throw propagates to whatever was laying out, as `onScroll`'s does.
   */
  get onResize(): ResizeHandler | undefined;
  set onResize(handler: ResizeHandler | undefined);
  /**
   * What this element does after **every** layout that reached it.
   *
   * `onResize` asks whether this element's own size moved, which is the one
   * question its own geometry can answer. This is for an element whose place
   * depends on **another** element's box: a tooltip beside its anchor, which
   * moves when anything scrolls, wraps or animates the anchor -- and none of
   * those has a writer the tooltip could hear, nor a hook on the anchor it may
   * take, since the anchor's hooks are the app's. So nothing is compared here;
   * the handler compares what it depends on and says whether it changed the tree.
   *
   * Dispatched where `onResize` is -- by a frame, after the layout and before the
   * paint, so a handler that moves something is laid out again in the same frame
   * and nothing is ever drawn in the place it is leaving. After `onResize` when
   * an element carries both, because a size is the thing a place is computed
   * from. A handler that answers `true` is called again after the layout it
   * asked for, so it must answer `false` once what it read stops moving, or the
   * frame spends every pass `settleResized()` allows. A bare `arrange()`
   * dispatches nothing, as for `onResize`.
   *
   * A throw propagates to whatever was laying out, as `onResize`'s does.
   */
  get onLayout(): LayoutHandler | undefined;
  set onLayout(handler: LayoutHandler | undefined);
  /** A `raw` element's painter, for the paint walk. */
  get rawPaint(): RawPaint | undefined;
  /**
   * Whether a `raw` element's cells are text, which `selectableAt()` reads.
   *
   * `false` for every other type, so the mask walk asks one question rather than
   * asking whether it is looking at a `raw` first.
   */
  get drawsText(): boolean;
  /**
   * The text as it is drawn: `text-transform` applied.
   *
   * Here rather than in the paint walk because the measurement has to agree
   * with it -- `uppercase` is what makes a line wider, which is why
   * `LAYOUT_PROPERTIES` carries `textTransform` at all.
   */
  get displayText(): string;
  /**
   * What this text draws at a width, wrapped and cached.
   *
   * Public because paint lives in another module and asks the same question
   * the layout engine does -- and asking it here is what makes the answer one
   * answer. A non-text element has no lines and says so rather than throwing,
   * since the walk already knows which branch it is in.
   *
   * @param availableWidth - The content width the text is being drawn into.
   * @returns The lines, their widths, and the measurement they come to.
   */
  wrapped(availableWidth: number): WrappedText;
  /**
   * Puts a subtree into a tree.
   *
   * A static rather than a free function because it reaches a private field,
   * which is the whole point of one: nothing outside this module can put an
   * element into a tree it did not come from.
   *
   * @param element - The subtree root.
   * @param tree - The tree, or `undefined` to detach.
   */
  static attach(element: Element, tree: TreeImpl | undefined): void;
  /** Attaches the measure a `raw` element was built with. */
  static raw(options: RawOptions, props?: ElementProps): Element;
  /** Builds a text element, whose measure is its own. */
  static text(value: string, props?: ElementProps): Element;
}
declare class TreeImpl implements Tree {
  #private;
  marks: Marks;
  readonly root: Element;
  constructor(root: Element, onMark?: () => void);
  mark(kind: keyof Marks, element: Element): void;
  /** Records a change without running the callback, for a caller that marks next. */
  record(kind: keyof Marks, element: Element): void;
  take(): Marks;
}
/**
 * Builds a box, which lays its children out.
 *
 * @param props - Style props, plus `class`, `id` and `key`.
 * @param children - Its children.
 * @returns The element.
 */
declare function box(props?: ElementProps, ...children: Element[]): Element;
/**
 * Builds a text, which measures a string.
 *
 * @param value - The text.
 * @param props - Style props, plus `class`, `id` and `key`.
 * @returns The element.
 */
declare function text(value: string, props?: ElementProps): Element;
/**
 * Builds a `raw` element, which paints its own cells.
 *
 * The trapdoor: a sparkline, an image, anything the layout engine cannot
 * express. It takes part in layout like a text -- it is measured and it is
 * placed -- and what goes inside the box it got is its own business.
 *
 * The paint and the measure are not tracked: a signal either reads is not a
 * reason to paint or measure again, so a raw that draws from state is either told
 * with `invalidatePaint()` and `invalidateMeasure()` or built with `trackedRaw()`
 * from `@ttylabs/sigil/renderer`, which takes these same arguments, repaints for
 * whatever its last paint read and lays out again for whatever its measure read.
 *
 * @param options - How it measures and how it paints.
 * @param props - Style props, plus `class`, `id` and `key`.
 * @returns The element.
 */
declare function raw(options: RawOptions, props?: ElementProps): Element;
/**
 * A `raw` element's measure, for one that takes no room of its own.
 *
 * What the scroll box's track and thumb and the pane's edge are: `position:
 * absolute` with the rectangle given by the insets, so what it would measure to
 * is never asked for a size. Both components had written it (SIG-366); it is
 * here beside `raw()` because both already import this module, so neither
 * they nor an ejected copy of either loads anything more for it.
 *
 * @returns No width and no height.
 */
declare function noSize(): {
  height: number;
  width: number;
};
/**
 * A size option that is a number of cells, or `undefined` for one that is not
 * finite, so that the component's own default answers for it (SIG-1479). Left
 * to the arithmetic, `Infinity` and `NaN` threw from deep inside a paint or a
 * layout, naming no option. It is here beside `noSize()` because every
 * component that takes a size imports this module already.
 *
 * @param size - What the caller said.
 * @returns The size, or `undefined`.
 */
declare function finiteSize(size: number | undefined): number | undefined;
/**
 * Text with every control character, and a set of invisible format characters,
 * drawn as `�` (U+FFFD), one for one.
 *
 * A `text` element drops a control character before it is painted, so none
 * reaches the terminal either way -- but dropped, a file named
 * `bad<ESC>[31mname` is drawn as `bad[31mname`, which is not the name on disk,
 * and a tab in it vanishes. Marked, the name says it holds something. One code
 * unit is replaced by one, so an offset into the result is the same offset into
 * the original, which is what a highlighter or a match position reads.
 *
 * The control set is the one a text decides about: C0, `DEL` and C1, every one
 * of which a text drops but the newline it splits on and the tab it draws as a
 * space -- which is what `keep` is for. The invisible format characters are the
 * bidi controls (U+202E among them), the zero-width space and the no-break marks
 * (U+200B, U+2060, U+FEFF), the invisible operators (U+2061 to U+2064), the
 * deprecated format controls (U+206A to U+206F), the soft hyphen, the Hangul
 * fillers U+3164 and U+FFA0, the interlinear annotation characters, U+E0001 and
 * the tag characters U+E0020 to U+E007F, and the default-ignorable code points
 * nothing assigns around them (U+FFF0 to U+FFF8, U+E0000, U+E0002 to U+E001F,
 * U+E0080 to U+E00FF, U+E01F0 to U+E0FFF), the Khmer inherent vowels U+17B4 and U+17B5 and
 * the musical format controls U+1D173 to U+1D17A. Three more are marked only when nothing
 * that draws shares their grapheme cluster: U+034F, U+115F and U+1160. The tag
 * characters are left where they spell the England, Scotland or Wales flag, whole. None
 * of them is drawn, so two names differing only by one look identical, and
 * marking one is what tells them apart. The joiners U+200D and U+200C, which
 * emoji sequences and Persian words need, and the variation selectors, are left
 * alone. A lone surrogate is not marked and already reaches the terminal as
 * `�`, which is what encoding it as UTF-8 writes.
 *
 * @param text - The text, typically a file name.
 * @param keep - Characters to leave as they are: `'\n\t'` for a file's contents,
 * which a text lays out in lines and draws a tab of as a space, or `'\uFEFF'` to
 * let a byte order mark through.
 * @returns The text, with what is not kept marked.
 */
declare function printable(text: string, keep?: string): string;
/**
 * What a `text` element will draw for a string.
 *
 * Exported because anything sizing a column has to measure what will be *drawn*
 * rather than what it was handed: the table works its column widths out with
 * `stringWidth()`, and a tab measures nothing and draws a space, so the two
 * disagreed by a column per tab.
 *
 * @param text - The string.
 * @returns The string as it will be drawn.
 */
declare function toDisplayText(text: string): string;
/**
 * What a `text` element will draw for a string, on one line.
 *
 * `toDisplayText()` with each line break turned into a space. Both halves are
 * about widths adding up: `toDisplayText()` is what will be drawn, so it is what
 * has to be measured -- a tab measures nothing and draws a space -- and a line
 * break is a space for the readers that lay a string out in a row of its own: a table cell, where a newline would
 * push every row after it down by one and leave the column beside it looking at
 * the wrong row, and a prefix the toolchain's report writes in front of a
 * message, where a prefix that wrapped would leave the message indented against
 * a line it does not belong to. Both had written it out.
 *
 * @param text - The string.
 * @returns The string as it will be drawn, on one line.
 */
declare function toDisplayLine(text: string): string;
/** A run of text inside a paragraph, and the class its words carry. */
interface TextRun {
  /** What to put on each of this run's words. */
  class?: string;
  /** The text. */
  text: string;
}
/**
 * A paragraph: styled runs that wrap as one block of prose.
 *
 * There is no inline layout here -- a `text` wears one style, and three texts in
 * a row are three flex items, so a wrapped first item leaves the other two beside
 * its *box* rather than after its last line. What there is instead is flexbox,
 * and a wrapping row of one-word items is word wrapping: the gap between two
 * items on a line is the space between two words, a line breaks where the next
 * word does not fit, and each word may be styled on its own. That is the whole
 * of what a paragraph needs and it costs no new layout mode.
 *
 * A word too long for the line it is alone on is broken rather than left to run
 * off the edge, which is what `wrap()` does with one -- and a paragraph that
 * disagreed with the wrapper about that would be a help screen wider than the
 * terminal it was asked to fit.
 *
 * @param runs - The runs, in order. A bare string is an unstyled one.
 * @param props - What the paragraph itself carries.
 * @returns The paragraph.
 */
declare function paragraph(runs: readonly (TextRun | string)[], props?: ElementProps): Element;
/**
 * Puts a tree around a root, so that mutations are recorded.
 *
 * An element not in a tree records nothing, which is deliberate: a subtree being
 * built up before it is attached has nothing on screen to invalidate, and
 * marking every `append()` of a page being constructed would hand the first
 * frame a set naming every element in it.
 *
 * @param root - The root element.
 * @returns The tree.
 */
declare function createTree(root: Element, onMark?: () => void): Tree;
export { KeyEvent as $, parseReportedColor as $t, text as A, FocusSignal as At, resolveStyles as B, FOREGROUND_COLOR as Bt, finiteSize as C, DOUBLE_CLICK_MS as Ct, paragraph as D, MouseSurface as Dt, noSize as E, MouseOptions as Et, renderToString as F, CapabilityKind as Ft, BindingHelp as G, QUERY_TIMEOUT as Gt, scrollBy as H, ModeState as Ht, Placed as I, CapabilityReply as It, FallbackHandler as J, TEXT_AREA_PIXELS as Jt, BindingInfo as K, QueryOptions as Kt, arrange as L, DA1 as Lt, toDisplayText as M, CELL_PIXELS as Mt, RenderStringOptions as N, CURSOR_POSITION as Nt, printable as O, FocusMove as Ot, renderToLines as P, Capabilities as Pt, InputStream as Q, parseCapabilityResponse as Qt, cellStyle as R, DA2 as Rt, createTree as S, parseKeys as St, isReservedProp as T, MouseHandler as Tt, scrollIntoView as U, PALETTE_COLORS as Ut, ScrollIntoViewOptions as V, KEYBOARD_QUERY as Vt, scrollRange as W, PALETTE_SIZE as Wt, InputOptions as X, detectCapabilities as Xt, InputError as Y, XTVERSION as Yt, InputRouter as Z, isCapabilityResponse as Zt, ScrollHandler as _, SequenceNode as _t, FocusChangeHandler as a, requestMode as an, canReadKeys as at, WrappedText as b, formatKey as bt, HandlerProps as c, parseFallbackKey as ct, Marks as d, PASTE_LIMIT as dt, queryCursor as en, KeyHandler as et, PropValue as f, PASTE_TIMEOUT as ft, ResizeHandler as g, SequenceHandler as gt, RawPainter as h, KeySpecError as ht, ElementType as i, refineColorLevel as in, PasteHandler as it, toDisplayLine as j, BACKGROUND_COLOR as jt, raw as k, FocusRing as kt, HandlerValue as l, ESCAPE_TIMEOUT as lt, RawPaint as m, KeyPattern as mt, ElementProps as n, queryMode as nn, LeaderBindings as nt, HANDLER_PROPS as o, requestPaletteColor as on, createInput as ot, RawOptions as p, SEQUENCE_TIMEOUT as pt, DescribeOptions as q, ReportedColor as qt, ElementPropsWithout as r, readCapabilities as rn, PasteEvent as rt, HandlerProp as s, hiddenBySheet as st, Element as t, queryKeyboard as tn, KeyHold as tt, LayoutHandler as u, HELD_LIMIT as ut, TextRun as v, addBinding as vt, isHandlerProp as w, MouseEvent as wt, box as x, formatKeys as xt, Tree as y, createTrie as yt, paint as z, DetectOptions as zt };