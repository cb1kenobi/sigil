import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  parseSync,
  type ModuleExportName,
  type Statement,
  type TSModuleDeclaration,
} from 'oxc-parser';

/**
 * What `@ttylabs/sigil` exports, read three ways, for `api-surface.test.ts`.
 *
 * - **At run time**, by importing each built entry and asking for its names.
 * - **In the declarations**, by parsing each entry's `.d.mts` and following a name
 *   through the chunks it is re-exported from to the declaration it names, which
 *   is the only way to say whether it is a value or a type: the emitter writes
 *   `export { ButtonProps, Button }` with no `type` on either.
 * - **In what an app is told**, by reading the code the README and `docs/` show.
 *
 * It is a module of its own rather than the body of the test so that a scratch
 * script can ask the same questions the test does. A second reader of "which
 * names does this entry export" is how two answers to it come to disagree.
 */

const here = dirname(fileURLToPath(import.meta.url));

/** The runtime's package directory. */
export const pkg: string = resolve(here, '../../sigil');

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
 * @returns The entries, sorted by subpath.
 */
export function entries(): Entry[] {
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

/**
 * The names a built entry exports at run time.
 *
 * @param entry - The entry.
 * @returns Its namespace's keys, `default` among them.
 */
export async function runtimeNames(entry: Entry): Promise<string[]> {
  const module = (await import(pathToFileURL(entry.module).href)) as Record<string, unknown>;
  return Object.keys(module).sort();
}

type Kind = 'type' | 'value';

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
function declaredKinds(statement: Statement): { kind: Kind; names: string[] } | undefined {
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
function nameOf(name: ModuleExportName): string {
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
function filesUnder(dir: string, extension: string): string[] {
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

/** What a copied component takes from the runtime. */
export interface RegistryImports {
  /** Subpaths a component imports a whole namespace of, which allowlists every name on it. */
  readonly namespaces: ReadonlySet<string>;
  /** Each subpath, with the names a component imports from it as values. */
  readonly names: ReadonlyMap<string, ReadonlySet<string>>;
  /** Every `internal/*` specifier a component imports, with the file that does. */
  readonly internal: readonly string[];
  /**
   * Each subpath, with the names a component imports from it as types, by
   * `import type`, `import { type X }` or `export type`. Kept apart from `names` so that a
   * type import does not settle a value of the same spelling.
   */
  readonly types: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * What the generated registry imports from the runtime, read off the parsed
 * modules rather than their text: a docblock shows `import { Button } from
 * '@ttylabs/sigil/components/button'` as the example it is, and that is not an
 * import.
 *
 * @param dir - The registry to read; the generated one unless a test hands it another.
 * @returns The names, by subpath.
 */
export function registryImports(dir: string = join(pkg, 'registry')): RegistryImports {
  const names = new Map<string, Set<string>>();
  const types = new Map<string, Set<string>>();
  const namespaces = new Set<string>();
  const internal: string[] = [];

  const files = filesUnder(dir, '.ts');
  if (files.length === 0) {
    // an empty registry allowlists nothing and passes the check for internal imports
    throw new Error(`${dir} has no component in it: run \`pnpm build\``);
  }

  for (const file of files) {
    const source = readFileSync(file, 'utf-8');
    const { errors, program } = parseSync(file, source);
    if (errors.length > 0) {
      // a file that did not parse has no imports to read, which reads as having none
      throw new Error(`${file} does not parse: ${errors[0]!.message}`);
    }
    const from = (
      specifierText: string,
      name: string | undefined,
      asType: boolean = false
    ): void => {
      const subpath = subpathOf(specifierText);
      if (subpath === undefined) {
        return;
      }
      if (name === undefined) {
        // `import type * as ns` is a namespace of types, which settles no value
        if (!asType) {
          namespaces.add(subpath);
        }
      } else {
        const into = asType ? types : names;
        (into.get(subpath) ?? into.set(subpath, new Set()).get(subpath)!).add(name);
      }
    };

    for (const statement of program.body) {
      // asked of every import and re-export whatever its kind: a type import of
      // `internal/*` breaks the app's own type check just as a value import does
      if (
        (statement.type === 'ImportDeclaration' ||
          statement.type === 'ExportNamedDeclaration' ||
          statement.type === 'ExportAllDeclaration') &&
        statement.source &&
        isInternal(subpathOf(statement.source.value) ?? '')
      ) {
        internal.push(`${file.slice(dir.length + 1)} imports ${statement.source.value}`);
      }

      if (statement.type === 'ImportDeclaration') {
        const text = statement.source.value;
        const wholeType = statement.importKind === 'type';
        // `import '@ttylabs/sigil/x'` for its effect has no specifiers and records nothing:
        // it names no binding, so it decides no name on the subpath
        for (const item of statement.specifiers) {
          if (item.type === 'ImportSpecifier') {
            from(text, nameOf(item.imported), wholeType || item.importKind === 'type');
          } else if (item.type === 'ImportDefaultSpecifier') {
            from(text, 'default', wholeType);
          } else {
            from(text, undefined, wholeType);
          }
        }
      } else if (
        (statement.type === 'ExportNamedDeclaration' ||
          statement.type === 'ExportAllDeclaration') &&
        statement.source
      ) {
        const text = statement.source.value;
        const wholeType = statement.exportKind === 'type';
        if (statement.type === 'ExportAllDeclaration') {
          from(text, undefined, wholeType);
        } else {
          for (const item of statement.specifiers) {
            from(text, nameOf(item.local), wholeType || item.exportKind === 'type');
          }
        }
      }
    }

    // `await import('@ttylabs/sigil/internal/x')` is the one other way in, and it is a call
    for (const match of source.matchAll(
      /\bimport\s*\(\s*['"`](@ttylabs\/sigil\/internal\/[^'"`]*)/g
    )) {
      internal.push(`${file.slice(dir.length + 1)} imports ${match[1]}`);
    }
  }

  return { internal, names, namespaces, types };
}

/** An identifier, as a name in code is spelled. */
const IDENTIFIER = /[A-Za-z_$][\w$]*/g;

/** A fenced block, or one prose block: a paragraph, a list item, a heading, a table row. */
type Block = { kind: 'fence'; lines: string[] } | { kind: 'prose'; text: string };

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
  let fence: { char: string; length: number; lines: string[] } | undefined;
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
        blocks.push({ kind: 'fence', lines: fence.lines });
        fence = undefined;
      } else {
        fence.lines.push(line);
      }
    } else if (marker) {
      endParagraph();
      fence = { char: marker[1]![0]!, length: marker[1]!.length, lines: [] };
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
 */
function attribute(
  section: Section,
  ancestorNamed: readonly string[],
  ancestorImports: ReadonlySet<string>,
  into: Map<string, Set<string>>
): void {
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
          add(into, subpath, name);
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
          add(into, subpath, name);
        }
        if (code.has(name)) {
          for (const subpath of fromImport) {
            add(into, subpath, name);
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
          add(into, subpath, name);
        }
      }
    }
  }
  // the page title's import is about the introduction, not every section after it
  const carried = section.level === 1 ? ancestorImports : imported;
  for (const child of section.children) {
    attribute(child, headings, carried, into);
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
function documentationPages(): string[] {
  return [join(pkg, 'README.md'), ...filesUnder(join(pkg, 'docs'), '.md')];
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
 * @returns The names.
 */
export function documentedNames(): Set<string> {
  const found = new Set<string>();
  for (const page of documentationPages()) {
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
 * @returns Subpath to names.
 */
export function documentedBySubpath(): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const page of documentationPages()) {
    for (const [subpath, names] of documentedIn(readFileSync(page, 'utf-8'))) {
      for (const name of names) {
        add(found, subpath, name);
      }
    }
  }
  return found;
}

/** The key a name is looked up by: its subpath and its spelling. */
export function key(subpath: string, name: string): string {
  return `${subpath}:${name}`;
}

/**
 * Whether a name is settled without the pending list or the allowlist: it is
 * documented for this subpath, a copied component imports it, or one imports
 * its whole subpath.
 *
 * Documentation is per subpath. A copied component's import is matched across
 * subpaths, because the barrels re-export the same binding and the component
 * names the subpath it imported from. That is not true of `default`, which
 * `export *` does not carry, so a default import decides `default` on the
 * subpath it came from and no other.
 *
 * @param registry - What the copied components import.
 * @param documented - The names each subpath's own documentation shows as code.
 * @param subpath - The subpath that exports the name.
 * @param name - The name.
 * @returns Whether it is decided.
 */
export function isDecided(
  registry: RegistryImports,
  documented: ReadonlyMap<string, ReadonlySet<string>>,
  subpath: string,
  name: string
): boolean {
  if (documented.get(subpath)?.has(name) || registry.namespaces.has(subpath)) {
    return true;
  }
  if (name === 'default') {
    return registry.names.get(subpath)?.has('default') === true;
  }
  for (const names of registry.names.values()) {
    if (names.has(name)) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a type is settled without the pending list or the allowlist: it is documented
 * for this subpath, a copied component imports a whole namespace of this subpath, or one
 * imports **this binding** from any subpath -- as a type, which is how a component imports
 * one, or as a value.
 *
 * "This binding" is where `isDecided()` matches a value by spelling alone. Type names are
 * more generic than function names, and four pending ones are spelled alike on subpaths
 * that declare them separately (`DiffOptions`, `Layer`, `ListOptions`, `Selectable`),
 * so a component's import of one would settle the other without anybody deciding it. A
 * barrel and the subpath it re-exports name one declaration, so they still agree.
 *
 * @param registry - What the copied components import.
 * @param documented - The names each subpath's own documentation shows as code.
 * @param origins - Each subpath's exports, with where each is declared (`declaredOrigins()`).
 * @param subpath - The subpath that exports the type.
 * @param name - The type.
 * @returns Whether it is decided.
 */
export function isTypeDecided(
  registry: RegistryImports,
  documented: ReadonlyMap<string, ReadonlySet<string>>,
  origins: ReadonlyMap<string, ReadonlyMap<string, string>>,
  subpath: string,
  name: string
): boolean {
  if (documented.get(subpath)?.has(name) || registry.namespaces.has(subpath)) {
    return true;
  }
  const origin = origins.get(subpath)?.get(name);
  for (const imported of [registry.names, registry.types]) {
    for (const [from, names] of imported) {
      if (
        names.has(name) &&
        (from === subpath || (origin !== undefined && origins.get(from)?.get(name) === origin))
      ) {
        return true;
      }
    }
  }
  return false;
}
