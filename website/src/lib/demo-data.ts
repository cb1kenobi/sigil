import { viewRows } from './component-data.ts';
import {
  demoName,
  demoRepoPath,
  FOLDERS,
  type DemoHeader,
  needsTerminal,
  parseHeader,
} from './demos.ts';
import { readRecording, type Recording } from './gallery-data.ts';
import type { Row } from './terminal-rows.ts';
import { strip } from '@ttylabs/sigil/ansi';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the Examples pages read off disk: each demo's file and what it printed
 * when it was run.
 *
 * The file is read from `../demos/` -- the way the guides are read from
 * `../packages/sigil/docs/`, and listed in this package's `turbo.json` for the
 * same reason -- so the source on a page is the file, and the words on it are
 * the file's own header. What it printed is `src/transcripts/demos/`, written by
 * `scripts/capture-transcripts.ts` from running the demos, committed for the
 * reason `src/reference/` is, and held to the demos by `test/demo-captures.test.ts`.
 */

/** What one demo printed, as `scripts/lib/demo-capture.ts` kept it. */
export interface DemoCapture {
  /** Its exit code: not `0` for a demo that refuses a pipe. */
  readonly code: number;
  /** The screen its stdout left, one line per row, with its escape sequences. */
  readonly screen: string;
  /** The same for stderr, when it wrote any. */
  readonly stderr?: string;
  /**
   * For a demo that needs a terminal: the screen its recording is posted on, which is what its
   * card draws in place of the line it prints to say it cannot run.
   */
  readonly poster?: string;
}

/** One demo, as a page and a card show it. */
export interface Demo extends DemoHeader {
  /** Its directory under `demos/`. */
  readonly folder: string;
  /** Its file's name without the extension: `04-prompts`. */
  readonly name: string;
  /** The file's text. */
  readonly source: string;
}

/** Where `demos/` is. The website's working directory is `website/`. */
export const DEMOS_DIR = join(process.cwd(), '..', 'demos');

/** Where what the demos printed is kept. */
export const CAPTURES_DIR = join(process.cwd(), 'src', 'transcripts', 'demos');

/** Where the recordings of the demos that need a terminal are served from, under `public/`. */
export const SESSIONS_DIR = '/demo-sessions';

/** The directories under `demos/` that hold what a demo loads from disk and are not demos. */
const NOT_DEMOS = new Set(['commands', 'greeter']);

/**
 * Every demo of a folder, in file order.
 *
 * @param folder - A directory under `demos/`.
 * @returns The demos, with their headers read.
 */
function readFolder(folder: string): Demo[] {
  return readdirSync(join(DEMOS_DIR, folder), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => entry.name)
    .toSorted()
    .map((file) => {
      const source = readFileSync(join(DEMOS_DIR, folder, file), 'utf-8').replaceAll('\r\n', '\n');
      try {
        return { ...parseHeader(source), folder, name: demoName(file), source };
      } catch (error) {
        throw new Error(`${demoRepoPath(folder, demoName(file))}: ${(error as Error).message}`, {
          cause: error,
        });
      }
    });
}

let all: readonly Demo[] | undefined;

/**
 * Every demo, folder by folder in the gallery's order.
 *
 * A folder the gallery has no section for is read too, last, so that
 * `test/demos.test.ts` is what says so and a page is never silently short.
 *
 * @returns The demos.
 */
export function demos(): readonly Demo[] {
  if (all === undefined) {
    const known = FOLDERS.map((folder) => folder.slug);
    const found = readdirSync(DEMOS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
      .map((entry) => entry.name)
      .filter((name) => !NOT_DEMOS.has(name));
    all = [...known, ...found.filter((name) => !known.includes(name)).toSorted()]
      .filter((folder) => found.includes(folder))
      .flatMap(readFolder);
  }
  return all;
}

/**
 * One demo.
 *
 * @param folder - Its directory.
 * @param name - Its file's name, without the extension.
 * @returns It, or nothing where there is no such demo.
 */
export function demoEntry(folder: string, name: string): Demo | undefined {
  return demos().find((demo) => demo.folder === folder && demo.name === name);
}

/** The demos of one folder. */
export function demosIn(folder: string): readonly Demo[] {
  return demos().filter((demo) => demo.folder === folder);
}

/**
 * What a demo printed.
 *
 * @param demo - Which demo.
 * @returns Its capture.
 * @throws When there is none, with the command that writes it.
 */
export function demoCapture(demo: Pick<Demo, 'folder' | 'name'>): DemoCapture {
  const file = join(CAPTURES_DIR, demo.folder, `${demo.name}.json`);
  try {
    return JSON.parse(readFileSync(file, 'utf-8')) as DemoCapture;
  } catch {
    throw new Error(
      `no capture for ${demoRepoPath(demo.folder, demo.name)}: run \`node scripts/capture-transcripts.ts\``
    );
  }
}

/** Whether a demo has to be played in a terminal, which is what its piped output says. */
export function isInteractive(demo: Pick<Demo, 'folder' | 'name'>): boolean {
  const { screen, stderr } = demoCapture(demo);
  return needsTerminal(strip(`${screen}\n${stderr ?? ''}`));
}

/** Where a demo's recorded session is served from. */
export function sessionHref(demo: Pick<Demo, 'folder' | 'name'>): string {
  return `${SESSIONS_DIR}/${demo.folder}/${demo.name}.cast`;
}

/** Whether a demo has a recording committed. */
export function hasSession(demo: Pick<Demo, 'folder' | 'name'>): boolean {
  return existsSync(join(process.cwd(), 'public', sessionHref(demo)));
}

/**
 * The rows a demo's card previews: the top of what it printed, or of its recording's poster.
 *
 * @param demo - Which demo.
 * @returns The rows.
 */
export function demoPreviewRows(demo: Pick<Demo, 'folder' | 'name'>): Row[] {
  const { poster, screen, stderr } = demoCapture(demo);
  return viewRows({ columns: 80, output: poster ?? (screen || stderr || '') }, { trimTop: true });
}

/**
 * What a demo's recording says of itself, for the player: its size and where its poster is.
 *
 * @param demo - Which demo.
 * @returns The recording, or nothing for a demo that has none.
 */
export function demoSession(demo: Pick<Demo, 'folder' | 'name'>): Recording | undefined {
  const file = join(process.cwd(), 'public', sessionHref(demo));
  return existsSync(file) ? readRecording(readFileSync(file, 'utf-8')) : undefined;
}
