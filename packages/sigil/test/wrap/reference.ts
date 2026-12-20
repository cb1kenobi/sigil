// The wrapper and the truncater as they were before SIG-1336 made them read the text where it
// lies instead of through a token per character, kept whole: the equivalence tests ask the
// current ones for exactly what these give, over a corpus, and a fast path that disagrees
// with them anywhere is a defect in it. Nothing outside the tests reads this file.
import { matcher } from '../../src/ansi/strip.js';
import { graphemes, graphemeWidth, stringWidth } from '../../src/width/index.js';
import {
  ASCII_ELLIPSIS,
  cutAt,
  ELLIPSIS,
  isBreakSpace,
  type TruncateMode,
  type TruncateOptions,
  type WrapOptions,
} from '../../src/wrap/index.js';
import { createSgrState, isSgr, type SgrState } from '../../src/wrap/sgr-state.js';

export interface Token {
  text: string;
  type: 'cluster' | 'sequence';
  width: number;
}

const terminalWidth = (): number => 80;
void ASCII_ELLIPSIS;
void ELLIPSIS;

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const sequences = matcher();
  let index = 0;

  for (const match of text.matchAll(sequences)) {
    // a zero-length match would not advance, and the matcher cannot produce
    // one -- every alternative requires an introducer -- but a guard here is
    // cheaper than an infinite loop if that ever stops being true
    if (match[0] === '') {
      continue;
    }

    if (match.index > index) {
      pushClusters(tokens, text.slice(index, match.index));
    }

    tokens.push({ text: match[0], type: 'sequence', width: 0 });
    index = match.index + match[0].length;
  }

  if (index < text.length) {
    pushClusters(tokens, text.slice(index));
  }

  return tokens;
}

/**
 * Segments a run of text with no sequences in it.
 *
 * @param tokens - The list to append to.
 * @param text - The run to segment.
 */
function pushClusters(tokens: Token[], text: string): void {
  for (const cluster of graphemes(text)) {
    tokens.push({ text: cluster, type: 'cluster', width: graphemeWidth(cluster) });
  }
}

/**
 * The rows `wrap()` joins, optionally with where each one ended.
 *
 * @param text - The text to wrap.
 * @param opts - The width to wrap at, or the options.
 * @param ends - Where to record each row's end, when a caller wants them.
 * @returns The rows, indentation included.
 */
export function layout(text: string, opts: WrapOptions | number, ends?: number[]): string[] {
  const settings = typeof opts === 'number' ? { width: opts } : opts;
  const { continued = false, hard = true, hangingIndent = 0, indent = 0 } = settings;

  const first = prefix(indent);
  const rest = first + prefix(hangingIndent);
  const limit = settings.width ?? terminalWidth();

  // `NaN` fails every comparison below, so it walked straight through: the room
  // came out as `NaN`, no word ever fit beside another, and none was ever too
  // long to break -- one word a line, at no width at all. A width that is not a
  // number is not a width, and nor is one that holds nothing, so both are
  // answered the way `truncate()` answers them
  if (!(limit > 0)) {
    ends?.push(text.length);
    return [''];
  }

  // an indent as wide as the width leaves nowhere to put the text, and one
  // column is the least that can hold anything
  const firstRoom = Math.max(limit - stringWidth(first), 1);
  const restRoom = Math.max(limit - stringWidth(rest), 1);

  // the styling carries across the newlines already in the text, so one state
  // walks the whole thing rather than one per line
  const state = createSgrState();
  const lines: string[] = [];

  // the lines are what `split(/\r?\n/)` would give, found by hand so that each
  // one's offset is known: a `\r` is half of a line break only in front of `\n`
  for (let base = 0; ;) {
    // only the first of them is where the text was cut, and it is where the room
    // and the indentation of a row after the first apply
    const resumed = continued && lines.length === 0;
    const newline = text.indexOf('\n', base);
    const stop = newline === -1 ? text.length : newline;
    const lineEnd = newline !== -1 && stop > base && text[stop - 1] === '\r' ? stop - 1 : stop;

    wrapLine(
      tokenize(text.slice(base, lineEnd)),
      lines.length === 0 && !continued ? firstRoom : restRoom,
      restRoom,
      hard,
      state,
      lines,
      ends && { base, ends, next: newline === -1 ? text.length : newline + 1 },
      !resumed
    );

    if (newline === -1) {
      break;
    }
    base = newline + 1;
  }

  return lines.map((line, index) =>
    line === '' ? '' : (index === 0 && !continued ? first : rest) + line
  );
}
/**
 * Wraps one line of the input into one or more output lines.
 *
 * A sequence takes effect on the state when it is committed to a line rather
 * than when it is read, which is what keeps a break honest. Reading ahead and
 * applying as it went would mean closing a line with the styling from further
 * along it: a word carrying `ESC[39m` would have turned the foreground off
 * before the line that still has it open got to close it.
 *
 * @param tokens - The line's tokens.
 * @param first - The room on the first output line.
 * @param rest - The room on the lines after it.
 * @param hard - Whether to break a word too long for a line.
 * @param state - The styling in effect, carried in and out.
 * @param lines - The output lines to append to.
 * @param marks - Where the line sits in the text and where to record each row's
 *   end, for a caller that wants them: `base` is the offset of its first
 *   character, `next` the offset where the line after it begins, and `ends`
 *   the list to append to.
 * @param atStart - Whether the line starts a paragraph, so that its leading
 *   blanks are indentation.
 */
function wrapLine(
  tokens: Token[],
  first: number,
  rest: number,
  hard: boolean,
  state: SgrState,
  lines: string[],
  marks: { base: number; ends: number[]; next: number } | undefined,
  atStart: boolean
): void {
  let room = first;
  let used = 0;
  let content = '';
  // whether the output line being built is also the start of the input line.
  // Leading spaces there are the text's own indentation and are kept; the same
  // spaces after a break are what the break left behind, and are dropped.
  let atLineStart = atStart;
  // captured when the line takes its first token, because that is when the
  // styling it has to reopen is known. A line with no content opens nothing and
  // closes nothing.
  let opened = '';
  let started = false;

  // read but not committed: the spaces between two words, and any sequences
  // among them. A break here drops the spaces; an SGR sequence is dropped from
  // the output too, because opening the next line from the state is what puts
  // it back. Anything else travels with the word -- see `dropPending()`.
  let pending: Token[] = [];
  let pendingWidth = 0;

  // the word being read. Sequences inside it travel with it, so a word that
  // moves to the next line takes its own styling along.
  let word: Token[] = [];
  let wordWidth = 0;
  // the offset of the token being read, and of the word's first cluster: where
  // the next row starts when the word moves down, and the base of the walk
  // through it when it is broken
  let at = marks?.base ?? 0;
  let wordAt = at;

  /** Writes tokens to the current line, and lets their styling take effect. */
  const emit = (list: Token[]) => {
    for (const token of list) {
      if (!started) {
        opened = state.open();
        started = true;
      }
      content += token.text;
      used += token.width;
      if (token.type === 'sequence') {
        state.apply(token.text);
      }
    }
  };

  /**
   * Ends the current line, closing whatever it left open.
   *
   * @param next - The offset where the line after it begins.
   */
  const endLine = (next: number) => {
    marks?.ends.push(next);
    lines.push(started ? opened + content + state.close() : '');
    content = '';
    opened = '';
    started = false;
    used = 0;
    room = rest;
    atLineStart = false;
  };

  /**
   * Throws away the pending run, keeping the effect of the sequences in it: the
   * text they styled is not being written here, but they still happened.
   *
   * A sequence the state does not model is handed back instead of dropped.
   * Nothing puts one back the way `open()` puts an attribute back -- a
   * hyperlink passes through untouched, and untouched only happens when it is
   * written out -- so deleting it deletes what it said: an OSC 8 open in the gap
   * before a word that wrapped took the link away, and the close after one left
   * every later line, and anything concatenated onto the result, inside the
   * hyperlink.
   *
   * @returns The sequences that have to be written on the next line.
   */
  const dropPending = (): Token[] => {
    const carried: Token[] = [];

    for (const token of pending) {
      if (token.type !== 'sequence') {
        continue;
      }
      if (isSgr(token.text)) {
        state.apply(token.text);
      } else {
        carried.push(token);
      }
    }

    pending = [];
    pendingWidth = 0;
    return carried;
  };

  /** Writes a word too long for one line, breaking between clusters. */
  const emitBroken = () => {
    let here = wordAt;

    for (const token of word) {
      if (used > 0 && used + token.width > room) {
        endLine(here);
      }
      emit([token]);
      here += token.text.length;
    }
  };

  /** The columns the word's first cluster takes, which is the least of it a line can hold. */
  const firstWidth = (): number => word.find((token) => token.type === 'cluster')?.width ?? 0;

  const placeWord = () => {
    if (word.length === 0) {
      return;
    }

    if (used + pendingWidth + wordWidth <= room) {
      emit(pending);
      emit(word);
    } else if (used > 0) {
      // there is something to break away from, so the word moves down whole.
      // What the gap carried that the state cannot reopen goes down with it,
      // in front of the word it applies to
      endLine(wordAt);
      emit(dropPending());
      if (hard && wordWidth > room) {
        emitBroken();
      } else {
        emit(word);
      }
    } else if (atLineStart && hard && pendingWidth > 0 && pendingWidth + firstWidth() <= room) {
      // the spaces in front of the first word of the input line are the text's
      // own indentation, so they are kept even though the word does not fit
      // beside them -- as long as some of it does. Indentation that leaves no
      // room for the word's first cluster is dropped instead, by the branch
      // below: written out, it was a line of nothing but spaces, wider than the
      // width and ended at once by the break that followed it. A word that may
      // not be broken is the unit that has to fit, and the branch above has
      // already found that it does not
      emit(pending);
      pending = [];
      pendingWidth = 0;
      if (hard && used + wordWidth > room) {
        emitBroken();
      } else {
        emit(word);
      }
    } else {
      // already at the start of a line, or at the start of one whose own
      // indentation left no room: no break will help, so the word is either
      // split or allowed to run over. Dropping the indentation keeps the
      // effect of any styling among it, as a break does
      emit(dropPending());
      if (hard && wordWidth > room) {
        emitBroken();
      } else {
        emit(word);
      }
    }

    pending = [];
    pendingWidth = 0;
    word = [];
    wordWidth = 0;
  };

  for (const token of tokens) {
    const here = at;
    at += token.text.length;

    if (token.type === 'sequence') {
      if (word.length === 0) {
        pending.push(token);
      } else {
        word.push(token);
      }
      continue;
    }

    if (isBreakSpace(token.text)) {
      placeWord();
      // a tab counts as one space and is written as one, so that what was
      // measured is what comes out
      pending.push({ text: ' ', type: 'cluster', width: 1 });
      pendingWidth += 1;
      continue;
    }

    if (word.length === 0) {
      wordAt = here;
    }
    word.push(token);
    wordWidth += token.width;
  }

  placeWord();

  // the sequences that came after the last word. They are written as they were
  // and they are not closed: they are how the text ends, and closing them would
  // be inventing something the text never said. Dropping them would be worse --
  // a caller joining wrapped pieces would lose the styling the next piece was
  // meant to inherit.
  const trailing = pending
    .filter((token) => token.type === 'sequence')
    .map((token) => token.text)
    .join('');

  // read before the trailing sequences take effect, because they are written
  // after it: the close is only for what they do not turn off themselves, and a
  // text ending in its own close does not need a second one
  const closing = state.close();
  dropPending();

  marks?.ends.push(marks.next);
  lines.push(
    started || trailing !== '' ? opened + content + (state.active ? closing : '') + trailing : ''
  );
}
/**
 * Reads an indent, which may be a count of spaces or the string to use.
 *
 * @param indent - The count or the string.
 * @returns The prefix.
 */
function prefix(indent: number | string): string {
  return typeof indent === 'number' ? ' '.repeat(Math.max(indent, 0)) : indent;
}
/**
 * Lays the kept head, the marker and the kept tail end to end, over tokens.
 *
 * Over tokens rather than clusters because a cut through an escape sequence is
 * not a cut through text: segmenting the raw string made `[`, `3`, `1` and `m`
 * into one-column characters, so the walk that `stringWidth()` had just measured
 * as SGR-aware cut SGR-unaware, and `truncate('\u001b[31mabcdef', 3, 'clip')`
 * handed back `'\u001b[31'` -- an unterminated CSI, which eats whatever is
 * written after it. A sequence occupies no columns, so every one of them is kept,
 * the dropped run's included: the close at the end of a styled or linked run is
 * what stops its state leaking past the cut, and dropping it is the leak `wrap()`
 * records for a hyperlink. The marker goes where the first hidden cluster was,
 * after the sequences in front of it, so it takes the state of the text it stands
 * for -- the rule the decrypt component's `cutRow()` already follows.
 *
 * @param tokens - The text, tokenized.
 * @param head - Columns kept from the start.
 * @param marker - What marks the cut.
 * @param tail - Columns kept from the end.
 * @returns The cut text.
 */
function cut(tokens: Token[], head: number, marker: string, tail: number): string {
  // where the clusters are, so both walks count clusters and step over the
  // sequences between them
  const clusters: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if ((tokens[i] as Token).type === 'cluster') {
      clusters.push(i);
    }
  }

  // a cluster that would straddle either edge is dropped rather than half drawn
  let headEnd = 0;
  for (let used = 0; headEnd < clusters.length; headEnd++) {
    const w = (tokens[clusters[headEnd] as number] as Token).width;
    if (used + w > head) {
      break;
    }
    used += w;
  }

  let tailStart = clusters.length;
  for (let used = 0; tailStart > headEnd; tailStart--) {
    const w = (tokens[clusters[tailStart - 1] as number] as Token).width;
    if (used + w > tail) {
      break;
    }
    used += w;
  }

  // the caller only cuts text wider than its budget, so at least one cluster is
  // hidden and the marker has somewhere to go; the fallback is for a caller that
  // did not check
  const firstHidden = clusters[headEnd] ?? tokens.length;
  const lastHidden = tailStart > headEnd ? (clusters[tailStart - 1] as number) : -1;
  let out = '';

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as Token;
    if (i === firstHidden) {
      out += marker;
    }
    if (token.type === 'sequence' || i < firstHidden || i > lastHidden) {
      out += token.text;
    }
  }

  return firstHidden === tokens.length ? out + marker : out;
}

export function truncate(
  text: string,
  width: number,
  mode: TruncateMode = 'ellipsis',
  opts: TruncateOptions = {}
): string {
  if (!(width > 0)) {
    return '';
  }
  if (stringWidth(text) <= width) {
    return text;
  }

  const { head, marker, tail } = cutAt(width, mode, opts);

  return cut(tokenize(text), head, marker, tail);
}
