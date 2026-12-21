import {
  forgetDeclarations,
  declaredKinds,
  declaredExports,
  declaredOrigins,
  documentedSections,
  entries,
  isInternal,
  specifier,
  subpathOf,
  type DocSection,
  type Kind,
} from './surface.ts';
import { nearMiss } from '@ttylabs/sigil/suggest';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { parseSync } from 'oxc-parser';

/**
 * What `sigil api <name>` answers: where an export of the installed `@ttylabs/sigil`
 * lives, what it is declared as, what its JSDoc says and which part of the
 * documentation shows it.
 *
 * Every fact is read off the package on disk -- its `exports` map, its `.d.mts` files,
 * its README and its `docs/` -- by the same reader `test/api-surface.test.ts` holds the
 * runtime to (`surface.ts`), so the answer is the installed version's rather than the
 * website's, and a second opinion on what an entry exports does not exist to disagree
 * with it.
 */

/** Which `@ttylabs/sigil` answered. */
export interface SigilPackage {
  /** The package directory, absolute. */
  readonly directory: string;
  /** Whose copy it is: the app's own, resolved from the working directory, or the toolchain's. */
  readonly source: 'project' | 'toolchain';
  /** Its `version`. */
  readonly version: string;
}

/** One declaration of a name: everything the exports map reaches that is one binding. */
export interface ApiDeclaration {
  /**
   * The name the package's own declaration file gives it, where that is not the exported
   * one: the bundler names a chunk's local `run` and exports it as `runPrompt`. Its
   * signature is written with the local name, which this says.
   */
  readonly declaredAs: string | null;
  /** The JSDoc of the declaration, without its comment markers. `null` where there is none. */
  readonly doc: string | null;
  /** The specifiers an app writes to import it, `@ttylabs/sigil/signals` and the like. */
  readonly imports: readonly string[];
  /** `value` for what exists at run time, `type` for an interface or an alias. */
  readonly kind: Kind;
  /** The sections of the README and the guides that show it, the likeliest first. */
  readonly sections: readonly DocSection[];
  /** The declaration as the `.d.mts` writes it. `null` for a namespace re-export. */
  readonly signature: string | null;
  /** The `exports` keys that carry it: `.` or `./signals`. */
  readonly subpaths: readonly string[];
}

/**
 * Resolves `@ttylabs/sigil` the way the app would: from `cwd` first, then from the
 * toolchain, whose own dependency it is.
 *
 * @param cwd - The directory to resolve from, usually the app's root.
 * @param fallback - Whether to answer with the toolchain's copy where `cwd` has none.
 * @returns The package, or `undefined` when neither reaches one.
 */
export function resolveSigil(cwd: string, fallback: boolean = true): SigilPackage | undefined {
  const attempts: [SigilPackage['source'], string][] = [['project', join(resolve(cwd), 'noop.js')]];
  if (fallback) {
    attempts.push(['toolchain', import.meta.url]);
  }
  for (const [source, from] of attempts) {
    try {
      const manifest = createRequire(from).resolve('@ttylabs/sigil/package.json');
      const { version } = JSON.parse(readFileSync(manifest, 'utf-8')) as { version?: string };
      return { directory: dirname(manifest), source, version: version ?? 'unknown' };
    } catch {
      // not there from here: the next place is the toolchain's own
    }
  }
  return undefined;
}

/** The version each package directory had when it was last asked about. */
const versions = new Map<string, string>();

/** A package's `version`, read from its manifest. */
function versionOf(directory: string): string {
  const { version } = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf-8')) as {
    version?: string;
  };
  return version ?? '';
}

/**
 * Drops what was read of a package that has been replaced in place.
 *
 * An upgrade over the same directory changes its `.d.mts` files as well as its docs, and
 * the declarations are cached by file, so an answer that named the new version over the
 * old signature would be the one failure this reader cannot show. Called first by every
 * question, so a long-lived `sigil mcp` reads the package it says it read.
 *
 * @param directory - The package directory.
 */
function freshen(directory: string): void {
  const version = versionOf(directory);
  const seen = versions.get(directory);
  versions.set(directory, version);
  if (seen !== undefined && seen !== version) {
    parsed.clear();
    forgetDeclarations();
  }
}

/** What `documentedSections()` read, by package directory and version. */
const documentation = new Map<string, ReturnType<typeof documentedSections>>();

/**
 * The documentation of a package, read once per process.
 *
 * Reading the README and `docs/` costs about 65 ms, and an MCP server answers every
 * `api_lookup` from the one process, so a loop of lookups would pay it each time. The key
 * is the directory and the manifest's version: an installed package does not change
 * under a running server, and a new version in the same directory is a different key.
 * A package edited in place -- the workspace's own, under development -- is read as it was
 * when the process first asked, and a server restart is what rereads it.
 *
 * @param directory - The package directory.
 * @returns The sections, by `subpath:name`.
 */
function sectionsOf(directory: string): ReturnType<typeof documentedSections> {
  const key = `${directory}\0${versionOf(directory)}`;
  const cached = documentation.get(key);
  if (cached) {
    return cached;
  }
  const read = documentedSections(directory);
  documentation.set(key, read);
  return read;
}

/** One parsed declaration file: its text and the comments in it. */
interface Parsed {
  readonly comments: readonly { end: number; start: number; type: string; value: string }[];
  readonly program: ReturnType<typeof parseSync>['program'];
  readonly source: string;
}

const parsed = new Map<string, Parsed>();

/** Parses a declaration file once. */
function parse(file: string): Parsed {
  const cached = parsed.get(file);
  if (cached) {
    return cached;
  }
  const source = readFileSync(file, 'utf-8');
  const { comments, errors, program } = parseSync(file, source, { lang: 'dts' });
  if (errors.length > 0) {
    throw new Error(`${file} does not parse: ${errors[0]!.message}`);
  }
  const found = { comments, program, source };
  parsed.set(file, found);
  return found;
}

/** A JSDoc block's words: the `*` margin and the markers taken off. */
function cleanDoc(value: string): string {
  const lines = value
    .replace(/^\*/, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\* ?/, '').trimEnd());
  while (lines.length > 0 && lines[0] === '') {
    lines.shift();
  }
  while (lines.length > 0 && lines.at(-1) === '') {
    lines.pop();
  }
  return lines.join('\n').trim();
}

/** What a declaration is written as, and what its doc says. */
interface Written {
  readonly doc: string | undefined;
  readonly signature: string;
}

/**
 * Every name a declaration file declares or imports at its top level, which is what a
 * name written in it can mean.
 *
 * @param file - A `.d.mts`.
 * @returns The local names.
 */
function topLevelNames(file: string): Set<string> {
  const names = new Set<string>();
  for (const statement of parse(file).program.body) {
    if (statement.type === 'ImportDeclaration') {
      for (const specifier of statement.specifiers) {
        names.add(specifier.local.name);
      }
      continue;
    }
    const inner =
      statement.type === 'ExportNamedDeclaration' && statement.declaration
        ? statement.declaration
        : statement;
    for (const name of declaredKinds(inner)?.names ?? []) {
      names.add(name);
    }
  }
  return names;
}

/** A name the bundler renamed to keep two of one spelling apart: `Element$1`. */
const BUNDLER_NAME = /(?<![\w$])([A-Za-z_]\w*)\$(\d+)(?![\w$])/g;

/**
 * Takes the bundler's suffix off the names in a signature, where that cannot make one
 * name read as another.
 *
 * The declaration bundler renames a name when two of one spelling meet in one chunk: the
 * runtime chunk imports `Element` from the element chunk as `Element$1` because its own
 * `namespace JSX` declares an `Element` too. The suffix is the bundler's bookkeeping and
 * means nothing to a reader, so `Element` is what the signature should say -- but only
 * where `Element` is not already something else in the file, since `HostProps$1` and
 * `HostProps` are two different types that the bundler kept apart and showing both as
 * `HostProps` would be a signature that lies. So a suffix stays where the bare name is
 * declared or imported at the top level of the chunk, where the signature itself uses the
 * bare name (`type Element = Element$1` would read as a type that is itself), and where
 * two suffixes of one name are in the chunk. A bare name is read as what the chunk's source
 * called it, which is a global of that spelling if it is one (`Element`, `Error`): the rule
 * cannot tell, and a chunk whose local type shadows a global is the case to read the
 * declaration file for.
 *
 * @param text - What to rewrite.
 * @param taken - The names the chunk declares or imports. A suffixed name is the bundler's
 *   only if it is among them, which keeps a literal type such as `"US$5"` as it is.
 * @param deciding - The text the decision is read from, which is `text` unless comments
 *   are kept in it, since a comment that says `Element` is no reason to keep a suffix and
 *   two answers to one question depending on a flag is one more than there should be.
 * @param keep - A name that is the subject of the signature, whose own spelling is the one
 *   `declaredAs` reports and is left as it is.
 * @returns `text`, with the suffixes that are safe to drop dropped.
 */
export function withoutBundlerSuffixes(
  text: string,
  taken: ReadonlySet<string>,
  deciding: string = text,
  keep?: string
): string {
  const spellings = new Map<string, Set<string>>();
  for (const [whole, base] of deciding.matchAll(BUNDLER_NAME)) {
    // only a name the chunk itself declares or imports is the bundler's: `"US$5"` is a literal
    if (!taken.has(whole)) {
      continue;
    }
    (spellings.get(base!) ?? spellings.set(base!, new Set()).get(base!)!).add(whole);
  }
  const bare = new Set<string>();
  for (const [base, wholes] of spellings) {
    // two suffixes of one name in the chunk are two types even where no one signature has both
    const siblings = [...taken].filter((name) => new RegExp(`^${base}\\$\\d+$`).test(name));
    if (
      wholes.size === 1 &&
      siblings.length === 1 &&
      !taken.has(base) &&
      siblings[0] !== keep &&
      !new RegExp(`(?<![\\w$])${base}(?![\\w$])`).test(deciding)
    ) {
      bare.add(base);
    }
  }
  return text.replace(BUNDLER_NAME, (whole, base: string) =>
    taken.has(whole) && bare.has(base) ? base : whole
  );
}

/**
 * The statements of one declaration file that declare a local name, in file order: an
 * interface and a constant of one name are two, and so is each overload.
 *
 * @param file - A `.d.mts`.
 * @param local - The name as that file spells it.
 * @param comments - Whether the JSDoc inside the declaration is kept in its text.
 * @returns What they say, or `undefined` for a file that declares no such name.
 */
function written(file: string, local: string, comments: boolean): Written | undefined {
  const { comments: all, program, source } = parse(file);
  const signatures: string[] = [];
  const plain: string[] = [];
  let doc: string | undefined;
  for (const statement of program.body) {
    const inner =
      statement.type === 'ExportNamedDeclaration' && statement.declaration
        ? statement.declaration
        : statement;
    if (!declaredKinds(inner)?.names.includes(local)) {
      continue;
    }
    // the doc is the block comment that ends where this statement starts
    const own = all.find(
      (c) =>
        c.type === 'Block' &&
        c.value.startsWith('*') &&
        c.end <= statement.start &&
        source.slice(c.end, statement.start).trim() === ''
    );
    if (own && doc === undefined) {
      doc = cleanDoc(own.value);
    }
    const whole = source.slice(statement.start, statement.end);
    // cut back to front so each offset is still where it was read
    let bare = whole;
    const inside = all
      .filter((c) => c.start >= statement.start && c.end <= statement.end)
      .toSorted((a, b) => b.start - a.start);
    for (const c of inside) {
      bare = bare.slice(0, c.start - statement.start) + bare.slice(c.end - statement.start);
    }
    // a comment on a line of its own leaves a line of its own behind
    bare = bare.replace(/\n[ \t]*(?=\n)/g, '');
    signatures.push(comments ? whole : bare);
    plain.push(bare);
  }
  if (signatures.length === 0) {
    return undefined;
  }
  return {
    doc,
    signature: withoutBundlerSuffixes(
      signatures.join('\n'),
      topLevelNames(file),
      plain.join('\n'),
      local
    ),
  };
}

/**
 * Every public name an installed `@ttylabs/sigil` exports, for "did you mean".
 *
 * @param directory - The package directory.
 * @returns The names, sorted, `default` left out.
 */
export function exportedNames(directory: string): string[] {
  freshen(directory);
  const names = new Set<string>();
  for (const entry of entries(directory)) {
    if (isInternal(entry.subpath)) {
      continue;
    }
    for (const name of declaredExports(entry.declarations).keys()) {
      if (name !== 'default') {
        names.add(name);
      }
    }
  }
  return [...names].sort();
}

/**
 * The nearest export to a name that is not one, or nothing where that is ambiguous.
 *
 * @param directory - The package directory.
 * @param typed - What was asked for.
 * @returns The export it was probably meant to be.
 */
export function suggestName(directory: string, typed: string): string | undefined {
  return nearMiss(typed, exportedNames(directory), (name) => name);
}

/**
 * Looks one name up.
 *
 * `./internal/*` is for the toolchain and outside semver, so it answers nothing: an agent
 * that imported what this finds would break on the next release. Two subpaths that
 * re-export one binding are one declaration with two subpaths, and two declarations that
 * happen to share a spelling -- `DiffOptions` on two subpaths -- are two answers.
 *
 * @param directory - The package directory.
 * @param name - The export, as it is spelled.
 * @param options - `comments` keeps the JSDoc inside the signature, where it describes the members.
 * @returns Every declaration of the name, which is none for a name that is not exported.
 */
export function lookup(
  directory: string,
  name: string,
  options: { comments?: boolean } = {}
): ApiDeclaration[] {
  freshen(directory);
  const groups = new Map<string, { kind: Kind; subpaths: string[] }>();
  for (const entry of entries(directory)) {
    if (isInternal(entry.subpath)) {
      continue;
    }
    const kind = declaredExports(entry.declarations).get(name);
    if (kind === undefined || name === 'default') {
      continue;
    }
    const origin = declaredOrigins(entry.declarations).get(name) ?? `${entry.subpath}#${name}`;
    const group = groups.get(origin) ?? groups.set(origin, { kind, subpaths: [] }).get(origin)!;
    group.subpaths.push(entry.subpath);
  }
  if (groups.size === 0) {
    return [];
  }

  const documented = sectionsOf(directory);
  const found: ApiDeclaration[] = [];
  for (const [origin, { kind, subpaths }] of groups) {
    const at = origin.lastIndexOf('#');
    const file = origin.slice(0, at);
    const local = origin.slice(at + 1);
    // a name taken from outside the package or a namespace re-export has no declaration here
    const text =
      local !== '*' && existsSync(file)
        ? written(file, local, options.comments === true)
        : undefined;

    const sections: DocSection[] = [];
    for (const subpath of subpaths) {
      for (const section of documented.get(`${subpath}:${name}`) ?? []) {
        // a heading whose content is all in its subsections is found for the name it names and
        // has no text of its own, which would rank first and print as an empty excerpt. One
        // section found under several subpaths is one object, and two whose headings only read
        // the same are two, so a repeat is found by identity rather than by heading
        if (section.text.trim() !== '' && !sections.includes(section)) {
          sections.push(section);
        }
      }
    }
    // the section that is about the name is the one that says it most, and a heading that
    // names it counts for more than a use; `toSorted()` is stable, so ties keep page order
    const word = new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`, 'g');
    // a heading that is about the name writes it as code, or is nothing else: "A text area"
    // is not about `text()`
    const escaped = name.replaceAll('$', '\\$');
    const named = new RegExp(`^\`?${escaped}(?:\\(\\))?\`?$|\`${escaped}(?:\\(\\))?\``);
    const relevance = (section: DocSection): number =>
      (named.test(section.trail.at(-1) ?? '') ? 100 : 0) + (section.text.match(word)?.length ?? 0);

    found.push({
      declaredAs: text !== undefined && local !== name ? local : null,
      doc: text?.doc ?? null,
      imports: subpaths.map((subpath) => specifier(subpath)),
      kind,
      sections: sections.toSorted((a, b) => relevance(b) - relevance(a)),
      signature: text?.signature ?? null,
      subpaths,
    });
  }
  return found;
}

/** One export of a subpath. */
export interface ApiExport {
  readonly kind: Kind;
  readonly name: string;
  /** The first sentence of its JSDoc. `null` where there is none. */
  readonly summary: string | null;
}

/** What one subpath exports. */
export interface ApiSubpath {
  /** The specifier an app writes to import from it. */
  readonly import: string;
  /** Everything it exports, by name. */
  readonly exports: readonly ApiExport[];
  /** The `exports` key: `.` or `./signals`. */
  readonly subpath: string;
}

/** The first sentence of a JSDoc block, on one line. */
function summaryOf(doc: string | undefined): string | null {
  if (doc === undefined) {
    return null;
  }
  // the first paragraph, and in it up to the first full stop that is followed by a space
  const paragraph = doc
    .split(/\n\s*\n/)[0]!
    .replace(/\s*\n\s*/g, ' ')
    .trim();
  return paragraph.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? (paragraph === '' ? null : paragraph);
}

/**
 * The subpaths an app can import from: every entry but `./internal/*`.
 *
 * @param directory - The package directory.
 * @returns The `exports` keys, sorted.
 */
export function publicSubpaths(directory: string): string[] {
  return entries(directory)
    .filter((entry) => !isInternal(entry.subpath))
    .map((entry) => entry.subpath);
}

/**
 * The subpath an argument names: `./components`, `@ttylabs/sigil/components`, or `.` and
 * `@ttylabs/sigil` for the root. A name never starts with a dot or an `@`, which is what
 * tells the two questions apart.
 *
 * @param query - What was typed.
 * @returns The `exports` key it spells, or `undefined` for an argument that is a name.
 */
export function subpathQuery(query: string): string | undefined {
  const bare = query.length > 1 ? query.replace(/\/+$/, '') : query;
  if (bare === '.' || bare.startsWith('./')) {
    return bare;
  }
  return bare.startsWith('@') ? subpathOf(bare) : undefined;
}

/**
 * Lists what a subpath exports.
 *
 * `./internal/*` answers nothing, for the reason `lookup()` does.
 *
 * @param directory - The package directory.
 * @param subpath - An `exports` key.
 * @returns The listing, or `undefined` for a key that is not a public subpath.
 */
export function listSubpath(directory: string, subpath: string): ApiSubpath | undefined {
  freshen(directory);
  const entry = entries(directory).find((one) => one.subpath === subpath);
  if (entry === undefined || isInternal(subpath)) {
    return undefined;
  }
  const origins = declaredOrigins(entry.declarations);
  const found: ApiExport[] = [];
  for (const [name, kind] of declaredExports(entry.declarations)) {
    if (name === 'default') {
      continue;
    }
    const origin = origins.get(name) ?? `${subpath}#${name}`;
    const at = origin.lastIndexOf('#');
    const file = origin.slice(0, at);
    const local = origin.slice(at + 1);
    const text = local !== '*' && existsSync(file) ? written(file, local, false) : undefined;
    found.push({ kind, name, summary: summaryOf(text?.doc) });
  }
  found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { exports: found, import: specifier(subpath), subpath };
}

/**
 * The nearest public subpath to one that is not, or nothing where that is ambiguous.
 *
 * @param directory - The package directory.
 * @param typed - What was asked for, as a subpath.
 * @returns The subpath it was probably meant to be.
 */
export function suggestSubpath(directory: string, typed: string): string | undefined {
  return nearMiss(typed, publicSubpaths(directory), (subpath) => subpath);
}
