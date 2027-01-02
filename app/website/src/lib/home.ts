import { readRecording, recordings, type Recording } from './gallery-data.ts';
import { GALLERY, recordingHref } from './gallery.ts';
import { readGuide } from './guides.ts';
import { sgrRows } from './sgr.ts';
import { repoFileUrl } from './site.ts';
import { commandRow, consoleRows, tighten, type Row } from './terminal-rows.ts';
import { lookup } from './transcripts.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the home page says and draws, apart from how it is laid out.
 *
 * Kept out of `app/page.tsx` so that a claim can have a test next to it
 * (`test/home.test.ts`), and because what the page draws is read from files: the
 * terminals from `src/transcripts/`, the `deploy` command and the agent's session
 * from the guide that documents them, and the recordings from `public/`. The
 * component cards are the components index's own (`component-card.tsx`), so all that
 * is here of them is which six.
 */

/** The hero's lede, which is also the page's description. */
export const HOME_LEDE = 'Build commands, prompts and full-screen TUIs in TypeScript.';

/** The four facts under the hero's install box. */
export const HOME_FACTS = [
  'Open source',
  'Zero dependencies',
  '80+ components',
  'MCP server',
] as const;

/** Where `src/` is, read from the working directory as `reference.ts` does. */
const SRC = join(process.cwd(), 'src');

/**
 * The hero's recording: `src/content/home/hero-app.mjs`, played by the script in
 * `packages/cli/test/recordings/home-hero.ts` and written by `pnpm record`. In a
 * directory of its own because `public/recordings/` is the gallery's, file for file.
 */
export const HERO_CAST = '/home/hero.cast';

/** @returns The hero's recording, with the size and poster it was recorded with. */
export function heroRecording(): Recording & { src: string } {
  const text = readFileSync(join(process.cwd(), 'public', HERO_CAST), 'utf-8');
  return { ...readRecording(text), src: HERO_CAST };
}

/** The gallery's examples the home page plays, by slug, in order. */
export const HOME_EXAMPLES = [
  'git-client',
  'dashboard',
  'chat',
  'system-monitor',
  'editor',
] as const;

/** @returns Each of them with its recording, and the gallery's words for it. */
export function homeExamples() {
  const all = recordings();
  return HOME_EXAMPLES.map((slug) => {
    const entry = GALLERY.find((it) => it.slug === slug);
    const recording = all.get(slug);
    if (!entry || !recording) {
      throw new Error(`no example called "${slug}" in src/lib/gallery.ts`);
    }
    return {
      blurb: entry.blurb,
      columns: recording.columns,
      poster: recording.poster,
      rows: recording.rows,
      slug,
      src: recordingHref(slug),
      title: entry.title,
    };
  });
}

/** The guide the `deploy` command and the agent's session come from. */
const AGENT_GUIDE = 'agent-friendly';

/** What the guide calls the `deploy` command's file, in the comment that opens its fence. */
export const DEPLOY_FILE = 'src/commands/deploy.ts';

/** The body of a fence in the guide, whose first line is `first`. */
function guideFence(info: string, first: string): string {
  const fences = readGuide(AGENT_GUIDE).source.matchAll(/^```(\S+)\n([\s\S]*?)^```$/gmu);
  for (const [, lang, body = ''] of fences) {
    if (lang === info && body.startsWith(`${first}\n`)) {
      return body.trimEnd();
    }
  }
  throw new Error(`${AGENT_GUIDE}.md has no ${info} fence that opens with "${first}"`);
}

/** @returns The `deploy` command the agents section shows, as the guide has it. */
export function deploySource(): string {
  return guideFence('ts', `// ${DEPLOY_FILE}`).split('\n').slice(1).join('\n');
}

/** What an agent runs in the agents section: a mistake, and the command that works. */
export const AGENT_COMMANDS = [
  'my-cli deploy --yes < /dev/null',
  'my-cli deploy --region eu --yes --json',
] as const;

/** @returns The agent's session as rows, from the guide's transcript, with the capture's color. */
export function agentRows(): Row[] {
  const find = lookup();
  return AGENT_COMMANDS.flatMap((command, at) => [
    ...(at === 0 ? [] : [{ spans: [] }]),
    ...consoleRows(guideFence('console', `$ ${command}`), find),
  ]);
}

/** The files in the commands section, and what each one is on the command line. */
export const COMMAND_FILES = [
  { command: 'my-cli', depth: 0, file: 'index.ts', note: 'name and global options' },
  { command: '', depth: 0, file: 'commands/', note: '' },
  { command: 'my-cli status', depth: 1, file: 'status.ts', note: 'loaded only when it runs' },
  { command: 'my-cli deploy', depth: 1, file: 'deploy.ts', note: 'asks for what you left out' },
  { command: 'my-cli db', depth: 1, file: 'db/', note: 'a folder is a group' },
  { command: 'my-cli db migrate', depth: 2, file: 'migrate.ts', note: 'nest as deep as you like' },
] as const;

/** What comes with those files, without writing it. */
export const GENERATED = [
  { name: '--help', what: 'for every command, in your theme' },
  { name: 'completion', what: 'for the shell, from the same files' },
  { name: 'schema', what: 'every input, as JSON Schema' },
  { name: 'argv', what: 'typed from the option strings' },
] as const;

/** One captured screen. */
interface Screen {
  readonly columns: number;
  readonly runs: readonly {
    readonly command?: string;
    readonly note?: string;
    readonly output: string;
  }[];
}

/** Every screen the page draws, by name. */
export const HOME_SCREENS = ['accessible', 'cli', 'human', 'rendered'] as const;

export type HomeScreenId = (typeof HOME_SCREENS)[number];

/**
 * The captured screens, from `scripts/capture-transcripts.ts`.
 *
 * @returns The screens by name.
 */
export function homeScreens(): Record<string, Screen> {
  const file = join(SRC, 'transcripts', 'home', 'screens.json');
  return (JSON.parse(readFileSync(file, 'utf-8')) as { screens: Record<string, Screen> }).screens;
}

/**
 * A screen as rows to draw.
 *
 * A run that has a command is drawn as a shell would echo it, and what it
 * printed under it; a screen with none is a prompt, drawn as it stood, under a note
 * where it needs one.
 *
 * @param id - Which screen.
 * @returns The rows and the width it was drawn at.
 */
export function homeRows(id: HomeScreenId): { columns: number; rows: Row[] } {
  const screen = homeScreens()[id];
  if (!screen) {
    throw new Error(`no captured screen "${id}": run \`node scripts/capture-transcripts.ts\``);
  }

  return {
    columns: screen.columns,
    rows: tighten(
      screen.runs.flatMap((run) => [
        ...(run.command === undefined ? [] : [commandRow(run.command)]),
        ...(run.note === undefined
          ? []
          : [{ spans: [] }, { spans: [{ className: 'text-dim', text: `# ${run.note}` }] }]),
        ...sgrRows(run.output),
      ])
    ),
  };
}

/**
 * The components the Components section shows, by slug, in order.
 *
 * Only the choice is here: each card's name, description and preview are the
 * component's own, from `src/lib/components.ts` and its capture, so the home
 * page and the components index cannot describe one component two ways.
 */
export const HOME_COMPONENTS = ['select', 'table', 'log', 'tasks', 'markdown', 'diff'] as const;

/** Where a reader sets up an agent to write sigil code: Getting started's instructions. */
export const AGENT_SETUP_HREF = '/docs/getting-started#agents';

/** The accessible-mode write-up: the README section, since there is no docs page for it yet. */
export const ACCESSIBLE_MODE_HREF = `${repoFileUrl('packages/sigil/README.md')}#accessible-mode-prompts-as-plain-lines`;
