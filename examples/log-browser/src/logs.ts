/**
 * Log lines: what one is, how a level is read off one, which ones a view lets
 * through, and where a file's lines come from.
 *
 * Pure functions, so the rules are tested without a screen. What is done with the
 * lines is the pager's: it holds them, follows them, searches them with `/` and
 * filters them with `&`, and draws each in the role `levelOf()` names.
 */

import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { basename } from 'node:path';

/** The four levels, least urgent first. */
export const LEVELS = ['debug', 'info', 'warn', 'error'] as const;

export type Level = (typeof LEVELS)[number];

/**
 * One line of a log, as a feed hands it over.
 *
 * Only `text` goes on: the pager holds strings, and reads a line's level and pod
 * back out of them with `levelOf()` and `sourceOf()`. The rest is the feed's own
 * record of what it made, which a test reads.
 */
export interface LogLine {
  /** Unique and increasing: the order lines arrived in. */
  readonly id: number;
  readonly level: Level;
  /** The pod that wrote it, or `''` for a line read from a file. */
  readonly source: string;
  /** The whole line, as it is shown and searched. */
  readonly text: string;
}

/**
 * The level a line was written at, read from the first word that names one --
 * `ERROR`, `[warn]`, `level=debug`, `W1110` is not one. A line that names none is
 * `info`, which is what an unlabelled line in a log almost always is.
 */
export function levelOf(text: string): Level {
  const word =
    /\b(fatal|panic|crit(?:ical)?|err(?:or)?|warn(?:ing)?|info|notice|debug|trace)\b/i.exec(
      text
    )?.[1];
  switch (word?.toLowerCase().slice(0, 4)) {
    case 'fata':
    case 'pani':
    case 'crit':
    case 'err':
    case 'erro': {
      return 'error';
    }
    case 'warn': {
      return 'warn';
    }
    case 'debu':
    case 'trac': {
      return 'debug';
    }
    default: {
      return 'info';
    }
  }
}

/**
 * The pod a simulated line names, or `''` for a line that is not in the cluster's
 * shape -- which is every line read from a file.
 *
 * The pager holds text and nothing else, so what the view filters by has to be read
 * back out of the text: the word after the level, in the format `cluster.ts`
 * writes. A shape that strict is the point. A file's `2026-11-10T09:00:00Z INFO
 * starting` also has a word after its level, and it is not a pod.
 */
export function sourceOf(text: string): string {
  return /^\d\d:\d\d:\d\d\.\d{3} (?:DEBUG|INFO |WARN |ERROR) (\S+) /.exec(text)?.[1] ?? '';
}

/**
 * What the view lets through, for the pager's `accept`: a least level and a pod.
 * `undefined` where it lets everything through, which is the answer that costs
 * the pager nothing -- no list of shown lines to keep.
 *
 * @param level - The least urgent level shown.
 * @param source - One pod's lines, or every pod's.
 */
export function acceptLine(
  level: Level,
  source: string | undefined
): ((text: string) => boolean) | undefined {
  const least = LEVELS.indexOf(level);
  if (least === 0 && source === undefined) {
    return undefined;
  }
  return (text) =>
    LEVELS.indexOf(levelOf(text)) >= least && (source === undefined || sourceOf(text) === source);
}

/** Where the file's text comes from: whatever arrived since the last read. */
export interface LogFeed {
  /** What the log's title calls it: the file's own name. */
  readonly name: string;
  /** Where it is read from, for the header. */
  readonly path: string;
  /**
   * The text that arrived since the last call, as the pager's `write()` takes it: it
   * may end in the middle of a line, which the pager draws as far as it got.
   */
  read(): string;
}

/**
 * A feed over a file on disk: everything in it on the first read, and whatever
 * was appended on each read after, which is `tail -f`.
 *
 * It hands over text and not lines. A writer caught half way through a line is
 * handed over as far as it got, and the pager draws the part and completes it on
 * the next read -- which is what the feed used to hold the half line back for.
 * A file that got shorter was truncated or replaced, and is read again from the
 * top, which is what a rotated log looks like from here: a line that was still
 * open is ended first, so the new file's first line does not continue it. Bytes
 * are decoded as a stream, so a character cut between two reads arrives whole.
 *
 * @param path - The file.
 */
export function fileFeed(path: string): LogFeed {
  let offset = 0;
  let open = false;
  let decoder = new TextDecoder();
  const chunk = Buffer.alloc(64 * 1024);

  return {
    name: basename(path),
    path,
    read() {
      const fd = openSync(path, 'r');
      try {
        const size = fstatSync(fd).size;
        let text = '';
        if (size < offset) {
          offset = 0;
          decoder = new TextDecoder();
          text = open ? '\n' : '';
          open = false;
        }
        while (offset < size) {
          const n = readSync(fd, chunk, 0, chunk.length, offset);
          if (n === 0) {
            break;
          }
          offset += n;
          text += decoder.decode(chunk.subarray(0, n), { stream: true });
        }
        if (text !== '') {
          // the pager does not count a `\r` at the end as text, so neither does this
          open = !/\n\r?$/.test(text);
        }
        return text;
      } finally {
        closeSync(fd);
      }
    },
  };
}
