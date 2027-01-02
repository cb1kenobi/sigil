import type { FamilyId } from './components.ts';
import { componentEntry } from './components.ts';
import type { DocsPage } from './docs-pages.ts';
import type { ModuleGroupId } from './modules.ts';
import { moduleEntry } from './modules.ts';
import type { GUIDE_SLUGS } from './nav.ts';

/**
 * The docs as a few files an agent can take whole, one per area (SIG-1269).
 *
 * `llms-full.txt` was every page in one file, and at 1.15 MB, about 290k tokens,
 * it was the one file meant for an agent that no agent could read: more than
 * most take into one context, and it had already reached its 1,000,000-byte cap
 * once, which SIG-1038 raised to 1,200,000 and left it 54 kB under. Shortening a guide to fit is the wrong fix, so the file is split
 * at the places a reader's question already splits: someone writing a
 * command-line app does not need the layout engine, and someone building a
 * full-screen one does not need `sigil add`.
 *
 * ## Which corpus a page is in is a total function
 *
 * A page is assigned by what it is -- its guide, its component family, its
 * module group, its kind -- through tables typed over those sets, so a guide, a
 * family or a group added later does not compile until it has a corpus. A page
 * cannot be left out, and a section that gains a kind of page it was not written
 * for fails `corpusOf()`'s exhaustive `switch` rather than falling into
 * whichever corpus was nearest. The pages themselves, and their order, are
 * `docsPages()`'s: the sidebar's, with each corpus a filter over it.
 *
 * ## The cap
 *
 * A corpus is under {@link CORPUS_CAP} bytes. The ticket's goal was well under
 * 100k tokens, and the corpus measured 3.95 bytes a token (1,146,221 bytes, about
 * 290k tokens), so 320,000 bytes is about 81k. The largest corpus at the split
 * was 280,017 bytes, so there is about 13% to grow into before it is a decision;
 * and what that decision is is moving a page or a group to another corpus, which
 * is a line in a table below, rather than trimming a guide.
 */

/** The corpora, in the order `llms.txt` and `llms-full.txt` list them. */
export const CORPORA = [
  {
    id: 'cli',
    title: 'Command-line apps',
    when: 'Writing a command-line app: getting started, the parser (commands, options, arguments, hooks, routing), errors and exit codes, writing for agents, About, and the modules a parsed command line is made of (help, output, errors, i18n, coercion, suggestions).',
  },
  {
    id: 'components',
    title: 'Prompts and output components',
    when: 'Asking questions and reporting progress in a command: the prompts, spinner, progress bar, table and the other output components, each with its options and its captured output. The index here also lists the full-screen components, which are in the full-screen file.',
  },
  {
    id: 'full-screen',
    title: 'Full-screen apps',
    when: 'Building an app that owns the whole terminal: the full-screen guide, the full-screen components, and the runner, renderer, terminal, input, form and vt (terminal emulator) modules under them.',
  },
  {
    id: 'drawing',
    title: 'Drawing and styling',
    when: 'The layers a full-screen app is painted with: elements, templates, styles, themes, layout, the canvas, signals, images (png), and terminal text (ANSI, wrapping, width).',
  },
  {
    id: 'toolchain',
    title: 'Toolchain, testing and extensions',
    when: 'Testing, shipping and extending an app: the testing guide, telemetry, mounting and installing extensions, native addons under `sigil build` and `sigil package`, the `sigil` command reference, and the API modules for testing, extensions and `sigil reference`.',
  },
  {
    id: 'system',
    title: 'Settings, files and updates',
    when: 'What an app does on the machine it runs on: keeping settings in a config file, telling users about a new version, and the config, paths, which, trash and updates modules.',
  },
] as const;

export type CorpusId = (typeof CORPORA)[number]['id'];

/**
 * The most bytes one corpus may hold.
 *
 * About 81k tokens at the 3.95 bytes a token this corpus measured. See the
 * docblock above for the reason for the number and what to do when a corpus
 * reaches it.
 */
export const CORPUS_CAP = 320_000;

/**
 * What a token is worth in bytes, for the size `llms-full.txt` quotes.
 *
 * An estimate to the nearest thousand tokens for a reader choosing which file to
 * fetch, not a measurement of any tokenizer, so it is four rather than 3.95.
 */
const BYTES_PER_TOKEN = 4;

/**
 * About how many tokens a file of this many bytes is, to the nearest thousand.
 *
 * @param bytes - The size.
 * @returns The estimate.
 */
export function approximateTokens(bytes: number): number {
  return Math.round(bytes / BYTES_PER_TOKEN / 1000) * 1000;
}

/** Where each of `GUIDE_SLUGS` goes. A guide not in the table is a type error. */
const GUIDES: Record<(typeof GUIDE_SLUGS)[number], CorpusId> = {
  'getting-started': 'cli',
  parser: 'cli',
  errors: 'cli',
  'agent-friendly': 'cli',
  'full-screen-apps': 'full-screen',
  'list-and-detail': 'full-screen',
  'form-that-saves': 'full-screen',
  'load-data': 'full-screen',
  'prompt-and-progress': 'cli',
  'settings-file': 'system',
  'confirm-destructive': 'cli',
  'test-a-screen': 'toolchain',
  'update-check': 'system',
  features: 'cli',
  testing: 'toolchain',
  telemetry: 'toolchain',
  extensions: 'toolchain',
  'installing-extensions': 'toolchain',
  'native-addons': 'toolchain',
  packages: 'toolchain',
  'sigil-json': 'toolchain',
};

/** Where each component family goes. */
const FAMILIES: Record<FamilyId, CorpusId> = {
  prompts: 'components',
  output: 'components',
  fullscreen: 'full-screen',
};

/** Where each group of modules goes, unless a module is in `MODULE_OVERRIDES`. */
const GROUPS: Record<ModuleGroupId, CorpusId> = {
  'terminal-text': 'drawing',
  drawing: 'drawing',
  'running-an-app': 'full-screen',
  'command-lines': 'cli',
  system: 'system',
};

/**
 * The modules that go with their guides rather than with their group: the
 * testing, extensions and `sigil reference` APIs are in the command-lines or
 * system groups by what they are, and read with the testing guide, the
 * extensions guides and the command reference, which are in `toolchain`.
 */
export const MODULE_OVERRIDES: Readonly<Record<string, CorpusId>> = {
  testing: 'toolchain',
  extensions: 'toolchain',
  reference: 'toolchain',
};

/**
 * The corpus a page is in.
 *
 * Exhaustive over `DocsPage['kind']`, so a new kind of page fails to compile
 * here until it is placed.
 *
 * @param page - The page.
 * @returns The corpus's id.
 */
export function corpusOf(page: DocsPage): CorpusId {
  const slug = page.href.split('/').pop()!;

  switch (page.kind) {
    case 'guide':
      return GUIDES[slug as (typeof GUIDE_SLUGS)[number]];
    // any other markdown file under `/docs/`, which is About
    case 'page':
      return 'cli';
    case 'command':
      return 'toolchain';
    case 'components':
      return 'components';
    case 'component':
      return FAMILIES[componentEntry(slug)!.family];
    // the index of every module page, which says what the groups are
    case 'modules':
      return 'cli';
    case 'module':
      return MODULE_OVERRIDES[slug] ?? GROUPS[moduleEntry(slug)!.group];
  }
}

/**
 * The address segment a corpus is served at: `cli.txt`, under `/llms-full/`.
 *
 * @param id - The corpus.
 * @returns The segment.
 */
export function corpusSegment(id: CorpusId): string {
  return `${id}.txt`;
}

/**
 * The corpus a segment of `/llms-full/` names, or nothing where there is none.
 *
 * Matched against the list rather than stripped of its suffix and used as a
 * key, so nothing a URL says is read as anything but one of the ids.
 *
 * @param segment - The segment, as asked for.
 * @returns The corpus's id.
 */
export function corpusForSegment(segment: string): CorpusId | undefined {
  return CORPORA.find((corpus) => corpusSegment(corpus.id) === segment)?.id;
}
