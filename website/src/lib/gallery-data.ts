import { GALLERY, RECORDINGS_DIR } from './gallery.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What a recording says of itself, read off the file.
 *
 * Read here rather than written into `gallery.ts`, so the size a player is given
 * is the size the recording was made at and there is no second number to keep in
 * step with it. A build that reads a file outside `src/` says so in `turbo.json`'s
 * `inputs`, and `public/**` is there already.
 */
export interface Recording {
  /** The terminal's width, in columns. */
  readonly columns: number;
  /** How long it plays, in seconds. */
  readonly duration: number;
  /**
   * The second whose screen the player shows until it is played: where the script
   * called `rec.poster()`, which is a `poster` marker in the file (SIG-846).
   */
  readonly poster: number;
  /** The terminal's height, in rows. */
  readonly rows: number;
}

/** The label of the marker that names a recording's poster, which is `POSTER` in the recorder's `cast.ts`. */
export const POSTER_LABEL = 'poster';

/** Where the committed recordings are. The website's working directory is `website/`. */
export const RECORDINGS_PATH = join(process.cwd(), 'public', RECORDINGS_DIR);

/**
 * Reads a recording's header, its length and where its poster is.
 *
 * @param text - The `.cast` file's text.
 * @returns What it says of itself.
 * @throws When it is not asciicast v2, or its script marked no poster.
 */
export function readRecording(text: string): Recording {
  const lines = text.split('\n').filter((line) => line !== '');
  const header = JSON.parse(lines[0] ?? '') as {
    height?: number;
    version?: number;
    width?: number;
  };
  if (
    header.version !== 2 ||
    typeof header.width !== 'number' ||
    typeof header.height !== 'number'
  ) {
    throw new Error('Not an asciicast v2 recording');
  }
  const last = JSON.parse(lines.at(-1) ?? '[]') as unknown[];
  // the marker the script's `rec.poster()` wrote, so the frame is the one the script marked
  // and not a second somebody wrote down beside it
  const poster = lines
    .slice(1)
    .map((line) => JSON.parse(line) as unknown[])
    .find((event) => event[1] === 'm' && event[2] === POSTER_LABEL);
  if (poster === undefined || typeof poster[0] !== 'number') {
    throw new Error('The recording has no poster marker: call rec.poster() in its script');
  }

  const duration = Number(last[0]) || 0;
  // The player draws a poster from the events strictly *before* its time, and a script marks
  // the screen at the instant output was written, so the poster is a millisecond on: the
  // output that landed in the marker's own slice is on the screen it marks. Held inside the
  // recording, since a marker at its very end has nothing after it to leave out.
  const posterTime = Math.min(Math.round(poster[0] * 1000) + 1, Math.round(duration * 1000)) / 1000;

  return { columns: header.width, duration, poster: posterTime, rows: header.height };
}

/**
 * Every recording the gallery lists, by the example it is of.
 *
 * @returns Each example's recording.
 */
export function recordings(): ReadonlyMap<string, Recording> {
  return new Map(
    GALLERY.map(({ slug }) => [
      slug,
      readRecording(readFileSync(join(RECORDINGS_PATH, `${slug}.cast`), 'utf-8')),
    ])
  );
}
