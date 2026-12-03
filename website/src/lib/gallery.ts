/**
 * The examples gallery: which example has a recording, and what the page says
 * of each (SIG-298).
 *
 * Every example in `examples/` is interactive, and an interactive
 * program cannot run on a web page -- so the gallery plays a recording of one.
 * A recording is a scripted session on the testing terminal, committed as
 * asciicast v2 under `public/recordings/`; `packages/cli/test/recordings.test.ts`
 * runs each script again and fails on a recording that is out of date, and
 * `test/gallery.test.ts` holds this list to the directory and the recordings.
 *
 * Here and not discovered from `examples/`, because the order is the page's, and
 * the words are the page's: an example's README is written for somebody who has
 * cloned the repository.
 *
 * Imported by the sitemap and by tests, so it reads no file. What the recording
 * holds -- its size and how long it runs -- is `gallery-data.ts`.
 */

/** Where the gallery is, which is where the header's Examples item goes. */
export const GALLERY_HREF = '/examples';

/** Where the recordings are served from, which is `public/recordings/`. */
export const RECORDINGS_DIR = '/recordings';

/** One example, as the page shows it. */
export interface GalleryEntry {
  /** The directory under `examples/`, which is also the recording's name. */
  readonly slug: string;
  /** What the example is called. */
  readonly title: string;
  /** What it is, in a sentence or two. */
  readonly blurb: string;
  /** What it was written in, which is part of what the example is for. */
  readonly syntax: string;
  /** What the first screen the player shows is: the second at which the recording is worth looking at. */
  readonly poster: number;
}

/** In the order the page lists them: the smallest first, and then by what a reader reaches for. */
export const GALLERY: readonly GalleryEntry[] = [
  {
    slug: 'hello',
    title: 'hello',
    blurb:
      'The smallest full-screen app: three rows to move between and press, and a line that adds them up.',
    syntax: 'JSX and the ui tag',
    poster: 4,
  },
  {
    slug: 'settings',
    title: 'settings',
    blurb:
      'A settings screen and a login form: a radio set, a slider, switches and checkboxes, an error under each field, and a dialog whose Sign in waits until the form is valid.',
    syntax: 'JSX',
    poster: 13,
  },
  {
    slug: 'dashboard',
    title: 'dashboard',
    blurb:
      'A dashboard in the shape of shadcn’s: cards with trends, a chart over 7, 30 or 90 days, and a table that sorts, searches and has a menu on each row, in light and dark.',
    syntax: 'JSX',
    poster: 6,
  },
  {
    slug: 'system-monitor',
    title: 'system-monitor',
    blurb:
      'A btop-shaped monitor: a sparkline per core, memory and network charts, and a process table that refreshes every second under a selection that keeps its row.',
    syntax: 'the ui tag',
    poster: 9,
  },
  {
    slug: 'git-client',
    title: 'git-client',
    blurb:
      'A lazygit-shaped client over real git: files, branches and the log beside a diff, with single hunks staged, a commit written in a dialog and a branch made from it.',
    syntax: 'JSX and the ui tag',
    poster: 9,
  },
  {
    slug: 'log-browser',
    title: 'log-browser',
    blurb:
      'A k9s- and lnav-shaped browser: live tables that keep the cursor on its row, a describe pager, and a log that follows, pauses when you scroll up, and filters.',
    syntax: 'JSX and the ui tag',
    poster: 13,
  },
  {
    slug: 'file-manager',
    title: 'file-manager',
    blurb:
      'A file manager in Miller columns: the directory above, the one you are in and a preview, with text highlighted, Markdown rendered and a picture in half blocks.',
    syntax: 'JSX and the ui tag',
    poster: 9,
  },
  {
    slug: 'editor',
    title: 'editor',
    blurb:
      'A text editor with a Markdown preview drawn beside its source as you type, tabs that mark unsaved work, syntax colour, and a command palette.',
    syntax: 'JSX',
    poster: 8,
  },
  {
    slug: 'disk-usage',
    title: 'disk-usage',
    blurb:
      'A disk space visualizer: a size-sorted tree beside a treemap of the same files, one selection between the two, and a move to the trash that can be taken back.',
    syntax: 'JSX',
    poster: 6,
  },
  {
    slug: 'cloud-shell',
    title: 'cloud-shell',
    blurb:
      'An interactive shell in the shape of gcloud interactive: a completion menu that opens at the word, a help pane that follows the line, and tables for the output.',
    syntax: 'JSX and the ui tag',
    poster: 12,
  },
  {
    slug: 'ts-repl',
    title: 'ts-repl',
    blurb:
      'The Node REPL, but TypeScript, and inline rather than full-screen: the line highlighted as it is typed, a popup of what follows a dot, and a footer that says what the name under the caret is.',
    syntax: 'TypeScript, over the Repl component',
    poster: 8,
  },
  {
    slug: 'chat',
    title: 'chat',
    blurb:
      'A chat in the shape of ChatGPT and Claude: message bubbles that grow as a simulated reply streams in, Markdown with highlighted code, and slash commands that complete from a popup.',
    syntax: 'JSX and the ui tag',
    poster: 7,
  },
];

/** Where a recording is, as the page asks for it. */
export function recordingHref(slug: string): string {
  return `${RECORDINGS_DIR}/${slug}.cast`;
}

/** Where an example is, from the repository's root. */
export function exampleRepoPath(slug: string): string {
  return `examples/${slug}`;
}

/** The command that runs an example from a clone of the repository, once it is built. */
export function startCommand(slug: string): string {
  return `pnpm --filter @ttylabs/example-${slug} start`;
}

/** What the gallery's page says it is, for a search result and a card. */
export const GALLERY_LEDE =
  'Recordings of the examples: complete apps built with sigil, played back from the sessions that smoke-test them.';
