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
  /** The terminal's height, in rows. */
  readonly rows: number;
}

/** Where the committed recordings are. The website's working directory is `website/`. */
export const RECORDINGS_PATH = join(process.cwd(), 'public', RECORDINGS_DIR);

/**
 * Reads a recording's header and its length.
 *
 * @param text - The `.cast` file's text.
 * @returns What it says of itself.
 * @throws When it is not asciicast v2.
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

  return { columns: header.width, duration: Number(last[0]) || 0, rows: header.height };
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
