import { guideLink } from './guide-links.ts';
import { describe, headingsOf, outline, parseMarkdown, slugify } from './markdown-doc.ts';
import {
  MODULES,
  MODULE_GROUPS,
  MODULES_LEDE,
  moduleEntry,
  moduleHref,
  modulesOf,
  type ModuleEntry,
} from './modules.ts';
import { repoFileUrl } from './site.ts';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * What a module's page is made of, read off disk: sections of the package's
 * README, and the exports of the built declarations.
 *
 * Neither is copied into `website/`, for the reason the guides are not
 * (`guides.ts`): the README is held true by tests that read it where it is, and
 * the declarations are what an editor completes, so a second copy of either would
 * be one nothing looks at. A build that reads them has to say so in `turbo.json`'s
 * `inputs` -- the README is listed there, and `dist/` arrives through
 * `dependsOn: ["^build"]`, which hashes the package's own outputs.
 *
 * ## The README, in sections
 *
 * `README.md` is one file of about 500 KB whose `### \`sigil/x\`` sections are the
 * prose and the examples for a subpath. A section runs from its heading to the
 * next heading of the same depth or a shallower one, and a fence is code whatever
 * it starts with, so a `# comment` in a shell example is not a heading. Its headings
 * move up so the page has `h1` for the title and `h2` for its sections, which is what the
 * rail and the search records read.
 *
 * ## The exports, from the declarations
 *
 * `dist/<subpath>.d.mts` is an entry that imports from chunks under minified
 * names (`import { i as runApp } from "./app-CnIDUibC.mjs"`) and lists what it
 * exports. A name is followed through the import to the chunk's own `export { runApp as i }`
 * and to the declaration, and the first sentence of the JSDoc above it is the
 * description. This is a reading of text a bundler wrote in one regular shape,
 * and the test holds it to the one thing that would show it drifting: every name
 * the module has at run time must be in what it finds.
 */

/** The package, from the website's working directory, which is `website/`. */
const PACKAGE_DIR = join(process.cwd(), '..', 'packages', 'sigil');

/** The README, from the repository's root, as GitHub spells it. */
export const README_REPO_PATH = 'packages/sigil/README.md';

/** One export of a subpath, and what its documentation says it is. */
export interface ExportDoc {
  readonly name: string;
  /** The first sentence of its comment; empty where it has none. */
  readonly description: string;
}

// -------------------------------------------------------------------- README

let readme: string[] | undefined;

/** The README's lines, read once. */
function readmeLines(): string[] {
  readme ??= readFileSync(join(process.cwd(), '..', 'packages', 'sigil', 'README.md'), 'utf-8')
    .replaceAll('\r\n', '\n')
    .split('\n');
  return readme;
}

/** One line's heading, or nothing: its depth and its text as written. */
function headingOfLine(line: string): { depth: number; text: string } | undefined {
  const match = /^(#{1,6})\s+(.*?)\s*#*\s*$/u.exec(line);
  return match ? { depth: match[1]!.length, text: match[2]! } : undefined;
}

/** A line that opens or closes a fence, and its mark. */
function fenceMark(line: string): string | undefined {
  return /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
}

/**
 * The lines of a markdown document that are not inside a fence, with their
 * index, so that a caller reads headings and nothing a code example says.
 */
function* proseLines(lines: readonly string[]): Generator<{ line: string; at: number }> {
  let open: string | undefined;

  for (const [at, line] of lines.entries()) {
    const mark = fenceMark(line);
    if (open === undefined) {
      if (mark !== undefined) {
        open = mark;
      } else {
        yield { line, at };
      }
    } else if (mark !== undefined && mark[0] === open[0] && mark.length >= open.length) {
      open = undefined;
    }
  }
}

/** A heading of a part of the README. */
export interface Section {
  /** The depth the heading had. */
  readonly depth: number;
  /** The section's lines after its heading. */
  readonly body: readonly string[];
}

/**
 * One section of a document, by its heading's text.
 *
 * @param lines - The document.
 * @param heading - The heading as written, without the `#`s.
 * @returns The section, or nothing where no heading says that.
 */
export function sectionOf(lines: readonly string[], heading: string): Section | undefined {
  let start: { depth: number; at: number } | undefined;
  let end = lines.length;

  for (const { line, at } of proseLines(lines)) {
    const found = headingOfLine(line);
    if (found === undefined) {
      continue;
    }
    if (start === undefined) {
      if (found.text === heading) {
        start = { depth: found.depth, at };
      }
    } else if (found.depth <= start.depth) {
      end = at;
      break;
    }
  }

  return start && { depth: start.depth, body: lines.slice(start.at + 1, end) };
}

/**
 * Lines with each heading moved `by` levels up, never past `h2`'s floor or `h6`.
 *
 * @param lines - The section's lines.
 * @param by - How many levels shallower; negative for deeper.
 * @param floor - The shallowest a heading may become.
 * @returns The lines.
 */
export function shiftHeadings(lines: readonly string[], by: number, floor = 2): string[] {
  const keep = new Set<number>();
  for (const { line, at } of proseLines(lines)) {
    if (headingOfLine(line) !== undefined) {
      keep.add(at);
    }
  }

  return lines.map((line, at) => {
    const heading = keep.has(at) ? headingOfLine(line) : undefined;
    if (heading === undefined) {
      return line;
    }
    const depth = Math.min(6, Math.max(floor, heading.depth - by));
    return `${'#'.repeat(depth)} ${heading.text}`;
  });
}

/** Whether a heading is a module's own section: `` `sigil/ansi` ``. */
function isModuleHeading(heading: string): boolean {
  return /^`sigil\/[\w/-]+`$/u.test(heading);
}

/**
 * What one README part contributes to a page.
 *
 * A module's own section runs on from the lede with no heading when it is first,
 * and every other part is a section of the page under the heading it has there.
 */
function readmePart(heading: string, first: boolean): string {
  const section = sectionOf(readmeLines(), heading);
  if (!section) {
    throw new Error(`packages/sigil/README.md has no heading "${heading}"`);
  }

  const bare = first && isModuleHeading(heading);
  const body = shiftHeadings(section.body, bare ? section.depth - 1 : section.depth - 2);

  // the README's own rule before its next section is not part of this one
  const text = body
    .join('\n')
    .replace(/\n+---\s*$/u, '')
    .trim();

  return `${bare ? '' : `## ${heading}\n\n`}${text}`;
}

/**
 * Where each heading a module page holds is, for a README link that points at one.
 *
 * `#sigilwrap` is the heading `` `sigil/wrap` `` and `#translating` is the one the
 * i18n page carries; on this site the first is a page and the second a place on one.
 */
function headingTargets(): Map<string, string> {
  const targets = new Map<string, string>();

  for (const entry of MODULES) {
    for (const [at, heading] of entry.readme.entries()) {
      const bare = at === 0 && isModuleHeading(heading);
      const slug = slugify(heading);
      targets.set(slug, bare ? moduleHref(entry.slug) : `${moduleHref(entry.slug)}#${slug}`);
    }
  }
  return targets;
}

/**
 * Where a link in a module page goes on the site.
 *
 * The README is written to be read on GitHub: its links are relative paths and
 * fragments, and neither means anything at `/docs/modules/x`. A path is
 * `guideLink()`'s answer from the package's directory, which is where the README
 * is. A fragment is a place on the page if the page has that heading, the page
 * of the module whose heading it names if it is one, and the README itself on
 * GitHub otherwise -- most are the components' sections, which are pages of
 * their own under `/docs/components` but are not named after them.
 *
 * @param own - The ids of the page's own headings.
 * @returns The function the page and its Markdown copy resolve links with.
 */
export function moduleLink(
  own: ReadonlySet<string>
): (href: string | undefined) => string | undefined {
  const targets = headingTargets();

  return (href) => {
    if (href === undefined) {
      return undefined;
    }
    if (href.startsWith('#')) {
      const id = href.slice(1);
      return own.has(id) ? href : (targets.get(id) ?? `${repoFileUrl(README_REPO_PATH)}${href}`);
    }
    return guideLink(href, dirname(README_REPO_PATH));
  };
}

// ------------------------------------------------------------------ exports

/** A JSDoc block's text: the comment's own words, without its stars. */
function docText(comment: string): string {
  return comment
    .replace(/^\/\*\*+/u, '')
    .replace(/\*+\/$/u, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\*? ?/u, ''))
    .join('\n')
    .trim();
}

/** `{@link X}` and `{@link X text}` as the words a reader sees. */
function plainLinks(text: string): string {
  return text.replaceAll(
    /\{@(?:link|linkcode|linkplain)\s+([^}\s]+)(?:\s+([^}]*))?\}/gu,
    (_match, target: string, words: string | undefined) => words ?? target
  );
}

/**
 * The first sentence of a comment's first paragraph, for a table cell.
 *
 * @param doc - A JSDoc block's text.
 * @returns The sentence, on one line, or `''` for a comment that is only tags.
 */
export function firstSentence(doc: string): string {
  const paragraph: string[] = [];
  for (const line of doc.split('\n')) {
    if (line.trim() === '' || line.startsWith('@')) {
      if (paragraph.length > 0 || line.startsWith('@')) {
        break;
      }
      continue;
    }
    paragraph.push(line.trim());
  }

  const text = plainLinks(paragraph.join(' '));
  const sentence = /^[\s\S]*?[.!?:](?=\s+[A-Z`([]|$)/u.exec(text)?.[0] ?? text;
  const trimmed = sentence.replace(/:$/u, '.');

  return trimmed.length > 240 ? `${trimmed.slice(0, 237).replace(/\s+\S*$/u, '')}...` : trimmed;
}

/** The comment directly above the declaration of `name` in a declaration file, if it has one. */
function commentAbove(source: string, name: string): string | undefined {
  const decl = new RegExp(
    `^(?:export\\s+)?(?:declare\\s+)?(?:abstract\\s+)?(?:function|const|let|var|class|interface|type|enum|namespace)\\s+${name.replaceAll('$', '\\$')}(?![\\w$])`,
    'mu'
  ).exec(source);
  if (!decl) {
    return undefined;
  }

  const before = source.slice(0, decl.index).trimEnd();
  if (!before.endsWith('*/')) {
    return undefined;
  }
  const start = before.lastIndexOf('/**');
  return start === -1 ? undefined : docText(before.slice(start));
}

/** What a declaration file imports, by the local name: the chunk it comes from and its name there. */
function importsOf(source: string): Map<string, { file: string; name: string }> {
  const found = new Map<string, { file: string; name: string }>();

  for (const match of source.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"([^"]+)"/gu)) {
    for (const part of match[1]!.split(',')) {
      const [name, local] = part
        .trim()
        .replace(/^type\s+/u, '')
        .split(/\s+as\s+/u);
      if (name) {
        found.set(local ?? name, { file: match[2]!, name });
      }
    }
  }
  return found;
}

/** What a declaration file exports: the name it is exported as, and the name it has there. */
function exportsOfFile(source: string): Map<string, string> {
  const found = new Map<string, string>();

  for (const match of source.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gmu)) {
    for (const part of match[1]!.split(',')) {
      const [local, as] = part
        .trim()
        .replace(/^type\s+/u, '')
        .split(/\s+as\s+/u);
      if (local) {
        found.set(as ?? local, local);
      }
    }
  }
  for (const match of source.matchAll(
    /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:function|const|let|var|class|interface|type|enum|namespace)\s+([\w$]+)/gmu
  )) {
    found.set(match[1]!, match[1]!);
  }
  return found;
}

/** A declaration file under `dist/`, by the name an import gives it, or nothing if there is none. */
function readDeclarations(file: string): string | undefined {
  try {
    return readFileSync(
      join(PACKAGE_DIR, 'dist', file.replace(/^\.\//u, '').replace(/\.mjs$/u, '.d.mts')),
      'utf-8'
    );
  } catch {
    return undefined;
  }
}

/**
 * The comment of the declaration an exported name is, following it through the
 * chunks the bundler moved it into.
 *
 * @param source - The file the name is exported from.
 * @param name - The name it has there.
 * @param depth - How many files deep this is, which is a bound and not a rule.
 */
function docOf(source: string, name: string, depth = 0): string | undefined {
  const own = commentAbove(source, name);
  if (own !== undefined || depth > 4) {
    return own;
  }

  const from = importsOf(source).get(name);
  const chunk = from && readDeclarations(from.file);
  if (!from || chunk === undefined) {
    return undefined;
  }
  // the chunk exports it under the name the import asked for
  return docOf(chunk, exportsOfFile(chunk).get(from.name) ?? from.name, depth + 1);
}

/**
 * Every export of a subpath, with the first sentence of its documentation.
 *
 * @param subpath - As `exports` spells it, without the `./`.
 * @returns The exports in the order the declaration file lists them.
 */
export function exportsOf(subpath: string): ExportDoc[] {
  const source = readDeclarations(`${subpath}.d.mts`);
  if (source === undefined) {
    throw new Error(`packages/sigil/dist/${subpath}.d.mts is missing: build @ttylabs/sigil first`);
  }

  return [...exportsOfFile(source)].map(([name, local]) => ({
    name,
    description: firstSentence(docOf(source, local) ?? ''),
  }));
}

/**
 * A subpath's own module comment, which says what it is for.
 *
 * @param subpath - As `exports` spells it, without the `./`.
 * @returns The comment's text, or nothing for a subpath that has none.
 */
export function moduleComment(subpath: string): string | undefined {
  const source = readDeclarations(`${subpath}.d.mts`)?.trimStart();
  const end = source?.indexOf('*/') ?? -1;

  return source?.startsWith('/**') && end !== -1 ? docText(source.slice(0, end + 2)) : undefined;
}

/** Text for a GFM table cell: a `|` would end the cell, a newline the row. */
function cell(text: string): string {
  return text.replace(/\s*\n\s*/gu, ' ').replaceAll('|', '\\|');
}

/**
 * A module comment as prose for a page, its tags left off and its own headings
 * moved so that none is shallower than `floor`: `h2` for the body of a page that
 * has nothing else to say, `h4` under the `h3` of one of several subpaths.
 */
function commentProse(comment: string, floor: number): string {
  const lines = comment.split('\n');
  const tag = lines.findIndex((line) => /^@\w/u.test(line));
  const prose = plainLinks((tag === -1 ? lines : lines.slice(0, tag)).join('\n')).split('\n');

  // the shallowest heading the comment has goes at `floor`, and the rest keep their distance
  const shallowest = Math.min(
    6,
    ...[...proseLines(prose)].flatMap(({ line }) => headingOfLine(line)?.depth ?? [])
  );

  return shiftHeadings(prose, shallowest - floor, floor)
    .join('\n')
    .trim();
}

// -------------------------------------------------------------------- pages

/** One module's page. */
export interface ModulePage {
  readonly entry: ModuleEntry;
  /** The `h1`: the import path. */
  readonly title: string;
  readonly description: string;
  /** The sections, for the rail. `h2` only. */
  readonly sections: ReturnType<typeof outline>['headings'];
  /** The markdown, title included. */
  readonly source: string;
  /** Where a link in `source` goes on the site. */
  readonly link: (href: string | undefined) => string | undefined;
}

/** The import path a subpath is used by. */
export function importPath(subpath: string): string {
  return `@ttylabs/sigil/${subpath}`;
}

/**
 * The Exports section: for each subpath the page is about, what it exports and
 * what the first sentence of each one's documentation says it is.
 */
function exportsSection(entry: ModuleEntry): string {
  const out: string[] = ['## Exports', ''];

  for (const [at, subpath] of entry.subpaths.entries()) {
    const all = exportsOf(subpath);
    // what compiled output calls is listed at the end of the page, under its own heading
    const names = all.filter(({ name }) => !entry.compiled?.includes(name));
    const apart = all.length - names.length;
    if (entry.subpaths.length > 1) {
      out.push(`### \`${importPath(subpath)}\``, '');
    }

    // the module's own words, for a subpath the page's prose is not about: not one the
    // README has a section for, which is then on the page already
    const written = at === 0 || entry.readme.includes(`\`sigil/${subpath}\``);
    const comment = written ? undefined : moduleComment(subpath);
    if (comment) {
      out.push(commentProse(comment, 4), '');
    }

    out.push(
      `${names.length} ${names.length === 1 ? 'export' : 'exports'} from \`${importPath(subpath)}\`, types included.${
        apart === 0
          ? ''
          : ` The ${apart} that compiled output calls are under [Used by compiled output](#used-by-compiled-output), after this table.`
      }`,
      '',
      '| Export | What it is |',
      '| --- | --- |',
      ...names.map(({ name, description }) => `| \`${name}\` | ${cell(description)} |`),
      ''
    );
  }

  return out.join('\n');
}

/** The heading of the README subsection a module page ends with (SIG-1272). */
const COMPILED_HEADING = 'Used by compiled output';

/**
 * Takes the "Used by compiled output" subsection out of the parts, to be written after the
 * exports table.
 *
 * It is the README's own last subsection of the module's section, so it runs to the end of the
 * part that holds it; the README states it once and a page puts it at the end, where an app author
 * who reads from the top meets the API first.
 *
 * @param parts - The README parts of a page, changed in place.
 * @param slug - The page, for the message.
 * @returns The subsection, heading included.
 */
function takeCompiled(parts: string[], slug: string): string {
  const heading = `\n## ${COMPILED_HEADING}\n`;
  const at = parts.findIndex((part) => part.includes(heading));
  if (at === -1) {
    throw new Error(`the README section of ${slug} has no "${COMPILED_HEADING}" subsection`);
  }

  const part = parts[at]!;
  const start = part.indexOf(heading);
  const taken = part.slice(start + 1).trim();
  if (/\n#{2,3} /u.test(taken)) {
    throw new Error(
      `"${COMPILED_HEADING}" is not the last subsection of the README section of ${slug}`
    );
  }
  parts[at] = part.slice(0, start).trimEnd();
  return taken;
}

/**
 * One module's page, from its README sections and its exports.
 *
 * @param slug - The page's address segment.
 * @returns The page, or nothing for a slug that is no module.
 */
export function modulePage(slug: string): ModulePage | undefined {
  const entry = moduleEntry(slug);
  if (!entry) {
    return undefined;
  }

  const title = importPath(entry.slug);
  // a module the README has no section for is described by its module comment
  const comment = entry.readme.length === 0 ? moduleComment(entry.slug) : undefined;
  const parts = comment
    ? [commentProse(comment, 2)]
    : entry.readme.map((heading, at) => readmePart(heading, at === 0));
  const closing = entry.compiled ? takeCompiled(parts, entry.slug) : undefined;
  const source = [
    `# ${title}`,
    '',
    entry.description,
    '',
    ...parts.flatMap((part) => [part, '']),
    exportsSection(entry),
    ...(closing ? ['', closing] : []),
  ]
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n');
  const { headings } = outline(source);
  const own = new Set(headingsOf(parseMarkdown(source)).map((heading) => heading.id));

  return {
    entry,
    title,
    description: describe(entry.description),
    sections: headings.filter((heading) => heading.depth === 2),
    source,
    link: moduleLink(own),
  };
}

/** Every module's page. */
export function modulePages(): ModulePage[] {
  return MODULES.map((entry) => modulePage(entry.slug)!);
}

/** The index of the modules, as the markdown it is drawn and served from. */
export function modulesIndexSource(): string {
  const out = ['# Modules', '', MODULES_LEDE, ''];

  for (const group of MODULE_GROUPS) {
    out.push(`## ${group.title}`, '', group.blurb, '');
    for (const entry of modulesOf(group.id)) {
      out.push(
        `- [\`${importPath(entry.slug)}\`](${moduleHref(entry.slug)}): ${entry.description}`
      );
    }
    out.push('');
  }

  return `${out.join('\n').trimEnd()}\n`;
}
