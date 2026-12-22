import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import {
  parseSync,
  type ModuleExportName,
  type Statement,
  type TSModuleDeclaration,
} from 'oxc-parser';

/**
 * What an installed `@ttylabs/sigil` exports, and where its documentation says so.
 *
 * Two readers of one package, over one definition: `sigil api` asks it what a name is
 * (`lookup.ts`), and `test/api-surface.test.ts` asks it whether every name is decided.
 * They are the same questions -- which names does this entry export, as a value or a
 * type, declared where, and which section of the README or a guide shows it as code for
 * which subpath -- and a second reader of any of them is how two answers come to disagree.
 *
 * - **In the declarations**, by parsing each entry's `.d.mts` and following a name
 *   through the chunks it is re-exported from to the declaration it names, which
 *   is the only way to say whether it is a value or a type: the emitter writes
 *   `export { ButtonProps, Button }` with no `type` on either.
 * - **In what an app is told**, by reading the code the README and `docs/` show.
 *
 * Every function that reads a package takes its directory, so the test hands it the
 * workspace's and the command hands it whichever the app resolves.
 */

/** One entry in the `exports` map. */
export interface Entry {
  /** The declaration file, absolute. */
  readonly declarations: string;
  /** The built module, absolute. */
  readonly module: string;
  /** The key in `exports`: `.` or `./ansi`. */
  readonly subpath: string;
}

interface ExportTarget {
  readonly default?: string;
  readonly types?: string;
}

/**
 * Every subpath the runtime publishes that has code behind it: the `exports`
 * map, less `./package.json`.
 *
 * @param pkg - The package directory.
 * @returns The entries, sorted by subpath.
 */
export function entries(pkg: string): Entry[] {
  const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf-8')) as {
    exports: Record<string, ExportTarget | string>;
  };
  const found: Entry[] = [];
  for (const [subpath, target] of Object.entries(manifest.exports)) {
    // `./package.json` maps to a string, and a string is a file rather than a module
    if (typeof target === 'string') {
      continue;
    }
    if (target.default === undefined || target.types === undefined) {
      throw new Error(`${subpath} has no \`default\` and \`types\` in the exports map`);
    }
    found.push({
      declarations: resolve(pkg, target.types),
      module: resolve(pkg, target.default),
      subpath,
    });
  }
  return found.sort((a, b) => a.subpath.localeCompare(b.subpath));
}

/** Whether a subpath is outside semver: `./internal/*`, which is for `@ttylabs/cli` alone. */
export function isInternal(subpath: string): boolean {
  return subpath.startsWith('./internal/');
}

/** The specifier an app writes for a subpath. */
export function specifier(subpath: string): string {
  return subpath === '.' ? '@ttylabs/sigil' : `@ttylabs/sigil/${subpath.slice(2)}`;
}

/** The subpath a specifier names, or `undefined` for one that is not this package's. */
export function subpathOf(source: string): string | undefined {
  if (source === '@ttylabs/sigil') {
    return '.';
  }
  return source.startsWith('@ttylabs/sigil/')
    ? `./${source.slice('@ttylabs/sigil/'.length)}`
    : undefined;
}

/** What a name is: a value, which the runtime has, or a type, which erases. */
export type Kind = 'type' | 'value';

/**
 * Whether a namespace has anything at run time. One that holds only types erases to
 * nothing, and `JSX` is exactly that: declaring it is how `./jsx-runtime` tells
 * TypeScript what a `.tsx` is checked against.
 */
function instantiated(body: TSModuleDeclaration['body']): boolean {
  if (!body || body.type !== 'TSModuleBlock') {
    return true;
  }
  return body.body.some((inner) => {
    const statement =
      inner.type === 'ExportNamedDeclaration' && inner.declaration ? inner.declaration : inner;
    if (
      statement.type === 'TSInterfaceDeclaration' ||
      statement.type === 'TSTypeAliasDeclaration'
    ) {
      return false;
    }
    return statement.type === 'TSModuleDeclaration' ? instantiated(statement.body) : true;
  });
}

/** The kind of a declaration statement, or `undefined` for one that declares nothing. */
export function declaredKinds(statement: Statement): { kind: Kind; names: string[] } | undefined {
  switch (statement.type) {
    case 'TSInterfaceDeclaration':
    case 'TSTypeAliasDeclaration':
      return { kind: 'type', names: [statement.id.name] };
    case 'ClassDeclaration':
    case 'FunctionDeclaration':
    case 'TSDeclareFunction':
    case 'TSEnumDeclaration':
      return statement.id ? { kind: 'value', names: [statement.id.name] } : undefined;
    case 'TSModuleDeclaration':
      return statement.id.type === 'Identifier'
        ? { kind: instantiated(statement.body) ? 'value' : 'type', names: [statement.id.name] }
        : undefined;
    case 'VariableDeclaration': {
      const names: string[] = [];
      for (const declarator of statement.declarations) {
        if (declarator.id.type === 'Identifier') {
          names.push(declarator.id.name);
        }
      }
      return { kind: 'value', names };
    }
    default:
      return undefined;
  }
}

/** What a module-export name is spelled as: an identifier, or a string literal. */
export function nameOf(name: ModuleExportName): string {
  return name.type === 'Identifier' ? name.name : name.value;
}

/** What one declaration file exports: each name's kind, and the binding it names. */
interface Declarations {
  readonly kinds: Map<string, Kind>;
  /**
   * Each exported name, with where it is declared: the declaration file and the local
   * name there, or the package specifier and name for one that came from outside.
   * Two subpaths whose export of one spelling has one origin export one binding.
   */
  readonly origins: Map<string, string>;
}

/** A declaration file's exports, by file. */
const cache = new Map<string, Declarations>();

/**
 * Forgets every declaration file read so far, for a long-lived process that finds the
 * package it read has been replaced in place.
 */
export function forgetDeclarations(): void {
  cache.clear();
}

/** The files being read now, so a cycle of re-exports is named rather than recursed into. */
const reading = new Set<string>();

/** The declaration file a relative specifier from a declaration file names. */
function target(from: string, source: string): string {
  const file = resolve(dirname(from), source.replace(/\.mjs$/, '.d.mts'));
  if (!source.startsWith('.') || !existsSync(file)) {
    // a name that came from outside the package would be a value or a type there and
    // nowhere here, and guessing is how this test comes to pass over a dropped export
    throw new Error(`${from} takes a name from ${source}, which is not a declaration file here`);
  }
  return file;
}

/**
 * The names a declaration file exports, each as a value or a type.
 *
 * A name that is both -- an interface and a constant of one name -- is a value,
 * because the runtime has one.
 *
 * @param file - A `.d.mts`, absolute.
 * @returns The exports.
 */
export function declaredExports(file: string): Map<string, Kind> {
  return declarations(file).kinds;
}

/**
 * Where each name a declaration file exports is declared, following re-exports through
 * the chunks to the declaration itself, so two barrels that re-export one binding give
 * it one origin and two unrelated declarations of one spelling give two.
 *
 * @param file - A `.d.mts`, absolute.
 * @returns Each exported name's origin.
 */
export function declaredOrigins(file: string): Map<string, string> {
  return declarations(file).origins;
}

/** A declaration file's exports, read once and cached. */
function declarations(file: string): Declarations {
  const cached = cache.get(file);
  if (cached) {
    return cached;
  }
  if (reading.has(file)) {
    throw new Error(`${file} is read while it is being read: its exports lead back to itself`);
  }
  reading.add(file);
  // in a `finally`, because the reader throws on purpose, and a file left marked
  // would make the next read that reaches it report a cycle that is not there
  try {
    const found = readDeclarations(file);
    cache.set(file, found);
    return found;
  } finally {
    reading.delete(file);
  }
}

/**
 * What one declaration file exports, read once `declaredExports()` has marked it.
 *
 * @param file - The `.d.mts` file.
 * @returns Each exported name, and whether it is a value or a type.
 */
function readDeclarations(file: string): Declarations {
  const { errors, program } = parseSync(file, readFileSync(file, 'utf-8'), { lang: 'dts' });
  if (errors.length > 0) {
    throw new Error(`${file} does not parse: ${errors[0]!.message}`);
  }

  const locals = new Map<string, Set<Kind>>();
  const imported = new Map<string, { kind: Kind; name: string; source: string }>();
  const found = new Map<string, Kind>();
  const origins = new Map<string, string>();

  const add = (name: string, kind: Kind, origin: string): void => {
    // a value beats a type of the same name
    if (found.get(name) !== 'value') {
      found.set(name, kind);
      origins.set(name, origin);
    }
  };

  /** Where a name another file exports is declared. */
  const originIn = (source: string, name: string): string =>
    source.startsWith('.')
      ? (declaredOrigins(target(file, source)).get(name) ?? `${source}#${name}`)
      : `${source}#${name}`;

  /** Where a name this file declares or imports is declared. */
  const originOf = (name: string): string => {
    if (locals.has(name)) {
      return `${file}#${name}`;
    }
    const via = imported.get(name);
    return via ? originIn(via.source, via.name) : `${file}#${name}`;
  };
  const declare = (statement: Statement): void => {
    const declared = declaredKinds(statement);
    if (declared) {
      for (const name of declared.names) {
        (locals.get(name) ?? locals.set(name, new Set()).get(name)!).add(declared.kind);
      }
    }
  };

  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      for (const specifier of statement.specifiers) {
        const kind: Kind = statement.importKind === 'type' ? 'type' : 'value';
        if (specifier.type === 'ImportSpecifier') {
          imported.set(specifier.local.name, {
            kind: specifier.importKind === 'type' ? 'type' : kind,
            name: nameOf(specifier.imported),
            source: statement.source.value,
          });
        } else if (specifier.type === 'ImportDefaultSpecifier') {
          imported.set(specifier.local.name, {
            kind,
            name: 'default',
            source: statement.source.value,
          });
        }
      }
    } else if (statement.type === 'ExportNamedDeclaration' && statement.declaration) {
      declare(statement.declaration);
      const declared = declaredKinds(statement.declaration);
      for (const name of declared?.names ?? []) {
        add(name, declared!.kind, `${file}#${name}`);
      }
    } else {
      declare(statement);
    }
  }

  /** What a name in this file is, following an import to the file it came from. */
  const resolveLocal = (name: string): Kind => {
    const own = locals.get(name);
    if (own) {
      return own.has('value') ? 'value' : 'type';
    }
    const via = imported.get(name);
    if (!via) {
      throw new Error(`${file} exports ${name}, which it neither declares nor imports`);
    }
    if (via.kind === 'type') {
      return 'type';
    }
    const kind = declaredExports(target(file, via.source)).get(via.name);
    if (!kind) {
      throw new Error(`${file} imports ${via.name} from ${via.source}, which does not export it`);
    }
    return kind;
  };

  for (const statement of program.body) {
    if (statement.type === 'ExportNamedDeclaration' && !statement.declaration) {
      for (const specifier of statement.specifiers) {
        const local = nameOf(specifier.local);
        const asType = statement.exportKind === 'type' || specifier.exportKind === 'type';
        if (statement.source) {
          const kind = declaredExports(target(file, statement.source.value)).get(local);
          if (!kind) {
            throw new Error(
              `${file} re-exports ${local} from ${statement.source.value}, which does not export it`
            );
          }
          add(
            nameOf(specifier.exported),
            asType ? 'type' : kind,
            originIn(statement.source.value, local)
          );
        } else {
          add(nameOf(specifier.exported), asType ? 'type' : resolveLocal(local), originOf(local));
        }
      }
    } else if (statement.type === 'ExportAllDeclaration') {
      const source = target(file, statement.source.value);
      const from = declaredExports(source);
      // `export type *` brings every name in as a type, a value included, and so does the
      // namespace of `export type * as ns`: a TypeScript app cannot use either as a value
      const asType = statement.exportKind === 'type';
      if (statement.exported) {
        add(nameOf(statement.exported), asType ? 'type' : 'value', `${source}#*`);
      } else {
        const fromOrigins = declaredOrigins(source);
        for (const [name, kind] of from) {
          if (name !== 'default') {
            add(name, asType ? 'type' : kind, fromOrigins.get(name)!);
          }
        }
      }
    } else if (
      statement.type === 'TSExportAssignment' ||
      (statement.type === 'ExportNamedDeclaration' &&
        statement.declaration?.type === 'TSImportEqualsDeclaration')
    ) {
      // `export = f` and `export import a = b.c` say what is exported by a rule this reader
      // does not follow, and an export that went unread is one that could not be checked
      throw new Error(`${file} uses a form of export this reader does not follow`);
    } else if (statement.type === 'ExportDefaultDeclaration') {
      const declaration = statement.declaration;
      if (declaration.type === 'Identifier') {
        add('default', resolveLocal(declaration.name), originOf(declaration.name));
      } else {
        add(
          'default',
          declaration.type === 'TSInterfaceDeclaration' ? 'type' : 'value',
          `${file}#default`
        );
      }
    }
  }
  return { kinds: found, origins };
}

/** The names an entry's declarations export as values. */
export function declaredValues(entry: Entry): string[] {
  return [...declaredExports(entry.declarations)]
    .filter(([, kind]) => kind === 'value')
    .map(([name]) => name)
    .sort();
}

/**
 * The names an entry's declarations export as types and not as values: an interface, a
 * type alias, a namespace of types alone, and `export type` of anything.
 *
 * A name that is both a type and a value is a value here, as `declaredExports()` reads
 * it, and the value check already asks about it.
 */
export function declaredTypes(entry: Entry): string[] {
  return [...declaredExports(entry.declarations)]
    .filter(([name, kind]) => kind === 'type' && name !== 'default')
    .map(([name]) => name)
    .sort();
}

/** Every file under `dir` with this extension, in a stable order. */
export function filesUnder(dir: string, extension: string): string[] {
  const found: string[] = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory()) {
      found.push(...filesUnder(path, extension));
    } else if (item.name.endsWith(extension)) {
      found.push(path);
    }
  }
  return found.sort();
}

/** An identifier, as a name in code is spelled. */
const IDENTIFIER = /[A-Za-z_$][\w$]*/g;

/** A fenced block, or one prose block: a paragraph, a list item, a heading, a table row. */
type Block =
  | {
      kind: 'fence';
      /** The marker's character, a backtick or a `~`, which only the same one closes. */
      char: string;
      /** What follows the opening marker: `ts`. */
      info: string;
      /** How many of `char` opened it, which only as many or more close. */
      length: number;
      lines: string[];
    }
  | { kind: 'prose'; text: string };

/**
 * Whether one subpath is the other, or an extension of it.
 *
 * `./components` and `./components/spinner` are one entry and a child of it.
 * `./layout` and `./style` are not. The root is neither an extension of a
 * subpath nor a subpath of one: an import from `@ttylabs/sigil` under
 * `./layout` does not make that section about the root.
 *
 * @param a - A subpath.
 * @param b - A subpath.
 * @returns Whether either contains the other.
 */
function relatedSubpath(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const left = a === '.' ? '' : a.slice(2);
  const right = b === '.' ? '' : b.slice(2);
  // `.` slices to `''`. It is related only to itself, which the equality above
  // already answered, so an empty side is not a prefix of every subpath.
  if (left === '' || right === '') {
    return false;
  }
  return left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

/**
 * An import makes a section about its subpath only when no heading in the chain
 * names a different one. A spinner section under `./components` still imports
 * `./components/spinner`. A layout section that imports `declare` from `./style`
 * does not become about `./style`.
 *
 * @param subpath - The imported subpath.
 * @param headings - Subpaths the headings above and here name.
 * @returns Whether the import documents the section.
 */
function importCounts(subpath: string, headings: readonly string[]): boolean {
  return headings.every((heading) => relatedSubpath(heading, subpath));
}

/**
 * A fence with the text of its strings and comments blanked, and with a
 * template literal blanked around its `${}` interpolations.
 *
 * A word in a string or a comment is not a name the fence documents for a
 * subpath it only imports. An interpolation is code, so a name there is. What
 * a heading names is asked of the fence as written; this is only for a subpath
 * the fence imports.
 *
 * @param source - The fence.
 * @returns The same text, with quoted and commented stretches turned into spaces.
 */
function withoutQuoted(source: string): string {
  return scanCode(source, 0, 0).out;
}

/**
 * Walks code from `start`, blanking strings and comments.
 *
 * `depth` is how many `{` of a `${}` are still open. At `0` the walk is the
 * fence itself and a `}` is ordinary code. The walk returns when the
 * interpolation that opened it closes.
 *
 * @param source - The fence.
 * @param start - Where this walk begins.
 * @param depth - Unclosed `${` braces.
 * @returns The blanked text and the index the walk stopped at.
 */
function scanCode(source: string, start: number, depth: number): { out: string; i: number } {
  let out = '';
  let i = start;
  while (i < source.length) {
    if (source.startsWith('//', i)) {
      const end = source.indexOf('\n', i);
      const stop = end === -1 ? source.length : end;
      out += ' '.repeat(stop - i);
      i = stop;
      continue;
    }
    if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += ' '.repeat(stop - i);
      i = stop;
      continue;
    }
    const quote = source[i];
    if (quote === "'" || quote === '"') {
      const from = i;
      i += 1;
      while (i < source.length && source[i] !== quote && source[i] !== '\n') {
        i += source[i] === '\\' ? 2 : 1;
      }
      if (i < source.length && source[i] === quote) {
        i += 1;
      }
      out += ' '.repeat(i - from);
      continue;
    }
    if (quote === '`') {
      const templated = scanTemplate(source, i);
      out += templated.out;
      i = templated.i;
      continue;
    }
    if (depth > 0 && quote === '{') {
      depth += 1;
      out += quote;
      i += 1;
      continue;
    }
    if (depth > 0 && quote === '}') {
      depth -= 1;
      out += ' ';
      i += 1;
      if (depth === 0) {
        return { out, i };
      }
      continue;
    }
    out += quote;
    i += 1;
  }
  return { out, i };
}

/**
 * Blanks one template literal, keeping the code inside each `${}`.
 *
 * The string around an interpolation is not a name. The interpolation is, which
 * is where a `ui` template writes the component and its values.
 *
 * @param source - The fence.
 * @param start - The opening backtick.
 * @returns The blanked text and the index just after the template.
 */
function scanTemplate(source: string, start: number): { out: string; i: number } {
  let out = ' ';
  let i = start + 1;
  while (i < source.length) {
    if (source[i] === '\\') {
      const width = i + 1 < source.length ? 2 : 1;
      out += ' '.repeat(width);
      i += width;
      continue;
    }
    if (source.startsWith('${', i)) {
      out += '  ';
      const inner = scanCode(source, i + 2, 1);
      out += inner.out;
      i = inner.i;
      continue;
    }
    if (source[i] === '`') {
      out += ' ';
      return { out, i: i + 1 };
    }
    out += ' ';
    i += 1;
  }
  return { out, i };
}

/** A heading and the blocks that belong to it, down to the next heading of the same rank or higher. */
interface Section {
  level: number;
  /** Subpaths the heading names. Empty when it names none. The root holds the page's, if it has one. */
  named: readonly string[];
  /** Subpaths a value import in this section's own fences names. */
  imports: Set<string>;
  blocks: Block[];
  children: Section[];
  /** The section this one is under: the page's root for a top heading, none for the root. */
  parent?: Section;
}

/**
 * The blocks of a page, in order, split where a span is not allowed to cross.
 *
 * A heading and a table row are one line each. A list item or a blockquote starts
 * a block, and the lines after it are its own. An unclosed fence throws, because
 * everything after it would be read as code and nothing would say so.
 *
 * @param markdown - A page.
 * @returns The blocks.
 */
function markdownBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let prose: string[] = [];
  const endParagraph = (): void => {
    if (prose.length === 0) {
      return;
    }
    blocks.push({ kind: 'prose', text: prose.join('\n') });
    prose = [];
  };
  let fence: { char: string; info: string; length: number; lines: string[] } | undefined;
  for (const line of markdown.split(/\r?\n/)) {
    // a backtick fence's info string holds no backtick, so a line that starts with a span is prose
    const marker = /^\s*(`{3,}(?!.*`)|~{3,})/.exec(line);
    if (fence) {
      if (
        marker &&
        marker[1]![0] === fence.char &&
        marker[1]!.length >= fence.length &&
        /^\s*[`~]+\s*$/.test(line)
      ) {
        blocks.push({ kind: 'fence', ...fence });
        fence = undefined;
      } else {
        fence.lines.push(line);
      }
    } else if (marker) {
      endParagraph();
      fence = {
        char: marker[1]![0]!,
        info: line.slice(line.indexOf(marker[1]!) + marker[1]!.length).trim(),
        length: marker[1]!.length,
        lines: [],
      };
    } else if (line.trim() === '') {
      endParagraph();
    } else if (/^\s*(?:#|\|)/.test(line)) {
      endParagraph();
      blocks.push({ kind: 'prose', text: line });
    } else {
      if (/^\s*(?:[-*+]|\d+[.)])(?:\s|$)|^\s*>/.test(line)) {
        endParagraph();
      }
      prose.push(line);
    }
  }
  if (fence) {
    throw new Error('a code fence is opened and never closed');
  }
  endParagraph();
  return blocks;
}

/** The identifiers in one piece of code. */
function identifiers(code: string): string[] {
  return [...code.matchAll(IDENTIFIER)].map((match) => match[0]);
}

/** The backtick spans of one prose block. A span stays inside its block. */
function spanBodies(text: string): string[] {
  return [...text.matchAll(/(?<!`)(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g)].map((span) => span[2]!);
}

/**
 * The subpath a span spells exactly: `` `sigil/ansi` ``, `` `@ttylabs/sigil/ansi` ``,
 * or the root as `` `sigil` `` or `` `@ttylabs/sigil` ``.
 *
 * A longer span is not one. A path inside a sentence or a URL is not a subpath
 * somebody documented against.
 *
 * @param source - The span's text.
 * @returns The subpath, or `undefined`.
 */
function subpathFromSpan(source: string): string | undefined {
  if (source === '@ttylabs/sigil' || source === 'sigil') {
    return '.';
  }
  const scoped = source.startsWith('@ttylabs/sigil/')
    ? source.slice('@ttylabs/sigil/'.length)
    : source.startsWith('sigil/')
      ? source.slice('sigil/'.length)
      : undefined;
  return scoped !== undefined && /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(scoped)
    ? `./${scoped}`
    : undefined;
}

/** The subpaths the spans of a prose block name. */
function mentionedSubpaths(text: string): string[] {
  const found: string[] = [];
  for (const body of spanBodies(text)) {
    const subpath = subpathFromSpan(body.trim());
    if (subpath) {
      found.push(subpath);
    }
  }
  return found;
}

/**
 * The value imports in a fence, which may span lines. A `type` import is
 * skipped. A namespace import and a default import name nothing: the namespace
 * allowlists the whole subpath through the section, and a default binding is
 * not the export `default`.
 *
 * A statement is one that starts a line. Its clause stops at `;`, at a newline
 * that begins another `import`, or at the first `from` followed by a quote, so
 * a missing semicolon cannot attach a later specifier to an earlier import, and
 * the word `import` in a comment is not one. A line that starts with the word
 * `import` and whose first such `from` names a sigil subpath is still one,
 * which is what a wrapped import is, and a text fence is not told apart from
 * code.
 *
 * @param source - The fence.
 * @returns Each subpath with the names it imports.
 */
function importsIn(source: string): { subpath: string; names: string[] }[] {
  const found: { subpath: string; names: string[] }[] = [];
  const statement = importStatement();
  for (const match of source.matchAll(statement)) {
    if (match[1]) {
      continue;
    }
    const subpath = subpathFromSpan(match[3] ?? match[4] ?? '');
    if (!subpath) {
      continue;
    }
    const clause = match[2] ?? '';
    const names: string[] = [];
    const brace = /^\s*\*\s+as\s+/.test(clause) ? undefined : /\{([^}]*)\}/.exec(clause);
    if (brace) {
      for (const part of brace[1]!.split(',')) {
        const trimmed = part.trim();
        if (trimmed === '' || trimmed.startsWith('type ')) {
          continue;
        }
        const imported = (trimmed.split(/\s+as\s+/)[0] ?? '').trim();
        if (/^[A-Za-z_$][\w$]*$/.test(imported)) {
          names.push(imported);
        }
      }
    }
    found.push({ subpath, names });
  }
  return found;
}

/**
 * An import of `@ttylabs/sigil` that starts a line.
 *
 * The clause stops at the first `from` followed by a quote, so `import x from
 * 'y'` cannot run on into a later `from '@ttylabs/sigil/...'`. A fresh regexp
 * each call: a global one remembers `lastIndex`.
 *
 * @returns The statement pattern.
 */
function importStatement(): RegExp {
  return /(?:^|\n)[ \t]*import\s+(type\b\s+)?((?:(?!\bfrom\s+['"])(?:[^;\n]|\n(?![ \t]*import\b)))*?)\s+from\s+['"](@ttylabs\/sigil(?:\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?)['"]|(?:^|\n)[ \t]*import\s+['"](@ttylabs\/sigil(?:\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?)['"]/g;
}

/**
 * A fence with each sigil import specifier blanked.
 *
 * The specifier is a path. Reading it for identifiers makes the entry's own
 * spelling a documented name: an import from `./components/qrcode` would
 * document `qrcode` on whatever heading the fence sits under. A `from` in a
 * comment is blanked with it; the comment was not an import, and the path's
 * segments are still not names.
 *
 * @param source - The fence.
 * @returns The same text, with those specifiers turned into spaces.
 */
function withoutImportSpecifiers(source: string): string {
  return source.replace(
    /(\bfrom\s+|\bimport\s*\(\s*|(?:^|\n)[ \t]*import\s+)(['"])(@ttylabs\/sigil(?:\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?)\2/g,
    (match, prefix: string) => prefix + ' '.repeat(match.length - prefix.length)
  );
}

/** The heading rank of a one-line block, or `undefined` when it is not a heading. */
function headingLevel(text: string): number | undefined {
  const match = /^(#{1,6})(?:\s|$)/.exec(text);
  return match ? match[1]!.length : undefined;
}

/**
 * The one subpath a guide is about, when its opening paragraph names exactly one
 * and the rest of the introduction does not name another.
 *
 * `testing.md` opens on `@ttylabs/sigil/testing` and every section of it is that
 * subpath. A mention further down the introduction, as `errors.md` makes of
 * `@ttylabs/sigil/signals`, is not the page.
 *
 * @param markdown - A page.
 * @returns The subpath, or `undefined`.
 */
function pageSubpath(markdown: string): string | undefined {
  const introEnd = markdown.search(/^## /m);
  const intro = introEnd === -1 ? markdown : markdown.slice(0, introEnd);
  const prose = intro
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '' && !paragraph.startsWith('#'));
  const lede = prose[0];
  if (!lede) {
    return undefined;
  }
  const named = [...new Set(mentionedSubpaths(lede).filter((subpath) => subpath !== '.'))];
  if (named.length !== 1) {
    return undefined;
  }
  for (const paragraph of prose.slice(1)) {
    if (mentionedSubpaths(paragraph).some((subpath) => subpath !== '.' && subpath !== named[0])) {
      return undefined;
    }
  }
  return named[0];
}

/** The heading tree of a page. The root is the introduction, and a guide's subpath lives there. */
function sections(markdown: string): Section {
  const page = pageSubpath(markdown);
  const root: Section = {
    level: 0,
    named: page === undefined ? [] : [page],
    imports: new Set(),
    blocks: [],
    children: [],
  };
  const stack: Section[] = [root];
  for (const block of markdownBlocks(markdown)) {
    const level = block.kind === 'prose' ? headingLevel(block.text) : undefined;
    if (block.kind !== 'prose' || level === undefined) {
      stack.at(-1)!.blocks.push(block);
      continue;
    }
    const section: Section = {
      level,
      named: [...new Set(mentionedSubpaths(block.text))],
      imports: new Set(),
      blocks: [block],
      children: [],
    };
    while (stack.length > 1 && stack.at(-1)!.level >= level) {
      stack.pop();
    }
    section.parent = stack.at(-1);
    stack.at(-1)!.children.push(section);
    stack.push(section);
  }
  return root;
}

/** Records the subpath of every value import in a section's own fences. */
function collectImports(section: Section): void {
  for (const block of section.blocks) {
    if (block.kind !== 'fence') {
      continue;
    }
    for (const { subpath } of importsIn(block.lines.join('\n'))) {
      section.imports.add(subpath);
    }
  }
  for (const child of section.children) {
    collectImports(child);
  }
}

/** Adds a name under a subpath. `default` is a keyword in every example that has one. */
function add(into: Map<string, Set<string>>, subpath: string, name: string): void {
  if (name === 'default') {
    return;
  }
  let names = into.get(subpath);
  if (!names) {
    names = new Set();
    into.set(subpath, names);
  }
  names.add(name);
}

/**
 * Attributes every code identifier to the subpaths its section is about.
 *
 * A section is about every subpath its heading names and any an ancestor
 * heading names. A value import counts too, unless a heading in that chain
 * names a different subpath: `./components` over `./components/spinner` counts,
 * and `./layout` over `./style` does not. An import's own names are that
 * import's subpath either way. A word in a string or a comment counts for a
 * subpath a heading names, and not for a subpath the fence only imports. A
 * template literal is such a string around its `${}` interpolations, and an
 * interpolation is code. An import specifier is a path and is not read for
 * names, and neither is a span that spells a subpath exactly. A prose block is
 * also about a subpath whose span that block itself holds, so one sentence can
 * name the entry it is documenting without the whole section becoming about
 * it. The other spans in that same block count too. An import in a level-1
 * heading's own blocks is the introduction and is not inherited by later
 * sections.
 *
 * @param section - A heading.
 * @param ancestorNamed - Subpaths the headings above this one name.
 * @param ancestorImports - Subpaths the fences above this one import.
 * @param into - The names, by subpath.
 * @param where - Where each name was found, by `subpath:name`, when the caller wants the sections.
 */
function attribute(
  section: Section,
  ancestorNamed: readonly string[],
  ancestorImports: ReadonlySet<string>,
  into: Map<string, Set<string>>,
  where?: Map<string, Section[]>
): void {
  const record = (subpath: string, name: string): void => {
    add(into, subpath, name);
    if (where && name !== 'default') {
      const at = `${subpath}:${name}`;
      const found = where.get(at);
      if (!found) {
        where.set(at, [section]);
      } else if (!found.includes(section)) {
        found.push(section);
      }
    }
  };
  const headings = [...ancestorNamed, ...section.named];
  const imported = new Set(ancestorImports);
  for (const subpath of section.imports) {
    imported.add(subpath);
  }
  const fromHeading = new Set(headings);
  const fromImport = new Set<string>();
  for (const subpath of imported) {
    if (importCounts(subpath, headings)) {
      fromImport.add(subpath);
    }
  }
  for (const block of section.blocks) {
    if (block.kind === 'fence') {
      const source = block.lines.join('\n');
      for (const { subpath, names } of importsIn(source)) {
        for (const name of names) {
          record(subpath, name);
        }
        if (importCounts(subpath, headings)) {
          fromImport.add(subpath);
        }
      }
      // the specifier is a path: `./components/qrcode` is not the name `qrcode`
      const readable = withoutImportSpecifiers(source);
      const code = new Set(identifiers(withoutQuoted(readable)));
      for (const name of identifiers(readable)) {
        for (const subpath of fromHeading) {
          record(subpath, name);
        }
        if (code.has(name)) {
          for (const subpath of fromImport) {
            record(subpath, name);
          }
        }
      }
      continue;
    }
    const blockTargets = new Set<string>([
      ...fromHeading,
      ...fromImport,
      ...mentionedSubpaths(block.text),
    ]);
    for (const body of spanBodies(block.text)) {
      // `` `@ttylabs/sigil/jsx-runtime` `` names the entry. It does not document `jsx`.
      if (subpathFromSpan(body.trim()) !== undefined) {
        continue;
      }
      for (const name of identifiers(withoutImportSpecifiers(body))) {
        for (const subpath of blockTargets) {
          record(subpath, name);
        }
      }
    }
  }
  // the page title's import is about the introduction, not every section after it
  const carried = section.level === 1 ? ancestorImports : imported;
  for (const child of section.children) {
    attribute(child, headings, carried, into, where);
  }
}

/**
 * Every identifier the code in a Markdown page shows: inside a fenced block, or
 * inside a backtick span anywhere else.
 *
 * Prose is not read. A name that a sentence merely uses as a word -- `text`,
 * `build` -- is not documented by it, and a name in a code span is one somebody
 * chose to write as a name.
 *
 * @param markdown - A page.
 * @returns The identifiers.
 */
export function codeIdentifiers(markdown: string): Set<string> {
  const found = new Set<string>();
  for (const block of markdownBlocks(markdown)) {
    const pieces = block.kind === 'fence' ? block.lines : spanBodies(block.text);
    for (const piece of pieces) {
      for (const name of identifiers(piece)) {
        found.add(name);
      }
    }
  }
  return found;
}

/** The README and the guides, which are what a name has to be written in. */
function documentationPages(pkg: string): string[] {
  // a package installed without its README or `docs/` has fewer pages and no error: the
  // declarations answer without them
  const docs = join(pkg, 'docs');
  return [
    ...(existsSync(join(pkg, 'README.md')) ? [join(pkg, 'README.md')] : []),
    ...(existsSync(docs) ? filesUnder(docs, '.md') : []),
  ];
}

/**
 * Every name the README and the guides show as code, on any subpath.
 *
 * The size of this set is what says the reader found the pages. Which subpath a
 * name is documented for is `documentedBySubpath()`.
 *
 * `default` is left out: it is a keyword in every example that has one, so
 * finding it says nothing about the export of that name.
 *
 * @param pkg - The package directory.
 * @returns The names.
 */
export function documentedNames(pkg: string): Set<string> {
  const found = new Set<string>();
  for (const page of documentationPages(pkg)) {
    for (const name of codeIdentifiers(readFileSync(page, 'utf-8'))) {
      found.add(name);
    }
  }
  found.delete('default');
  return found;
}

/**
 * The names one page documents, by the subpath the section they sit in is about.
 *
 * @param markdown - A page.
 * @returns Subpath to names.
 */
export function documentedIn(markdown: string): Map<string, Set<string>> {
  const root = sections(markdown);
  collectImports(root);
  const found = new Map<string, Set<string>>();
  attribute(root, [], new Set(), found);
  return found;
}

/**
 * The names the README and the guides document, by subpath.
 *
 * A name written under one subpath is not documented for another subpath that
 * happens to export it. A page is merged by union: a name documented for a
 * subpath on any page is documented for it.
 *
 * @param pkg - The package directory.
 * @returns Subpath to names.
 */
export function documentedBySubpath(pkg: string): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const page of documentationPages(pkg)) {
    for (const [subpath, names] of documentedIn(readFileSync(page, 'utf-8'))) {
      for (const name of names) {
        add(found, subpath, name);
      }
    }
  }
  return found;
}

/** One section of the README or a guide that shows a name as code. */
export interface DocSection {
  /** The page, relative to the package and written with `/`: `docs/signals.md`. */
  readonly page: string;
  /** The text of the section, without its subsections, as Markdown. */
  readonly text: string;
  /** The headings from the page's top one down to this section's own. Empty for an introduction. */
  readonly trail: readonly string[];
}

/** A heading block's words, without its `#` marks. */
function headingText(block: string): string {
  return block
    .replace(/^#{1,6}\s*/, '')
    .replace(/\s+#+\s*$/, '')
    .trim();
}

/** Whether a prose block is a table row or a list item, which a blank line would split. */
function isRow(text: string): boolean {
  return /^\s*(?:\||[-*+]\s|\d+[.)]\s)/.test(text);
}

/** A section's own blocks as Markdown, its heading excluded. */
function sectionText(section: Section): string {
  let out = '';
  let previous: Block | undefined;
  for (const [index, block] of section.blocks.entries()) {
    if (index === 0 && section.level > 0) {
      // the heading, which the trail says
      previous = block;
      continue;
    }
    // a fence is written back with the marker it was opened with, since a `~~~` block or a
    // four-backtick one holding a three-backtick one would close early on three backticks
    const marker = block.kind === 'fence' ? block.char.repeat(block.length) : '';
    const text =
      block.kind === 'fence'
        ? `${marker}${block.info}\n${block.lines.join('\n')}\n${marker}`
        : block.text;
    const tight =
      previous?.kind === 'prose' && block.kind === 'prose' && isRow(previous.text) && isRow(text);
    out += out === '' ? text : `${tight ? '\n' : '\n\n'}${text}`;
    previous = block;
  }
  return out;
}

/** The headings above a section and its own, outermost first. */
function trailOf(section: Section): string[] {
  const trail: string[] = [];
  for (let at: Section | undefined = section; at && at.level > 0; at = at.parent) {
    const heading = at.blocks[0];
    trail.unshift(heading?.kind === 'prose' ? headingText(heading.text) : '');
  }
  return trail;
}

/**
 * The sections of the README and the guides that show each name as code, by the subpath
 * the section is about: `documentedBySubpath()` with the place each name was found.
 *
 * It is the same pass, so a name is here under exactly the subpaths it is documented for
 * there.
 *
 * One section found under several subpaths is one object under each of them, so a caller
 * tells sections apart by identity: two sections whose headings read the same are two.
 *
 * @param pkg - The package directory.
 * @returns Sections, by `subpath:name`, in page order.
 */
export function documentedSections(pkg: string): Map<string, DocSection[]> {
  const found = new Map<string, DocSection[]>();
  for (const page of documentationPages(pkg)) {
    const root = sections(readFileSync(page, 'utf-8'));
    collectImports(root);
    const where = new Map<string, Section[]>();
    attribute(root, [], new Set(), new Map(), where);
    const name = relative(pkg, page).split(sep).join('/');
    const made = new Map<Section, DocSection>();
    for (const [at, list] of where) {
      const into = found.get(at) ?? found.set(at, []).get(at)!;
      for (const section of list) {
        let doc = made.get(section);
        if (!doc) {
          doc = { page: name, text: sectionText(section), trail: trailOf(section) };
          made.set(section, doc);
        }
        into.push(doc);
      }
    }
  }
  return found;
}
