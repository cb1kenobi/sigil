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

/** A declaration file's exports, by name, as the kind each one is. */
const cache = new Map<string, Map<string, Kind>>();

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
function readDeclarations(file: string): Map<string, Kind> {
  const { errors, program } = parseSync(file, readFileSync(file, 'utf-8'), { lang: 'dts' });
  if (errors.length > 0) {
    throw new Error(`${file} does not parse: ${errors[0]!.message}`);
  }

  const locals = new Map<string, Set<Kind>>();
  const imported = new Map<string, { kind: Kind; name: string; source: string }>();
  const found = new Map<string, Kind>();

  const add = (name: string, kind: Kind): void => {
    // a value beats a type of the same name
    if (found.get(name) !== 'value') {
      found.set(name, kind);
    }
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
        add(name, declared!.kind);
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
          add(nameOf(specifier.exported), asType ? 'type' : kind);
        } else {
          add(nameOf(specifier.exported), asType ? 'type' : resolveLocal(local));
        }
      }
    } else if (statement.type === 'ExportAllDeclaration') {
      const from = declaredExports(target(file, statement.source.value));
      // `export type *` brings every name in as a type, a value included, and so does the
      // namespace of `export type * as ns`: a TypeScript app cannot use either as a value
      const asType = statement.exportKind === 'type';
      if (statement.exported) {
        add(nameOf(statement.exported), asType ? 'type' : 'value');
      } else {
        for (const [name, kind] of from) {
          if (name !== 'default') {
            add(name, asType ? 'type' : kind);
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
        add('default', resolveLocal(declaration.name));
      } else {
        add('default', declaration.type === 'TSInterfaceDeclaration' ? 'type' : 'value');
      }
    }
  }
  return found;
}

/** The names an entry's declarations export as values. */
export function declaredValues(entry: Entry): string[] {
  return [...declaredExports(entry.declarations)]
    .filter(([, kind]) => kind === 'value')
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
    const from = (specifierText: string, name: string | undefined): void => {
      const subpath = subpathOf(specifierText);
      if (subpath === undefined) {
        return;
      }
      if (name === undefined) {
        namespaces.add(subpath);
      } else {
        (names.get(subpath) ?? names.set(subpath, new Set()).get(subpath)!).add(name);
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

      if (statement.type === 'ImportDeclaration' && statement.importKind !== 'type') {
        const text = statement.source.value;
        // `import '@ttylabs/sigil/x'` for its effect has no specifiers and records nothing:
        // it names no binding, so it decides no name on the subpath
        for (const item of statement.specifiers) {
          if (item.type === 'ImportSpecifier') {
            if (item.importKind !== 'type') {
              from(text, nameOf(item.imported));
            }
          } else if (item.type === 'ImportDefaultSpecifier') {
            from(text, 'default');
          } else {
            from(text, undefined);
          }
        }
      } else if (
        (statement.type === 'ExportNamedDeclaration' ||
          statement.type === 'ExportAllDeclaration') &&
        statement.source &&
        statement.exportKind !== 'type'
      ) {
        const text = statement.source.value;
        if (statement.type === 'ExportAllDeclaration') {
          from(text, undefined);
        } else {
          for (const item of statement.specifiers) {
            if (item.exportKind !== 'type') {
              from(text, nameOf(item.local));
            }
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

  return { internal, names, namespaces };
}

/** An identifier, as a name in code is spelled. */
const IDENTIFIER = /[A-Za-z_$][\w$]*/g;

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
  const take = (code: string): void => {
    for (const match of code.matchAll(IDENTIFIER)) {
      found.add(match[0]);
    }
  };

  const paragraphs: string[] = [];
  let prose: string[] = [];
  const endParagraph = (): void => {
    paragraphs.push(prose.join('\n'));
    prose = [];
  };
  let fence: { char: string; length: number } | undefined;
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
        fence = undefined;
      } else {
        take(line);
      }
    } else if (marker) {
      endParagraph();
      fence = { char: marker[1]![0]!, length: marker[1]!.length };
    } else if (line.trim() === '') {
      endParagraph();
    } else if (/^\s*(?:#|\|)/.test(line)) {
      // a heading and a table row are blocks of one line: a span cannot leave either
      endParagraph();
      prose.push(line);
      endParagraph();
    } else {
      // a list item or a blockquote starts a block, so a span cannot reach into it from the
      // line before; the lines after it are its own, as a lazy continuation is
      if (/^\s*(?:[-*+]|\d+[.)])(?:\s|$)|^\s*>/.test(line)) {
        endParagraph();
      }
      prose.push(line);
    }
  }
  if (fence) {
    // everything after an unclosed fence would be read as code, and nothing would say so
    throw new Error('a code fence is opened and never closed');
  }
  endParagraph();

  // a span opens with a run of backticks and closes with a run of the same length, and
  // stays inside its paragraph: one stray backtick must not turn the rest of a page to code
  for (const paragraph of paragraphs) {
    for (const span of paragraph.matchAll(/(?<!`)(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g)) {
      take(span[2]!);
    }
  }
  return found;
}

/**
 * Every name the README and the guides show as code.
 *
 * `default` is left out: it is a keyword in every example that has one, so
 * finding it says nothing about the export of that name.
 *
 * @returns The names.
 */
export function documentedNames(): Set<string> {
  const pages = [join(pkg, 'README.md'), ...filesUnder(join(pkg, 'docs'), '.md')];
  const found = new Set<string>();
  for (const page of pages) {
    for (const name of codeIdentifiers(readFileSync(page, 'utf-8'))) {
      found.add(name);
    }
  }
  found.delete('default');
  return found;
}

/** The key a name is looked up by: its subpath and its spelling. */
export function key(subpath: string, name: string): string {
  return `${subpath}:${name}`;
}

/**
 * Whether a name is settled without the pending list or the allowlist: it is
 * documented, a copied component imports it, or one imports its whole subpath.
 *
 * A name is matched across subpaths because the barrels re-export the same
 * bindings. That is not true of `default`, which `export *` does not carry, so a
 * default import decides `default` on the subpath it came from and no other.
 *
 * @param registry - What the copied components import.
 * @param documented - Every name the README and `docs/` write as code.
 * @param subpath - The subpath that exports the name.
 * @param name - The name.
 * @returns Whether it is decided.
 */
export function isDecided(
  registry: RegistryImports,
  documented: ReadonlySet<string>,
  subpath: string,
  name: string
): boolean {
  if (documented.has(name) || registry.namespaces.has(subpath)) {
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
