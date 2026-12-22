/**
 * The editing rules a text field keeps, in one place because there are two
 * fields.
 *
 * Everything here was settled by the single-line prompt and is the half of it
 * that is easy to get wrong: a cursor is an offset into the value rather than an
 * index into its clusters, it only ever lands where `graphemes()` says one
 * character ends and the next begins, and an insertion is the one edit that does
 * not move by whole clusters. A multiline field is those rules over a list of
 * lines, so the rules are shared rather than written twice -- which is the whole
 * of what the extraction buys: `test/components/prompt.test.ts` is the
 * regression suite for it, and a second copy of `boundary()` is how the two come
 * to disagree about where a backspace lands.
 *
 * What is **not** here is anything about a field's shape. These are functions of
 * a string and an offset, so they are testable with neither a terminal nor a
 * tree -- which is the rule the layout engine and the selector engine already
 * keep, and is why word movement could be written for the multiline field and
 * unit-tested before either field had a row in it.
 */

import { graphemes } from '../width/index.js';
import type { Key } from './keys.js';

/**
 * A C0 or C1 control character.
 *
 * `decodeKeys()` names every C0 byte -- as Enter, Tab, Backspace, Escape, or Ctrl
 * with the key that sends it -- so the only one that reaches a field as a character is a C1, which a
 * paste can carry. It draws as nothing or as a command, and neither is something
 * to put in an answer.
 *
 * Not global, deliberately: a global pattern carries `lastIndex` between calls,
 * so the second cluster asked about would be searched from wherever the first
 * stopped.
 */
const CONTROL_CHAR = /^\p{Cc}$/u;

/**
 * A cluster that is nothing but whitespace, which is what a word ends at.
 *
 * `\s+` rather than `\s`, because a cluster may be more than one code point and
 * one of the ones that is matters here: `graphemes()` keeps `\r\n` together, so
 * `^\s$` read a CRLF as a *word* character and word movement walked straight
 * over a line break. A field normalizes its own line endings, so that pair only
 * reaches this from a value a caller handed in -- which is exactly the input a
 * guard like this is for.
 */
const SPACE_CLUSTER = /^\s+$/u;

/** Every run of whitespace, which a one-line field flattens a paste into. */
const PASTED_BREAK = /\s+/gu;

/** A line ending in any of its three spellings. */
const LINE_BREAK = /\r\n|\r|\n/gu;

/** Every control character but a line break and a tab, which a pasted block drops. */
const BLOCK_CONTROL = /[^\P{Cc}\n\t]/gu;

/** What an edit leaves behind: the value, and where the cursor ended up. */
export interface Edit {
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
export function isControlChar(cluster: string): boolean {
  return CONTROL_CHAR.test(cluster);
}

/**
 * Whether a cluster is whitespace, which is what a word and a wrap break end at.
 *
 * @param cluster - One grapheme cluster.
 * @returns Whether it is.
 */
export function isSpaceCluster(cluster: string): boolean {
  return SPACE_CLUSTER.test(cluster);
}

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
export function boundary(value: string, at: number, direction: -1 | 1): number {
  let offset = 0;
  let previous = 0;

  for (const cluster of graphemes(value)) {
    offset += cluster.length;

    if (direction === 1) {
      if (offset > at) {
        return offset;
      }
    } else if (offset >= at) {
      return previous;
    }

    previous = offset;
  }

  return direction === 1 ? value.length : previous;
}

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
export function snap(value: string, at: number): number {
  const start = at > 0 ? value.lastIndexOf('\n', at - 1) + 1 : 0;
  const feed = at < value.length ? value.indexOf('\n', at) : -1;
  const end = feed === -1 ? value.length : feed + 1;
  let offset = start;

  for (const cluster of graphemes(
    start === 0 && end === value.length ? value : value.slice(start, end)
  )) {
    if (offset >= at) {
      return offset;
    }
    offset += cluster.length;
  }

  return Math.min(offset, value.length);
}

/**
 * Types text in at the cursor, which is what a key and a paste both are.
 *
 * @param value - What has been typed.
 * @param cursor - Where the caret is.
 * @param input - What to insert.
 * @returns The value and the cursor after it.
 */
export function insertAt(value: string, cursor: number, input: string): Edit {
  if (input === '') {
    return { cursor, value };
  }

  const next = value.slice(0, cursor) + input + value.slice(cursor);
  return { cursor: snap(next, cursor + input.length), value: next };
}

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
export function deleteRange(value: string, from: number, to: number): Edit {
  const start = Math.max(0, Math.min(from, to));
  const end = Math.min(value.length, Math.max(from, to));
  if (start >= end) {
    return { cursor: start, value };
  }
  const next = value.slice(0, start) + value.slice(end);
  return { cursor: snap(next, start), value: next };
}

/**
 * Takes the cluster before the cursor out, which is backspace.
 *
 * @param value - What has been typed.
 * @param cursor - Where the caret is.
 * @returns The value and the cursor after it.
 */
export function deleteBefore(value: string, cursor: number): Edit {
  return deleteRange(value, boundary(value, cursor, -1), cursor);
}

/**
 * Takes the cluster after the cursor out, which is the delete key.
 *
 * @param value - What has been typed.
 * @param cursor - Where the caret is.
 * @returns The value and the cursor after it, which does not move unless the
 *   two clusters either side of what went turned out to be one.
 */
export function deleteAfter(value: string, cursor: number): Edit {
  return deleteRange(value, cursor, boundary(value, cursor, 1));
}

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
export function wordBefore(value: string, at: number): number {
  const limit = Math.max(0, Math.min(at, value.length));
  /** The start offset of each cluster that begins before `limit`. */
  const starts: number[] = [];
  /** Whether each of those is whitespace. */
  const blanks: boolean[] = [];
  let offset = 0;

  for (const cluster of graphemes(value)) {
    if (offset >= limit) {
      break;
    }
    starts.push(offset);
    blanks.push(SPACE_CLUSTER.test(cluster));
    offset += cluster.length;
  }

  let i = starts.length;
  while (i > 0 && blanks[i - 1]) {
    i--;
  }
  while (i > 0 && !blanks[i - 1]) {
    i--;
  }

  return starts[i] ?? limit;
}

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
export function wordAfter(value: string, at: number): number {
  const from = Math.max(0, Math.min(at, value.length));
  let offset = 0;
  /** Whether a word has been entered, which is when its end is worth stopping at. */
  let inWord = false;

  for (const cluster of graphemes(value)) {
    const end = offset + cluster.length;

    // a cluster `from` falls inside has already been passed: the cursor is on a
    // boundary by construction, and a value handed in by a caller is the one
    // place it may not be
    if (end > from) {
      if (SPACE_CLUSTER.test(cluster)) {
        if (inWord) {
          return offset;
        }
      } else {
        inWord = true;
      }
    }

    offset = end;
  }

  return value.length;
}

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
export function typedText(k: Key): string | undefined {
  if (k.ctrl || k.meta) {
    return undefined;
  }
  if (k.name !== 'space' && k.name !== k.sequence) {
    return undefined;
  }

  const ch = k.name === 'space' ? ' ' : k.sequence;
  return isControlChar(ch) ? undefined : ch;
}

/** What `editLine()` may be asked to leave out. */
export interface EditLineOptions {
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
 * Whether a key moves or deletes by word, which is what a masked field refuses.
 *
 * Ctrl-W, Ctrl-K, Alt-B, Alt-F and Alt-D, and Backspace, Delete, Left and Right
 * held with Ctrl or Alt. Ctrl-K reveals no boundary itself, and is in the set
 * because the decision names it with the word keys: a masked field's keys are the
 * plain ones and Ctrl-U, and nothing else. Written once, beside the table it describes, so that
 * the keys a masked field claims and does nothing with cannot come apart from
 * the keys the table gives a word to.
 */
function isWordKey(k: Key): boolean {
  if (k.name === 'backspace' || k.name === 'delete' || k.name === 'left' || k.name === 'right') {
    return k.ctrl || k.meta;
  }
  return (
    (k.ctrl && (k.name === 'w' || k.name === 'k')) ||
    (k.meta && (k.name === 'd' || k.name === 'b' || k.name === 'f'))
  );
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
export function editLine(k: Key, edit: Edit, options: EditLineOptions = {}): Edit | undefined {
  const { cursor, value } = edit;
  const word = k.ctrl || k.meta;

  if (options.words === false && isWordKey(k)) {
    return { cursor, value };
  }
  if (k.name === 'backspace') {
    return word
      ? deleteRange(value, wordBefore(value, cursor), cursor)
      : deleteBefore(value, cursor);
  }
  if (k.name === 'delete') {
    return word ? deleteRange(value, cursor, wordAfter(value, cursor)) : deleteAfter(value, cursor);
  }
  if (k.ctrl && k.name === 'w') {
    return deleteRange(value, wordBefore(value, cursor), cursor);
  }
  if (k.meta && k.name === 'd') {
    return deleteRange(value, cursor, wordAfter(value, cursor));
  }
  if (k.name === 'left' || (k.meta && k.name === 'b')) {
    return { cursor: word ? wordBefore(value, cursor) : boundary(value, cursor, -1), value };
  }
  if (k.name === 'right' || (k.meta && k.name === 'f')) {
    return { cursor: word ? wordAfter(value, cursor) : boundary(value, cursor, 1), value };
  }
  if (k.name === 'home' || (k.ctrl && k.name === 'a')) {
    return { cursor: 0, value };
  }
  if (k.name === 'end' || (k.ctrl && k.name === 'e')) {
    return { cursor: value.length, value };
  }
  if (k.ctrl && k.name === 'u') {
    return deleteRange(value, 0, cursor);
  }
  if (k.ctrl && k.name === 'k') {
    return deleteRange(value, cursor, value.length);
  }
  return undefined;
}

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
export function pastedLine(block: string): string {
  return [...graphemes(block.replaceAll(PASTED_BREAK, ' '))]
    .filter((cluster) => !isControlChar(cluster))
    .join('');
}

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
export function pastedBlock(block: string): string {
  return block.replaceAll(LINE_BREAK, '\n').replaceAll(BLOCK_CONTROL, '');
}
