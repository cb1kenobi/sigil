import { t as ColorLevel } from "./color-support-fec34f01.mjs";
/**
 * How many UTF-8 bytes of text a terminal is assumed to accept.
 *
 * 74,994 is what every other OSC 52 tool uses, and it is derived rather than
 * chosen: a 100,000-byte ceiling over base64's 4-for-3 leaves 74,994 bytes of
 * input, since 74,994 encodes to 99,992.
 *
 * It is **not** exact, and the probe is what said so: the nine bytes of
 * `ESC ] 5 2 ; c ;` and `ESC \` around the payload put the whole sequence at
 * 100,001, one past the number the derivation starts from. Kept anyway, because
 * being the same number as every other tool is worth more than nine bytes: this
 * is a **guess about other people's software** -- xterm, tmux, Ghostty and
 * iTerm2 each cap it somewhere, several of them far lower, and none of them will
 * tell you where, because there is no reply. `terminal-probe.mjs --clipboard` is
 * what asks a real terminal, one size at a time; this is the floor to be wrong
 * about conservatively.
 */
declare const CLIPBOARD_LIMIT: number;
/** Which selection to write. `clipboard` is `c` and `primary` is `p`. */
type ClipboardTarget = "clipboard" | "primary";
/** Why nothing was written. */
type ClipboardRefusal = "empty" | "too-large";
/**
 * What a clipboard write takes: the most bytes to send, which selection to write, and whether to
 * truncate a text that is over.
 */
interface ClipboardOptions {
  /**
   * The most UTF-8 bytes to send. `CLIPBOARD_LIMIT` by default.
   *
   * `0` or less means no limit, for a caller who knows their terminal and has
   * measured it.
   */
  limit?: number;
  /** Which selection. The system clipboard by default. */
  target?: ClipboardTarget;
  /**
   * Whether to cut the text to fit rather than refusing it.
   *
   * Off by default, which is the decision the ticket asked for: a selection over
   * the cap is **refused** unless somebody says to truncate it, because a
   * terminal that is handed too much drops the whole sequence silently -- so the
   * default is a refusal the caller can see rather than a copy that did nothing.
   * Truncation is on cluster boundaries, so a cut never lands inside an emoji
   * and produces bytes no terminal can decode.
   */
  truncate?: boolean;
}
/**
 * An OSC 52 sequence for the clipboard, with how many bytes it holds and why it is empty if it is.
 */
interface ClipboardSequence {
  /** How many UTF-8 bytes were encoded, after any truncation. */
  readonly bytes: number;
  /** Why the sequence is empty, if it is. */
  readonly refused: ClipboardRefusal | undefined;
  /** The sequence to write, or `''` where there is nothing to write. */
  readonly sequence: string;
  /** Whether the text was cut to fit. */
  readonly truncated: boolean;
}
/**
 * What copying to the clipboard did: the sequence it built, and whether its bytes reached the
 * output stream.
 */
interface ClipboardCopy extends ClipboardSequence {
  /**
   * Whether the bytes reached the output stream.
   *
   * **Never a claim that the clipboard changed.** There is no reply to an OSC
   * 52, so "the terminal accepted this" is not a thing anybody can know; this is
   * false only where nothing was written at all -- a refusal, or a stream whose
   * far end has gone.
   */
  readonly written: boolean;
}
/**
 * The OSC 52 sequence that puts `text` on the clipboard.
 *
 * The payload is base64 and that is **not** a formality: an OSC sequence runs
 * until its terminator, so a control character inside it ends the sequence early
 * and everything after it reaches the terminal as commands. That is the same
 * injection `assertLink()` refuses for a hyperlink URI, and here it is closed by
 * construction, because base64's alphabet holds nothing a terminal acts on. The
 * guard therefore lives **in the encoder** rather than in each caller: there is
 * one way to build this sequence and it always encodes, so a caller cannot opt
 * out of the safety by passing something raw. The assertion under it is for the
 * day somebody adds a "send it verbatim" option -- the sequence is checked for a
 * control character before it is handed back, so that option would fail here
 * rather than on somebody's terminal.
 *
 * `ESC \` terminates rather than BEL, which is the rule `canvas/style.ts`
 * already keeps for OSC 8: BEL is accepted more widely and is a control
 * character in the middle of output, so a terminal that does not know the
 * sequence beeps rather than doing nothing.
 *
 * An **empty** text writes nothing. OSC 52 with an empty payload *clears* the
 * clipboard on most terminals, and "copy nothing" is not a request to throw away
 * what the user copied an hour ago -- so it is refused, which a caller sees.
 *
 * @param text - What to copy.
 * @param opts - The cap, the selection, and whether to cut rather than refuse.
 * @returns The sequence and what was done to get there.
 */
declare function clipboardSequence(text: string, opts?: ClipboardOptions): ClipboardSequence;
/**
 * Writes `text` to the terminal's clipboard, and says what it did.
 *
 * Not a method on `Terminal` and not on the restore list, which is the question
 * the ticket asked to settle: OSC 52 is a **write** rather than a mode. Nothing
 * is turned on, so there is nothing for `restore()` to put back -- unlike the
 * paste markers and the mouse tracking modes beside it, which a CLI that dies
 * leaves a shell wearing.
 *
 * @param terminal - Where to write. Its own `EPIPE` guard applies.
 * @param text - What to copy.
 * @param opts - The cap, the selection, and whether to cut rather than refuse.
 * @returns What was sent, and never a claim that the clipboard changed.
 */
declare function copyToClipboard(terminal: Terminal, text: string, opts?: ClipboardOptions): ClipboardCopy;
/**
 * Takes a signal listener off a process without losing a signal that has already arrived.
 *
 * Node catches a signal as it arrives and hands it to the listeners on a later turn of
 * the event loop, and drops it where there are none by then. So where `listener` is
 * the only one on the signal, another is left in its place for two turns, which does
 * nothing but raise the signal again, so that its default action happens. Nothing is
 * added where somebody else listens. A `process.exit()` before those turns still loses
 * the signal. A `listener` that is not on the signal is left alone, so letting go twice
 * is harmless.
 *
 * @param signal - The signal, such as `'SIGTERM'`.
 * @param listener - The listener to take off.
 * @param proc - The process it is on. Defaults to `process`.
 */
declare function removeSignalListener(signal: string, listener: (...args: never[]) => void, proc?: ProcessLike): void;
/**
 * Raises a signal again from the listener that was just handed it, once that listener
 * has tidied up and come off.
 *
 * Nothing is raised where somebody else listens for the signal: it is theirs to decide.
 * A listener that `removeSignalListener()` left behind does not count as somebody else,
 * and is taken off. So a holder that ignores a signal calls this as well, after adding
 * its listener: nothing is raised, and nothing is left to raise a late one once that
 * listener has gone.
 *
 * @param signal - The signal the listener was handed.
 * @param proc - The process to raise it on. Defaults to `process`.
 */
declare function raiseSignal(signal: string, proc?: ProcessLike): void;
/**
 * How many rows a frame occupies once the terminal has wrapped it.
 *
 * Counting newlines is not the answer: a line longer than the screen takes more
 * than one row, and the repaint walks the cursor up by this number. Count too
 * few and the next frame is written below the last one; count too many and the
 * cursor walks up into the log above the region and erases it.
 *
 * Measured with `stringWidth()` rather than `String.length`, because a CJK
 * character takes two columns and a combining mark takes none -- a progress bar
 * labelled in Japanese wraps at half the characters an ASCII one does.
 *
 * An empty line still occupies a row, which is what the `1` is for.
 *
 * @param frame - The frame, as it would be written.
 * @param columns - The width to wrap against.
 * @returns The number of rows.
 */
declare function frameHeight(frame: string, columns: number): number;
/** What `createLiveRegion()` takes: the terminal to draw through. */
interface LiveRegionOptions {
  /** The terminal to draw through. Defaults to the process's. */
  terminal?: Terminal;
}
/** A region of the screen that is repainted in place, such as a spinner or a progress bar. */
interface LiveRegion {
  /** Whether this region still holds the terminal's live claim. */
  readonly active: boolean;
  /** Erases the region, leaving the cursor where it began. */
  clear(): void;
  /**
   * Leaves a last frame on screen and gives the region up.
   *
   * @param final - The frame to leave. Whatever is on screen, if omitted.
   */
  done(final?: string): void;
  /**
   * Whether frames can actually be repainted.
   *
   * `false` when this is not a terminal -- a pipe, a file, a CI log -- where
   * there is no cursor to move and nothing to repaint. An animating component
   * should not animate into that: pass what the frame *means* as `plain` and
   * one line is written per change, rather than one per tick.
   */
  readonly isLive: boolean;
  /**
   * Draws a frame, replacing the one before it.
   *
   * @param frame - What to draw.
   * @param plain - What to write instead when this is not a terminal.
   */
  render(frame: string, plain?: string): void;
  /** Erases the region and gives it up, leaving nothing behind. */
  stop(): void;
  /** The terminal being drawn through, for anything that sizes itself to it. */
  readonly terminal: Terminal;
  /**
   * Writes output that stays, above the region rather than through it.
   *
   * A `console.log()` while a spinner is running lands wherever the cursor
   * happens to be, which is inside the spinner's own line. This clears the
   * region, writes, and draws the frame again underneath.
   *
   * @param text - The line to write. A trailing newline is added if missing.
   * @param to - Where it goes. Defaults to stdout; `'stderr'` is what
   *   `terminal.writeStatus()` asks for while this region is on screen.
   */
  write(text: string, to?: "stderr"): void;
}
/**
 * Claims the bottom of the screen and repaints it in place.
 *
 * Inline rather than full-screen: the region is the last few rows, and
 * everything above it scrolls the way it always did. That is the shape a build
 * tool needs -- its output is a log, and taking the whole screen to show a
 * spinner would cost the scrollback that log lives in.
 *
 * The claim is the terminal's, so a second region evicts the first: a spinner
 * still ticking underneath a prompt would draw over it on its next frame.
 *
 * @param opts - The terminal to draw through.
 * @returns The region.
 */
declare function createLiveRegion(opts?: LiveRegionOptions): LiveRegion;
/**
 * The cursor and erase sequences, which are CSI rather than SGR.
 *
 * `src/ansi/codes.ts` is the SGR table -- codes that end in `m` and describe how
 * text looks. These end in other letters and describe where the cursor is and
 * what is on the screen, which is a different question with a different owner:
 * the styler never moves the cursor, and the terminal never styles anything.
 *
 * Written out rather than generated, for the same reason the SGR table is: the
 * name a caller types and the sequence the terminal receives sit on one line.
 */
/** Hides the cursor. A repaint with it visible flickers it across the line. */
declare const HIDE_CURSOR: string;
/** Shows the cursor. Whatever hid it owes the terminal this one. */
declare const SHOW_CURSOR: string;
/** Erases from the cursor to the end of the line, leaving the cursor put. */
declare const ERASE_LINE_END: string;
/** Erases the whole line the cursor is on, leaving the cursor put. */
declare const ERASE_LINE: string;
/**
 * Erases from the cursor to the end of the screen.
 *
 * What a repaint clears: the cursor goes to the first row of the live region
 * and everything from there down goes, which is one sequence rather than an
 * erase per row and does not care how many rows the last frame wrapped to.
 */
declare const ERASE_DOWN: string;
/** Moves the cursor to column one of the line it is on. */
declare const CURSOR_HOME: string;
/**
 * Moves the cursor up.
 *
 * Zero is not "up none" to a terminal -- `ESC[0A` moves up one, because the
 * parameter defaults to 1 when it is absent or zero -- so no sequence is written
 * at all for a request to move nowhere.
 *
 * @param n - How many rows.
 * @returns The sequence, or an empty string.
 */
declare function cursorUp(n: number): string;
/**
 * Moves the cursor down. Zero writes nothing, as with `cursorUp()`.
 *
 * @param n - How many rows.
 * @returns The sequence, or an empty string.
 */
declare function cursorDown(n: number): string;
/**
 * Moves the cursor right. Zero writes nothing, as with `cursorUp()`.
 *
 * @param n - How many columns.
 * @returns The sequence, or an empty string.
 */
declare function cursorRight(n: number): string;
/**
 * Moves the cursor to the top-left of the screen.
 *
 * `CURSOR_HOME` is a carriage return, which is the *line's* home; this is the
 * screen's. A full-screen backend positions absolutely rather than relatively,
 * because it owns every row and has no log above it to be careful of.
 */
declare const CURSOR_TOP_LEFT: string;
/**
 * Switches to the alternate screen buffer, which has no scrollback of its own.
 *
 * `1049` rather than `47` or `1047`: it saves the cursor, switches, and clears
 * in one sequence, and it is what every terminal worth supporting implements.
 * The pair of these is what makes a full-screen app leave the user's scrollback
 * exactly as it found it.
 */
declare const ENTER_ALT_SCREEN: string;
/** Returns to the main screen. Whatever left it owes the terminal this one. */
declare const LEAVE_ALT_SCREEN: string;
/**
 * Asks the terminal to wrap a paste in markers.
 *
 * Without it a pasted block arrives as though it had been typed, so a newline in
 * the middle of it is Enter and a text input submits half an address. With it
 * the paste arrives between `ESC [ 200 ~` and `ESC [ 201 ~`, and what is between
 * them is content rather than keys.
 */
declare const ENABLE_PASTE: string;
/** Stops the markers. Whatever asked for them owes the terminal this one. */
declare const DISABLE_PASTE: string;
/** What a bracketed paste starts with. */
declare const PASTE_START: string;
/** What a bracketed paste ends with. */
declare const PASTE_END: string;
/**
 * Asks the terminal to report the mouse in the SGR encoding.
 *
 * `1006` is not optional and is never written on its own: the legacy encoding
 * puts a coordinate in one byte of `32 + n`, so it runs out at column 223, and
 * what that looks like is an app ignoring clicks down the right-hand side of a
 * wide window. Enabled *before* a tracking mode and disabled *after* one, so
 * there is never a window in which the mouse is being reported in an encoding
 * nothing here reads.
 */
declare const ENABLE_MOUSE_SGR: string;
/** Stops the SGR encoding. Whatever asked for it owes the terminal this one. */
declare const DISABLE_MOUSE_SGR: string;
/**
 * Button-event tracking: presses, releases, and motion while a button is held.
 *
 * The default, because the alternative reports every cell the pointer crosses
 * forever over what may be an ssh link. What it costs is `:hover`, which needs to
 * know where the pointer is when nobody is pressing anything.
 */
declare const ENABLE_MOUSE_BUTTONS: string;
/** Stops button-event tracking. */
declare const DISABLE_MOUSE_BUTTONS: string;
/**
 * Any-event tracking: every cell the pointer crosses, held or not.
 *
 * What `:hover` actually needs, and opt-in for the reason it is not the default:
 * this is a report per cell of pointer travel, for as long as the app runs.
 */
declare const ENABLE_MOUSE_MOTION: string;
/** Stops any-event tracking. */
declare const DISABLE_MOUSE_MOTION: string;
/**
 * Asks the terminal to report keys the legacy encoding cannot spell, in the Kitty
 * keyboard protocol's own words: push the "disambiguate escape codes" flag, `1`,
 * onto the terminal's stack of keyboard modes.
 *
 * Flag `1` and no other. It is the smallest request that makes Shift-Enter, Ctrl-I
 * and Ctrl-Shift-letter arrive as `CSI code ; modifiers u`, and it leaves a key
 * that produces text as the text it always was -- so a program that never read the
 * protocol still reads a typed `a` as `a`. The flags that report key releases
 * (`2`), every key as an escape code (`8`) and the text with them (`16`) change
 * what a plain letter looks like, which is a change to every reader of the stream
 * rather than to the keys that could not be told apart.
 *
 * A push and not a set (`CSI = 1 ; 1 u`), because the stack is what makes this
 * safe to hand back: a pop restores whatever was there before, where a set
 * leaves nothing to restore *to*. Each screen has a stack of its own, so a push
 * and its pop have to be made on the same one -- see `Terminal.enableKeyboardProtocol()`.
 */
declare const PUSH_KEYBOARD_FLAGS: string;
/** Pops the mode `PUSH_KEYBOARD_FLAGS` pushed. Whatever pushed it owes the terminal this one. */
declare const POP_KEYBOARD_FLAGS: string;
/**
 * Begins a frame of synchronized output (DECSET 2026): a terminal that knows the mode
 * keeps showing what it had until `END_SYNC`, so that nobody sees half a frame. One that
 * does not know it ignores both. It is not a stack: two begins take one end.
 */
declare const BEGIN_SYNC: string;
/** Ends the frame, which the terminal then shows. Whatever began one owes the terminal this. */
declare const END_SYNC: string;
/** What a terminal is assumed to be tall when there is no terminal to ask. */
declare const DEFAULT_HEIGHT: number;
/** Only what a terminal actually asks of an output stream. */
interface OutputStream {
  columns?: number;
  isTTY?: boolean;
  rows?: number;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
  write(chunk: string): boolean;
}
/** Only what a terminal actually asks of an input stream. */
interface InputStream {
  isTTY?: boolean;
  setRawMode?(mode: boolean): unknown;
}
/** Only what a terminal actually asks of the process. */
interface ProcessLike {
  listenerCount?(event: string): number;
  listeners?(event: string): unknown[];
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  pid?: number;
  kill?(pid: number, signal: string): unknown;
  removeListener(event: string, listener: (...args: unknown[]) => void): unknown;
}
/**
 * What `createTerminal()` takes: the streams, the environment, and the process to attach handlers
 * to, each the real one by default.
 */
interface TerminalOptions {
  /**
   * The colour level this terminal has, when somebody knows it.
   *
   * Left out, a terminal does not claim one and whatever draws on it asks the
   * environment, which is what it always did. Named, it is the terminal's answer
   * to "how many colours" and `render()` and `runApp()` read it from the
   * terminal they are given -- which is how a test terminal built at a level
   * does not have to be told the same level a second time.
   */
  colorLevel?: ColorLevel;
  /** The environment to read `COLUMNS` from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** Overrides TTY detection, which is otherwise the output stream's. */
  isTTY?: boolean;
  /** The process to install signal and exit handlers on. Defaults to `process`. */
  proc?: ProcessLike;
  /** Defaults to `process.stderr`. */
  stderr?: OutputStream;
  /** Defaults to `process.stdin`. */
  stdin?: InputStream;
  /** Defaults to `process.stdout`. */
  stdout?: OutputStream;
}
/** A hold on the one region of the screen that may be repainted in place. */
interface LiveClaim {
  /** `false` once something else has claimed the region, or it was released. */
  readonly active: boolean;
  /** Gives the region up. Idempotent, and does not evict a later claim. */
  release(): void;
}
/**
 * What the holder of the live region does about a stop with `SIGTSTP`, which it has to
 * take part in because only it knows what it drew.
 */
interface LiveSuspend {
  /**
   * The process is about to stop: erases what was drawn, and draws nothing until
   * `resume()`. What the program paints meanwhile is kept for then.
   */
  suspend(): void;
  /**
   * The process is running again, with the terminal's modes back on: draws again, below
   * whatever was written while it was stopped.
   */
  resume(): void;
}
/**
 * The terminal a program writes to: its size, its streams, the cursor, and the modes it has
 * switched on, which it puts back on exit.
 */
interface Terminal {
  /**
   * Whether the terminal is wrapping a paste in markers, whoever asked it to.
   *
   * What the input router asks before it reads `ESC [ 200 ~` as the start of a
   * paste: a terminal brackets a paste only once it has been told to, so a
   * marker on a stdin nobody told is a key sequence like any other rather than
   * an instruction to hold everything after it.
   */
  readonly bracketedPaste: boolean;
  /**
   * The colour level the terminal was built with, or `undefined` when nobody said.
   *
   * `undefined` is the real terminal's answer: it does not know, and the renderer
   * detects from the environment as it always has. It is set by a terminal that
   * is a fixture, and `render()` reads it *below* an explicit `colorLevel` and
   * above the environment.
   */
  readonly colorLevel?: ColorLevel;
  /**
   * Takes the live region, evicting whoever held it.
   *
   * Only one thing may repaint the bottom of the screen: a spinner still
   * ticking underneath a prompt writes over it on its next frame. The previous
   * holder's `onEvict` runs first and is expected to clear what it drew, so the
   * new holder starts on a clean line.
   *
   * @param onEvict - Called if something else claims the region.
   * @param above - How to put a line on **stderr** above the region, which is
   *   what `writeStatus()` calls while this claim is held. A holder that draws
   *   in place has to take part, because only it knows how to get out of the
   *   way and back; one that does not say gets the line written straight
   *   through. For a stderr that is a TTY the line arrives ended, with `\r\n`;
   *   otherwise it is the caller's string, which may lack a newline.
   * @param pause - How to get off the screen while the process is stopped, and back.
   * @returns The claim.
   */
  claimLive(onEvict?: () => void, above?: (text: string) => void, pause?: LiveSuspend): LiveClaim;
  /** Whether the far end has gone away, after which writes do nothing. */
  readonly closed: boolean;
  /**
   * Switches to the alternate screen, and registers to switch back however the
   * process ends.
   *
   * The switching back is the whole reason this lives here rather than in a
   * backend writing the sequence itself: a CLI that dies on the alternate
   * buffer and never comes back has eaten the user's terminal, and `restore()`
   * is what already runs on a signal, on `exit`, and on the way out of an
   * uncaught throw.
   *
   * @returns Whether this call is what switched, mirroring `hideCursor()`.
   * `false` when something had already switched or there is no terminal to
   * switch -- either way the caller owes no `leaveAltScreen()`.
   */
  enterAltScreen(): boolean;
  /** Rows, from the stream, or 24 when there is nothing to ask. */
  readonly height: number;
  /**
   * Hides the cursor, and registers to show it again however the process ends.
   *
   * @returns Whether this call is what hid it. `false` when something had
   * already hidden it, or when there is no terminal to hide one on -- either
   * way the caller owes no `showCursor()`, because showing it would put back a
   * cursor somebody else is still hiding.
   */
  hideCursor(): boolean;
  /** Whether this is a terminal, and so whether repainting means anything. */
  readonly isTTY: boolean;
  /** Returns to the main screen, if this terminal is what left it. */
  leaveAltScreen(): void;
  /**
   * Asks the terminal to wrap a paste in markers, and registers to stop asking
   * however the process ends.
   *
   * On the restore list for the same reason the alternate screen is: a CLI that
   * dies with this left on hands the user a shell that puts `ESC [ 200 ~` into
   * every paste, which is a terminal that has to be reset by hand.
   *
   * @returns Whether this call is what turned it on, mirroring `hideCursor()`.
   */
  enableBracketedPaste(): boolean;
  /** Stops the markers, if this terminal is what asked for them. */
  disableBracketedPaste(): void;
  /**
   * Asks the terminal to report the mouse, and registers to stop asking however
   * the process ends.
   *
   * On the restore list, and it is the entry with the loudest failure: a shell
   * left in a tracking mode prints `ESC [ < 35 ; 40 ; 12 M` into whatever the
   * user types next every time they move the pointer over the window, which has
   * to be reset by hand. That is worse than the paste markers and much worse
   * than a hidden cursor.
   *
   * Always SGR, and the tracking mode is written after it -- so there is never a
   * moment in which the mouse is being reported in an encoding nothing reads.
   *
   * @param opts - `motion` asks for every cell the pointer crosses rather than
   *   only motion while a button is held. Off by default, because on it is a
   *   report per cell of pointer travel for as long as the app runs.
   * @returns Whether this call is what turned it on, mirroring `hideCursor()`.
   *   `false` when tracking was already on -- including when it was on in the
   *   *other* mode, because the caller that turned it on owns which one it is.
   */
  enableMouse(opts?: {
    motion?: boolean;
  }): boolean;
  /** Stops mouse reporting, if this terminal is what asked for it. */
  disableMouse(): void;
  /**
   * Asks the terminal to report keys the legacy encoding cannot spell -- the Kitty
   * keyboard protocol's "disambiguate" flag -- and registers to take the request
   * back however the process ends.
   *
   * Called only once the terminal has said it understands the protocol, which is
   * `queryKeyboard()`'s job: a terminal that never heard of `CSI > 1 u` is not
   * guaranteed to ignore it, and the one thing worse than a key that cannot be told
   * apart is a shell left in a mode that turns Ctrl-C into `CSI 99 ; 5 u`.
   * On the restore list for that reason, with the loudest failure after the
   * mouse's.
   *
   * The terminal keeps a stack of keyboard modes **per screen**, so what is asked
   * for is kept for the alternate screen as it comes and goes: the mode is pushed on
   * the screen that is showing, popped from the alternate one before it is left, and
   * pushed again when it is entered, so a mode never stays behind on the screen that
   * was left. (A `runApp()` canvas that a prompt evicts does not come back -- an
   * evicted backend does not take the screen again -- so this is for a caller that
   * leaves and enters the screen itself.) A pop is always written on the screen its
   * push was.
   *
   * @returns Whether this call is what turned it on, mirroring `hideCursor()`.
   */
  enableKeyboardProtocol(): boolean;
  /**
   * Whether this terminal has asked for the keyboard protocol and not yet taken it
   * back. What was asked for, which is not the same as what is on the screen that
   * is showing: the mode follows the screen, and is off for the moment between
   * leaving one and the push on the next.
   */
  readonly keyboardProtocol: boolean;
  /** Takes the keyboard request back, if this terminal is what made it. */
  disableKeyboardProtocol(): void;
  /**
   * Subscribes to resizes.
   *
   * @param fn - Called with the new size.
   * @returns Unsubscribes.
   */
  onResize(fn: (size: {
    height: number;
    width: number;
  }) => void): () => void;
  /** Puts back everything this terminal changed. Idempotent. */
  restore(): void;
  /** Enters or leaves raw mode, if the input stream is a TTY. */
  /**
   * Puts the terminal in or out of raw mode.
   *
   * @param raw - Whether keys should arrive unbuffered and unechoed.
   * @returns Whether this call is what changed it, mirroring `hideCursor()`.
   *   A prompt inside a full-screen app that is already raw must not turn raw
   *   mode off when it is answered: the app is still reading keys, and what it
   *   gets back is a cooked stream that echoes.
   */
  setRawMode(raw: boolean): boolean;
  /** Shows the cursor. */
  showCursor(): void;
  readonly stderr: OutputStream;
  readonly stdin: InputStream | undefined;
  readonly stdout: OutputStream;
  /**
   * Columns. A terminal that is a TTY and reports a width answers for itself,
   * then `COLUMNS`, then 80. Any other stream reads `COLUMNS` first, then its own
   * `columns`, then 80.
   *
   * Uncapped, unlike `terminalWidth()`, which stops at `MAX_WIDTH` because a
   * line of prose is hard to read much past it. That cap is about generated
   * text; this is the number the cursor math needs, and a progress bar told the
   * screen is 100 columns when it is 200 erases the wrong amount.
   */
  readonly width: number;
  /** Writes to stderr. Never throws; returns `false` once the far end is gone. */
  writeErr(chunk: string): boolean;
  /** Writes to stdout. Never throws; returns `false` once the far end is gone. */
  write(chunk: string): boolean;
  /**
   * Writes a line to stderr that stays, **above** whatever holds the live region.
   *
   * A status line from `log` has no handle on the spinner or bar that happens
   * to be running, and should not need one: the claim is the terminal's, so
   * this asks the holder to get out of the way rather than the caller finding
   * it. With no holder it is `writeErr()`.
   *
   * @param chunk - The line. A trailing newline is added if missing, and on a
   *   stderr that is a TTY every line feed goes out with a carriage return.
   * @returns `false` once the far end is gone.
   */
  writeStatus(chunk: string): boolean;
}
/**
 * Builds a terminal over a set of streams.
 *
 * Nothing is installed on the process here. A CLI that only ever prints lines
 * should not acquire signal handlers by importing a module, so the `exit` and
 * signal listeners are attached the first time there is something to put back --
 * a hidden cursor, raw mode, a live claim -- and removed again once there is
 * not. While they are on, a stop with `SIGTSTP` gives everything back first and
 * `SIGCONT` takes it again. A signal nothing else listens for keeps one listener for two turns of the
 * event loop after that, so that one which arrived during synchronous work still
 * ends the process. `process.exit()` leaves no turn, and loses it.
 *
 * @param opts - The streams to wrap and where to read the size from.
 * @returns The terminal.
 */
declare function createTerminal(opts?: TerminalOptions): Terminal;
/**
 * The terminal bound to this process's streams.
 *
 * Built on import, which costs nothing: `createTerminal()` reads no size and
 * installs no handler until something asks it to.
 */
declare const terminal: Terminal;
export { PASTE_START as A, frameHeight as B, ENTER_ALT_SCREEN as C, HIDE_CURSOR as D, ERASE_LINE_END as E, cursorRight as F, ClipboardOptions as G, removeSignalListener as H, cursorUp as I, ClipboardTarget as J, ClipboardRefusal as K, LiveRegion as L, PUSH_KEYBOARD_FLAGS as M, SHOW_CURSOR as N, LEAVE_ALT_SCREEN as O, cursorDown as P, LiveRegionOptions as R, END_SYNC as S, ERASE_LINE as T, CLIPBOARD_LIMIT as U, raiseSignal as V, ClipboardCopy as W, copyToClipboard as X, clipboardSequence as Y, DISABLE_PASTE as _, OutputStream as a, ENABLE_MOUSE_SGR as b, TerminalOptions as c, BEGIN_SYNC as d, CURSOR_HOME as f, DISABLE_MOUSE_SGR as g, DISABLE_MOUSE_MOTION as h, LiveSuspend as i, POP_KEYBOARD_FLAGS as j, PASTE_END as k, createTerminal as l, DISABLE_MOUSE_BUTTONS as m, InputStream as n, ProcessLike as o, CURSOR_TOP_LEFT as p, ClipboardSequence as q, LiveClaim as r, Terminal as s, DEFAULT_HEIGHT as t, terminal as u, ENABLE_MOUSE_BUTTONS as v, ERASE_DOWN as w, ENABLE_PASTE as x, ENABLE_MOUSE_MOTION as y, createLiveRegion as z };