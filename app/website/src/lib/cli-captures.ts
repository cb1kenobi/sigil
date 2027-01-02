import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the examples on the command pages printed when they were run, which
 * `scripts/lib/cli-capture.ts` writes to `src/transcripts/cli/`, and the words that introduce
 * each command, `src/content/cli/<command>.md`.
 */

/** One example that was run. */
export interface CliRun {
  readonly command: string;
  /** The directory the title bar names. */
  readonly cwd: string;
  /** What it printed, with its escape sequences. */
  readonly output: string;
}

/** One command's capture file. */
export interface CliCapture {
  readonly columns: number;
  readonly runs: readonly CliRun[];
}

/** A file's text, or nothing where there is no such file. */
function readOptional(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf-8').replaceAll('\r\n', '\n');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return undefined;
    }
    throw err;
  }
}

/**
 * A command's captured examples.
 *
 * @param slug - The command's page.
 * @returns The runs, and none for a command whose examples print nothing to show.
 */
export function cliRuns(slug: string): readonly CliRun[] {
  const text = readOptional(join(process.cwd(), 'src', 'transcripts', 'cli', `${slug}.json`));
  return text === undefined ? [] : (JSON.parse(text) as CliCapture).runs;
}

/**
 * What a command is for, in a few paragraphs.
 *
 * @param slug - The command's page.
 * @returns The markdown, or nothing for the index.
 */
export function cliOverview(slug: string): string | undefined {
  return readOptional(join(process.cwd(), 'src', 'content', 'cli', `${slug}.md`))?.trim();
}
