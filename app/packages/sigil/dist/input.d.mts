/**
 * One thing owns stdin, and components subscribe.
 *
 * Today each prompt sets raw mode, attaches its own `data` listener, decodes,
 * and puts everything back -- which works exactly as long as there is one
 * prompt. Two at once fight over the stream, and neither can see what the other
 * consumed. A canvas has one router instead: it reads, it decodes, and it
 * dispatches through the element tree.
 *
 * ```js
 * import { createInput } from '@ttylabs/sigil/input';
 *
 * const input = createInput({ root });
 * input.bind((event) => {
 *   if (event.key.ctrl && event.key.name === 'c') stop();
 * });
 * ```
 *
 * A handler registered while an event is being dispatched does not receive that
 * event, and one removed during it is not called. Every handler set here is
 * therefore walked over a copy *and* asked whether each entry is still in the
 * live set, because the two halves want opposite things and a bare `for..of`
 * over the `Set` gives only one of them. Without the copy, a component that
 * binds a key in response to being focused has that new binding see the very key
 * that focused it, and whether it does depends on where in the iteration it
 * joined. Without the membership check, the copy re-runs a handler that has just
 * unsubscribed -- which is a one-shot binding firing twice, and a dialog torn
 * down by Escape still handing Escape to the handlers it was tearing down.
 * Order-dependent and unexplainable is worse than one rule said once.
 *
 * The mouse is here too, and it arrives on the same stream for the same reason:
 * a report is interleaved with what the user is typing, so a private `data`
 * listener for it is the exact failure this module exists to replace. It is
 * **opt-in**, and what turning it on takes away is worth knowing before you do:
 * a terminal reporting the mouse stops doing its own text selection, so from the
 * user's point of view an app that enables tracking has broken copy and paste.
 * Shift-drag overrides it in most terminals and not all.
 *
 * The Kitty keyboard protocol is the remaining answer of this shape, opt-in by
 * query: `keyboard: true` asks the terminal whether it speaks it and pushes the
 * smallest request that makes Shift-Enter a key of its own only if it says so.
 * Reading what it sends does not wait for that -- `CSI 13 ; 2 u` and xterm's
 * `CSI 27 ; 2 ; 13 ~` decode whether or not this router asked for either.
 */
import { i as isAbort, n as Key, t as KEY_NAMES } from "./keys-fa601273.mjs";
import { $ as KeyEvent, $t as parseReportedColor, At as FocusSignal, Bt as FOREGROUND_COLOR, Ct as DOUBLE_CLICK_MS, Dt as MouseSurface, Et as MouseOptions, Ft as CapabilityKind, G as BindingHelp, Gt as QUERY_TIMEOUT, Ht as ModeState, It as CapabilityReply, J as FallbackHandler, Jt as TEXT_AREA_PIXELS, K as BindingInfo, Kt as QueryOptions, Lt as DA1, Mt as CELL_PIXELS, Nt as CURSOR_POSITION, Ot as FocusMove, Pt as Capabilities, Q as InputStream, Qt as parseCapabilityResponse, Rt as DA2, St as parseKeys, Tt as MouseHandler, Ut as PALETTE_COLORS, Vt as KEYBOARD_QUERY, Wt as PALETTE_SIZE, X as InputOptions, Xt as detectCapabilities, Y as InputError, Yt as XTVERSION, Z as InputRouter, Zt as isCapabilityResponse, _t as SequenceNode, an as requestMode, at as canReadKeys, bt as formatKey, ct as parseFallbackKey, dt as PASTE_LIMIT, en as queryCursor, et as KeyHandler, ft as PASTE_TIMEOUT, gt as SequenceHandler, ht as KeySpecError, in as refineColorLevel, it as PasteHandler, jt as BACKGROUND_COLOR, kt as FocusRing, lt as ESCAPE_TIMEOUT, mt as KeyPattern, nn as queryMode, nt as LeaderBindings, on as requestPaletteColor, ot as createInput, pt as SEQUENCE_TIMEOUT, q as DescribeOptions, qt as ReportedColor, rn as readCapabilities, rt as PasteEvent, st as hiddenBySheet, tn as queryKeyboard, tt as KeyHold, ut as HELD_LIMIT, vt as addBinding, wt as MouseEvent, xt as formatKeys, yt as createTrie, zt as DetectOptions } from "./index-3696d4eb.mjs";
import { a as WheelDirection, i as MouseReportKind, n as MouseEventKind, o as parseMouseReport, r as MouseReport, t as MouseButton } from "./mouse-9af8819e.mjs";
export { BACKGROUND_COLOR, BindingHelp, BindingInfo, CELL_PIXELS, CURSOR_POSITION, type Capabilities, type CapabilityKind, type CapabilityReply, DA1, DA2, DOUBLE_CLICK_MS, DescribeOptions, type DetectOptions, ESCAPE_TIMEOUT, FOREGROUND_COLOR, FallbackHandler, type FocusMove, type FocusRing, type FocusSignal, HELD_LIMIT, InputError, InputOptions, InputRouter, InputStream, KEYBOARD_QUERY, KEY_NAMES, type Key, KeyEvent, KeyHandler, KeyHold, type KeyPattern, KeySpecError, LeaderBindings, type ModeState, type MouseButton, type MouseEvent, type MouseEventKind, type MouseHandler, type MouseOptions, type MouseReport, type MouseReportKind, type MouseSurface, PALETTE_COLORS, PALETTE_SIZE, PASTE_LIMIT, PASTE_TIMEOUT, PasteEvent, PasteHandler, QUERY_TIMEOUT, type QueryOptions, type ReportedColor, SEQUENCE_TIMEOUT, type SequenceHandler, type SequenceNode, TEXT_AREA_PIXELS, type WheelDirection, XTVERSION, addBinding, canReadKeys, createInput, createTrie, detectCapabilities, formatKey, formatKeys, hiddenBySheet, isAbort, isCapabilityResponse, parseCapabilityResponse, parseFallbackKey, parseKeys, parseMouseReport, parseReportedColor, queryCursor, queryKeyboard, queryMode, readCapabilities, refineColorLevel, requestMode, requestPaletteColor };