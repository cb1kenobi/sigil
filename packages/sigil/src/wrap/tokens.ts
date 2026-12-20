import { matcher } from '../ansi/strip.js';
import { graphemes, graphemeWidth } from '../width/index.js';

/**
 * One piece of styled text that nothing is allowed to break inside.
 *
 * There are two kinds and they are handled in opposite ways. A `sequence`
 * occupies no columns and must survive verbatim or in a form the state tracker
 * rebuilds. A `cluster` is one thing a terminal draws, of a known width, and is
 * the smallest thing a line can be broken between.
 */
export interface Token {
  text: string;
  type: 'cluster' | 'sequence';
  width: number;
}

/**
 * Splits styled text into the pieces a wrapper may reorder and the pieces it may
 * not touch.
 *
 * This is what neither `graphemes()` nor `strip()` can do on its own.
 * Segmenting the raw text would make `[`, `3`, `1`, and `m` into characters to
 * be counted and wrapped; stripping first would lose the styling the output is
 * supposed to keep. So the sequences are found first and everything between them
 * is segmented.
 *
 * @param text - The text to split.
 * @returns The tokens, in order.
 */
export function tokenize(text: string): Token[] {
  return tokenizeRange(text, 0, text.length, matcher());
}

/**
 * Splits part of a text into tokens, finding the sequences the way the whole of
 * it would have.
 *
 * What the wrapper asks for a word it has to break: the word is a stretch of the
 * line between two tokens, and its tokens have to be the ones the line has, so
 * the sequences are found by a matcher that starts at the word and reads the
 * line past it. Reading the word on its own would end a sequence at the word's
 * edge, where the line ended it somewhere else.
 *
 * @param text - The text the range is part of.
 * @param from - Where the range starts, which is the start of a token.
 * @param to - Where it ends, which is the end of one.
 * @param sequences - A matcher from `matcher()`, which is left at the end of what
 *   it read.
 * @returns The tokens of `text.slice(from, to)`, in order.
 */
export function tokenizeRange(text: string, from: number, to: number, sequences: RegExp): Token[] {
  const tokens: Token[] = [];
  let index = from;
  sequences.lastIndex = from;

  for (let match = sequences.exec(text); match !== null; match = sequences.exec(text)) {
    // a zero-length match would not advance, and the matcher cannot produce
    // one -- every alternative requires an introducer -- but a guard here is
    // cheaper than an infinite loop if that ever stops being true
    if (match[0] === '') {
      sequences.lastIndex = match.index + 1;
      continue;
    }
    if (match.index >= to) {
      break;
    }

    if (match.index > index) {
      pushClusters(tokens, text.slice(index, match.index));
    }

    tokens.push({ text: match[0], type: 'sequence', width: 0 });
    index = match.index + match[0].length;
  }

  if (index < to) {
    pushClusters(tokens, text.slice(index, to));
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
