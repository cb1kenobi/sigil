/**
 * Turns what a terminal writes to stdin in raw mode into key presses.
 *
 * In raw mode there are no lines and no editing: what arrives is bytes, and one
 * press may be one byte (`a`), two (`ESC` then a letter, for Alt), or a whole
 * escape sequence (`ESC [ A` for Up). Several presses may also arrive in one
 * chunk, which is what a paste is -- so this reads a chunk as a list rather than
 * as a single key.
 *
 * Only the keys a prompt acts on are named. Anything else printable comes
 * through as itself, which is what makes a text prompt work without this
 * knowing about every key on every keyboard.
 *
 * Not everything on stdin is a key, which is the other half of the job. A
 * terminal answers a query on the same stream the user types on, so an OSC or a
 * DCS reply arrives here -- and read as keys it is typed into somebody's answer
 * one character at a time. Measured before it was fixed: an OSC 11 reply came
 * through as twenty-three keys of which twenty-one a text prompt inserted, and
 * XTVersion's came through with the terminal's own name in them. This reads a
 * control string as *one* read, so that `isCapabilityResponse()` can be asked
 * about it and it can be thrown away. A CSI reply already arrived as one read
 * and was already dropped by a prompt, because its name is `unknown` and a
 * prompt only inserts a key whose name is its own sequence -- so the hole was
 * OSC and DCS, which nothing framed at all.
 */
interface Key {
  /** True for `Ctrl`, which terminals send as a control byte. */
  ctrl: boolean;
  /** True for `Alt`, which terminals send as a leading `ESC`. */
  meta: boolean;
  /** The key's name: a character, or one of the named keys below. */
  name: string;
  /** Exactly what the terminal sent, for anything that wants to look again. */
  sequence: string;
  /** True only where the terminal actually distinguishes it, such as Shift-Tab. */
  shift: boolean;
}
/**
 * Every name this decoder gives a key that is not a character.
 *
 * Derived from the three tables above rather than written out, which is the rule
 * `COLOR_PROPERTIES` and `INHERITED` already follow: a hand-written list beside
 * the tables is a second list to keep in agreement, and a name added to one of
 * them without the list is a key no spec can name. The read is what a binding
 * grammar needs -- `up` is a name and `u` is a character, and only this knows
 * which strings are which.
 *
 * Filtered to the names of more than one character, because `CONTROLS` maps
 * Ctrl-C's byte to `'c'`, which is the letter rather than a name -- a one
 * character name and a character are the same answer reached two ways.
 * `escape` is written out because `readEscapeAt()` produces it inline rather
 * than from a table.
 */
declare const KEY_NAMES: ReadonlySet<string>;
/**
 * How to read a chunk, for the one question the bytes cannot answer.
 *
 * `ESC ]` is the OSC introducer *and* it is Alt-]; `ESC P` is the DCS introducer
 * *and* it is Alt-Shift-P. Nothing in the bytes tells the two apart, and the
 * difference matters in both directions: read as keys, a terminal's reply is
 * typed into somebody's answer a character at a time, and read as a control
 * string, Alt-] is a key the user pressed and lost.
 *
 * What does know is the reader, because only the reader knows whether it asked
 * the terminal a question. So it says.
 */
interface DecodeOptions {
  /**
   * Whether an OSC or DCS introducer starts a control string whatever follows.
   *
   * `false` by default, which is the conservative reading: a control string is
   * claimed only where its payload could not plausibly be a key that was typed
   * -- a digit after `ESC ]`, since every OSC command is numeric, and `>` or a
   * digit after `ESC P`. That keeps Alt-] and Alt-Shift-P working while still
   * keeping a terminal's unsolicited chatter out of a prompt.
   *
   * `true` is what a reader that has just written a query passes, for the window
   * in which a reply can arrive. It closes the one case the default cannot: a
   * read that splits between `ESC ]` and its payload, where the default has
   * nothing left to go on and reads Alt-] followed by the payload as keys. What
   * it costs is Alt-] pressed inside that window -- one key lost for as long as
   * a probe is outstanding, which is the same asymmetry `ESCAPE_TIMEOUT` is
   * written for with the window chosen rather than permanent.
   */
  strings?: boolean;
  /**
   * Whether nothing more will arrive, so a tail that was waiting is read as what
   * it is now.
   *
   * `false` by default, and `true` only from a reader flushing what it held after
   * a silence -- the router's `expire()`. It changes exactly one reading: `ESC [`
   * or `ESC O` with nothing after it, which is held as the start of a CSI or an
   * SS3 while more could follow, and which is Alt-[ or Alt-Shift-O once nothing
   * did. Left `unknown`, the two keys could not be pressed at all, while `ESC ]`
   * and `ESC P` -- introducers too -- already came out as their Alt keys. Any
   * longer unfinished sequence is still `unknown`: `ESC [ 1 ;` is a sequence that
   * stopped arriving, not a key somebody pressed.
   */
  final?: boolean;
}
/**
 * Decodes a chunk of raw input into the keys it carries.
 *
 * @param input - What the terminal sent.
 * @param opts - How to read an OSC or DCS introducer.
 * @returns The keys, in order.
 */
declare function decodeKeys(input: string, opts?: DecodeOptions): Key[];
/**
 * Whether a key is one a prompt should treat as "give up and go away".
 *
 * Ctrl-C is the signal, and Ctrl-D on an empty prompt is end of input. Both mean
 * the person is not going to answer, and a prompt that keeps asking is a prompt
 * that cannot be escaped.
 *
 * @param k - The key.
 * @returns `true` when the prompt should abort.
 */
declare function isAbort(k: Key): boolean;
export { isAbort as i, Key as n, decodeKeys as r, KEY_NAMES as t };