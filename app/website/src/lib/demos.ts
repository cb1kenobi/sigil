import { GALLERY_HREF } from './gallery.ts';

/**
 * The demos under `/examples`: what the page says of the folders, how a header
 * comment is read, and where a demo is (SIG-272).
 *
 * `demos/` is runnable code, one idea per file, and the page for each is made of
 * what the file already says of itself -- its header comment, its source -- and
 * of what it printed when it was run (`scripts/lib/demo-capture.ts`). The one
 * thing a file cannot say is which folder it is in and why, so the folders are
 * the list below, and `test/demos.test.ts` holds it to the directory.
 *
 * Imported by the sitemap, the page and tests, so it reads no file: `demo-data.ts` is the
 * part that does.
 */

/** One folder of `demos/`, as the gallery's section for it says. */
export interface Folder {
  /** The directory under `demos/`, which is also its part of the address. */
  readonly slug: string;
  /** The section's heading. */
  readonly title: string;
  /** What the folder is about, in a sentence. */
  readonly blurb: string;
}

/** In the order the gallery lists them: what an app is made of first, then what runs it. */
export const FOLDERS: readonly Folder[] = [
  {
    slug: 'parser',
    title: 'The parser',
    blurb:
      'Commands, options and arguments, help, hooks, errors and output formats: the part of sigil every command-line app starts with.',
  },
  {
    slug: 'components',
    title: 'Components',
    blurb:
      'Prompts, progress, tables, charts and the full-screen widgets, each run the way an app calls it.',
  },
  {
    slug: 'guides',
    title: 'Task guides',
    blurb:
      'The code of the task guides: a list with a detail pane, a form that saves, a table that loads, a command that prompts and shows progress, settings in a file, a confirm, a test of a screen and an update check.',
  },
  {
    slug: 'element',
    title: 'The element tree',
    blurb:
      'A tree, a stylesheet and a layout drawn as cells: overlays, focus, the mouse, scrolling and key sequences.',
  },
  {
    slug: 'canvas',
    title: 'The canvas',
    blurb:
      'The cell buffer under everything: charts at four times the grid, pictures, links, layers and a frame written out as an image.',
  },
  {
    slug: 'style',
    title: 'Style',
    blurb:
      'Which declaration wins, what a theme is, animation over whole cells, and a gradient that moves.',
  },
  {
    slug: 'renderer',
    title: 'The renderer',
    blurb: 'Components whose bodies run once and whose effects update in place.',
  },
  {
    slug: 'signals',
    title: 'Signals',
    blurb: 'A value that loads, built on the reactive graph.',
  },
  {
    slug: 'terminal',
    title: 'The terminal',
    blurb: 'What the environment guessed, what the terminal answered, and where they part.',
  },
  {
    slug: 'config',
    title: 'Config',
    blurb: 'One merged view over layers of files: JSON, XML and YAML stores, and a watcher.',
  },
  {
    slug: 'i18n',
    title: 'Translating',
    blurb: 'The English sentence as the key, plurals, and the locale changing while the app runs.',
  },
  {
    slug: 'extensions',
    title: 'Extensions',
    blurb: 'An app that mounts other programs as commands of its own.',
  },
  {
    slug: 'mcp',
    title: 'MCP',
    blurb: 'A sigil app served to an agent, by adding one command.',
  },
  {
    slug: 'pty',
    title: 'A pty',
    blurb: 'A shell in a box: another program’s terminal inside an element.',
  },
];

/** What a demo's header comment says, taken apart. */
export interface DemoHeader {
  /** The first paragraph: what the demo is, in a sentence. */
  readonly sentence: string;
  /** Every paragraph after it that is not a command, as Markdown. */
  readonly prose: string;
  /** The command lines the header lists, as written, with the notes beside them. */
  readonly commands: readonly string[];
}

/** A line of a header that is something to type: indented, and a node or pnpm command, perhaps after variables. */
const COMMAND = /^\s{2,}(?:[A-Z_]+=(?:'[^']*'|"[^"]*"|\S*)\s+)*(?:node|pnpm|claude)\s/u;

/**
 * A paragraph of a header as Markdown: one whose every line is indented is an aligned list or a
 * snippet, which Markdown would run into one line, so it is a code block.
 */
function asMarkdown(paragraph: string[]): string {
  if (!paragraph.every((line) => /^\s{2,}/u.test(line))) {
    return paragraph.join('\n');
  }
  const indent = Math.min(...paragraph.map((line) => /^\s*/u.exec(line)![0].length));
  return `\`\`\`\n${paragraph.map((line) => line.slice(indent)).join('\n')}\n\`\`\``;
}

/**
 * Reads a demo's header comment: the first `/** ... *\/` block in the file.
 *
 * It is not always the first thing in the file -- a demo may import before it --
 * and it is always a block of its own, which is what lets a page take the words
 * from the file instead of a list beside it. The first paragraph is the
 * sentence, the lines that are commands are kept apart because the page lists
 * them as commands, and what is left is prose.
 *
 * @param source - The demo's text.
 * @returns What the header says.
 * @throws When the file has no header, or its first paragraph says nothing.
 */
export function parseHeader(source: string): DemoHeader {
  const block = /\/\*\*([\s\S]*?)\*\//u.exec(source)?.[1];
  if (block === undefined) {
    throw new Error(
      'the demo has no header comment: open it with a block comment saying what it is'
    );
  }

  const lines = block.split(/\r?\n/u).map((line) => line.replace(/^\s*\* ?/u, '').trimEnd());
  const paragraphs: string[][] = [[]];
  const commands: string[] = [];

  for (const line of lines) {
    if (COMMAND.test(line)) {
      commands.push(line.trim());
    } else if (line.trim() === '') {
      if (paragraphs.at(-1)?.length !== 0) {
        paragraphs.push([]);
      }
    } else {
      paragraphs.at(-1)?.push(line);
    }
  }

  const [first, ...rest] = paragraphs.filter((paragraph) => paragraph.length > 0);
  const sentence = first?.map((line) => line.trim()).join(' ') ?? '';
  if (sentence === '') {
    throw new Error('the demo’s header comment says nothing in its first paragraph');
  }

  return {
    sentence,
    prose: rest.map(asMarkdown).join('\n\n'),
    commands,
  };
}

/** A sentence as plain text, for a description and a card's image: its backticks are Markdown. */
export function plainSentence(sentence: string): string {
  return sentence.replaceAll('`', '');
}

/**
 * Whether a path from the repository root is a demo: a `.js` directly inside a folder of `demos/`.
 * What a folder holds beside them -- `parser/commands/`, `extensions/greeter/` -- is what a demo loads
 * from disk, and is no page of its own. Said once, for the page's list and the capture's.
 */
export function isDemoPath(path: string): boolean {
  return /^demos\/[^/]+\/[^/]+\.js$/u.test(path);
}

/** A demo's name as its file has it, without the extension: `04-prompts`. */
export function demoName(file: string): string {
  return file.replace(/\.js$/u, '');
}

/** What a demo is called on a card and a page: its name without the number that orders it. */
export function demoTitle(name: string): string {
  return name.replace(/^\d+-/u, '');
}

/** Where a demo's page is. */
export function demoHref(folder: string, name: string): string {
  return `${GALLERY_HREF}/${folder}/${name}`;
}

/** Where a demo is, from the repository's root. */
export function demoRepoPath(folder: string, name: string): string {
  return `demos/${folder}/${name}.js`;
}

/** The command that runs it, from a clone of the repository once it is built. */
export function runCommand(folder: string, name: string): string {
  return `node ${demoRepoPath(folder, name)}`;
}

/**
 * Whether what a demo printed piped is a refusal to run without a terminal: a demo that reads keys
 * or the mouse says so in a line, and what a page can show of one is a recording of it.
 * A demo that only _reports_ that its streams are not terminals, as `terminal/01-capabilities.js`
 * does, is not one: what it printed is the demo.
 *
 * @param text - What the demo printed, escape sequences and all.
 * @returns Whether it needs a terminal.
 */
export function needsTerminal(text: string): boolean {
  return /\bneeds a terminal\b|\bCannot (?:prompt|run an app) .*\bis not a terminal\b/u.test(text);
}

/** What the demos below the example apps are, for the section's lede. */
export const DEMOS_LEDE =
  'One idea per file, run for real: each page has the source, what it printed and how to run it, and a demo that needs a terminal plays a recording.';
