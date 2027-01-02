import { n as Key } from "./keys-fa601273.mjs";
/** What an edit leaves behind: the value, and where the cursor ended up. */
interface Edit {
  /** Where the cursor is, as an offset into `value`. */
  cursor: number;
  /** What has been typed. */
  value: string;
}
/**
 * Whether a cluster is a control character a field refuses to hold.
 *
 * @param cluster - One grapheme cluster.
 * @returns Whether it is one.
 */
declare function isControlChar(cluster: string): boolean;
/**
 * Whether a cluster is whitespace, which is what a word and a wrap break end at.
 *
 * @param cluster - One grapheme cluster.
 * @returns Whether it is.
 */
declare function isSpaceCluster(cluster: string): boolean;
/**
 * The offset of the cluster boundary one step from `at`.
 *
 * The cursor is an offset into the value rather than an index into its clusters,
 * so that inserting and slicing stay ordinary string work -- but it only ever
 * lands where `graphemes()` says one character ends and the next begins.
 * `cursor ± 1` walks UTF-16 code units instead: an emoji is two of them, so a
 * backspace over one left a lone surrogate in the value and every edit after it
 * was working on a string no terminal can draw.
 *
 * An offset that is somehow not on a boundary snaps to one rather than being
 * refused, because the alternative to moving is a cursor that cannot move.
 *
 * @param value - What has been typed.
 * @param at - Where the cursor is.
 * @param direction - `-1` for the boundary before it, `1` for the one after.
 * @returns The offset, clamped to the ends of the value.
 */
declare function boundary(value: string, at: number, direction: -1 | 1): number;
/**
 * Where an offset lands once the clusters around it are taken into account.
 *
 * An insertion is the one edit that does not move by whole clusters: what was
 * typed can join the cluster that follows the cursor rather than standing on its
 * own. A combining mark with nothing before it is its own cluster, so typing a
 * letter in front of one makes the two a single cluster two code units long and
 * leaves the cursor one unit into it -- and the backspace after that splits the
 * pair and leaves the mark behind, which is the same damage the astral case
 * causes with a surrogate.
 *
 * **Only the line `at` is on is segmented, and that is the same answer.** A line
 * feed is a control character and the break rules put a boundary after every
 * control and before every one (GB4 and GB5), so no cluster reaches across one
 * and nothing before a line feed can change how the text after it divides: the
 * run of regional indicators and the emoji sequence a rule counts back through
 * both end there. The window is therefore from the line feed before `at` to
 * the one after it, the line feed included, and `at` is placed in it and the
 * window's start added back. The whole value was segmented before, which for a
 * paste is the whole pasted block -- a text area hands an edit only the lines
 * it spans -- when only the line the caret lands on can have moved it (SIG-444).
 * `\r` is not a cut: `CR LF` is the one pair a break rule keeps together, and
 * cutting after the `LF` is what keeps it.
 *
 * @param value - What has been typed.
 * @param at - The offset to place.
 * @returns `at` when it is already a boundary, else the end of the cluster it
 *   fell inside.
 */
declare function snap(value: string, at: number): number;
/**
 * Types text in at the cursor, which is what a key and a paste both are.
 *
 * @param value - What has been typed.
 * @param cursor - Where the caret is.
 * @param input - What to insert.
 * @returns The value and the cursor after it.
 */
declare function insertAt(value: string, cursor: number, input: string): Edit;
/**
 * Takes out a range and leaves the cursor at the earlier end, on a boundary.
 *
 * **A delete can leave the cursor inside a cluster, and the snap is what keeps
 * the invariant total.** Both ends of the range are boundaries of the *old*
 * value, and splicing puts two characters next to each other that were not --
 * so they may be one cluster now. Measured rather than reasoned about: `e` and
 * a combining acute with a tab between them is `["e", "\t", "\u0301"]`, and
 * deleting the tab leaves `"e\u0301"` with the cursor one code unit into it.
 * A pair of regional indicators does it with no control character at all --
 * deleting the `x` out of `🇦x🇧🇨` re-pairs the flags and leaves the cursor
 * inside the first one -- so this is reachable from a single-line field too,
 * where it drew half a flag before and after the caret.
 *
 * It cannot leave a *lone surrogate*, which is the damage the invariant is
 * written for: every offset here is a cluster boundary and a cluster never
 * starts inside a code point. What it can leave is a cursor the next edit then
 * works from, which is one cluster off what the person pointed at.
 *
 * @param value - What has been typed.
 * @param from - One end.
 * @param to - The other.
 * @returns The value and the cursor after it.
 */
declare function deleteRange(value: string, from: number, to: number): Edit;
/**
 * Takes the cluster before the cursor out, which is backspace.
 *
 * @param value - What has been typed.
 * @param cursor - Where the caret is.
 * @returns The value and the cursor after it.
 */
declare function deleteBefore(value: string, cursor: number): Edit;
/**
 * Takes the cluster after the cursor out, which is the delete key.
 *
 * @param value - What has been typed.
 * @param cursor - Where the caret is.
 * @returns The value and the cursor after it, which does not move unless the
 *   two clusters either side of what went turned out to be one.
 */
declare function deleteAfter(value: string, cursor: number): Edit;
/**
 * The start of the word before `at`.
 *
 * Over the whitespace first and then over the word, which is `backward-word`:
 * a cursor sitting just after a word's last character has to end at that word's
 * start rather than at the gap it is in.
 *
 * **A line break is whitespace, so word movement crosses one.** That is what
 * readline and emacs both do in a buffer with newlines in it, and the
 * alternative -- stopping at the start of the line -- is a second rule that
 * Home already keeps. What it costs is that Ctrl-Left at the start of a line
 * lands on the last word of the line above, which is where the word is.
 *
 * @param value - What has been typed.
 * @param at - Where the caret is.
 * @returns The offset, which is a cluster boundary.
 */
declare function wordBefore(value: string, at: number): number;
/**
 * The end of the word after `at`.
 *
 * Over the whitespace first and then over the word, which is `forward-word`, so
 * that it lands *after* the next word rather than in front of it. A line break
 * is whitespace here too, for the reason `wordBefore()` records.
 *
 * @param value - What has been typed.
 * @param at - Where the caret is.
 * @returns The offset, which is a cluster boundary.
 */
declare function wordAfter(value: string, at: number): number;
/**
 * What a key types, or nothing when it is not a character.
 *
 * A printable key is anything that named itself rather than a key this knows
 * about: a character arrives with its name and its sequence the same string,
 * while a named key's name is one the terminal never sent -- `up` for `ESC [ A`,
 * `tab` for a `\t`. Space is named, and is still a character.
 *
 * **What is inserted is the sequence rather than the name**, so that the two can
 * never disagree -- which is a rule about the *condition* rather than about the
 * read below it, and reading one in place of the other fails no test for that
 * reason: past the guard the two are the same string, because `name === sequence`
 * is what the guard tests. What the rule buys is the guard, and a key the guard
 * lets through that it should not -- Up, Tab, Enter -- is caught.
 *
 * @param k - The key.
 * @returns What to insert, or `undefined`.
 */
declare function typedText(k: Key): string | undefined;
/** What `editLine()` may be asked to leave out. */
interface EditLineOptions {
  /**
   * Whether the keys that move or delete by word do it.
   *
   * On unless `false`. A masked field turns it off: jumping or deleting by word
   * on a value drawn as bullets reveals where its spaces are. The keys are still
   * the field's -- `editLine()` answers an edit that changes nothing for each of
   * them, rather than `undefined` -- because which keys a focused field owns must
   * not depend on whether it is masked: a habitual Ctrl-W while typing a secret
   * is not a reason for the app's own Ctrl-W to fire.
   */
  words?: boolean;
}
/**
 * The edit a key makes to a single line, or nothing when it is not an editing key.
 *
 * This is the key table every single-line field shares -- `TextField`, `textPrompt()`,
 * `number()`, `path()`, the palette, `autocomplete()` and `list()` -- so that a
 * key means the same thing in all of them. It had been written out once per
 * field and the copies had drifted: `textPrompt()` ignored Ctrl-W while `TextField`
 * took a word off, and Alt-B moved the caret in one and typed nothing in the
 * other. Backspace, Delete, Left and Right take a word with Ctrl or Alt; Ctrl-W,
 * Alt-D, Alt-B, Alt-F, Home, End, Ctrl-A, Ctrl-E, Ctrl-U and Ctrl-K are the
 * readline set.
 *
 * What it does not do is type: a printable key answers `undefined` like any
 * other it has no use for, and a caller that wants one asks `typedText()` next.
 * Enter, Tab, Escape and the arrows a list answers to are the caller's own keys
 * for the same reason, and are why each field keeps a line or two of its own.
 *
 * With `words: false` every key that names a word is still claimed and changes
 * nothing, so a masked field neither edits by word nor lets the key through.
 *
 * @param k - The key.
 * @param edit - The value and where the cursor is.
 * @param options - What to leave out.
 * @returns The value and the cursor after the key -- a new object even when the
 *   key changed nothing, so compare `.value` -- or `undefined` when the key is not
 *   an editing key.
 */
declare function editLine(k: Key, edit: Edit, options?: EditLineOptions): Edit | undefined;
/**
 * A pasted block as one line, which is what a single-line field inserts.
 *
 * Every run of whitespace becomes one space: obeying a line break is what makes
 * a paste submit half an address, which is the whole reason a terminal brackets
 * a paste in the first place.
 *
 * **This and `pastedBlock()` are the two halves of a deliberate inversion**, and
 * they are next to each other so that the inversion is visible rather than
 * discovered. A single-line field flattens the breaks because it has one line to
 * put them on; a multiline field keeps them, because keeping them is the entire
 * point of having more than one line. Either field obeying the other's rule is
 * the obvious bug: a flattening textarea cannot be used to write a commit
 * message, and an obedient one-line field submits a fragment.
 *
 * @param block - What was pasted.
 * @returns What to insert.
 */
declare function pastedLine(block: string): string;
/**
 * A pasted block with its line breaks kept, which is what a multiline field
 * inserts.
 *
 * Normalized to `\n` first, so that a block copied out of a CRLF file carries no
 * `\r` into the value: a field's value uses one spelling of a line break and
 * nothing else, which is what lets every rule below count lines by splitting on
 * it.
 *
 * A **tab is kept**, which is the one exception to dropping the control
 * characters and is the lesser of two wrongs. It draws as a space, because that
 * is what every other text in this library draws for one -- the grid models no
 * tab stops, so a tab that measured one width and painted another would take a
 * column off every cell to its right. Dropping it instead takes the indentation
 * out of pasted code altogether, which is a worse answer than one column of it.
 *
 * **Characters rather than clusters, and that is the same answer measured
 * faster.** A control character is always a cluster of its own -- segmentation
 * breaks before and after every one, and the one pair it keeps, CR LF, is gone
 * by the time this looks -- so dropping the clusters that are a lone control
 * character and dropping the control characters are one rule. Walked here by
 * segmenting first, which cost 188ms over the 2.7MB of a fifty-thousand-line
 * file the text area loads (SIG-283); two passes of a pattern cost a few. A
 * fuzz of the two forms over two hundred thousand strings of combining marks,
 * joiners, flags, prepends and C0 and C1 found no string they disagree on.
 *
 * @param block - What was pasted.
 * @returns What to insert.
 */
declare function pastedBlock(block: string): string;
export { deleteBefore as a, insertAt as c, pastedBlock as d, pastedLine as f, wordBefore as g, wordAfter as h, deleteAfter as i, isControlChar as l, typedText as m, EditLineOptions as n, deleteRange as o, snap as p, boundary as r, editLine as s, Edit as t, isSpaceCluster as u };