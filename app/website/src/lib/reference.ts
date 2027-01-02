/**
 * The generated command reference, read off disk.
 *
 * `sigil reference --out src/reference` writes the pages and
 * `packages/cli/package.json`'s `reference` script is what runs it. They are
 * committed rather than generated during `next build`, which is the call
 * `src/i18n/keys.ts` and `src/style/utilities.ts` already make: a generated file
 * in the tree is one a reviewer can read in the diff, and a drift test is what
 * keeps it honest -- where a build-time generation would make the website's
 * build depend on importing the toolchain's own app.
 *
 * This is what "a docs site can consume it" has to mean to be worth anything:
 * the front matter is parsed, the nav is built from it, and the body is
 * rendered. If the shape were wrong -- no front matter, unstable headings, a
 * title only a human could find -- none of that would be possible.
 */

import { cliOverview, cliRuns, type CliRun } from './cli-captures.ts';
import { SITE_URL } from './site.ts';
import { strip } from '@ttylabs/sigil/ansi';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Where the generated pages are. */
const DIR = join(process.cwd(), 'src', 'reference');

/**
 * The commands the framework adds to every app, which the index page names after
 * the generated text (SIG-1392).
 *
 * `sigil reference` documents what an app declares, so `completion`, `schema` and
 * `help` are in no page it writes, and the toolchain's own reference would
 * otherwise read as if `sigil` had no such commands. Written here rather than in
 * `src/reference/index.md`, which the next run of the generator overwrites, and
 * appended to the page's markdown so that the `.md` copy and the corpora an agent
 * reads say it too. `test/reference.test.ts` holds the names to `sigil --help`.
 */
const BUILT_INS = `## Built-in commands

The framework adds these commands to every sigil app, \`sigil\` included, unless the app turns one off or declares its own. The reference is written from what an app declares, so they have no page of their own.

| Command | What it does | Documented in |
| --- | --- | --- |
| \`sigil completion\` | Print a shell completion script, or install one | [The completion command](${SITE_URL}/docs/parser#the-completion-command) |
| \`sigil help\` | Show help for a command, as \`--help\` does | [Help](${SITE_URL}/docs/parser#help) |
| \`sigil schema\` | Print each command's input as JSON Schema | [The \`schema\` command](${SITE_URL}/docs/agent-friendly#describe-the-input-the-schema-command) |
`;

/** One generated page. */
export interface ReferenceDoc {
  /** The markdown under the front matter. */
  readonly body: string;
  /** What the command is for, when it says. */
  readonly description?: string;
  /** The argv path, which is what the nav is ordered by. */
  readonly path: readonly string[];
  /** The route segment, which is the file name without its extension. */
  readonly slug: string;
  /** The full invocation, as the page's own heading spells it. */
  readonly title: string;
}

/**
 * The front matter's keys, read as JSON.
 *
 * The generator writes a YAML front matter whose **values are JSON**, which is
 * the one shape that is both: JSON is a subset of YAML, so a site that wants a
 * YAML parser gets one, and a site that would rather not take a dependency to
 * read three keys can use `JSON.parse`. What that buys is the thing a
 * hand-rolled `key: value` reader gets wrong -- a description holding a colon, a
 * quote or a `#` is escaped by construction rather than by a rule somebody has
 * to remember.
 *
 * A key whose value will not parse is skipped rather than thrown over: a page
 * with a malformed front matter still has a body worth rendering, and the nav
 * falls back to the slug.
 *
 * @param text - What is between the fences.
 * @returns The keys.
 */
function parseMatter(text: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const line of text.split('\n')) {
    const at = line.indexOf(':');

    if (at < 1) {
      continue;
    }

    try {
      out[line.slice(0, at).trim()] = JSON.parse(line.slice(at + 1).trim());
    } catch {
      // a value this cannot read leaves the key unset, which the reader below
      // already has a fallback for
    }
  }

  return out;
}

/**
 * One page, split into its front matter and its body.
 *
 * The line endings are normalized first. `.gitattributes` says `text=auto` and
 * lists no `*.md`, so git checks these out with CRLF on Windows -- and a fence
 * matched with `\n` on either side would then match nothing, which is the
 * failure that cost four tests on three Windows jobs and nowhere else.
 *
 * @param slug - The route segment.
 * @param raw - The file.
 * @returns The page.
 */
function read(slug: string, raw: string): ReferenceDoc {
  const text = raw.replaceAll('\r\n', '\n');
  const end = text.startsWith('---\n') ? text.indexOf('\n---\n', 3) : -1;
  const matter = end === -1 ? {} : parseMatter(text.slice(4, end));

  return {
    body: withSite(slug, end === -1 ? text : text.slice(end + 5).trimStart()),
    description: typeof matter.description === 'string' ? matter.description : undefined,
    path: Array.isArray(matter.path) ? (matter.path as string[]) : [],
    slug,
    title: typeof matter.title === 'string' ? matter.title : slug,
  };
}

/** The heading the generator puts a command's examples under, which is its page's last section. */
const EXAMPLES = '\n## Examples\n';

/** The heading the generated page opens with, which the site's own words go before. */
const USAGE = '\n## Usage\n';

/**
 * An example as the site shows it: a transcript where it was run, and a line to type where it
 * was not. The fence is longer than any inside the output, since `sigil api` prints markdown.
 */
function exampleFence(command: string, runs: readonly CliRun[]): string {
  const ran = runs.find((run) => run.command === command);
  if (ran === undefined) {
    return `\`\`\`sh cwd=""\n${command}\n\`\`\``;
  }
  const output = strip(ran.output);
  const longest = Math.max(2, ...[...output.matchAll(/`{3,}/gu)].map((match) => match[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}console cwd=${ran.cwd}\n$ ${command}\n${output}\n${fence}`;
}

/**
 * A page's markdown as the site shows it.
 *
 * The index is followed by the built-in commands. A command's page is led by what the command is
 * for (`src/content/cli/`) and by its examples, moved up from the end and shown with what they
 * printed: a reader arrives wanting to know what to type, and the tables are what they look up
 * afterwards. The `.md` copy and the corpora read this too, so an agent gets the same page.
 *
 * @param slug - The route segment.
 * @param body - The generated markdown.
 * @returns The markdown.
 */
function withSite(slug: string, body: string): string {
  if (slug === 'index') {
    return `${body.trimEnd()}\n\n${BUILT_INS}`;
  }

  const usage = body.indexOf(USAGE);
  if (usage === -1) {
    return body;
  }
  const at = body.indexOf(EXAMPLES);
  const tables = body.slice(usage, at === -1 ? undefined : at).trim();
  const runs = cliRuns(slug);
  const examples =
    at === -1
      ? undefined
      : body
          .slice(at)
          .trim()
          .replaceAll(/^```\n(.+)\n```$/gmu, (_, command: string) => exampleFence(command, runs));

  return `${[body.slice(0, usage).trim(), cliOverview(slug), examples, tables]
    .filter((part) => part !== undefined)
    .join('\n\n')}\n`;
}

/**
 * Two argv paths, a segment at a time and by UTF-16 code unit.
 *
 * Not `localeCompare`, which reads the locale of whatever machine is rendering:
 * these routes are **statically prerendered**, so a nav ordered by a setting is
 * one whose built HTML differs between a German CI runner and an English one. It
 * is the same reason the snapshot sorts this way, and segment-wise for the same
 * reason again -- a command named `a b` joins to what `['a', 'b']` joins to.
 *
 * @param a - One path.
 * @param b - The other.
 * @returns The ordering.
 */
function byPath(a: readonly string[], b: readonly string[]): number {
  for (let at = 0; at < Math.min(a.length, b.length); at++) {
    const x = a[at] as string;
    const y = b[at] as string;

    if (x !== y) {
      return x < y ? -1 : 1;
    }
  }

  return a.length - b.length;
}

/**
 * Every generated page, ordered by the path it documents.
 *
 * By `path` rather than by file name, so that the nav reads as the command tree
 * does -- which is what the front matter carrying the path as an array is for.
 *
 * A destination that is not there at all is **no pages** rather than a throw,
 * which is what makes the index route's own `notFound()` reachable: it says a
 * reference nobody generated is a 404 rather than a crash, and with a bare
 * `readdirSync` an emptied tree was exactly the crash that comment denies.
 * `ENOENT` alone, which is the rule the toolchain's own reader keeps -- reading
 * every error as absence is how a directory that exists and cannot be read comes
 * back as a site with no reference in it.
 *
 * @returns The pages.
 */
export function referenceDocs(): ReferenceDoc[] {
  let names: string[];

  try {
    names = readdirSync(DIR);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  return names
    .filter((name) => name.endsWith('.md'))
    .map((name) => read(name.slice(0, -3), readFileSync(join(DIR, name), 'utf-8')))
    .sort((a, b) => byPath(a.path, b.path));
}

/**
 * One page by its slug.
 *
 * @param slug - The route segment.
 * @returns The page, or nothing where there is no such command.
 */
export function referenceDoc(slug: string): ReferenceDoc | undefined {
  return referenceDocs().find((doc) => doc.slug === slug);
}

/**
 * Where a page's file is, for anything that asks git about it.
 *
 * @param slug - The route segment.
 * @returns The absolute path of the page's markdown.
 */
export function referenceFile(slug: string): string {
  return join(DIR, `${slug}.md`);
}

/**
 * The route one page's slug is at.
 *
 * One function, because the nav and the links inside a page are two readers of
 * "where is this page" and they came to disagree: the nav interpolated the slug
 * raw, so a command called `go#x` -- a legal route whose page is `go#x.md` --
 * gave `/reference/go#x`, which a URL parser reads as `/reference/go` with a
 * fragment of `#x`. `?` is the same one query along. The links inside a page had
 * just been taught to encode and the nav had not. Measured. Found by review.
 *
 * @param slug - The page's slug, which is its file name without the extension.
 * @returns The route.
 */
export function referenceHref(slug: string): string {
  return slug === 'index' ? '/reference' : `/reference/${encodeURIComponent(slug)}`;
}

/** What the command reference is, for a page that has no description of its own. */
export const REFERENCE_SUMMARY = 'Every sigil command, with its arguments and options.';

/**
 * Where a generated link points on this site.
 *
 * The generator links a page to a **file** -- `add.md`, `index.md` -- because
 * that is what a directory of pages is, and a route here is `/reference/add`.
 * Left alone, every link in a subcommand table resolved to `/reference/add.md`,
 * whose slug is `add.md`, which `referenceDoc()` does not find: `notFound()`.
 * So every link off the index 404'd. Measured. Found by review.
 *
 * Only a relative `.md` is rewritten, so an absolute or external href a page
 * might hold one day is left as it was -- with one exception, an address of a
 * guide on this site, which is how a command points at one (SIG-1264): the help
 * text is read on a terminal, where only a full address is a link, and this
 * site's is short enough to be whole at 80 columns where a repository's is not.
 * The page keeps the reader on the site, with the fragment, and every other
 * address is left as written.
 *
 * @param href - What the markdown said.
 * @returns Where it goes.
 */
export function referenceLink(href: string | undefined): string | undefined {
  if (href?.startsWith(`${SITE_URL}/docs/`)) {
    return href.slice(SITE_URL.length);
  }
  if (href === undefined || !href.endsWith('.md') || /^[a-z]+:|^\//iu.test(href)) {
    return href;
  }

  return referenceHref(decodeURIComponent(href.slice(0, -'.md'.length)));
}

/**
 * Where a page's file is in the repository, for a link to it on GitHub.
 *
 * @param slug - The route segment.
 * @returns The path from the repository's root.
 */
export function referenceRepoPath(slug: string): string {
  return `website/src/reference/${slug}.md`;
}
