/**
 * The asciicast v2 format, written.
 *
 * A recording is a header line and then one JSON array per event, `[seconds,
 * "o", text]` (or `[seconds, "m", label]` for a marker) -- the format `asciinema-player` plays, and a text one, so a
 * reviewer reads a change to a recording in the diff. Nothing here reads a
 * clock: every time in a recording is one the recorder was given, which is the
 * whole of what makes the file the same bytes on every run.
 *
 * The header carries no `timestamp`, no `env` and no `command`. Each is optional
 * in the format, each names the machine that made the recording or when, and a
 * committed file that changes whenever somebody regenerates it is a file that
 * cannot be checked for being out of date.
 */

/**
 * One event: when it happened, in milliseconds from the start, and what it says.
 *
 * An output event (`o`, which is the default) is what the app wrote. A marker
 * (`m`) writes nothing: it is a named instant, and the text is its label.
 */
export interface CastEvent {
  readonly at: number;
  readonly kind?: 'm' | 'o';
  readonly text: string;
}

/** The label of the marker that says which frame the website shows before a recording plays. */
export const POSTER = 'poster';

/** What a recording says of itself. */
export interface CastHeader {
  readonly columns: number;
  readonly rows: number;
  readonly title: string;
}

/**
 * Every character a reader cannot see, or a diff cannot show: the format
 * characters, the line and paragraph separators, every space but the ordinary
 * one, the default-ignorable code points and the blank braille cell, which the formatter turns into the character if it is
 * written as an escape inside a regular expression, so it is built.
 *
 * The control characters need no entry, since `JSON.stringify()` writes each of
 * them as an escape already -- which is what keeps the terminal's own `ESC` out
 * of the file. These it leaves as they are, and `packages/sigil/test/sources.test.ts`
 * refuses a committed file that holds one, so they are written as escapes here
 * the way the source writes them.
 */
const INVISIBLE = new RegExp(
  `[\\p{Cf}\\p{Zl}\\p{Zp}\\p{Zs}\\p{Default_Ignorable_Code_Point}${String.fromCharCode(0x2800)}\\u0080-\\u009f]`,
  'gu'
);

/** `JSON.stringify()`, with everything in `INVISIBLE` but the ordinary space escaped. */
function json(value: unknown): string {
  return JSON.stringify(value).replaceAll(INVISIBLE, (char) => {
    if (char === ' ') {
      return char;
    }
    const code = char.codePointAt(0) ?? 0;
    return code > 0xffff
      ? `\\u${(0xd800 + ((code - 0x10000) >> 10)).toString(16)}\\u${(0xdc00 + ((code - 0x10000) & 0x3ff)).toString(16)}`
      : `\\u${code.toString(16).padStart(4, '0')}`;
  });
}

/** Seconds, to the millisecond, as a number JSON writes without an exponent. */
function seconds(ms: number): number {
  return Number((ms / 1000).toFixed(3));
}

/**
 * The cast: a header and the events, a line each, ending in a newline.
 *
 * @param header - The size and the title.
 * @param events - In order of time.
 * @returns The file's text.
 */
export function writeCast(header: CastHeader, events: readonly CastEvent[]): string {
  const lines = [
    json({ version: 2, width: header.columns, height: header.rows, title: header.title }),
    ...events.map((event) => json([seconds(event.at), event.kind ?? 'o', event.text])),
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * The cast read back: what a test asks of a committed file.
 *
 * @param text - The file's text.
 * @returns Its header and its events, as written.
 */
export function readCast(text: string): {
  events: [number, string, string][];
  header: { height: number; title?: string; version: number; width: number };
} {
  const [first = '', ...rest] = text.split('\n').filter((line) => line !== '');
  return {
    events: rest.map((line) => JSON.parse(line) as [number, string, string]),
    header: JSON.parse(first) as { height: number; title?: string; version: number; width: number },
  };
}
